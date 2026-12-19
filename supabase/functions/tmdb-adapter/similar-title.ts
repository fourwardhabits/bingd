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
 *    - That second leg exists for **recall**: without it a regional kin film is never in the
 *      pool at all. It carries the same list weight as the worldwide leg (`BLEND.list`), so
 *      a film it recalls can compete. What stops the result becoming "same language first"
 *      is that language is the smallest signal (below), not that this leg is weightless.
 *      Whether the two legs are balanced is the live eval's question
 *      (`scripts/rec-eval/similar-eval.mjs`, same-language share).
 *    - With no usable keywords, one fallback leg uses the source's genres in its language.
 *      It carries the lowest weight and no theme credit.
 * 2. **Ranking: weighted reciprocal-rank fusion plus three bounded signals.**
 *    - The signals are theme (the candidate came from a keyword leg), genre overlap
 *      (Jaccard) and shared original language.
 *    - Language is the smallest of the three. It cannot lift a candidate that shares no
 *      theme above one that does (see the property tests).
 *    - A candidate with **known** genres, no genre overlap and no theme is *unrelated*. It is
 *      ranked below every candidate that is not, whatever its provider positions add up to
 *      (a tier, not only a penalty), and it is never dropped, so a sparse title still fills
 *      the grid. Unknown is not unrelated: a source or candidate with no genre ids is not
 *      demoted for the provider's missing data.
 *
 * Nothing here names a film. Every rule is about signals any title has.
 *
 * ---------------------------------------------------------------------------
 * COST
 *
 * - One detail request (`append_to_response=keywords,recommendations,similar`).
 * - Up to two `/discover` requests.
 * - Three logical requests at most per cold title (`gatherBlendInputs` counts them, and the
 *   tests pin the count for films and series), cached for the facet's TTL (168 h, like
 *   `similar`). `similar` costs one.
 * - Two things sit outside that count and are shared with every adapter action: a 429 is
 *   retried (each attempt charged to the caller, `tmdb.ts`), and a genre id the shipped
 *   table does not know fetches the two live genre lists once per isolate.
 *
 * A failed recall leg **fails the call** rather than caching a list without it. The facet
 * is shared by every reader of the title for a week, so one reader's timeout or hourly
 * ceiling must not decide what everybody sees; the two-minute claim expires and the next
 * open asks again.
 */

/** What the blend needs to know about one list entry, which every TMDB list carries. */
export type BlendEntry = {
  id: number;
  genre_ids?: number[];
  original_language?: string;
  adult?: boolean;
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

export type Scored = {
  id: number;
  score: number;
  /**
   * For the eval report and the PR's before/after: why this one is where it is.
   *
   * `legs` names every list that carried the candidate, in `BlendLists` order. It decides
   * nothing (the score and the tier are computed without it); it is there so the eval can
   * see a candidate both keyword legs recalled, which earns two list weights on top of the
   * language bonus (IQA round 2).
   */
  why: { rrf: number; theme: boolean; genre: number; language: boolean; unrelated: boolean; legs: (keyof BlendLists)[] };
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

  type Acc = { entry: BlendEntry; rrf: number; theme: boolean; best: number; legs: (keyof BlendLists)[] };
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
      if (!entry || !Number.isSafeInteger(entry.id) || entry.id === source.id || entry.adult) continue;
      if (seenInLeg.has(entry.id)) continue;
      seenInLeg.add(entry.id);
      const contribution = (weight * BLEND.rankK) / (BLEND.rankK + rank);
      const prior = acc.get(entry.id);
      const isTheme = name === 'keywordGlobal' || name === 'keywordLanguage';
      if (prior) {
        prior.rrf += contribution;
        prior.theme ||= isTheme;
        prior.best = Math.min(prior.best, rank);
        prior.legs.push(name);
        // The fuller record wins, so genres and language come from whichever list had them.
        if (!prior.entry.genre_ids?.length && entry.genre_ids?.length) prior.entry = entry;
      } else {
        acc.set(entry.id, { entry, rrf: contribution, theme: isTheme, best: rank, legs: [name] });
      }
      rank += 1;
    }
  }

  const scored: (Scored & { best: number })[] = [];
  for (const [id, a] of acc) {
    const genre = jaccard(sourceGenres, a.entry.genre_ids);
    const language = Boolean(lang) && a.entry.original_language === lang;
    // Unrelated is a claim about two known genre sets. A source or candidate the provider
    // sent without genre ids has an unknown overlap, and is not demoted for it: otherwise a
    // source with no genres would push every provider entry below the keyword legs.
    const genresKnown = sourceGenres.size > 0 && (a.entry.genre_ids?.length ?? 0) > 0;
    const unrelated = genresKnown && genre === 0 && !a.theme;
    const score =
      a.rrf +
      (a.theme ? BLEND.theme : 0) +
      BLEND.genre * genre +
      (language ? BLEND.language : 0) -
      (unrelated ? BLEND.unrelated : 0);
    scored.push({
      id,
      score: Math.round(score * 10_000) / 10_000,
      why: { rrf: Math.round(a.rrf * 10_000) / 10_000, theme: a.theme, genre, language, unrelated, legs: a.legs },
      best: a.best,
    });
  }

  // Unrelated is a tier, then the score. The penalty alone did not keep the documented
  // promise: an unrelated film first in both provider lists (1.0 + 0.6 − 1.0, plus language)
  // outscored a related one near the end of one list (about 0.35 plus a small overlap).
  scored.sort(
    (x, y) =>
      Number(x.why.unrelated) - Number(y.why.unrelated) ||
      y.score - x.score ||
      x.best - y.best ||
      x.id - y.id,
  );
  return scored.slice(0, BLEND.size).map(({ best: _best, ...rest }) => rest);
}

// ---------------------------------------------------------------------------
// The provider reads, shared by the adapter and the eval
// ---------------------------------------------------------------------------

export type MediaKind = 'movie' | 'tv';

/**
 * What the detail request returns that the blend reads. A movie sends its keywords as
 * `keywords.keywords`; a series sends them as `keywords.results`.
 */
export type TitleSignals<T extends BlendEntry = BlendEntry> = {
  original_language?: string | null;
  genres?: { id: number; name?: string }[];
  keywords?: { keywords?: Keyword[]; results?: Keyword[] };
  recommendations?: { results?: T[] };
  similar?: { results?: T[] };
};

/**
 * **The query each blend request sends**, in one place (IQA round 2, 2026-12-19).
 *
 * The adapter (`tmdb.titleSignals`, `tmdb.discover`) and the eval's own client both build
 * their requests from these, so the eval cannot judge a list fetched with different
 * parameters from the one the adapter fetches. Both clients add `language=en-US` first, as
 * every `tmdb.ts` request does; `similar-eval.test.mjs` runs both clients side by side and
 * requires identical URLs and headers.
 */
export const TITLE_SIGNALS_QUERY: Readonly<Record<string, string>> = Object.freeze({
  append_to_response: 'keywords,recommendations,similar',
});

/** A `/discover` leg: never adult, most-voted first, page 1, then the leg's own filters. */
export function discoverQuery(filters: Record<string, string>): Record<string, string> {
  return { include_adult: 'false', sort_by: 'vote_count.desc', page: '1', ...filters };
}

/**
 * The two provider calls, injected. The adapter passes `tmdb.ts` (charged, retried); the
 * eval passes its own counting client; the tests pass fakes. This module stays free of
 * Deno and of `tmdb.ts`, so Node can import it for the eval.
 */
export type BlendApi<T extends BlendEntry = BlendEntry> = {
  titleSignals: (kind: MediaKind, id: number) => Promise<TitleSignals<T>>;
  discover: (kind: MediaKind, filters: Record<string, string>) => Promise<{ results?: T[] }>;
};

export type BlendInputs<T extends BlendEntry = BlendEntry> = {
  source: BlendSource;
  keywords: number[];
  legs: {
    recommendations: T[];
    similar: T[];
    keywordGlobal: T[];
    keywordLanguage: T[];
    genreLanguage: T[];
  };
  /** Logical provider requests made for this title: 1 to 3, never more. */
  requests: number;
};

/** The keyword list for this kind, falling back to the other key if TMDB ever moves it. */
function keywordsOf(kind: MediaKind, signals: TitleSignals<BlendEntry>): Keyword[] | undefined {
  const own = kind === 'tv' ? signals.keywords?.results : signals.keywords?.keywords;
  return own ?? (kind === 'tv' ? signals.keywords?.keywords : signals.keywords?.results);
}

/**
 * Every provider read the blend needs for one title, in **at most three** requests.
 *
 * 1. The detail, with keywords, recommendations and similar appended.
 * 2. With thematic keywords: `/discover` on them worldwide and, when the source has an
 *    original language, once more inside it. The two run side by side.
 * 3. With none: one `/discover` on the source's genres inside its language, if it has both.
 *
 * The same `/discover` filters serve `movie` and `tv`: `with_keywords`, `with_genres` and
 * `with_original_language` mean the same on both, and `discoverQuery` adds the shared
 * defaults (no adult titles, most-voted first, page 1) in both clients.
 *
 * A failure in any request propagates; see "A failed recall leg" above.
 */
export async function gatherBlendInputs<T extends BlendEntry>(
  kind: MediaKind,
  id: number,
  api: BlendApi<T>,
): Promise<BlendInputs<T>> {
  const signals = await api.titleSignals(kind, id);
  let requests = 1;

  const keywords = thematicKeywords(keywordsOf(kind, signals as TitleSignals<BlendEntry>));
  const language =
    typeof signals.original_language === 'string' && signals.original_language.trim()
      ? signals.original_language.trim()
      : null;
  const genreIds = [
    ...new Set((signals.genres ?? []).map((g) => g?.id).filter((g): g is number => Number.isSafeInteger(g))),
  ];

  const legs: BlendInputs<T>['legs'] = {
    recommendations: signals.recommendations?.results ?? [],
    similar: signals.similar?.results ?? [],
    keywordGlobal: [],
    keywordLanguage: [],
    genreLanguage: [],
  };

  const discover = async (filters: Record<string, string>) => {
    requests += 1;
    return (await api.discover(kind, filters)).results ?? [];
  };

  if (keywords.length > 0) {
    const withKeywords = keywords.join('|');
    const [global, local] = await Promise.all([
      discover({ with_keywords: withKeywords }),
      language
        ? discover({ with_keywords: withKeywords, with_original_language: language })
        : Promise.resolve([] as T[]),
    ]);
    legs.keywordGlobal = global;
    legs.keywordLanguage = local;
  } else if (language && genreIds.length > 0) {
    legs.genreLanguage = await discover({
      with_genres: genreIds.join('|'),
      with_original_language: language,
    });
  }

  return { source: { id, genreIds, originalLanguage: language }, keywords, legs, requests };
}

/**
 * The blended entries themselves, best first: `blendSimilar`'s order resolved back to the
 * provider records (the first list that carried each id), ready to normalise and store.
 */
export function blendedEntries<T extends BlendEntry>(inputs: BlendInputs<T>): T[] {
  const order = blendSimilar(inputs.source, inputs.legs);
  const byId = new Map<number, T>();
  for (const list of Object.values(inputs.legs)) {
    for (const entry of list) if (entry && !byId.has(entry.id)) byId.set(entry.id, entry);
  }
  return order.map((s) => byId.get(s.id)).filter((r): r is T => Boolean(r));
}
