/**
 * push-sender's caller check, through the real handler (IQA round 2, 2026-12-19).
 *
 * `index.ts` used to call any token whose payload *said* `role: service_role` the service
 * role, without a signature check. These run the real `Deno.serve` handler, with the real
 * `@supabase/supabase-js` client and `_shared/auth.ts`, against a fake network (GoTrue,
 * PostgREST), and pin who is who:
 *
 *   - the injected key, under `Bearer` in any letter case: the operator, who gets counts;
 *   - a genuine service-role JWT PostgREST authenticates: the operator too;
 *   - a signed-in user: a nudger, who may drain the queue and learns nothing (`{ok: true}`);
 *   - a forged service_role JWT, or nothing: 401, and the queue is not touched.
 *
 * Callers in the repository, all of which keep working: the pg_cron drain
 * (`_drain_push_outbox`, `Authorization: Bearer <vault service_role_key>` plus `apikey`),
 * the acceptance script (the same headers) and the app (`functions.invoke('push-sender')`,
 * the user's access token). Nothing calls it with `apikey` alone.
 *
 * Run with:
 *   npx deno test --config supabase/functions/push-sender/deno.json --allow-net \
 *     supabase/functions/push-sender
 */
import { assert, assertEquals, assertExists } from '@std/assert';

const REF = 'abcdefghijklmnopqrst';
const SUPABASE_URL = `https://${REF}.supabase.co`;
const SERVICE_KEY = 'platform-injected-service-key';
const ENV: Record<string, string> = {
  SUPABASE_URL,
  SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY,
  SUPABASE_ANON_KEY: 'platform-anon-key',
};
const USER_TOKEN = 'a-signed-in-users-access-token';

const b64url = (value: unknown) =>
  btoa(JSON.stringify(value)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const jwt = (claims: Record<string, unknown>) => `${b64url({ alg: 'HS256', typ: 'JWT' })}.${b64url(claims)}.c2lnbmF0dXJl`;
const inAnHour = () => Math.floor(Date.now() / 1000) + 3600;
const FORGED = jwt({ iss: 'supabase', ref: REF, role: 'service_role', exp: inAnHour() });
const GENUINE = jwt({ iss: 'supabase', ref: REF, role: 'service_role', exp: inAnHour(), kid: 'rotated' });

type Seen = { method: string; url: URL; headers: Headers };
let seen: Seen[] = [];
const claims = () => seen.filter((s) => s.url.pathname === '/rest/v1/rpc/claim_push_batch');
const confirmations = () => seen.filter((s) => s.url.pathname === '/rest/v1/app_config');

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

function answer(request: Seen): Response {
  const bearer = (request.headers.get('Authorization') ?? '').replace(/^Bearer /, '');
  if (request.url.pathname === '/auth/v1/user') {
    return bearer === USER_TOKEN
      ? json({ id: '00000000-0000-4000-8000-0000000000aa', aud: 'authenticated', role: 'authenticated' })
      : json({ code: 403, error_code: 'bad_jwt', msg: 'invalid JWT' }, 403);
  }
  if (request.url.pathname === '/rest/v1/app_config') {
    return bearer === GENUINE ? json([]) : json({ code: 'PGRST301', message: 'JWSError JWSInvalidSignature' }, 401);
  }
  // The queue is empty: the drain claims nothing and answers at once.
  if (request.url.pathname === '/rest/v1/rpc/claim_push_batch' && bearer === SERVICE_KEY) return json([]);
  return json({ code: 'PGRST202', message: `no fake for ${request.url.pathname}` }, 404);
}

type Handler = (req: Request) => Response | Promise<Response>;
let handler: Handler | null = null;
(Deno.env as unknown as { get: (name: string) => string | undefined }).get = (name) => ENV[name];
(Deno as unknown as { serve: (h: Handler) => unknown }).serve = (h) => {
  handler = h;
  return { finished: Promise.resolve(), shutdown: () => Promise.resolve(), ref() {}, unref() {} };
};
globalThis.fetch = ((input: string | URL | Request, init?: RequestInit) => {
  const request = new Request(input, init);
  const entry = { method: request.method, url: new URL(request.url), headers: request.headers };
  seen.push(entry);
  return Promise.resolve(answer(entry));
}) as typeof fetch;

await import('./index.ts');

async function invoke(authorization?: string) {
  assertExists(handler, 'index.ts registered its handler with Deno.serve');
  seen = [];
  const headers = new Headers({ 'Content-Type': 'application/json' });
  if (authorization !== undefined) headers.set('Authorization', authorization);
  const logged: string[] = [];
  const warn = console.warn;
  console.warn = (...args: unknown[]) => void logged.push(args.map(String).join(' '));
  try {
    const response = await handler(new Request('http://localhost/functions/v1/push-sender', { method: 'POST', headers, body: '{}' }));
    return { status: response.status, body: await response.json(), logged };
  } finally {
    console.warn = warn;
  }
}

Deno.test('REGRESSION: a forged service_role JWT is not the operator: 401, and the queue is not touched', async () => {
  for (const authorization of [`Bearer ${FORGED}`, `bearer ${FORGED}`, `BEARER ${FORGED}`]) {
    const { status, body, logged } = await invoke(authorization);
    assertEquals([status, body], [401, { error: 'unauthorized' }], authorization.slice(0, 7));
    assertEquals(claims().length, 0, 'nothing claimed from push_outbox');
    assert(logged.some((line) => /not confirmed by the platform/.test(line)));
    assert(logged.every((line) => !line.includes(FORGED)), 'the token is never logged');
  }
});

Deno.test('the injected key is the operator, under "Bearer" in any case: the drain runs and reports its counts', async () => {
  for (const authorization of [`Bearer ${SERVICE_KEY}`, `bearer ${SERVICE_KEY}`, `BEARER\t${SERVICE_KEY}`, `Bearer  ${SERVICE_KEY} `]) {
    const { status, body } = await invoke(authorization);
    assertEquals([status, body], [200, { claimed: 0, sent: 0, failed: 0, revoked: 0 }], JSON.stringify(authorization.slice(0, 7)));
    assertEquals(claims().length, 1);
    assertEquals(confirmations().length, 0, 'the key needs no PostgREST round trip');
  }
});

Deno.test('a genuine service-role JWT that PostgREST authenticates is the operator too (key rotation)', async () => {
  const first = await invoke(`Bearer ${GENUINE}`);
  assertEquals([first.status, first.body], [200, { claimed: 0, sent: 0, failed: 0, revoked: 0 }]);
  assertEquals(confirmations().length, 1);
  const again = await invoke(`Bearer ${GENUINE}`);
  assertEquals(again.status, 200);
  assertEquals(confirmations().length, 0, 'confirmed once per isolate, then cached');
});

Deno.test('a signed-in user may still nudge the drain, and learns nothing about the queue', async () => {
  const { status, body } = await invoke(`Bearer ${USER_TOKEN}`);
  assertEquals([status, body], [200, { ok: true }]);
  assertEquals(claims().length, 1, 'the weak gate is unchanged: a nudge drains');
});

Deno.test('no token, an unknown token or another scheme is 401', async () => {
  for (const authorization of [undefined, '', 'Bearer', 'Bearer not-a-real-token', `Basic ${btoa('user:pass')}`]) {
    const { status, body } = await invoke(authorization);
    assertEquals([status, body], [401, { error: 'unauthorized' }], String(authorization));
    assertEquals(claims().length, 0);
  }
});
