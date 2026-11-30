import { strict as assert } from 'node:assert';
import { after, before, beforeEach, describe, it } from 'node:test';

import { createTestDb } from './harness.mjs';

/**
 * **Remind me: one useful reminder for an upcoming movie** (founder brief, 2026-11-29;
 * 20261203000300).
 *
 * Every clock is explicit: fixtures live in 2031 and every tick, observation and claim
 * takes its instant. The whole path is driven through the real functions:
 *
 *     set_release_reminder -> release_observe -> _proactive_tick (collect + arbitrate)
 *       -> notifications (inbox) -> claim_push_batch (push job, title deep link)
 *
 * The rule that matters most is the last case: **a Watchlist entry is never consent.**
 */
let t;
let seq = 0;
const at = (iso) => new Date(iso).toISOString();
const one = async (sql, params) => (await t.sql(`select ${sql} as r`, params)).rows[0].r;
const uuid = async () => (await t.sql(`select gen_random_uuid() as id`)).rows[0].id;

const setConfig = (key, value) =>
  t.sql(
    `insert into app_config (key, value) values ($1, $2::jsonb)
     on conflict (key) do update set value = excluded.value`,
    [key, JSON.stringify(value)],
  );

async function user(name, { timezone = 'UTC', region = 'US', device = true } = {}) {
  const id = await t.createUser({ username: `${name}${(seq += 1)}`.slice(0, 20) });
  await t.sql(`insert into account_context (user_id, timezone, region) values ($1, $2, $3)`, [
    id,
    timezone,
    region,
  ]);
  if (device) {
    await t.sql(
      `insert into device_tokens (user_id, token, platform, proactive_version) values ($1, $2, 'ios', 2)`,
      [id, `ExponentPushToken[${id}]`],
    );
  }
  return id;
}

async function movie(title, releaseDate = '2031-06-01') {
  seq += 1;
  const { rows } = await t.sql(
    `insert into media_items (kind, tmdb_id, title, release_date, provenance)
     values ('movie', $1, $2, $3, 'tmdb') returning id`,
    [1_970_000_000 + seq, `${title} ${seq}`, releaseDate],
  );
  return rows[0].id;
}

/** The refresh's observation of a film's US wide-theatrical date (null: TBA). */
async function observe(id, theatrical, now) {
  await t.sql(
    `insert into release_subjects (media_item_id, subject_kind, next_check_at)
     values ($1, 'movie', $2) on conflict do nothing`,
    [id, at(now)],
  );
  return one(`release_observe($1::jsonb, $2::timestamptz)`, [
    JSON.stringify({
      media_item_id: id,
      kind: 'movie',
      status: 'Post Production',
      read_at: at(now),
      regions: [{ region: 'US', theatrical, limited: null, digital: null, premiere: null }],
    }),
    at(now),
  ]);
}

/** Remind me, as the client sends it. */
async function remind(u, m, on = true, op = null) {
  return t.asUser(u, async () => one(`set_release_reminder($1, $2, $3)`, [op ?? (await uuid()), m, on]));
}

const tick = (iso) => one(`_proactive_tick($1::timestamptz)`, [at(iso)]);

const candidates = async (u) =>
  (
    await t.sql(
      `select * from proactive_candidates where recipient_id = $1 and type = 'theatrical_release'
        order by created_at, id`,
      [u],
    )
  ).rows;

const inbox = async (u) =>
  t.asUser(u, async () =>
    (await t.sql(`select * from my_notifications(200)`)).rows.filter((n) => n.kind === 'theatrical_release'),
  );

async function claim(iso) {
  const jobs = [];
  for (let i = 0; i < 10; i += 1) {
    const batch = await one(`claim_push_batch(100, $1::timestamptz)`, [at(iso)]);
    if (!batch.length) break;
    jobs.push(...batch);
  }
  return jobs.filter((j) => j.type === 'theatrical_release');
}

const watchlistRows = async (u, m) =>
  (await t.sql(`select * from watchlist where user_id = $1 and media_item_id = $2`, [u, m])).rows;
const reminderRow = async (u, m) =>
  (await t.sql(`select * from release_reminders where user_id = $1 and media_item_id = $2`, [u, m])).rows[0];

before(async () => {
  t = await createTestDb();
});
after(async () => t?.close());

beforeEach(async () => {
  // The production switches a reminder needs, and nothing else: social, seasons and
  // resurfacing stay off, exactly as they would in a reminder-only rollout.
  await setConfig('proactive.generation_enabled', true);
  await setConfig('proactive.push_enabled', true);
  await setConfig('proactive.theatrical_enabled', true);
  await setConfig('proactive.social_enabled', false);
  await setConfig('proactive.season_enabled', false);
  await setConfig('proactive.resurface_enabled', false);
  await setConfig('proactive.pilot_recipients', []);
});

describe('Remind me: the request', () => {
  it('adds the film to the Watchlist and records consent, once however often it is tapped (6)', async () => {
    const r = await user('tap');
    const m = await movie('Tapped');
    const first = await remind(r, m);
    assert.equal(first.status, 'ok');
    assert.equal(first.on, true);
    assert.equal(first.watchlisted, true);
    const second = await remind(r, m);
    assert.equal(second.watchlisted, false);
    // A retry of the same operation is the same request.
    const op = await uuid();
    await remind(r, m, true, op);
    const replay = await remind(r, m, true, op);
    assert.equal(replay.status, 'already_applied');
    assert.equal(replay.on, true);

    assert.equal((await watchlistRows(r, m)).length, 1);
    const rows = (await t.sql(`select * from release_reminders where user_id = $1`, [r])).rows;
    assert.equal(rows.length, 1);
    assert.equal(rows[0].cancelled_at, null);
  });

  it('on an already-watchlisted film, registers consent and leaves the Watchlist entry alone (5)', async () => {
    const r = await user('listed');
    const m = await movie('Listed');
    await t.sql(`insert into watchlist (user_id, media_item_id, created_at) values ($1, $2, '2030-02-02T00:00:00Z')`, [r, m]);
    const res = await remind(r, m);
    assert.equal(res.watchlisted, false);
    const [w] = await watchlistRows(r, m);
    assert.equal(new Date(w.created_at).toISOString(), '2030-02-02T00:00:00.000Z');
    assert.ok(await reminderRow(r, m));
  });

  it('refuses a film that is already out (10), and anything that is not a movie', async () => {
    const r = await user('out');
    const old = await movie('Released', '2001-01-01');
    const res = await remind(r, old);
    assert.equal(res.status, 'released');
    assert.equal(await reminderRow(r, old), undefined);
    assert.equal((await watchlistRows(r, old)).length, 0);

    const show = await t.createSeries(`A Show ${seq}`, 1_979_000_000 + seq);
    const err = await t.asUser(r, () => t.errorFrom(`select set_release_reminder($1, $2, true)`, [crypto.randomUUID(), show]));
    assert.ok(err);
  });

  it('accepts a film that premiered abroad and opens in the US later', async () => {
    const r = await user('venice');
    const m = await movie('Festival', '2026-09-01');
    await observe(m, '2031-06-20', new Date().toISOString());
    const res = await remind(r, m);
    assert.equal(res.status, 'ok');
    assert.ok(await reminderRow(r, m));
  });

  it('is cancelled by the reader, and by removing the film from the Watchlist', async () => {
    const r = await user('cancel');
    const m = await movie('Cancelled');
    await remind(r, m);
    await remind(r, m, false);
    assert.ok((await reminderRow(r, m)).cancelled_at);
    // The Watchlist is the reader's own and stays.
    assert.equal((await watchlistRows(r, m)).length, 1);

    await remind(r, m);
    await t.asUser(r, async () => one(`set_watchlist($1, $2, false)`, [await uuid(), m]));
    assert.ok((await reminderRow(r, m)).cancelled_at);
    // Saving it again is not asking again.
    await t.asUser(r, async () => one(`set_watchlist($1, $2, true)`, [await uuid(), m]));
    assert.ok((await reminderRow(r, m)).cancelled_at);
  });

  it('refuses a reader in another country, who could never be told', async () => {
    const gb = await user('gbref', { region: 'GB' });
    const m = await movie('Abroad');
    const res = await remind(gb, m);
    assert.equal(res.status, 'region_unsupported');
    assert.equal(await reminderRow(gb, m), undefined);
    assert.equal((await watchlistRows(gb, m)).length, 0);
  });

  it('is readable by its owner only, and writable by nobody directly', async () => {
    const r = await user('own');
    const other = await user('other');
    const m = await movie('Private');
    await remind(r, m);
    assert.equal((await t.asUser(r, () => t.sql(`select * from release_reminders`))).rows.length, 1);
    assert.equal((await t.asUser(other, () => t.sql(`select * from release_reminders`))).rows.length, 0);
    const err = await t.asUser(other, () =>
      t.errorFrom(`insert into release_reminders (user_id, media_item_id) values ($1, $2)`, [other, m]),
    );
    assert.ok(err);
  });
});

describe('Remind me: the notice', () => {
  it('a known date: one inbox row at T-7, pushed in the evening, linking to the title (1, Phase 4)', async () => {
    const r = await user('known');
    const m = await movie('Known', '2031-05-16');
    await observe(m, '2031-05-16', '2031-05-01T06:00:00Z');
    await remind(r, m);

    // Before T-7, on a fresh read: nothing yet.
    await observe(m, '2031-05-16', '2031-05-08T06:00:00Z');
    await tick('2031-05-08T12:00:00Z');
    assert.equal((await candidates(r)).length, 0);

    await observe(m, '2031-05-16', '2031-05-09T06:00:00Z');
    await tick('2031-05-09T12:00:00Z');
    const [c] = await candidates(r);
    assert.equal(c.state, 'pending');
    assert.equal(c.metadata.opens_on, '2031-05-16');
    assert.equal(c.metadata.reminder, true);
    const rows = await inbox(r);
    assert.equal(rows.length, 1);

    await tick('2031-05-09T17:30:00Z');
    assert.equal((await candidates(r))[0].state, 'selected');
    const jobs = await claim('2031-05-09T17:35:00Z');
    const mine = jobs.filter((j) => j.recipient_id === r || j.media_item_id === m);
    assert.equal(mine.length, 1);
    // The push names the title and opens its page: `media_item_id` is the deep link's id.
    assert.equal(mine[0].media_item_id, m);
    assert.equal(mine[0].proactive.opens_on, '2031-05-16');
    assert.equal((await candidates(r))[0].state, 'sent');
  });

  it('no confirmed date: the request waits, then fires once a date is known (2, 3)', async () => {
    const r = await user('tba');
    const m = await movie('TBA', null);
    await observe(m, null, '2031-04-01T06:00:00Z');
    await remind(r, m);
    await tick('2031-04-01T12:00:00Z');
    assert.equal((await candidates(r)).length, 0);
    assert.equal((await reminderRow(r, m)).cancelled_at, null);

    await observe(m, '2031-06-20', '2031-06-13T06:00:00Z');
    await tick('2031-06-13T12:00:00Z');
    const cs = await candidates(r);
    assert.equal(cs.length, 1);
    assert.equal(cs[0].metadata.opens_on, '2031-06-20');
  });

  it('a delay before the notice re-arms at the new date; after the notice, nothing again (4)', async () => {
    const r = await user('delay');
    const m = await movie('Delayed', '2031-05-16');
    await observe(m, '2031-05-16', '2031-05-09T06:00:00Z');
    await remind(r, m);
    await tick('2031-05-09T12:00:00Z');
    assert.equal((await candidates(r)).length, 1);

    // Moved before the evening: the pending notice is not sent for a date no longer true.
    await observe(m, '2031-08-01', '2031-05-09T15:00:00Z');
    await tick('2031-05-09T17:30:00Z');
    const [stale] = await candidates(r);
    assert.equal(stale.state, 'suppressed');
    assert.equal(stale.suppression_reason, 'release_changed');
    assert.equal((await claim('2031-05-09T17:35:00Z')).filter((j) => j.media_item_id === m).length, 0);

    // T-7 of the new date: announced then, on the same inbox row.
    await observe(m, '2031-08-01', '2031-07-25T06:00:00Z');
    await tick('2031-07-25T12:00:00Z');
    const cs = await candidates(r);
    assert.equal(cs.length, 2);
    assert.equal(cs[1].metadata.opens_on, '2031-08-01');
    assert.equal((await inbox(r)).length, 1);
    await tick('2031-07-25T17:30:00Z');
    assert.equal((await claim('2031-07-25T17:35:00Z')).filter((j) => j.media_item_id === m).length, 1);

    // Delayed again after the notice went: no second notice, ever.
    await observe(m, '2031-09-12', '2031-09-05T06:00:00Z');
    await tick('2031-09-05T12:00:00Z');
    assert.equal((await candidates(r)).length, 2);
  });

  it('duplicate worker execution writes one candidate and one inbox row (7)', async () => {
    const r = await user('dupe');
    const m = await movie('Dupe', '2031-05-16');
    await observe(m, '2031-05-16', '2031-05-09T06:00:00Z');
    await remind(r, m);
    await Promise.all([tick('2031-05-09T12:00:00Z'), tick('2031-05-09T12:00:00Z')]);
    await tick('2031-05-09T12:15:00Z');
    assert.equal((await candidates(r)).length, 1);
    assert.equal((await inbox(r)).length, 1);
  });

  it('a retried claim after a delivery failure does not deliver twice (8)', async () => {
    const r = await user('retry');
    const m = await movie('Retry', '2031-05-16');
    await observe(m, '2031-05-16', '2031-05-09T06:00:00Z');
    await remind(r, m);
    await tick('2031-05-09T12:00:00Z');
    await tick('2031-05-09T17:30:00Z');
    const firstClaim = (await claim('2031-05-09T17:35:00Z')).filter((j) => j.media_item_id === m);
    assert.equal(firstClaim.length, 1);
    // The sender failed and the drain runs again: the candidate is sent, at most once.
    const again = (await claim('2031-05-09T17:40:00Z')).filter((j) => j.media_item_id === m);
    assert.equal(again.length, 0);
    await tick('2031-05-09T18:00:00Z');
    assert.equal((await candidates(r)).length, 1);
  });

  it('respects the preference and a cancelled reminder, even one already pending (9)', async () => {
    const off = await user('prefoff');
    const m = await movie('Muted', '2031-05-16');
    await observe(m, '2031-05-16', '2031-05-09T06:00:00Z');
    await remind(off, m);
    await t.sql(
      `insert into notification_preferences (user_id, category, enabled) values ($1, 'watchlist_discovery', false)`,
      [off],
    );
    await tick('2031-05-09T12:00:00Z');
    assert.equal((await candidates(off)).length, 0);

    const changed = await user('changed');
    await remind(changed, m);
    await tick('2031-05-09T12:05:00Z');
    assert.equal((await candidates(changed)).length, 1);
    await remind(changed, m, false);
    await tick('2031-05-09T17:30:00Z');
    const [c] = await candidates(changed);
    assert.equal(c.state, 'suppressed');
    assert.equal(c.suppression_reason, 'reminder_cancelled');
  });

  it('a reminder withdrawn after its notice was collected takes the unsent inbox row with it', async () => {
    const r = await user('withdraw');
    const m = await movie('Withdrawn', '2031-05-16');
    await observe(m, '2031-05-16', '2031-05-09T06:00:00Z');
    await remind(r, m);
    await tick('2031-05-09T12:00:00Z');
    assert.equal((await inbox(r)).length, 1);
    await remind(r, m, false);
    assert.equal((await inbox(r)).length, 0);

    const s = await user('unsave');
    await remind(s, m);
    await tick('2031-05-09T12:05:00Z');
    assert.equal((await inbox(s)).length, 1);
    await t.asUser(s, async () => one(`set_watchlist($1, $2, false)`, [await uuid(), m]));
    assert.equal((await inbox(s)).length, 0);
  });

  it('a reminder cancelled after selection ends its candidate, so nothing is left counting', async () => {
    const r = await user('afterselect');
    const m = await movie('Selected', '2031-05-16');
    await observe(m, '2031-05-16', '2031-05-09T06:00:00Z');
    await remind(r, m);
    await tick('2031-05-09T12:00:00Z');
    await tick('2031-05-09T17:30:00Z');
    assert.equal((await candidates(r))[0].state, 'selected');

    await remind(r, m, false);
    const [c] = await candidates(r);
    assert.equal(c.state, 'suppressed');
    assert.equal(c.suppression_reason, 'reminder_cancelled');
    assert.equal(c.selected_local_date, null);
    assert.equal((await inbox(r)).length, 0);
    assert.equal((await claim('2031-05-09T17:35:00Z')).filter((j) => j.media_item_id === m).length, 0);
    const status = await one(`proactive_status()`);
    assert.ok(!(status.problems ?? []).includes('selected_not_sent'), JSON.stringify(status.problems));
  });

  it('judges "already out" by the reader’s own day, not UTC’s', async () => {
    const la = await user('la', { timezone: 'Pacific/Kiritimati' });
    // In Kiritimati (UTC+14) "today" can be a day ahead of UTC; a film dated the UTC
    // today is out there, and one dated two days ahead is not.
    const utcToday = new Date().toISOString().slice(0, 10);
    const ahead = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);
    const later = await movie('Later', ahead);
    assert.equal((await remind(la, later)).status, 'ok');
    const today = await movie('Today', utcToday);
    assert.equal((await remind(la, today)).status, 'released');

    const west = await user('west', { timezone: 'Pacific/Pago_Pago' });
    const tomorrowUtc = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
    // UTC-11: the UTC tomorrow is at least tomorrow locally too; never "out".
    assert.equal((await remind(west, await movie('Tomorrow', tomorrowUtc))).status, 'ok');
  });

  it('a notice already sent stays in the inbox when the reminder is cancelled afterwards', async () => {
    const r = await user('keepsent');
    const m = await movie('Sent', '2031-05-16');
    await observe(m, '2031-05-16', '2031-05-09T06:00:00Z');
    await remind(r, m);
    await tick('2031-05-09T12:00:00Z');
    await tick('2031-05-09T17:30:00Z');
    await claim('2031-05-09T17:35:00Z');
    await remind(r, m, false);
    assert.equal((await inbox(r)).length, 1);
  });

  it('no push for a device that cannot take one, and none while the kill switch is off (9)', async () => {
    const r = await user('nodevice', { device: false });
    const m = await movie('No device', '2031-05-16');
    await observe(m, '2031-05-16', '2031-05-09T06:00:00Z');
    await remind(r, m);
    await tick('2031-05-09T12:00:00Z');
    await tick('2031-05-09T17:30:00Z');
    assert.notEqual((await candidates(r))[0].state, 'sent');

    await setConfig('proactive.push_enabled', false);
    const s = await user('killed');
    await remind(s, m);
    await tick('2031-05-09T12:10:00Z');
    await tick('2031-05-09T17:31:00Z');
    assert.equal((await claim('2031-05-09T17:36:00Z')).filter((j) => j.recipient_id === s).length, 0);
  });

  it('never on or after the release day; inside the week, at once with less notice', async () => {
    const late = await user('late');
    const m = await movie('Late', '2031-05-16');
    await observe(m, '2031-05-16', '2031-05-16T06:00:00Z');
    await remind(late, m);
    await tick('2031-05-16T12:00:00Z');
    assert.equal((await candidates(late)).length, 0);

    const soon = await user('soon');
    const n = await movie('Soon', '2031-05-16');
    await observe(n, '2031-05-16', '2031-05-13T06:00:00Z');
    await remind(soon, n);
    await tick('2031-05-13T12:00:00Z');
    assert.equal((await candidates(soon)).length, 1);
  });

  it('country-specific dates: a US date goes to US readers; unknown region gets the inbox row only (11)', async () => {
    const us = await user('us');
    const gb = await user('gb', { region: 'GB' });
    const unknown = await user('unk', { region: null });
    const m = await movie('Regional', '2031-05-16');
    await observe(m, '2031-05-16', '2031-05-09T06:00:00Z');
    for (const u of [us, unknown]) await remind(u, m);
    // A GB reader cannot ask (refused above); one who asked while in the US and has since
    // reported GB is not told a US date.
    await t.sql(`insert into watchlist (user_id, media_item_id) values ($1, $2)`, [gb, m]);
    await t.sql(`insert into release_reminders (user_id, media_item_id) values ($1, $2)`, [gb, m]);
    await tick('2031-05-09T12:00:00Z');
    assert.equal((await candidates(us)).length, 1);
    assert.equal((await candidates(gb)).length, 0);
    const [c] = await candidates(unknown);
    assert.equal(c.state, 'suppressed');
    assert.equal(c.suppression_reason, 'region_unknown');
    assert.equal((await inbox(unknown)).length, 1);
    // The GB reader's request is kept, not dropped.
    assert.equal((await reminderRow(gb, m)).cancelled_at, null);
  });

  it('a stale read announces nothing', async () => {
    const r = await user('stale');
    const m = await movie('Stale', '2031-05-16');
    await observe(m, '2031-05-16', '2031-05-01T06:00:00Z');
    await remind(r, m);
    await tick('2031-05-10T12:00:00Z');
    assert.equal((await candidates(r)).length, 0);
  });

  it('the pilot allowlist limits reminders like every other proactive notice (canary)', async () => {
    const listed = await user('canary');
    const notListed = await user('crowd');
    const m = await movie('Canary', '2031-05-16');
    await observe(m, '2031-05-16', '2031-05-09T06:00:00Z');
    await remind(listed, m);
    await remind(notListed, m);
    await setConfig('proactive.pilot_recipients', [listed]);
    await tick('2031-05-09T12:00:00Z');
    assert.equal((await candidates(listed)).length, 1);
    assert.equal((await candidates(notListed)).length, 0);
    assert.equal((await inbox(notListed)).length, 0);
  });

  it('theatrical_enabled off: no reminder is collected, selected or claimed', async () => {
    const r = await user('dark');
    const m = await movie('Dark', '2031-05-16');
    await observe(m, '2031-05-16', '2031-05-09T06:00:00Z');
    await remind(r, m);
    await setConfig('proactive.theatrical_enabled', false);
    await tick('2031-05-09T12:00:00Z');
    assert.equal((await candidates(r)).length, 0);
  });

  /**
   * **The founder's line** (brief, test 12): a film on somebody's Watchlist is not a request
   * to be told about it. Several watchlisters, one of whom asked; one notice, to that one.
   */
  it('existing Watchlist users who never opted in get nothing (12)', async () => {
    const asked = await user('asked');
    const quiet = [await user('quiet1'), await user('quiet2'), await user('quiet3')];
    const m = await movie('Popular', '2031-05-16');
    for (const q of quiet) {
      await t.sql(`insert into watchlist (user_id, media_item_id) values ($1, $2)`, [q, m]);
    }
    await observe(m, '2031-05-16', '2031-05-09T06:00:00Z');
    await one(`_release_evaluate($1::timestamptz)`, [at('2031-05-09T06:00:00Z')]);
    await remind(asked, m);
    await tick('2031-05-09T12:00:00Z');
    await tick('2031-05-09T17:30:00Z');
    const jobs = await claim('2031-05-09T17:35:00Z');

    assert.equal((await candidates(asked)).length, 1);
    for (const q of quiet) {
      assert.equal((await candidates(q)).length, 0);
      assert.equal((await inbox(q)).length, 0);
    }
    const recipients = new Set(
      (await t.sql(`select recipient_id from notifications where type = 'theatrical_release' and subject_id = $1`, [m])).rows.map((x) => x.recipient_id),
    );
    assert.deepEqual([...recipients], [asked]);
    assert.ok(jobs.every((j) => j.media_item_id !== m || recipients.has(asked)));
  });

  it('turns on no other proactive type', async () => {
    const r = await user('others');
    const m = await movie('Others', '2031-05-16');
    await observe(m, '2031-05-16', '2031-05-09T06:00:00Z');
    await remind(r, m);
    await tick('2031-05-09T12:00:00Z');
    const types = (await t.sql(`select distinct type from proactive_candidates`)).rows.map((x) => x.type);
    assert.deepEqual(types.filter((x) => x !== 'theatrical_release'), []);
  });
});
