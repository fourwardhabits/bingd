#!/usr/bin/env node
/**
 * B403R: a TEMPORARY, staging-only instrumented COPY of tmdb-adapter, for one supervised QA run.
 * It replays the exact candidate's title-page Similar blend against live TMDB data.
 *
 *   node scripts/rec-eval/similar-staging-eval.mjs generate --candidate <checkout> --out <dir>
 *   node scripts/rec-eval/similar-staging-eval.mjs verify-restored --deployed <dir> --candidate <checkout>
 *   node scripts/rec-eval/similar-staging-eval.mjs score <responses.json>
 *
 * `generate` reads a clean checkout of the candidate and writes a copy of its adapter to <dir>.
 * Every shipped module is copied byte for byte. `index.ts` gains one import and one marked
 * service-only case. The copy adds two files: the eval module and its frozen inputs (the
 * candidate's own EVAL_SET and the adapter's git tree). Nothing under supabase/functions changes.
 * This script deploys nothing, invokes nothing and reads nothing remote. Running the copy, and
 * restoring the uninstrumented adapter, are the operator's steps: see similar-staging-eval.md.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

export const STAGING_URL = 'https://fjxhcbowoxuzulwirzyr.supabase.co';
export const ACTION = 'similar-eval-b403r';
export const MARK = 'B403R-STAGING-EVAL';
const GENERATOR = 1;
const TEMPLATE = new URL('./similar-staging-eval/eval-action.ts', import.meta.url);
const ADAPTER = 'supabase/functions/tmdb-adapter';
const EVAL = 'scripts/rec-eval/similar-eval.mjs';
const IMPORT_ANCHOR = "import * as tmdb from './tmdb.ts';\n";
const IMPORT_LINE = `import { runStagingSimilarEval } from './b403r-staging-eval.ts'; // ${MARK}\n`;
const DEFAULT_ANCHOR = /^( *)default:\n *return fail\('BG400', `Unknown action/gm;

const sha256 = (s) => createHash('sha256').update(s).digest('hex');
const git = (cwd, ...args) => execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8' }).trim();
const shipped = (dir) => readdirSync(dir).filter((f) => !f.endsWith('.test.ts')).sort();

/** What the instrumented case looks like. The caller check is the adapter's existing pattern. */
const caseBlock = (pad) =>
  [
    `// ${MARK} begin: temporary staging-only eval (scripts/rec-eval/similar-staging-eval.mjs). Restore the uninstrumented adapter after the run.`,
    `case '${ACTION}': {`,
    `  if (caller.kind !== 'service') return fail('BG403', '${ACTION} requires service role', 403);`,
    `  const evaluated = await runStagingSimilarEval(body, {`,
    `    callerKind: caller.kind,`,
    `    supabaseUrl: Deno.env.get('SUPABASE_URL'),`,
    `    searchKind: tmdb.searchKind,`,
    `    titleSignals: tmdb.titleSignals,`,
    `    discover: tmdb.discover,`,
    `    display: (entries) => normalizeList(entries as tmdb.TmdbSearchResult[], new Map(tmdb.knownGenres), SIMILAR_SIZE, 'movie'),`,
    `    errorStatus: (cause) => (cause instanceof tmdb.TmdbError ? cause.status : null),`,
    `  });`,
    `  return json(evaluated.payload, evaluated.status);`,
    `}`,
    `// ${MARK} end`,
  ]
    .map((line) => `${pad}${line}\n`)
    .join('');

/** The candidate's index.ts, recovered from the copy's by dropping the marked lines. */
export function uninstrument(source) {
  let skipping = false;
  return source
    .split(/(?<=\n)/)
    .filter((line) => {
      if (line === IMPORT_LINE) return false;
      if (line.includes(`// ${MARK} begin`)) skipping = true;
      const keep = !skipping;
      if (line.includes(`// ${MARK} end`)) skipping = false;
      return keep;
    })
    .join('');
}

/** Everything the copy relies on, or a refusal naming what is missing. */
async function compatible(candidate) {
  const missing = [];
  const need = (ok, what) => ok || missing.push(what);
  const index = readFileSync(join(candidate, ADAPTER, 'index.ts'), 'utf8');
  const tmdbSrc = readFileSync(join(candidate, ADAPTER, 'tmdb.ts'), 'utf8');
  if (index.includes(MARK)) throw new Error('refusing: the candidate adapter is already instrumented');
  need(index.split(IMPORT_ANCHOR).length === 2, 'one `import * as tmdb` line');
  need((index.match(DEFAULT_ANCHOR) ?? []).length === 1, 'one `default:` case answering BG400 Unknown action');
  for (const s of ['async function resolveCaller(', "if (caller.kind !== 'service') return fail('BG403'", 'function normalizeList(', 'const SIMILAR_SIZE = ', 'const json = (', 'const fail = (']) need(index.includes(s), s);
  for (const s of ['export function searchKind(', 'export function titleSignals(', 'export function discover(', 'export class TmdbError', 'export const knownGenres']) need(tmdbSrc.includes(s), `tmdb.ts ${s}`);
  const blend = await import(pathToFileURL(join(candidate, ADAPTER, 'similar-title.ts')).href);
  for (const f of ['fillTitleBlend', 'blendSimilar', 'storableIn', 'adultIds', 'thematicKeywords']) need(typeof blend[f] === 'function', `similar-title.ts ${f}`);
  need(Number.isInteger(blend.MAX_COLD_ATTEMPTS), 'similar-title.ts MAX_COLD_ATTEMPTS');
  const { EVAL_SET } = await import(pathToFileURL(join(candidate, EVAL)).href);
  const has = (from, to) => EVAL_SET?.some?.((f) => f.title === from.title && f.year === from.year && f.lang === from.lang && f.expect?.some((e) => e.title === to.title && e.year === to.year && e.lang === to.lang));
  const MAD = { title: 'MAD', year: 2023, lang: 'te' };
  const HAPPY = { title: 'Happy Days', year: 2007, lang: 'te' };
  need(Array.isArray(EVAL_SET) && EVAL_SET.every((f) => typeof f.title === 'string' && Number.isInteger(f.year) && typeof f.lang === 'string'), 'EVAL_SET of {title, year, lang}');
  need(has(MAD, HAPPY) && has(HAPPY, MAD), 'EVAL_SET with the MAD / Happy Days pair');
  if (missing.length) throw new Error(`incompatible candidate: missing ${missing.join('; ')}`);
  return EVAL_SET;
}

export async function generate({ candidate, out }) {
  candidate = resolve(candidate);
  out = resolve(out);
  const inside = relative(join(candidate, 'supabase'), out);
  if (!inside.startsWith('..') && !inside.startsWith(sep)) throw new Error(`refusing: --out must be outside ${join(candidate, 'supabase')}`);
  const dirty = git(candidate, 'status', '--porcelain', '--', ADAPTER, 'supabase/config.toml', EVAL);
  if (dirty) throw new Error(`refusing: candidate not clean:\n${dirty}`);
  const config = readFileSync(join(candidate, 'supabase/config.toml'), 'utf8');
  const section = config.split(/^\[functions\.tmdb-adapter\]\s*$/m)[1]?.split(/^\[/m)[0] ?? '';
  if (!/^verify_jwt\s*=\s*true\s*$/m.test(section)) throw new Error('refusing: the candidate config.toml must keep verify_jwt = true for tmdb-adapter');
  if (existsSync(out) && readdirSync(out).length) throw new Error(`refusing to overwrite a non-empty ${out}`);

  const evalSet = await compatible(candidate);
  const src = join(candidate, ADAPTER);
  const files = shipped(src);
  if (files.some((f) => !statSync(join(src, f)).isFile())) throw new Error('incompatible candidate: missing a flat adapter directory');
  const frozen = {
    generator: GENERATOR,
    candidate_commit: git(candidate, 'rev-parse', 'HEAD'),
    adapter_tree: git(candidate, 'rev-parse', `HEAD:${ADAPTER}`),
    eval_set_sha256: sha256(JSON.stringify(evalSet)),
    eval_set: evalSet,
  };

  const dest = join(out, ADAPTER);
  mkdirSync(dest, { recursive: true });
  const manifest = { marker: MARK, action: ACTION, staging_url: STAGING_URL, ...frozen, eval_set: undefined, files: {} };
  for (const f of files) {
    let bytes = readFileSync(join(src, f));
    let status = 'unchanged';
    if (f === 'index.ts') {
      const text = bytes.toString('utf8');
      const withImport = text.replace(IMPORT_ANCHOR, IMPORT_ANCHOR + IMPORT_LINE);
      bytes = Buffer.from(withImport.replace(DEFAULT_ANCHOR, (m, pad) => caseBlock(pad) + m), 'utf8');
      if (uninstrument(bytes.toString('utf8')) !== text) throw new Error('internal: the instrumented index.ts does not reduce to the candidate');
      status = 'instrumented';
    }
    writeFileSync(join(dest, f), bytes);
    manifest.files[f] = { sha256: sha256(bytes), status };
  }
  const added = {
    'b403r-staging-eval.ts': readFileSync(TEMPLATE, 'utf8'),
    'b403r-eval-frozen.ts': `// ${MARK}: generated by scripts/rec-eval/similar-staging-eval.mjs. Temporary; never under supabase/functions.\nexport const FROZEN = ${JSON.stringify(frozen, null, 1)};\n`,
  };
  for (const [f, text] of Object.entries(added)) {
    writeFileSync(join(dest, f), text);
    manifest.files[f] = { sha256: sha256(text), status: 'added' };
  }
  writeFileSync(join(out, 'supabase/config.toml'), '[functions.tmdb-adapter]\nverify_jwt = true\n');
  writeFileSync(join(out, 'MANIFEST.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  return manifest;
}

/** After the restore: the deployed source has no eval left and matches the candidate. */
export function verifyRestored({ deployed, candidate }) {
  const src = join(resolve(candidate), ADAPTER);
  for (const f of readdirSync(deployed)) {
    if (f.startsWith('b403r-') || readFileSync(join(deployed, f), 'utf8').includes(MARK)) throw new Error(`still instrumented: ${f} (${MARK})`);
  }
  if (!existsSync(join(deployed, 'index.ts'))) throw new Error('no index.ts in the deployed source');
  for (const f of shipped(src)) {
    if (existsSync(join(deployed, f)) && !readFileSync(join(deployed, f)).equals(readFileSync(join(src, f)))) throw new Error(`differs from the candidate: ${f}`);
  }
  return true;
}

/**
 * The documented pass bar (docs/release/similar-title/README.md) over collected responses,
 * with the reciprocal pair read at the first six as B403R asks, and at the nine as documented.
 */
export function score({ seeds, total }) {
  const ok = seeds.filter((s) => s.status === 'ok');
  const film = (title) => ok.find((s) => s.film.title === title);
  const kin = (from, to) => film(from)?.expected?.find((e) => e.want.title === to);
  const pair = { 'MAD→Happy Days': kin('MAD', 'Happy Days'), 'Happy Days→MAD': kin('Happy Days', 'MAD') };
  const ranks = Object.fromEntries(Object.entries(pair).map(([k, e]) => [k, e?.rank_after ?? null]));
  const diagnoses = Object.fromEntries(Object.entries(pair).map(([k, e]) => [k, e?.diagnosis ?? 'not run']));
  const en = ok.filter((s) => s.film.lang === 'en');
  const enKept = en.reduce((a, s) => a + s.metrics.kept, 0) / (en.length || 1);
  const regressions = ok.flatMap((s) => s.expected.filter((e) => e.in_before_top9 && !e.in_top9).map((e) => `${s.film.title}→${e.want.title}`));
  const collapsed = ok.filter((s) => s.metrics.collapse).map((s) => s.film.title);
  const maxBlend = Math.max(0, ...seeds.map((s) => s.requests?.blend ?? 0));
  const httpErrors = {};
  for (const s of seeds) for (const e of s.requests?.http_errors ?? []) httpErrors[e.status ?? 'transport'] = (httpErrors[e.status ?? 'transport'] ?? 0) + 1;
  const distinct = new Set(seeds.map((s) => s.seed)).size;
  const unresolved = ok.flatMap((s) => s.expected.filter((e) => ['unresolved', 'conflict'].includes(e.diagnosis)).map((e) => `${s.film.title}→${e.want.title}`));
  const gates = {
    complete: { pass: distinct === total && ok.length === total && unresolved.length === 0, seeds: `${ok.length}/${total} ok`, errors: seeds.filter((s) => s.status !== 'ok').map((s) => ({ seed: s.seed, ...s.error, identity: undefined })), unresolved },
    reciprocal_top6: { pass: Object.values(ranks).every((r) => r !== null && r <= 6), ranks, diagnoses },
    reciprocal_top9: { pass: Object.values(ranks).every((r) => r !== null && r <= 9), ranks },
    no_named_regression: { pass: regressions.length === 0, regressions },
    english_retention: { pass: en.length > 0 && enKept >= 6, average_kept: Math.round(enKept * 10) / 10, n: en.length, bar: 6 },
    no_language_collapse: { pass: collapsed.length === 0, collapsed },
    budget: { pass: maxBlend <= 3, max_blend_requests: maxBlend, bar: 3 },
    http_errors: httpErrors,
  };
  const line = (k, g) => `- ${k}: **${g.pass ? 'pass' : 'FAIL'}** ${JSON.stringify({ ...g, pass: undefined })}`;
  const markdown = ['# B403R Similar: live staging replay', '', ...Object.entries(gates).filter(([, g]) => 'pass' in g).map(([k, g]) => line(k, g)), `- http errors by status: ${JSON.stringify(httpErrors)}`].join('\n');
  return { gates, markdown };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [cmd, ...args] = process.argv.slice(2);
  const opt = (name) => args[args.indexOf(`--${name}`) + 1];
  if (cmd === 'generate') {
    const m = await generate({ candidate: opt('candidate') ?? '.', out: opt('out') });
    console.log(JSON.stringify({ ...m, files: Object.fromEntries(Object.entries(m.files).map(([f, v]) => [f, `${v.status} ${v.sha256.slice(0, 12)}`])) }, null, 2));
  } else if (cmd === 'verify-restored') {
    verifyRestored({ deployed: opt('deployed'), candidate: opt('candidate') ?? '.' });
    console.log('restored: no eval action or file, and every deployed module matches the candidate');
  } else if (cmd === 'score') {
    const raw = JSON.parse(readFileSync(args[0], 'utf8'));
    const payloads = (Array.isArray(raw) ? raw : [raw]).map((r) => (typeof r?.content === 'string' ? JSON.parse(r.content) : r?.content ?? r));
    const total = payloads.find((p) => p?.eval_set_size)?.eval_set_size ?? 25;
    const s = score({ seeds: payloads.flatMap((p) => p?.seeds ?? []), total });
    console.log(s.markdown);
    if (!Object.values(s.gates).every((g) => !('pass' in g) || g.pass)) process.exitCode = 1;
  } else {
    console.error('usage: similar-staging-eval.mjs generate --candidate <checkout> --out <dir> | verify-restored --deployed <dir> --candidate <checkout> | score <responses.json>');
    process.exitCode = 2;
  }
}
