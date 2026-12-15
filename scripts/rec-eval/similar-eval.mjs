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

import { adultIds, BLEND, blendSimilar, storableIn, thematicKeywords } from '../../supabase/functions/tmdb-adapter/similar-title.ts';

/**
 * 25 films: Telugu and other Indian cinema, other non-English, mainstream English, and one
 * name collision ("Mad Max"). `expect` lists titles a reasonable viewer would call clearly
 * related. These are regression labels for the report, not inputs to the blend.
 */
export const EVAL_SET = [
  { title: 'MAD', year: 2023, lang: 'te', expect: [{ title: 'Happy Days', year: 2007, lang: 'te' }] },
  { title: 'Happy Days', year: 2007, lang: 'te', expect: [{ title: 'MAD', year: 2023, lang: 'te' }] },
  { title: 'Kotha Bangaru Lokam', year: 2008, lang: 'te' },
  { title: 'Jathi Ratnalu', year: 2021, lang: 'te' },
  { title: 'RRR', year: 2022, lang: 'te' },
  { title: 'Baahubali: The Beginning', year: 2015, lang: 'te', expect: [{ title: 'Baahubali 2: The Conclusion', year: 2017, lang: 'te' }] },
  { title: '3 Idiots', year: 2009, lang: 'hi', expect: [{ title: 'Chhichhore', year: 2019, lang: 'hi' }] },
  { title: 'Chhichhore', year: 2019, lang: 'hi', expect: [{ title: '3 Idiots', year: 2009, lang: 'hi' }] },
  { title: 'Dil Chahta Hai', year: 2001, lang: 'hi', expect: [{ title: 'Zindagi Na Milegi Dobara', year: 2011, lang: 'hi' }] },
  { title: 'Premam', year: 2015, lang: 'ml' },
  { title: 'Kumbalangi Nights', year: 2019, lang: 'ml' },
  { title: 'Vikram', year: 2022, lang: 'ta', expect: [{ title: 'Kaithi', year: 2019, lang: 'ta' }] },
  { title: 'Parasite', year: 2019, lang: 'ko' },
  { title: 'Train to Busan', year: 2016, lang: 'ko' },
  { title: 'Spirited Away', year: 2001, lang: 'ja', expect: [{ title: "Howl's Moving Castle", year: 2004, lang: 'ja' }] },
  { title: 'Amélie', year: 2001, lang: 'fr' },
  { title: 'Roma', year: 2018, lang: 'es' },
  { title: 'City of God', year: 2002, lang: 'pt' },
  { title: 'Dead Poets Society', year: 1989, lang: 'en' },
  { title: 'The Breakfast Club', year: 1985, lang: 'en' },
  { title: 'Superbad', year: 2007, lang: 'en' },
  { title: 'Inception', year: 2010, lang: 'en' },
  { title: 'The Dark Knight', year: 2008, lang: 'en', expect: [{ title: 'Batman Begins', year: 2005, lang: 'en' }] },
  { title: 'Mad Max: Fury Road', year: 2015, lang: 'en' },
  { title: 'Heat', year: 1995, lang: 'en' },
];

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
  const discover = async (filters) => ({
    results: storableIn('movie', (await tmdb.get('/discover/movie', { include_adult: 'false', sort_by: 'vote_count.desc', page: 1, ...filters })).results),
  });
  if (keywords.length) {
    const kw = keywords.join('|');
    legs.keywordGlobal = (await discover({ with_keywords: kw })).results ?? [];
    if (language) {
      legs.keywordLanguage = (await discover({ with_keywords: kw, with_original_language: language })).results ?? [];
    }
  } else if (language && genreIds.length) {
    legs.genreLanguage = (await discover({ with_genres: genreIds.join('|'), with_original_language: language })).results ?? [];
  }
  const order = blendSimilar({ id, genreIds, originalLanguage: language }, legs);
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
      expected.push({ want, id, inBefore, inAfter, diagnosis, page2: has(deeper) });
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
      expected,
    });
  }
  return { rows, stats: tmdb.stats(), weights: BLEND, complete: rows.length === set.length && rows.every((r) => !r.error && r.expected.every((e) => !e.error)) };
}

const pct = (x) => `${Math.round(x * 100)}%`;

export function report({ rows, stats, weights, complete }) {
  const ok = rows.filter((r) => !r.error);
  const avg = (f) => ok.reduce((a, r) => a + f(r), 0) / (ok.length || 1);
  const exp = ok.flatMap((r) => r.expected);
  const lines = [];
  lines.push('# Similar #398: before/after', '');
  lines.push(`Films: ${ok.length}/${rows.length} resolved. TMDB requests (incl. eval-only keyword reads): ${stats.requests}.`, '');
  if (complete !== true) lines.push('**INCOMPLETE RUN: not evidence for the pass bar.** Fix the unresolved labels below; never loosen the resolver.', '');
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
      lines.push(`- expected ${e.want.title} (${e.want.year}): before ${e.inBefore ? 'yes' : 'no'}, after ${e.inAfter ? 'yes' : 'no'}${e.inAfter ? '' : ` — **${e.diagnosis}** miss${e.page2 ? ' (page 2 only: outside the production pool)' : ''}`}`);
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
  if (!result.complete) process.exitCode = 1;
}
