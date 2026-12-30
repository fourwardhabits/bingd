import { strict as assert } from 'node:assert';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { after, before, beforeEach, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { createTestDb, one } from './harness.mjs';

/**
 * B403R — a review for each watch (founder screenshots, 2026-12-18).
 *
 * The scenario every block below builds on:
 *
 *   A  watch 1: the title's review, public, spoiler, ranked first, with a Helpful and a
 *      reaction from a friend.
 *   B  watch 2: logged again, its own note shared, re-ranked to a different score.
 *   C  watch 3: logged again, its note kept private.
 *
 * Expected scores are what the ranking RPCs answered at the time (the score the reader was
 * shown), never recomputed by the read under test.
 */

const here = dirname(fileURLToPath(import.meta.url));

let t;
let user;
let friend;
let stranger;
let seq = 0;

before(async () => {
  t = await createTestDb();
});

after(async () => {
  await t?.close();
});

beforeEach(async () => {
  seq += 1;
  user = await t.createUser({ username: `wr_user_${seq}` });
  friend = await t.createUser({ username: `wr_friend_${seq}` });
  stranger = await t.createUser({ username: `wr_stranger_${seq}` });
  await t.sql(
    `insert into follows (follower_id, followee_id, state) values ($1, $2, 'approved')`,
    [friend, user],
  );
  await t.actAs(user);
});

const movie = (title) => t.createMovie(title, (seq += 1) + 7_900_000);
const op = async () => (await t.sql(`select gen_random_uuid() as id`)).rows[0].id;
const call = async (sql, params) => (await t.sql(`select ${sql} as r`, params)).rows[0].r;
/** As another account, then back to the author: `asUser` leaves its claims behind. */
const as = async (who, fn) => {
  try {
    return await t.asUser(who, fn);
  } finally {
    await t.actAs(user);
  }
};

const finish = async (step) => {
  let current = step;
  let guard = 0;
  while (!current.done) {
    // The subject loses every comparison: the re-rank lands lower than the first ranking.
    current = await one(t.db, `select rank_answer($1, $2, $3) as r`, [
      current.session_id,
      current.pivot,
      await op(),
    ]);
    if ((guard += 1) > 32) throw new Error('did not converge');
  }
  return current;
};

const anchors = async (n, bucket) => {
  for (let i = 0; i < n; i += 1) {
    const film = await movie(`Anchor ${bucket} ${i} ${seq}`);
    await t.rankToCompletion(film, bucket, async (pivot) => pivot);
  }
};

const posts = async (film) =>
  (
    await t.sql(
      `select id, payload from feed_events
        where actor_id = $1 and media_item_id = $2 and type = 'title_ranked'
        order by created_at, id`,
      [user, film],
    )
  ).rows;

const watches = async (film) =>
  (
    await t.sql(
      `select id from watch_events where user_id = $1 and media_item_id = $2 order by recorded_at, id`,
      [user, film],
    )
  ).rows.map((r) => r.id);

/** What an up-to-date client sends: the text it shows, which is the stored note. */
const storedNote = async (watchEventId) =>
  (await t.sql(`select note from watch_events where id = $1`, [watchEventId])).rows[0]?.note ??
  null;

const share = async (
  watchEventId,
  visibility = 'public',
  spoilers = false,
  operation = null,
  expected = undefined,
) =>
  call(`set_watch_sharing($1, $2, $3::note_visibility, $4, $5)`, [
    operation ?? (await op()),
    watchEventId,
    visibility,
    spoilers,
    expected === undefined ? await storedNote(watchEventId) : expected,
  ]);

const reviewsFor = async (who, film, sort = 'top_desc') =>
  as(
    who,
    async () => (await t.sql(`select * from title_reviews_v3($1, $2, 100)`, [film, sort])).rows,
  );

const publicReviewsOf = async (who, author) =>
  as(
    who,
    async () =>
      (await t.sql(`select * from public_reviews_v2($1, null, 100)`, [[author]])).rows,
  );

/**
 * A, B and C on one title. Returns every id and the score each ranking answered.
 */
const marty = async () => {
  await anchors(3, 'loved');
  const film = await movie(`Marty Supreme ${seq}`);
  // Logged with its public spoiler review, then ranked to the top of `loved`: the first opinion.
  // Dated, so a backdated later watch can sort ahead of it (undated viewings sort first).
  await call(`log_watched($1, $2, current_date, $3, 'public'::note_visibility, true)`, [
    await op(),
    film,
    'A: the ending',
  ]);
  const first = await t.rankToCompletion(film, 'loved', async (_pivot, subject) => subject);
  const reviewA = (
    await t.sql(`select id from user_media where user_id = $1 and media_item_id = $2`, [
      user,
      film,
    ])
  ).rows[0].id;
  const [postA] = await posts(film);
  await as(friend, async () => {
    await call(`set_review_helpful($1, $2, true)`, [await op(), reviewA]);
    await call(`set_reaction($1, $2, 'love')`, [await op(), postA.id]);
  });

  const logB = await call(
    `log_rewatch_with_details($1, $2, current_date, 'today_default', $3, null)`,
    [await op(), film, 'B: kinder second time'],
  );
  const rankedB = await finish(
    await one(t.db, `select rank_again($1, 'loved', $2, true, $3) as r`, [
      film,
      await op(),
      logB.watch_event_id,
    ]),
    film,
  );
  await share(logB.watch_event_id, 'public', false);

  const logC = await call(
    `log_rewatch_with_details($1, $2, current_date, 'today_default', $3, null)`,
    [await op(), film, 'C: only for me'],
  );

  assert.notEqual(
    Number(rankedB.score),
    Number(first.score),
    'the fixture did not move the score',
  );
  return {
    film,
    reviewA,
    postA: postA.id,
    scoreA: Number(first.score),
    watchB: logB.watch_event_id,
    scoreB: Number(rankedB.score),
    watchC: logC.watch_event_id,
  };
};

// ---------------------------------------------------------------------------
// R1, R4: private by default, and private stays private
// ---------------------------------------------------------------------------

describe('a watch note is private until its own viewing is shared', () => {
  it('starts private, with no spoiler claim', async () => {
    const { watchC } = await marty();
    const row = (
      await t.sql(`select note_visibility, note_has_spoilers from watch_events where id = $1`, [
        watchC,
      ])
    ).rows[0];
    assert.equal(row.note_visibility, 'private');
    assert.equal(row.note_has_spoilers, false);
  });

  it('never shows C to a follower, a stranger or through any public read', async () => {
    const { film } = await marty();
    for (const who of [friend, stranger]) {
      const titleRows = await reviewsFor(who, film);
      assert.ok(
        !titleRows.some((r) => r.note === 'C: only for me'),
        'C leaked into the title list',
      );
      const profileRows = await publicReviewsOf(who, user);
      assert.ok(
        !profileRows.some((r) => r.note === 'C: only for me'),
        'C leaked into the profile',
      );
      const feedRows = await as(
        who,
        async () =>
          (
            await t.sql(`select * from watch_reviews_for_posts($1)`, [
              (await posts(film)).map((p) => p.id),
            ])
          ).rows,
      );
      assert.ok(!feedRows.some((r) => r.note === 'C: only for me'), 'C leaked into the feed');
    }
  });

  it('refuses to share an empty note', async () => {
    const film = await movie(`Empty ${seq}`);
    await t.rankToCompletion(film, 'loved', async (pivot) => pivot);
    const logged = await call(
      `log_rewatch_with_details($1, $2, current_date, 'today_default', null, null)`,
      [await op(), film],
    );
    await assert.rejects(() => share(logged.watch_event_id), /empty|no note/i);
  });

  it('refuses another account sharing your watch, the same way as a missing one', async () => {
    const { watchC } = await marty();
    const theirs = await as(stranger, () =>
      t.errorFrom(`select set_watch_sharing($1, $2, 'public', false, 'C: only for me')`, [
        crypto.randomUUID(),
        watchC,
      ]),
    );
    const missing = await as(stranger, () =>
      t.errorFrom(`select set_watch_sharing($1, $2, 'public', false, 'C: only for me')`, [
        crypto.randomUUID(),
        crypto.randomUUID(),
      ]),
    );
    assert.equal(theirs.message, missing.message);
    const row = (
      await t.sql(`select note_visibility from watch_events where id = $1`, [watchC])
    ).rows[0];
    assert.equal(row.note_visibility, 'private');
  });
});

// ---------------------------------------------------------------------------
// R2, R3, R5, R6: each review keeps its own text, score, spoiler flag and reactions
// ---------------------------------------------------------------------------

describe('two public reviews by one author on one title', () => {
  it('lists A and B separately, each with its own text, score, spoiler flag and id', async () => {
    const { film, reviewA, watchB, scoreA, scoreB } = await marty();
    const rows = await reviewsFor(friend, film);
    const a = rows.find((r) => r.id === reviewA);
    const b = rows.find((r) => r.id === watchB);
    assert.ok(a, 'A missing');
    assert.ok(b, 'B missing');
    assert.equal(rows.length, 2);
    assert.equal(a.kind, 'title');
    assert.equal(b.kind, 'watch');
    assert.equal(a.note, 'A: the ending');
    assert.equal(b.note, 'B: kinder second time');
    assert.equal(a.has_spoilers, true);
    assert.equal(b.has_spoilers, false);
    assert.equal(Number(a.score), scoreA, 'A was rewritten to the re-rank');
    assert.equal(Number(b.score), scoreB);
    assert.equal(b.watch_number, 2);
  });

  it('keeps A at its own score in the older read too', async () => {
    const { film, reviewA, scoreA } = await marty();
    const rows = await as(
      friend,
      async () =>
        (await t.sql(`select * from title_reviews_v2($1, 'top_desc', 100)`, [film])).rows,
    );
    const a = rows.find((r) => r.id === reviewA);
    assert.equal(Number(a.score), scoreA);
    assert.equal(rows.length, 1, 'the older read changed shape or content');
  });

  it("keeps A's Helpful and reactions on A, and B's on B", async () => {
    const { film, reviewA, watchB, postA } = await marty();
    const postB = (await posts(film)).find((p) => p.payload.watch_event_id === watchB);
    await as(stranger, async () =>
      call(`set_reaction($1, $2, 'funny')`, [await op(), postB.id]),
    );
    const rows = await reviewsFor(friend, film);
    const a = rows.find((r) => r.id === reviewA);
    const b = rows.find((r) => r.id === watchB);
    assert.equal(a.helpful_count, 1);
    assert.equal(a.viewer_helpful, true);
    assert.equal(a.reaction_count, 1);
    assert.equal(a.feed_event_id, postA);
    assert.equal(b.helpful_count, 0);
    assert.equal(b.reaction_count, 1);
    assert.equal(b.feed_event_id, postB.id);
  });

  it('keeps A on the profile with its score, beside B', async () => {
    const { reviewA, watchB, scoreA, scoreB } = await marty();
    const rows = await publicReviewsOf(friend, user);
    assert.equal(Number(rows.find((r) => r.id === reviewA).score), scoreA);
    assert.equal(Number(rows.find((r) => r.id === watchB).score), scoreB);
    assert.equal(rows.length, 2);
  });

  it("gives the feed B's text on B's post, and nothing for A's post or C's", async () => {
    const { film, watchB, postA } = await marty();
    const all = await posts(film);
    const rows = await as(
      friend,
      async () =>
        (await t.sql(`select * from watch_reviews_for_posts($1)`, [all.map((p) => p.id)])).rows,
    );
    assert.equal(rows.length, 1);
    assert.equal(rows[0].watch_event_id, watchB);
    assert.equal(rows[0].note, 'B: kinder second time');
    assert.notEqual(rows[0].event_id, postA);
  });
});

// ---------------------------------------------------------------------------
// R7: Helpful on a watch review
// ---------------------------------------------------------------------------

describe('Helpful on a watch review', () => {
  it('counts on B only', async () => {
    const { film, reviewA, watchB } = await marty();
    const result = await as(stranger, async () =>
      call(`set_watch_review_helpful($1, $2, true)`, [await op(), watchB]),
    );
    assert.equal(result.helpful_count, 1);
    const rows = await reviewsFor(friend, film);
    assert.equal(rows.find((r) => r.id === watchB).helpful_count, 1);
    assert.equal(rows.find((r) => r.id === reviewA).helpful_count, 1, "A's count moved");
  });

  it('refuses private, missing and blocked identically, and your own separately', async () => {
    const { watchB, watchC } = await marty();
    const msg = async (who, id) =>
      (
        await as(who, () =>
          t.errorFrom(`select set_watch_review_helpful($1, $2, true)`, [
            crypto.randomUUID(),
            id,
          ]),
        )
      ).message;
    const privateOne = await msg(friend, watchC);
    const missing = await msg(friend, crypto.randomUUID());
    await t.sql(`insert into blocks (blocker_id, blocked_id) values ($1, $2)`, [
      user,
      stranger,
    ]);
    const blocked = await msg(stranger, watchB);
    assert.equal(privateOne, missing);
    assert.equal(blocked, missing);
    const own = await msg(user, watchB);
    assert.notEqual(own, missing);
  });
});

// ---------------------------------------------------------------------------
// R8–R12: retract, backdate, edit, replay, delete
// ---------------------------------------------------------------------------

describe('changing one review leaves the others alone', () => {
  it('retracting B hides it everywhere else, keeps its votes, and re-sharing restores them', async () => {
    const { film, reviewA, watchB } = await marty();
    await as(stranger, async () =>
      call(`set_watch_review_helpful($1, $2, true)`, [await op(), watchB]),
    );
    await share(watchB, 'private');
    let rows = await reviewsFor(friend, film);
    assert.deepEqual(
      rows.map((r) => r.id),
      [reviewA],
    );
    assert.equal((await publicReviewsOf(friend, user)).length, 1);
    await share(watchB, 'public');
    rows = await reviewsFor(friend, film);
    assert.equal(rows.find((r) => r.id === watchB).helpful_count, 1);
  });

  it('backdating B renumbers it, nothing else', async () => {
    const { film, reviewA, watchB, scoreA, scoreB } = await marty();
    await call(`edit_watch_event($1, $2, $3::date, 'reader')`, [
      await op(),
      watchB,
      '2001-01-01',
    ]);
    const rows = await reviewsFor(friend, film);
    const b = rows.find((r) => r.id === watchB);
    assert.equal(b.watch_number, 1);
    assert.equal(Number(b.score), scoreB);
    assert.equal(b.note, 'B: kinder second time');
    assert.equal(Number(rows.find((r) => r.id === reviewA).score), scoreA);
  });

  it('an edit through the older details write never publishes: B goes private until shared again', async () => {
    const { film, watchB } = await marty();
    await as(stranger, async () =>
      call(`set_watch_review_helpful($1, $2, true)`, [await op(), watchB]),
    );
    // The installed client's editor knows nothing of sharing: this text was typed as private.
    await call(`set_watch_details($1, $2, $3, null)`, [
      await op(),
      watchB,
      'B: edited, meant private',
    ]);
    assert.equal(
      (await reviewsFor(friend, film)).find((r) => r.id === watchB),
      undefined,
      'a private edit was published',
    );
    const row = (
      await t.sql(`select note, note_visibility from watch_events where id = $1`, [watchB])
    ).rows[0];
    assert.equal(row.note, 'B: edited, meant private', 'the private draft was lost');
    assert.equal(row.note_visibility, 'private');
    // Shared again, deliberately: the same review, with its votes.
    await share(watchB, 'public');
    const b = (await reviewsFor(friend, film)).find((r) => r.id === watchB);
    assert.equal(b.note, 'B: edited, meant private');
    assert.equal(b.helpful_count, 1);
  });

  it('a details write that does not change the text leaves sharing alone', async () => {
    const { film, watchB } = await marty();
    await call(`set_watch_details($1, $2, $3, null)`, [
      await op(),
      watchB,
      'B: kinder second time',
    ]);
    assert.ok((await reviewsFor(friend, film)).find((r) => r.id === watchB));
  });

  it('clearing B un-shares it', async () => {
    const { film, watchB } = await marty();
    await call(`set_watch_details($1, $2, null, null)`, [await op(), watchB]);
    assert.equal(
      (await reviewsFor(friend, film)).find((r) => r.id === watchB),
      undefined,
    );
    const row = (
      await t.sql(`select note_visibility from watch_events where id = $1`, [watchB])
    ).rows[0];
    assert.equal(row.note_visibility, 'private');
  });

  it('refuses a second public review on the watch A already belongs to', async () => {
    const { film, reviewA } = await marty();
    const [first] = await watches(film);
    await call(`set_watch_details($1, $2, $3, null)`, [
      await op(),
      first,
      'watch 1 diary line',
    ]);
    await assert.rejects(() => share(first), /already has your review/i);
    const rows = await reviewsFor(friend, film);
    assert.deepEqual(rows.map((r) => r.id).sort(), [reviewA, (await watches(film))[1]].sort());
  });

  it('a stale share from another device conflicts, stays private and keeps the newer text', async () => {
    const { film, watchB } = await marty();
    await share(watchB, 'private');
    // Another client rewrites B's note, privately.
    await call(`set_watch_details($1, $2, $3, null)`, [
      await op(),
      watchB,
      'B: fresh, private',
    ]);
    // The stale device publishes what it last saw.
    await assert.rejects(
      () => share(watchB, 'public', false, null, 'B: kinder second time'),
      /changed/i,
    );
    const row = (
      await t.sql(`select note, note_visibility from watch_events where id = $1`, [watchB])
    ).rows[0];
    assert.equal(row.note_visibility, 'private');
    assert.equal(row.note, 'B: fresh, private');
    assert.equal(
      (await reviewsFor(friend, film)).find((r) => r.id === watchB),
      undefined,
    );
  });

  it('refuses to publish without saying what text it means to publish', async () => {
    const { watchC } = await marty();
    await assert.rejects(() => share(watchC, 'public', false, null, null), /changed|expected/i);
  });

  it('takes a review back without needing the text', async () => {
    const { watchB } = await marty();
    await share(watchB, 'private', false, null, null);
    const row = (
      await t.sql(`select note_visibility from watch_events where id = $1`, [watchB])
    ).rows[0];
    assert.equal(row.note_visibility, 'private');
  });

  it('a replayed share does not flip a later retraction', async () => {
    const { film, watchB } = await marty();
    const operation = await op();
    await share(watchB, 'public', false, operation);
    await share(watchB, 'private');
    await share(watchB, 'public', false, operation);
    assert.equal(
      (await reviewsFor(friend, film)).find((r) => r.id === watchB),
      undefined,
    );
  });

  it('deleting watch 2 removes B and its votes; A and C stay', async () => {
    const { film, reviewA, watchB, watchC } = await marty();
    await as(stranger, async () =>
      call(`set_watch_review_helpful($1, $2, true)`, [await op(), watchB]),
    );
    await call(`delete_watch_event($1, $2)`, [await op(), watchB]);
    const rows = await reviewsFor(friend, film);
    assert.deepEqual(
      rows.map((r) => r.id),
      [reviewA],
    );
    assert.equal(
      (
        await t.sql(
          `select count(*)::int as n from watch_review_helpful_votes where watch_event_id = $1`,
          [watchB],
        )
      ).rows[0].n,
      0,
    );
    assert.equal((await watches(film)).includes(watchC), true);
  });
});

// ---------------------------------------------------------------------------
// R13: the legacy review is anchored only when that is unambiguous
// ---------------------------------------------------------------------------

describe('which watch the title review belongs to', () => {
  it('is the only viewing there was when the review was written', async () => {
    const { film, reviewA } = await marty();
    const [first] = await watches(film);
    const row = (
      await t.sql(`select note_watch_event_id from user_media where id = $1`, [reviewA])
    ).rows[0];
    assert.equal(row.note_watch_event_id, first);
  });

  it('keeps its watch, id, Helpful and score when A is edited after later viewings', async () => {
    const { film, reviewA, scoreA } = await marty();
    const [first] = await watches(film);
    await call(`save_note($1, $2, $3, null, 'public'::note_visibility, true)`, [
      await op(),
      film,
      'A, rewritten',
    ]);
    const row = (
      await t.sql(
        `select id, note_watch_event_id from user_media where user_id = $1 and media_item_id = $2`,
        [user, film],
      )
    ).rows[0];
    assert.equal(row.id, reviewA);
    assert.equal(row.note_watch_event_id, first, 'the edit lost the anchor');
    const a = (await reviewsFor(friend, film)).find((r) => r.id === reviewA);
    assert.equal(a.note, 'A, rewritten');
    assert.equal(Number(a.score), scoreA, 'the edit moved A to the live score');
    assert.equal(a.helpful_count, 1);
  });

  it('leaves a pre-migration ambiguous review unanchored through an edit, reading the live score', async () => {
    const { film, reviewA } = await marty();
    // What the backfill leaves for a review it could not place: no known watch.
    await t.sql(`update user_media set note_watch_event_id = null where id = $1`, [reviewA]);
    await call(`save_note($1, $2, $3, null, 'public'::note_visibility, true)`, [
      await op(),
      film,
      'A, rewritten',
    ]);
    const row = (
      await t.sql(`select note_watch_event_id from user_media where id = $1`, [reviewA])
    ).rows[0];
    assert.equal(row.note_watch_event_id, null);
    const live = (
      await t.sql(
        `select score_for(r.bucket, (r.position - bb.lo + 1)::integer, bb.size) as s
           from rankings r join lateral band_bounds(r.user_id, r.category, r.bucket) bb on true
          where r.user_id = $1 and r.media_item_id = $2`,
        [user, film],
      )
    ).rows[0].s;
    const a = (await reviewsFor(friend, film)).find((r) => r.id === reviewA);
    assert.equal(Number(a.score), Number(live));
  });

  it('refuses publishing A when its watch already carries a public watch review', async () => {
    const film = await movie(`Two on one ${seq}`);
    await call(`log_watched($1, $2, current_date, $3, 'private'::note_visibility, false)`, [
      await op(),
      film,
      'A, private',
    ]);
    await t.rankToCompletion(film, 'loved', async (pivot) => pivot);
    const [first] = await watches(film);
    await call(`set_watch_details($1, $2, $3, null)`, [await op(), first, 'watch 1, shared']);
    await share(first);
    await assert.rejects(
      async () =>
        call(`save_note($1, $2, $3, null, 'public'::note_visibility, false)`, [
          await op(),
          film,
          'A, now public',
        ]),
      /already has your review/i,
    );
    const rows = await reviewsFor(friend, film);
    assert.deepEqual(
      rows.map((r) => r.kind),
      ['watch'],
    );
  });

  it('shows no score for an unranked title review rather than inventing one', async () => {
    const film = await movie(`Unranked ${seq}`);
    await call(`log_watched($1, $2, null, $3, 'public'::note_visibility, false)`, [
      await op(),
      film,
      'Not ranked yet',
    ]);
    const rows = await reviewsFor(friend, film);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].score, null);
  });
});

// ---------------------------------------------------------------------------
// R24: viewings recorded in one transaction tie on recorded_at
// ---------------------------------------------------------------------------

/**
 * Runs fn with watch_events ids issued in descending order, so the first viewing recorded
 * sorts last by id: the case a uuid tie-break gets wrong.
 */
const withDescendingWatchIds = async (fn) => {
  await t.exec(`
    create sequence if not exists test_desc_watch_id;
    create or replace function test_desc_watch_id() returns uuid language sql as $f$
      select ('ffffffff-ffff-4fff-8fff-' ||
              lpad(to_hex(281474976710655 - nextval('test_desc_watch_id')), 12, '0'))::uuid
    $f$;
    grant execute on function test_desc_watch_id() to public;
    alter table watch_events alter column id set default test_desc_watch_id();
  `);
  try {
    return await fn();
  } finally {
    await t.exec(`alter table watch_events alter column id set default gen_random_uuid()`);
  }
};

/** Every viewing of the title takes the earliest one's recording time: one transaction. */
const tieRecordings = async (film) =>
  t.sql(
    `update watch_events set recorded_at = (select min(recorded_at) from watch_events
                                             where user_id = $1 and media_item_id = $2)
      where user_id = $1 and media_item_id = $2`,
    [user, film],
  );

describe('viewings recorded in one transaction', () => {
  it('keeps A its score, post, reaction and Helpful when its watch sorts last by id', async () => {
    const m = await withDescendingWatchIds(marty);
    const [idA] = (
      await t.sql(`select note_watch_event_id as id from user_media where id = $1`, [m.reviewA])
    ).rows.map((r) => r.id);
    assert.ok(idA > m.watchB && idA > m.watchC, 'the fixture did not sort A last');
    await tieRecordings(m.film);

    const rows = await reviewsFor(friend, m.film);
    const a = rows.find((r) => r.kind === 'title');
    assert.equal(a.id, m.reviewA);
    assert.equal(Number(a.score), m.scoreA);
    assert.equal(a.feed_event_id, m.postA);
    assert.equal(Number(a.reaction_count), 1);
    assert.equal(Number(a.helpful_count), 1);
    assert.equal(a.watch_number, 1);
    const b = rows.find((r) => r.kind === 'watch');
    assert.equal(b.watch_event_id, m.watchB);
    assert.equal(Number(b.score), m.scoreB);
    assert.equal(rows.length, 2, 'C must stay private');
  });

  /** A viewing with no post of its own, as an imported one has: only the first's could fill it. */
  const withoutOwnPost = async (film, watchEventId) =>
    t.sql(
      `delete from feed_events where actor_id = $1 and media_item_id = $2
          and type = 'title_ranked' and payload ->> 'watch_event_id' = $3`,
      [user, film, watchEventId],
    );
  const own = async (w) =>
    (await t.sql(`select _watch_post($1) as post, _watch_score($1) as score`, [w])).rows[0];

  it('gives none of A’s first-watch score or post to B or C', async () => {
    const m = await withDescendingWatchIds(marty);
    await tieRecordings(m.film);
    await withoutOwnPost(m.film, m.watchC);
    const c = await own(m.watchC);
    assert.equal(c.post, null, 'C took A’s post');
    assert.equal(c.score, null, 'C took A’s score');
    const b = await own(m.watchB);
    assert.notEqual(b.post, m.postA);
    assert.equal(Number(b.score), m.scoreB);
  });

  it('claims no first watch when nothing places one of the tied viewings', async () => {
    const m = await withDescendingWatchIds(marty);
    await tieRecordings(m.film);
    await withoutOwnPost(m.film, m.watchC);
    // A legacy title review the backfill could not place: nothing marks which tied viewing came first.
    await t.sql(`alter table user_media disable trigger user_media_anchor_review`);
    try {
      await t.sql(`update user_media set note_watch_event_id = null where id = $1`, [
        m.reviewA,
      ]);
    } finally {
      await t.sql(`alter table user_media enable trigger user_media_anchor_review`);
    }
    const [{ id }] = (await t.sql(`select _first_watch($1, $2) as id`, [user, m.film])).rows;
    assert.equal(id, null);
    for (const w of await watches(m.film)) {
      const r = await own(w);
      assert.notEqual(r.post, m.postA, 'a tied viewing took the legacy post');
      assert.notEqual(Number(r.score ?? NaN), m.scoreA, 'a tied viewing took the first score');
    }
    // The review itself still reads as before: unanchored, the live score and latest post.
    const a = (await reviewsFor(friend, m.film)).find((r) => r.kind === 'title');
    assert.equal(a.feed_event_id, m.postA);
  });

  it('still lets a distinct earlier recording win, whatever its date', async () => {
    const m = await withDescendingWatchIds(marty);
    // B is backdated before A; A was still recorded first, so A keeps the first watch.
    await call(`edit_watch_event($1, $2, current_date - 30, 'reader')`, [await op(), m.watchB]);
    const [{ id }] = (await t.sql(`select _first_watch($1, $2) as id`, [user, m.film])).rows;
    const [{ id: idA }] = (
      await t.sql(`select note_watch_event_id as id from user_media where id = $1`, [m.reviewA])
    ).rows;
    assert.equal(id, idA);
  });
});

// ---------------------------------------------------------------------------
// R14, R15: blocks and grants
// ---------------------------------------------------------------------------

describe('access', () => {
  it('shows a blocked or blocking account no watch review, either way', async () => {
    const { film } = await marty();
    await t.sql(`insert into blocks (blocker_id, blocked_id) values ($1, $2)`, [
      stranger,
      user,
    ]);
    assert.equal((await reviewsFor(stranger, film)).length, 0);
    assert.equal((await publicReviewsOf(stranger, user)).length, 0);
  });

  it('lets a reader report a shared watch review, never a private one or their own', async () => {
    const { watchB, watchC } = await marty();
    const filed = await as(friend, () =>
      t.errorFrom(`select report('review', $1, 'spam')`, [watchB]),
    );
    assert.equal(filed, null, `reporting B failed: ${filed?.message}`);
    const [{ owner }] = (
      await t.sql(
        `select subject_owner as owner from reports where subject_type = 'review' and subject_id = $1`,
        [watchB],
      )
    ).rows;
    assert.equal(owner, user);
    // A private viewing answers like a missing one, so the report path cannot detect it.
    const priv = await as(friend, () =>
      t.errorFrom(`select report('review', $1, 'spam')`, [watchC]),
    );
    const missing = await as(friend, () =>
      t.errorFrom(`select report('review', $1, 'spam')`, [crypto.randomUUID()]),
    );
    assert.equal(priv?.code, 'P0002');
    assert.equal(missing?.code, 'P0002');
    assert.equal(priv?.message, missing?.message);
    const self = await t.errorFrom(`select report('review', $1, 'spam')`, [watchB]);
    assert.equal(self?.code, '22023');
  });

  it('grants nothing to anon, and the vote table is deny-all', async () => {
    for (const fn of [
      'set_watch_sharing(uuid, uuid, note_visibility, boolean, text)',
      'set_watch_review_helpful(uuid, uuid, boolean)',
      'title_reviews_v3(uuid, text, integer)',
      'public_reviews_v2(uuid[], uuid[], integer)',
      'watch_reviews_for_posts(uuid[])',
    ]) {
      const { rows } = await t.sql(
        `select has_function_privilege('anon', $1, 'execute') as ok`,
        [fn],
      );
      assert.equal(rows[0].ok, false, `anon can execute ${fn}`);
    }
    for (const fn of ['_watch_score(uuid)', '_watch_post(uuid)']) {
      const { rows } = await t.sql(
        `select has_function_privilege('authenticated', $1, 'execute') as ok`,
        [fn],
      );
      assert.equal(rows[0].ok, false, `authenticated can execute ${fn}`);
    }
    const { watchB } = await marty();
    await as(stranger, async () =>
      call(`set_watch_review_helpful($1, $2, true)`, [await op(), watchB]),
    );
    const denied = await as(stranger, () =>
      t.errorFrom(`select * from watch_review_helpful_votes`),
    );
    assert.match(denied?.message ?? '', /permission denied/);
  });
});

// ---------------------------------------------------------------------------
// R26–R29: final review gaps (Dec 18)
// ---------------------------------------------------------------------------

describe('final review gaps', () => {
  /** A ranked with its public review, Helpful and a reaction; B shared with no post or placement; C private. */
  const aThenBareB = async () => {
    await anchors(3, 'loved');
    const film = await movie(`Bare B ${seq}`);
    await call(`log_watched($1, $2, current_date, $3, 'public'::note_visibility, true)`, [
      await op(),
      film,
      'A: the ending',
    ]);
    const first = await t.rankToCompletion(film, 'loved', async (_pivot, subject) => subject);
    const reviewA = (
      await t.sql(`select id from user_media where user_id = $1 and media_item_id = $2`, [
        user,
        film,
      ])
    ).rows[0].id;
    const [postA] = await posts(film);
    await as(friend, async () => {
      await call(`set_review_helpful($1, $2, true)`, [await op(), reviewA]);
      await call(`set_reaction($1, $2, 'love')`, [await op(), postA.id]);
    });
    const logB = await call(
      `log_rewatch_with_details($1, $2, current_date, 'today_default', $3, null)`,
      [await op(), film, 'B: kinder second time'],
    );
    await share(logB.watch_event_id);
    // A viewing with no post of its own, as an imported one has.
    await t.sql(
      `delete from feed_events where actor_id = $1 and media_item_id = $2
          and payload ->> 'watch_event_id' = $3`,
      [user, film, logB.watch_event_id],
    );
    const logC = await call(
      `log_rewatch_with_details($1, $2, current_date, 'today_default', $3, null)`,
      [await op(), film, 'C: only for me'],
    );
    const [{ id: watchA }] = (
      await t.sql(`select note_watch_event_id as id from user_media where id = $1`, [reviewA])
    ).rows;
    return {
      film,
      reviewA,
      postA: postA.id,
      scoreA: Number(first.score),
      watchA,
      watchB: logB.watch_event_id,
      watchC: logC.watch_event_id,
    };
  };

  it('R26: deleting A never gives a bare B A’s score, post, reactions or Helpful', async () => {
    const m = await aThenBareB();
    await call(`delete_watch_event($1, $2)`, [await op(), m.watchA]);

    const b = (
      await t.sql(`select _watch_post($1) as post, _watch_score($1) as score`, [m.watchB])
    ).rows[0];
    assert.equal(b.post, null, 'B took A’s post');
    assert.equal(b.score, null, 'B took A’s score');
    const rows = await reviewsFor(friend, m.film);
    const rowB = rows.find((r) => r.kind === 'watch');
    assert.equal(rowB.watch_event_id, m.watchB);
    assert.equal(rowB.feed_event_id, null);
    assert.equal(Number(rowB.reaction_count), 0);
    // A keeps its own post, reaction and Helpful.
    const rowA = rows.find((r) => r.kind === 'title');
    assert.equal(rowA.id, m.reviewA);
    assert.equal(rowA.feed_event_id, m.postA);
    assert.equal(Number(rowA.reaction_count), 1);
    assert.equal(Number(rowA.helpful_count), 1);
    assert.equal(rows.length, 2, 'C must stay private');
  });

  it('R27: the review count counts what the list shows: A and B, never C', async () => {
    const { film } = await marty();
    const count = async (who) =>
      as(
        who,
        async () => (await t.sql(`select title_review_count($1) as n`, [film])).rows[0].n,
      );
    assert.equal(await count(friend), (await reviewsFor(friend, film)).length);
    assert.equal(await count(friend), 2);
    await t.sql(`insert into blocks (blocker_id, blocked_id) values ($1, $2)`, [
      stranger,
      user,
    ]);
    assert.equal(await count(stranger), 0);
  });

  it('R28: a stale device’s details never overwrite a newer private note, and so never publish it', async () => {
    const { watchB } = await marty();
    const before = await storedNote(watchB);
    // Device 2 saves a private Y.
    await call(`set_watch_details($1, $2, $3)`, [await op(), watchB, 'Y: private now']);
    // Device 1, opened on the old text, changes companions and Shares.
    const stale = await t.errorFrom(`select set_watch_details($1, $2, $3, $4::uuid[], $5)`, [
      await op(),
      watchB,
      before,
      [],
      before,
    ]);
    assert.equal(stale?.code, '55000');
    const row = (
      await t.sql(`select note, note_visibility from watch_events where id = $1`, [watchB])
    ).rows[0];
    assert.equal(row.note, 'Y: private now');
    assert.equal(row.note_visibility, 'private');
    const publish = await t.errorFrom(`select set_watch_sharing($1, $2, 'public', false, $3)`, [
      await op(),
      watchB,
      before,
    ]);
    assert.equal(publish?.code, '55000');
    assert.equal(
      (
        await reviewsFor(
          friend,
          (await t.sql(`select media_item_id as m from watch_events where id = $1`, [watchB]))
            .rows[0].m,
        )
      ).some((r) => r.note === 'Y: private now'),
      false,
    );
    // The right expectation applies; no note expected is ''; an installed client sends none.
    await call(`set_watch_details($1, $2, $3, null, $4)`, [
      await op(),
      watchB,
      'Y2',
      'Y: private now',
    ]);
    assert.equal(await storedNote(watchB), 'Y2');
    await call(`set_watch_details($1, $2, $3)`, [await op(), watchB, 'Y3']);
    assert.equal(await storedNote(watchB), 'Y3');
  });

  it('R29: a shared first viewing’s review reaches its first post, which has no watch id', async () => {
    await anchors(3, 'loved');
    const film = await movie(`First shared ${seq}`);
    await call(`log_watched($1, $2, current_date, null, 'private'::note_visibility, false)`, [
      await op(),
      film,
    ]);
    await t.rankToCompletion(film, 'loved', async (_pivot, subject) => subject);
    const [first] = await watches(film);
    const [post] = await posts(film);
    assert.equal(post.payload.watch_event_id ?? null, null);
    await call(`set_watch_details($1, $2, $3)`, [await op(), first, 'First: shared']);
    await share(first);
    const rows = await as(
      friend,
      async () => (await t.sql(`select * from watch_reviews_for_posts($1)`, [[post.id]])).rows,
    );
    assert.equal(rows.length, 1);
    assert.equal(rows[0].note, 'First: shared');
    assert.equal(rows[0].watch_event_id, first);
  });
});

// ---------------------------------------------------------------------------
// R16: rollback
// ---------------------------------------------------------------------------

describe('rollback', () => {
  const rollbackSql = () =>
    readFile(
      join(here, '..', '..', 'docs', 'release', 'b403r', 'rollback-20261218000100.sql'),
      'utf8',
    );
  const migrationSql = () =>
    readFile(join(here, '..', 'migrations', '20261218000100_a_review_for_each_watch.sql'), 'utf8');

  it('is one transaction: the reload and the commit come after every restoration (B1225)', async () => {
    const statements = (await rollbackSql()).replace(/--[^\n]*/g, '');
    assert.equal((statements.match(/^\s*commit\s*;/gim) ?? []).length, 1, 'one commit');
    assert.match(statements.trimEnd(), /notify pgrst, 'reload schema';\s*commit;$/);
    const lastRestore = statements.lastIndexOf('create or replace function');
    assert.ok(lastRestore >= 0, 'a restoration');
    assert.ok(lastRestore < statements.lastIndexOf('notify pgrst'), 'reloaded after the last one');
  });

  // Re-applies the migration at its end, so the test after it starts as before.
  it('keeps a shared note private once an installed client edits it, through rollback and re-apply (B1225)', async () => {
    const { film, watchB } = await marty();
    await t.db.exec(await rollbackSql());

    // The trigger that takes an edited note private is kept.
    const { rows: triggers } = await t.sql(
      `select tgname from pg_trigger where tgname = 'watch_events_review_state'`,
    );
    assert.equal(triggers.length, 1);

    // The installed client rewrites B as a private note: its editor knows nothing of sharing.
    await call(`set_watch_details($1, $2, $3)`, [await op(), watchB, 'B: rewritten for me alone']);
    assert.equal(
      (await t.sql(`select note_visibility from watch_events where id = $1`, [watchB])).rows[0]
        .note_visibility,
      'private',
    );

    await t.db.exec(await migrationSql());

    const titleRows = await reviewsFor(friend, film);
    assert.ok(
      !titleRows.some((r) => r.note === 'B: rewritten for me alone'),
      'the private edit reached the title list',
    );
    const profileRows = await publicReviewsOf(friend, user);
    assert.ok(
      !profileRows.some((r) => r.note === 'B: rewritten for me alone'),
      'the private edit reached the profile',
    );
  });

  // Last: it takes the new functions away for the rest of this file's database.
  it('restores the older readers and keeps every review and vote', async () => {
    const { film, reviewA, watchB } = await marty();
    await as(stranger, async () =>
      call(`set_watch_review_helpful($1, $2, true)`, [await op(), watchB]),
    );
    const sql = await readFile(
      join(here, '..', '..', 'docs', 'release', 'b403r', 'rollback-20261218000100.sql'),
      'utf8',
    );
    await t.db.exec(sql);

    const rows = await as(
      friend,
      async () =>
        (await t.sql(`select * from title_reviews_v2($1, 'top_desc', 100)`, [film])).rows,
    );
    assert.deepEqual(
      rows.map((r) => r.id),
      [reviewA],
    );
    // The readers that only the new client calls are gone...
    const { rows: fns } = await t.sql(
      `select proname from pg_proc where proname in ('title_reviews_v3', 'public_reviews_v2', 'watch_reviews_for_posts', 'set_watch_sharing', 'set_watch_review_helpful')`,
    );
    assert.deepEqual(fns, []);
    // ...and nothing anyone wrote is.
    const kept = (
      await t.sql(`select note, note_visibility from watch_events where id = $1`, [watchB])
    ).rows[0];
    assert.equal(kept.note, 'B: kinder second time');
    assert.equal(kept.note_visibility, 'public');
    assert.equal(
      (
        await t.sql(
          `select count(*)::int as n from watch_review_helpful_votes where watch_event_id = $1`,
          [watchB],
        )
      ).rows[0].n,
      1,
    );
    assert.equal(
      (
        await t.sql(
          `select count(*)::int as n from review_helpful_votes where review_id = $1`,
          [reviewA],
        )
      ).rows[0].n,
      1,
    );
  });
});
