/**
 * For You, V1. Deterministic, explainable, and not a language model.
 *
 * Founder decision, 2026-08-16: recommendations are hybrid and explainable, built
 * from canonical Bingd ranking-derived taste signals plus sensible TMDB candidate
 * sources. No LLM is in this path and none is wanted — a model asked to justify a
 * recommendation will justify any recommendation, which is the failure PRD §13 exists
 * to forbid.
 *
 * ---------------------------------------------------------------------------
 * Where this diverges from `docs/architecture/recommendations.md`, and why
 *
 * That document describes `recs-builder`: a scheduled Edge Function that writes
 * slates into `recommendation_generations` with server-composed `evidence`, and it is
 * explicit that "the client has no path to compose a reason of its own, because it is
 * never given the raw candidate pool". This module *is* the candidate pool, on the
 * device. That is a real departure and it is deliberate.
 *
 * The rule exists to stop **fabricated social proof** — "3 people with similar taste
 * loved this" asserted about people who did not. It is enforced server-side because
 * the client cannot be trusted with other users' rankings, and must not have them.
 *
 * V1 therefore uses **no other Bingd user's data**. Every input below is either the
 * viewer's own ranking, or catalogue metadata that is world-readable anyway:
 *
 *   - the viewer's own ranked titles and their derived scores (`rankings`, own-only);
 *   - TMDB's own association between titles (`media_cache` facet `similar`);
 *   - genres, language and popularity from `media_items`.
 *
 * "No other Bingd user's data" and not "no cross-user signal", which is what this said
 * first and is not true: TMDB's recommendations are themselves derived from what their
 * users did, and popularity is a crowd measure. Independent review was right to call
 * it. The distinction that matters is that both are *external, public, about titles
 * rather than about people, and identical for every viewer* — so neither can be
 * attributed to a person, and neither is something one Bingd account learns about
 * another.
 *
 * There is consequently no social claim to fabricate. Every sentence this module can
 * produce is of the form "because of something *you* did", and the structure it is
 * produced from is returned alongside it and is reproducible from the same inputs.
 * The moment a social family is added — `compatible_users` or `followed_users` from
 * that document — it must be built server-side, because at that point the client
 * would need other people's rankings to score it, and that is the thing the rule
 * protects.
 * ---------------------------------------------------------------------------
 */

import {
  NEUTRAL,
  decadeOf,
  eraAffinity,
  genreAffinity,
  languageAffinity,
  type Profile,
} from './profile';

/** Bumped when a weight or rule below changes, so a slate can be attributed. */
export const CONFIG_VERSION = 'foryou-v1-2026-08-16';

/**
 * A title the viewer ranked highly enough to reason from.
 *
 * Anchors are bounded and few (see `ANCHOR_LIMIT`) because each one costs a provider
 * request the first time it is used. "Use a bounded set of strong taste anchors" is
 * the decision; the alternative — a request per ranked title — is a slate that costs
 * four hundred TMDB calls for a user with four hundred rankings.
 */
export type Anchor = {
  mediaItemId: string;
  title: string;
  /** The viewer's own derived score, 0–10. */
  score: number;
  /** Ordered ids TMDB associates with this title, most relevant first. */
  similarIds: readonly string[];
};

export type Candidate = {
  mediaItemId: string;
  title: string;
  year: number | null;
  posterPath: string | null;
  /**
   * The title's landscape still, for the lead recommendation's art (§68 checkpoint 3
   * review, §16). Carried from the same `media_items` read as the poster when that read
   * is the source; absent from the catalogue RPC's rows and from a slate cached before it
   * was read, where the lead draws its centred poster instead. Never scored.
   */
  backdropPath?: string | null;
  kind: 'movie' | 'series';
  genres: readonly string[];
  language: string | null;
  popularity: number | null;
  /**
   * Engine V2 hybrid only: what the reader's taste neighbours think of it, as the server's
   * aggregate (`collaborative_candidates`). Never a person; absent everywhere else.
   */
  collaborative?: Collaborative | null;
};

/**
 * Taste-compatible collaborative evidence for one title: a confidence-weighted, shrunk mean
 * valence (−1…+1) and how many neighbours scored it 7 or more. Positive support means at
 * least two neighbours loved it (an endorsed title, which may be added to the pool);
 * negative means at least two disliked it (a disputed title, evidence only).
 */
export type Collaborative = { support: number; endorsers: number };

/** How much the viewer's ranking history leans toward each genre and language. */
export type Taste = {
  /** 0–1, normalised so the strongest affinity is 1. */
  genres: ReadonlyMap<string, number>;
  languages: ReadonlyMap<string, number>;
  /** How many ranked titles it was built from. Below `CONFIDENT_AT` this is thin. */
  sampleSize: number;
};

/** Under this many ranked titles, taste is not yet worth asserting in a sentence. */
export const CONFIDENT_AT = 5;

/**
 * How many anchors per slate may be filled from the provider. Each fill is one request,
 * once per title per cache lifetime. Since 2026-09-13 a slate reasons from up to
 * `ANCHOR_BUDGET` (`anchors.ts`) anchors, preferring ones already cached, and this is the
 * cap on how many of those may cost an upstream request.
 */
export const ANCHOR_LIMIT = 6;

/**
 * The weights. They sum to 1, so a score is on 0–1 and two slates are comparable.
 *
 * Anchors dominate because they are the only signal that is about *this title and
 * this viewer* rather than about a category. Popularity is deliberately the smallest:
 * it is a prior that breaks ties between titles nothing else distinguishes, and a
 * larger weight would turn For You into a second Trending shelf — which the decision
 * calls out by name as the thing not to ship.
 */
export const WEIGHTS = {
  anchor: 0.6,
  genre: 0.18,
  language: 0.12,
  popularity: 0.1,
} as const;

/** Roughly the popularity of a global blockbuster on TMDB's scale. The prior
 *  saturates here rather than letting one outlier compress everything else. */
const POPULARITY_CEILING = 500;

/** A slate. Twenty is what `recommendations.md` §2 specifies and the wall shows. */
export const SLATE_SIZE = 20;

/**
 * The three ceilings, and what they are ceilings *on*.
 *
 * All three are absolute counts against the requested limit — at most four titles from
 * one anchor, at most two from one franchise, at most `ceil(limit × 0.4)` from one
 * primary genre — and **not** shares of whatever the wall ends up being. The
 * distinction is not pedantry: the ceilings are hard, so a narrow candidate pool
 * produces a short wall, and four of an eight-item wall is half of it while still
 * being the four the quota allowed.
 *
 * Independent review caught the documentation claiming the share reading while the
 * code enforced the count. The count is the enforceable one — a greedy pass cannot
 * know the final length while it is deciding — so the count is what everything now
 * says, and the three helpers below are exported so a caller can assert on the same
 * numbers the code uses.
 */
const MAX_GENRE_SHARE = 0.4;
const MAX_PER_ANCHOR = 4;
const MAX_PER_FRANCHISE = 2;

/**
 * At most this many slate entries may be attributed to the same anchor — **by any
 * attribution, not merely as lead**.
 *
 * The distinction is the whole of review 08f's open finding. `explanation.anchors`
 * lists every anchor whose association list contains the candidate, sorted by
 * contribution. Counting only `anchors[0]` bounded how often a favourite could be
 * *quoted* and left its total influence over a wall unbounded: a title carried mostly
 * by anchor A but attributed to B first counted against B alone, so one favourite
 * could sit behind twenty rows while appearing to lead four. A quota on how often
 * something is named is not a quota on how much it decides.
 */
export const maxPerAnchor = () => MAX_PER_ANCHOR;

/** At most this many slate entries may share a franchise, per `recommendations.md` §4. */
export const maxPerFranchise = () => MAX_PER_FRANCHISE;

/** At most this many may share a primary genre, for a wall of `limit`. */
export const maxPerGenre = (limit: number = SLATE_SIZE) =>
  Math.max(1, Math.ceil(limit * MAX_GENRE_SHARE));

// ---------------------------------------------------------------------------
// Franchise identity
// ---------------------------------------------------------------------------

/**
 * A named sequel marker with its number: `Part 2`, `Chapter Two`, `Vol. III`.
 *
 * **Named, and that is the whole rule.** A *bare* trailing number is not here and
 * never will be. Two rounds of independent review established why, each with a
 * counterexample the previous rule could not survive:
 *
 *   - stripping any trailing number made `Apollo 11`, `Apollo 13` and `Apollo 18` one
 *     franchise;
 *   - stripping one only when the unnumbered original was also present made `Room`,
 *     `Room 237` and `Room 203` one franchise, because an unrelated film supplied the
 *     stem by coincidence.
 *
 * A bare number is a sequel index in `Iron Man 2` and part of the name in `Apollo 13`,
 * and no rule reading titles alone can tell them apart — the second attempt reduced
 * the false positives without eliminating them, and a franchise ceiling that drops an
 * unrelated film is worse than one that misses a franchise. So `Iron Man 2` is a
 * documented **miss**. A named marker is not infallible either — see the leading-stem
 * collision under `franchiseKey` — but it means one thing wherever it appears, which a
 * bare number does not.
 *
 * The number itself is permissive — digits, roman numerals or a word — because after
 * `Part` or `Chapter` there is nothing else it could be.
 */
const NUMBERED_PART = /\s(?:part|chapter|volume|vol|episode)\s+(?:\d+|[ivx]+|one|two|three|four|five|six|seven|eight|nine|ten)$/;

/**
 * A franchise key derived from one title, or `null` when there is nothing to group on.
 *
 * **This is a proxy, and naming what it is not matters more than what it is.** The
 * real franchise identity is TMDB's `belongs_to_collection`, and V1 cannot have it:
 * that field appears only on a title's *detail* response, so keying on it would mean
 * one provider request per candidate — several hundred per slate — against an
 * architecture that deliberately bounds provider requests to six anchors. Storing it
 * would mean a column that is null for every catalogue row until something re-enriches
 * it, which is a cap that does not fire dressed as a cap that does.
 *
 * The key is the leading stem: everything before a subtitle separator, minus a leading
 * article, minus a named sequel marker.
 *
 *   Spider-Man: No Way Home   →  spider man
 *   Spider-Man: Far From Home →  spider man
 *   The Godfather Part II     →  godfather
 *   It Chapter Two            →  it
 *   Apollo 13                 →  apollo 13   (a bare number is part of the name)
 *
 * ### What it misses
 *
 *   - a numbered sequel — `Iron Man 2`, `Terminator 2` — for the reason above;
 *   - a shared universe under different names (Iron Man / Thor / Black Panther);
 *   - a renamed entry (The Dark Knight, in TMDB's Batman collection);
 *   - a reboot with a distinct title (Fast Five, in the Fast & Furious collection).
 *
 * All four are **under**-grouping: a franchise slips past the ceiling. That is the
 * direction to fail in, because over-grouping drops a real recommendation to protect
 * against a franchise the code invented, and the person never learns why.
 *
 * ### The one way it can over-group, stated rather than denied
 *
 * Two unrelated films whose **leading stems** are identical get one key. That covers
 * two films with the same title — `Heat` (1995) and `Heat` (2022) — and the weaker
 * case where one film's whole title is the part of another's that precedes its
 * subtitle. "Leading stem" and not "same name", because the second case is not the
 * same name and the subtitle split is what makes it collide.
 *
 * Nothing short of the provider's collection id separates either. The ceiling is two
 * of twenty, so this costs a row only when three or more collide. It is held as a test
 * so that it stays a known cost rather than becoming a surprise.
 */
export function franchiseKey(title: string): string | null {
  // Everything before the first subtitle separator: a colon, a dash with spaces
  // around it, or an em/en dash. `Spider-Man` keeps its hyphen because it has no
  // spaces around it, which is what distinguishes a compound name from a subtitle.
  const lead = title.split(/:|\s[-–—]\s|[–—]/)[0] ?? title;

  const stem = lead
    .normalize('NFKD')
    // Combining marks, so `Amelie` spelled either way is one franchise, not two.
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/^(?:the|a|an)\s+/, '');

  // `Part II` loses the whole marker. Losing only the `II` would leave `part` behind
  // to group every numbered sequel in the catalogue under one franchise.
  const key = stem.replace(NUMBERED_PART, '').trim();

  // A one-character stem is not an identity — it is a title the rules ate.
  return key.length >= 2 ? key : null;
}

// ---------------------------------------------------------------------------
// Taste
// ---------------------------------------------------------------------------

export type RankedSignal = {
  /** 0–10, the viewer's own derived score. */
  score: number;
  genres: readonly string[];
  language: string | null;
  /**
   * This observation's share of its title's influence, 0–1; absent means 1 (TV show &
   * season ranking, 2026-11-14). The rows of one series (its ranked seasons and its own
   * show ranking) share one unit between them, so a show is not overweighted because many
   * of its seasons are ranked. Every observation is kept; only their collective pull is
   * bounded. A show's row is its own signal, never treated as a season.
   */
  weight?: number;
};

/**
 * Genre and language affinity from the viewer's own rankings.
 *
 * Weighted by score, so a film they loved says more about them than one they merely
 * finished — and normalised by the strongest signal, so the numbers mean "relative to
 * your own taste" rather than "relative to how much you have ranked". A user with
 * forty rankings and a user with six both get affinities on 0–1.
 *
 * Nothing is subtracted. A low-scored title contributes a *small* positive weight to
 * its genres rather than a negative one: with a handful of rankings, negative
 * affinity is one bad night out from excluding a genre entirely, and the recovery
 * from that is invisible to the user.
 */
export function tasteFrom(ranked: readonly RankedSignal[]): Taste {
  const genres = new Map<string, number>();
  const languages = new Map<string, number>();

  for (const entry of ranked) {
    // 0.1–1.0. Never zero: a title the viewer bothered to rank is evidence about
    // them even when the verdict was low.
    const weight = Math.max(0.1, Math.min(1, entry.score / 10)) * (entry.weight ?? 1);
    for (const genre of entry.genres) {
      genres.set(genre, (genres.get(genre) ?? 0) + weight);
    }
    if (entry.language) {
      languages.set(entry.language, (languages.get(entry.language) ?? 0) + weight);
    }
  }

  return {
    genres: normalise(genres),
    languages: normalise(languages),
    sampleSize: ranked.length,
  };
}

function normalise(counts: Map<string, number>): Map<string, number> {
  const max = Math.max(0, ...counts.values());
  if (max === 0) return new Map();
  return new Map([...counts].map(([key, value]) => [key, value / max]));
}

// ---------------------------------------------------------------------------
// Scoring
// ---------------------------------------------------------------------------

export type AnchorHit = {
  mediaItemId: string;
  title: string;
  /** 1-based place in that anchor's similar list — "the 3rd thing TMDB associates". */
  position: number;
  contribution: number;
};

export type Explanation = {
  /** 0–1. */
  total: number;
  anchors: AnchorHit[];
  genre: { genre: string; affinity: number } | null;
  language: { code: string; affinity: number } | null;
  /** 0–1, the bounded popularity prior. */
  popularity: number;
  /** Which signal actually carried it. Drives the sentence and the debug view. */
  lead: 'anchors' | 'genre' | 'language' | 'era' | 'collaborative' | 'popular';
  /** Engine V2 only: the candidate's decade and the reader's era affinity for it. */
  era?: { decade: number; affinity: number } | null;
  /** Engine V2 hybrid only: the neighbours' aggregate, when it contributed. */
  collaborative?: Collaborative | null;
  /** The `ENGINES` version that scored it. Absent on V1, which predates the field. */
  engine?: string;
};

export type Scored = Candidate & { explanation: Explanation };

/** Decay down an anchor's similar list. The fourth suggestion is worth half the first. */
const positionWeight = (index: number) => 1 / (1 + index / 4);

/**
 * One candidate against one viewer.
 *
 * The anchor term saturates rather than summing without bound: `x / (1 + x)` maps any
 * amount of agreement into 0–1, so a title that appears in six anchors' lists scores
 * above one that appears in two without being six times better. Unbounded sums are
 * how a recommender ends up with twenty titles from one franchise — the decision's
 * "twenty sequels because of one rating" failure, arrived at by arithmetic rather
 * than by intent.
 */
export function scoreCandidate(candidate: Candidate, anchors: readonly Anchor[], taste: Taste): Scored {
  const hits: AnchorHit[] = [];

  for (const anchor of anchors) {
    const index = anchor.similarIds.indexOf(candidate.mediaItemId);
    if (index < 0) continue;
    const contribution = (anchor.score / 10) * positionWeight(index);
    hits.push({
      mediaItemId: anchor.mediaItemId,
      title: anchor.title,
      position: index + 1,
      contribution,
    });
  }

  hits.sort((a, b) => b.contribution - a.contribution);

  const raw = hits.reduce((total, hit) => total + hit.contribution, 0);
  // Breadth over depth: two anchors agreeing is a stronger claim than one anchor
  // ranking it first, so distinct anchors add a little beyond their own weight.
  const breadth = 1 + 0.25 * Math.min(3, Math.max(0, hits.length - 1));
  const anchorSignal = saturate(raw * breadth);

  // The strongest genre match, not the average across the candidate's labels. A film
  // is recommended for what it is; averaging punishes a horror comedy for being
  // partly a comedy, which is not a judgement anybody made.
  let genre: Explanation['genre'] = null;
  for (const name of candidate.genres) {
    const affinity = taste.genres.get(name) ?? 0;
    if (affinity > (genre?.affinity ?? 0)) genre = { genre: name, affinity };
  }

  const languageAffinity = candidate.language ? (taste.languages.get(candidate.language) ?? 0) : 0;
  const language = candidate.language && languageAffinity > 0
    ? { code: candidate.language, affinity: languageAffinity }
    : null;

  const popularity = popularityPrior(candidate.popularity);

  const total =
    WEIGHTS.anchor * anchorSignal +
    WEIGHTS.genre * (genre?.affinity ?? 0) +
    WEIGHTS.language * languageAffinity +
    WEIGHTS.popularity * popularity;

  return {
    ...candidate,
    explanation: {
      total,
      anchors: hits,
      genre,
      language,
      popularity,
      lead: leadOf({
        anchor: WEIGHTS.anchor * anchorSignal,
        genre: WEIGHTS.genre * (genre?.affinity ?? 0),
        language: WEIGHTS.language * languageAffinity,
        popularity: WEIGHTS.popularity * popularity,
      }),
    },
  };
}

const saturate = (value: number) => value / (1 + value);

function popularityPrior(popularity: number | null): number {
  if (!popularity || popularity <= 0) return 0;
  return Math.min(1, Math.log10(1 + popularity) / Math.log10(1 + POPULARITY_CEILING));
}

/**
 * Which term contributed most, after weighting.
 *
 * This is what the sentence is allowed to say. Deriving it from the weighted terms
 * rather than choosing it by hand is what keeps the explanation honest: a title whose
 * score came from popularity cannot be described as "because you loved X", because
 * the arithmetic says otherwise.
 */
function leadOf(terms: {
  anchor: number;
  genre: number;
  language: number;
  popularity: number;
}): Explanation['lead'] {
  const ordered: [Explanation['lead'], number][] = [
    ['anchors', terms.anchor],
    ['genre', terms.genre],
    ['language', terms.language],
    ['popular', terms.popularity],
  ];
  ordered.sort((a, b) => b[1] - a[1]);
  const [lead, value] = ordered[0]!;
  // Everything at zero — no anchors, no taste, no popularity — is the cold-start
  // case, and calling it 'popular' is at least true of the source it came from.
  return value > 0 ? lead : 'popular';
}

// ---------------------------------------------------------------------------
// Engine V2 (founder spec 2026-11-10, A1)
// ---------------------------------------------------------------------------

/**
 * Which scorer a slate is built with. Chosen per reader by the server
 * (`recommendation_engine`), defaulting to `v1`; an unrecognised value is `v1`, so a
 * client that predates an engine never guesses at it.
 */
export type EngineId = 'v1' | 'v2_metadata' | 'v2_hybrid' | 'v2_metadata_social';

export type EngineWeights = {
  anchor: number;
  genre: number;
  language: number;
  era: number;
  popularity: number;
  collaborative: number;
};

/**
 * Every engine's weights, versioned, in one place.
 *
 * **`v2_metadata` changes one thing in the mix: it adds era.** The four V1 terms keep
 * V1's proportions exactly (each × 0.93, rounded to the hundredth) and era takes the
 * remaining 0.07. What V2 changes is what the terms *mean* — `profile.ts` replaces V1's
 * volume-normalised, always-positive affinities with saturating, signed ones — and where
 * candidates come from (language-aware anchors and the catalogue source). Keeping the
 * proportions fixed is deliberate: the evaluation in `docs/architecture/recommendations-v2.md`
 * can then attribute a difference to a definition or a source rather than to a re-weight.
 *
 * Era is small on purpose. The 2026-09-13 held-out evaluation on production rankings
 * (seven raters; `docs/product/recommendations.md` §11.1) found a plain decade term
 * *lowered* film ordering. V2's era term is a different feature — preference relative to
 * exposure, neutral without evidence — but nothing real has shown it helps yet, so it is
 * given the least room that still lets it break near-ties.
 */
export const ENGINES: Record<EngineId, { version: string; weights: EngineWeights }> = {
  v1: { version: CONFIG_VERSION, weights: { ...WEIGHTS, era: 0, collaborative: 0 } },
  v2_metadata: {
    // 2026-11-11: a disliked genre lowers a multi-genre title (independent review).
    version: 'foryou-v2-metadata-2026-11-11',
    weights: { anchor: 0.56, genre: 0.17, language: 0.11, era: 0.07, popularity: 0.09, collaborative: 0 },
  },
  /**
   * `v2_metadata` × 0.85, rounded, plus collaborative evidence at 0.15 — the same "add one
   * thing at a time" rule. 0.15 is a starting hypothesis, not a measured optimum: A3's
   * sensitivity sweep reports how ordering moves across 0.05–0.35 on synthetic readers.
   */
  v2_hybrid: {
    // 2026-11-11: A1's genre rule, and neighbours' dislikes lower a title (review).
    version: 'foryou-v2-hybrid-2026-11-11',
    weights: { anchor: 0.48, genre: 0.14, language: 0.09, era: 0.06, popularity: 0.08, collaborative: 0.15 },
  },
  /**
   * **Prototype (rec/v2-reconcile, 2026-11-13), allowlist-only on the server.** `v2_metadata`
   * exactly — same weights, profile, anchors, catalogue fill and scorer — plus V1's
   * follow-graph candidate source on the **Films** wall only (`SOCIAL_SOURCE`). The real
   * replay found V2's Films pool recall well below V1's while its TV wall improved; this
   * engine tests whether the films loss is the dropped source, without touching TV.
   *
   * Following still adds nothing to any title's *score*: social ids only join the pool, and
   * the V2 scorer decides on the reader's own evidence. Whether that reading of "following
   * alone has no effect" is acceptable is a founder decision, which is why this is separate.
   */
  v2_metadata_social: {
    version: 'foryou-v2-metadata-social-2026-11-13-prototype',
    weights: { anchor: 0.56, genre: 0.17, language: 0.11, era: 0.07, popularity: 0.09, collaborative: 0 },
  },
};

/**
 * Which walls ask `social_candidates` (what the accounts the reader follows loved), by engine.
 *
 * V1 asks on both walls. V2 metadata and hybrid never ask: following is not evidence about
 * taste. The `v2_metadata_social` prototype asks on the Films wall only, so its TV wall is
 * `v2_metadata`'s exactly.
 */
export const SOCIAL_SOURCE: Record<EngineId, readonly ('movies' | 'tv')[]> = {
  v1: ['movies', 'tv'],
  v2_metadata: [],
  v2_hybrid: [],
  v2_metadata_social: ['movies'],
};

export const asksSocial = (engine: EngineId, medium: 'movies' | 'tv') =>
  SOCIAL_SOURCE[engine].includes(medium);

/**
 * The neighbours' support at which the collaborative term is full strength: a cohort whose
 * shrunk mean valence is +0.5, i.e. well-matched people who on average scored it about 7.5.
 */
export const COLLABORATIVE_FULL = 0.5;

/** Under this many endorsers, collaborative evidence scores but is never named as the reason. */
export const COLLABORATIVE_NAMED_AT = 3;

export function engineFrom(value: unknown): EngineId {
  // Own keys only: `'toString' in ENGINES` is true.
  return typeof value === 'string' && Object.hasOwn(ENGINES, value) ? (value as EngineId) : 'v1';
}

/**
 * One candidate against one reader, under a V2 engine.
 *
 * The anchor term and the popularity prior are V1's, unchanged. Genre, language and era
 * come from the behavioural profile, each defaulting to its neutral value when the reader
 * has no evidence — so an unfamiliar language or decade is never scored as a rejection.
 *
 * `lead` is computed from each term's **excess over neutral**, not its raw value: a title
 * in a language the reader has never touched still collects the neutral language term, and
 * that must never become "More from Japanese".
 */
export function scoreCandidateV2(
  candidate: Candidate,
  anchors: readonly Anchor[],
  profile: Profile,
  engine: { version: string; weights: EngineWeights },
): Scored {
  const { weights } = engine;
  const v1 = scoreCandidate(candidate, anchors, EMPTY_TASTE);
  const hits = v1.explanation.anchors;
  const raw = hits.reduce((total, hit) => total + hit.contribution, 0);
  const breadth = 1 + 0.25 * Math.min(3, Math.max(0, hits.length - 1));
  const anchorSignal = saturate(raw * breadth);

  // The best genre carries interest, as in V1; the worst genre's distance *below* neutral
  // is taken off it, one for one. Without the second half a disliked genre would count
  // only on titles where every genre is disliked — a Horror-Thriller would score exactly
  // like a Western for a reader who keeps putting horror in Not for me (independent
  // review, 2026-11-11). A title is never excluded by it: the term bottoms out at zero.
  let genre: Explanation['genre'] = null;
  let worst: number = NEUTRAL.genre;
  for (const name of candidate.genres) {
    const affinity = genreAffinity(profile, name);
    if (affinity > (genre?.affinity ?? -1)) genre = { genre: name, affinity };
    if (affinity < worst) worst = affinity;
  }
  const genreValue = Math.max(0, (genre?.affinity ?? NEUTRAL.genre) - (NEUTRAL.genre - worst));

  const languageValue = languageAffinity(profile, candidate.language);
  const kind = candidate.kind === 'movie' ? 'movie' : 'series';
  const eraValue = eraAffinity(profile, kind, candidate.year);
  const decade = decadeOf(candidate.year);
  const popularity = v1.explanation.popularity;
  const collaborative = weights.collaborative > 0 ? (candidate.collaborative ?? null) : null;
  // Signed: a title the reader's taste neighbours disliked is scored down, by the same
  // scale a liked one is scored up (independent review, 2026-11-11). It only ever applies
  // to a title already in the pool — disputed titles are never a source.
  const collaborativeValue = collaborative
    ? Math.min(1, Math.max(-1, collaborative.support / COLLABORATIVE_FULL))
    : 0;

  const total =
    weights.anchor * anchorSignal +
    weights.genre * genreValue +
    weights.language * languageValue +
    weights.era * eraValue +
    weights.popularity * popularity +
    weights.collaborative * collaborativeValue;

  const excess = {
    anchor: weights.anchor * anchorSignal,
    genre: weights.genre * Math.max(0, genreValue - NEUTRAL.genre),
    language: weights.language * Math.max(0, languageValue - NEUTRAL.language),
    era: weights.era * Math.max(0, eraValue - NEUTRAL.era),
    popularity: weights.popularity * popularity,
    collaborative: weights.collaborative * Math.max(0, collaborativeValue),
  };
  const ordered: [Explanation['lead'], number][] = [
    ['anchors', excess.anchor],
    ['genre', excess.genre],
    ['language', excess.language],
    ['era', excess.era],
    ['collaborative', excess.collaborative],
    ['popular', excess.popularity],
  ];
  ordered.sort((a, b) => b[1] - a[1]);
  const [lead, value] = ordered[0]!;

  return {
    ...candidate,
    explanation: {
      total,
      anchors: hits,
      genre: genre && genre.affinity > NEUTRAL.genre ? genre : null,
      language:
        candidate.language && languageValue > NEUTRAL.language
          ? { code: candidate.language, affinity: languageValue }
          : null,
      era: decade != null && eraValue > NEUTRAL.era ? { decade, affinity: eraValue } : null,
      collaborative: collaborativeValue > 0 ? collaborative : null,
      popularity,
      lead: value > 0 ? lead : 'popular',
      engine: engine.version,
    },
  };
}

const EMPTY_TASTE: Taste = { genres: new Map(), languages: new Map(), sampleSize: 0 };

// ---------------------------------------------------------------------------
// Diversity
// ---------------------------------------------------------------------------

/**
 * Greedy selection under three hard constraints, in score order.
 *
 * Greedy rather than an optimiser, for the reason `recommendations.md` §4 gives: when
 * a slate looks wrong you can replay the selection and see which constraint rejected
 * which title, which is not true of a solver.
 *
 * **A rejected title is dropped, and the slate may come back short.** That is the
 * whole of it, and it took three passes to get back to. The version before this one
 * readmitted rejected titles under relaxed ceilings and then under none at all, so
 * that the wall was always full — and the effect was that "no anchor above 20% of the
 * wall" was a claim the code could break and the tests happened not to catch. A cap
 * that yields when it is inconvenient is not a cap.
 *
 * ### The three ceilings, and which failure each one is for
 *
 * | Ceiling | The wall it prevents |
 * |---|---|
 * | Anchor, over **every** attribution | one favourite deciding the wall |
 * | Franchise | one series' sequels filling the wall |
 * | Primary genre | one genre filling the wall |
 *
 * The anchor ceiling counts a candidate against every anchor in `explanation.anchors`,
 * not against `anchors[0]` alone. Review 08f's open finding was that the lead-only
 * count bounded how often a favourite could be *named* and left its total influence
 * unbounded — a title carried mostly by A but attributed to B first spent B's quota
 * and none of A's. So a candidate that two anchors both point at spends a slot of
 * each, and the guarantee is the one the founder decision actually asks for: **no
 * single ranked title lies behind more than four of the twenty, by any route this
 * module can see.**
 *
 * That is strictly stronger and it is not free. A candidate whose second anchor is
 * full is dropped even though its lead has room, so a wall built from six anchors that
 * all point at the same titles is shorter than one built from six that disagree.
 * Which is the right shape: agreement between anchors is exactly the overfitting the
 * cap is for, and a short honest wall beats twenty rows of one taste reflected back.
 *
 * The franchise ceiling is `recommendations.md` §4's "≤ 2 per 20", implemented against
 * the title-derived proxy `franchiseKey` documents. Two, not zero: the decision says
 * to avoid a wall of sequels, not to ban the sequel of a film somebody loved, and a
 * viewer who adored the first two Dune films should still be shown the third.
 *
 * The cost throughout is a short wall for a viewer whose candidate pool is genuinely
 * narrow. In practice that is rare: the trending fallback supplies twenty candidates
 * with no anchor at all, and a candidate no anchor points at spends no anchor's quota.
 */
export function diversify(
  scored: readonly Scored[],
  limit: number = SLATE_SIZE,
  /** See {@link explore}. Zero — the default — is the old strict score order. */
  seed: number = 0,
  /**
   * What this session has already put in front of the reader.
   *
   * Omitted — the default — is exactly the behaviour every caller had before rotation
   * existed: a perturbed order over the same bounded pool, with no opinion about which
   * titles were on screen a moment ago. The initial slate of a session passes an empty
   * exposure and gets the same wall it always did.
   */
  exposure?: Exposure,
): Scored[] {
  const byScore =
    seed === 0
      ? [...scored].sort((a, b) => b.explanation.total - a.explanation.total)
      : explore(scored, limit, seed, exposure);

  const perGenre = new Map<string, number>();
  const perAnchor = new Map<string, number>();
  const perFranchise = new Map<string, number>();
  const chosen: Scored[] = [];

  const atCeiling = (counts: Map<string, number>, key: string, ceiling: number) =>
    (counts.get(key) ?? 0) >= ceiling;
  const spend = (counts: Map<string, number>, key: string) =>
    counts.set(key, (counts.get(key) ?? 0) + 1);

  /** One greedy pass. A candidate that would break any ceiling is dropped. */
  const pass = (
    pool: readonly Scored[],
    genreCeiling: number,
    anchorCeiling: number,
    franchiseCeiling: number,
  ) => {
    for (const candidate of pool) {
      if (chosen.length >= limit) return;

      // The primary genre is TMDB's first, which is the one the provider considers
      // definitive. Counting every genre would make a three-genre film use up three
      // slots' worth of the ceiling and effectively ban broad titles.
      const primary = candidate.genres[0] ?? null;
      const franchise = franchiseKey(candidate.title);
      // Every anchor that points at this title, not merely the loudest one.
      const attributed = candidate.explanation.anchors.map((hit) => hit.mediaItemId);

      if (primary != null && atCeiling(perGenre, primary, genreCeiling)) continue;
      if (franchise != null && atCeiling(perFranchise, franchise, franchiseCeiling)) continue;
      if (attributed.some((id) => atCeiling(perAnchor, id, anchorCeiling))) continue;

      if (primary != null) spend(perGenre, primary);
      if (franchise != null) spend(perFranchise, franchise);
      for (const id of attributed) spend(perAnchor, id);
      chosen.push(candidate);
    }
  };

  // One pass, and the ceilings are hard.
  //
  // There were three: strict, then relaxed by half, then unrestricted to fill any
  // shortfall. Independent review killed it, correctly. A relaxed ceiling of six per
  // anchor on a wall of twenty is thirty per cent, and the documentation, the report
  // and the tests all said twenty — the synthetic fixtures simply never reached the
  // boundary, so the assertions passed while production could violate them. A cap
  // that yields when it is inconvenient is not a cap, and a claim the code can break
  // is worse than a weaker claim it cannot.
  pass(byScore, maxPerGenre(limit), maxPerAnchor(), maxPerFranchise());

  return chosen;
}

/**
 * A wall that grows as the reader scrolls, one diversified page at a time.
 *
 * ---------------------------------------------------------------------------
 * WHY NOT SIMPLY RAISE `limit`
 *
 * The obvious way to show forty titles is `diversify(pool, 40)`, and it is wrong in a way
 * that is invisible until somebody scrolls. Two of the three ceilings are absolute counts
 * but the genre one is a *share* of the limit — `maxPerGenre(20)` is 8 and
 * `maxPerGenre(40)` is 16 — and `explore`'s sampling pool is `limit × 3`. So the greedy
 * pass makes different choices from the very first slot, and the wall the reader was
 * looking at **reshuffles underneath them** the moment it grows. Every "load more" would
 * be a small earthquake in the part they had already read.
 *
 * Paging fixes that by construction. Each page is a full `diversify` over what is left
 * after the pages before it, at the page's own limit, so:
 *
 *   **the prefix never moves.** Page one is computed identically whether the reader ever
 *   scrolls or not; page two cannot reach back into it.
 *
 *   **the diversity contract holds per screenful, which is the honest reading of it
 *   anyway.** "At most eight of one genre" means at most eight in the twenty being
 *   looked at, not eight in an ever-growing list where the ceiling relaxes the further
 *   you scroll. A forty-item wall under `maxPerGenre(40)` may legitimately be sixteen
 *   thrillers; under paging it is at most eight in each half.
 *
 * The seed and the exposure are the same for every page, so the *relative* ordering
 * rationale — rotation, the exploration draw — is one decision applied consistently
 * rather than re-rolled per page.
 *
 * Returns fewer than `pages × pageSize` when the pool runs out, which is what the screen
 * reads as "there is no more" rather than being told separately.
 */
export function diversifyPaged(
  scored: readonly Scored[],
  pageSize: number,
  pages: number,
  seed: number = 0,
  exposure?: Exposure,
): Scored[] {
  const out: Scored[] = [];
  const taken = new Set<string>();

  for (let page = 0; page < Math.max(1, pages); page += 1) {
    const remaining = scored.filter((candidate) => !taken.has(candidate.mediaItemId));
    if (remaining.length === 0) break;

    const next = diversify(remaining, pageSize, seed, exposure);
    // A page that yields nothing means every remaining candidate is blocked by a
    // ceiling it cannot get past, which on a fresh page's fresh counters cannot happen
    // — but breaking here is what guarantees the loop terminates rather than trusting
    // that it does.
    if (next.length === 0) break;

    for (const candidate of next) {
      taken.add(candidate.mediaItemId);
      out.push(candidate);
    }
  }

  return out;
}

// ---------------------------------------------------------------------------
// Freshness: the same relevance, presented differently
// ---------------------------------------------------------------------------

/**
 * How many candidates deep the exploration pool goes, as a multiple of the wall.
 *
 * Three, so a wall of twenty is *sampled* from the best sixty.
 *
 * **This bound is where the relevance guarantee lives, and independent review 29 found
 * the guarantee had been written one word too strong.** It said nothing outside the pool
 * could be drawn. What is true is narrower and is the thing that actually matters:
 * **sampling cannot promote a title from outside the pool.** The greedy pass in
 * {@link diversify} still walks the tail in strict score order afterwards, so a
 * sufficiently constrained wall — one where the genre, franchise and anchor ceilings
 * reject most of the top sixty — can reach position 61 and beyond.
 *
 * That is not a freshness defect: **`diversify` has always been one greedy pass over
 * every scored candidate**, the ceilings are hard, and when they reject the head the
 * wall has always been filled from further down. Reaching the tail is a property of the
 * candidates and the caps, not of the seed.
 *
 * **What seeding does change is which titles get chosen, and how many**, which took
 * three review rounds to state correctly. The ceilings intersect and are spent in the
 * order they are met, so a different arrangement of the pool leaves different quota for
 * everything behind it.
 *
 * **There is exactly one guarantee, and it is the ordering one:**
 *
 *   > No draw promotes a title from outside the pool. Every pool member precedes every
 *   > tail member, for every seed.
 *
 * **Three** things that were claimed here and are **false**, each found by its own round:
 *
 *   - *the same titles are chosen* — 29b. Order spends the quotas, so the set moves.
 *   - *the wall never gets shorter* — 29c, with a counterexample this file now carries
 *     as a test: six candidates over two genres and two franchises at `limit: 5` give a
 *     wall of four in strict order and **three** under seed 76.
 *   - *the tail is reached under identical conditions* — 29c. Which pool members are
 *     rejected depends on the order they are met in, so how far down the wall has to
 *     reach depends on it too.
 *
 * The shortening is a real cost and is accepted rather than papered over. **It needs the
 * ceilings to be near-binding, not a pool that cannot fill the wall** — 29d disproved
 * that weaker excuse with a seven-candidate set that *does* fill a wall of five in
 * strict order and returns four under seed 76, in about 2% of seeds. That case is a
 * test too.
 *
 * What can be said, and is asserted rather than asserted-about: **on the five pool shapes
 * the suite tests, the length does not move.** `rank.test.ts` runs 60 and 200 candidates
 * over eighteen genres, a five-genre wall, a franchise-heavy wall, and 25 candidates for
 * a wall of 20, across 200 seeds each, and the wall is twenty every time. Five fixtures
 * are five fixtures rather than a proof about every pool, which is the strength 29e
 * asked for; the measurement lives in the suite at all because 29d could not reproduce
 * it from prose.
 *
 * Topping the wall back up would mean relaxing a ceiling, and a previous round killed
 * exactly that: a cap that yields when it is inconvenient is not a cap. Truncating the
 * input to the pool was also considered and rejected — it shortens the wall *more*, and
 * unconditionally.
 *
 * All four propositions are asserted in `rank.test.ts`, `what the exploration pool
 * bounds` — **including the two that are false**, so no later round can restore them. A
 * claim about relevance that no test exercises is how this came to be overstated twice.
 */
/**
 * What the session has already shown, as this module needs to read it.
 *
 * Structurally identical to `session-seed.ts`'s `Arrangement` minus the seed, and
 * declared here rather than imported from there because this module is pure: it takes
 * exposure as an argument and holds none of it. A test hands it two collections; the app
 * hands it the session's.
 */
export type Exposure = {
  /** On the wall the reader is looking at right now. */
  current: ReadonlySet<string>;
  /** How many arrangements this session have contained each title. */
  seen: ReadonlyMap<string, number>;
};

/**
 * How many presentations deep the staleness ordering goes before it flattens.
 *
 * Mirrors `EXPOSURE_TIERS` in `session-seed.ts`, which is where the counting happens and
 * which caps what it stores at the same number, so a larger value can never arrive here.
 * Held separately rather than imported to keep this module free of session state, and
 * exported only so `rotation.test.ts` can assert the two agree — a duplicated constant is
 * safe only when something fails the moment the copies drift.
 */
export const EXPOSURE_TIERS = 3;

/**
 * How many of the wall's strongest titles survive an explicit Refresh.
 *
 * **Two, and this is the number that makes Refresh a product rather than a reset.** The
 * founder's brief asks for roughly 65–80% of the first visible nine to change, and
 * explicitly permits keeping "1–2 particularly high-confidence anchor recommendations".
 * Two anchors out of nine visible is 78% turnover, which is the middle of that band.
 *
 * Zero would be simpler and is wrong: it would mean the single best thing the engine has
 * for this reader disappears the moment they ask to see something else, and the founder's
 * first constraint is that relevance stays primary. Refresh means "show me more of what I
 * have not seen", not "throw away the best answer you have".
 *
 * The exemption is by *rank in the whole pool*, not by "was on the wall". A title only
 * survives if it is genuinely one of the two strongest candidates that exist for this
 * reader — so a wall whose head is weak keeps nothing and rotates completely, which is
 * the right behaviour when there is no high-confidence recommendation to protect.
 */
const REFRESH_ANCHORS = 2;

const FRESHNESS_POOL_MULTIPLE = 3;

/**
 * How hard the sampling pushes, as a fraction of the pool's own score spread.
 *
 * Relative rather than absolute, because a slate's scores are 0–1 but a real pool
 * occupies a small band inside that — an anchored wall runs about 0.33 down to 0.02, a
 * popularity-only one about 0.11 down to 0.07. A fixed jitter would be a total reshuffle
 * of the second and invisible on the first.
 *
 * **0.12 was measured against the real scorer rather than chosen.** Across 3,000 seeds
 * on a sixty-candidate pool, by how many anchors the reader has.
 *
 * **This table is a one-off calibration run and the suite does not reproduce it** —
 * review 29e was right to say so, and it is recorded here as the reason for the number
 * rather than as a maintained result. What the suite *does* hold, over 300 seeds in
 * `still leads with the best title when there genuinely is a best title`, are exactly
 * two bounds: the single best candidate leads **more than a third** of visits
 * (`> 100/300`), and a title from outside the top ten leads **less than a tenth**
 * (`< 30/300`). Those are the literal assertions — 29f caught this note saying "well
 * over" and "well under", which the numbers do not support — and they are deliberately
 * loose so a scorer tweak reports rather than flakes. The "roughly six hundred distinct
 * top-sixes" figure below is from the calibration run alone and nothing reproduces it.
 * Re-run the calibration before changing the constant; do not trust the table to have
 * aged.
 *
 * | temp | 1 anchor: lead in top 10 | 3 anchors | 6 anchors | lead outside top 20 | distinct top sixes |
 * |---|---|---|---|---|---|
 * | 0.10 | 100% | 98% | 82% | 0% | 307 |
 * | **0.12** | **99%** | **95%** | **78%** | **≤1%** | **604** |
 * | 0.15 | 96% | 92% | 73% | 3% | 1,209 |
 * | 0.20 | 86% | 85% | 67% | 11% | 2,299 |
 *
 * 0.25 was the first draft, measured against a hand-built pool with a steeper head than
 * this scorer produces, and it was far too hot — at 0.20 a title the reader's own
 * favourites point at is already buried outside the top twenty on a tenth of visits.
 * At 0.12 that is at most one visit in a hundred, and six hundred distinct top-sixes is
 * more variety than anybody refreshing a few times a session can exhaust.
 *
 * The founder's constraint is the binding one here: relevance stays primary, and
 * novelty does not get to cost it. Where the two traded off, this took relevance.
 *
 * On a **popularity-only** pool the same setting behaves close to uniform sampling
 * inside the pool, and that is correct rather than a defect: those scores differ by a
 * few thousandths, so no title is distinctly the best one and the honest answer is that
 * any of the sixty most popular could lead. Sampling proportional to score gives exactly
 * that — a clear favourite usually wins, and where there is no clear favourite there is
 * no favourite to protect.
 */
const FRESHNESS_TEMPERATURE = 0.12;

/**
 * A stable number in (0, 1) from a seed and an id.
 *
 * Deterministic on purpose: the same seed and the same candidate always give the same
 * draw, which is what makes a visit *stable*. A `Math.random()` per render would reshuffle
 * the wall on every re-render — the exact thing the brief forbids — and would be
 * untestable besides.
 *
 * FNV-1a with an avalanche finaliser. Not a security hash and nothing here needs one;
 * the finaliser is there because raw FNV leaves ids differing by one character sorted
 * next to each other, which would make the "reordering" a rotation of the same list.
 */
export function unitRandom(seed: number, key: string): number {
  let hash = (0x811c9dc5 ^ (seed >>> 0)) >>> 0;
  for (let index = 0; index < key.length; index += 1) {
    hash ^= key.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  hash ^= hash >>> 16;
  hash = Math.imul(hash, 0x7feb352d);
  hash ^= hash >>> 15;
  hash = Math.imul(hash, 0x846ca68b);
  hash ^= hash >>> 16;
  // Strictly inside the open interval: the Gumbel transform below is undefined at both
  // ends, and `hash >>> 0` can be exactly 0.
  return ((hash >>> 0) + 0.5) / 0x100000000;
}

/**
 * Score order, softened — the ordering an explicit Refresh produces.
 *
 * The founder's report was that For You showed essentially the same titles every visit,
 * and the audit agreed: `buildSlate` is a pure function of rankings and the provider
 * cache, so with neither changing it returned the same twenty in the same order for as
 * long as the account existed. Nothing was stale; there was simply only ever one answer.
 *
 * This is the standard re-ranking answer to that, and it is deliberately the *smallest*
 * one: **perturbed top-k over a bounded pool**, sometimes called Gumbel top-k, which is
 * weighted sampling without replacement expressed as a sort. Adding a Gumbel draw to a
 * score and taking the best is equivalent to sampling proportionally to the exponential
 * of that score — so a stronger title is genuinely more likely to lead, rather than
 * every title being equally likely as a shuffle would have it.
 *
 * Three properties, and each is one of the founder's constraints:
 *
 *   **Relevance stays primary.** Sampling happens only inside the top
 *   {@link FRESHNESS_POOL_MULTIPLE}× `limit` by score, so **no draw can promote a title
 *   from below the pool**. Everything below it keeps its strict score order and stays
 *   behind every pool title. That is the guarantee — and it is *not* a promise that the
 *   same titles are chosen, because the ceilings are spent in the order they are met.
 *   See {@link FRESHNESS_POOL_MULTIPLE} for what this bound does and does not promise.
 *
 *   **A visit is stable.** The seed is fixed for the session, so the same slate and the
 *   same seed give the same wall — on a re-render, after a bookmark, after a navigation.
 *   Only a new seed moves it.
 *
 *   **Refresh is not a shuffle.** Scores still decide; the draw only says how much a
 *   near-tie is allowed to matter.
 *
 * The three hard ceilings in {@link diversify} run over this order unchanged, so a
 * refreshed wall obeys the franchise, genre and anchor caps exactly as the strict one
 * does — the ordering is what varies, never the constraints.
 */
function explore(
  scored: readonly Scored[],
  limit: number,
  seed: number,
  exposure?: Exposure,
): Scored[] {
  const byScore = [...scored].sort((a, b) => b.explanation.total - a.explanation.total);

  const poolSize = Math.min(byScore.length, Math.max(limit, limit * FRESHNESS_POOL_MULTIPLE));
  const pool = byScore.slice(0, poolSize);
  const tail = byScore.slice(poolSize);

  const best = pool[0]?.explanation.total ?? 0;
  const worst = pool[pool.length - 1]?.explanation.total ?? 0;
  const spread = best - worst;

  // The titles a Refresh is allowed to keep: the strongest few in the *whole* pool, by
  // true score and before any draw. Taken here rather than inside `tierOf` so that
  // "high confidence" means one fixed thing per call and cannot depend on the order
  // candidates are visited in. Empty when there is no exposure to rotate against, which
  // is what makes the un-rotated path below byte-for-byte the old behaviour.
  const anchors = new Set(
    exposure
      ? pool
          .slice(0, REFRESH_ANCHORS)
          /**
           * **And the exemption expires** (founder, 2026-09-06).
           *
           * This was the defect behind the founder's *Jobs* and *Creed III*: two titles
           * recurring across weeks, and an external high-history reader reporting the
           * same. The exemption is by rank in the pool, the rank is a pure function of
           * the reader's own rankings, and a collection that is not changing produces
           * the same order every time — so the *same two titles* were exempt from every
           * penalty on every refresh, in every session, for as long as the reader's
           * taste held still. `refresh-diagnostic.test.ts` measured it: `c000` and
           * `c001` on five of five generations.
           *
           * Removing the exemption is the opposite failure — a wall that throws away
           * the best answer it has the first time somebody asks for something else. So
           * it expires instead: a title is protected until the reader has genuinely
           * seen it {@link EXPOSURE_TIERS} times, and after that it rotates like
           * anything else. Relevance stays primary for the first few looks, which is
           * what the exemption was for, and nothing is pinned for ever, which is what
           * it accidentally did.
           *
           * `seen` spans both halves of the penalty — this session's arrangement and
           * the durable impressions of previous ones (`mergeExposure`) — so a title
           * that filled the top slot across several launches loses its protection
           * without the reader having to refresh their way through it in one sitting.
           */
          .filter(
            (candidate) =>
              (exposure.seen.get(candidate.mediaItemId) ?? 0) < EXPOSURE_TIERS,
          )
          .map((candidate) => candidate.mediaItemId)
      : [],
  );

  /**
   * How stale a candidate is, lowest first. Zero is "not presented this session".
   *
   * The current wall is worse than anything merely seen earlier, and that single line is
   * what turns Refresh from a reordering into a change of *membership*: "show me
   * different recommendations" is, first of all, a statement about the posters that are
   * on screen at the moment it is pressed.
   */
  const tierOf = (candidate: Scored): number => {
    if (!exposure || anchors.has(candidate.mediaItemId)) return 0;
    if (exposure.current.has(candidate.mediaItemId)) return EXPOSURE_TIERS + 1;
    return Math.min(EXPOSURE_TIERS, exposure.seen.get(candidate.mediaItemId) ?? 0);
  };

  // Every candidate scored identically — a popularity-only wall where nothing is
  // popular, say. There is no near-tie to break, and before rotation existed the honest
  // answer was to leave the order alone. It still is *within* a tier; but whether a title
  // is already on screen is not a near-tie question, so the tiers still apply.
  const jitter = spread <= 0 ? 0 : FRESHNESS_TEMPERATURE * spread;
  if (jitter === 0 && !exposure) return byScore;

  const shuffled = pool
    .map((candidate) => {
      const uniform = unitRandom(seed, candidate.mediaItemId);
      // The Gumbel transform. Unbounded in principle, which is what lets an outsider
      // occasionally lead; bounded in practice by the pool it is drawn from.
      const gumbel = -Math.log(-Math.log(uniform));
      return {
        candidate,
        tier: tierOf(candidate),
        key: candidate.explanation.total + jitter * gumbel,
      };
    })
    // Tier first, then the perturbed score. A comparison rather than an arithmetic
    // penalty, on purpose: a penalty is a magnitude that has to be tuned against a score
    // spread nobody controls, and the review rounds spent tuning FRESHNESS_TEMPERATURE
    // are the evidence for how that goes. A tier cannot be too small to matter, and it
    // cannot be so large it reaches outside the pool — the pool bound is still where the
    // relevance guarantee lives, and nothing below is promoted into it.
    .sort((a, b) => a.tier - b.tier || b.key - a.key)
    .map((entry) => entry.candidate);

  return [...shuffled, ...tail];
}

// ---------------------------------------------------------------------------
// The whole pipeline
// ---------------------------------------------------------------------------

export type SlateInput = {
  candidates: readonly Candidate[];
  anchors: readonly Anchor[];
  taste: Taste;
  /** Everything already in the viewer's collection. Excluded outright. */
  exclude: ReadonlySet<string>;
  limit?: number;
  /**
   * Engine V2. Both or neither: with an engine other than `v1` and a profile, candidates
   * are scored by {@link scoreCandidateV2}; otherwise by V1, exactly as before.
   */
  engine?: EngineId;
  profile?: Profile;
};

/**
 * Eligibility, then scoring, then diversity — in that order, on purpose.
 *
 * Eligibility first is the ordering `recommendations.md` §2 insists on: a title that
 * can never be shown must not survive by scoring highly. Here that means the
 * viewer's own collection, which the decision says is excluded by default —
 * recommending someone a film they logged last week is the single fastest way to
 * make a slate look broken.
 *
 * A watchlisted title is *not* excluded. The decision is explicit that those stay and
 * are marked Saved: wanting to see something is not having seen it, and a wall that
 * hid everything you saved would quietly punish saving.
 */
export function buildSlate({
  candidates,
  anchors,
  taste,
  exclude,
  limit,
  seed,
  exposure,
  engine,
  profile,
}: SlateInput & { seed?: number; exposure?: Exposure }): Scored[] {
  return diversify(
    scoreSlate({ candidates, anchors, taste, exclude, engine, profile }),
    limit ?? SLATE_SIZE,
    seed,
    exposure,
  );
}

/**
 * Eligibility and scoring, stopping short of diversity.
 *
 * The two halves are split because they answer to different clocks. Everything here is
 * a function of the catalogue and the viewer's rankings, so it is what the query caches;
 * {@link diversify} is presentation, and For You re-runs it whenever the reader asks for
 * a fresh arrangement. Keeping them in one function meant a Refresh had to refetch the
 * candidates to reorder them, which is a network round trip to shuffle a list that was
 * already in memory.
 *
 * {@link buildSlate} remains the whole pipeline for every caller that wants one answer —
 * the quality report, and the tests that assert on the ceilings.
 */
export function scoreSlate({
  candidates,
  anchors,
  taste,
  exclude,
  engine = 'v1',
  profile,
}: SlateInput): Scored[] {
  const seen = new Set<string>();
  const eligible: Candidate[] = [];

  for (const candidate of candidates) {
    if (exclude.has(candidate.mediaItemId)) continue;
    // A candidate can arrive from several anchors and from the popularity fallback
    // at once. Scoring it twice would put the same poster on the wall twice.
    if (seen.has(candidate.mediaItemId)) continue;
    seen.add(candidate.mediaItemId);
    eligible.push(candidate);
  }

  // An anchor must never be recommended back to the person it came from. It is in
  // their collection, so `exclude` catches it — this is the second lock on a door
  // whose failure would be the most obviously stupid thing the feature could do.
  const anchorIds = new Set(anchors.map((anchor) => anchor.mediaItemId));

  const kept = eligible.filter((candidate) => !anchorIds.has(candidate.mediaItemId));
  if (engine !== 'v1' && profile) {
    const config = ENGINES[engine];
    return kept.map((candidate) => scoreCandidateV2(candidate, anchors, profile, config));
  }
  return kept.map((candidate) => scoreCandidate(candidate, anchors, taste));
}

// ---------------------------------------------------------------------------
// Saying why
// ---------------------------------------------------------------------------

/**
 * The sentence, derived from the structure rather than chosen alongside it.
 *
 * `lead` is whichever weighted term actually carried the score, so this cannot claim
 * "because you loved X" about a title that scored on popularity. Where the leading
 * signal has nothing quotable — a genre the viewer has barely ranked, a taste built
 * from two films — it falls back to the honest weaker claim rather than dressing the
 * title up. `recommendations.md` §5: a curated or content reason is never dressed as
 * social, and the same discipline applies one level down.
 */
export function headlineFor(
  explanation: Explanation,
  taste: Taste,
  languageLabel: (code: string) => string,
): string {
  if (explanation.lead === 'anchors' && explanation.anchors.length > 0) {
    const [first, second] = explanation.anchors;
    if (second && explanation.anchors.length >= 2) {
      return `Because you loved ${first!.title} and ${second.title}`;
    }
    return `Because you loved ${first!.title}`;
  }

  if (explanation.lead === 'genre' && explanation.genre && taste.sampleSize >= CONFIDENT_AT) {
    return `More ${explanation.genre.genre.toLowerCase()}, which you rank highly`;
  }

  if (explanation.lead === 'language' && explanation.language && taste.sampleSize >= CONFIDENT_AT) {
    return `More from ${languageLabel(explanation.language.code)}`;
  }

  if (explanation.lead === 'era' && explanation.era && taste.sampleSize >= CONFIDENT_AT) {
    return `More from the ${explanation.era.decade}s, which you rank highly`;
  }

  // Never a name, and never on fewer than three people: the sentence must not be a way to
  // learn what one particular account thought.
  if (
    explanation.lead === 'collaborative' &&
    explanation.collaborative &&
    explanation.collaborative.endorsers >= COLLABORATIVE_NAMED_AT &&
    taste.sampleSize >= CONFIDENT_AT
  ) {
    return 'Loved by people with taste like yours';
  }

  // Named for what it is. "Recommended for you" over a popularity ranking is exactly
  // the unfalsifiable label PRD §13 forbids.
  return 'Popular right now';
}
