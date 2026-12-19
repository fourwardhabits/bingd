#!/usr/bin/env node
/**
 * **Canary build: can a service-role value reach anything a client downloads?**
 * IQA round 1, 2026-12-19.
 *
 *   node scripts/security/client-secret-canary.mjs            # the web site build
 *   node scripts/security/client-secret-canary.mjs --expo     # and an Expo web export
 *   node scripts/security/client-secret-canary.mjs --native   # and the native app (IQA round 2)
 *
 * `--native` exports the app for Android and iOS (Metro, then Hermes bytecode: what an EAS
 * Update ships and what a store binary embeds) and reads the public app config
 * (`expo config --type public`), which is how the anon key reaches a phone: the binary
 * embeds it at build time and every EAS Update manifest carries it as `extra`. Neither needs
 * a native toolchain; both run on Linux, and neither touches a fingerprint input.
 *
 * Plants freshly generated, synthetic canaries (never a real key) in the build environment
 * and searches every output byte for them:
 *
 *   - `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_SECRET_KEY`, `TMDB_ACCESS_TOKEN`: privileged
 *     values present in the environment, as they are on an operator's machine. **Must be
 *     absent** from the output.
 *   - `EXPO_PUBLIC_SUPABASE_ANON_KEY`: a public anon canary. **Must be present**; it is the
 *     positive control that proves the search can see configuration that does ship.
 *   - The web build again with the **service** canary pasted into the anon slot: `build.mjs`
 *     must withhold it (absent from the output).
 *   - **Ambient secrets**: every variable already in this process's environment whose name
 *     says it is a credential (`*KEY*`, `*TOKEN*`, `*SECRET*`, `*PASSWORD*`, `*SERVICE_ROLE*`)
 *     is a canary too, unplanted: on an operator's machine those are real, and the Expo export
 *     runs with them present. Reported by **name** only; a value is never printed.
 *
 * Builds in temporary sandboxes; the repository's own `web/dist` is not touched. Exit 0 when
 * every expectation holds, 1 otherwise. Prints canary *tags*, never a whole canary.
 * Not an `npm run` alias: `package.json` scripts are an Expo fingerprint input.
 */
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const STAGING = 'fjxhcbowoxuzulwirzyr';

const tag = (label) => `${label}${randomBytes(8).toString('hex')}`;
const jwt = (claims) =>
  [{ alg: 'HS256', typ: 'JWT' }, { iss: 'supabase', ref: STAGING, ...claims }]
    .map((part) => Buffer.from(JSON.stringify(part)).toString('base64url'))
    .join('.') + '.' + Buffer.from('canary-signature').toString('base64url');

const serviceTag = tag('SVCCANARY');
const anonTag = tag('ANONCANARY');
const SERVICE = jwt({ role: 'service_role', canary: serviceTag });
const ANON = jwt({ role: 'anon', canary: anonTag });
const SECRET = `sb_secret_${tag('SECRETCANARY')}`;
const TMDB = tag('TMDBCANARY');

/** Every file under `dir`, read as bytes, searched for each needle (raw and as it would appear base64url-encoded). */
function search(dir, needles) {
  const found = Object.fromEntries(Object.keys(needles).map((k) => [k, []]));
  const walk = (d) => {
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) walk(p);
      else {
        const text = readFileSync(p).toString('latin1');
        for (const [k, values] of Object.entries(needles)) {
          if (values.some((v) => text.includes(v))) found[k].push(p.slice(dir.length + 1));
        }
      }
    }
  };
  walk(dir);
  return found;
}

/** The needles for one planted value: the whole value, and the distinctive tag inside it. */
const needles = {
  service: [SERVICE, serviceTag, SERVICE.split('.')[1]],
  secret: [SECRET],
  tmdb: [TMDB],
  anon: [ANON],
};

/** Real credentials already in the environment (name -> value), never printed. Public names excluded. */
const ambient = Object.fromEntries(
  Object.entries(process.env).filter(
    ([name, value]) =>
      /KEY|TOKEN|SECRET|PASSWORD|SERVICE_ROLE/i.test(name) &&
      !name.startsWith('EXPO_PUBLIC_') &&
      typeof value === 'string' &&
      value.length >= 8,
  ),
);
for (const [name, value] of Object.entries(ambient)) needles[`ambient:${name}`] = [value];

const results = [];
const expect = (name, ok, detail) => {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
};

function webSandbox() {
  const sandbox = mkdtempSync(join(tmpdir(), 'bingd-canary-web-'));
  for (const file of ['build.mjs', 'deep-links.config.json', 'distribution.config.json']) {
    cpSync(join(ROOT, 'web', file), join(sandbox, file));
  }
  cpSync(join(ROOT, 'web', 'src'), join(sandbox, 'src'), { recursive: true });
  return sandbox;
}

const baseEnv = { PATH: process.env.PATH, HOME: process.env.HOME };
const privileged = { SUPABASE_SERVICE_ROLE_KEY: SERVICE, SUPABASE_SECRET_KEY: SECRET, TMDB_ACCESS_TOKEN: TMDB };
const cleanup = [];

try {
  // 1. The site, built as a local build against staging, with privileged values in the env.
  {
    const sandbox = webSandbox();
    cleanup.push(sandbox);
    const run = spawnSync(process.execPath, [join(sandbox, 'build.mjs')], {
      encoding: 'utf8',
      env: { ...baseEnv, ...privileged, EXPO_PUBLIC_SUPABASE_URL: `https://${STAGING}.supabase.co`, EXPO_PUBLIC_SUPABASE_ANON_KEY: ANON },
    });
    expect('web build succeeds', run.status === 0, run.status === 0 ? '' : run.stderr.slice(-300));
    const found = search(join(sandbox, 'dist'), needles);
    expect('web: service-role canary absent from every output file', found.service.length === 0, found.service.join(', '));
    expect('web: sb_secret_ canary absent', found.secret.length === 0, found.secret.join(', '));
    expect('web: TMDB token canary absent', found.tmdb.length === 0, found.tmdb.join(', '));
    expect('web: anon canary PRESENT (positive control: the search sees shipped config)', found.anon.length > 0, `${found.anon.length} file(s)`);
  }

  // 2. The service key pasted into the public slot: build.mjs must withhold it.
  {
    const sandbox = webSandbox();
    cleanup.push(sandbox);
    const run = spawnSync(process.execPath, [join(sandbox, 'build.mjs')], {
      encoding: 'utf8',
      env: { ...baseEnv, EXPO_PUBLIC_SUPABASE_URL: `https://${STAGING}.supabase.co`, EXPO_PUBLIC_SUPABASE_ANON_KEY: SERVICE },
    });
    expect('web build with a service key in the anon slot still succeeds (withheld, not refused)', run.status === 0);
    const found = search(join(sandbox, 'dist'), needles);
    expect('web: misplaced service-role key withheld from every output file', found.service.length === 0, found.service.join(', '));
    expect('web: build log says why, without printing the key', /not an anon key/.test(run.stdout + run.stderr) && !(run.stdout + run.stderr).includes(SERVICE));
  }

  // 3. Optional: an Expo web export of the app itself (the Metro bundle and its manifest).
  if (process.argv.includes('--expo')) {
    const out = mkdtempSync(join(tmpdir(), 'bingd-canary-expo-'));
    cleanup.push(out);
    // `--clear`: Metro caches the transformed manifest, so without it a second run serves the
    // first run's inlined config. The positive control below caught exactly that: the fresh
    // anon canary was missing, which also meant "absent" proved nothing about this run.
    const run = spawnSync('npx', ['expo', 'export', '--platform', 'web', '--clear', '--output-dir', out], {
      cwd: ROOT,
      encoding: 'utf8',
      timeout: 15 * 60_000,
      env: {
        ...process.env,
        ...privileged,
        CI: '1',
        EXPO_NO_TELEMETRY: '1',
        APP_VARIANT: 'preview',
        EXPO_PUBLIC_SUPABASE_URL: `https://${STAGING}.supabase.co`,
        EXPO_PUBLIC_SUPABASE_ANON_KEY: ANON,
      },
    });
    expect('expo export (web) succeeds', run.status === 0, run.status === 0 ? '' : `${run.error ?? ''} ${(run.stderr ?? '').slice(-400)}`);
    if (run.status === 0) {
      const found = search(out, needles);
      expect('expo: service-role canary absent from the bundle and assets', found.service.length === 0, found.service.join(', '));
      expect('expo: sb_secret_ canary absent', found.secret.length === 0, found.secret.join(', '));
      expect('expo: TMDB token canary absent', found.tmdb.length === 0, found.tmdb.join(', '));
      expect('expo: anon canary PRESENT (positive control)', found.anon.length > 0, `${found.anon.length} file(s)`);
      const ambientFound = Object.keys(ambient).filter((name) => found[`ambient:${name}`].length > 0);
      expect(
        `expo: none of the ${Object.keys(ambient).length} credential-named variables in the build environment reached the output`,
        ambientFound.length === 0,
        ambientFound.length ? `found: ${ambientFound.join(', ')}` : Object.keys(ambient).join(', ') || 'none set',
      );
    }
  }

  // 4. Optional: the native app (IQA round 2, 2026-12-19).
  if (process.argv.includes('--native')) {
    const nativeEnv = {
      ...process.env,
      ...privileged,
      CI: '1',
      EXPO_NO_TELEMETRY: '1',
      APP_VARIANT: 'preview',
      EXPO_PUBLIC_SUPABASE_URL: `https://${STAGING}.supabase.co`,
      EXPO_PUBLIC_SUPABASE_ANON_KEY: ANON,
    };
    const ambientIn = (found) => Object.keys(ambient).filter((name) => found[`ambient:${name}`].length > 0);

    for (const platform of ['android', 'ios']) {
      const out = mkdtempSync(join(tmpdir(), `bingd-canary-${platform}-`));
      cleanup.push(out);
      const run = spawnSync('npx', ['expo', 'export', '--platform', platform, '--clear', '--output-dir', out], {
        cwd: ROOT,
        encoding: 'utf8',
        timeout: 15 * 60_000,
        env: nativeEnv,
      });
      expect(`expo export (${platform}) succeeds`, run.status === 0, run.status === 0 ? '' : `${run.error ?? ''} ${(run.stderr ?? '').slice(-400)}`);
      if (run.status !== 0) continue;
      // The positive control for bytecode: a string `src/lib/env.ts` compiles into every
      // native bundle. Found, it proves this search reads Hermes' string table; the anon key
      // is not in the bundle at all (the app reads it from the app config, checked below).
      const found = search(out, { ...needles, control: ['Invalid app configuration'] });
      const bundles = found.control.filter((file) => file.endsWith('.hbc'));
      expect(`${platform}: Hermes bundle searched (positive control: a known app string found in bytecode)`, bundles.length > 0, `${bundles.length} .hbc file(s)`);
      expect(`${platform}: service-role canary absent from the bundle and assets`, found.service.length === 0, found.service.join(', '));
      expect(`${platform}: sb_secret_ canary absent`, found.secret.length === 0, found.secret.join(', '));
      expect(`${platform}: TMDB token canary absent`, found.tmdb.length === 0, found.tmdb.join(', '));
      const leaked = ambientIn(found);
      expect(
        `${platform}: none of the ${Object.keys(ambient).length} credential-named variables in the build environment reached the output`,
        leaked.length === 0,
        leaked.length ? `found: ${leaked.join(', ')}` : Object.keys(ambient).join(', ') || 'none set',
      );
    }

    // The public app config: what the binary embeds and every update manifest carries.
    const config = spawnSync('npx', ['expo', 'config', '--type', 'public', '--json'], {
      cwd: ROOT,
      encoding: 'utf8',
      timeout: 5 * 60_000,
      env: nativeEnv,
    });
    let parsed = null;
    try {
      parsed = JSON.parse(config.stdout);
    } catch {
      parsed = null;
    }
    expect('expo config --type public succeeds', config.status === 0 && parsed !== null, config.status === 0 ? '' : (config.stderr ?? '').slice(-300));
    if (parsed) {
      const text = config.stdout;
      const has = (values) => values.some((v) => text.includes(v));
      expect('native config: anon canary PRESENT in extra.supabaseAnonKey (positive control: where the key ships)', parsed.extra?.supabaseAnonKey === ANON);
      expect('native config: service-role canary absent', !has(needles.service));
      expect('native config: sb_secret_ canary absent', !has(needles.secret));
      expect('native config: TMDB token canary absent', !has(needles.tmdb));
      const leaked = Object.keys(ambient).filter((name) => has(needles[`ambient:${name}`]));
      expect('native config: no credential-named variable from the environment', leaked.length === 0, leaked.length ? `found: ${leaked.join(', ')}` : '');
    }
  }
} finally {
  for (const dir of cleanup) rmSync(dir, { recursive: true, force: true });
}

const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} canary expectations hold.`);
process.exitCode = failed ? 1 : 0;
