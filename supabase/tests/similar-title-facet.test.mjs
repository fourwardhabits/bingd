import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { createTestDb } from './harness.mjs';

/**
 * `similar_title`, 20261212000100 (GitHub #398).
 *
 * The title page gets its own Similar facet so that For You's `similar` is never
 * reordered. What must hold:
 *   - the new facet is writable and claimable, with `similar`'s one-week TTL;
 *   - writing it leaves `similar` exactly as it was;
 *   - the switch ships off;
 *   - the rollback removes the facet and the switch, and leaves `similar` alone.
 */

const here = dirname(fileURLToPath(import.meta.url));
const rollbackPath = join(here, '..', '..', 'docs', 'release', 'similar-title', 'rollback-20261212000100.sql');
const migrationPath = join(here, '..', 'migrations', '20261212000100_a_similar_list_for_the_title_page.sql');
const checkViolationPath = join(here, '..', 'functions', 'tmdb-adapter', 'testdata', 'postgrest-check-violation.json');

let t;
let film;

const row = async (id, facet) => {
  const { rows } = await t.sql(
    `select payload, round(extract(epoch from (expires_at - fetched_at)) / 3600) as hours
       from media_cache where media_item_id = $1 and facet = $2`,
    [id, facet],
  );
  return rows[0] ?? null;
};

before(async () => {
  t = await createTestDb();
  const { rows } = await t.sql(
    `insert into media_items (kind, title) values ('movie', 'Similar Title Test') returning id`,
  );
  film = rows[0].id;
});

after(async () => {
  await t?.close();
});

describe('the similar_title facet', () => {
  it('ships with the switch off', async () => {
    const { rows } = await t.sql(`select value from app_config where key = 'similar.title_blend'`);
    assert.deepEqual(rows[0].value, { enabled: false });
  });

  it('is claimable and writable with a one-week TTL, like similar', async () => {
    const { rows } = await t.sql(`select tmdb_claim_facet($1, 'similar_title') as won`, [film]);
    assert.equal(rows[0].won, true);
    await t.sql(`select tmdb_put_facet($1, 'similar_title', $2::jsonb)`, [
      film,
      JSON.stringify({ ids: [], source: 'blend' }),
    ]);
    const got = await row(film, 'similar_title');
    assert.deepEqual(got.payload, { ids: [], source: 'blend' });
    assert.equal(Number(got.hours), 168);
  });

  it('never touches similar, the For You facet', async () => {
    await t.sql(`select tmdb_put_facet($1, 'similar', $2::jsonb)`, [
      film,
      JSON.stringify({ ids: ['a', 'b'] }),
    ]);
    await t.sql(`select tmdb_put_facet($1, 'similar_title', $2::jsonb)`, [
      film,
      JSON.stringify({ ids: ['b', 'c'], source: 'blend' }),
    ]);
    assert.deepEqual((await row(film, 'similar')).payload, { ids: ['a', 'b'] });
  });

  it('still refuses an unknown facet', async () => {
    await assert.rejects(
      t.sql(`insert into media_cache (media_item_id, facet, payload) values ($1, 'nonsense', '{}')`, [film]),
    );
  });

  // IQA round 1: the migration is safe to apply twice, and a second run does not undo an
  // operator's switch or the facet rows already written.
  it('is idempotent: re-applying the migration keeps the switch as set and the facet rows', async () => {
    await t.sql(`update app_config set value = '{"enabled": true}' where key = 'similar.title_blend'`);
    await t.exec(await readFile(migrationPath, 'utf8'));
    const { rows } = await t.sql(`select value from app_config where key = 'similar.title_blend'`);
    assert.deepEqual(rows[0].value, { enabled: true }, 'on conflict do nothing: the operator\'s switch stands');
    assert.deepEqual((await row(film, 'similar_title')).payload, { ids: ['b', 'c'], source: 'blend' });
    const ttl = await t.sql(`select (value ->> 'similar_title')::int as h from app_config where key = 'tmdb.cache_ttl_hours'`);
    assert.equal(ttl.rows[0].h, 168);
    await t.sql(`update app_config set value = '{"enabled": false}' where key = 'similar.title_blend'`);
  });
});

describe('rollback', () => {
  it('removes the facet and the switch and keeps similar', async () => {
    await t.exec(await readFile(rollbackPath, 'utf8'));
    assert.equal(await row(film, 'similar_title'), null);
    assert.deepEqual((await row(film, 'similar')).payload, { ids: ['a', 'b'] });
    const { rows } = await t.sql(`select count(*)::int as n from app_config where key = 'similar.title_blend'`);
    assert.equal(rows[0].n, 0);
    await assert.rejects(
      t.sql(`insert into media_cache (media_item_id, facet, payload) values ($1, 'similar_title', '{}')`, [film]),
    );
  });

  // IQA round 1: what an adapter that still has `similar-title` meets after this rollback.
  // `store.ts` turns exactly this (SQLSTATE 23514 on media_cache_known_facet) into
  // UnknownFacet, the action answers BG400, and the client reads `similar` instead of
  // showing an error. Pinned here against real Postgres, not a hand-written error object.
  it('leaves tmdb_claim_facet refusing similar_title with check_violation on media_cache_known_facet', async () => {
    await assert.rejects(t.sql(`select tmdb_claim_facet($1, 'similar_title')`, [film]), (error) => {
      assert.equal(error.code, '23514');
      assert.match(error.message, /media_cache_known_facet/);
      return true;
    });
    // `similar` is still claimable: For You is untouched by the rollback.
    await t.sql(`update media_cache set expires_at = now() - interval '1 second' where media_item_id = $1 and facet = 'similar'`, [film]);
    const { rows } = await t.sql(`select tmdb_claim_facet($1, 'similar') as won`, [film]);
    assert.equal(rows[0].won, true);
  });

  // IQA round 2: the rollback can also land *between* the claim and the write. Then it is
  // tmdb_put_facet that meets the constraint, and store.ts maps it the same way. And the
  // error's shape, field by field, is the PostgREST body the adapter's handler test feeds
  // through the real supabase-js client (`testdata/postgrest-check-violation.json`): the
  // constraint's name is in `message` and in no other field PostgREST forwards.
  it('leaves tmdb_put_facet refusing similar_title the same way, field for field as the adapter test assumes', async () => {
    const fixture = JSON.parse(await readFile(checkViolationPath, 'utf8')).body;
    for (const call of [
      `select tmdb_claim_facet($1, 'similar_title')`,
      `select tmdb_put_facet($1, 'similar_title', '{"ids": []}'::jsonb)`,
    ]) {
      await assert.rejects(t.sql(call, [film]), (error) => {
        assert.equal(error.code, fixture.code, call);
        assert.equal(error.message, fixture.message, call);
        assert.equal(error.hint ?? null, fixture.hint, call);
        assert.match(error.detail, /^Failing row contains \(/, call);
        assert.match(fixture.details, /^Failing row contains \(/);
        // `constraint` is a Postgres field PostgREST does not forward, so it cannot be read.
        assert.equal(error.constraint, 'media_cache_known_facet');
        assert.ok(!String(error.detail).includes('media_cache_known_facet'), 'not in details');
        return true;
      });
    }
  });

  it('is re-runnable: a second rollback changes nothing and does not fail', async () => {
    await t.exec(await readFile(rollbackPath, 'utf8'));
    const { rows } = await t.sql(`select count(*)::int as n from app_config where key = 'similar.title_blend'`);
    assert.equal(rows[0].n, 0);
  });
});
