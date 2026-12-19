#!/usr/bin/env node
/**
 * Title-page Similar: live diagnosis and before/after eval (GitHub #398).
 *
 *   TMDB_ACCESS_TOKEN=... node scripts/rec-eval/similar-eval.mjs [--out report.md] [--json out.json]
 *
 * Optional, read-only staging identity and cache check (never Production):
 *
 *   SUPABASE_URL=https://fjxhcbowoxuzulwirzyr.supabase.co SUPABASE_SERVICE_ROLE_KEY=... \
 *   TMDB_ACCESS_TOKEN=... node scripts/rec-eval/similar-eval.mjs --staging
 *
 * Read-only throughout: TMDB GETs, plus `select`s against staging when `--staging` is set.
 * Every flag and every variable is checked **before the first request**: a typo, a missing
 * value or a Production URL exits 2 without spending anything.
 *
 * For each film in EVAL_SET it:
 *  1. resolves the TMDB identity by title, year and original language, and says how sure
 *     it is (`exact`, `year-mismatch`, or `unverified` when nothing in the language
 *     matched). An `unverified` film is listed and left out of every aggregate, because it
 *     is probably another film.
 *  2. builds **before**: `/recommendations` in TMDB order, which is what the `similar` facet
 *     holds today.
 *  3. builds **after**: the adapter's blend, through the adapter's own `gatherBlendInputs`
 *     and `blendSimilar` (`similar-title.ts`), so the eval cannot drift from what ships.
 *  4. scores both top-nines:
 *     - expected hits;
 *     - same-language share;
 *     - genre-overlap share;
 *     - keyword-overlap share: a candidate shares at least one thematic keyword with the
 *       source. Each candidate's keywords are fetched, for the eval only.
 *  5. for every expected title that is not in the nine, classifies the miss:
 *     - **ranking**: in the blend's pool (a candidate it scored) but not in the nine;
 *     - **recall**: not in the pool at all. `deeper` says whether page 2 of
 *       recommendations or similar has it, i.e. whether a deeper read would recall it.
 *     A **resolution** miss (the catalogue dropping an id the facet holds) needs
 *     `--staging`, which marks such ids `unresolved`.
 *
 * Deliberately not an `npm run` alias, like the other rec-eval scripts (`package.json`
 * `scripts` is an input to the Expo runtime fingerprint).
 */
import { realpathSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve as resolvePath } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import {
  BLEND,
  blendSimilar,
  discoverQuery,
  gatherBlendInputs,
  thematicKeywords,
  TITLE_SIGNALS_QUERY,
} from '../../supabase/functions/tmdb-adapter/similar-title.ts';

const require = createRequire(import.meta.url);
/** The two project refs, from the one place the release lanes read them. */
const { PRODUCTION_REF, STAGING_REF } = require('../../config/backends.cjs');

/**
 * 25 films: Telugu and other Indian cinema, other non-English, mainstream English, and one
 * name collision ("Mad Max"). `expect` lists titles a reasonable viewer would call clearly
 * related. These are regression labels for the report, not inputs to the blend.
 */
export const EVAL_SET = [
  { title: 'MAD', year: 2023, lang: 'te', expect: [{ title: 'Happy Days', year: 2007 }] },
  { title: 'Happy Days', year: 2007, lang: 'te', expect: [{ title: 'MAD', year: 2023 }] },
  { title: 'Kotha Bangaru Lokam', year: 2008, lang: 'te' },
  { title: 'Jathi Ratnalu', year: 2021, lang: 'te' },
  { title: 'RRR', year: 2022, lang: 'te' },
  { title: 'Baahubali: The Beginning', year: 2015, lang: 'te', expect: [{ title: 'Baahubali 2: The Conclusion', year: 2017 }] },
  { title: '3 Idiots', year: 2009, lang: 'hi', expect: [{ title: 'Chhichhore', year: 2019 }] },
  { title: 'Chhichhore', year: 2019, lang: 'hi', expect: [{ title: '3 Idiots', year: 2009 }] },
  { title: 'Dil Chahta Hai', year: 2001, lang: 'hi', expect: [{ title: 'Zindagi Na Milegi Dobara', year: 2011 }] },
  { title: 'Premam', year: 2015, lang: 'ml' },
  { title: 'Kumbalangi Nights', year: 2019, lang: 'ml' },
  { title: 'Vikram', year: 2022, lang: 'ta', expect: [{ title: 'Kaithi', year: 2019 }] },
  { title: 'Parasite', year: 2019, lang: 'ko' },
  { title: 'Train to Busan', year: 2016, lang: 'ko' },
  { title: 'Spirited Away', year: 2001, lang: 'ja', expect: [{ title: "Howl's Moving Castle", year: 2004 }] },
  { title: 'Amélie', year: 2001, lang: 'fr' },
  { title: 'Roma', year: 2018, lang: 'es' },
  { title: 'City of God', year: 2002, lang: 'pt' },
  { title: 'Dead Poets Society', year: 1989, lang: 'en' },
  { title: 'The Breakfast Club', year: 1985, lang: 'en' },
  { title: 'Superbad', year: 2007, lang: 'en' },
  { title: 'Inception', year: 2010, lang: 'en' },
  { title: 'The Dark Knight', year: 2008, lang: 'en', expect: [{ title: 'Batman Begins', year: 2005 }] },
  { title: 'Mad Max: Fury Road', year: 2015, lang: 'en' },
  { title: 'Heat', year: 1995, lang: 'en' },
];

const BASE = 'https://api.themoviedb.org/3';

/** The variables whose values must never reach a log line, a report or an error. */
const SECRET_VARIABLES = ['TMDB_ACCESS_TOKEN', 'TMDB_API_KEY', 'SUPABASE_SERVICE_ROLE_KEY'];

/** `text` with every secret value in `env` replaced. The last guard before anything is written. */
export function redact(text, env = process.env) {
  let out = String(text);
  for (const name of SECRET_VARIABLES) {
    const value = env[name];
    if (typeof value === 'string' && value.length >= 4) out = out.split(value).join(`[${name} redacted]`);
  }
  return out;
}

const sleepFor = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * A fetch-JSON for TMDB that counts requests (every attempt). Injected so the test runs
 * offline.
 *
 * - Each attempt has its own timeout, so a hung connection cannot stall the run.
 * - 429, 5xx, timeouts and network errors are retried `retries` times with backoff; a
 *   429's `Retry-After` is honoured, capped at ten seconds. Any other status fails at once.
 * - Errors name the path, never the URL, so an `api_key` query parameter cannot leak.
 */
export function tmdbClient({
  token = process.env.TMDB_ACCESS_TOKEN,
  apiKey = process.env.TMDB_API_KEY,
  fetchImpl = fetch,
  timeoutMs = 10_000,
  retries = 3,
  sleep = sleepFor,
} = {}) {
  let requests = 0;
  let ms = 0;
  const get = async (path, params = {}) => {
    const url = new URL(`${BASE}${path}`);
    url.searchParams.set('language', 'en-US');
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v));
    if (apiKey && !token) url.searchParams.set('api_key', apiKey);
    for (let attempt = 0; ; attempt += 1) {
      const started = Date.now();
      requests += 1;
      let res;
      try {
        res = await fetchImpl(url, {
          headers: { Accept: 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch (cause) {
        ms += Date.now() - started;
        if (attempt < retries) {
          await sleep(500 * 2 ** attempt);
          continue;
        }
        const why = cause?.name === 'TimeoutError' ? `timed out after ${timeoutMs} ms` : (cause?.code ?? cause?.name ?? 'network error');
        throw new Error(`TMDB request failed for ${path}: ${why}`);
      }
      ms += Date.now() - started;
      const retryable = res.status === 429 || res.status >= 500;
      if (retryable && attempt < retries) {
        const after = Number(res.headers?.get?.('Retry-After'));
        await sleep(Number.isFinite(after) && after > 0 ? Math.min(after, 10) * 1000 : 1000 * (attempt + 1));
        continue;
      }
      if (!res.ok) throw new Error(`TMDB ${res.status} for ${path}`);
      return res.json();
    }
  };
  return { get, stats: () => ({ requests, ms }) };
}

/** Lower-case, accents and punctuation folded, so "Howl’s" matches "Howl's" and "AMÉLIE" "Amélie". */
export function normalTitle(title) {
  return String(title ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[’‘`´]/g, "'")
    .replace(/[^\p{L}\p{N}']+/gu, ' ')
    .trim();
}

const yearOf = (r) => (r?.release_date ?? r?.first_air_date ?? '').slice(0, 4);

/** An expected label matches a candidate on either of TMDB's titles, and the year. */
export function matches(r, want) {
  if (!r) return false;
  const wanted = normalTitle(want.title);
  const titled = [r.title, r.original_title, r.name, r.original_name].some((t) => t && normalTitle(t) === wanted);
  return titled && yearOf(r) === String(want.year);
}

/**
 * The TMDB film this row means, and how sure that is:
 *   - `exact`: the language and the year match;
 *   - `year-mismatch`: the language matches, no result in that year did;
 *   - `unverified`: nothing in the language; the first result is used and **flagged**, and
 *     the row is kept out of every aggregate.
 */
export async function resolveIdentity(tmdb, { title, year, lang }) {
  const page = await tmdb.get('/search/movie', { query: title, year, include_adult: 'false' });
  const results = page.results ?? [];
  const exact = results.find((r) => r.original_language === lang && yearOf(r) === String(year));
  if (exact) return { hit: exact, confidence: 'exact' };
  const sameLanguage = results.find((r) => r.original_language === lang);
  if (sameLanguage) return { hit: sameLanguage, confidence: 'year-mismatch' };
  return results[0] ? { hit: results[0], confidence: 'unverified' } : null;
}

/**
 * The adapter's own provider reads and blend, through this eval's counting client.
 *
 * The query each request sends is `similar-title.ts`'s (`TITLE_SIGNALS_QUERY`,
 * `discoverQuery`), the same objects `tmdb.ts` sends, and `tmdbClient` adds `language` and
 * the credential the way `tmdb.ts` does. `similar-eval.test.mjs` runs this and `tmdb.ts`
 * side by side and requires the same URLs and headers (IQA round 2).
 */
export async function blendFor(tmdb, id, kind = 'movie') {
  let signals = {};
  const inputs = await gatherBlendInputs(kind, id, {
    titleSignals: async (k, tid) => (signals = await tmdb.get(`/${k}/${tid}`, TITLE_SIGNALS_QUERY)),
    discover: (k, filters) => tmdb.get(`/discover/${k}`, discoverQuery(filters)),
  });
  const order = blendSimilar(inputs.source, inputs.legs);
  const byId = new Map();
  for (const list of Object.values(inputs.legs)) for (const r of list) if (r && !byId.has(r.id)) byId.set(r.id, r);
  // What the blend actually scored: not the source, not adult. Ranking misses are judged
  // against this, and nothing else.
  const pool = [...byId.values()].filter((r) => Number.isSafeInteger(r.id) && r.id !== id && !r.adult);
  return { inputs, signals, keywords: inputs.keywords, legs: inputs.legs, order, byId, pool, adapterCalls: inputs.requests };
}

const titleOf = (r) => `${r?.title ?? r?.name ?? '?'} (${yearOf(r) || '—'}, ${r?.original_language ?? '?'})`;

/** A blended entry both keyword legs recalled (`why.legs` from `blendSimilar`). */
export const bothKeywordLegs = (scored) =>
  Boolean(scored?.why?.legs?.includes('keywordGlobal') && scored.why.legs.includes('keywordLanguage'));

async function evalFilm(tmdb, film, keywordsOf) {
  const resolved = await resolveIdentity(tmdb, film);
  if (!resolved) return { film, error: 'not found on TMDB' };
  const { hit, confidence } = resolved;

  const before0 = tmdb.stats();
  const b = await blendFor(tmdb, hit.id);
  const after0 = tmdb.stats();
  const sourceGenres = new Set(b.inputs.source.genreIds);
  const sourceLanguage = b.inputs.source.originalLanguage;
  // Every thematic keyword of the source, not only the five the blend sends to /discover.
  // The metric favours the blend by construction (it recalls on keywords), so the expected
  // hits and the side-by-side lists are the measures to read first.
  const sourceKw = new Set(thematicKeywords(b.signals.keywords?.keywords ?? b.signals.keywords?.results ?? [], Infinity));

  const before = (b.legs.recommendations ?? []).filter((r) => r.id !== hit.id).slice(0, 9);
  const after = b.order.slice(0, 9).map((s) => b.byId.get(s.id));
  // Recalled by **both** keyword legs: two list weights on top of the language bonus, the
  // double count a retune would target (IQA round 2). Counted, so the report shows it.
  const dualKeyword = b.order.slice(0, 9).filter(bothKeywordLegs).length;

  const score = async (list) => {
    let sameLang = 0;
    let genre = 0;
    let kw = 0;
    for (const r of list) {
      if (sourceLanguage && r.original_language === sourceLanguage) sameLang += 1;
      if ((r.genre_ids ?? []).some((g) => sourceGenres.has(g))) genre += 1;
      const ks = await keywordsOf(r.id);
      if ([...ks].some((k) => sourceKw.has(k))) kw += 1;
    }
    const n = list.length || 1;
    return { n: list.length, sameLang: sameLang / n, genre: genre / n, keyword: kw / n };
  };

  const expected = [];
  for (const want of film.expect ?? []) {
    const inBefore = before.some((r) => matches(r, want));
    const inAfter = after.some((r) => matches(r, want));
    let diagnosis = 'hit';
    let deeper = false;
    if (!inAfter) {
      diagnosis = b.pool.some((r) => matches(r, want)) ? 'ranking' : 'recall';
      if (diagnosis === 'recall') {
        const page2 = [
          ...((await tmdb.get(`/movie/${hit.id}/recommendations`, { page: 2 })).results ?? []),
          ...((await tmdb.get(`/movie/${hit.id}/similar`, { page: 2 })).results ?? []),
        ];
        deeper = page2.some((r) => matches(r, want));
      }
    }
    expected.push({ want, inBefore, inAfter, diagnosis, deeper });
  }

  return {
    film,
    identity: { id: hit.id, title: titleOf(hit), original_title: hit.original_title, confidence },
    sourceLanguage,
    dualKeyword,
    keywords: b.keywords.length,
    pool: b.pool.length,
    adapterCalls: b.adapterCalls,
    adapterMs: after0.ms - before0.ms,
    before: { titles: before.map(titleOf), ...(await score(before)) },
    after: {
      titles: after.map((r, i) => `${titleOf(r)}${bothKeywordLegs(b.order[i]) ? ' ‡' : ''}`),
      ...(await score(after)),
      // `legs` names every list that carried each entry; `dualKeyword` is both keyword legs.
      why: b.order.slice(0, 9).map((s) => ({ ...s.why, dualKeyword: bothKeywordLegs(s) })),
    },
    stability: before.filter((r) => after.some((a) => a.id === r.id)).length,
    expected,
  };
}

export async function runEval({ tmdb, set = EVAL_SET, log = () => {} } = {}) {
  const rows = [];
  const kwCache = new Map();
  const keywordsOf = async (id) => {
    if (!kwCache.has(id)) {
      const k = await tmdb.get(`/movie/${id}/keywords`);
      kwCache.set(id, new Set(thematicKeywords(k.keywords ?? [], Infinity)));
    }
    return kwCache.get(id);
  };

  for (const film of set) {
    log(`… ${film.title} (${film.year})`);
    // One film's failure is that film's row, not the end of a 25-film run.
    try {
      rows.push(await evalFilm(tmdb, film, keywordsOf));
    } catch (cause) {
      rows.push({ film, error: redact(cause?.message ?? String(cause)) });
    }
  }
  return { rows, stats: tmdb.stats(), weights: BLEND };
}

const pct = (x) => `${Math.round(x * 100)}%`;

/** Rows that count towards the aggregates: resolved, and resolved to the film meant. */
const counted = (r) => !r.error && r.identity.confidence !== 'unverified';

export function report({ rows, stats, weights, staging }) {
  const ok = rows.filter(counted);
  const unverified = rows.filter((r) => !r.error && r.identity.confidence === 'unverified');
  const failed = rows.filter((r) => r.error);
  const avg = (f, rows = ok) => rows.reduce((a, r) => a + f(r), 0) / (rows.length || 1);
  // Same-language share by the source's language (IQA round 2): for an English source
  // nearly every candidate shares it, so one blended average lets English films hide a
  // non-English source's list crowding into its own language.
  const english = ok.filter((r) => r.sourceLanguage === 'en');
  const nonEnglish = ok.filter((r) => r.sourceLanguage && r.sourceLanguage !== 'en');
  const share = (rows, side) => (rows.length ? pct(avg((r) => r[side].sameLang, rows)) : '—');
  const dualTotal = ok.reduce((n, r) => n + (r.dualKeyword ?? 0), 0);
  const exp = ok.flatMap((r) => r.expected);
  const maxCalls = Math.max(0, ...rows.filter((r) => !r.error).map((r) => r.adapterCalls));
  const lines = [];
  lines.push('# Similar #398: before/after', '');
  lines.push(
    `Films: ${ok.length}/${rows.length} counted (${unverified.length} unverified identity, ${failed.length} failed). ` +
      `TMDB requests (every attempt, incl. eval-only reads): ${stats.requests}.`,
    '',
  );
  if (unverified.length) {
    lines.push(`**Unverified identities, left out of every aggregate:** ${unverified.map((r) => `${r.film.title} (${r.film.year}) → ${r.identity.title}`).join('; ')}`, '');
  }
  if (failed.length) {
    lines.push(`**Failed:** ${failed.map((r) => `${r.film.title} (${r.film.year}): ${r.error}`).join('; ')}`, '');
  }
  lines.push('| | before (recommendations) | after (blend) |', '|---|---|---|');
  lines.push(`| expected hits in top 9 | ${exp.filter((e) => e.inBefore).length}/${exp.length} | ${exp.filter((e) => e.inAfter).length}/${exp.length} |`);
  lines.push(`| keyword-overlap share | ${pct(avg((r) => r.before.keyword))} | ${pct(avg((r) => r.after.keyword))} |`);
  lines.push(`| genre-overlap share | ${pct(avg((r) => r.before.genre))} | ${pct(avg((r) => r.after.genre))} |`);
  lines.push(`| same-language share | ${pct(avg((r) => r.before.sameLang))} | ${pct(avg((r) => r.after.sameLang))} |`);
  lines.push(`| same-language share, English sources (${english.length}) | ${share(english, 'before')} | ${share(english, 'after')} |`);
  lines.push(`| same-language share, non-English sources (${nonEnglish.length}) | ${share(nonEnglish, 'before')} | ${share(nonEnglish, 'after')} |`);
  lines.push(`| top-9 entries both keyword legs recalled (‡) | — | ${dualTotal} (${avg((r) => r.dualKeyword ?? 0).toFixed(1)}/film) |`);
  lines.push(`| top-9 kept from before | — | ${avg((r) => r.stability).toFixed(1)}/9 |`);
  lines.push(
    `| adapter requests / cold title | 1 | ${avg((r) => r.adapterCalls).toFixed(2)} (max ${maxCalls}${maxCalls > 3 ? ' — **OVER THE BOUND OF 3**' : ', bound 3'}) |`,
    '',
  );
  lines.push('## Per film', '');
  for (const r of rows) {
    if (r.error) {
      lines.push(`### ${r.film.title} (${r.film.year}): ${r.error}`, '');
      continue;
    }
    const flag = r.identity.confidence === 'exact' ? '' : ` — identity **${r.identity.confidence}**`;
    lines.push(`### ${r.identity.title} — TMDB ${r.identity.id}${flag}`);
    lines.push(
      `keywords used: ${r.keywords}; pool: ${r.pool}; kept: ${r.stability}/9; kw-share ${pct(r.before.keyword)} → ${pct(r.after.keyword)}; ` +
        `same-language ${pct(r.before.sameLang)} → ${pct(r.after.sameLang)} (source ${r.sourceLanguage ?? '?'}); both keyword legs ‡ ${r.dualKeyword ?? 0}/9`,
    );
    for (const e of r.expected) {
      const miss = e.inAfter ? '' : ` — **${e.diagnosis}** miss${e.deeper ? ' (page 2 of the provider lists has it)' : ''}`;
      lines.push(`- expected ${e.want.title} (${e.want.year}): before ${e.inBefore ? 'yes' : 'no'}, after ${e.inAfter ? 'yes' : 'no'}${miss}`);
    }
    lines.push('', '| # | before | after |', '|---|---|---|');
    for (let i = 0; i < 9; i += 1) lines.push(`| ${i + 1} | ${r.before.titles[i] ?? ''} | ${r.after.titles[i] ?? ''} |`);
    lines.push('');
  }
  lines.push('## Weights', '', '```json', JSON.stringify(weights, null, 2), '```');
  if (staging) {
    const unresolved = staging.reduce(
      (n, s) => n + Object.values(s.cached).reduce((m, f) => m + f.entries.filter((x) => x.unresolved).length, 0),
      0,
    );
    lines.push('', '## Staging', '', `Ids a cached facet holds that the catalogue no longer resolves (resolution misses): ${unresolved}.`, '');
    lines.push('```json', JSON.stringify(staging, null, 2), '```', '');
  }
  return redact(lines.join('\n'));
}

// ---------------------------------------------------------------------------
// --staging: where it may point, decided before anything is read
// ---------------------------------------------------------------------------

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

function jwtClaims(key) {
  const parts = String(key).split('.');
  if (parts.length !== 3) return null;
  try {
    return JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
  } catch {
    return null;
  }
}

/**
 * Where `--staging` may read: the staging project, or a local Supabase. Throws otherwise,
 * with a message that names the problem and never the key.
 *
 * - Production is refused by ref anywhere in the host, in any letter case.
 * - Any other host (another project, a custom domain that could front Production) is
 *   refused, because this cannot prove which project it is.
 * - A legacy JWT key names its project and is checked against the URL; a Production key
 *   is refused whatever the URL says.
 */
export function assertStagingTarget(url, key) {
  if (!url || !key) throw new Error('--staging needs SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY');
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error('refusing: SUPABASE_URL is not a URL');
  }
  const host = parsed.hostname.toLowerCase();
  if (host.includes(PRODUCTION_REF) || String(url).toLowerCase().includes(PRODUCTION_REF)) {
    throw new Error('refusing: that is the Production project');
  }
  const local = LOCAL_HOSTS.has(host);
  if (!local && host !== `${STAGING_REF}.supabase.co`) {
    throw new Error(`refusing: --staging reads only the staging project (${STAGING_REF}) or a local Supabase, not ${host}`);
  }
  if (!local && parsed.protocol !== 'https:') throw new Error('refusing: the staging project is reached over https only');

  const claims = jwtClaims(key);
  if (claims?.ref === PRODUCTION_REF) throw new Error('refusing: the key is a Production key');
  if (!local && claims?.ref && claims.ref !== STAGING_REF) {
    throw new Error('refusing: the key belongs to a different project than the URL');
  }
  return { url: `${parsed.origin}`, local };
}

/** `--staging`: the catalogue identity and cached facets for the two named films. Read-only. */
export async function stagingCheck({ url, key, fetchImpl = fetch, names = ['MAD', 'Happy Days'] }) {
  const target = assertStagingTarget(url, key);
  const rest = async (path) => {
    let res;
    try {
      res = await fetchImpl(`${target.url}/rest/v1/${path}`, {
        headers: { apikey: key, Authorization: `Bearer ${key}` },
        signal: AbortSignal.timeout(15_000),
      });
    } catch (cause) {
      throw new Error(`staging request failed (${cause?.name ?? 'network error'}) for ${path.split('?')[0]}`);
    }
    if (!res.ok) throw new Error(`staging ${res.status} for ${path.split('?')[0]}`);
    return res.json();
  };
  const out = [];
  for (const name of names) {
    const items = await rest(
      `media_items?select=id,tmdb_id,title,kind,original_language,release_date&kind=eq.movie&title=ilike.${encodeURIComponent(name)}`,
    );
    for (const item of items) {
      const facets = await rest(`media_cache?select=facet,payload,expires_at&media_item_id=eq.${item.id}&facet=in.(similar,similar_title)`);
      const cached = {};
      for (const f of facets) {
        const ids = Array.isArray(f.payload?.ids) ? f.payload.ids.filter((id) => typeof id === 'string') : [];
        const rows = ids.length
          ? await rest(`media_items?select=id,tmdb_id,title,original_language,release_date&id=in.(${ids.join(',')})`)
          : [];
        const byId = new Map(rows.map((x) => [x.id, x]));
        cached[f.facet] = {
          expires_at: f.expires_at,
          // In facet order; `unresolved` marks an id the catalogue no longer has.
          entries: ids.map((id) => byId.get(id) ?? { id, unresolved: true }),
        };
      }
      out.push({ item, cached });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// The command line
// ---------------------------------------------------------------------------

export const USAGE = `usage: TMDB_ACCESS_TOKEN=… node scripts/rec-eval/similar-eval.mjs [--out report.md] [--json out.json] [--staging]

  --out <file>    write the Markdown report there (default: stdout)
  --json <file>   also write the raw result as JSON
  --staging       also read MAD / Happy Days identity and cached facets from staging
                  (SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY; never Production)
  --help          this text`;

/**
 * Everything the run needs, checked before it spends a request. Throws a `UsageError`
 * (exit 2) for any problem.
 */
export class UsageError extends Error {}

export function parseCli(argv, env = process.env) {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      strict: true,
      allowPositionals: false,
      options: {
        out: { type: 'string' },
        json: { type: 'string' },
        staging: { type: 'boolean', default: false },
        help: { type: 'boolean', default: false },
      },
    });
  } catch (cause) {
    throw new UsageError(cause.message);
  }
  const { values } = parsed;
  if (values.help) return { help: true };
  for (const flag of ['out', 'json']) {
    const value = values[flag];
    if (value !== undefined && (value.trim() === '' || value.startsWith('-'))) {
      throw new UsageError(`--${flag} needs a file name`);
    }
  }
  if (values.out && values.json && resolvePath(values.out) === resolvePath(values.json)) {
    throw new UsageError('--out and --json name the same file');
  }
  if (!env.TMDB_ACCESS_TOKEN && !env.TMDB_API_KEY) {
    throw new UsageError('Set TMDB_ACCESS_TOKEN (v4 read token) or TMDB_API_KEY.');
  }
  if (values.staging) {
    try {
      assertStagingTarget(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY);
    } catch (cause) {
      throw new UsageError(cause.message);
    }
  }
  return { help: false, out: values.out, json: values.json, staging: values.staging };
}

export async function main(argv = process.argv.slice(2), env = process.env, io = { stdout: console.log, stderr: console.error }) {
  let cli;
  try {
    cli = parseCli(argv, env);
  } catch (cause) {
    io.stderr(redact(`${cause.message}\n\n${USAGE}`, env));
    return 2;
  }
  if (cli.help) {
    io.stdout(USAGE);
    return 0;
  }
  try {
    const tmdb = tmdbClient({ token: env.TMDB_ACCESS_TOKEN, apiKey: env.TMDB_API_KEY });
    const result = await runEval({ tmdb, log: (m) => io.stderr(m) });
    if (cli.staging) {
      result.staging = await stagingCheck({ url: env.SUPABASE_URL, key: env.SUPABASE_SERVICE_ROLE_KEY });
    }
    const md = report(result);
    if (cli.out) writeFileSync(cli.out, md);
    else io.stdout(md);
    if (cli.json) writeFileSync(cli.json, redact(JSON.stringify(result, null, 2), env));
    const failed = result.rows.filter((r) => r.error).length;
    if (failed) io.stderr(`${failed} film(s) failed; see the report.`);
    return 0;
  } catch (cause) {
    io.stderr(redact(`similar-eval failed: ${cause?.message ?? cause}`, env));
    return 1;
  }
}

/** True when this file is the entry point, however it was reached (a symlink, a space). */
function isEntryPoint() {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(fileURLToPath(import.meta.url)) === realpathSync(resolvePath(process.argv[1]));
  } catch {
    return false;
  }
}

if (isEntryPoint()) {
  process.exitCode = await main();
}
