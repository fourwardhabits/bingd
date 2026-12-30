/* global Deno */
import assert from 'node:assert/strict';
// Pure in-memory API fixtures. Deno runs without --allow-net or --allow-env.
let handler,
  mode,
  queries = [],
  writes = [],
  n = 0;
const fixture = {
  SUPABASE_URL: 'https://example.invalid',
  SUPABASE_SERVICE_ROLE_KEY: 'offline-demo',
  TMDB_API_KEY: 'fixture',
};
Deno.env.get = (k) => fixture[k];
Deno.serve = (fn) => {
  handler = fn;
};
globalThis.fetch = async (input, init) => {
  const req = new Request(input, init),
    u = new URL(req.url),
    rpc = u.pathname.split('/').at(-1);
  if (u.hostname === 'api.themoviedb.org') {
    queries.push(u.searchParams.get('query'));
    if (mode === 'retry') return new Response(null, { status: 429 });
    return Response.json({
      results:
        mode === 'empty'
          ? []
          : [
              {
                id: 42,
                title: 'Sample Movie',
                original_title: 'Sample Movie',
                release_date: '2012-06-30',
                popularity: 12,
              },
            ],
    });
  }
  assert.equal(u.hostname, 'example.invalid');
  const params = await req.json();
  if (rpc === '_import_provider_claim')
    return Response.json(
      mode === 'idle'
        ? []
        : [{ row_id: 'row1', name: 'Sample Movie', year: 2012, provider: 'letterboxd' }],
    );
  if (rpc === 'tmdb_upsert_titles') {
    n++;
    assert.equal(params.p_items.length, 1);
    return Response.json([{ media_item_id: 'movie1' }]);
  }
  if (rpc === '_import_provider_resolve') {
    writes.push(params);
    return Response.json('matched');
  }
  throw new Error('Unexpected RPC ' + rpc);
};
await import('../functions/letterboxd-import/index.ts');
async function tick(s) {
  mode = s;
  writes = [];
  queries = [];
  n = 0;
  const out = await handler(
    new Request('https://example.invalid', {
      method: 'POST',
      headers: { Authorization: 'Bearer offline-demo' },
    }),
  );
  const body = await out.json();
  assert.equal(out.status, 200, JSON.stringify(body));
  console.log(mode, body.status, body.claimed, body.matched, body.failed);
  return body;
}
assert.equal((await tick('idle')).claimed, 0);
assert.equal(queries.length, 0);
assert.equal((await tick('match')).matched, 1);
assert.equal(n, 1);
assert.deepEqual(writes, [{ p_row_id: 'row1', p_media_item_id: 'movie1', p_final: false }]);
assert.equal((await tick('empty')).matched, 0);
assert.deepEqual(writes, [{ p_row_id: 'row1', p_media_item_id: null, p_final: true }]);
let retry = await tick('retry');
assert.equal(retry.rateLimited, true);
assert.equal(retry.failed, 1);
assert.deepEqual(writes, []);
console.log('PASS idle, match, empty, rate-limited. No external services used.');
