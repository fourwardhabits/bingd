/**
 * **Is this caller the service role?** The adapter's one authorisation decision that is
 * not delegated to `auth.getUser`, in its own module so it can be tested.
 *
 * ---------------------------------------------------------------------------
 * WHAT IT REPLACED (IQA round 1, 2026-12-19)
 *
 * `resolveCaller` used to accept any token whose JWT payload *said* `role: service_role`,
 * read with `atob` and never verified. That was safe only while `verify_jwt = true` held in
 * `supabase/config.toml` and the platform enforced it on every path into the function. One
 * flag (or one `supabase functions deploy --no-verify-jwt`, which overrides the file, or a
 * move to the non-JWT `sb_publishable_` keys, which needs that flag off) and the five
 * service-role actions (`trending`, `enrich`, `refresh`, `hydrate-seasons`,
 * `release-refresh`) became callable by anyone who could base64 a JSON object. Nothing would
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
 *    ticks through the vault key, and the seed scripts all send that key.
 * 2. **It is a JWT claiming `service_role` that the platform itself accepts.** Shape is
 *    checked first and for free: three segments, a real signing algorithm (never `none`),
 *    a non-empty signature, the `service_role` role, not expired, and (when the token names
 *    a project) this project. Only then is the token *confirmed*, by the `confirm` the
 *    caller supplies; the adapter's asks PostgREST to authenticate it. PostgREST checks the
 *    signature against the project's keys, so a forged token is refused there, and a token
 *    PostgREST accepts as `service_role` already holds every privilege these actions
 *    use: accepting it grants nothing new. A confirmation is cached per token until it
 *    expires or for ten minutes, whichever is sooner.
 *
 * Anything else is not the service role, and `resolveCaller` goes on to ask Auth whether it
 * is a user. `verify_jwt = true` stays on as the first gate; it is no longer the only one.
 */

export type ServiceRoleOptions = {
  /** `SUPABASE_SERVICE_ROLE_KEY` as injected; absent or empty disables path 1. */
  serviceKey: string | undefined;
  /** This project's ref (`projectRefOf(SUPABASE_URL)`), or null when it is not knowable. */
  projectRef: string | null;
  /**
   * Asks the platform whether it accepts `token`. Resolves true only on a positive answer:
   * a refusal, a timeout or any other failure is false, so this fails closed.
   */
  confirm: (token: string) => Promise<boolean>;
  /** Milliseconds since the epoch. Injected for the tests. */
  now?: () => number;
};

/** Signing algorithms a Supabase project issues. `none`, and anything unknown, is refused. */
const SIGNING_ALGORITHMS = new Set(['HS256', 'RS256', 'ES256', 'EdDSA']);

/** How long a confirmed token is trusted without asking again, at most. */
const CONFIRMATION_TTL_MS = 10 * 60_000;

/** Bounded, so a stream of distinct valid tokens cannot grow an isolate's memory. */
const CONFIRMATION_CACHE_SIZE = 64;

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
 * The service-role check, with its confirmation cache. One per isolate in the adapter; one
 * per test in the tests.
 */
export function createServiceRoleResolver(options: ServiceRoleOptions) {
  const now = options.now ?? Date.now;
  /** sha256(token) -> when the confirmation lapses. Never the token itself. */
  const confirmed = new Map<string, number>();

  return async function isServiceRole(token: string): Promise<boolean> {
    if (!token) return false;

    const key = options.serviceKey ?? '';
    if (key !== '' && (await sameSecret(token, key))) return true;

    if (serviceRoleShapeProblem(token, { projectRef: options.projectRef, now }) !== null) return false;

    const digest = hex(await sha256(token));
    const until = confirmed.get(digest);
    if (until !== undefined) {
      if (until > now()) return true;
      confirmed.delete(digest);
    }

    let accepted = false;
    try {
      accepted = (await options.confirm(token)) === true;
    } catch {
      accepted = false;
    }
    if (!accepted) return false;

    const payload = base64UrlJson(token.split('.')[1]) ?? {};
    const expiresAt = typeof payload.exp === 'number' ? payload.exp * 1000 : Infinity;
    if (confirmed.size >= CONFIRMATION_CACHE_SIZE) {
      const oldest = confirmed.keys().next().value;
      if (oldest !== undefined) confirmed.delete(oldest);
    }
    confirmed.set(digest, Math.min(expiresAt, now() + CONFIRMATION_TTL_MS));
    return true;
  };
}

/**
 * The adapter's `confirm`: PostgREST authenticates the token.
 *
 * A one-row read of `app_config`, which `service_role` can read and which the adapter
 * already reads on every `similar-title` call. The gateway is satisfied by the project's
 * own public key in `apikey`; PostgREST then verifies the bearer's signature and expiry
 * and refuses with 401 when either fails. Three seconds, one attempt, never logged.
 */
export function postgrestConfirms(
  supabaseUrl: string | undefined,
  publicKey: string | undefined,
  fetchImpl: typeof fetch = fetch,
): (token: string) => Promise<boolean> {
  return async (token) => {
    if (!supabaseUrl || !publicKey) return false;
    try {
      const response = await fetchImpl(`${supabaseUrl.replace(/\/+$/, '')}/rest/v1/app_config?select=key&limit=1`, {
        headers: { apikey: publicKey, Authorization: `Bearer ${token}`, Accept: 'application/json' },
        signal: AbortSignal.timeout(3_000),
      });
      await response.body?.cancel().catch(() => {});
      return response.ok;
    } catch {
      return false;
    }
  };
}
