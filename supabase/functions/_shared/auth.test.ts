/**
 * The shared service-role decision (`_shared/auth.ts`): IQA round 1 in `tmdb-adapter`,
 * moved and extended in round 2 (2026-12-19) for `push-sender` and `letterboxd-import`.
 *
 * Every token here is synthetic. The "signatures" are junk on purpose: what is being
 * proven is that this module never accepts a service-role claim on its own say-so, which
 * is what all three functions used to do whenever `verify_jwt` was not in front of them.
 *
 * Run with:
 *   npx deno test --config supabase/functions/tmdb-adapter/deno.json supabase/functions/_shared
 */
import { assert, assertEquals, assertRejects } from '@std/assert';

import {
  bearerToken,
  CONFIRMATIONS_PER_MINUTE,
  createServiceRoleResolver,
  ExpiringSet,
  postgrestConfirms,
  projectRefOf,
  REFUSAL_CACHE_SIZE,
  REFUSAL_TTL_MS,
  sameSecret,
  serviceRoleResolverFromEnv,
  serviceRoleShapeProblem,
} from './auth.ts';

const REF = 'abcdefghijklmnopqrst';
const OTHER = 'tsrqponmlkjihgfedcba';
const NOW = Date.UTC(2026, 11, 19, 12, 0, 0);

const b64url = (value: unknown) =>
  btoa(JSON.stringify(value)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** A JWT-shaped string with whatever header and claims a test needs, and a junk signature. */
const jwt = (claims: Record<string, unknown>, header: Record<string, unknown> = { alg: 'HS256', typ: 'JWT' }, sig = 'c2lnbmF0dXJl') =>
  `${b64url(header)}.${b64url(claims)}.${sig}`;

const serviceClaims = { role: 'service_role', ref: REF, iss: 'supabase', exp: NOW / 1000 + 3600 };

/** A resolver whose `confirm` answers `verdict` and counts how often it was asked. */
function resolver(verdict: boolean | 'throw', serviceKey = 'the-injected-service-key') {
  let asked = 0;
  let clock = NOW;
  const isServiceRole = createServiceRoleResolver({
    serviceKey,
    projectRef: REF,
    now: () => clock,
    confirm: () => {
      asked += 1;
      return verdict === 'throw' ? Promise.reject(new Error('network')) : Promise.resolve(verdict);
    },
  });
  return {
    isServiceRole,
    asked: () => asked,
    advance: (ms: number) => {
      clock += ms;
    },
  };
}

Deno.test('the injected key is the service role, without asking anybody', async () => {
  const r = resolver(false);
  assert(await r.isServiceRole('the-injected-service-key'));
  assertEquals(r.asked(), 0);
});

Deno.test('REGRESSION: a forged service_role JWT is refused when the platform does not vouch for it', async () => {
  // Exactly what the old `claimsServiceRole` accepted: a payload saying service_role and a
  // signature nobody checked. With verify_jwt off it reached the function, and it was in.
  const forged = jwt(serviceClaims);
  const r = resolver(false);
  assertEquals(await r.isServiceRole(forged), false);
  assertEquals(r.asked(), 1, 'the platform was asked, and said no');
});

Deno.test('a confirmation that fails or throws is a refusal (fail closed)', async () => {
  const r = resolver('throw');
  assertEquals(await r.isServiceRole(jwt(serviceClaims)), false);
});

Deno.test('shape refusals cost no platform round trip', async () => {
  const r = resolver(true);
  const cases: [string, string][] = [
    [jwt(serviceClaims, { alg: 'none', typ: 'JWT' }), 'algorithm refused'],
    [jwt(serviceClaims, { typ: 'JWT' }), 'algorithm refused'],
    [jwt(serviceClaims, { alg: 'HS256' }, ''), 'unsigned'],
    [jwt({ ...serviceClaims, role: 'anon' }), 'not the service role'],
    [jwt({ ...serviceClaims, role: 'authenticated', sub: 'u' }), 'not the service role'],
    [jwt({ ...serviceClaims, exp: NOW / 1000 - 1 }), 'expired'],
    [jwt({ ...serviceClaims, exp: 'never' }), 'unreadable expiry'],
    [jwt({ ...serviceClaims, ref: OTHER }), 'another project'],
    ['sb_secret_not_a_jwt', 'not a JWT'],
    ['a.b', 'not a JWT'],
    ['!!!.@@@.sig', 'unreadable header'],
    [`${b64url({ alg: 'HS256' })}.${b64url([1, 2])}.sig`, 'unreadable payload'],
  ];
  for (const [token, why] of cases) {
    assertEquals(serviceRoleShapeProblem(token, { projectRef: REF, now: () => NOW }), why, token);
    assertEquals(await r.isServiceRole(token), false, why);
  }
  assertEquals(r.asked(), 0);
});

Deno.test('a well-formed service_role JWT the platform accepts is the service role, cached until it lapses', async () => {
  const r = resolver(true);
  const token = jwt(serviceClaims);
  assert(await r.isServiceRole(token));
  assert(await r.isServiceRole(token));
  assertEquals(r.asked(), 1, 'confirmed once, then served from the cache');

  r.advance(10 * 60_000 + 1);
  assert(await r.isServiceRole(token));
  assertEquals(r.asked(), 2, 'the cache lasts ten minutes at most');
});

Deno.test('the confirmation never outlives the token', async () => {
  const r = resolver(true);
  const token = jwt({ ...serviceClaims, exp: NOW / 1000 + 60 });
  assert(await r.isServiceRole(token));
  r.advance(61_000);
  // Expired now: refused on shape, before the cache or the platform is consulted.
  assertEquals(await r.isServiceRole(token), false);
  assertEquals(r.asked(), 1);
});

Deno.test('no injected key: nothing matches by equality, not even an empty token', async () => {
  const r = resolver(false, '');
  assertEquals(await r.isServiceRole(''), false);
  assertEquals(await r.isServiceRole('anything'), false);
  const unset = createServiceRoleResolver({ serviceKey: undefined, projectRef: REF, confirm: () => Promise.resolve(false) });
  assertEquals(await unset('undefined'), false);
});

Deno.test('a token without a ref claim is still confirmed by the platform, not trusted', async () => {
  const r = resolver(false);
  const { ref: _ref, ...noRef } = serviceClaims;
  assertEquals(await r.isServiceRole(jwt(noRef)), false);
  assertEquals(r.asked(), 1);
});

Deno.test('sameSecret is equality, whatever the lengths', async () => {
  assert(await sameSecret('abc', 'abc'));
  assertEquals(await sameSecret('abc', 'abd'), false);
  assertEquals(await sameSecret('abc', 'abcd'), false);
  assertEquals(await sameSecret('', 'a'), false);
  assert(await sameSecret('', ''));
});

Deno.test('projectRefOf reads only a *.supabase.co project URL', () => {
  assertEquals(projectRefOf(`https://${REF}.supabase.co`), REF);
  assertEquals(projectRefOf(`https://${REF.toUpperCase()}.SUPABASE.CO/`), REF);
  assertEquals(projectRefOf('http://127.0.0.1:54321'), null);
  assertEquals(projectRefOf('https://api.example.com'), null);
  assertEquals(projectRefOf('not a url'), null);
  assertEquals(projectRefOf(undefined), null);
});

Deno.test('postgrestConfirms asks PostgREST with the public key at the gate and the token as bearer', async () => {
  const seen: { url: string; headers: Headers }[] = [];
  const fake = (status: number) =>
    ((input: string | URL | Request, init?: RequestInit) => {
      seen.push({ url: String(input), headers: new Headers(init?.headers) });
      return Promise.resolve(new Response('[]', { status }));
    }) as typeof fetch;

  const confirm = postgrestConfirms(`https://${REF}.supabase.co/`, 'public-anon-key', fake(200));
  assert(await confirm('the-token'));
  assertEquals(seen[0].url, `https://${REF}.supabase.co/rest/v1/app_config?select=key&limit=1`);
  assertEquals(seen[0].headers.get('apikey'), 'public-anon-key');
  assertEquals(seen[0].headers.get('Authorization'), 'Bearer the-token');
  assert(!seen[0].url.includes('the-token'), 'the token never goes in a URL');

  // A refusal is an answer (false, which the resolver remembers); anything else is the
  // platform failing to answer (a rejection, which the resolver does not remember).
  assertEquals(await postgrestConfirms(`https://${REF}.supabase.co`, 'k', fake(401))('t'), false);
  assertEquals(await postgrestConfirms(`https://${REF}.supabase.co`, 'k', fake(403))('t'), false);
  await assertRejects(() => postgrestConfirms(`https://${REF}.supabase.co`, 'k', fake(500))('t'), Error, 'HTTP 500');
  await assertRejects(() => postgrestConfirms(`https://${REF}.supabase.co`, 'k', fake(404))('t'), Error, 'HTTP 404');
  const broken = (() => Promise.reject(new TypeError('fetch failed'))) as typeof fetch;
  await assertRejects(() => postgrestConfirms(`https://${REF}.supabase.co`, 'k', broken)('t'), TypeError);

  let called = false;
  const spy = (() => {
    called = true;
    return Promise.resolve(new Response('[]'));
  }) as typeof fetch;
  assertEquals(await postgrestConfirms(undefined, 'k', spy)('t'), false);
  assertEquals(await postgrestConfirms(`https://${REF}.supabase.co`, undefined, spy)('t'), false);
  assertEquals(called, false, 'not configured: refused without a request');
});

// ---------------------------------------------------------------------------
// IQA round 2 (2026-12-19): the header, and what path 2 may cost
// ---------------------------------------------------------------------------

Deno.test('bearerToken: the scheme in any case, spaces or tabs after it, and a bare token taken whole', () => {
  const cases: [string | null | undefined, string][] = [
    ['Bearer abc.def.ghi', 'abc.def.ghi'],
    ['bearer abc', 'abc'],
    ['BEARER abc', 'abc'],
    ['BeArEr \t abc  ', 'abc'],
    ['abc', 'abc'], // no scheme: the whole value, as every function always read it
    ['Bearer', 'Bearer'], // a scheme and no token is not an empty token
    ['Basic dXNlcjpwYXNz', 'Basic dXNlcjpwYXNz'], // another scheme is not stripped, so never matches
    ['', ''],
    [null, ''],
    [undefined, ''],
  ];
  for (const [header, token] of cases) assertEquals(bearerToken(header), token, String(header));
});

Deno.test('a refused token is remembered for a minute: replaying it costs one platform request, not one per call', async () => {
  const r = resolver(false);
  const forged = jwt(serviceClaims);
  for (let i = 0; i < 20; i += 1) assertEquals(await r.isServiceRole(forged), false);
  assertEquals(r.asked(), 1, 'asked once, then refused from the cache');

  r.advance(REFUSAL_TTL_MS - 1);
  assertEquals(await r.isServiceRole(forged), false);
  assertEquals(r.asked(), 1, 'still remembered just before the minute is up');

  r.advance(2);
  assertEquals(await r.isServiceRole(forged), false);
  assertEquals(r.asked(), 2, 'asked again once the refusal lapses');
});

Deno.test('a confirmation that fails (rather than refuses) is a no for that call only, never remembered', async () => {
  const r = resolver('throw');
  const token = jwt(serviceClaims);
  assertEquals(await r.isServiceRole(token), false);
  assertEquals(await r.isServiceRole(token), false);
  assertEquals(r.asked(), 2, 'a bad minute upstream does not lock a legitimate caller out');
});

Deno.test('concurrent checks of one token share one platform request', async () => {
  let asked = 0;
  let release!: (verdict: boolean) => void;
  const gate = new Promise<boolean>((resolve) => (release = resolve));
  const isServiceRole = createServiceRoleResolver({
    serviceKey: 'k',
    projectRef: REF,
    now: () => NOW,
    confirm: () => {
      asked += 1;
      return gate;
    },
  });
  const token = jwt(serviceClaims);
  const pending = Array.from({ length: 10 }, () => isServiceRole(token));
  // Let every check reach the point of asking before the platform answers.
  await new Promise((resolve) => setTimeout(resolve, 0));
  release(false);
  assertEquals(await Promise.all(pending), Array(10).fill(false));
  assertEquals(asked, 1);
});

Deno.test('a spray of distinct forged tokens is bounded per minute, whatever the tokens; past it the answer is no', async () => {
  const r = resolver(false);
  const distinct = (i: number) => jwt({ ...serviceClaims, jti: `forged-${i}` });
  for (let i = 0; i < CONFIRMATIONS_PER_MINUTE + 25; i += 1) {
    assertEquals(await r.isServiceRole(distinct(i)), false);
  }
  assertEquals(r.asked(), CONFIRMATIONS_PER_MINUTE, 'the budget, not the attacker, sets the request rate');

  // The budget refuses without asking even a genuine token while it is spent (fail closed),
  // and frees up a minute later.
  const genuine = createServiceRoleResolver({ serviceKey: 'k', projectRef: REF, now: () => NOW, confirm: () => Promise.resolve(true) });
  for (let i = 0; i < CONFIRMATIONS_PER_MINUTE; i += 1) await genuine(distinct(1000 + i));
  assertEquals(await genuine(jwt({ ...serviceClaims, jti: 'one more' })), false, 'over budget: no, without asking');

  r.advance(60_001);
  assertEquals(await r.isServiceRole(distinct(9999)), false);
  assertEquals(r.asked(), CONFIRMATIONS_PER_MINUTE + 1, 'a minute later it may ask again');
});

Deno.test('the injected key never spends the budget or touches the caches', async () => {
  const r = resolver(false);
  for (let i = 0; i < CONFIRMATIONS_PER_MINUTE * 2; i += 1) assert(await r.isServiceRole('the-injected-service-key'));
  assertEquals(r.asked(), 0);
});

Deno.test('ExpiringSet is bounded, evicts the least recently used, and forgets what has lapsed', () => {
  const set = new ExpiringSet(REFUSAL_CACHE_SIZE);
  for (let i = 0; i < REFUSAL_CACHE_SIZE; i += 1) set.add(`k${i}`, 1_000);
  assert(set.has('k0', 0), 'k0 used: now the most recently used');
  for (let i = REFUSAL_CACHE_SIZE; i < REFUSAL_CACHE_SIZE + 10; i += 1) set.add(`k${i}`, 1_000);
  assertEquals(set.size, REFUSAL_CACHE_SIZE, 'never grows past its bound');
  assert(set.has('k0', 0), 'the recently used entry survived');
  for (let i = 1; i <= 10; i += 1) assertEquals(set.has(`k${i}`, 0), false, `k${i}: the least recently used went first`);
  assertEquals(set.has('k11', 0), true);

  assertEquals(set.has('k11', 1_000), false, 'lapsed at its moment');
  assertEquals(set.has('k11', 0), false, 'and gone, not resurrected');
});

Deno.test('serviceRoleResolverFromEnv: the injected key, the project ref and PostgREST from the platform variables', async () => {
  const env: Record<string, string> = {
    SUPABASE_URL: `https://${REF}.supabase.co`,
    SUPABASE_SERVICE_ROLE_KEY: 'platform-service-key',
    SUPABASE_ANON_KEY: 'platform-anon-key',
  };
  const seen: { url: string; authorization: string | null; apikey: string | null }[] = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = ((input: string | URL | Request, init?: RequestInit) => {
    const headers = new Headers(init?.headers);
    seen.push({ url: String(input), authorization: headers.get('Authorization'), apikey: headers.get('apikey') });
    return Promise.resolve(new Response('{"code":"PGRST301","message":"JWSError JWSInvalidSignature"}', { status: 401 }));
  }) as typeof fetch;
  try {
    const isServiceRole = serviceRoleResolverFromEnv((name) => env[name]);
    assert(await isServiceRole('platform-service-key'));
    assertEquals(seen.length, 0, 'the injected key needs no request');

    // Same shape as a real one, signed by nobody: PostgREST says 401, so it is refused.
    // This resolver reads the real clock, so the token expires an hour from now.
    const forged = jwt({ ...serviceClaims, exp: Math.floor(Date.now() / 1000) + 3600 });
    assertEquals(await isServiceRole(forged), false);
    assertEquals(seen.length, 1);
    assertEquals(seen[0].url, `https://${REF}.supabase.co/rest/v1/app_config?select=key&limit=1`);
    assertEquals(seen[0].apikey, 'platform-anon-key');
    assertEquals(seen[0].authorization, `Bearer ${forged}`);

    // Another project's token is refused on shape, using the ref read from SUPABASE_URL.
    assertEquals(await isServiceRole(jwt({ ...serviceClaims, exp: Math.floor(Date.now() / 1000) + 3600, ref: OTHER })), false);
    assertEquals(seen.length, 1);
  } finally {
    globalThis.fetch = realFetch;
  }
});
