import Constants from 'expo-constants';
import { z } from 'zod';

/**
 * Fails loudly at startup rather than producing a confusing network error on the
 * first query. A missing Supabase URL is a misconfigured build, not a runtime
 * condition worth handling gracefully.
 */
/**
 * Why `key` cannot be the public Supabase key, or null when it can be.
 *
 * Whatever sits in `supabaseAnonKey` is inlined into every bundle and readable by anybody
 * holding the app or the page, so this slot may only ever carry a **public** key: a legacy
 * JWT whose `role` is `anon`, or an `sb_publishable_` key. A `sb_secret_` key or a
 * `service_role` JWT here would hand every phone the whole database. `web/build.mjs` has
 * refused both for the web build since the security audit; this is the same rule for the
 * native app, so a misplaced key fails at startup in the first preview build somebody
 * opens rather than shipping quietly. IQA round 1, 2026-12-19.
 *
 * A key that is neither (tests, CI's placeholder) is not judged: it cannot be a secret
 * Supabase issued. The key itself is never put in the message.
 *
 * **A three-segment key must be a readable JWT** (IQA round 2, 2026-12-19). It used to be
 * decoded with `atob` inside a `catch` that accepted anything it could not read, so a
 * decoder that tripped on a real key would have waved a service_role JWT through without a
 * word. Now the payload is decoded by `jwtPayload` below, which owns the base64url rules and
 * needs no `atob`, and a payload that still cannot be read is refused at startup, loudly.
 */
export function nonPublicKeyProblem(key: string): string | null {
  if (key.startsWith('sb_secret_')) return 'is a secret key';
  const parts = key.split('.');
  if (parts.length !== 3) return null;
  const claims = jwtPayload(parts[1] ?? '');
  if (!claims) return 'is a malformed JWT';
  return claims.role === 'anon' ? null : `is a ${typeof claims.role === 'string' ? claims.role : 'role-less'} JWT, not the anon key`;
}

const BASE64URL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

/**
 * A JWT segment's JSON object, or null when it is not one.
 *
 * Written out rather than handed to `atob`, because a JWT is **base64url** (`-` and `_`
 * where base64 has `+` and `/`, and no `=` padding) and this runs on Hermes as well as in
 * a browser and in Node: nothing here depends on which of them provides `atob`, `Buffer`
 * or `TextDecoder`, or on how strictly it treats padding. The bytes are read as UTF-8
 * through `decodeURIComponent`, which every JavaScript engine has.
 *
 * Strict: a character outside the base64url alphabet, a length no encoder produces, bytes
 * that are not UTF-8 or text that is not a JSON object all answer null. Trailing `=` is
 * tolerated, because some encoders pad.
 */
export function jwtPayload(segment: string): Record<string, unknown> | null {
  const body = segment.replace(/=+$/, '');
  if (body.length === 0 || body.length % 4 === 1) return null;
  let bits = 0;
  let buffered = 0;
  let escaped = '';
  for (const char of body) {
    const value = BASE64URL.indexOf(char);
    if (value < 0) return null;
    // Sixteen bits are plenty: at most thirteen are ever waiting to be read.
    buffered = ((buffered << 6) | value) & 0xffff;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      escaped += `%${((buffered >> bits) & 0xff).toString(16).padStart(2, '0')}`;
    }
  }
  try {
    const value: unknown = JSON.parse(decodeURIComponent(escaped));
    return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

const schema = z.object({
  variant: z.enum(['development', 'preview', 'production']),

  /**
   * The release lane, which the variant cannot express.
   *
   * `beta` builds the **production** variant, because a bundle identifier cannot change
   * between a TestFlight build and the App Store release that replaces it. So
   * `variant === 'production'` is true of a friend beta and of a public release alike,
   * and anything asking "is somebody testing this?" has to ask the lane instead.
   *
   * Optional, and absent outside an EAS build — a local `expo start` has no lane. The
   * fallbacks below are what make that absence mean something rather than nothing.
   */
  lane: z.enum(['development', 'preview', 'beta', 'production']).optional(),

  supabaseUrl: z.string().url(),
  supabaseAnonKey: z
    .string()
    .min(1)
    .superRefine((key, ctx) => {
      const problem = nonPublicKeyProblem(key);
      if (problem) ctx.addIssue({ code: 'custom', message: `supabaseAnonKey ${problem}` });
    }),

  // Optional so the project runs with no Sentry or PostHog account at all.
  // Both integrations become no-ops when absent, which keeps a contributor from
  // needing credentials to a service they have no reason to touch. An empty
  // string is normalised to undefined, because a .env with a blank value is the
  // ordinary way to say "not configured".
  sentryDsn: z
    .string()
    .optional()
    .transform((v) => v || undefined)
    .pipe(z.string().url().optional()),
  posthogKey: z
    .string()
    .optional()
    .transform((v) => v || undefined),
  posthogHost: z.string().url().default('https://us.i.posthog.com'),
});

const parsed = schema.safeParse(Constants.expoConfig?.extra ?? {});

if (!parsed.success) {
  // A custom issue carries its own reason (never the value); the rest are named by path.
  const missing = parsed.error.issues
    .map((i) => (i.code === 'custom' ? i.message : i.path.join('.')))
    .join(', ');
  throw new Error(
    `Invalid app configuration: ${missing}. Check .env against .env.example and restart the bundler.`,
  );
}

export const env = parsed.data;

export const isProduction = env.variant === 'production';

/**
 * The lane, with the variant as a fallback.
 *
 * A build with no `BINGD_LANE` is not on EAS, so it is somebody's own machine, and the
 * variant is the closest true answer. Written as a fallback rather than a default in the
 * schema so that the absence is visible here, where the consequence is.
 */
export const lane: 'development' | 'preview' | 'beta' | 'production' = env.lane ?? env.variant;

/**
 * Is somebody testing this build?
 *
 * **Not `!isProduction`.** A Beta build carries the production variant — same bundle
 * identifier, same scheme, because neither can change between a TestFlight build and the
 * App Store release that replaces it — while running against the nonproduction backend.
 * Gating on the variant hid the build diagnostics from exactly the people who needed them
 * most, which is what independent review 28 objected to: a production-variant binary
 * pointed at a test database, with nothing on screen saying so.
 *
 * Only a real `production` lane is a release.
 */
export const isRelease = lane === 'production';

/** Non-production builds show a persistent environment badge (client.md §8). */
export const showEnvironmentBadge = !isProduction;
