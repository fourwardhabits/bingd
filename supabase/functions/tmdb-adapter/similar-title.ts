/**
 * **The title page's Similar list: a bounded thematic blend** (GitHub #398).
 *
 * The `similar` facet is TMDB `/recommendations` in TMDB's order. It is also the candidate
 * source for For You and group picks, so it is left alone. This module builds a separate
 * list, written as its own facet (`similar_title`), and only the title page reads it.
 *
 * ---------------------------------------------------------------------------
 * WHY A BLEND AND NOT A SWITCH
 *
 * `/recommendations` is co-occurrence: titles people also engaged with. For a regional
 * title with a thin audience on TMDB, that signal is noise, which is how a Telugu campus
 * comedy ended up next to American holiday romances. `/similar` is TMDB's own
 * keyword-and-genre match, which helps, but it ranks by popularity, and popularity
 * structurally hides regional cinema. Re-ranking either list alone cannot surface a film
 * neither list contains, so this does two things.
 *
 * 1. **Recall: a bounded thematic expansion.**
 *    - The source's own keywords (minus production metadata such as "duringcreditsstinger")
 *      go to `/discover` once worldwide, so cross-language films with the same themes enter.
 *    - They go once more inside the source's original language. Popularity sorting otherwise
 *      buries every regional film under Hollywood's vote counts.
 *    - Both keyword legs are one channel: a candidate keeps its better keyword position, never
 *      both, so the language leg widens recall without a second share of rank credit.
 *    - With no usable keywords, one fallback leg uses the source's genres in its language.
 *      It carries the lowest weight and no theme credit.
 * 2. **Ranking: weighted reciprocal-rank fusion plus three bounded signals.**
 *    - The signals are theme (the candidate came from a keyword leg), genre overlap
 *      (Jaccard) and shared original language.
 *    - Language is the smallest of the three. It cannot lift a candidate that shares no
 *      theme above one that does (see the property tests).
 *    - A candidate with no genre overlap and no theme is demoted below every related one.
 *      It is never dropped, so a sparse title still fills the grid.
 *
 * Nothing here names a film. Every rule is about signals any title has.
 *
 * ---------------------------------------------------------------------------
 * COST
 *
 * - One detail request (`append_to_response=keywords,recommendations,similar`).
 * - Up to two `/discover` requests.
 * - At most three charged attempts per cold title. A failed fill writes nothing.
 *   The facet lasts 168 hours. Warm reads require no provider requests.
 */

/** What the blend needs to know about one list entry, which every TMDB list carries. */
export type BlendEntry = {
  id: number;
  genre_ids?: number[];
  original_language?: string;
  adult?: boolean;
  title?: unknown;
  name?: unknown;
  media_type?: unknown;
};

export type BlendSource = {
  id: number;
  genreIds: number[];
  originalLanguage: string | null;
};

export type BlendLists = {
  recommendations: readonly BlendEntry[];
  similar: readonly BlendEntry[];
  /** `/discover` on the source's keywords, worldwide. */
  keywordGlobal: readonly BlendEntry[];
  /** `/discover` on the source's keywords, inside the source's original language. */
  keywordLanguage: readonly BlendEntry[];
  /** `/discover` on genres inside the language: only when there were no keywords. */
  genreLanguage: readonly BlendEntry[];
};

/**
 * The weights, in one place, and exported so the tests and the eval script read the same
 * numbers the adapter runs.
 */
export const BLEND = {
  /** Reciprocal-rank constant: position 0 earns the full list weight, 10 earns half. */
  rankK: 10,
  list: {
    recommendations: 1.0,
    similar: 0.6,
    keywordGlobal: 0.8,
    keywordLanguage: 0.8,
    genreLanguage: 0.4,
  },
  theme: 0.5,
  genre: 0.6,
  language: 0.25,
  /** Subtracted when a candidate shares no genre and no theme with the source. */
  unrelated: 1.0,
  /** How many ids the facet keeps, the same twenty `similar` does. */
  size: 20,
  /** How many source keywords reach `/discover`. */
  keywords: 5,
} as const;

/**
 * Keywords that describe how a film was made or released rather than what it is about.
 * Sending them to `/discover` would match half the catalogue on a credits scene.
 * Matched by name, lower-cased; generic production metadata only.
 */
const NON_THEMATIC = new Set([
  'duringcreditsstinger',
  'aftercreditsstinger',
  'woman director',
  'based on novel or book',
  'based on comic',
  'based on true story',
  'based on play or musical',
  'sequel',
  'prequel',
  'remake',
  'reboot',
  'live action remake',
  'anime',
  'short film',
  'independent film',
  'black and white',
  'silent film',
  '3d',
  'imax',
  'biography',
  'musical',
  'cult film',
]);

export type Keyword = { id: number; name: string };

/** Up to `limit` thematic keyword ids, in TMDB's order, without repeats. */
export function thematicKeywords(
  keywords: readonly Keyword[] | undefined,
  limit: number = BLEND.keywords,
): number[] {
  const out: number[] = [];
  const seen = new Set<number>();
  for (const keyword of keywords ?? []) {
    if (!Number.isSafeInteger(keyword?.id) || seen.has(keyword.id)) continue;
    if (NON_THEMATIC.has(String(keyword.name ?? '').trim().toLowerCase())) continue;
    seen.add(keyword.id);
    out.push(keyword.id);
    if (out.length >= limit) break;
  }
  return out;
}

function jaccard(a: ReadonlySet<number>, b: readonly number[] | undefined): number {
  if (a.size === 0 || !b || b.length === 0) return 0;
  const bs = new Set(b);
  let inter = 0;
  for (const x of bs) if (a.has(x)) inter += 1;
  return inter / (a.size + bs.size - inter);
}

/**
 * Ignore a same-kind ID whose records disagree on original language. Choosing the first
 * record could cache the wrong metadata. Localized titles, release years and missing
 * languages do not establish a conflict.
 */
function inconsistentIds(lists: BlendLists): Set<number> {
  const seen = new Map<number, { lang: string; kind: unknown }[]>();
  const out = new Set<number>();
  for (const entries of Object.values(lists)) {
    for (const entry of entries) {
      const lang = typeof entry?.original_language === 'string' ? entry.original_language.trim().toLowerCase() : '';
      if (!lang || !Number.isSafeInteger(entry.id)) continue;
      const kind = entry.media_type ?? null;
      const prior = seen.get(entry.id) ?? [];
      if (prior.some((p) => p.lang !== lang && (p.kind === null || kind === null || p.kind === kind))) out.add(entry.id);
      prior.push({ lang, kind });
      seen.set(entry.id, prior);
    }
  }
  return out;
}

/** An adult flag on any list excludes that ID from the entire result. */
export function adultIds(lists: BlendLists): Set<number> {
  const out = new Set<number>();
  for (const entries of Object.values(lists)) for (const entry of entries) if (entry?.adult) out.add(entry.id);
  return out;
}

/** TMDB IDs are per kind. Rank only named entries the route can store. */
export function storableIn<E extends BlendEntry>(kind: 'movie' | 'tv', list: readonly E[] | undefined): E[] {
  const field = kind === 'movie' ? 'title' : 'name';
  return (list ?? []).filter((r) => {
    const label = r?.[field];
    // A same-kind adult flag must reach adultIds even without a label. No flagged ID ranks.
    return (r?.media_type ?? kind) === kind && (Boolean(r?.adult) || (typeof label === 'string' && label.trim() !== ''));
  });
}

export type Scored = {
  id: number;
  score: number;
  /** For the eval report and the PR's before/after: why this one is where it is. */
  why: { rrf: number; theme: boolean; genre: number; language: boolean; unrelated: boolean };
};

/**
 * The blended order: TMDB ids, best first, at most `BLEND.size`.
 *
 * Deterministic: ties break on the best provider position, then on id, so the same
 * inputs always give the same facet.
 */
export function blendSimilar(source: BlendSource, lists: BlendLists): Scored[] {
  const sourceGenres = new Set(source.genreIds);
  const lang = source.originalLanguage;
  const adult = adultIds(lists);
  const inconsistent = inconsistentIds(lists);

  type Acc = { entry: BlendEntry; rrf: number; theme: boolean; best: number; kw: number };
  const acc = new Map<number, Acc>();

  const legs: [keyof BlendLists, readonly BlendEntry[]][] = [
    ['recommendations', lists.recommendations],
    ['similar', lists.similar],
    ['keywordGlobal', lists.keywordGlobal],
    ['keywordLanguage', lists.keywordLanguage],
    ['genreLanguage', lists.genreLanguage],
  ];

  for (const [name, entries] of legs) {
    const weight = BLEND.list[name];
    const seenInLeg = new Set<number>();
    let rank = 0;
    for (const entry of entries) {
      if (!entry || !Number.isSafeInteger(entry.id) || entry.id === source.id || adult.has(entry.id) || inconsistent.has(entry.id)) continue;
      if (seenInLeg.has(entry.id)) continue;
      seenInLeg.add(entry.id);
      const contribution = (weight * BLEND.rankK) / (BLEND.rankK + rank);
      const prior = acc.get(entry.id);
      const isTheme = name === 'keywordGlobal' || name === 'keywordLanguage';
      // The two keyword legs are ONE channel: a candidate keeps its better keyword position,
      // never both. Summing let the language leg (near-identical to the global leg for an
      // English source) double-count and bury the provider's own list (B401).
      const gain = isTheme ? Math.max(0, contribution - (prior?.kw ?? 0)) : contribution;
      if (prior) {
        prior.rrf += gain;
        if (isTheme) prior.kw = Math.max(prior.kw, contribution);
        prior.theme ||= isTheme;
        prior.best = Math.min(prior.best, rank);
        // The fuller record wins, so genres and language come from whichever list had them.
        if (!prior.entry.genre_ids?.length && entry.genre_ids?.length) prior.entry = entry;
      } else {
        acc.set(entry.id, { entry, rrf: contribution, theme: isTheme, best: rank, kw: isTheme ? contribution : 0 });
      }
      rank += 1;
    }
  }

  const scored: (Scored & { best: number })[] = [];
  for (const [id, a] of acc) {
    const genre = jaccard(sourceGenres, a.entry.genre_ids);
    const language = Boolean(lang) && a.entry.original_language === lang;
    const unrelated = genre === 0 && !a.theme;
    const score =
      a.rrf +
      (a.theme ? BLEND.theme : 0) +
      BLEND.genre * genre +
      (language ? BLEND.language : 0) -
      (unrelated ? BLEND.unrelated : 0);
    scored.push({
      id,
      score: Math.round(score * 10_000) / 10_000,
      why: { rrf: Math.round(a.rrf * 10_000) / 10_000, theme: a.theme, genre, language, unrelated },
      best: a.best,
    });
  }

  scored.sort((x, y) => y.score - x.score || x.best - y.best || x.id - y.id);
  return scored.slice(0, BLEND.size).map(({ best: _best, ...rest }) => rest);
}

/** Every attempt is charged. The title blend never retries a 429 or a transport failure. */
export const SINGLE_ATTEMPT = { retries: 0 } as const;
export type Patience = typeof SINGLE_ATTEMPT;
export const MAX_COLD_ATTEMPTS = 3;

export type BlendSignals<E extends BlendEntry> = {
  id: number;
  original_language?: string;
  genres?: { id: number }[];
  keywords?: { keywords?: Keyword[]; results?: Keyword[] };
  recommendations?: { results?: E[] };
  similar?: { results?: E[] };
};

export type BlendProvider<E extends BlendEntry> = {
  kind: 'movie' | 'tv';
  titleSignals: (patience: Patience) => Promise<BlendSignals<E>>;
  discover: (filters: Record<string, string>, patience: Patience) => Promise<{ results?: E[] }>;
};

/** The caller caches only a completed fill. Failure leaves the existing facet alone. */
export async function fillTitleBlend<E extends BlendEntry>(
  tmdbId: number,
  provider: BlendProvider<E>,
): Promise<{ entries: E[]; keywords: number }> {
  let spent = 0;
  const spend = () => {
    spent += 1;
    if (spent > MAX_COLD_ATTEMPTS) throw new Error('similar-title: cold attempt budget exceeded');
  };
  spend();
  const signals = await provider.titleSignals(SINGLE_ATTEMPT);
  if (signals.id !== tmdbId) throw new Error(`similar-title: detail for ${signals.id} when ${tmdbId} was requested`);
  const keywords = thematicKeywords(signals.keywords?.keywords ?? signals.keywords?.results);
  const language = signals.original_language ?? null;
  const genreIds = (signals.genres ?? []).map((g) => g.id).filter(Number.isSafeInteger);
  const legs: { [K in keyof BlendLists]: E[] } = {
    recommendations: storableIn(provider.kind, signals.recommendations?.results),
    similar: storableIn(provider.kind, signals.similar?.results),
    keywordGlobal: [],
    keywordLanguage: [],
    genreLanguage: [],
  };
  const discover = async (filters: Record<string, string>) => {
    spend();
    return storableIn(provider.kind, (await provider.discover(filters, SINGLE_ATTEMPT)).results);
  };

  if (keywords.length > 0) {
    const withKeywords = keywords.join('|');
    [legs.keywordGlobal, legs.keywordLanguage] = await Promise.all([
      discover({ with_keywords: withKeywords }),
      language ? discover({ with_keywords: withKeywords, with_original_language: language }) : Promise.resolve([] as E[]),
    ]);
  } else if (language && genreIds.length > 0) {
    legs.genreLanguage = await discover({ with_genres: genreIds.join('|'), with_original_language: language });
  }
  const byId = new Map<number, E>();
  for (const list of Object.values(legs)) for (const r of list) if (!byId.has(r.id)) byId.set(r.id, r);
  const order = blendSimilar({ id: tmdbId, genreIds, originalLanguage: language }, legs);
  return { entries: order.map((x) => byId.get(x.id)).filter((r): r is E => r !== undefined), keywords: keywords.length };
}
