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
 */
export function nonPublicKeyProblem(key: string): string | null {
  if (key.startsWith('sb_secret_')) return 'is a secret key';
  const parts = key.split('.');
  if (parts.length !== 3) return null;
  let claims: { role?: unknown } | null = null;
  try {
    const base64 = (parts[1] ?? '').replace(/-/g, '+').replace(/_/g, '/');
    claims = JSON.parse(atob(base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=')));
  } catch {
    return null;
  }
  if (!claims || typeof claims !== 'object') return null;
  return claims.role === 'anon' ? null : `is a ${typeof claims.role === 'string' ? claims.role : 'role-less'} JWT, not the anon key`;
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
