import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { after, before, describe, it } from 'node:test';

import { createTestDb } from './harness.mjs';

/**
 * `title_release_status` (20261203000100): the one read of release awareness the title
 * page makes. It must return the reader's own market and nothing else, stay read-only, and
 * say nothing to an anonymous caller.
 */
let t;
let seq = 0;
const at = (iso) => new Date(iso).toISOString();
const one = async (sql, params) => (await t.sql(`select ${sql} as r`, params)).rows[0].r;

before(async () => {
  t = await createTestDb();
});
after(async () => t?.close());

async function movie(title, releaseDate = '2031-06-01') {
  seq += 1;
  const { rows } = await t.sql(
    `insert into media_items (kind, tmdb_id, title, release_date, provenance)
     values ('movie', $1, $2, $3, 'tmdb') returning id`,
    [1_950_000_000 + seq, title, releaseDate],
  );
  return rows[0].id;
}

async function reader(region) {
  const id = await t.createUser({ username: `trs_${(seq += 1)}` });
  if (region !== undefined) {
    await t.sql(`insert into account_context (user_id, timezone, region) values ($1, 'UTC', $2)`, [
      id,
      region,
    ]);
  }
  return id;
}

const observe = async (id, regions, now, status = 'Post Production', readAt = now) => {
  await t.sql(
    `insert into release_subjects (media_item_id, subject_kind, next_check_at)
     values ($1, 'movie', $2) on conflict do nothing`,
    [id, at(now)],
  );
  return one(`release_observe($1::jsonb, $2::timestamptz)`, [
    JSON.stringify({ media_item_id: id, kind: 'movie', status, read_at: at(readAt), regions }),
    at(now),
  ]);
};

const statusAs = (u, id) => t.asUser(u, () => one(`title_release_status($1)`, [id]));

describe('title_release_status', () => {
  it('returns the TMDB read time behind the event, which can be far older than its ingestion', async () => {
    const id = await movie('Read Long Ago');
    const us = [{ region: 'US', theatrical: '2031-10-01', limited: null, digital: null, premiere: null }];
    await observe(id, us, '2031-05-01T00:00:00Z', 'Post Production', '2031-01-01T00:00:00Z');
    const s = await statusAs(await reader('US'), id);
    assert.equal(s.scheduled_date, '2031-10-01');
    assert.equal(new Date(s.read_at).toISOString(), '2031-01-01T00:00:00.000Z');
  });


  it('returns the US theatrical date to a US reader, with when it was confirmed', async () => {
    const id = await movie('Coming Soon');
    await observe(id, [{ region: 'US', theatrical: '2031-06-01', limited: null, digital: null, premiere: null }], '2031-05-01T00:00:00Z');
    const s = await statusAs(await reader('US'), id);
    assert.equal(s.state, 'scheduled');
    assert.equal(s.scheduled_date, '2031-06-01');
    assert.equal(s.region, 'US');
    assert.equal(s.viewer_region, 'US');
    assert.ok(s.observed_at);
    assert.equal(s.tmdb_status, 'Post Production');
  });

  it('defaults to the US event when the reader has reported no region', async () => {
    const id = await movie('Coming Soon 2');
    await observe(id, [{ region: 'US', theatrical: '2031-07-01', limited: null, digital: null, premiere: null }], '2031-05-01T00:00:00Z');
    const s = await statusAs(await reader(undefined), id);
    assert.equal(s.scheduled_date, '2031-07-01');
    assert.equal(s.viewer_region, null);
  });

  it('never gives another country’s date to a reader elsewhere', async () => {
    const id = await movie('Coming Soon 3');
    await observe(id, [{ region: 'US', theatrical: '2031-08-01', limited: null, digital: null, premiere: null }], '2031-05-01T00:00:00Z');
    const s = await statusAs(await reader('GB'), id);
    assert.equal(s.state, null);
    assert.equal(s.scheduled_date, null);
    assert.equal(s.region, 'GB');
    assert.equal(s.viewer_region, 'GB');
    // TMDB's status word is not a regional claim and still comes back.
    assert.equal(s.tmdb_status, 'Post Production');
  });

  it('reports a dateless film as announced, and an untracked one as nothing', async () => {
    const tbd = await movie('Untitled Sequel', null);
    await observe(tbd, [{ region: 'US', theatrical: null, limited: null, digital: null, premiere: null }], '2031-05-01T00:00:00Z');
    const u = await reader('US');
    const s = await statusAs(u, tbd);
    assert.equal(s.state, 'announced');
    assert.equal(s.scheduled_date, null);

    const untracked = await movie('Old Film', '1999-01-01');
    const none = await statusAs(u, untracked);
    assert.equal(none.state, null);
    assert.equal(none.tmdb_status, null);
  });

  it('says nothing to an anonymous caller and is not executable by anon', async () => {
    const id = await movie('Coming Soon 4');
    const error = await t.asAnon(() => t.errorFrom(`select title_release_status($1)`, [id]));
    assert.ok(error, 'anon must not execute it');
  });

  it('writes nothing', async () => {
    const id = await movie('Coming Soon 5');
    await observe(id, [{ region: 'US', theatrical: '2031-09-01', limited: null, digital: null, premiere: null }], '2031-05-01T00:00:00Z');
    const before = (await t.sql(`select count(*)::int n from release_event_log`)).rows[0].n;
    await statusAs(await reader('US'), id);
    const after2 = (await t.sql(`select count(*)::int n from release_event_log`)).rows[0].n;
    assert.equal(after2, before);
    const fn = (
      await t.sql(`select provolatile from pg_proc where proname = 'title_release_status'`)
    ).rows[0];
    assert.equal(fn.provolatile, 's');
  });
});

const migration = (name) => readFileSync(new URL(`../migrations/${name}`, import.meta.url), 'utf8');

describe('title_release_status upgrade from the applied #393 draft', () => {
  it('adds read_at to the historical function while retaining the original grants and security', async () => {
    const id = await movie('Upgrade Path');
    const us = [{ region: 'US', theatrical: '2031-10-01', limited: null, digital: null, premiere: null }];
    await observe(id, us, '2031-05-01T00:00:00Z', 'Post Production', '2031-01-01T00:00:00Z');
    const u = await reader('US');

    await t.exec(migration('20261203000100_a_release_date_the_title_page_can_read.sql'));
    const draft = await statusAs(u, id);
    assert.equal(draft.scheduled_date, '2031-10-01');
    assert.equal('read_at' in draft, false);

    await t.exec(migration('20261215000200_title_release_status_read_at.sql'));
    const upgraded = await statusAs(u, id);
    assert.equal(new Date(upgraded.read_at).toISOString(), '2031-01-01T00:00:00.000Z');
    const { rows } = await t.sql(
      `select has_function_privilege('anon', 'title_release_status(uuid)', 'execute') as anon,
              has_function_privilege('authenticated', 'title_release_status(uuid)', 'execute') as authed,
              (select prosecdef from pg_proc where proname = 'title_release_status') as secdef`,
    );
    assert.deepEqual(rows[0], { anon: false, authed: true, secdef: true });
  });
});

describe('title_release_status rollback', () => {
  it('is one drop, after which nothing else depends on it', async () => {
    await t.exec(`drop function if exists title_release_status(uuid);`);
    const left = (await t.sql(`select count(*)::int n from pg_proc where proname = 'title_release_status'`)).rows[0].n;
    assert.equal(left, 0);
  });
});
