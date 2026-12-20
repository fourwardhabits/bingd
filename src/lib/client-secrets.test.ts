/**
 * **No service-role key, secret key or privileged variable can reach a client bundle.**
 * IQA round 1, 2026-12-19.
 *
 * A static check over everything that ships to a phone or a browser: `src/` and `app/`
 * (the Metro bundle), `app.config.ts` (which becomes `expoConfig.extra`), and `web/src/`
 * (copied into the site verbatim). Tests and test utilities are excluded because they
 * never ship. What it proves, each as its own assertion so a failure names the rule:
 *
 *   1. Nothing shipped names a privileged variable (`SUPABASE_SERVICE_ROLE_KEY`, a
 *      `*_SECRET*` or `JWT_SECRET`) or carries an `sb_secret_…` key.
 *   2. Nothing shipped carries a JWT literal. A real key in source is a leak whatever its
 *      role; the public anon key arrives through configuration, never as a literal.
 *   3. The Metro bundle reads no `process.env` except `EXPO_PUBLIC_*`, the only prefix Expo
 *      inlines, and no `EXPO_PUBLIC_*` name anywhere describes a secret.
 *   4. `app.config.ts` copies nothing but public values into `extra`: the Supabase pair it
 *      reads is the `EXPO_PUBLIC_` pair, and no privileged variable is read at all.
 *
 * The runtime half is `nonPublicKeyProblem` in `env.ts` (a service_role JWT or a secret key
 * in the anon slot fails at startup); the bundle half, a canary build that looks for a
 * planted service-role value in real output, is `scripts/security/client-secret-canary.mjs`.
 */
import { readdirSync, readFileSync, statSync } from 'fs';
import { join, relative } from 'path';

const ROOT = join(__dirname, '..', '..');

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      if (name === 'node_modules' || name === '__snapshots__' || name === 'test-utils') continue;
      walk(path, out);
    } else if (/\.(ts|tsx|js|jsx|mjs|cjs|json|html)$/.test(name) && !/\.test\.[cm]?[jt]sx?$/.test(name)) {
      out.push(path);
    }
  }
  return out;
}

const bundle = [...walk(join(ROOT, 'src')), ...walk(join(ROOT, 'app'))];
const shipped = [...bundle, join(ROOT, 'app.config.ts'), ...walk(join(ROOT, 'web', 'src'))];
const read = (file: string) => readFileSync(file, 'utf8');
const where = (file: string) => relative(ROOT, file);

/** Every match of `pattern` in `files`, as `path: match`, so a failure says where. */
function hits(files: string[], pattern: RegExp): string[] {
  const found: string[] = [];
  for (const file of files) {
    for (const match of read(file).matchAll(new RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`))) {
      found.push(`${where(file)}: ${match[0].slice(0, 40)}`);
    }
  }
  return found;
}

describe('client code carries no privileged Supabase credential', () => {
  it('scans a real tree (guards against a walk that silently finds nothing)', () => {
    expect(bundle.length).toBeGreaterThan(100);
    expect(shipped.some((f) => f.endsWith('app.config.ts'))).toBe(true);
    expect(shipped.some((f) => f.endsWith(join('web', 'src', 'router.mjs')))).toBe(true);
  });

  it('names no privileged variable and carries no secret key', () => {
    expect(hits(shipped, /SERVICE_ROLE_KEY|SUPABASE_SECRET|JWT_SECRET|SECRET_KEYS?\b/)).toEqual([]);
    expect(hits(shipped, /sb_secret_[A-Za-z0-9_-]+/)).toEqual([]);
  });

  it('carries no JWT literal of any role', () => {
    expect(hits(shipped, /eyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}/)).toEqual([]);
  });

  it('reads no process.env in the bundle except EXPO_PUBLIC_*', () => {
    const reads = hits(bundle, /process\.env(?:\.|\[['"])([A-Za-z0-9_]+)/);
    expect(reads.filter((r) => !/process\.env(?:\.|\[['"])EXPO_PUBLIC_/.test(r))).toEqual([]);
  });

  it('declares no EXPO_PUBLIC_ name that describes a secret, anywhere it could be set', () => {
    const declared = [
      ...shipped,
      join(ROOT, 'eas.json'),
      join(ROOT, '.env.example'),
      ...walk(join(ROOT, '.github', 'workflows')).filter((f) => f.endsWith('.json')),
    ];
    const workflowText = readdirSync(join(ROOT, '.github', 'workflows')).map((f) =>
      read(join(ROOT, '.github', 'workflows', f)),
    );
    const names = new Set<string>();
    for (const text of [...declared.map(read), ...workflowText]) {
      for (const m of text.matchAll(/EXPO_PUBLIC_[A-Z0-9_]+/g)) names.add(m[0]);
    }
    expect(names.size).toBeGreaterThan(0);
    expect([...names].filter((n) => /SERVICE|SECRET|PRIVATE|ROLE_KEY|JWT|PASSWORD/.test(n))).toEqual([]);
  });

  it('app.config.ts reads the public Supabase pair and nothing privileged', () => {
    const config = read(join(ROOT, 'app.config.ts'));
    const names = new Set([...config.matchAll(/process\.env\.([A-Za-z0-9_]+)/g)].map((m) => m[1] ?? ''));
    expect(names.has('EXPO_PUBLIC_SUPABASE_URL')).toBe(true);
    expect(names.has('EXPO_PUBLIC_SUPABASE_ANON_KEY')).toBe(true);
    // `GOOGLE_SERVICES_JSON` is the path to the Firebase config file, a build input, so the
    // rule is SERVICE_ROLE rather than SERVICE.
    expect([...names].filter((n) => /SERVICE_ROLE|SECRET|PRIVATE|JWT|PASSWORD/.test(n))).toEqual([]);
    expect(config).toMatch(/supabaseAnonKey:\s*process\.env\.EXPO_PUBLIC_SUPABASE_ANON_KEY/);
  });
});
