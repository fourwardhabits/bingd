/**
 * tmdb-adapter's entry point, end to end (IQA round 2, 2026-12-19).
 *
 * The unit files prove the pieces: `_shared/auth.test.ts` the service-role decision,
 * `store.test.ts` the facet mapping, `similar-title.test.ts` the blend. None of them proved
 * that `index.ts` *wires* those pieces the way the reports say: that the bearer is read
 * from the header in any case, that all five maintenance actions refuse a forged
 * service_role token, that `UnknownFacet('similar_title')` becomes BG400 and not BG500, and
 * that `handleSimilarTitle` reaches TMDB through `tmdb.ts` with the blend's requests.
 *
 * So this runs the **real** handler. `Deno.serve`, `Deno.env.get` and `fetch` are replaced
 * before `index.ts` is imported; everything else is production code: `index.ts`, the real
 * `@supabase/supabase-js` client (`adminClient()` and `auth.getUser`), `store.ts`, `tmdb.ts`,
 * `similar-title.ts` and `_shared/auth.ts`. The fake is the network: PostgREST, GoTrue and
 * TMDB, answering the way they answer. The PostgREST error for a facet the database does
 * not know is `testdata/postgrest-check-violation.json`, whose every field the DB suite pins
 * against real Postgres. Nothing here needs a permission beyond what `functions:test` grants.
 *
 * Each Deno test file runs in its own isolate, so these stubs reach no other file.
 */
import { assert, assertEquals, assertExists } from '@std/assert';

import checkViolation from './testdata/postgrest-check-violation.json' with { type: 'json' };
import {
  BLEND,
  blendSimilar,
  discoveryPlan,
  discoverQuery,
  synopsisTopics,
  thematicKeywords,
  TITLE_SIGNALS_QUERY,
} from './similar-title.ts';

// ---------------------------------------------------------------------------
// The world the function runs in
// ---------------------------------------------------------------------------

const REF = 'abcdefghijklmnopqrst';
const SUPABASE_URL = `https://${REF}.supabase.co`;
const SERVICE_KEY = 'platform-injected-service-key';
const ANON_KEY = 'platform-anon-key';
const TMDB_TOKEN = 'tmdb-read-token';
const ENV: Record<string, string> = {
  SUPABASE_URL,
  SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY,
  SUPABASE_ANON_KEY: ANON_KEY,
  TMDB_ACCESS_TOKEN: TMDB_TOKEN,
};

const USER_TOKEN = 'a-signed-in-users-access-token';
const USER_ID = '00000000-0000-4000-8000-0000000000aa';
const FILM_ID = '00000000-0000-4000-8000-000000000042';
const FILM_TMDB = 42;

const b64url = (value: unknown) =>
  btoa(JSON.stringify(value)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const jwt = (claims: Record<string, unknown>) => `${b64url({ alg: 'HS256', typ: 'JWT' })}.${b64url(claims)}.c2lnbmF0dXJl`;
const inAnHour = () => Math.floor(Date.now() / 1000) + 3600;

/** Shaped exactly like a real service-role JWT for this project, and signed by nobody. */
const FORGED = jwt({ iss: 'supabase', ref: REF, role: 'service_role', exp: inAnHour() });
/** A different, genuine service-role JWT: PostgREST accepts it (a key-rotation state). */
const GENUINE = jwt({ iss: 'supabase', ref: REF, role: 'service_role', exp: inAnHour(), kid: 'rotated' });

type Seen = { method: string; url: URL; headers: Headers; body: unknown };

/** What the network was asked, and how it answers. Reset per test. */
const world = {
  seen: [] as Seen[],
  blendOn: true,
  claim: (_facet: string): Response => json(true),
  put: (_facet: string, _payload: unknown): Response => json('2026-12-26T00:00:00+00:00'),
  /** The `similar` facet as stored, for the switch-off copy. */
  similarIds: ['00000000-0000-4000-8000-0000000000b1', '00000000-0000-4000-8000-0000000000b2'] as string[] | null,
  reset() {
    this.seen = [];
    this.blendOn = true;
    this.claim = () => json(true);
    this.put = () => json('2026-12-26T00:00:00+00:00');
    this.similarIds = ['00000000-0000-4000-8000-0000000000b1', '00000000-0000-4000-8000-0000000000b2'];
  },
  tmdb() {
    return this.seen.filter((s) => s.url.hostname === 'api.themoviedb.org');
  },
  rpcs(name?: string) {
    return this.seen.filter((s) => s.url.pathname.startsWith('/rest/v1/rpc/') && (!name || s.url.pathname.endsWith(`/${name}`)));
  },
  confirmations() {
    return this.seen.filter((s) => s.url.pathname === '/rest/v1/app_config' && s.url.searchParams.get('select') === 'key');
  },
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

const film = (id: number, lang: string, genre_ids: number[]) => ({
  id,
  title: `Film ${id}`,
  original_title: `Film ${id}`,
  release_date: '2015-06-01',
  original_language: lang,
  genre_ids,
});

/** The source's provider lists, and what the two keyword legs recall. */
const RECOMMENDATIONS = [film(101, 'en', [10749]), film(102, 'en', [35, 10749]), film(103, 'te', [18])];
const SIMILAR = [film(103, 'te', [18]), film(104, 'en', [35])];
const KEYWORD_WORLDWIDE = [film(201, 'ko', [35, 18]), film(103, 'te', [18])];
const KEYWORD_LANGUAGE = [film(301, 'te', [35, 18]), film(103, 'te', [18])];
const SOURCE_DETAIL = {
  id: FILM_TMDB,
  original_language: 'te',
  genres: [{ id: 35, name: 'Comedy' }, { id: 18, name: 'Drama' }],
  keywords: { keywords: [{ id: 7, name: 'college' }, { id: 8, name: 'duringcreditsstinger' }, { id: 9, name: 'friendship' }] },
  recommendations: { results: RECOMMENDATIONS },
  similar: { results: SIMILAR },
};

function answerTmdb(url: URL): Response {
  const path = url.pathname.replace(/^\/3/, '');
  if (path === `/movie/${FILM_TMDB}`) return json(SOURCE_DETAIL);
  if (path === '/discover/movie') {
    // The keyword leg inside the language; the genre leg (and a worldwide leg) answer the other list.
    const keywordLeg = url.searchParams.has('with_keywords') && url.searchParams.has('with_original_language');
    return json({ results: keywordLeg ? KEYWORD_LANGUAGE : KEYWORD_WORLDWIDE });
  }
  if (path === '/genre/movie/list' || path === '/genre/tv/list') {
    return json({ genres: [{ id: 35, name: 'Comedy' }, { id: 18, name: 'Drama' }, { id: 10749, name: 'Romance' }] });
  }
  // The trending lists and the popular-performer pages: empty, which the job handles.
  return json({ results: [] });
}

function answerSupabase(seen: Seen): Response {
  const { url, method, headers, body } = seen;
  const bearer = (headers.get('Authorization') ?? '').replace(/^Bearer /, '');

  // GoTrue: who is this token?
  if (url.pathname === '/auth/v1/user') {
    return bearer === USER_TOKEN
      ? json({ id: USER_ID, aud: 'authenticated', role: 'authenticated', email: 'reader@example.com' })
      : json({ code: 403, error_code: 'bad_jwt', msg: 'invalid JWT: unable to parse or verify signature' }, 403);
  }

  // PostgREST authenticating a service-role JWT for `_shared/auth.ts` (path 2).
  if (url.pathname === '/rest/v1/app_config' && url.searchParams.get('select') === 'key') {
    return bearer === GENUINE || bearer === SERVICE_KEY
      ? json([])
      : json({ code: 'PGRST301', details: null, hint: null, message: 'JWSError JWSInvalidSignature' }, 401);
  }

  // Everything below is the function's own admin client, which holds the injected key.
  if (bearer !== SERVICE_KEY) return json({ code: 'PGRST301', message: 'unexpected credential' }, 401);

  if (method === 'POST' && url.pathname.startsWith('/rest/v1/rpc/')) {
    const name = url.pathname.slice('/rest/v1/rpc/'.length);
    const args = body as Record<string, unknown>;
    switch (name) {
      case 'tmdb_claim_facet':
        return world.claim(String(args.p_facet));
      case 'tmdb_put_facet':
        return world.put(String(args.p_facet), args.p_payload);
      case 'tmdb_note_request':
        return json(null);
      case 'tmdb_upsert_titles':
        return json(
          (args.p_items as { kind: string; tmdb_id: number }[]).map((row) => ({
            media_item_id: `00000000-0000-4000-8000-${String(row.tmdb_id).padStart(12, '0')}`,
            item_kind: row.kind,
            provider_id: row.tmdb_id,
          })),
        );
      case 'tmdb_put_list':
      case 'tmdb_put_people_index':
        return json(null);
    }
    return json({ code: 'PGRST202', message: `no fake for rpc ${name}` }, 404);
  }

  if (method === 'GET') {
    const table = url.pathname.slice('/rest/v1/'.length);
    if (table === 'media_items' && url.searchParams.get('id') === `eq.${FILM_ID}`) {
      return json([{ id: FILM_ID, kind: 'movie', tmdb_id: FILM_TMDB, parent_id: null, season_number: null }]);
    }
    if (table === 'app_config' && url.searchParams.get('key') === 'eq.similar.title_blend') {
      return json([{ value: { enabled: world.blendOn } }]);
    }
    if (table === 'media_cache' && url.searchParams.get('facet') === 'eq.similar') {
      return json(world.similarIds ? [{ payload: { ids: world.similarIds } }] : []);
    }
    if (['media_refresh_due', 'season_hydration_due', 'tmdb_enrich_due'].includes(table)) return json([]);
  }
  return json({ code: 'PGRST205', message: `no fake for ${method} ${url.pathname}` }, 404);
}

// ---------------------------------------------------------------------------
// The function, loaded under the fakes
// ---------------------------------------------------------------------------

type Handler = (req: Request) => Response | Promise<Response>;
let handler: Handler | null = null;

(Deno.env as unknown as { get: (name: string) => string | undefined }).get = (name) => ENV[name];
(Deno as unknown as { serve: (h: Handler) => unknown }).serve = (h) => {
  handler = h;
  return { finished: Promise.resolve(), shutdown: () => Promise.resolve(), ref() {}, unref() {} };
};
globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const request = new Request(input, init);
  const text = request.method === 'GET' || request.method === 'HEAD' ? '' : await request.text();
  let body: unknown = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  const seen: Seen = { method: request.method, url: new URL(request.url), headers: request.headers, body };
  world.seen.push(seen);
  return seen.url.hostname === 'api.themoviedb.org' ? answerTmdb(seen.url) : answerSupabase(seen);
}) as typeof fetch;

await import('./index.ts');

async function call(body: Record<string, unknown>, authorization?: string) {
  assertExists(handler, 'index.ts registered its handler with Deno.serve');
  const headers = new Headers({ 'Content-Type': 'application/json' });
  if (authorization !== undefined) headers.set('Authorization', authorization);
  const response = await handler(new Request('http://localhost/functions/v1/tmdb-adapter', { method: 'POST', headers, body: JSON.stringify(body) }));
  return { status: response.status, body: await response.json() };
}

/** Silences the function's own log lines for one call, and hands them back. */
async function quietly<T>(fn: () => Promise<T>): Promise<{ result: T; logged: string[] }> {
  const logged: string[] = [];
  const saved = { warn: console.warn, error: console.error };
  console.warn = (...args: unknown[]) => void logged.push(args.map(String).join(' '));
  console.error = (...args: unknown[]) => void logged.push(args.map(String).join(' '));
  try {
    return { result: await fn(), logged };
  } finally {
    Object.assign(console, saved);
  }
}

const checkViolationResponse = () => json(checkViolation.body, checkViolation.status);

// ---------------------------------------------------------------------------
// S3: a database without `similar_title` is BG400, never BG500
// ---------------------------------------------------------------------------

Deno.test('S3: the claim refused by media_cache_known_facet (the real PostgREST body) answers BG400, not BG500', async () => {
  world.reset();
  world.claim = (facet) => (facet === 'similar_title' ? checkViolationResponse() : json(true));
  const { status, body } = await call({ action: 'similar-title', mediaItemId: FILM_ID }, `Bearer ${USER_TOKEN}`);
  assertEquals(status, 400);
  assertEquals(body.error.code, 'BG400');
  assertEquals(world.tmdb().length, 0, 'the claim is the first write: no provider request');
  assertEquals(world.rpcs('tmdb_note_request').length, 0, 'and nothing charged');
});

Deno.test('S3, mid-rollback: the write refused after a won claim answers BG400 too (putFacet maps UnknownFacet)', async () => {
  world.reset();
  world.put = (facet) => (facet === 'similar_title' ? checkViolationResponse() : json('2026-12-26T00:00:00+00:00'));
  const { status, body } = await call({ action: 'similar-title', mediaItemId: FILM_ID }, `Bearer ${USER_TOKEN}`);
  assertEquals(status, 400, JSON.stringify(body));
  assertEquals(body.error.code, 'BG400');
  assertEquals(world.rpcs('tmdb_put_facet').length, 1, 'it got as far as the write');
  assertEquals(world.tmdb().length, 3, 'the provider half ran');
});

Deno.test('S3, switch off, mid-rollback: the copy refused at the write is BG400 as well', async () => {
  world.reset();
  world.blendOn = false;
  world.claim = (facet) => json(facet !== 'similar'); // `similar` is warm and held: nothing to fetch
  world.put = (facet) => (facet === 'similar_title' ? checkViolationResponse() : json('2026-12-26T00:00:00+00:00'));
  const { status, body } = await call({ action: 'similar-title', mediaItemId: FILM_ID }, `Bearer ${USER_TOKEN}`);
  assertEquals([status, body.error?.code], [400, 'BG400']);
  assertEquals(world.tmdb().length, 0);
});

Deno.test('S3 is narrow: any other database failure on the facet stays a BG500, never a silent fallback', async () => {
  for (const refusal of [
    { code: '23514', details: null, hint: null, message: 'new row for relation "media_cache" violates check constraint "some_other_check"' },
    { code: '42501', details: null, hint: null, message: 'permission denied for function tmdb_put_facet' },
    { ...checkViolation.body, code: '23505' }, // the right name, the wrong SQLSTATE
  ]) {
    world.reset();
    world.put = () => json(refusal, 400);
    const { result } = await quietly(() => call({ action: 'similar-title', mediaItemId: FILM_ID }, `Bearer ${USER_TOKEN}`));
    assertEquals([result.status, result.body.error?.code], [500, 'BG500'], refusal.message);
  }
});

// ---------------------------------------------------------------------------
// S4: handleSimilarTitle reaches TMDB through tmdb.ts with the blend's requests
// ---------------------------------------------------------------------------

Deno.test('S4: switch on, a cold film costs three charged TMDB requests, with the shared query, and stores the blend in order', async () => {
  world.reset();
  const { status, body } = await call({ action: 'similar-title', mediaItemId: FILM_ID }, `Bearer ${USER_TOKEN}`);
  assertEquals(status, 200, JSON.stringify(body));
  assertEquals(body.source, 'blend');

  // Exactly the three requests `fillTitleBlend` makes on this lineage, each with tmdb.ts's
  // base parameters plus the shared blend query, authenticated by the read token in a header.
  // The source has two thematic keywords, fewer than `BLEND.fullTheme`, so the staging
  // discovery plan keeps both `/discover` legs inside its language: the keywords, then its
  // genres together.
  const requests = world.tmdb();
  const query = (x: Seen) => Object.fromEntries(x.url.searchParams);
  assertEquals(requests.map((x) => x.url.pathname), ['/3/movie/42', '/3/discover/movie', '/3/discover/movie']);
  const plan = discoveryPlan(thematicKeywords(SOURCE_DETAIL.keywords.keywords), 'te', [35, 18], synopsisTopics(undefined));
  assertEquals(plan.map((leg) => leg.leg), ['keywordLanguage', 'genreLanguage']);
  const discovers = requests.slice(1).sort((a, b) => Number(a.url.searchParams.has('with_genres')) - Number(b.url.searchParams.has('with_genres')));
  assertEquals(query(requests[0]), { language: 'en-US', ...TITLE_SIGNALS_QUERY });
  plan.forEach((leg, i) => assertEquals(query(discovers[i]), { language: 'en-US', ...discoverQuery(leg.filters) }));
  assertEquals(query(discovers[0]), { language: 'en-US', include_adult: 'false', sort_by: 'vote_count.desc', page: '1', with_keywords: '7|9', with_original_language: 'te' });
  assertEquals(query(discovers[1]), { language: 'en-US', include_adult: 'false', sort_by: 'vote_count.desc', page: '1', with_genres: '35,18', with_original_language: 'te' });
  for (const x of requests) {
    assertEquals(x.headers.get('Authorization'), `Bearer ${TMDB_TOKEN}`);
    assert(!x.url.searchParams.has('api_key'), 'a token in a header, never a key in a URL');
  }
  assertEquals(world.rpcs('tmdb_note_request').length, 3, 'one charge per outbound request');
  assertEquals((world.rpcs('tmdb_note_request')[0].body as { p_user_id: string }).p_user_id, USER_ID);

  // The facet holds the blend's own order, resolved to catalogue ids. The fake answers the
  // keyword leg with KEYWORD_LANGUAGE and the genre leg with KEYWORD_WORLDWIDE.
  const expected = blendSimilar(
    { id: FILM_TMDB, genreIds: [35, 18], originalLanguage: 'te', overview: null, keywordCount: plan.keywords },
    { recommendations: RECOMMENDATIONS, similar: SIMILAR, keywordGlobal: [], keywordLanguage: KEYWORD_LANGUAGE, genreLanguage: KEYWORD_WORLDWIDE },
  ).map((x) => `00000000-0000-4000-8000-${String(x.id).padStart(12, '0')}`);
  const [put] = world.rpcs('tmdb_put_facet');
  assertEquals((put.body as { p_facet: string }).p_facet, 'similar_title');
  assertEquals((put.body as { p_payload: unknown }).p_payload, { ids: expected, source: 'blend', keywords: 2 });
  assert(expected.length > 0 && expected.length <= BLEND.size);
  assertEquals(body.written, expected.length);
});

Deno.test('S4: switch off copies `similar` and asks TMDB nothing', async () => {
  world.reset();
  world.blendOn = false;
  world.claim = (facet) => json(facet !== 'similar');
  const { status, body } = await call({ action: 'similar-title', mediaItemId: FILM_ID }, `Bearer ${USER_TOKEN}`);
  assertEquals([status, body.source, body.written], [200, 'similar', 2]);
  assertEquals(world.tmdb().length, 0);
  const [put] = world.rpcs('tmdb_put_facet');
  assertEquals((put.body as { p_payload: unknown }).p_payload, { ids: world.similarIds, source: 'similar' });
});

// ---------------------------------------------------------------------------
// K1: the five service-role actions, through the real header and the real resolver
// ---------------------------------------------------------------------------

const SERVICE_ACTIONS: Record<string, Record<string, unknown>> = {
  trending: { action: 'trending' },
  enrich: { action: 'enrich', ids: [] },
  refresh: { action: 'refresh', limit: 5 },
  'hydrate-seasons': { action: 'hydrate-seasons', limit: 5 },
  'release-refresh': { action: 'release-refresh', ids: [] },
};

Deno.test('K1 REGRESSION: a forged service_role JWT is refused by all five service-role actions (BG401), and does nothing', async () => {
  for (const [action, body] of Object.entries(SERVICE_ACTIONS)) {
    for (const authorization of [`Bearer ${FORGED}`, `bearer ${FORGED}`]) {
      world.reset();
      const { result, logged } = await quietly(() => call(body, authorization));
      assertEquals([result.status, result.body.error?.code], [401, 'BG401'], `${action} ${authorization.slice(0, 7)}`);
      assertEquals(world.tmdb().length, 0, `${action}: no provider request`);
      assertEquals(world.rpcs().length, 0, `${action}: no write`);
      assert(logged.some((line) => /token claiming service_role was not confirmed/.test(line)), 'said out loud');
      assert(logged.every((line) => !line.includes(FORGED)), 'without the token');
    }
  }
});

Deno.test('K1: a replayed forged token is checked with PostgREST once a minute, not once per call', async () => {
  world.reset();
  const replay = jwt({ iss: 'supabase', ref: REF, role: 'service_role', exp: inAnHour(), jti: 'replayed' });
  for (let i = 0; i < 5; i += 1) await quietly(() => call(SERVICE_ACTIONS.enrich, `Bearer ${replay}`));
  assertEquals(world.confirmations().length, 1);
});

Deno.test('K1: a signed-in user is not the service role (BG403 on every service-role action)', async () => {
  for (const [action, body] of Object.entries(SERVICE_ACTIONS)) {
    world.reset();
    const { status, body: answer } = await call(body, `Bearer ${USER_TOKEN}`);
    assertEquals([status, answer.error?.code], [403, 'BG403'], action);
    assertEquals(world.tmdb().length, 0);
  }
});

Deno.test('K1: the injected key is accepted by all five, whatever the case of "Bearer", without asking PostgREST', async () => {
  for (const [action, body] of Object.entries(SERVICE_ACTIONS)) {
    for (const authorization of [`Bearer ${SERVICE_KEY}`, `bearer ${SERVICE_KEY}`, `BEARER\t${SERVICE_KEY}`, `Bearer   ${SERVICE_KEY}  `]) {
      world.reset();
      const { status, body: answer } = await call(body, authorization);
      assertEquals(status, 200, `${action} with ${JSON.stringify(authorization.slice(0, 8))}: ${JSON.stringify(answer)}`);
      assertEquals(answer.action, action);
      assertEquals(world.confirmations().length, 0, 'path 1 needs no request');
    }
  }
});

Deno.test('K1: a genuine service-role JWT that is not the injected key is accepted once PostgREST vouches for it', async () => {
  world.reset();
  for (const [action, body] of Object.entries(SERVICE_ACTIONS)) {
    const { status, body: answer } = await call(body, `Bearer ${GENUINE}`);
    assertEquals([status, answer.action], [200, action]);
  }
  assertEquals(world.confirmations().length, 1, 'confirmed once, then from the cache');
  assertEquals(world.confirmations()[0].headers.get('apikey'), ANON_KEY);
});

Deno.test('K1: no token, or a scheme with nothing after it, is BG401 before anything runs', async () => {
  for (const authorization of [undefined, '', 'Bearer', 'Bearer   ']) {
    world.reset();
    const { result } = await quietly(() => call(SERVICE_ACTIONS.trending, authorization));
    assertEquals([result.status, result.body.error?.code], [401, 'BG401'], String(authorization));
    assertEquals(world.tmdb().length + world.rpcs().length, 0);
  }
});
