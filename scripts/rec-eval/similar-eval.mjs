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
 *     - **recall**: absent from recommendations and similar, pages 1–2, and from the blend's pool;
 *     - **ranking**: in the pool but not in the nine.
 *     A **resolution** miss (dropped by the catalogue) needs `--staging`.
 *
 * Deliberately not an `npm run` alias, like the other rec-eval scripts (`package.json`
 * `scripts` is an input to the Expo runtime fingerprint).
 */
import { writeFileSync } from 'node:fs';

import { BLEND, blendSimilar, thematicKeywords } from '../../supabase/functions/tmdb-adapter/similar-title.ts';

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
  const results = page.results ?? [];
  return (
    results.find((r) => r.original_language === lang && (r.release_date ?? '').startsWith(String(year))) ??
    results.find((r) => r.original_language === lang) ??
    results[0] ??
    null
  );
}

/** The adapter's requests, in the adapter's shape, and the blend over them. */
export async function blendFor(tmdb, id) {
  const signals = await tmdb.get(`/movie/${id}`, { append_to_response: 'keywords,recommendations,similar' });
  const keywords = thematicKeywords(signals.keywords?.keywords ?? signals.keywords?.results);
  const language = signals.original_language ?? null;
  const genreIds = (signals.genres ?? []).map((g) => g.id);
  const legs = {
    recommendations: signals.recommendations?.results ?? [],
    similar: signals.similar?.results ?? [],
    keywordGlobal: [],
    keywordLanguage: [],
    genreLanguage: [],
  };
  const discover = (filters) =>
    tmdb.get('/discover/movie', { include_adult: 'false', sort_by: 'vote_count.desc', page: 1, ...filters });
  let calls = 1;
  if (keywords.length) {
    const kw = keywords.join('|');
    legs.keywordGlobal = (await discover({ with_keywords: kw })).results ?? [];
    calls += 1;
    if (language) {
      legs.keywordLanguage = (await discover({ with_keywords: kw, with_original_language: language })).results ?? [];
      calls += 1;
    }
  } else if (language && genreIds.length) {
    legs.genreLanguage = (await discover({ with_genres: genreIds.join('|'), with_original_language: language })).results ?? [];
    calls += 1;
  }
  const order = blendSimilar({ id, genreIds, originalLanguage: language }, legs);
  const byId = new Map();
  for (const list of Object.values(legs)) for (const r of list) if (!byId.has(r.id)) byId.set(r.id, r);
  return { signals, keywords, legs, order, byId, adapterCalls: calls };
}

const titleOf = (r) => `${r?.title ?? r?.name ?? '?'} (${(r?.release_date ?? r?.first_air_date ?? '').slice(0, 4) || '—'}, ${r?.original_language ?? '?'})`;
const matches = (r, want) =>
  r &&
  String(r.title ?? r.original_title ?? '').toLowerCase() === want.title.toLowerCase() &&
  (r.release_date ?? '').startsWith(String(want.year));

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
    const hit = await resolve(tmdb, film);
    if (!hit) {
      rows.push({ film, error: 'not found on TMDB' });
      continue;
    }
    const before0 = tmdb.stats();
    const b = await blendFor(tmdb, hit.id);
    const after0 = tmdb.stats();
    const sourceGenres = new Set((b.signals.genres ?? []).map((g) => g.id));
    // Every thematic keyword of the source, not only the five the blend sends to /discover.
    // Note the metric favours the blend by construction (it recalls on keywords), so the
    // expected hits and the side-by-side lists are the measures to read first.
    const sourceKw = new Set(thematicKeywords(b.signals.keywords?.keywords ?? [], Infinity));

    const before = (b.legs.recommendations ?? []).filter((r) => r.id !== hit.id).slice(0, 9);
    const after = b.order.slice(0, 9).map((s) => b.byId.get(s.id));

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
      const inBefore = before.some((r) => matches(r, want));
      const inAfter = after.some((r) => matches(r, want));
      let diagnosis = 'hit';
      if (!inAfter) {
        const deep = [
          ...(b.legs.recommendations ?? []),
          ...(b.legs.similar ?? []),
          ...((await tmdb.get(`/movie/${hit.id}/recommendations`, { page: 2 })).results ?? []),
          ...((await tmdb.get(`/movie/${hit.id}/similar`, { page: 2 })).results ?? []),
          ...[...b.byId.values()],
        ];
        diagnosis = deep.some((r) => matches(r, want)) ? 'ranking' : 'recall';
      }
      expected.push({ want, inBefore, inAfter, diagnosis });
    }

    rows.push({
      film,
      identity: { id: hit.id, title: titleOf(hit), original_title: hit.original_title },
      keywords: b.keywords.length,
      pool: b.byId.size,
      adapterCalls: b.adapterCalls,
      adapterMs: after0.ms - before0.ms,
      before: { titles: before.map(titleOf), ...(await score(before)) },
      after: { titles: after.map(titleOf), ...(await score(after)), why: b.order.slice(0, 9).map((s) => s.why) },
      stability: before.filter((r) => after.some((a) => a.id === r.id)).length,
      expected,
    });
  }
  return { rows, stats: tmdb.stats(), weights: BLEND };
}

const pct = (x) => `${Math.round(x * 100)}%`;

export function report({ rows, stats, weights }) {
  const ok = rows.filter((r) => !r.error);
  const avg = (f) => ok.reduce((a, r) => a + f(r), 0) / (ok.length || 1);
  const exp = ok.flatMap((r) => r.expected);
  const lines = [];
  lines.push('# Similar #398: before/after', '');
  lines.push(`Films: ${ok.length}/${rows.length} resolved. TMDB requests (incl. eval-only keyword reads): ${stats.requests}.`, '');
  lines.push('| | before (recommendations) | after (blend) |', '|---|---|---|');
  lines.push(`| expected hits in top 9 | ${exp.filter((e) => e.inBefore).length}/${exp.length} | ${exp.filter((e) => e.inAfter).length}/${exp.length} |`);
  lines.push(`| keyword-overlap share | ${pct(avg((r) => r.before.keyword))} | ${pct(avg((r) => r.after.keyword))} |`);
  lines.push(`| genre-overlap share | ${pct(avg((r) => r.before.genre))} | ${pct(avg((r) => r.after.genre))} |`);
  lines.push(`| same-language share | ${pct(avg((r) => r.before.sameLang))} | ${pct(avg((r) => r.after.sameLang))} |`);
  lines.push(`| top-9 kept from before | — | ${avg((r) => r.stability).toFixed(1)}/9 |`);
  lines.push(`| adapter requests / cold title | 1 | ${avg((r) => r.adapterCalls).toFixed(2)} (max 3) |`, '');
  lines.push('## Per film', '');
  for (const r of rows) {
    if (r.error) {
      lines.push(`### ${r.film.title} (${r.film.year}): ${r.error}`, '');
      continue;
    }
    lines.push(`### ${r.identity.title} — TMDB ${r.identity.id}`);
    lines.push(`keywords used: ${r.keywords}; pool: ${r.pool}; kept: ${r.stability}/9; kw-share ${pct(r.before.keyword)} → ${pct(r.after.keyword)}`);
    for (const e of r.expected) {
      lines.push(`- expected ${e.want.title} (${e.want.year}): before ${e.inBefore ? 'yes' : 'no'}, after ${e.inAfter ? 'yes' : 'no'}${e.inAfter ? '' : ` — **${e.diagnosis}** miss`}`);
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
  if (url.includes('abheeqyjzekiowkztfxv')) throw new Error('refusing: that is the Production project');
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
}
