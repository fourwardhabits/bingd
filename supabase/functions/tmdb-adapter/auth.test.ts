/**
 * The adapter's service-role decision (`auth.ts`, IQA round 1, 2026-12-19).
 *
 * Every token here is synthetic. The "signatures" are junk on purpose: what is being
 * proven is that this module never accepts a service-role claim on its own say-so, which
 * is what it used to do whenever `verify_jwt` was not in front of it.
 */
import { assert, assertEquals } from '@std/assert';

import {
  createServiceRoleResolver,
  postgrestConfirms,
  projectRefOf,
  sameSecret,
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

  assertEquals(await postgrestConfirms(`https://${REF}.supabase.co`, 'k', fake(401))('t'), false);
  assertEquals(await postgrestConfirms(`https://${REF}.supabase.co`, 'k', fake(500))('t'), false);
  const broken = (() => Promise.reject(new TypeError('fetch failed'))) as typeof fetch;
  assertEquals(await postgrestConfirms(`https://${REF}.supabase.co`, 'k', broken)('t'), false);

  let called = false;
  const spy = (() => {
    called = true;
    return Promise.resolve(new Response('[]'));
  }) as typeof fetch;
  assertEquals(await postgrestConfirms(undefined, 'k', spy)('t'), false);
  assertEquals(await postgrestConfirms(`https://${REF}.supabase.co`, undefined, spy)('t'), false);
  assertEquals(called, false, 'not configured: refused without a request');
});
