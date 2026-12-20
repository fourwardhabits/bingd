/**
 * The lane, and the one question it answers that the variant cannot.
 *
 * Independent review 28 found the diagnostics block in Settings gated on
 * `variant !== 'production'`. That reads correctly and is wrong for exactly one lane:
 * **Beta builds the production variant** — a bundle identifier cannot change between a
 * TestFlight build and the App Store release that replaces it — while talking to the
 * nonproduction backend. So the gate hid the version, channel, runtime and backend from
 * the friend beta, which is the one audience running a store-identity binary against a
 * test database and the one audience placed to notice if that were wrong.
 *
 * Every case below is a build that exists or is about to. The module reads its
 * configuration once at import, so each test re-imports it under a fresh mock.
 */

type Extra = Record<string, unknown>;

const BASE: Extra = {
  supabaseUrl: 'https://abheeqyjzekiowkztfxv.supabase.co',
  supabaseAnonKey: 'anon-key-for-tests',
};

function loadEnv(extra: Extra) {
  let loaded!: typeof import('./env');
  jest.isolateModules(() => {
    jest.doMock('expo-constants', () => ({
      __esModule: true,
      default: { expoConfig: { extra } },
    }));
    // `require` rather than `import`: the module reads its configuration at import time
    // and throws on a bad one, so each case has to load it *after* its own mock is in
    // place. A static import is hoisted above the mock and would load it once.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    loaded = require('./env');
  });
  return loaded;
}

afterEach(() => {
  jest.resetModules();
  jest.dontMock('expo-constants');
});

describe('the release lane', () => {
  it('is the lane the build declared', () => {
    for (const lane of ['development', 'preview', 'beta', 'production'] as const) {
      const variant = lane === 'beta' ? 'production' : lane;
      expect(loadEnv({ ...BASE, variant, lane }).lane).toBe(lane);
    }
  });

  it('falls back to the variant when no lane was declared', () => {
    // Not an EAS build — somebody's own machine, where there is no lane. The variant is
    // the closest true answer rather than a guess.
    expect(loadEnv({ ...BASE, variant: 'preview' }).lane).toBe('preview');
    expect(loadEnv({ ...BASE, variant: 'development' }).lane).toBe('development');
  });

  it('refuses a lane that is not a lane', () => {
    // The typo case. `"BINGD_LANE": "previev"` must fail at startup rather than
    // resolving to something plausible.
    expect(() => loadEnv({ ...BASE, variant: 'preview', lane: 'previev' })).toThrow(
      /Invalid app configuration/,
    );
  });
});

describe('isRelease — the gate on everything a tester needs and the public does not', () => {
  it('is false for a Beta build, which carries the production variant', () => {
    /**
     * The whole finding, as one assertion. Both fields say `production` about the
     * *identity*; only the lane says anything about who is holding the phone.
     */
    const beta = loadEnv({ ...BASE, variant: 'production', lane: 'beta' });
    expect(beta.env.variant).toBe('production');
    expect(beta.isProduction).toBe(true);
    expect(beta.isRelease).toBe(false);
  });

  it('is false for development and preview', () => {
    expect(loadEnv({ ...BASE, variant: 'development', lane: 'development' }).isRelease).toBe(false);
    expect(loadEnv({ ...BASE, variant: 'preview', lane: 'preview' }).isRelease).toBe(false);
  });

  it('is true only for a real production lane', () => {
    expect(loadEnv({ ...BASE, variant: 'production', lane: 'production' }).isRelease).toBe(true);
  });

  it('treats an undeclared lane on a production variant as a release', () => {
    // The conservative direction. With no lane there is no evidence anybody is testing,
    // and showing a fingerprint to a member of the public is the mistake worth avoiding.
    expect(loadEnv({ ...BASE, variant: 'production' }).isRelease).toBe(true);
  });
});

describe('the environment badge is a different question, and stays on the variant', () => {
  it('is off for a Beta build, which must look like the store build it is', () => {
    // Deliberately *not* moved to the lane. The badge exists so three variants can sit on
    // one home screen and be told apart (client.md §8); a friend tester has one Bingd and
    // a coloured strip across their screen is noise, not diagnostics.
    expect(loadEnv({ ...BASE, variant: 'production', lane: 'beta' }).showEnvironmentBadge).toBe(
      false,
    );
    expect(loadEnv({ ...BASE, variant: 'preview', lane: 'preview' }).showEnvironmentBadge).toBe(
      true,
    );
  });
});

describe('a build with no usable backend fails at startup', () => {
  it('throws rather than producing a confusing network error on the first query', () => {
    expect(() => loadEnv({ variant: 'production', lane: 'production' })).toThrow(
      /Invalid app configuration/,
    );
    expect(() => loadEnv({ ...BASE, supabaseUrl: 'not-a-url', variant: 'preview' })).toThrow(
      /supabaseUrl/,
    );
  });
});

/**
 * The anon key slot may only carry a public key (IQA round 1, 2026-12-19).
 *
 * Whatever is configured here is inlined into every bundle. These are synthetic tokens with
 * junk signatures: what matters is the role the payload names, which is all a leaked key
 * would need to be dangerous.
 */
describe('supabaseAnonKey refuses anything but a public key', () => {
  const jwtWithRole = (claims: Record<string, unknown>) =>
    [
      Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url'),
      Buffer.from(JSON.stringify({ iss: 'supabase', ref: 'abheeqyjzekiowkztfxv', ...claims })).toString('base64url'),
      'c2lnbmF0dXJl',
    ].join('.');

  it('refuses a service_role JWT at startup, without printing it', () => {
    const key = jwtWithRole({ role: 'service_role' });
    let message = '';
    try {
      loadEnv({ ...BASE, variant: 'preview', supabaseAnonKey: key });
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toMatch(/Invalid app configuration: supabaseAnonKey is a service_role JWT, not the anon key/);
    expect(message).not.toContain(key);
    expect(message).not.toContain(key.split('.')[1]);
  });

  it('refuses an sb_secret_ key and a role-less JWT', () => {
    expect(() => loadEnv({ ...BASE, variant: 'preview', supabaseAnonKey: 'sb_secret_abc123' })).toThrow(
      /supabaseAnonKey is a secret key/,
    );
    expect(() => loadEnv({ ...BASE, variant: 'preview', supabaseAnonKey: jwtWithRole({}) })).toThrow(
      /role-less JWT/,
    );
    expect(() =>
      loadEnv({ ...BASE, variant: 'preview', supabaseAnonKey: jwtWithRole({ role: 'authenticated' }) }),
    ).toThrow(/authenticated JWT/);
  });

  it('accepts the anon JWT, a publishable key, and an opaque test placeholder', () => {
    for (const key of [jwtWithRole({ role: 'anon' }), 'sb_publishable_abc123', 'anon-key-for-tests', 'ci']) {
      expect(loadEnv({ ...BASE, variant: 'preview', supabaseAnonKey: key }).env.supabaseAnonKey).toBe(key);
    }
  });
});

/**
 * Base64url, Hermes, and a key the decoder cannot read (IQA round 2, 2026-12-19).
 *
 * A JWT segment is base64url: `-` and `_` where base64 has `+` and `/`, and no padding.
 * `atob` reads neither, and Hermes, browsers and Node do not agree on what else it
 * forgives. Round 1 decoded with `atob` inside a `catch` that accepted whatever it could not
 * read, so the failure the review predicted was silent: a decoder that tripped on a real
 * service_role key would have let it ship. These pin both directions with tokens whose
 * payload carries `-` and `_` and no padding, and pin that the decoder needs no `atob`.
 */
describe('supabaseAnonKey: base64url JWTs, publishable keys and malformed tokens', () => {
  const segment = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const HEADER = segment({ alg: 'HS256', typ: 'JWT' });

  /**
   * A JWT whose payload segment contains both `-` and `_` and is unpadded (its length is
   * not a multiple of four). Found by varying a filler claim, deterministically, and checked
   * rather than assumed, so the test cannot quietly stop exercising the case it is for.
   */
  function base64UrlJwt(role: string): string {
    for (let n = 0; n < 10_000; n += 1) {
      const payload = segment({ iss: 'supabase', ref: 'abheeqyjzekiowkztfxv', role, iat: 1_700_000_000, exp: 2_000_000_000, n: `~${'?'.repeat(n % 7)}>${n}` });
      if (payload.includes('-') && payload.includes('_') && payload.length % 4 !== 0) {
        return `${HEADER}.${payload}.c2lnbmF0dXJl`;
      }
    }
    throw new Error('no payload with both - and _ found');
  }

  const problemOf = (key: string) => {
    try {
      loadEnv({ ...BASE, variant: 'preview', supabaseAnonKey: key });
      return null;
    } catch (error) {
      return (error as Error).message;
    }
  };

  it('fixtures really are unpadded base64url with - and _, which plain atob rejects', () => {
    for (const role of ['service_role', 'anon']) {
      const payload = base64UrlJwt(role).split('.')[1] ?? '';
      expect(payload).toMatch(/-/);
      expect(payload).toMatch(/_/);
      expect(payload).not.toMatch(/=/);
      expect(payload.length % 4).not.toBe(0);
      // What the review was worried about: a decoder that does not convert first throws.
      expect(() => atob(payload)).toThrow();
    }
  });

  it('(a) refuses an unpadded base64url service_role JWT containing - and _', () => {
    const key = base64UrlJwt('service_role');
    const message = problemOf(key);
    expect(message).toMatch(/supabaseAnonKey is a service_role JWT, not the anon key/);
    expect(message).not.toContain(key.split('.')[1]);
  });

  it('(b) accepts an unpadded base64url anon JWT containing - and _', () => {
    const key = base64UrlJwt('anon');
    expect(loadEnv({ ...BASE, variant: 'preview', supabaseAnonKey: key }).env.supabaseAnonKey).toBe(key);
  });

  it('(c) accepts an sb_publishable_ key, which is not a JWT', () => {
    const key = 'sb_publishable_Q2-x_9fKp3Lr7Tz_aB-cD1';
    expect(loadEnv({ ...BASE, variant: 'preview', supabaseAnonKey: key }).env.supabaseAnonKey).toBe(key);
  });

  it('accepts a padded anon payload and UTF-8 claims, as some encoders produce', () => {
    const padded = `${HEADER}.${Buffer.from(JSON.stringify({ role: 'anon', iss: 'supabase', x: 1 })).toString('base64')}.sig`;
    expect(padded.split('.')[1]).toMatch(/=$/);
    expect(problemOf(padded)).toBeNull();
    expect(problemOf(`${HEADER}.${segment({ role: 'anon', note: 'Jürgen — 映画' })}.sig`)).toBeNull();
    expect(problemOf(`${HEADER}.${segment({ role: 'service_role', note: 'Jürgen — 映画' })}.sig`)).toMatch(/service_role JWT/);
  });

  it('refuses a three-segment key it cannot read, instead of letting it through', () => {
    const plainBase64 = Buffer.from(JSON.stringify({ role: 'service_role', pad: '>>>???' })).toString('base64');
    expect(plainBase64).toMatch(/[+/]/); // the case is real: base64's own alphabet, not base64url's
    for (const key of [
      `${HEADER}.@@@.sig`, // not base64url at all
      `${HEADER}..sig`, // an empty payload
      `${HEADER}.${segment({ role: 'anon' })}A.sig`, // a length no encoder produces
      `${HEADER}.${Buffer.from('not json').toString('base64url')}.sig`,
      `${HEADER}.${segment(['anon'])}.sig`, // JSON, but not an object
      `${HEADER}.${Buffer.from([0xff, 0xfe, 0x7b, 0x7d]).toString('base64url')}.sig`, // not UTF-8
      `${HEADER}.${plainBase64}.sig`, // base64, not base64url
    ]) {
      expect([key, problemOf(key)]).toEqual([key, expect.stringMatching(/supabaseAnonKey is a malformed JWT/)]);
    }
  });

  it('decides the same with no atob, Buffer or TextDecoder in the runtime (Hermes needs none of them)', () => {
    const saved = { atob: globalThis.atob, Buffer: globalThis.Buffer, TextDecoder: globalThis.TextDecoder };
    const service = base64UrlJwt('service_role');
    const anon = base64UrlJwt('anon');
    const g = globalThis as Record<string, unknown>;
    try {
      delete g.atob;
      delete g.Buffer;
      delete g.TextDecoder;
      expect(typeof g.atob).toBe('undefined');
      expect(problemOf(service)).toMatch(/is a service_role JWT/);
      expect(problemOf(anon)).toBeNull();
    } finally {
      Object.assign(g, saved);
    }
  });
});
