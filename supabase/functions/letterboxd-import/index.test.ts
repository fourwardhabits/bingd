/**
 * letterboxd-import's caller check, through the real handler (IQA round 2, 2026-12-19).
 *
 * The function's only caller is the database: `_drain_import_jobs` posts on a pg_cron tick
 * with `Authorization: Bearer <vault service_role_key>` (and the same value in `apikey`).
 * `index.ts` used to accept any token whose payload *said* `service_role`. These run the
 * real `Deno.serve` handler and `_shared/auth.ts` against a fake PostgREST, and pin that
 * only the service role gets past the gate.
 *
 * No TMDB credential is set, so a caller who gets past the gate is answered
 * `{status: "no_provider"}` before the function claims a row: the gate is what is being
 * tested, without a database behind it.
 *
 * Run with:
 *   npx deno test --config supabase/functions/letterboxd-import/deno.json --allow-net \
 *     supabase/functions/letterboxd-import
 */
import { assert, assertEquals, assertExists } from '@std/assert';

const REF = 'abcdefghijklmnopqrst';
const SERVICE_KEY = 'platform-injected-service-key';
const ENV: Record<string, string> = {
  SUPABASE_URL: `https://${REF}.supabase.co`,
  SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY,
  SUPABASE_ANON_KEY: 'platform-anon-key',
};

const b64url = (value: unknown) =>
  btoa(JSON.stringify(value)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const jwt = (claims: Record<string, unknown>) => `${b64url({ alg: 'HS256', typ: 'JWT' })}.${b64url(claims)}.c2lnbmF0dXJl`;
const inAnHour = () => Math.floor(Date.now() / 1000) + 3600;
const FORGED = jwt({ iss: 'supabase', ref: REF, role: 'service_role', exp: inAnHour() });
const GENUINE = jwt({ iss: 'supabase', ref: REF, role: 'service_role', exp: inAnHour(), kid: 'rotated' });
const USER = jwt({ iss: 'supabase', ref: REF, role: 'authenticated', sub: 'someone', exp: inAnHour() });

let seen: URL[] = [];
type Handler = (req: Request) => Response | Promise<Response>;
let handler: Handler | null = null;

(Deno.env as unknown as { get: (name: string) => string | undefined }).get = (name) => ENV[name];
(Deno as unknown as { serve: (h: Handler) => unknown }).serve = (h) => {
  handler = h;
  return { finished: Promise.resolve(), shutdown: () => Promise.resolve(), ref() {}, unref() {} };
};
globalThis.fetch = ((input: string | URL | Request, init?: RequestInit) => {
  const request = new Request(input, init);
  const url = new URL(request.url);
  seen.push(url);
  const bearer = (request.headers.get('Authorization') ?? '').replace(/^Bearer /, '');
  if (url.pathname === '/rest/v1/app_config') {
    return Promise.resolve(
      bearer === GENUINE
        ? new Response('[]', { status: 200 })
        : new Response('{"code":"PGRST301","message":"JWSError JWSInvalidSignature"}', { status: 401 }),
    );
  }
  return Promise.resolve(new Response('{"message":"no fake for this request"}', { status: 404 }));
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
    const response = await handler(
      new Request('http://localhost/functions/v1/letterboxd-import', { method: 'POST', headers, body: '{"action":"resolve"}' }),
    );
    return { status: response.status, body: await response.json(), logged };
  } finally {
    console.warn = warn;
  }
}

const REFUSED = { error: { code: 'BG403', message: 'service role required' } };

Deno.test('REGRESSION: a forged service_role JWT is refused (BG403), in any Bearer case, and logged without the token', async () => {
  const forms = [`Bearer ${FORGED}`, `bearer ${FORGED}`, `BEARER ${FORGED}`];
  for (const [i, authorization] of forms.entries()) {
    const { status, body, logged } = await invoke(authorization);
    assertEquals([status, body], [403, REFUSED], authorization.slice(0, 7));
    // PostgREST is asked once; the replays are refused from the refusal cache.
    assertEquals(seen.map((u) => u.pathname), i === 0 ? ['/rest/v1/app_config'] : []);
    assert(logged.some((line) => /not confirmed by the platform/.test(line)));
    assert(logged.every((line) => !line.includes(FORGED)));
  }
});

Deno.test('the vault key the cron tick sends gets past the gate, under "Bearer" in any case', async () => {
  for (const authorization of [`Bearer ${SERVICE_KEY}`, `bearer ${SERVICE_KEY}`, `BEARER\t${SERVICE_KEY}`, `Bearer ${SERVICE_KEY}  `]) {
    const { status, body } = await invoke(authorization);
    assertEquals([status, body], [200, { status: 'no_provider' }], JSON.stringify(authorization.slice(0, 7)));
    assertEquals(seen.length, 0, 'no PostgREST round trip for the key');
  }
});

Deno.test('a genuine service-role JWT PostgREST authenticates gets past the gate (an sb_secret_ platform key, a JWT in the vault)', async () => {
  const { status, body } = await invoke(`Bearer ${GENUINE}`);
  assertEquals([status, body], [200, { status: 'no_provider' }]);
  assertEquals(seen.map((u) => u.pathname), ['/rest/v1/app_config']);
});

Deno.test('a signed-in person, nothing at all, or another scheme is refused', async () => {
  for (const authorization of [`Bearer ${USER}`, undefined, '', 'Bearer', `Basic ${btoa('a:b')}`, 'sb_secret_not_the_key']) {
    const { status, body } = await invoke(authorization);
    assertEquals([status, body], [403, REFUSED], String(authorization));
    assertEquals(seen.length, 0, 'refused on shape, with no request');
  }
});
