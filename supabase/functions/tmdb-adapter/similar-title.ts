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
 *    - With fewer than three keywords, both requests stay inside the language: the keywords
 *      plus the topics the synopsis names (`synopsisTopics`), and the source's genres
 *      together, never an OR of them (`discoveryPlan`). The genre leg carries the lowest
 *      weight and no theme credit.
 *    - Every /discover leg is one channel: a candidate keeps its best discover position.
 *    - When TMDB's own lists hold almost nothing in the source's language, our catalogue is
 *      asked, for free, for same-language films whose synopses share its words: how a film
 *      TMDB never tagged is found at all (B403Q).
 * 2. **Ranking: weighted reciprocal-rank fusion plus four bounded signals.**
 *    - The signals are theme (the candidate came from a keyword leg, scaled by how many
 *      keywords the source has), genre overlap (Jaccard), shared original language, and
 *      plot and setting (distinctive synopsis words in common, `plotTerms`, B403Q).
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

// ---------------------------------------------------------------------------
// The provider query, shared by the adapter and the eval
// ---------------------------------------------------------------------------

/**
 * **The query each blend request sends**, in one place (IQA round 2, 2026-12-19).
 *
 * `tmdb.ts` builds its blend requests from these, so a harness can check that what it sends
 * TMDB is what the adapter sends. Both clients add `language=en-US` first, as every
 * `tmdb.ts` request does.
 */
export const TITLE_SIGNALS_QUERY: Readonly<Record<string, string>> = Object.freeze({
  append_to_response: 'keywords,recommendations,similar',
});

/** A `/discover` leg: never adult, most-voted first, page 1, then the leg's own filters. */
export function discoverQuery(filters: Record<string, string>): Record<string, string> {
  return { include_adult: 'false', sort_by: 'vote_count.desc', page: '1', ...filters };
}

/** What the blend needs to know about one list entry, which every TMDB list carries. */
export type BlendEntry = {
  id: number;
  genre_ids?: number[];
  original_language?: string;
  adult?: boolean;
  title?: unknown;
  name?: unknown;
  media_type?: unknown;
  /** TMDB's synopsis, which every list entry carries: the plot and setting signal. */
  overview?: unknown;
};

export type BlendSource = {
  id: number;
  genreIds: number[];
  originalLanguage: string | null;
  /** The source's own synopsis. Absent or empty: no plot signal at all. */
  overview?: string | null;
  /**
   * How many thematic keywords the source has (`thematicKeywords`). A keyword leg's theme
   * credit scales with it up to `BLEND.fullTheme`: one generic keyword shared is weak
   * evidence of a shared theme. Absent: full credit, as before.
   */
  keywordCount?: number;
};

export type BlendLists = {
  recommendations: readonly BlendEntry[];
  similar: readonly BlendEntry[];
  /** `/discover` on the source's keywords, worldwide. */
  keywordGlobal: readonly BlendEntry[];
  /** `/discover` on the source's keywords, inside the source's original language. */
  keywordLanguage: readonly BlendEntry[];
  /**
   * `/discover` on the source's genres together (an intersection, never an OR) inside the
   * language: only for a source with too few keywords.
   */
  genreLanguage: readonly BlendEntry[];
  /**
   * Films already in our own catalogue, in the source's language, whose synopses share its
   * distinctive words, most shared first (B403Q). Free: no provider request. It is how a film
   * TMDB never tagged is found at all. Absent: none.
   */
  catalogue?: readonly BlendEntry[];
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
    // Retrieved by the synopsis, as a keyword leg is by the keywords; asked only when TMDB's
    // own lists hold almost nothing in the source's language.
    catalogue: 0.8,
  },
  theme: 0.5,
  genre: 0.6,
  language: 0.25,
  /**
   * Plot and setting overlap (B403Q): distinctive words two synopses share, weighted by how
   * rare each is in the pool, so "engineering college campus" counts and "life" does not.
   * At most `plot` for a candidate sharing `plotFull` of the source's distinctive weight.
   * Bounded by theme plus genre (see the tests). No extra request: the lists carry it.
   */
  plot: 1.0,
  plotFull: 0.5,
  /**
   * A synopsis overlap that is a real part of the source's: at least this plot score, over at
   * least `plotThemeTerms` distinct words. It counts as a shared theme (B403Q, live: an
   * untagged film sharing "engineering" and "college" ranked under tagged films sharing no
   * word at all), and it is what spares a candidate the `unrelated` penalty.
   */
  plotReal: 0.25,
  plotThemeTerms: 2,
  /** Keywords at which a keyword leg earns its whole theme credit; fewer earn a share. */
  fullTheme: 3,
  /**
   * Subtracted when a candidate shares no genre and no theme with the source. For a sparse
   * source (fewer than `fullTheme` keywords), also when it shares no theme, no real plot and
   * not even the source's language: genre and TMDB's rank alone are co-occurrence there, not
   * kinship (B403Q, live: three such films in a regional comedy's first six).
   */
  unrelated: 1.0,
  /**
   * TMDB's own first nine, when they are mostly in the source's language (`healthy` of
   * `window`), are blended into rather than replaced: the first nine keep `keep` of them, the
   * blend's best new films take the rest (B403Q, live: English films kept 3.7 of 9). And when
   * the blend's first nine hold no other language, the best relevant other-language film from
   * TMDB's first nine takes the ninth place.
   */
  retain: { window: 9, keep: 6, healthy: 5 },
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
  why: {
    rrf: number;
    theme: boolean;
    genre: number;
    language: boolean;
    plot: number;
    unrelated: boolean;
    /** Placed by `BLEND.retain` rather than by its score: TMDB's first nine, or its other language. */
    held?: 'baseline' | 'otherLanguage';
  };
};

/**
 * Words that say nothing about what a film is about or where it is set: grammar, numbers and
 * the stock words of every synopsis. Generic English only; no title, person or place.
 */
const PLOT_STOP = new Set(
  (
    'about above after again against also among another around away back because been before being below between both ' +
    'cannot could does doing down during each even ever every from further have having here himself herself into ' +
    'itself just like made make makes making many more most much must never only other over own same should since ' +
    'some still such than that their them themselves then there these they this those through under until upon very ' +
    'want wants were what when where which while whom whose will with within without would your yours ' +
    'film films movie movies story stories life lives world young people person time times year years ' +
    'love loves finds find gets take takes goes come comes becomes become begins begin starts start set sets ' +
    'three four five seven eight nine first second last days months weeks'
  ).split(' '),
);

/** The distinctive words of a synopsis: lower-cased, accents folded, a plural `s` dropped. */
export function plotTerms(text: unknown): Set<string> {
  const out = new Set<string>();
  if (typeof text !== 'string') return out;
  const words = text.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().split(/[^\p{L}]+/u);
  for (const raw of words) {
    if (raw.length < 4 || PLOT_STOP.has(raw)) continue;
    const word = raw.length > 4 && raw.endsWith('s') && !raw.endsWith('ss') ? raw.slice(0, -1) : raw;
    if (!PLOT_STOP.has(word)) out.add(word);
  }
  return out;
}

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
    ['catalogue', lists.catalogue ?? []],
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
      // Every /discover leg is ONE channel: a candidate keeps its best discover position,
      // never two. Summing let the language leg (near-identical to the global leg for an
      // English source) double-count and bury the provider's own list (B401), and the same
      // holds for the keyword and genre legs inside one language, which share its most-voted
      // films (B403Q).
      const isDiscover = isTheme || name === 'genreLanguage';
      const gain = isDiscover ? Math.max(0, contribution - (prior?.kw ?? 0)) : contribution;
      if (prior) {
        prior.rrf += gain;
        if (isDiscover) prior.kw = Math.max(prior.kw, contribution);
        prior.theme ||= isTheme;
        prior.best = Math.min(prior.best, rank);
        // The fuller record wins, so genres and language come from whichever list had them.
        if (!prior.entry.genre_ids?.length && entry.genre_ids?.length) prior.entry = entry;
      } else {
        acc.set(entry.id, { entry, rrf: contribution, theme: isTheme, best: rank, kw: isDiscover ? contribution : 0 });
      }
      rank += 1;
    }
  }

  // Plot and setting: each term weighted by its rarity across the candidates' synopses.
  const sourceTerms = plotTerms(source.overview);
  const candidateTerms = new Map<number, Set<string>>();
  const df = new Map<string, number>();
  for (const [id, a] of acc) {
    const terms = plotTerms(a.entry.overview);
    candidateTerms.set(id, terms);
    for (const term of terms) if (sourceTerms.has(term)) df.set(term, (df.get(term) ?? 0) + 1);
  }
  const idf = (term: string) => Math.log(1 + acc.size / (1 + (df.get(term) ?? 0)));
  let sourceWeight = 0;
  for (const term of sourceTerms) sourceWeight += idf(term);
  const plotOf = (id: number) => {
    if (sourceWeight === 0) return { plot: 0, words: 0 };
    let shared = 0;
    let words = 0;
    for (const term of candidateTerms.get(id) ?? []) {
      if (!sourceTerms.has(term)) continue;
      shared += idf(term);
      words += 1;
    }
    return { plot: Math.min(1, shared / (BLEND.plotFull * sourceWeight)), words };
  };
  const themeCredit =
    BLEND.theme * (source.keywordCount === undefined ? 1 : Math.min(1, source.keywordCount / BLEND.fullTheme));
  const sparse = source.keywordCount !== undefined && source.keywordCount < BLEND.fullTheme;

  const scored: (Scored & { best: number; lang: string | null })[] = [];
  for (const [id, a] of acc) {
    const genre = jaccard(sourceGenres, a.entry.genre_ids);
    const language = Boolean(lang) && a.entry.original_language === lang;
    const overlap = plotOf(id);
    const plot = Math.round(overlap.plot * 10_000) / 10_000;
    const realPlot = plot >= BLEND.plotReal;
    // A keyword leg found it, or its synopsis shares a real, several-word part of the source's.
    const theme = a.theme || (realPlot && overlap.words >= BLEND.plotThemeTerms);
    // Related by genre, by a theme, or by a real part of the synopsis. A sparse source asks one
    // more thing of a candidate: its language, when nothing else but genre ties them.
    // Unrelated is a claim about two known genre sets (IQA round 1, S2). A source or
    // candidate the provider sent without genre ids has an unknown overlap, and is not
    // demoted for it: otherwise a source with no genres would push every provider entry down.
    const genresKnown = sourceGenres.size > 0 && (a.entry.genre_ids?.length ?? 0) > 0;
    const unrelated =
      genresKnown && !theme && !realPlot && (genre === 0 || (sparse && Boolean(lang) && !language));
    const score =
      a.rrf +
      (theme ? themeCredit : 0) +
      BLEND.genre * genre +
      (language ? BLEND.language : 0) +
      BLEND.plot * plot -
      (unrelated ? BLEND.unrelated : 0);
    scored.push({
      id,
      score: Math.round(score * 10_000) / 10_000,
      why: { rrf: Math.round(a.rrf * 10_000) / 10_000, theme, genre, language, plot, unrelated },
      best: a.best,
      lang: typeof a.entry.original_language === 'string' ? a.entry.original_language : null,
    });
  }

  // Unrelated is a tier, then the score (IQA round 1, S1). The penalty alone did not keep
  // the documented promise: an unrelated film first in both provider lists and in the
  // source's language outscored a related one near the end of one list. `BLEND.retain`
  // then runs on this order, as it ran on the scored order before.
  scored.sort(
    (x, y) =>
      Number(x.why.unrelated) - Number(y.why.unrelated) ||
      y.score - x.score ||
      x.best - y.best ||
      x.id - y.id,
  );
  const held = holdBaseline(scored, lists.recommendations, lang, source.id);
  return held.slice(0, BLEND.size).map(({ best: _best, lang: _lang, ...rest }) => rest);
}

/**
 * `BLEND.retain`, applied to the scored order (best first). Only TMDB's own first nine, as
 * they rank in the blend, are ever moved, and only into the first nine: the blend's own best
 * films keep their order above them.
 */
function holdBaseline<S extends Scored & { lang: string | null }>(
  order: S[],
  recommendations: readonly BlendEntry[],
  lang: string | null,
  sourceId: number,
): S[] {
  const { window, keep, healthy } = BLEND.retain;
  const byId = new Map(order.map((row) => [row.id, row]));
  const first: S[] = [];
  for (const entry of recommendations) {
    const row = entry && byId.get(entry.id);
    if (!row || row.id === sourceId || first.includes(row)) continue;
    first.push(row);
    if (first.length === window) break;
  }
  const inFirst = new Set(first.map((row) => row.id));
  let top = order.slice(0, window);

  // Swaps one row into the first nine for the lowest one that is not TMDB's, if any.
  const swapIn = (row: S, why: 'baseline' | 'otherLanguage') => {
    const marked = { ...row, why: { ...row.why, held: why } };
    if (top.length < window) {
      top = [...top, marked];
      return true;
    }
    // An other-language hold only ever takes a place below the first six.
    const open = why === 'otherLanguage' ? top.slice(6) : top;
    const out = [...open].reverse().find((r) => !inFirst.has(r.id)) ?? (why === 'otherLanguage' ? open[open.length - 1] : undefined);
    if (!out) return false;
    top = [...top.filter((r) => r !== out), marked];
    return true;
  };

  // 1. A healthy baseline keeps `keep` of its first nine, the best-scored of them first.
  if (lang && first.filter((row) => row.lang === lang).length >= healthy) {
    // In the blend's order, so the ones the blend itself rates highest come back first.
    const missing = order.filter((row) => inFirst.has(row.id) && !top.some((r) => r.id === row.id));
    let short = Math.min(keep, first.length) - (first.length - missing.length);
    for (const row of missing) {
      if (short <= 0 || !swapIn(row, 'baseline')) break;
      short -= 1;
    }
  }

  // 2. Another language from TMDB's first nine, when the blend's first nine hold none: the
  // best-scored one that shares something with the source. A sparse source's genre-only
  // foreign films are `unrelated` for ranking, yet still the best option of their kind there
  // (live S3: three sparse sources went to nine of nine in their own language); one sharing
  // nothing at all, not even a genre, is never brought back.
  const other = (row: S) => Boolean(lang) && row.lang !== null && row.lang !== lang;
  if (!top.some(other)) {
    const relevant = order.find(
      (row) => inFirst.has(row.id) && other(row) && (!row.why.unrelated || row.why.genre > 0) && !top.some((r) => r.id === row.id),
    );
    if (relevant) swapIn(relevant, 'otherLanguage');
  }

  const chosen = new Set(top.map((row) => row.id));
  const at = new Map(order.map((row, i) => [row.id, i]));
  top.sort((x, y) => at.get(x.id)! - at.get(y.id)!);
  return [...top, ...order.filter((row) => !chosen.has(row.id))];
}

/** Every attempt is charged. The title blend never retries a 429 or a transport failure. */
export const SINGLE_ATTEMPT = { retries: 0 } as const;
export type Patience = typeof SINGLE_ATTEMPT;
export const MAX_COLD_ATTEMPTS = 3;

export type BlendSignals<E extends BlendEntry> = {
  id: number;
  original_language?: string;
  overview?: string;
  genres?: { id: number }[];
  keywords?: { keywords?: Keyword[]; results?: Keyword[] };
  recommendations?: { results?: E[] };
  similar?: { results?: E[] };
};

export type BlendProvider<E extends BlendEntry> = {
  kind: 'movie' | 'tv';
  titleSignals: (patience: Patience) => Promise<BlendSignals<E>>;
  discover: (filters: Record<string, string>, patience: Patience) => Promise<{ results?: E[] }>;
  /**
   * Optional and free (B403Q): titles of this kind already in our catalogue, in `language`,
   * whose synopsis contains any of `terms`. No provider request, so not charged. A failure
   * here is a missing leg, never a failed fill.
   */
  catalogue?: (ask: { language: string; terms: string[] }) => Promise<E[]>;
};

/**
 * A synopsis word that names a topic TMDB tags, and the keyword it tags it with: how a film
 * nobody tagged still reaches the films that were (B403Q). Generic topics only, never a
 * title, person or place. Keys are `plotTerms` forms (lower case, plural `s` dropped).
 *
 * **Only ids confirmed on TMDB.** 3616 college, 6054 friendship and 14534 relationship are
 * the ids the founder's staging run returned for a live title. Add one only after checking
 * `/keyword/{id}` names it; `similar-eval.mjs` checks every id here on each run.
 */
export const TOPIC_KEYWORDS: ReadonlyMap<string, number> = new Map([
  ['college', 3616],
  ['university', 3616],
  ['campus', 3616],
  ['friendship', 6054],
  ['friend', 6054],
  ['relationship', 14534],
]);

/** The topic keywords a synopsis names, in the order it names them, once each. */
export function synopsisTopics(text: unknown): number[] {
  const out: number[] = [];
  for (const term of plotTerms(text)) {
    const id = TOPIC_KEYWORDS.get(term);
    if (id !== undefined && !out.includes(id)) out.push(id);
  }
  return out;
}

/** How many catalogue rows reach the blend, and how many synopsis words it is asked for. */
const CATALOGUE_KEEP = 10;
const CATALOGUE_TERMS = 8;

/**
 * Whether the provider's own lists already speak the source's language. TMDB's lists for a
 * regional film are often all English co-occurrence; then, and only then, the catalogue is
 * asked for same-language kin. A quarter of the facet is the bar.
 */
function needsCatalogue(language: string | null, lists: readonly (readonly BlendEntry[])[]): language is string {
  if (!language) return false;
  let same = 0;
  for (const list of lists) for (const entry of list) if (entry.original_language === language) same += 1;
  return same < BLEND.size / 4;
}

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
  const overview = typeof signals.overview === 'string' ? signals.overview : null;
  const legs: { [K in keyof BlendLists]-?: E[] } = {
    recommendations: storableIn(provider.kind, signals.recommendations?.results),
    similar: storableIn(provider.kind, signals.similar?.results),
    keywordGlobal: [],
    keywordLanguage: [],
    genreLanguage: [],
    catalogue: [],
  };
  const discover = async (filters: Record<string, string>) => {
    spend();
    return storableIn(provider.kind, (await provider.discover(filters, SINGLE_ATTEMPT)).results);
  };

  const sourceTerms = plotTerms(overview);
  const askCatalogue = provider.catalogue && sourceTerms.size > 0 && needsCatalogue(language, [legs.recommendations, legs.similar])
    ? provider.catalogue
    : null;
  const catalogue = askCatalogue && language
    ? askCatalogue({ language, terms: [...sourceTerms].sort((a, b) => b.length - a.length || (a < b ? -1 : 1)).slice(0, CATALOGUE_TERMS) })
      .then((rows) => storableIn(provider.kind, rows))
      .catch(() => [] as E[])
    : Promise.resolve([] as E[]);

  const topics = synopsisTopics(overview);
  const plan = discoveryPlan(keywords, language, genreIds, topics);
  const [answers, kin] = await Promise.all([Promise.all(plan.map((leg) => discover(leg.filters))), catalogue]);
  plan.forEach((leg, i) => (legs[leg.leg] = answers[i]));
  legs.catalogue = byShared(kin, sourceTerms).slice(0, CATALOGUE_KEEP);

  const byId = new Map<number, E>();
  for (const list of Object.values(legs)) for (const r of list) if (!byId.has(r.id)) byId.set(r.id, r);
  const order = blendSimilar(
    { id: tmdbId, genreIds, originalLanguage: language, overview, keywordCount: plan.keywords },
    legs,
  );
  return { entries: order.map((x) => byId.get(x.id)).filter((r): r is E => r !== undefined), keywords: keywords.length };
}

/** Catalogue rows that share at least one of the source's synopsis words, most shared first. */
function byShared<E extends BlendEntry>(rows: readonly E[], sourceTerms: ReadonlySet<string>): E[] {
  const counted = rows
    .map((row, at) => {
      let shared = 0;
      for (const term of plotTerms(row.overview)) if (sourceTerms.has(term)) shared += 1;
      return { row, shared, at };
    })
    .filter((x) => x.shared > 0);
  counted.sort((a, b) => b.shared - a.shared || a.at - b.at);
  return counted.map((x) => x.row);
}

type PlannedLeg = { leg: 'keywordGlobal' | 'keywordLanguage' | 'genreLanguage'; filters: Record<string, string> };

/** At most this many of the source's genres, in its own order, are required together. */
const GENRE_INTERSECTION = 3;

/**
 * Which `/discover` requests a cold fill makes: at most two, so with the detail request at
 * most `MAX_COLD_ATTEMPTS`. Exported so the eval script asks exactly what the adapter asks.
 *
 * - **`BLEND.fullTheme` keywords or more:** the keywords worldwide and inside the source's
 *   language, as before.
 * - **Fewer** (B403Q): too thin to recall a theme worldwide, where vote counts bury a
 *   regional film under Hollywood's. The keywords, joined by the topics the source's own
 *   synopsis names (`synopsisTopics`), inside its language; and its genres TOGETHER inside
 *   its language. An OR of genres there returned a language's most-voted epics for a campus
 *   comedy; requiring them all keeps its own kind. Without a language, the keywords worldwide.
 * - **Neither keywords nor topics:** the genres together, inside the language.
 *
 * `keywords` on the result says how many keywords the keyword leg carries, for theme credit.
 */
export function discoveryPlan(
  keywords: readonly number[],
  language: string | null,
  genreIds: readonly number[],
  topics: readonly number[] = [],
): PlannedLeg[] & { keywords: number } {
  const planned = (legs: PlannedLeg[], count: number) => Object.assign(legs, { keywords: count });
  const genres: PlannedLeg[] = genreIds.length && language
    ? [{ leg: 'genreLanguage', filters: { with_genres: genreIds.slice(0, GENRE_INTERSECTION).join(','), with_original_language: language } }]
    : [];
  if (keywords.length >= BLEND.fullTheme) {
    const withKeywords = keywords.join('|');
    return planned([
      { leg: 'keywordGlobal', filters: { with_keywords: withKeywords } },
      ...(language
        ? [{ leg: 'keywordLanguage' as const, filters: { with_keywords: withKeywords, with_original_language: language } }]
        : []),
    ], keywords.length);
  }
  const sparse = [...new Set([...keywords, ...topics])].slice(0, BLEND.keywords);
  if (sparse.length > 0) {
    const withKeywords = sparse.join('|');
    return planned(
      language
        ? [{ leg: 'keywordLanguage', filters: { with_keywords: withKeywords, with_original_language: language } }, ...genres]
        : [{ leg: 'keywordGlobal', filters: { with_keywords: withKeywords } }],
      sparse.length,
    );
  }
  return planned(genres, 0);
}
