/**
 * `claimFacet` / `putFacet` and a database that does not know the facet (IQA round 1).
 *
 * The `similar-title` action maps `UnknownFacet('similar_title')` to BG400, which the client
 * answers by reading `similar`. These pin the mapping's input: exactly Postgres'
 * check_violation on `media_cache_known_facet`, and nothing else, becomes `UnknownFacet`.
 */
import { assert, assertEquals, assertRejects } from '@std/assert';

import { claimFacet, putFacet, UnknownFacet, type Db } from './store.ts';

const dbAnswering = (error: { code?: string; message: string } | null, data: unknown = null) =>
  ({ rpc: () => Promise.resolve({ data, error }) }) as unknown as Db;

const CHECK = {
  code: '23514',
  message: 'new row for relation "media_cache" violates check constraint "media_cache_known_facet"',
};

Deno.test('the facet constraint refusing similar_title is UnknownFacet, on claim and on put', async () => {
  const claim = await assertRejects(() => claimFacet(dbAnswering(CHECK), 'id', 'similar_title'), UnknownFacet);
  assertEquals(claim.facet, 'similar_title');
  const put = await assertRejects(() => putFacet(dbAnswering(CHECK), 'id', 'similar_title', { ids: [] }), UnknownFacet);
  assertEquals(put.facet, 'similar_title');
});

Deno.test('every other failure stays an ordinary error (a BG500), never a silent fallback', async () => {
  for (const error of [
    { code: '23514', message: 'violates check constraint "something_else"' },
    { code: '42501', message: 'permission denied for function tmdb_claim_facet' },
    { message: 'fetch failed' },
  ]) {
    const got = await assertRejects(() => claimFacet(dbAnswering(error), 'id', 'similar_title'));
    assert(!(got instanceof UnknownFacet), error.message);
  }
});

Deno.test('a won and a lost claim are still true and false', async () => {
  assertEquals(await claimFacet(dbAnswering(null, true), 'id', 'similar_title'), true);
  assertEquals(await claimFacet(dbAnswering(null, false), 'id', 'similar_title'), false);
});
