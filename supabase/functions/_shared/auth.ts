/**
 * **Is this caller the service role?** One decision, shared by every Edge Function that has
 * a service-role-only path, in its own module so it can be tested:
 *
 *   - `tmdb-adapter`: the five maintenance actions (`trending`, `enrich`, `refresh`,
 *     `hydrate-seasons`, `release-refresh`);
 *   - `push-sender`: the queue counts an operator gets and a signed-in nudger does not;
 *   - `letterboxd-import`: the whole function, whose only caller is the database.
 *
 * Moved here from `tmdb-adapter/auth.ts` in IQA round 2 (2026-12-19), when the two sibling
 * functions stopped trusting an unverified `role` claim too.
 *
 * ---------------------------------------------------------------------------
 * WHAT IT REPLACED (IQA rounds 1 and 2, 2026-12-19)
 *
 * All three functions used to accept any token whose JWT payload *said* `role:
 * service_role`, read with `atob` and never verified. That was safe only while `verify_jwt =
 * true` held in `supabase/config.toml` and the platform enforced it on every path into the
 * function. One flag (or one `supabase functions deploy --no-verify-jwt`, which overrides the
 * file, or a move to the non-JWT `sb_publishable_` keys, which needs that flag off) and the
 * service-role paths became callable by anyone who could base64 a JSON object. Nothing would
 * have looked broken.
 *
 * ---------------------------------------------------------------------------
 * THE RULE NOW
 *
 * A token is the service role when either holds:
 *
 * 1. **It is the injected `SUPABASE_SERVICE_ROLE_KEY`**, compared in constant time (both
 *    sides hashed with SHA-256 and the digests compared without an early exit). This is
 *    the path every caller in the repository takes: the trending workflow, the pg_cron
 *    ticks through the vault key (`push-sender`, `letterboxd-import`, the release and
 *    poster ticks into `tmdb-adapter`), and the seed and smoke scripts all send that key.
 * 2. **It is a JWT claiming `service_role` that the platform itself accepts.** Shape is
 *    checked first and for free: three segments, a real signing algorithm (never `none`),
 *    a non-empty signature, the `service_role` role, not expired, and (when the token names
 *    a project) this project. Only then is the token *confirmed*, by the `confirm` the
 *    caller supplies; `postgrestConfirms` asks PostgREST to authenticate it. PostgREST
 *    checks the signature against the project's keys, so a forged token is refused there,
 *    and a token PostgREST accepts as `service_role` already holds every privilege these
 *    functions use: accepting it grants nothing new.
 *
 * Anything else is not the service role. `verify_jwt = true` stays on as the first gate; it
 * is no longer the only one.
 *
 * ---------------------------------------------------------------------------
 * WHAT PATH 2 COSTS, BOUNDED (IQA round 2)
 *
 * Path 2 is reachable by a stranger only when `verify_jwt` is off, which is exactly the
 * state this module exists for. So it must not turn a stream of well-shaped forged tokens
 * into a stream of PostgREST requests. Four bounds, all per isolate:
 *
 * - an **acceptance** is remembered for ten minutes, or until the token expires if sooner
 *   (64 tokens at most);
 * - a **refusal** (PostgREST answered 401 or 403) is remembered for a minute (256 tokens
 *   at most, least recently used out first), so replaying one forged token costs one
 *   request a minute, not one per call;
 * - concurrent checks of the **same** token share one request;
 * - at most `CONFIRMATIONS_PER_MINUTE` requests go out a minute, **whatever the tokens**:
 *   a refusal cache cannot help against a spray of distinct tokens, and this can. Past it
 *   the answer is no, without asking: fail closed.
 *
 * A failure that is not a refusal (a timeout, a 5xx, no network) is a no for that call and
 * is not remembered, so a legitimate caller is not locked out by one bad minute upstream.
 * Caches hold `sha256(token)`, never the token.
 */

export type ServiceRoleOptions = {
  /** `SUPABASE_SERVICE_ROLE_KEY` as injected; absent or empty disables path 1. */
  serviceKey: string | undefined;
  /** This project's ref (`projectRefOf(SUPABASE_URL)`), or null when it is not knowable. */
  projectRef: string | null;
  /**
   * Asks the platform whether it accepts `token`.
   *
   * - `true`: accepted. Remembered.
   * - `false`: **refused** by the platform (the token is not genuine). Remembered for a
   *   minute.
   * - a rejection (throw): the platform could not answer. A no for this call only.
   */
  confirm: (token: string) => Promise<boolean>;
  /** Milliseconds since the epoch. Injected for the tests. */
  now?: () => number;
};

/** Signing algorithms a Supabase project issues. `none`, and anything unknown, is refused. */
const SIGNING_ALGORITHMS = new Set(['HS256', 'RS256', 'ES256', 'EdDSA']);

/** How long a confirmed token is trusted without asking again, at most. */
export const CONFIRMATION_TTL_MS = 10 * 60_000;

/** Bounded, so a stream of distinct valid tokens cannot grow an isolate's memory. */
export const CONFIRMATION_CACHE_SIZE = 64;

/** How long a refused token is refused without asking again. */
export const REFUSAL_TTL_MS = 60_000;

/** Bounded for the same reason: forged tokens are free to mint. */
export const REFUSAL_CACHE_SIZE = 256;

/**
 * PostgREST confirmations one isolate may send in any sixty seconds, for all tokens
 * together. Legitimate path-2 traffic is a few cron ticks a minute, each confirmed once per
 * ten minutes; thirty is far above that and far below anything that could tie up the
 * function's concurrency.
 */
export const CONFIRMATIONS_PER_MINUTE = 30;

/**
 * The token in an `Authorization` header, or `''`.
 *
 * The scheme is matched without regard to case (`Bearer`, `bearer`, `BEARER`: RFC 7235
 * makes auth-schemes case-insensitive) and may be followed by any run of spaces or tabs. A
 * header with no `Bearer` scheme at all is taken whole, as every one of these functions
 * always has; it then has to *be* the key or a confirmable JWT like anything else. The
 * `apikey` header is deliberately not read: every caller in the repository sends
 * `Authorization: Bearer <key>` (pg_net ticks, the trending workflow, the scripts, the
 * app's `functions.invoke`), and `verify_jwt` reads that header, not `apikey`.
 */
export function bearerToken(header: string | null | undefined): string {
  return String(header ?? '')
    .replace(/^\s*bearer[ \t]+/i, '')
    .trim();
}

/** The project ref of a `https://<ref>.supabase.co` URL, or null for anything else. */
export function projectRefOf(url: string | undefined | null): string | null {
  if (!url) return null;
  try {
    const host = new URL(url).hostname.toLowerCase();
    const match = /^([a-z0-9]{20})\.supabase\.co$/.exec(host);
    return match ? match[1] : null;
  } catch {
    return null;
  }
}

function base64UrlJson(segment: string): Record<string, unknown> | null {
  if (!/^[A-Za-z0-9_-]+$/.test(segment)) return null;
  const base64 = segment.replace(/-/g, '+').replace(/_/g, '/');
  const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=');
  try {
    const bytes = Uint8Array.from(atob(padded), (c) => c.charCodeAt(0));
    const value = JSON.parse(new TextDecoder().decode(bytes));
    return value && typeof value === 'object' && !Array.isArray(value) ? value : null;
  } catch {
    return null;
  }
}

/**
 * Why a token cannot be a service-role JWT, or null when its *shape* says it could be.
 * Decides nothing on its own: a null here is followed by `confirm`.
 */
export function serviceRoleShapeProblem(
  token: string,
  { projectRef, now = Date.now }: Pick<ServiceRoleOptions, 'projectRef' | 'now'>,
): string | null {
  const parts = token.split('.');
  if (parts.length !== 3) return 'not a JWT';
  const [headerPart, payloadPart, signature] = parts;
  if (!signature) return 'unsigned';

  const header = base64UrlJson(headerPart);
  if (!header) return 'unreadable header';
  if (typeof header.alg !== 'string' || !SIGNING_ALGORITHMS.has(header.alg)) return 'algorithm refused';

  const payload = base64UrlJson(payloadPart);
  if (!payload) return 'unreadable payload';
  if (payload.role !== 'service_role') return 'not the service role';

  if (payload.exp !== undefined) {
    if (typeof payload.exp !== 'number' || !Number.isFinite(payload.exp)) return 'unreadable expiry';
    if (payload.exp * 1000 <= now()) return 'expired';
  }
  if (payload.ref !== undefined && projectRef && payload.ref !== projectRef) return 'another project';
  return null;
}

async function sha256(text: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
}

/**
 * Constant-time string equality. Both sides are hashed first, so the comparison runs over
 * 32 bytes whatever the inputs' lengths, and neither length nor a common prefix shows in
 * the time it takes.
 */
export async function sameSecret(a: string, b: string): Promise<boolean> {
  const [x, y] = await Promise.all([sha256(a), sha256(b)]);
  let diff = 0;
  for (let i = 0; i < x.length; i += 1) diff |= x[i] ^ y[i];
  return diff === 0;
}

function hex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * A bounded map from a digest to the moment its entry lapses, least recently used out
 * first. `Map` keeps insertion order, so re-inserting on use is the whole of the LRU.
 */
export class ExpiringSet {
  readonly #until = new Map<string, number>();
  readonly #capacity: number;

  constructor(capacity: number) {
    this.#capacity = capacity;
  }

  /** True while `key` is held and unexpired. A hit becomes the most recently used. */
  has(key: string, now: number): boolean {
    const until = this.#until.get(key);
    if (until === undefined) return false;
    this.#until.delete(key);
    if (until <= now) return false;
    this.#until.set(key, until);
    return true;
  }

  add(key: string, until: number): void {
    this.#until.delete(key);
    while (this.#until.size >= this.#capacity) {
      const oldest = this.#until.keys().next().value;
      if (oldest === undefined) break;
      this.#until.delete(oldest);
    }
    this.#until.set(key, until);
  }

  get size(): number {
    return this.#until.size;
  }
}

/**
 * The service-role check, with its caches and its budget. One per isolate in each function;
 * one per test in the tests.
 */
export function createServiceRoleResolver(options: ServiceRoleOptions) {
  const now = options.now ?? Date.now;
  const accepted = new ExpiringSet(CONFIRMATION_CACHE_SIZE);
  const refused = new ExpiringSet(REFUSAL_CACHE_SIZE);
  /** Checks under way, by digest, so a burst of one token asks once. */
  const inFlight = new Map<string, Promise<boolean>>();
  /** When each confirmation in the last minute was sent. */
  let sent: number[] = [];

  async function confirmOnce(token: string, digest: string): Promise<boolean> {
    const at = now();
    sent = sent.filter((t) => t > at - 60_000);
    if (sent.length >= CONFIRMATIONS_PER_MINUTE) return false;
    sent.push(at);

    let verdict: boolean;
    try {
      verdict = (await options.confirm(token)) === true;
    } catch {
      // The platform could not answer. No for now, and not remembered.
      return false;
    }
    if (!verdict) {
      refused.add(digest, now() + REFUSAL_TTL_MS);
      return false;
    }
    const payload = base64UrlJson(token.split('.')[1]) ?? {};
    const expiresAt = typeof payload.exp === 'number' ? payload.exp * 1000 : Infinity;
    accepted.add(digest, Math.min(expiresAt, now() + CONFIRMATION_TTL_MS));
    return true;
  }

  return async function isServiceRole(token: string): Promise<boolean> {
    if (!token) return false;

    const key = options.serviceKey ?? '';
    if (key !== '' && (await sameSecret(token, key))) return true;

    if (serviceRoleShapeProblem(token, { projectRef: options.projectRef, now }) !== null) return false;

    const digest = hex(await sha256(token));
    if (accepted.has(digest, now())) return true;
    if (refused.has(digest, now())) return false;

    const pending = inFlight.get(digest);
    if (pending) return pending;
    const check = confirmOnce(token, digest).finally(() => inFlight.delete(digest));
    inFlight.set(digest, check);
    return check;
  };
}

/**
 * `confirm` for a Supabase project: PostgREST authenticates the token.
 *
 * A one-row read of `app_config`, which `service_role` can read and which `tmdb-adapter`
 * already reads on every `similar-title` call. The gateway is satisfied by the project's
 * own public key in `apikey`; PostgREST then verifies the bearer's signature and expiry.
 * Three seconds, one attempt, never logged.
 *
 * - 2xx: accepted.
 * - 401 or 403: **refused** (PostgREST's answer to a bad signature, an expired token or a
 *   role it does not know). Resolves false, which the resolver remembers for a minute.
 * - anything else (5xx, a 404 from a missing table, a timeout, no network): rejects, so
 *   the call is refused and nothing is remembered.
 * - not configured (no URL or no public key): false, without a request.
 */
export function postgrestConfirms(
  supabaseUrl: string | undefined,
  publicKey: string | undefined,
  /** The global `fetch`, looked up per call, unless one is given. */
  fetchImpl?: typeof fetch,
): (token: string) => Promise<boolean> {
  return async (token) => {
    if (!supabaseUrl || !publicKey) return false;
    const response = await (fetchImpl ?? fetch)(`${supabaseUrl.replace(/\/+$/, '')}/rest/v1/app_config?select=key&limit=1`, {
      headers: { apikey: publicKey, Authorization: `Bearer ${token}`, Accept: 'application/json' },
      signal: AbortSignal.timeout(3_000),
    });
    await response.body?.cancel().catch(() => {});
    if (response.ok) return true;
    if (response.status === 401 || response.status === 403) return false;
    throw new Error(`service-role confirmation unavailable (HTTP ${response.status})`);
  };
}

/**
 * The resolver every function builds once per isolate, from the variables the platform
 * injects. `env` is injectable for the tests; the default reads `Deno.env` when called,
 * not when this module loads.
 */
export function serviceRoleResolverFromEnv(env: (name: string) => string | undefined = (name) => Deno.env.get(name)) {
  const url = env('SUPABASE_URL');
  return createServiceRoleResolver({
    serviceKey: env('SUPABASE_SERVICE_ROLE_KEY'),
    projectRef: projectRefOf(url),
    confirm: postgrestConfirms(url, env('SUPABASE_ANON_KEY')),
  });
}
