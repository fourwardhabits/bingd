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
});
