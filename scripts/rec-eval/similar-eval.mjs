#!/usr/bin/env node
/**
 * Title-page Similar: live diagnosis and before/after eval (GitHub #398).
 *
 *   TMDB_ACCESS_TOKEN=... node scripts/rec-eval/similar-eval.mjs [--out report.md] [--json out.json]
 *
 * Optional, read-only staging identity and cache check (service role, never Production):
 *
 *   SUPABASE_URL=https://fjxhcbowoxuzulwirzyr.supabase.co SUPABASE_SERVICE_ROLE_KEY=... \
 *   TMDB_ACCESS_TOKEN=... node scripts/rec-eval/similar-eval.mjs --staging
 *
 * Read-only throughout: TMDB GETs, plus `select`s against staging when `--staging` is set.
 *
 * For each film in EVAL_SET it:
 *  1. resolves the TMDB identity by title, year and original language. The identity is
 *     printed, so a wrong match is visible rather than silently evaluated.
 *  2. builds **before**: `/recommendations` in TMDB order, which is what the `similar` facet
 *     holds today.
 *  3. builds **after**: the adapter's blend, run from the same module (`similar-title.ts`)
 *     with the same requests the adapter makes.
 *  4. scores both top-nines:
 *     - expected hits;
 *     - same-language share;
 *     - genre-overlap share;
 *     - keyword-overlap share: a candidate shares at least one thematic keyword with the
 *       source. Each candidate's keywords are fetched, for the eval only.
 *  5. for every expected pair, classifies a miss:
 *     - **recall**: absent from the blend's pool (the adapter's page-1 lists); page-2-only presence is flagged, never ranking;
 *     - **ranking**: in the pool but not in the nine.
 *     A **resolution** miss (dropped by the catalogue) needs `--staging`.
 *
 * Deliberately not an `npm run` alias, like the other rec-eval scripts (`package.json`
 * `scripts` is an input to the Expo runtime fingerprint).
 */
import { writeFileSync } from 'node:fs';

import {
  adultIds,
  BLEND,
  blendSimilar,
  discoveryPlan,
  storableIn,
  synopsisTopics,
  thematicKeywords,
  TOPIC_KEYWORDS,
} from '../../supabase/functions/tmdb-adapter/similar-title.ts';

/**
 * 25 films: Telugu and other Indian cinema, other non-English, mainstream English, and one
 * name collision ("Mad Max"). **Every film carries at least one label** (B403Q; #398 had
 * nine). `expect` lists titles a reasonable viewer would call clearly related; `within`
 * tightens the bar from the top nine to the first N after identity and resolution; `avoid`
 * lists a title that must not appear (the name collision). These are regression labels for
 * the report and its gates, never inputs to the blend: `similar-title.ts` names no film.
 *
 * A label that does not resolve on TMDB by exact title, year and original language makes the
 * run INCOMPLETE. Fix the label; never loosen the resolver.
 */
const MAD = { title: 'MAD', year: 2023, lang: 'te' };
const HAPPY_DAYS = { title: 'Happy Days', year: 2007, lang: 'te' };
export const EVAL_SET = [
  { ...MAD, expect: [{ ...HAPPY_DAYS, within: 6 }], avoid: [{ title: 'Mad Max: Fury Road', year: 2015, lang: 'en' }] },
  { ...HAPPY_DAYS, expect: [{ ...MAD, within: 6 }] },
  { title: 'Kotha Bangaru Lokam', year: 2008, lang: 'te', expect: [HAPPY_DAYS] },
  { title: 'Jathi Ratnalu', year: 2021, lang: 'te', expect: [MAD] },
  // TMDB's titles, not the posters': 256040 is "Bāhubali: The Beginning" (founder's live S1
  // run). The sequel's spelling follows it and is unconfirmed: if it does not resolve, the
  // run is INCOMPLETE and names it.
  { title: 'RRR', year: 2022, lang: 'te', expect: [{ title: 'Bāhubali: The Beginning', year: 2015, lang: 'te' }] },
  { title: 'Bāhubali: The Beginning', year: 2015, lang: 'te', expect: [{ title: 'Bāhubali 2: The Conclusion', year: 2017, lang: 'te' }] },
  { title: '3 Idiots', year: 2009, lang: 'hi', expect: [{ title: 'Chhichhore', year: 2019, lang: 'hi' }] },
  { title: 'Chhichhore', year: 2019, lang: 'hi', expect: [{ title: '3 Idiots', year: 2009, lang: 'hi' }] },
  { title: 'Dil Chahta Hai', year: 2001, lang: 'hi', expect: [{ title: 'Zindagi Na Milegi Dobara', year: 2011, lang: 'hi' }] },
  { title: 'Premam', year: 2015, lang: 'ml', expect: [{ title: 'Bangalore Days', year: 2014, lang: 'ml' }] },
  { title: 'Kumbalangi Nights', year: 2019, lang: 'ml', expect: [{ title: 'Maheshinte Prathikaaram', year: 2016, lang: 'ml' }] },
  { title: 'Vikram', year: 2022, lang: 'ta', expect: [{ title: 'Kaithi', year: 2019, lang: 'ta' }] },
  { title: 'Parasite', year: 2019, lang: 'ko', expect: [{ title: 'Shoplifters', year: 2018, lang: 'ja' }] },
  { title: 'Train to Busan', year: 2016, lang: 'ko', expect: [{ title: 'Peninsula', year: 2020, lang: 'ko' }] },
  { title: 'Spirited Away', year: 2001, lang: 'ja', expect: [{ title: "Howl's Moving Castle", year: 2004, lang: 'ja' }] },
  { title: 'Amélie', year: 2001, lang: 'fr', expect: [{ title: 'A Very Long Engagement', year: 2004, lang: 'fr' }] },
  { title: 'Roma', year: 2018, lang: 'es', expect: [{ title: 'Y Tu Mamá También', year: 2001, lang: 'es' }] },
  { title: 'City of God', year: 2002, lang: 'pt', expect: [{ title: 'Elite Squad', year: 2007, lang: 'pt' }] },
  { title: 'Dead Poets Society', year: 1989, lang: 'en', expect: [{ title: 'Good Will Hunting', year: 1997, lang: 'en' }] },
  { title: 'The Breakfast Club', year: 1985, lang: 'en', expect: [{ title: "Ferris Bueller's Day Off", year: 1986, lang: 'en' }] },
  { title: 'Superbad', year: 2007, lang: 'en', expect: [{ title: 'Booksmart', year: 2019, lang: 'en' }] },
  { title: 'Inception', year: 2010, lang: 'en', expect: [{ title: 'Interstellar', year: 2014, lang: 'en' }] },
  { title: 'The Dark Knight', year: 2008, lang: 'en', expect: [{ title: 'Batman Begins', year: 2005, lang: 'en' }] },
  { title: 'Mad Max: Fury Road', year: 2015, lang: 'en', expect: [{ title: 'Furiosa: A Mad Max Saga', year: 2024, lang: 'en' }], avoid: [MAD] },
  { title: 'Heat', year: 1995, lang: 'en', expect: [{ title: 'The Town', year: 2010, lang: 'en' }] },
];

/** The pass bars, in one place: the report prints each and `gates` checks each. */
export const BARS = { englishStability: 6, coldRequests: 3, crossLanguage: 1 };

const BASE = 'https://api.themoviedb.org/3';

/** A fetch-JSON for TMDB that counts requests. Injected so the test can run offline. */
export function tmdbClient({ token = process.env.TMDB_ACCESS_TOKEN, apiKey = process.env.TMDB_API_KEY, fetchImpl = fetch } = {}) {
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
      const res = await fetchImpl(url, {
        headers: { Accept: 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      });
      ms += Date.now() - started;
      if (res.status === 429 && attempt < 3) {
        await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)));
        continue;
      }
      if (!res.ok) throw new Error(`TMDB ${res.status} for ${path}`);
      return res.json();
    }
  };
  return { get, stats: () => ({ requests, ms }) };
}

async function resolve(tmdb, { title, year, lang }) {
  const page = await tmdb.get('/search/movie', { query: title, year, include_adult: 'false' });
  // Exactly one result with this title, year AND original language, or the film is refused.
  const exact = (page.results ?? []).filter((r) => matches(r, { title, year, lang }));
  if (exact.length === 1) return { hit: exact[0] };
  return { error: exact.length ? `ambiguous: ${exact.length} TMDB matches` : 'not found on TMDB (title, year, language)' };
}

/** The adapter's requests, in the adapter's shape, and the blend over them. */
export async function blendFor(tmdb, id) {
  const signals = await tmdb.get(`/movie/${id}`, { append_to_response: 'keywords,recommendations,similar' });
  const keywords = thematicKeywords(signals.keywords?.keywords ?? signals.keywords?.results);
  const language = signals.original_language ?? null;
  const genreIds = (signals.genres ?? []).map((g) => g.id);
  const legs = {
    recommendations: storableIn('movie', signals.recommendations?.results),
    similar: storableIn('movie', signals.similar?.results),
    keywordGlobal: [],
    keywordLanguage: [],
    genreLanguage: [],
  };
  const discover = async (filters) =>
    storableIn('movie', (await tmdb.get('/discover/movie', { include_adult: 'false', sort_by: 'vote_count.desc', page: 1, ...filters })).results);
  // Exactly the adapter's requests: the same plan, from the same module. The adapter's free
  // catalogue leg reads our database, so it is not in this run: provider-only recall.
  const plan = discoveryPlan(keywords, language, genreIds, synopsisTopics(signals.overview));
  for (const leg of plan) legs[leg.leg] = await discover(leg.filters);
  const order = blendSimilar(
    { id, genreIds, originalLanguage: language, overview: signals.overview ?? null, keywordCount: plan.keywords },
    legs,
  );
  const byId = new Map();
  for (const list of Object.values(legs)) for (const r of list) if (!byId.has(r.id)) byId.set(r.id, r);
  return { signals, keywords, legs, order, byId };
}

const titleOf = (r) => `${r?.title ?? r?.name ?? '?'} (${(r?.release_date ?? r?.first_air_date ?? '').slice(0, 4) || '—'}, ${r?.original_language ?? '?'})`;
const topNine = (list, sourceId, adult = new Set()) => {
  const seen = new Set();
  const out = [];
  for (const r of list ?? []) {
    if (!r || !Number.isSafeInteger(r.id) || r.id === sourceId || r.adult || adult.has(r.id) || seen.has(r.id)) continue;
    seen.add(r.id);
    out.push(r);
    if (out.length === 9) break;
  }
  return out;
};
const norm = (s) => String(s ?? '').trim().toLowerCase();
// Title (localized or original), year AND original language: a same-name film in another language is no hit.
const matches = (r, want) =>
  Boolean(r) &&
  (norm(r.title) === norm(want.title) || norm(r.original_title) === norm(want.title)) &&
  (r.release_date ?? '').startsWith(String(want.year)) &&
  r.original_language === want.lang &&
  (r.media_type ?? 'movie') === 'movie';

/**
 * Every synopsis-topic keyword id the adapter discovers by (`TOPIC_KEYWORDS`), checked on
 * TMDB: the keyword's own name must be one of the words mapped to it. One request per id.
 */
export async function checkTopics(tmdb) {
  const terms = new Map();
  for (const [term, id] of TOPIC_KEYWORDS) terms.set(id, [...(terms.get(id) ?? []), term]);
  const out = [];
  for (const [id, words] of terms) {
    let name = null;
    try {
      name = (await tmdb.get(`/keyword/${id}`, {})).name ?? null;
    } catch (e) {
      name = null;
      out.push({ id, words, name, pass: false, error: e.message });
      continue;
    }
    out.push({ id, words, name, pass: typeof name === 'string' && words.includes(name.trim().toLowerCase()) });
  }
  return out;
}

export async function runEval({ tmdb, set = EVAL_SET, log = () => {} } = {}) {
  const topics = await checkTopics(tmdb);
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
    const found = await resolve(tmdb, film);
    if (found.error) {
      rows.push({ film, error: found.error });
      continue;
    }
    const hit = found.hit;
    const before0 = tmdb.stats();
    const b = await blendFor(tmdb, hit.id);
    const after0 = tmdb.stats();
    const d = b.signals;
    const titled = d.title != null || d.original_title != null;
    if (d.id !== hit.id || d.original_language !== film.lang ||
        (titled && norm(d.title) !== norm(film.title) && norm(d.original_title) !== norm(film.title)) ||
        (d.release_date && !String(d.release_date).startsWith(String(film.year)))) {
      rows.push({ film, error: `detail mismatch: asked ${hit.id} ${film.title} (${film.year}, ${film.lang}), got ${d.id} ${d.title ?? d.original_title ?? '—'} (${d.release_date ?? '—'}, ${d.original_language})` });
      continue;
    }
    const sourceGenres = new Set((b.signals.genres ?? []).map((g) => g.id));
    // Every thematic keyword of the source, not only the five the blend sends to /discover.
    // Note the metric favours the blend by construction (it recalls on keywords), so the
    // expected hits and the side-by-side lists are the measures to read first.
    const sourceKw = new Set(thematicKeywords(b.signals.keywords?.keywords ?? [], Infinity));

    const adult = adultIds(b.legs);
    const before = topNine(b.legs.recommendations, hit.id, adult);
    const after = topNine(b.order.map((s) => b.byId.get(s.id)), hit.id, adult);

    const score = async (list) => {
      let sameLang = 0;
      let genre = 0;
      let kw = 0;
      for (const r of list) {
        if (r.original_language === b.signals.original_language) sameLang += 1;
        if ((r.genre_ids ?? []).some((g) => sourceGenres.has(g))) genre += 1;
        const ks = await keywordsOf(r.id);
        if ([...ks].some((k) => sourceKw.has(k))) kw += 1;
      }
      const n = list.length || 1;
      return { n: list.length, sameLang: sameLang / n, genre: genre / n, keyword: kw / n };
    };

    const expected = [];
    for (const want of film.expect ?? []) {
      const label = await resolve(tmdb, want);
      if (label.error) {
        expected.push({ want, error: label.error, inBefore: false, inAfter: false, diagnosis: 'unresolved', page2: false });
        continue;
      }
      const id = label.hit.id;
      // Verify each occurrence before deduplication. Contradictory identities invalidate the run.
      const evidence = (list) => storableIn('movie', list).filter((r) => r.id === id && !r.adult && !adult.has(r.id));
      const conflicts = (list) => evidence(list).some((r) => !matches(r, want));
      const has = (list) => evidence(list).some((r) => matches(r, want));
      const pool = Object.values(b.legs).flat();
      let deeper = [];
      if (!has(after) && !has(pool)) {
        deeper = (await Promise.all(['recommendations', 'similar'].map((l) => tmdb.get(`/movie/${hit.id}/${l}`, { page: 2 })))).flatMap((p) => p.results ?? []);
      }
      if (conflicts(pool) || conflicts(deeper)) {
        expected.push({ want, id, error: `conflicting evidence for TMDB ${id}`, inBefore: false, inAfter: false, diagnosis: 'conflict', page2: false });
        continue;
      }
      const inBefore = has(before);
      const inAfter = has(after);
      const diagnosis = inAfter ? 'hit' : has(pool) ? 'ranking' : 'recall';
      // Position in the first nine after identity and resolution, 1-based; null when absent.
      const at = after.findIndex((r) => r.id === id && matches(r, want));
      const entry = { want, id, inBefore, inAfter, rank: at >= 0 ? at + 1 : null, diagnosis, page2: has(deeper) };
      if (diagnosis === 'recall') {
        // Outside the pool: what generic retrieval would have needed to reach it (eval-only read).
        const d = await tmdb.get(`/movie/${id}`, { append_to_response: 'keywords' });
        const theirs = new Set(thematicKeywords(d.keywords?.keywords ?? [], Infinity));
        entry.retrieval = {
          sharedKeywords: [...sourceKw].filter((k) => theirs.has(k)),
          sharedGenres: (d.genres ?? []).map((g) => g.id).filter((g) => sourceGenres.has(g)),
          sameLanguage: d.original_language === b.signals.original_language,
          voteCount: d.vote_count ?? null,
        };
      }
      expected.push(entry);
    }

    const avoided = [];
    for (const bad of film.avoid ?? []) {
      if (after.some((r) => matches(r, bad))) avoided.push(bad);
    }

    rows.push({
      film,
      identity: { id: hit.id, title: titleOf(hit), original_title: hit.original_title },
      keywords: b.keywords.length,
      pool: b.byId.size,
      adapterCalls: after0.requests - before0.requests,
      adapterMs: after0.ms - before0.ms,
      before: { titles: before.map(titleOf), ...(await score(before)) },
      after: { titles: after.map(titleOf), ...(await score(after)), why: b.order.slice(0, 9).map((s) => s.why) },
      stability: before.filter((r) => after.some((a) => a.id === r.id)).length,
      crossLanguage: after.filter((r) => r.original_language !== b.signals.original_language).length,
      expected,
      avoided,
    });
  }
  return { rows, topics, stats: tmdb.stats(), weights: BLEND, complete: rows.length === set.length && rows.every((r) => !r.error && r.expected.every((e) => !e.error)) };
}

const pct = (x) => `${Math.round(x * 100)}%`;

/**
 * The pass/fail bars (B403Q). Every one must hold for the run to count as proof:
 *
 * - **complete**: every film and label resolved.
 * - **within**: a label with `within` sits in that many first places.
 * - **noNamedRegression**: no label found before is lost after, and no `avoid` title appears.
 * - **expectedHits**: the blend finds at least as many labels as `/recommendations` did.
 * - **englishStability**: English titles keep `BARS.englishStability` of their nine, on average.
 * - **crossLanguage**: non-English titles average at least `BARS.crossLanguage` title in
 *   another language in their nine: the blend is not a same-language wall.
 * - **coldRequests**: no cold title costs more than `BARS.coldRequests` adapter requests.
 */
export function gates({ rows, complete, topics }) {
  const ok = rows.filter((r) => !r.error);
  const exp = ok.flatMap((r) => r.expected);
  const avg = (list, f) => list.reduce((a, r) => a + f(r), 0) / (list.length || 1);
  const en = ok.filter((r) => r.film.lang === 'en');
  const other = ok.filter((r) => r.film.lang !== 'en');
  const checks = {
    complete: { pass: complete === true, value: `${ok.length}/${rows.length} films` },
    within: {
      pass: exp.filter((e) => e.want.within).every((e) => e.rank !== null && e.rank <= e.want.within),
      value: exp.filter((e) => e.want.within).map((e) => `${e.want.title}: ${e.rank ?? '—'}/${e.want.within}`).join(', ') || '—',
    },
    noNamedRegression: {
      pass: exp.every((e) => !e.inBefore || e.inAfter) && ok.every((r) => !(r.avoided ?? []).length),
      value: `${exp.filter((e) => e.inBefore && !e.inAfter).length} lost, ${ok.reduce((a, r) => a + (r.avoided ?? []).length, 0)} avoided titles shown`,
    },
    expectedHits: {
      pass: exp.filter((e) => e.inAfter).length >= exp.filter((e) => e.inBefore).length,
      value: `${exp.filter((e) => e.inBefore).length} → ${exp.filter((e) => e.inAfter).length} of ${exp.length}`,
    },
    englishStability: {
      pass: avg(en, (r) => r.stability) >= BARS.englishStability,
      value: `${avg(en, (r) => r.stability).toFixed(1)}/9 (bar ≥${BARS.englishStability}, n=${en.length})`,
    },
    crossLanguage: {
      pass: avg(other, (r) => r.crossLanguage ?? 0) >= BARS.crossLanguage,
      value: `${avg(other, (r) => r.crossLanguage ?? 0).toFixed(1)}/9 (bar ≥${BARS.crossLanguage}, n=${other.length})`,
    },
    coldRequests: {
      pass: ok.every((r) => r.adapterCalls <= BARS.coldRequests),
      value: `${Math.max(0, ...ok.map((r) => r.adapterCalls))} max (bar ≤${BARS.coldRequests})`,
    },
    // Not checked is not passed: a wrong id would discover the wrong topic for every film.
    topicVocabulary: {
      pass: Array.isArray(topics) && topics.length > 0 && topics.every((t) => t.pass),
      value: Array.isArray(topics) ? topics.map((t) => `${t.id}=${t.name ?? '?'}${t.pass ? '' : ' ✗'}`).join(', ') : 'not checked',
    },
  };
  return { pass: Object.values(checks).every((c) => c.pass), checks };
}

export function report({ rows, stats, weights, complete, topics }) {
  const ok = rows.filter((r) => !r.error);
  const avg = (f) => ok.reduce((a, r) => a + f(r), 0) / (ok.length || 1);
  const exp = ok.flatMap((r) => r.expected);
  const lines = [];
  lines.push('# Similar #398: before/after', '');
  lines.push(`Films: ${ok.length}/${rows.length} resolved. TMDB requests (incl. eval-only keyword reads): ${stats.requests}.`, '');
  if (complete !== true) lines.push('**INCOMPLETE RUN: not evidence for the pass bar.** Fix the unresolved labels below; never loosen the resolver.', '');
  const verdict = gates({ rows, complete, topics });
  lines.push(`**Gates: ${verdict.pass ? 'PASS' : 'FAIL'}**`, '', '| gate | result | measured |', '|---|---|---|');
  for (const [name, check] of Object.entries(verdict.checks)) lines.push(`| ${name} | ${check.pass ? 'PASS' : 'FAIL'} | ${check.value} |`);
  lines.push('');
  lines.push('| | before (recommendations) | after (blend) |', '|---|---|---|');
  lines.push(`| expected hits in top 9 | ${exp.filter((e) => e.inBefore).length}/${exp.length} | ${exp.filter((e) => e.inAfter).length}/${exp.length} |`);
  lines.push(`| keyword-overlap share | ${pct(avg((r) => r.before.keyword))} | ${pct(avg((r) => r.after.keyword))} |`);
  lines.push(`| genre-overlap share | ${pct(avg((r) => r.before.genre))} | ${pct(avg((r) => r.after.genre))} |`);
  lines.push(`| same-language share | ${pct(avg((r) => r.before.sameLang))} | ${pct(avg((r) => r.after.sameLang))} |`);
  lines.push(`| top-9 kept from before | — | ${avg((r) => r.stability).toFixed(1)}/9 |`);
  const en = ok.filter((r) => r.film.lang === 'en');
  lines.push(`| top-9 kept, English titles (bar ≥6) | — | ${(en.reduce((a, r) => a + r.stability, 0) / (en.length || 1)).toFixed(1)}/9 (n=${en.length}) |`);
  lines.push(`| adapter requests / cold title (measured, retries incl.) | — | ${avg((r) => r.adapterCalls).toFixed(2)} avg, ${Math.max(0, ...ok.map((r) => r.adapterCalls))} max (bar ≤3) |`, '');
  lines.push('## Per film', '');
  for (const r of rows) {
    if (r.error) {
      lines.push(`### ${r.film.title} (${r.film.year}): ${r.error}`, '');
      continue;
    }
    lines.push(`### ${r.identity.title} — TMDB ${r.identity.id}`);
    lines.push(`keywords used: ${r.keywords}; pool: ${r.pool}; kept: ${r.stability}/9; kw-share ${pct(r.before.keyword)} → ${pct(r.after.keyword)}; same-lang ${pct(r.before.sameLang)} → ${pct(r.after.sameLang)}`);
    for (const e of r.expected) {
      lines.push(`- expected ${e.want.title} (${e.want.year}): before ${e.inBefore ? 'yes' : 'no'}, after ${e.inAfter ? `#${e.rank}` : 'no'}${e.want.within ? ` (bar: first ${e.want.within})` : ''}${e.inAfter ? '' : ` — **${e.diagnosis}** miss${e.page2 ? ' (page 2 only: outside the production pool)' : ''}`}${e.retrieval ? ` — shares keywords [${e.retrieval.sharedKeywords.join(', ')}], genres [${e.retrieval.sharedGenres.join(', ')}], same language ${e.retrieval.sameLanguage ? 'yes' : 'no'}, votes ${e.retrieval.voteCount ?? '?'}` : ''}`);
    }
    for (const bad of r.avoided ?? []) {
      lines.push(`- **avoid** ${bad.title} (${bad.year}, ${bad.lang}) is in the nine`);
    }
    lines.push('', '| # | before | after |', '|---|---|---|');
    for (let i = 0; i < 9; i += 1) lines.push(`| ${i + 1} | ${r.before.titles[i] ?? ''} | ${r.after.titles[i] ?? ''} |`);
    lines.push('');
  }
  lines.push('## Weights', '', '```json', JSON.stringify(weights, null, 2), '```');
  return lines.join('\n');
}

/** `--staging`: the catalogue identity and cached facets for the two named films. Read-only. */
async function stagingCheck() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('--staging needs SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY');
  if (new URL(url).hostname !== 'fjxhcbowoxuzulwirzyr.supabase.co') throw new Error('refusing: --staging reads the staging project only');
  const rest = async (path) => {
    const res = await fetch(`${url}/rest/v1/${path}`, { headers: { apikey: key, Authorization: `Bearer ${key}` } });
    if (!res.ok) throw new Error(`staging ${res.status} for ${path}`);
    return res.json();
  };
  const out = [];
  for (const name of ['MAD', 'Happy Days']) {
    const items = await rest(
      `media_items?select=id,tmdb_id,title,kind,original_language,release_date&kind=eq.movie&title=ilike.${encodeURIComponent(name)}`,
    );
    for (const item of items) {
      const facets = await rest(`media_cache?select=facet,payload,expires_at&media_item_id=eq.${item.id}&facet=in.(similar,similar_title)`);
      const cached = {};
      for (const f of facets) {
        const ids = Array.isArray(f.payload?.ids) ? f.payload.ids : [];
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

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const outAt = args.indexOf('--out');
  const jsonAt = args.indexOf('--json');
  if (!process.env.TMDB_ACCESS_TOKEN && !process.env.TMDB_API_KEY) {
    console.error('Set TMDB_ACCESS_TOKEN (v4 read token) or TMDB_API_KEY.');
    process.exit(2);
  }
  const tmdb = tmdbClient();
  const result = await runEval({ tmdb, log: (m) => console.error(m) });
  if (args.includes('--staging')) result.staging = await stagingCheck();
  const md = report(result) + (result.staging ? `\n\n## Staging\n\n\`\`\`json\n${JSON.stringify(result.staging, null, 2)}\n\`\`\`\n` : '');
  if (outAt >= 0) writeFileSync(args[outAt + 1], md);
  else console.log(md);
  if (jsonAt >= 0) writeFileSync(args[jsonAt + 1], JSON.stringify(result, null, 2));
  if (!result.complete || !gates(result).pass) process.exitCode = 1;
}
