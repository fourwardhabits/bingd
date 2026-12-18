#!/usr/bin/env node
/**
 * B403R: a TEMPORARY, staging-only instrumented COPY of tmdb-adapter, for one supervised QA run.
 * It replays the exact candidate's title-page Similar blend against live TMDB data.
 *
 *   node scripts/rec-eval/similar-staging-eval.mjs generate --candidate <checkout> --out <dir> [--search]
 *   node scripts/rec-eval/similar-staging-eval.mjs verify-restored --deployed <dir> --candidate <checkout>
 *   node scripts/rec-eval/similar-staging-eval.mjs score --candidate <checkout> <responses.json>
 *
 * `generate` reads a clean checkout of the candidate and writes a copy of its adapter to <dir>.
 * Every shipped module is copied byte for byte. `index.ts` gains one import and one marked
 * service-only case. That case hands the eval the candidate's own Similar provider object from
 * `handleSimilarTitle`, verbatim, with `charge` bound to undefined: whatever discovery the
 * candidate does, the eval runs it. A provider entry may read the public catalogue
 * (`media_items`) and nothing else; it gets the adapter's client only through a read-only guard.
 * The copy adds two files: the eval module and its frozen inputs (the candidate's own EVAL_SET,
 * the adapter's git tree and the provider's shape). Nothing under supabase/functions changes.
 * `--search` adds the optional fixed search challenge (`search-eval-b403r`): the candidate's
 * own page-1 search and cast step over `SEARCH_QUERIES` alone, provider only.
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
const GENERATOR = 2;
const TEMPLATE = new URL('./similar-staging-eval/eval-action.ts', import.meta.url);
const SEARCH_TEMPLATE = new URL('./similar-staging-eval/search-action.ts', import.meta.url);
export const SEARCH_ACTION = 'search-eval-b403r';
/** The fixed search challenge: these queries, in this order, and nothing else. */
export const SEARCH_QUERIES = ['MAD', 'mad telugu', 'MAD 2023', 'Happy Days Telugu', 'Happy Days Tamannaah', 'Don Shah Rukh Khan', 'Nani Telugu', 'Dune Zendaya'];
/** The limit the app's search asks for (PROVIDER_RESULTS). */
const SEARCH_LIMIT = 20;
const ADAPTER = 'supabase/functions/tmdb-adapter';
const EVAL = 'scripts/rec-eval/similar-eval.mjs';
const IMPORT_ANCHOR = "import * as tmdb from './tmdb.ts';\n";
const IMPORT_LINE = `import { readOnlyCatalog, runStagingSimilarEval } from './b403r-staging-eval.ts'; // ${MARK}\n`;
const SEARCH_IMPORT_LINE = `import { runStagingSearchEval } from './b403r-search-eval.ts'; // ${MARK}\n`;
const DEFAULT_ANCHOR = /^( *)default:\n *return fail\('BG400', `Unknown action/gm;

const sha256 = (s) => createHash('sha256').update(s).digest('hex');
const git = (cwd, ...args) => execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8' }).trim();
const shipped = (dir) => readdirSync(dir).filter((f) => !f.endsWith('.test.ts')).sort();
/** The adapter's shipped TypeScript modules by name, where providerLiteral looks for helpers. */
export const adapterSources = (dir) => new Map(shipped(dir).filter((f) => f.endsWith('.ts')).map((f) => [f, readFileSync(join(dir, f), 'utf8')]));

/** Public catalogue metadata only: no user column, readable by anyone (RLS `using (true)`). */
export const PUBLIC_CATALOG = ['media_items'];

/**
 * What the instrumented case looks like. The caller check is the adapter's existing pattern.
 * The provider is the candidate's own literal; a catalogue entry sees `db` only as the guard.
 */
const caseBlock = (pad, provider, topics, search) =>
  [
    `// ${MARK} begin: temporary staging-only eval (scripts/rec-eval/similar-staging-eval.mjs). Restore the uninstrumented adapter after the run.`,
    `case '${ACTION}': {`,
    `  if (caller.kind !== 'service') return fail('BG403', '${ACTION} requires service role', 403);`,
    ...(provider.catalog_tables.length ? [`  const catalogDb = readOnlyCatalog(db, ${JSON.stringify(provider.catalog_tables)}) as unknown as typeof db; // the guard at run time; the client's type for the candidate's reader`] : []),
    `  const evaluated = await runStagingSimilarEval(body, {`,
    `    callerKind: caller.kind,`,
    `    supabaseUrl: Deno.env.get('SUPABASE_URL'),`,
    `    searchKind: tmdb.searchKind,`,
    ...(topics.length ? [`    keyword: tmdb.b403rTopicKeyword,`] : []),
    `    provider: (kind: 'movie', tmdbId: number) => {`,
    `      const charge = undefined;`,
    ...(provider.catalog_tables.length ? [`      const db = catalogDb;`] : []),
    `      return ${provider.text};`,
    `    },`,
    `    display: (entries) => normalizeList(entries as tmdb.TmdbSearchResult[], new Map(tmdb.knownGenres), SIMILAR_SIZE, 'movie'),`,
    `    errorStatus: (cause) => (cause instanceof tmdb.TmdbError ? cause.status : null),`,
    `  });`,
    `  return json(evaluated.payload, evaluated.status);`,
    `}`,
    ...(search
      ? [
          `case '${SEARCH_ACTION}': {`,
          `  if (caller.kind !== 'service') return fail('BG403', '${SEARCH_ACTION} requires service role', 403);`,
          `  const searched = await runStagingSearchEval(body, {`,
          `    callerKind: caller.kind,`,
          `    supabaseUrl: Deno.env.get('SUPABASE_URL'),`,
          `    multi: tmdb.b403rSearchMulti,`,
          `    searchKind: tmdb.searchKind,`,
          `    searchPeople: tmdb.searchPeople,`,
          `    personDetail: tmdb.personDetail,`,
          `    knownGenres: tmdb.knownGenres,`,
          `    castCandidates: MAX_CAST_CANDIDATES,`,
          `    castPatience: CAST_PATIENCE,`,
          `    castDeadlineMs: CAST_DEADLINE_MS,`,
          `    errorStatus: (cause) => (cause instanceof tmdb.TmdbError ? cause.status : null),`,
          `  });`,
          `  return json(searched.payload, searched.status);`,
          `}`,
        ]
      : []),
    `// ${MARK} end`,
  ]
    .map((line) => `${pad}${line}\n`)
    .join('');

// ---------------------------------------------------------------------------
// The candidate's Similar provider, read rather than rewritten
// ---------------------------------------------------------------------------

const PROVIDER = /await fillTitleBlend<[^>]*>\(tmdbId, (\{\n[\s\S]*?\n[ \t]*\})\);/g;
const SCOPE = new Set(['kind', 'tmdbId', 'charge', 'tmdb', 'async', 'await', 'undefined', 'null', 'true', 'false']);
const WRITES = /\.(insert|upsert|update|delete|rpc)\(|adminClient\(|createClient\(|fetch\(|Deno\.|tmdb\.|storeInOrder|putFacet|claimFacet|chargeTo|\.storage\b|\.auth\b|\.schema\(/;

/** The text with comments blanked, strings kept: what the parser reads. */
function uncommented(text) {
  let out = '';
  let quote = null;
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (quote) {
      out += c;
      if (c === '\\') out += text[(i += 1)] ?? '';
      else if (c === quote) quote = null;
    } else if (c === '/' && text[i + 1] === '/') {
      while (i < text.length && text[i] !== '\n') i += 1;
      out += '\n';
    } else if (c === '/' && text[i + 1] === '*') {
      i = text.indexOf('*/', i + 2);
      if (i < 0) return null;
      i += 1;
      out += ' ';
    } else {
      if (c === "'" || c === '"' || c === '`') quote = c;
      out += c;
    }
  }
  return out;
}

/** Splits at commas outside brackets and strings. */
function topLevel(text) {
  const parts = [];
  let depth = 0;
  let quote = null;
  let from = 0;
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (quote) {
      if (c === '\\') i += 1;
      else if (c === quote) quote = null;
    } else if (c === "'" || c === '"' || c === '`') quote = c;
    else if ('([{'.includes(c)) depth += 1;
    else if (')]}'.includes(c)) depth -= 1;
    else if (c === ',' && depth === 0) {
      parts.push(text.slice(from, i));
      from = i + 1;
    }
  }
  parts.push(text.slice(from));
  return parts.map((p) => p.trim()).filter(Boolean);
}

/** Identifiers an expression reads from its scope: no property names, no string contents. */
function freeNames(expr) {
  if (expr.includes('${')) return null;
  const bare = expr.replace(/'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|`[^`]*`/g, "''");
  return [...new Set([...bare.matchAll(/(?<![.\w$])([A-Za-z_$][\w$]*)/g)].map((m) => m[1]))];
}

/** The body of a named function in the candidate adapter, or null. */
function functionBody(sources, name) {
  const found = [];
  for (const [file, text] of sources) {
    for (const m of text.matchAll(new RegExp(`(?:^|\\n)(?:export )?(?:async )?function ${name}\\(`, 'g'))) found.push([file, text, m.index + m[0].length]);
  }
  if (found.length !== 1) return null;
  const [, text, at] = found[0];
  const open = text.indexOf('{\n', at);
  if (open < 0) return null;
  let depth = 0;
  for (let i = open; i < text.length; i += 1) {
    if (text[i] === '{') depth += 1;
    else if (text[i] === '}' && (depth -= 1) === 0) return text.slice(open, i + 1);
  }
  return null;
}

/**
 * The provider object the candidate's `handleSimilarTitle` gives `fillTitleBlend`, and what
 * each entry reaches: `tmdb` (the provider client), `catalog` (a public catalogue read) or
 * `value`. Anything else, a user id, a write, another client, is a refusal.
 */
export function providerLiteral(index, sources) {
  const all = [...index.matchAll(PROVIDER)];
  if (all.length !== 1) throw new Error('incompatible candidate: missing exactly one `fillTitleBlend<…>(tmdbId, {…})` provider');
  const text = all[0][1];
  const plain = uncommented(text);
  if (plain === null) throw new Error('incompatible candidate: provider with an unclosed comment');
  const keys = {};
  const tables = new Set();
  const problems = [];
  for (const entry of topLevel(plain.slice(1, -1))) {
    const m = /^([A-Za-z_$][\w$]*)\s*(?::\s*([\s\S]+))?$/.exec(entry);
    if (!m) {
      problems.push(`unreadable provider entry ${entry.slice(0, 40)}`);
      continue;
    }
    const [, key, value = key] = m;
    const arrow = /^(?:async\s+)?(?:\(([^()]*)\)|([A-Za-z_$][\w$]*))\s*=>/.exec(value);
    // Plain or destructured (`{ language, terms }`) parameters, and those of arrows inside.
    const bound = (list) => list.replace(/^\{|\}$/g, '').split(',').map((p) => p.trim()).filter(Boolean);
    const params = arrow ? bound((arrow[1] ?? arrow[2]).trim()) : [];
    if (params.some((p) => !/^[A-Za-z_$][\w$]*$/.test(p))) {
      problems.push(`${key}: parameters other than plain or destructured names`);
      continue;
    }
    const inner = arrow ? value.slice(arrow[0].length) : value;
    for (const m of inner.matchAll(/(?:\(([^()]*)\)|\b([A-Za-z_$][\w$]*))\s*=>/g)) params.push(...bound((m[1] ?? m[2]).trim()));
    const names = freeNames(inner);
    if (!names) {
      problems.push(`${key}: a template expression`);
      continue;
    }
    const outside = names.filter((n) => !SCOPE.has(n) && !params.includes(n));
    if (!outside.length) {
      keys[key] = names.includes('tmdb') ? 'tmdb' : 'value';
      continue;
    }
    if (!outside.includes('db') || names.includes('tmdb')) {
      problems.push(`${key} reaches ${outside.join(', ')}`);
      continue;
    }
    // A catalogue entry: `db` handed to named readers of the public catalogue, plus pure
    // mappers and numeric constants of the adapter; nothing else.
    for (const helper of outside.filter((n) => n !== 'db')) {
      if (/^[A-Z][A-Z0-9_]*$/.test(helper) && new RegExp(`^const ${helper} = \\d[\\d_]*;$`, 'm').test(index)) continue;
      const body = functionBody(sources, helper);
      if (!body) {
        problems.push(`${key}: ${helper} is not one function of the adapter`);
        continue;
      }
      if (WRITES.test(body)) {
        problems.push(`${key}: ${helper} writes or reaches a client`);
        continue;
      }
      const reads = [...body.matchAll(/\bdb\s*\.from\('([a-z_]+)'\)/g)].map((r) => r[1]);
      const mentions = (body.match(/\bdb\b/g) ?? []).length;
      const tableCalls = (body.match(/\.from\(/g) ?? []).length;
      // A pure mapper: no client and no table. A reader: every `db` use is one literal public table.
      const pure = mentions === 0 && tableCalls === 0;
      const reader = reads.length > 0 && tableCalls === reads.length && mentions === reads.length && reads.every((t) => PUBLIC_CATALOG.includes(t));
      if (!pure && !reader) problems.push(`${key}: ${helper} is not a read of ${PUBLIC_CATALOG.join(', ')} alone`);
      else reads.forEach((t) => tables.add(t));
    }
    keys[key] = 'catalog';
  }
  if (keys.kind !== 'value' || keys.titleSignals !== 'tmdb' || keys.discover !== 'tmdb') problems.push('kind, titleSignals and discover as the adapter wires them');
  if (problems.length) throw new Error(`incompatible candidate: provider ${problems.join('; ')}`);
  return { text, keys, catalog_tables: [...tables].sort() };
}

/**
 * Appended to the copy's tmdb.ts, through the adapter's own private `request`, only when needed:
 * - with a topic vocabulary: the eval script's `/keyword/{id}` check (topicVocabulary), for the
 *   frozen ids alone;
 * - with `--search`: `/search/multi` exactly as the candidate's `searchMulti` asks it (its own
 *   params, copied), but with a patience, for the frozen queries' page 1 alone.
 * Nothing calls them but the eval.
 */
const tmdbReaders = ({ topicIds, multiParams }) =>
  [
    `// ${MARK} begin: temporary readers for the staging-only eval. Restore the uninstrumented adapter after the run.`,
    ...(topicIds.length
      ? [
          `const B403R_TOPIC_IDS: readonly number[] = ${JSON.stringify(topicIds)};`,
          `export function b403rTopicKeyword(id: number, patience?: RequestPatience): Promise<{ id?: number; name?: string }> {`,
          `  if (!B403R_TOPIC_IDS.includes(id)) return Promise.reject(new TmdbError(\`B403R_TOPIC_ONLY: \${id} is not a frozen topic id\`, 400));`,
          `  return request<{ id?: number; name?: string }>(\`/keyword/\${id}\`, {}, undefined, patience);`,
          `}`,
        ]
      : []),
    ...(multiParams
      ? [
          `const B403R_SEARCH_QUERIES: readonly string[] = ${JSON.stringify(SEARCH_QUERIES)};`,
          `export function b403rSearchMulti(query: string, page: number, patience: RequestPatience): Promise<TmdbSearchPage<TmdbSearchResult>> {`,
          `  if (page !== 1 || !B403R_SEARCH_QUERIES.includes(query)) return Promise.reject(new TmdbError('B403R_SEARCH_ONLY: not a frozen query', 400));`,
          `  return request<TmdbSearchPage<TmdbSearchResult>>('/search/multi', ${multiParams}, undefined, patience);`,
          `}`,
        ]
      : []),
    `// ${MARK} end`,
  ].map((line) => `${line}\n`).join('');

/** The candidate's index.ts, recovered from the copy's by dropping the marked lines. */
export function uninstrument(source) {
  let skipping = false;
  return source
    .split(/(?<=\n)/)
    .filter((line) => {
      if (line === IMPORT_LINE || line === SEARCH_IMPORT_LINE) return false;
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
  for (const s of ['async function resolveCaller(', "if (caller.kind !== 'service') return fail('BG403'", 'const SIMILAR_SIZE = ', 'const json = (', 'const fail = (', 'const db = adminClient();']) need(index.includes(s), s);
  // normalizeList in scope: its own function, or a named import from a sibling module.
  need(index.includes('function normalizeList(') || /^import \{[^}]*\bnormalizeList\b[^}]*\} from '\.\/[\w-]+\.ts';$/m.test(index), 'normalizeList in index.ts scope');
  for (const s of ['export function searchKind(', 'export class TmdbError', 'export const knownGenres']) need(tmdbSrc.includes(s), `tmdb.ts ${s}`);
  const dir = join(candidate, ADAPTER);
  const provider = providerLiteral(index, adapterSources(dir));
  for (const call of new Set([...provider.text.matchAll(/\btmdb\.(\w+)\(/g)].map((m) => m[1]))) {
    need(new RegExp(`export (?:async )?function ${call}\\(`).test(tmdbSrc), `tmdb.ts ${call}`);
  }
  const signature = /export function searchKind\(([\s\S]*?)\)\s*:/.exec(tmdbSrc)?.[1] ?? '';
  const searchPages = /filters\?: \{ year\?: number \}/.test(signature) ? 1 : 2;
  const blend = await import(pathToFileURL(join(candidate, ADAPTER, 'similar-title.ts')).href);
  for (const f of ['fillTitleBlend', 'blendSimilar', 'storableIn', 'adultIds', 'thematicKeywords']) need(typeof blend[f] === 'function', `similar-title.ts ${f}`);
  // The topic vocabulary the eval script checks (topicVocabulary), grouped by id in its order.
  const topics = [];
  for (const [term, id] of blend.TOPIC_KEYWORDS ?? []) {
    if (!Number.isSafeInteger(id) || id <= 0 || typeof term !== 'string') need(false, 'TOPIC_KEYWORDS of word → positive id');
    const at = topics.find((t) => t.id === id);
    if (at) at.words.push(term);
    else topics.push({ id, words: [term] });
  }
  if (topics.length) {
    need(tmdbSrc.includes('\nasync function request<T>(') && tmdbSrc.includes('export type RequestPatience') && tmdbSrc.endsWith('}\n'), 'tmdb.ts private request<T>, RequestPatience and a closing line');
  }
  need(Number.isInteger(blend.MAX_COLD_ATTEMPTS), 'similar-title.ts MAX_COLD_ATTEMPTS');
  const { EVAL_SET } = await import(pathToFileURL(join(candidate, EVAL)).href);
  const has = (from, to) => EVAL_SET?.some?.((f) => f.title === from.title && f.year === from.year && f.lang === from.lang && f.expect?.some((e) => e.title === to.title && e.year === to.year && e.lang === to.lang));
  const MAD = { title: 'MAD', year: 2023, lang: 'te' };
  const HAPPY = { title: 'Happy Days', year: 2007, lang: 'te' };
  need(Array.isArray(EVAL_SET) && EVAL_SET.every((f) => typeof f.title === 'string' && Number.isInteger(f.year) && typeof f.lang === 'string'), 'EVAL_SET of {title, year, lang}');
  need(has(MAD, HAPPY) && has(HAPPY, MAD), 'EVAL_SET with the MAD / Happy Days pair');
  if (missing.length) throw new Error(`incompatible candidate: missing ${missing.join('; ')}`);
  return { evalSet: EVAL_SET, provider, searchPages, topics };
}

/** What the search challenge relies on: the candidate's pure search and cast step, and searchMulti's params. */
function searchCompatible(candidate) {
  const dir = join(candidate, ADAPTER);
  const src = (f) => (existsSync(join(dir, f)) ? readFileSync(join(dir, f), 'utf8') : '');
  const missing = [];
  const need = (ok, what) => ok || missing.push(what);
  const wants = {
    'index.ts': ['const MAX_CAST_CANDIDATES = ', 'const CAST_PATIENCE: tmdb.RequestPatience = ', 'const CAST_DEADLINE_MS = '],
    'search.ts': ['export async function searchTitlePage(', 'export type TitleSearch = '],
    'title-cast.ts': ['export function pageOneCastSearch(', 'export function withKnownLanguages(', 'export function withinDeadline<', 'export type TitleCastProvider = ', 'export type CreditedTitle = '],
    'normalize.ts': ['export function castSearchResults(', 'export function personCredits('],
    'tmdb.ts': ['export function searchKind(', 'export function searchPeople(', 'export function personDetail(', 'export type TmdbSearchPage', 'export type TmdbSearchResult', 'export type TmdbPersonDetail', 'export type TmdbPersonSearchResult'],
  };
  for (const [f, list] of Object.entries(wants)) for (const w of list) need(src(f).includes(w), `${f} ${w}`);
  const multi = /export function searchMulti\(\s*query: string,\s*charge\?: Charge,\s*page = 1,\s*\): Promise<TmdbSearchPage<TmdbSearchResult>> \{\s*return request\(\s*'\/search\/multi',\s*(\{[^{}]*\}),\s*charge,?\s*\);\s*\}/.exec(src('tmdb.ts'));
  need(multi, "tmdb.ts searchMulti as request('/search/multi', {…}, charge)");
  if (missing.length) throw new Error(`incompatible candidate for --search: missing ${missing.join('; ')}`);
  return { multiParams: multi[1] };
}

export async function generate({ candidate, out, search = false }) {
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

  const { evalSet, provider, searchPages, topics } = await compatible(candidate);
  const multiParams = search ? searchCompatible(candidate).multiParams : null;
  const src = join(candidate, ADAPTER);
  const files = shipped(src);
  if (files.some((f) => !statSync(join(src, f)).isFile())) throw new Error('incompatible candidate: missing a flat adapter directory');
  const frozen = {
    generator: GENERATOR,
    candidate_commit: git(candidate, 'rev-parse', 'HEAD'),
    adapter_tree: git(candidate, 'rev-parse', `HEAD:${ADAPTER}`),
    eval_set_sha256: sha256(JSON.stringify(evalSet)),
    eval_set_size: evalSet.length,
    search_pages: searchPages,
    provider: { keys: provider.keys, catalog_tables: provider.catalog_tables },
    topics,
    search: search ? { queries: SEARCH_QUERIES, queries_sha256: sha256(JSON.stringify(SEARCH_QUERIES)), limit: SEARCH_LIMIT } : null,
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
      const withImport = text.replace(IMPORT_ANCHOR, IMPORT_ANCHOR + IMPORT_LINE + (search ? SEARCH_IMPORT_LINE : ''));
      bytes = Buffer.from(withImport.replace(DEFAULT_ANCHOR, (m, pad) => caseBlock(pad, provider, topics, search) + m), 'utf8');
      if (uninstrument(bytes.toString('utf8')) !== text) throw new Error('internal: the instrumented index.ts does not reduce to the candidate');
      status = 'instrumented';
    } else if (f === 'tmdb.ts' && (topics.length || multiParams)) {
      const text = bytes.toString('utf8');
      if (!text.endsWith('}\n')) throw new Error('incompatible candidate: tmdb.ts must end with a closing line');
      bytes = Buffer.from(text + tmdbReaders({ topicIds: topics.map((t) => t.id), multiParams }), 'utf8');
      if (uninstrument(bytes.toString('utf8')) !== text) throw new Error('internal: the instrumented tmdb.ts does not reduce to the candidate');
      status = 'instrumented';
    }
    writeFileSync(join(dest, f), bytes);
    manifest.files[f] = { sha256: sha256(bytes), status };
  }
  const added = {
    'b403r-staging-eval.ts': readFileSync(TEMPLATE, 'utf8'),
    'b403r-eval-frozen.ts': `// ${MARK}: generated by scripts/rec-eval/similar-staging-eval.mjs. Temporary; never under supabase/functions.\nexport const FROZEN = ${JSON.stringify(frozen, null, 1)};\n`,
  };
  if (search) added['b403r-search-eval.ts'] = readFileSync(SEARCH_TEMPLATE, 'utf8');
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
 * Scores collected responses against the candidate they came from: the candidate eval script's
 * own `gates()` over its own row shape where it exports one, and B403R's gates beside them
 * (docs/release/similar-title/README.md): every one of the films, the MAD / Happy Days pair in
 * each other's first six, no named regression, English retention, no language collapse and the
 * cold budget. Responses from another adapter tree or eval set are refused, not scored.
 */
export async function score({ payloads, candidate }) {
  candidate = resolve(candidate);
  const { EVAL_SET, gates: candidateGates, BARS = {} } = await import(pathToFileURL(join(candidate, EVAL)).href);
  const tree = git(candidate, 'rev-parse', `HEAD:${ADAPTER}`);
  const setSha = sha256(JSON.stringify(EVAL_SET));
  for (const p of payloads) {
    if (p?.adapter_tree !== tree || p?.eval_set_sha256 !== setSha) {
      throw new Error(`refusing: a response from another candidate or eval set (adapter_tree ${String(p?.adapter_tree).slice(0, 12)}, expected ${tree.slice(0, 12)})`);
    }
  }
  const bySeed = new Map();
  for (const seed of payloads.flatMap((p) => p.seeds ?? [])) {
    if (bySeed.has(seed.seed)) throw new Error(`refusing: seed ${seed.seed} answered twice; keep one response per seed`);
    bySeed.set(seed.seed, seed);
  }
  // The topic check runs once, with seed 0; a second one is a second run mixed in.
  const topicRuns = payloads.map((p) => p.topics).filter(Boolean);
  if (topicRuns.length > 1) throw new Error('refusing: the topic vocabulary was checked twice; keep one response per seed');
  const topics = topicRuns[0]?.checked ?? null;
  const total = EVAL_SET.length;
  const seeds = EVAL_SET.map((film, i) => bySeed.get(i) ?? { seed: i, film, status: 'not run' });
  const rows = seeds.map((s, i) => (s.status === 'ok' ? s.row : { film: EVAL_SET[i], error: s.row?.error ?? s.status }));
  const providerRows = seeds.map((s, i) => (s.status === 'ok' ? s.rowProviderOnly ?? s.row : rows[i]));
  const ok = rows.filter((r) => !r.error);
  const unresolved = ok.flatMap((r) => r.expected.filter((e) => e.error).map((e) => `${r.film.title}→${e.want.title}: ${e.diagnosis}`));
  const complete = ok.length === total && unresolved.length === 0;

  const rowOf = (title, year) => ok.find((r) => r.film.title === title && r.film.year === year);
  const rank = (from, to) => rowOf(from.title, from.year)?.expected.find((e) => e.want.title === to.title && e.want.year === to.year) ?? null;
  const MAD = { title: 'MAD', year: 2023 };
  const HAPPY = { title: 'Happy Days', year: 2007 };
  const pair = { 'MAD→Happy Days': rank(MAD, HAPPY), 'Happy Days→MAD': rank(HAPPY, MAD) };
  const en = ok.filter((r) => r.film.lang === 'en');
  const enKept = en.reduce((a, r) => a + r.stability, 0) / (en.length || 1);
  const regressions = ok.flatMap((r) => r.expected.filter((e) => e.inBefore && !e.inAfter).map((e) => `${r.film.title}→${e.want.title}`));
  const avoided = ok.flatMap((r) => (r.avoided ?? []).map((a) => `${r.film.title}→${a.title}`));
  const collapsed = seeds.filter((s) => s.status === 'ok' && s.language?.collapse).map((s) => s.film.title);
  const retention = BARS.englishStability ?? 6;
  const budget = BARS.coldRequests ?? 3;
  const maxCalls = Math.max(0, ...ok.map((r) => r.adapterCalls));
  const http_errors = {};
  for (const e of [...seeds.flatMap((s) => s.requests?.http_errors ?? []), ...(topicRuns[0]?.http_errors ?? [])]) http_errors[e.status ?? 'transport'] = (http_errors[e.status ?? 'transport'] ?? 0) + 1;
  const catalogueReads = seeds.reduce((a, s) => a + (s.requests?.catalog ?? 0), 0);

  const b403r = {
    complete: { pass: complete, value: `${ok.length}/${total} films`, errors: seeds.filter((s) => s.status !== 'ok').map((s) => ({ seed: s.seed, film: s.film?.title, ...(s.error ?? { kind: s.status }), identity: undefined, detail: undefined })), unresolved },
    reciprocal_top6: {
      pass: Object.values(pair).every((e) => e?.rank != null && e.rank <= 6),
      ranks: Object.fromEntries(Object.entries(pair).map(([k, e]) => [k, e?.rank ?? null])),
      diagnoses: Object.fromEntries(Object.entries(pair).map(([k, e]) => [k, e?.diagnosis ?? 'not run'])),
    },
    no_named_regression: { pass: regressions.length === 0 && avoided.length === 0, regressions, avoided },
    english_retention: { pass: en.length > 0 && enKept >= retention, average_kept: Math.round(enKept * 10) / 10, n: en.length, bar: retention },
    no_language_collapse: { pass: collapsed.length === 0, collapsed },
    budget: { pass: ok.length > 0 && maxCalls <= budget, max_adapter_calls: maxCalls, bar: budget },
  };
  // The candidate's gates over the adapter as deployed (the pass bar), and over the same
  // answers without the catalogue leg: the reading its provider-only eval script makes.
  const candidate_ = typeof candidateGates === 'function' ? candidateGates({ rows, complete, topics }) : null;
  const providerOnly = typeof candidateGates === 'function' ? candidateGates({ rows: providerRows, complete, topics }) : null;
  const pairOffline = Object.fromEntries(
    [['MAD→Happy Days', MAD, HAPPY], ['Happy Days→MAD', HAPPY, MAD]].map(([k, from, to]) => {
      const e = providerRows.find((r) => !r.error && r.film.title === from.title && r.film.year === from.year)?.expected.find((x) => x.want.title === to.title);
      return [k, e ? `${e.rank ?? '—'} (${e.diagnosis})` : 'not run'];
    }),
  );
  const pass = Object.values(b403r).every((g) => g.pass) && (candidate_ ? candidate_.pass === true : true);
  const line = (k, g) => `- ${k}: **${g.pass ? 'pass' : 'FAIL'}** ${JSON.stringify({ ...g, pass: undefined })}`;
  const markdown = [
    `# B403R Similar: live staging replay of ${tree.slice(0, 12)}`,
    '',
    `**${pass ? 'PASS' : 'FAIL'}**${complete ? '' : ' (incomplete run: not evidence for the pass bar)'}`,
    '',
    "## The candidate's gates",
    ...(candidate_ ? Object.entries(candidate_.checks).map(([k, g]) => line(k, g)) : ['- the candidate eval exports no gates(); B403R gates only']),
    '',
    '## Without the catalogue leg (the provider-only reading; comparison, not the bar)',
    ...(providerOnly ? Object.entries(providerOnly.checks).map(([k, g]) => line(k, g)) : ['- no candidate gates']),
    `- the pair without the catalogue: ${JSON.stringify(pairOffline)}; catalogue reads in the run: ${catalogueReads}`,
    '',
    '## B403R gates',
    ...Object.entries(b403r).map(([k, g]) => line(k, g)),
    `- http errors by status: ${JSON.stringify(http_errors)}`,
    '',
    'Not measured live: page-2 recall (`page2` is null) and keyword/genre shares, which need requests the adapter does not make.',
  ].join('\n');
  return { pass, gates: b403r, candidate: candidate_, provider_only: providerOnly, topics, http_errors, rows, markdown };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [cmd, ...args] = process.argv.slice(2);
  const opt = (name) => args[args.indexOf(`--${name}`) + 1];
  if (cmd === 'generate') {
    const m = await generate({ candidate: opt('candidate') ?? '.', out: opt('out'), search: args.includes('--search') });
    console.log(JSON.stringify({ ...m, files: Object.fromEntries(Object.entries(m.files).map(([f, v]) => [f, `${v.status} ${v.sha256.slice(0, 12)}`])) }, null, 2));
  } else if (cmd === 'verify-restored') {
    verifyRestored({ deployed: opt('deployed'), candidate: opt('candidate') ?? '.' });
    console.log('restored: no eval action or file, and every deployed module matches the candidate');
  } else if (cmd === 'score') {
    const file = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--candidate').at(-1);
    const raw = JSON.parse(readFileSync(file, 'utf8'));
    const payloads = (Array.isArray(raw) ? raw : [raw]).map((r) => (typeof r?.content === 'string' ? JSON.parse(r.content) : r?.content ?? r));
    const s = await score({ payloads, candidate: opt('candidate') ?? '.' });
    console.log(s.markdown);
    if (!s.pass) process.exitCode = 1;
  } else {
    console.error('usage: similar-staging-eval.mjs generate --candidate <checkout> --out <dir> [--search] | verify-restored --deployed <dir> --candidate <checkout> | score --candidate <checkout> <responses.json>');
    process.exitCode = 2;
  }
}
