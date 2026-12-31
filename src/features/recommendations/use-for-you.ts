import { useQuery } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef } from 'react';

import { bandSizes, scoreFor } from '@/features/collection/score';
import {
  useLoggedCollection,
  useRankedCollection,
  type LoggedEntry,
  type RankedEntry,
} from '@/features/collection/use-collection';
import {
  applyFilters,
  emptyFilters,
  isFiltered,
  type CollectionFilters,
  type CollectionItem,
} from '@/features/collection/filters';
import { useWatched } from '@/features/collection/use-watched';
import { productGenres } from '@/lib/media-metadata';
import { supabase } from '@/lib/supabase';
import { AdapterError, cacheSimilar } from '@/lib/tmdb-adapter';

import {
  SLATE_SIZE,
  asksSocial,
  scoreSlate,
  tasteFrom,
  type Anchor,
  type Candidate,
  type Collaborative,
  type EngineId,
  type Scored,
  type Taste,
} from './rank';
import { track } from '@/lib/analytics';

import {
  ANCHOR_BUDGET,
  MAX_FILLS_PER_SLATE,
  candidateIdsFrom,
  selectAnchors,
  seriesAlreadyMet,
  seriesUnitWeights,
  socialSeriesFrom,
  type LikedTitle,
} from './anchors';
import { noteImpressions } from './impressions';
import {
  ensureRecommendationLifecycle,
  noteSlateOnScreen,
  recommendationAnchorSeed,
  useRecommendationArrangement,
} from './session-seed';
import { coverageFill } from './coverage';
import { profileFrom, sourceDecades, sourceLanguages, type Profile, type ProfileEntry } from './profile';
import { useDismissedTitles } from './use-dismissed';
import { useRecommendationEngine } from './use-engine';
import { drawSlate } from './selection';
import { useRecommendationExposure } from './use-exposure';

/**
 * The data half of For You: anchors, candidates, and what to leave out.
 *
 * Three sources, in the order they matter:
 *
 *   1. **`media_cache` facet `similar`** for up to eight of the viewer's liked titles —
 *      the top two, genre coverage, then seeded rotation, cached lists first (`anchors.ts`). This
 *      is the personalised half and the only one that can produce "because you loved
 *      X". Filled by the adapter's `similar` action the first time an anchor is used
 *      and then cached for every user, so a popular anchor is free after the first
 *      person to rank it highly.
 *   2. **`social_candidates`**: titles the people the reader follows put in their top
 *      band, aggregated server-side. On TV they arrive as seasons and are rolled up to
 *      their shows.
 *   3. **`provider_list_cache` trending** as the popularity fallback — the week list, and
 *      on TV the day list beside it. Week first: the Feed's shelf is "what is happening
 *      now" and this is "what is worth watching", which is a slower question. It is also
 *      what makes a slate possible for somebody who has ranked nothing, and a wall drawn
 *      from it alone is still labelled "Popular right now" (`popularityOnlyFor`).
 *
 * **Engine V2** (`recommendation_engine`, off by default) changes the sources, not just
 * the scorer: anchors cover the reader's liked languages (`selectAnchors` `languages`),
 * `catalogue_candidates` fills any language or decade the lists under-supply
 * (`coverage.ts`), and `social_candidates` is not read at all — following somebody is not
 * evidence about taste, and under V2 it has no effect on the wall (founder spec
 * 2026-11-10, §2).
 *
 * The **`v2_hybrid`** engine adds `collaborative_candidates`: titles that taste-compatible
 * public accounts scored well, chosen and aggregated server-side, whether or not the reader
 * follows any of them. They arrive as ids with a support figure and an endorser count, take
 * the slot the social source had, and are scored like everything else.
 */

export type Medium = 'movies' | 'tv';

/**
 * A scored candidate, and nothing about the viewer's watchlist.
 *
 * **`saved` used to be on here and its removal is the founder's Preview bug.** The
 * bookmark on a For You poster is drawn from `useWatchlist` at the screen instead —
 * see the note on {@link useForYou} for why carrying it through the query made every
 * bookmark press reload the wall.
 */
export type ForYouItem = Scored;

/**
 * A candidate as the collection filter sheet sees it.
 *
 * The sheet was written for `CollectionItem` and its own header says the For You page
 * "is meant to reuse it rather than grow a second one". This is that reuse: a candidate
 * already carries the four facets the sheet filters on — genres, language, year and the
 * kind that decides anime — so the mapping is a widening rather than a translation.
 *
 * The three fields a candidate cannot have are null, and they are exactly the ones the
 * sheet is told not to offer here: nothing on a For You wall has been ranked, so there
 * is no bucket, no score and no watch date to filter by.
 */
export const asCollectionItem = (candidate: Candidate): CollectionItem => ({
  mediaItemId: candidate.mediaItemId,
  title: candidate.title,
  seriesTitle: null,
  kind: candidate.kind,
  year: candidate.year,
  posterPath: candidate.posterPath,
  genres: [...candidate.genres],
  language: candidate.language,
  runtimeMinutes: null,
  score: null,
  bucket: null,
  watchedOn: null,
  // These rows are candidates rather than collection members: nothing here has an
  // entry in user_media or watchlist, so there is no membership time to carry. The
  // filter model needs the field; the Recently-added axis is not offered over them.
  addedAt: null,
});

/**
 * What the query caches: the scoring, and nothing about how it is arranged.
 *
 * The split is the freshness fix. Which titles are good is a function of the reader's
 * rankings and the provider cache and has one right answer, so it is cached for half an
 * hour. *Which arrangement of them is on screen* is a function of the session seed, so
 * it is derived in `select` — which reads the cache and never touches the network.
 * Refresh therefore costs one sort, not a round trip.
 */
export type ForYouScoring = {
  /**
   * Every eligible candidate, scored, in no particular order.
   *
   * The whole set rather than the top twenty, because {@link ForYouSlate.items} is drawn
   * from a pool three times the wall's size and a Refresh has to be able to reach the
   * part of it that is not currently on screen.
   */
  scored: Scored[];
  /**
   * Every candidate considered, *before* the reader's filters.
   *
   * The filter sheet builds its options from this, so a wall filtered to Comedy still
   * offers Horror — the sheet's own rule is that the options describe the whole set
   * rather than what is currently on screen.
   */
  candidatePool: CollectionItem[];
  /** How many anchors actually had a cached list. Zero means no similarity anchor. */
  anchorsUsed: number;
  /**
   * True when no anchor resolved — a taste too thin to quote a title from.
   *
   * **Not** "popularity-only", which is what the first version of this comment said
   * (Codex review of #122, 2026-09-07): the pool also takes `socialCandidates`, so a
   * reader with no anchor can still be looking at titles the people they follow put in
   * their top band. Whether the wall genuinely came from the popularity fallback alone is
   * {@link ForYouSlate.popularityOnly}, derived in `select` from what is actually on it.
   */
  lowData: boolean;
  /**
   * The ids `social_candidates` contributed to the pool, so `select` can say whether any
   * of them made it onto the wall. Ids only; no person is ever attached to one.
   */
  socialIds: string[];
  /**
   * The affinity vector the slate was scored with.
   *
   * Returned so the screen can pass the *real* taste to `headlineFor` rather than a
   * stand-in. It was passing `{ sampleSize: 99 }`, which defeated the suppression
   * that stops a taste built from one ranking being asserted in words — the unit test
   * covered `headlineFor` and not its caller. Independent review found it.
   */
  taste: Taste;
  /** Which engine scored this slate. `v1` unless the server chose otherwise. */
  engine: EngineId;
  /** The ids the V2 catalogue source added. Empty under V1. Ids only, like `socialIds`. */
  catalogueIds: string[];
  /** The ids `collaborative_candidates` contributed. Empty unless the engine is `v2_hybrid`. */
  collaborativeIds: string[];
};

/**
 * What the screen reads: the scoring, plus the wall drawn from it.
 *
 * `items` is not cached. It is derived from {@link ForYouScoring.scored} and the session
 * seed every time either moves, which is what makes Refresh instant and what makes a
 * bookmark not move it at all.
 */
export type ForYouSlate = ForYouScoring & {
  /** The wall, in order: at most `SLATE_SIZE`, under all three diversity ceilings. */
  items: ForYouItem[];
  /**
   * True when the wall as drawn came from the popularity fallback alone: no anchor
   * resolved, and no title on it arrived through `social_candidates`. This is the only
   * condition under which the screen may call the wall "popular"; `lowData` without it
   * is a thin taste with somebody else's loved titles on the wall, which is not the
   * same claim. Derived in `select` by {@link popularityOnlyFor}.
   */
  popularityOnly: boolean;
};

/**
 * Whether a drawn wall is honestly "popular right now" (Codex review of #122).
 *
 * `anchorsUsed === 0` was the whole test, and it answered a different question — whether
 * a *similarity* anchor resolved — while the pool also takes the titles people the reader
 * follows put in their top band. A wall with no anchor and two of those on it is not a
 * popularity wall, and saying so would be the screen naming a source it does not have.
 *
 * So the claim is checked against the wall itself: no anchor, and none of the social ids
 * among the items actually drawn. Social ids that did not survive scoring or the
 * diversity ceilings do not count against the claim, because they are not on screen.
 */
export function popularityOnlyFor(
  anchorsUsed: number,
  socialIds: readonly string[],
  items: readonly { mediaItemId: string }[],
): boolean {
  if (anchorsUsed > 0) return false;
  if (socialIds.length === 0) return true;
  const social = new Set(socialIds);
  return !items.some((item) => social.has(item.mediaItemId));
}

const KIND_FOR: Record<Medium, 'movie' | 'series'> = { movies: 'movie', tv: 'series' };
/**
 * The popularity fallback's lists, in the order their ids are taken.
 *
 * **TV reads the day list as well** (For You repetition audit, 2026-09-13). A reader who
 * has ranked no season has no TV anchor, social titles never reached the TV wall, and so
 * the whole TV pool for every new account was the twenty titles of one week list — the
 * same wall on every visit. The day list is the same kind of evidence (TMDB trending,
 * identical for everybody) and turns over faster, so it widens that pool without
 * pretending to be taste: a wall drawn from these alone is still `popularityOnly`.
 *
 * **Only for a TV wall with no anchor.** The second list is read after the anchors resolve
 * and only when none has a list; an anchored reader keeps the week list alone, so the day
 * list can never pad a taste-led wall with popularity (review of 2026-09-13, M2).
 * Films are unchanged — their walls are anchored for anybody past First Five.
 */
const TRENDING_FOR: Record<Medium, readonly string[]> = {
  movies: ['trending.movie.week'],
  tv: ['trending.series.week', 'trending.series.day'],
};

/**
 * The titles a slate reasons from: the viewer's own **loved** ones, capped.
 *
 * `loved` and not merely "highest ranked", which is what this did first and what
 * independent review caught. Every anchor is quoted on screen as "Because you loved
 * X", and a viewer whose entire collection is `fine` and `not_for_me` still has a
 * top-ranked title — so the sentence was being said about films they had explicitly
 * marked as not for them. The arithmetic was sound and the word was a lie.
 *
 * It is also the better recommender. A `not_for_me` title's associations are titles
 * *like something the viewer disliked*, and feeding them in as positive evidence was
 * always going to be wrong however the sentence was worded.
 *
 * A viewer with nothing loved gets no anchors, a popularity-and-genre slate, and a
 * screen that says "Popular right now" — which is what that slate honestly is.
 *
 * A season's anchor is its **series**, deduplicated: five seasons of one show is one
 * anchor, not five, which is both what TMDB can answer and what stops a single
 * favourite show owning the whole TV slate before diversity even runs.
 */
export function anchorsFrom(
  ranked: readonly RankedEntry[],
  medium: Medium,
  filters?: CollectionFilters,
  /**
   * This launch's selection inputs. Omitted, the first `ANCHOR_BUDGET` liked titles in
   * order — unrotated, which is what the liked-band rule tests below read. `useForYou`
   * selects inside its queryFn instead, where it knows which lists are already cached.
   */
  selection?: { seed: number; cached?: ReadonlySet<string> },
): LikedTitle[] {
  const liked = likedFrom(ranked, medium, filters);
  return selection ? selectAnchors(liked, selection) : liked.slice(0, ANCHOR_BUDGET);
}

/**
 * Every title a slate may anchor on, best first: the liked band, deduplicated to shows on
 * TV, inside the reader's filters. {@link anchorsFrom} chooses among these.
 */
export function likedFrom(
  ranked: readonly RankedEntry[],
  medium: Medium,
  filters?: CollectionFilters,
): LikedTitle[] {
  /**
   * Band sizes from the **whole** category, before any narrowing.
   *
   * A score is a position within its band, so it is only meaningful against every
   * title in that band. Counting the filtered subset instead would make almost every
   * anchor rank last in a band of two or three and clamp to the band's floor — so a
   * reader who picked Comedy would find their anchors had all become equally weak,
   * for no reason they did anything to cause.
   */
  //
  // **Per pool** (2026-11-14): on TV the list is the seasons and the whole shows, two
  // rankings with their own bands, so each entry is scored against its own.
  const sizesBy = new Map<string, ReturnType<typeof bandSizes>>();
  for (const category of new Set(ranked.map((entry) => entry.category))) {
    sizesBy.set(category, bandSizes(ranked.filter((entry) => entry.category === category)));
  }
  const seen = new Set<string>();
  const anchors: LikedTitle[] = [];

  for (const entry of anchorScope(ranked, filters)) {
    if (entry.bucket !== 'loved') continue;
    // On TV the anchor is the show: a season's parent, or a whole show ranked in its own
    // right. One anchor per show, however many of its seasons are loved.
    const id =
      medium === 'tv'
        ? entry.kind === 'series'
          ? entry.mediaItemId
          : entry.seriesId
        : entry.mediaItemId;
    // A ranked season whose parent did not come back is skipped rather than anchored
    // on the season itself, which TMDB cannot answer about.
    if (!id || seen.has(id)) continue;
    seen.add(id);
    anchors.push({
      mediaItemId: id,
      title:
        medium === 'tv' && entry.kind !== 'series'
          ? (entry.seriesTitle ?? entry.title)
          : entry.title,
      score: scoreFor(entry.bucket, entry.position, sizesBy.get(entry.category) ?? bandSizes([])),
      // A season's genres are its show's (`resolveMetadata`), so a TV anchor covers what
      // the show covers.
      genres: entry.genres,
      language: entry.language,
    });
  }

  // Best first across both TV pools, by the score each anchor carries; the sort is
  // stable, so each pool keeps its own order. Movies arrive in position order already.
  return medium === 'tv' ? anchors.sort((a, b) => b.score - a.score) : anchors;
}

/**
 * A ranked entry as the filter model sees it.
 *
 * Only the facets the For You sheet actually offers matter here — genre, language,
 * decade and anime — and all four live on the entry already. Score is left null
 * because deriving one needs the whole band and nothing on this path filters by it.
 */
const rankedAsItem = (entry: RankedEntry): CollectionItem => ({
  mediaItemId: entry.mediaItemId,
  title: entry.title,
  seriesTitle: entry.seriesTitle,
  kind: entry.kind,
  year: entry.year,
  posterPath: entry.posterPath,
  genres: entry.genres,
  language: entry.language,
  runtimeMinutes: entry.runtimeMinutes,
  score: null,
  bucket: entry.bucket,
  watchedOn: null,
  // These rows are candidates rather than collection members: nothing here has an
  // entry in user_media or watchlist, so there is no membership time to carry. The
  // filter model needs the field; the Recently-added axis is not offered over them.
  addedAt: null,
});

/**
 * The reader's own rankings, narrowed to what they have asked to see.
 *
 * **This is the bug the founder found.** The filters reached the candidate pool and
 * stopped there, so a wall narrowed to Comedy was still *anchored* on whatever the
 * reader loved most overall — a thriller, say — and then asked TMDB for comedies near
 * it. The wall said Comedy and the reasoning underneath it was about something else,
 * which is exactly the disconnect somebody notices without being able to name.
 *
 * Narrowing the anchors as well makes the two halves agree: filtered comedies, chosen
 * by the comedies this person loved. A reader who has loved nothing in the subset gets
 * no anchors at all and a popularity-led slate inside it, which is the honest answer
 * rather than a borrowed one.
 *
 * The taste vector is deliberately **not** narrowed. It is an affinity across every
 * genre and language the reader has ranked, and recomputing it over one filtered genre
 * would produce a vector that says "you like Comedy" — true, circular, and worth
 * nothing as a tie-break between two comedies.
 */
export function anchorScope(
  ranked: readonly RankedEntry[],
  filters: CollectionFilters | undefined,
): readonly RankedEntry[] {
  if (!filters || !isFiltered(filters)) return ranked;

  const kept = new Set(
    applyFilters(ranked.map(rankedAsItem), filters).map((item) => item.mediaItemId),
  );
  return ranked.filter((entry) => kept.has(entry.mediaItemId));
}

type CachedList = { media_item_id: string; payload: { ids?: unknown } | null; expires_at: string };

async function cachedSimilar(ids: readonly string[]): Promise<Map<string, string[]>> {
  if (ids.length === 0) return new Map();

  const { data, error } = await supabase
    .from('media_cache')
    .select('media_item_id, payload, expires_at')
    .eq('facet', 'similar')
    .in('media_item_id', ids as string[])
    .gt('expires_at', new Date().toISOString());
  if (error) throw error;

  const byAnchor = new Map<string, string[]>();
  for (const row of (data ?? []) as unknown as CachedList[]) {
    const list = (row.payload?.ids ?? []) as unknown[];
    byAnchor.set(
      row.media_item_id,
      list.filter((id): id is string => typeof id === 'string'),
    );
  }
  return byAnchor;
}

/**
 * **The slate's two public reads, started as soon as their own inputs exist** (P17-4).
 *
 * The trending lists depend on the medium alone, and the cached `similar` lists of the liked
 * band on the rankings alone; both are catalogue facts, the same for every reader. They were
 * started only once every gate of the slate had settled (watched, the collection, the engine,
 * the dismissed titles), so a cold wall waited for the slowest of those before its first
 * catalogue read even left. Now each is a query of its own, started beside the rankings and
 * never subscribed to (no render of its own), and the slate's queryFn asks the same cache for
 * it: the read in flight, or the one just landed, rather than a second request.
 *
 * **Once each.** Only the first slate run for a medium, and for a set of ids, takes the early
 * read; a refetch, a Refresh or a retry reads afresh exactly as before, so a list another
 * reader's fill wrote since is seen (review m1), and the request count is the old one.
 *
 * Keyed by what they are and nothing about the reader, so no account can see another's data
 * through them; no new request is made that the slate did not already make.
 */
/**
 * How long an early read may stand in for the slate's own: the first-load window and no
 * more, so a slate drawn later (another mount, a stale wall) reads both lists fresh.
 */
const EARLY_READ_STALE = 60_000;
const trendingKey = (medium: Medium) => ['for-you-trending', medium] as const;
const similarKey = (ids: readonly string[]) => ['for-you-similar-cached', ids.join(',')] as const;
const readTrending = (medium: Medium) => Promise.all(TRENDING_FOR[medium].map(trendingFallback));

async function trendingFallback(listKey: string): Promise<string[]> {
  const { data, error } = await supabase
    .from('provider_list_cache')
    .select('payload')
    .eq('list_key', listKey)
    .maybeSingle();
  // A missing fallback is not a failed slate. The adapter may simply never have run
  // against this project, and the anchored half still works.
  if (error || !data) return [];
  const list = ((data.payload as { ids?: unknown })?.ids ?? []) as unknown[];
  return list.filter((id): id is string => typeof id === 'string');
}

type CandidateRow = {
  tmdb_id?: number | null;
  id: string;
  title: string;
  release_date: string | null;
  poster_path: string | null;
  /** On the `media_items` read; `catalogue_candidates` does not return it. */
  backdrop_path?: string | null;
  kind: 'movie' | 'series' | 'season';
  genres: string[] | null;
  original_language: string | null;
  popularity: number | null;
};

/**
 * Titles the reader's approved followees put in their top band and the reader has not met.
 *
 * Server-side aggregation, so the client is never given another account's rankings — the
 * rule `rank.ts`' header exists to protect. `social_candidates` applies `can_view_profile`
 * to every endorser, so every row behind the count is one `rankings_read` would admit to
 * this caller individually.
 *
 * Fails to an empty list rather than throwing. This is one of three candidate sources and
 * the newest; a slate is still a slate without it, and a reader with no follows gets
 * nothing from it on every visit by design.
 */
async function socialCandidates(medium: Medium): Promise<string[]> {
  const { data, error } = await supabase.rpc('social_candidates', { p_limit: 40 });
  if (error || !data) return [];
  const ids = (data as { media_item_id: string }[]).map((row) => row.media_item_id);
  if (medium !== 'tv' || ids.length === 0) return ids;

  // A followee's TV ranking is a season or (2026-11-14) a whole show; the TV wall is
  // series. See `socialSeriesFrom`.
  const { data: rows, error: rowsError } = await supabase
    .from('media_items')
    .select('id, kind, parent_id')
    .in('id', ids)
    .in('kind', ['season', 'series']);
  if (rowsError || !rows) return [];
  return socialSeriesFrom(
    ids,
    rows as unknown as { id: string; kind: string | null; parent_id: string | null }[],
  );
}

async function candidatesFor(ids: readonly string[], medium: Medium): Promise<Candidate[]> {
  if (ids.length === 0) return [];

  const { data, error } = await supabase
    .from('media_items')
    .select(
      'id, tmdb_id, title, release_date, poster_path, backdrop_path, kind, genres, original_language, popularity',
    )
    .in('id', ids as string[])
    // The medium the viewer is looking at. A movie anchor's list is nearly all
    // films, but TMDB will put a show in it, and a film on the TV wall reads as a bug.
    .eq('kind', KIND_FOR[medium]);
  if (error) throw error;

  return ((data ?? []) as unknown as CandidateRow[]).map(candidateFrom);
}

/**
 * Engine V2's catalogue source: titles in the reader's languages and liked decades.
 *
 * The languages and decades come from the reader's own profile and are bounded again by
 * the server. Answers empty under V1, and fails to empty: it is an enrichment of the pool,
 * like `social_candidates` was.
 */
async function catalogueCandidates(
  medium: Medium,
  languages: readonly string[],
  decades: readonly number[],
  seed: number,
): Promise<Candidate[]> {
  if (languages.length === 0 && decades.length === 0) return [];
  const { data, error } = await supabase.rpc('catalogue_candidates', {
    p_kind: KIND_FOR[medium],
    p_languages: languages as string[],
    p_decades: decades as number[],
    p_per_source: 20,
    // A 32-bit integer for the server; the launch seed is the same per process.
    p_seed: seed % 2_147_483_647,
  });
  if (error || !Array.isArray(data)) return [];
  return (data as unknown as CandidateRow[]).map(candidateFrom);
}

/**
 * Engine V2 hybrid's collaborative evidence: endorsed titles (positive support, strongest
 * first) and disputed ones (negative support, evidence only).
 *
 * Ids, a support figure and an endorser count — the server never names who. Fails to
 * empty for the same reason the catalogue source does.
 */
async function collaborativeCandidates(medium: Medium): Promise<Map<string, Collaborative>> {
  const { data, error } = await supabase.rpc('collaborative_candidates', {
    p_kind: KIND_FOR[medium],
    p_limit: 40,
  });
  if (error || !Array.isArray(data)) return new Map();
  const rows = data as unknown as { media_item_id: string; support: number; endorsers: number }[];
  return new Map(
    rows.map((row) => [row.media_item_id, { support: Number(row.support), endorsers: row.endorsers }]),
  );
}

/**
 * What the profile reads from the reader's collection: ranked titles first, so they win.
 *
 * **Films, seasons and whole shows** (WS5, 2026-11-14), each scored against its own pool's
 * bands, with the rows of one series sharing one unit of influence — the same
 * `seriesUnitWeights` over the same three pools V1's `tasteFrom` reads, so for ranked
 * evidence the two engines weigh a series identically. Before this the V2 profile read
 * films and seasons only, and a reader whose TV taste was ranked show by show had none.
 *
 * Logged-only titles (never ranked or bucketed in a pool) are weighted among themselves the
 * same way, so ten logged seasons of one show are one show of logged interest, never ten.
 */
export function profileEntriesFrom(
  movies: readonly RankedEntry[],
  seasons: readonly RankedEntry[],
  logged: readonly LoggedEntry[],
  shows: readonly RankedEntry[] = [],
): ProfileEntry[] {
  const signals = [...movies, ...seasons, ...shows];
  const rankedWeights = seriesUnitWeights(signals);
  const ranked = (list: readonly RankedEntry[]) => {
    const sizes = bandSizes(list);
    return list.map(
      (entry): ProfileEntry => ({
        mediaItemId: entry.mediaItemId,
        score: scoreFor(entry.bucket, entry.position, sizes),
        bucket: entry.bucket,
        language: entry.language,
        year: entry.year,
        kind: entry.kind,
        genres: entry.genres,
        weight: rankedWeights.get(entry.mediaItemId) ?? 1,
      }),
    );
  };
  const rankedIds = new Set(signals.map((entry) => entry.mediaItemId));
  const loggedOnly = logged.filter((entry) => !rankedIds.has(entry.mediaItemId));
  const loggedWeights = seriesUnitWeights(loggedOnly);
  return [
    ...ranked(movies),
    ...ranked(seasons),
    ...ranked(shows),
    ...loggedOnly.map(
      (entry): ProfileEntry => ({
        mediaItemId: entry.mediaItemId,
        score: null,
        bucket: entry.bucket,
        language: entry.language,
        year: entry.year,
        kind: entry.kind,
        genres: entry.genres,
        weight: loggedWeights.get(entry.mediaItemId) ?? 1,
      }),
    ),
  ];
}

function candidateFrom(row: CandidateRow): Candidate {
  return {
    mediaItemId: row.id,
    tmdbId: row.kind === 'movie' ? row.tmdb_id : undefined,
    title: row.title,
    year: row.release_date ? Number(row.release_date.slice(0, 4)) : null,
    posterPath: row.poster_path,
    // The same row's landscape still, for the lead's art only (never scored). Null where
    // the source did not read it (`catalogue_candidates`), not a guess.
    backdropPath: row.backdrop_path ?? null,
    kind: row.kind === 'series' ? 'series' : 'movie',
    // Product genres, and this one is load-bearing rather than cosmetic: the taste
    // vector is built from the reader's ranked entries, which come through
    // `resolveMetadata` and therefore already say Anime. A candidate still saying
    // Animation would score against a genre the vector has never heard of, so the two
    // sides of `rank.ts` have to be normalised by the same rule (2026-08-30).
    genres: productGenres({
      kind: row.kind,
      genres: row.genres,
      language: row.original_language,
    }),
    language: row.original_language,
    popularity: row.popularity,
  };
}

/**
 * A set of ids as one short string, for the query key.
 *
 * Order-independent — a sum rather than a running hash — because PostgREST makes no
 * promise about row order and a re-fetch that returned the same rows differently
 * ordered must not look like a change.
 */
const idsOf = (titles: readonly { mediaItemId: string }[]) =>
  titles.map((title) => title.mediaItemId);

const setFingerprint = (ids: Iterable<string>): string => {
  let total = 0;
  let count = 0;
  for (const id of ids) {
    let hash = 0x811c9dc5;
    for (let index = 0; index < id.length; index += 1) {
      hash ^= id.charCodeAt(index);
      hash = Math.imul(hash, 0x01000193);
    }
    total = (total + (hash >>> 0)) % 0xffffffff;
    count += 1;
  }
  return `${count}.${total.toString(36)}`;
};

/**
 * Everything about the viewer's rankings that changes a slate, as one short string.
 *
 * The key used to carry only the selected medium's anchor ids, which left two ways to
 * serve a stale slate for half an hour: re-bucketing a title changes the taste vector
 * without changing which ids are anchors, and editing TV rankings changes the taste
 * behind the *Movies* wall — taste spans both media on purpose. Independent review
 * found both.
 *
 * A digest rather than the rankings themselves, because a query key is compared by
 * value on every render and a four-hundred-title collection would be four hundred
 * comparisons a frame. FNV-1a: not a security hash, and nothing here needs one — a
 * collision would serve a slightly stale slate.
 */
export function rankingFingerprint(...lists: readonly (readonly RankedEntry[])[]): string {
  let hash = 0x811c9dc5;
  for (const list of lists) {
    for (const entry of list) {
      for (const char of `${entry.mediaItemId}:${entry.bucket}:${entry.position};`) {
        hash ^= char.charCodeAt(0);
        hash = Math.imul(hash, 0x01000193);
      }
    }
  }
  return (hash >>> 0).toString(36);
}

/**
 * How many diversified pages a caller may ask for.
 *
 * Five, so a reader who keeps scrolling reaches a hundred titles. Not unbounded: the
 * candidate pool is a few hundred at best — six anchors' similar lists, a trending page
 * and the social source — and a wall that kept promising more would end up recycling the
 * weakest tail, which the founder ruled out by name ("do not infinite-loop or keep
 * recycling the same five cards at the bottom").
 *
 * Reaching this ceiling is not the usual way the wall ends. The pool almost always runs
 * out first, and `drawSlate` returning short is what the screen actually reads.
 */
export const MAX_PAGES = 5;

/** How many liked titles the cached-list read covers before selection. See the queryFn. */
const CACHED_READ_LIMIT = 100;

/**
 * How many fills may be in flight at once when a slate has to wait for them.
 *
 * Three rather than one, because the wait is in front of a reader looking at an empty
 * wall, and three rather than six because each fill is a provider request charged to a
 * quota everybody shares. {@link MAX_FILLS_PER_SLATE} still bounds how many are made.
 */
const FILL_CONCURRENCY = 3;

/**
 * Fills missing `similar` facets, at most {@link FILL_CONCURRENCY} at a time.
 *
 * **A rate limit stops the whole run**, which is the rule the serial loop had and the
 * reason this is a worker pool rather than a `Promise.all`: BG429 is about the account,
 * so the fills not yet started would all be refused too, each at the cost of a round trip
 * and a log line. Anything else is about one title and leaves the rest worth asking for.
 *
 * Resolves when every fill has settled. Callers that are not waiting for the result must
 * still handle rejection — it never rejects, which is what makes that safe.
 */
async function fillAnchors(ids: readonly string[]): Promise<void> {
  let next = 0;
  let stopped = false;
  const worker = async () => {
    while (!stopped) {
      const index = next;
      next += 1;
      const id = ids[index];
      if (!id) return;
      try {
        await cacheSimilar(id);
      } catch (cause) {
        if (cause instanceof AdapterError && cause.isRateLimit) stopped = true;
      }
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(FILL_CONCURRENCY, ids.length) }, () => worker()),
  );
}

/**
 * This launch's selection, per wall, so a refetch cannot re-draw it (review of 2026-09-13).
 *
 * `selectAnchors` weights titles whose lists are cached, and the cache moves on its own:
 * this launch's fills land, another reader fills a title, a facet expires. The query key
 * cannot carry that state, so without a memo a refetch after the thirty-minute stale time
 * — or any invalidation — would re-draw from a different cached set and could spend
 * another round of fills on titles the first draw never chose. Keyed on everything the
 * selection is a function of *except* the cache: the reader, the seed, the medium, the
 * filters and the liked band itself. A new launch has a new seed; a changed band is a
 * new key; nothing else can move it.
 */
const selections = new Map<string, readonly string[]>();
const SELECTION_KEYS = 16;

function rememberSelection(key: string, draw: () => readonly string[]): readonly string[] {
  const hit = selections.get(key);
  if (hit) return hit;
  const ids = draw();
  selections.set(key, ids);
  while (selections.size > SELECTION_KEYS) {
    const oldest = selections.keys().next();
    if (oldest.done) break;
    selections.delete(oldest.value);
  }
  return ids;
}

export function useForYou(
  userId: string,
  medium: Medium,
  filters?: CollectionFilters,
  /** How many pages of `SLATE_SIZE` to reveal. The screen grows this as the reader scrolls. */
  pages: number = 1,
) {
  // Taste spans both media. Someone who ranks Japanese cinema highly means that about
  // television too, and splitting the affinity vector by medium would halve the
  // evidence behind every genre for no reason anybody could state.
  const movies = useRankedCollection(userId, 'movies');
  const seasons = useRankedCollection(userId, 'tv_seasons');
  /**
   * Whole shows (20261114000100): a signal of their own beside the seasons, never a fake
   * season and never derived from one. Fails open: a failed read is no shows, not no wall.
   */
  const shows = useRankedCollection(userId, 'tv_shows');

  // Read through its own hook rather than inside the query, so it is an *input* with a
  // key of its own rather than a hidden read inside a cached result. Already cached and
  // already invalidated by `invalidateAfterCollectionChange`.
  //
  // `useWatchlist` was read here too and no longer is: see the note on `inputs`.
  const watched = useWatched(userId);
  /**
   * Every logged title with its show, for the TV wall's exclusion (`seriesAlreadyMet`).
   *
   * `watched` is season ids and the TV wall is series ids, so without this a show the
   * reader was part-way through came back as though it were unseen. The screen already
   * mounts this query, so reading it here costs no request. It gates the **TV** slate
   * only: the Movies wall has nothing to learn from it and must not wait on it.
   */
  const logged = useLoggedCollection(userId);
  /**
   * Dismissed titles, subtracted in `select` and deliberately NOT in the key.
   *
   * The bookmark lesson (`inputs` below) applies verbatim: putting this set in the
   * key would make every X-tap a new cache entry with no data in it — skeleton,
   * white flash, scroll position gone — for a wall that differs by one tile. The
   * subtraction in `select` re-derives from data already in hand, so the card
   * disappears on the tap, and because it runs on every read of the cache it also
   * covers a slate scored before the dismissal existed. What the queryFn's own
   * `exclude` gains by not knowing about dismissals is honesty: the cached scoring
   * is a pure function of what its key says, and the viewer's vetoes are an overlay.
   */
  const dismissed = useDismissedTitles(userId);
  /**
   * Which engine scores this wall (`use-engine.ts`). Settles to `v1` on any failure, so
   * gating on it never strands the wall; it is in the key, so a rollout or a rollback is a
   * new slate rather than a cached one scored by the other engine.
   */
  const engineQuery = useRecommendationEngine(userId);
  const engine: EngineId = engineQuery.data ?? 'v1';
  /** V2 profiles from every logged title, so it needs the collection on both walls. */
  const needsLogged = medium === 'tv' || engine !== 'v1';

  // Which arrangement this session is showing, and what it has already shown. Not part
  // of the key — see `select`.
  const arrangement = useRecommendationArrangement();
  // Read out once: the draw depends on these four fields of the arrangement and nothing else,
  // and `current` read inside a memoised callback looks like a ref to the React Compiler.
  const {
    seed: drawSeed,
    startedAt: arrangementStart,
    shownAt,
    current: onScreenAtStart,
    reason: arrangementReason,
  } = arrangement;
  // The wall on screen when Refresh was pressed is drawn last. After a return from hours away
  // it is merely something seen earlier, which the decayed exposure already says.
  const refreshedAway = arrangementReason === 'refresh' ? onScreenAtStart : undefined;
  // Once per process: a return to the app after a meaningful absence is a new session
  // (`session-seed.ts` `noteAppState`). Idempotent, so every wall may ask.
  useEffect(() => {
    ensureRecommendationLifecycle();
  }, []);

  /**
   * What *previous* sessions showed. Read once per process and never re-read.
   *
   * The other half of the same penalty, and the reason it is a separate hook with
   * `staleTime: Infinity` is written at length in `use-exposure.ts`: a live read would
   * loop, because recording this wall's impressions would move the exposure, which would
   * re-derive the wall, which would record again.
   *
   * Deliberately **not** in the query key and deliberately not gated on. The slate is
   * worth drawing without it — a wall that is merely less rotated is far better than a
   * skeleton — so a slow or failed exposure read costs the rotation and nothing else.
   */
  const exposure = useRecommendationExposure(userId);
  // Still read once per process. A return after a meaningful absence does **not** re-read
  // it: every wall this process drew is already in `arrangement.shownAt` (stamped on
  // Refresh and on resume), and a re-read would land a beat after the new arrangement and
  // redraw the wall a second time in front of the reader.

  const ranked = medium === 'movies' ? movies : seasons;
  // The filtered subset of *this* medium, which is what the founder asked the slate to
  // reason from: filtered movies for the Movies wall, filtered seasons for the TV one.
  //
  // The liked band only. Which of it anchors this launch is decided in the queryFn
  // (`selectAnchors`), because the selection prefers titles whose lists are already cached
  // and only the query can know that.
  // Query data is immutable. Reuse the derived inputs on focus and page changes.
  const liked = useMemo(
    () =>
      ranked.data
        ? likedFrom(
            medium === 'tv' ? [...ranked.data, ...(shows.data ?? [])] : ranked.data,
            medium,
            filters,
          )
        : [],
    [ranked.data, medium, shows.data, filters],
  );
  const likedCount = liked.length;
  // The read bound of the liked band (see `readIds` in the queryFn): the same ids, and so
  // the same cached read, that the slate asks for first.
  const earlyReadIds = useMemo(
    () => liked.slice(0, CACHED_READ_LIMIT).map((anchor) => anchor.mediaItemId),
    [liked],
  );
  // Started beside the rankings, never subscribed to: see `trendingKey` (P17-4).
  /** Which early reads a slate run has already taken: each serves one run only. */
  const earlyTaken = useRef(new Set<string>());
  useQuery({
    queryKey: trendingKey(medium),
    queryFn: () => readTrending(medium),
    enabled: Boolean(userId),
    staleTime: EARLY_READ_STALE,
    retry: false,
    notifyOnChangeProps: [],
  });
  useQuery({
    queryKey: similarKey(earlyReadIds),
    queryFn: () => cachedSimilar(earlyReadIds),
    enabled:
      Boolean(userId) && ranked.isSuccess && (medium !== 'tv' || !shows.isPending) && earlyReadIds.length > 0,
    staleTime: EARLY_READ_STALE,
    retry: false,
    notifyOnChangeProps: [],
  });
  /** Fixed per process: a cold launch draws new anchors; a render, refetch or Refresh does not. */
  const anchorSeed = recommendationAnchorSeed();
  /** The shows already met, for the TV wall. Empty on Movies, where ids already match. */
  const metSeries = useMemo(
    () =>
      medium === 'tv'
        ? seriesAlreadyMet(logged.data?.entries, seasons.data, shows.data)
        : new Set<string>(),
    [medium, logged.data?.entries, seasons.data, shows.data],
  );

  /**
   * Everything the *viewer* controls that changes this slate, as one string.
   *
   * The key carried only the selected medium's anchor ids, and independent review found
   * two ways that served a stale wall for half an hour: re-bucketing changes the taste
   * vector without changing which ids are anchors, and editing TV rankings changes the
   * taste behind the Movies wall, because taste spans both media. Both are in here.
   *
   * ## The watchlist is deliberately **not**, and that is the founder's Preview bug
   *
   * It was, as a third fingerprint, on the reasoning that saving a title "changes what
   * reads as Saved". That was true and it was the wrong place to fix it. The watchlist
   * is a key of this query, so bookmarking a poster invalidated the watchlist, which
   * refetched, which changed `inputs`, **which changed the query key** — and a changed
   * key is a different cache entry with no data in it. The screen fell to
   * `slate.isPending`, swapped the wall for a skeleton, and mounted a *new* `ScrollView`
   * when the data came back. That is the whole of what the founder saw: a white flash, a
   * reload, and the wall back at the top.
   *
   * A watchlisted title is not excluded from a slate — `buildSlate` says so explicitly —
   * so its membership changes exactly one thing, which bookmark is filled. That is
   * presentation, and presentation is read live from `useWatchlist` at the screen. The
   * canonical state still refreshes on every write; it just no longer discards twenty
   * scored candidates to redraw one icon.
   *
   * `watched` stays in the key and must: a logged title is excluded from the wall
   * outright, so the slate really is a different slate.
   *
   * What remains outside the key is the catalogue side — the `similar` facets and the
   * trending fallback. Those change on provider-cache clocks measured in hours
   * (trending: six) and weeks (`similar`), so the thirty-minute staleness below sits
   * comfortably inside them. Nothing the person using the app can do falls in that gap.
   */
  const inputs = [
    useMemo(
      () => rankingFingerprint(movies.data ?? [], seasons.data ?? [], shows.data ?? []),
      [movies.data, seasons.data, shows.data],
    ),
    useMemo(() => setFingerprint(watched.data ?? []), [watched.data]),
    /**
     * **This launch's anchor seed** (2026-09-13). The rankings above no longer decide the
     * anchors on their own — the seed does too — so a key without it could serve a slate
     * scored from a different launch's anchors. It is fixed for the process, so it moves
     * on a cold launch and never on a render, a refetch or a Refresh.
     */
    String(anchorSeed),
    // And, on TV, the shows already met: `logged` refetches on its own clock, and a key
    // that did not carry it could cache half an hour of a show the reader just logged.
    useMemo(() => setFingerprint(metSeries), [metSeries]),
  ].join('|');

  /**
   * Which wall this is, for exposure purposes.
   *
   * **The viewer, then** medium and filters. Those two are what make a genuinely
   * different slate; the anchors and the watched set are not here on purpose, since a
   * title the reader has seen on the Movies wall has been seen whether or not they have
   * since ranked something. Deliberately *not* the query key — that carries `inputs`,
   * which moves whenever a ranking does, and exposure keyed on it would forget everything
   * the reader had been shown the moment they logged a film.
   *
   * **`userId` leads it, and that is a correctness fix rather than tidiness.** Independent
   * review found the omission: `impressions.ts` holds its sent-id sets for the life of the
   * process, so on a shared device where one account signs out and another signs in
   * without a relaunch, the second reader's wall overlapped the first's — and every
   * overlapping title was treated as already recorded. Those titles would then have **no
   * durable cooldown at all** for the new account, which is the one thing the ledger
   * exists to give them. It is the same viewer-relative-key defect reviews 6 and 10 each
   * found somewhere else in this app, and it belongs in the key rather than in a reset
   * somebody has to remember to call.
   *
   * `noteSlateOnScreen` takes the same key and gets the same fix for free.
   */
  const wallKey = `${userId}|${medium}|${JSON.stringify(filters ?? emptyFilters())}`;

  const slate = useQuery({
    // The filters are part of the key: the same anchors and the same candidates with
    // a different genre picked are a different slate, and a shared key would serve
    // whichever the reader asked for first.
    queryKey: ['for-you', userId, medium, inputs, filters ?? emptyFilters(), engine],
    // The dismissed read gates too — settled, not necessarily successful: waiting
    // for it stops a cold wall drawing a tile the reader vetoed last week and
    // yanking it a beat later, while a *failed* read fails open. A wall without
    // vetoes is degraded; no wall at all because a veto list timed out is worse.
    enabled:
      Boolean(userId) &&
      movies.isSuccess &&
      seasons.isSuccess &&
      !shows.isPending &&
      watched.isSuccess &&
      (!needsLogged || logged.isSuccess) &&
      !engineQuery.isPending &&
      !dismissed.isPending,
    // See the note on `inputs`: everything the viewer can change is in the key, and
    // what is left changes on a six-hour clock at fastest.
    staleTime: 30 * 60_000,
    /**
     * The wall, derived from the cache rather than fetched.
     *
     * This is where the session seed enters, and where it must enter. Putting it in the
     * *key* would have made Refresh a different cache entry with no data in it — the
     * screen would fall to `isPending`, swap the wall for a skeleton and mount a fresh
     * `ScrollView`, which is precisely the flash-and-jump defect being fixed a few lines
     * above for bookmarks. `select` re-derives from data that is already there: no
     * network, no pending state, no remount.
     *
     * Memoised on the arrangement alone, so a re-render for any other reason returns the
     * identical `items` array and the wall does not so much as re-key.
     *
     * **The arrangement carries the session's exposure as well as its seed, and it only
     * ever changes on Refresh or on a return after a meaningful absence** (`noteAppState`).
     * That is what keeps this stable: the wall is parked as "on screen" by the effect below,
     * but parking is silent, so nothing here re-derives until one of those two happens. A
     * live exposure read would have changed the wall on a navigation — and, worse, would
     * have looped: new wall, parked, new exposure, new wall.
     */
    select: useCallback(
      (scoring: ForYouScoring): ForYouSlate => {
        // The veto goes into the draw rather than before it, so a dismissed title costs a
        // wall slot to a neighbour without moving the quality frontier every other title's
        // odds are measured against.
        const items = drawSlate(scoring.scored, {
          pageSize: SLATE_SIZE,
          pages,
          seed: drawSeed,
          // Ages are measured from the arrangement's start, never from the clock, so the
          // same arrangement is the same wall however much later it re-renders.
          now: arrangementStart,
          durable: exposure.data,
          session: shownAt,
          current: refreshedAway,
          veto: dismissed.data,
        });
        return {
          ...scoring,
          // Said of the wall that is actually drawn, not of the pool it was drawn from.
          // A catalogue title came from the reader's own languages and decades, so a wall
          // holding one is not "popular right now" either.
          popularityOnly: popularityOnlyFor(
            scoring.anchorsUsed,
            [...scoring.socialIds, ...scoring.catalogueIds, ...scoring.collaborativeIds],
            items,
          ),
          // The pool feeds the filter sheet's facet counts, so it takes the veto
          // too — a dismissed title must not keep a genre option alive, or inflate
          // a count, for a wall it can never appear on (review 66, Minor 5).
          candidatePool: dismissed.data?.size
            ? scoring.candidatePool.filter((item) => !dismissed.data.has(item.mediaItemId))
            : scoring.candidatePool,
          /**
           * For You V2 (`selection.ts`): a qualified pool relative to this reader's own
           * quality frontier, score-weighted sampling without replacement, exposure that
           * decays by age rather than expiring at a window's edge, and light per-page
           * diversity. Pages are drawn in sequence, so the prefix never moves as the wall
           * grows.
           */
          items,
        };
      },
      [drawSeed, arrangementStart, shownAt, refreshedAway, dismissed.data, exposure.data, pages],
    ),
    queryFn: async ({ client }): Promise<ForYouScoring> => {
      // Films, seasons and whole shows, each scored against its own pool's bands, and the
      // rows of one series sharing one unit of influence (`seriesUnitWeights`).
      const pools = {
        movies: movies.data ?? [],
        tv_seasons: seasons.data ?? [],
        tv_shows: shows.data ?? [],
      };
      const sizes = {
        movies: bandSizes(pools.movies),
        tv_seasons: bandSizes(pools.tv_seasons),
        tv_shows: bandSizes(pools.tv_shows),
      };
      const signals = [...pools.movies, ...pools.tv_seasons, ...pools.tv_shows];
      const weights = seriesUnitWeights(signals);
      const taste = tasteFrom(
        signals.map((entry) => ({
          score: scoreFor(entry.bucket, entry.position, sizes[entry.category]),
          genres: entry.genres,
          language: entry.language,
          weight: weights.get(entry.mediaItemId) ?? 1,
        })),
      );
      const v2 = engine !== 'v1';
      const profile: Profile | undefined = v2
        ? profileFrom(profileEntriesFrom(pools.movies, pools.tv_seasons, logged.data?.entries ?? [], pools.tv_shows))
        : undefined;
      const catalogueRequest = profile
        ? {
            kind: KIND_FOR[medium],
            languages: sourceLanguages(profile),
            decades: sourceDecades(profile, KIND_FOR[medium]),
          }
        : null;

      /**
       * **Which lists the liked band already has, before choosing** (2026-09-13).
       *
       * One read for the top of the band, so `selectAnchors` can take breadth from facets
       * that cost nothing upstream. Bounded so one `in` filter stays a modest URL (about
       * 3.7 KB at the bound); a liked title below the bound can still be drawn, it just gets
       * no cached preference.
       */
      const readIds = liked.slice(0, CACHED_READ_LIMIT).map((anchor) => anchor.mediaItemId);
      /**
       * **The two sources that are not about the anchors, started here** (2026-09-23).
       *
       * `trendingFallback` and `social_candidates` depend on nothing above them, and they
       * were awaited one after the other *below* the anchor work — so a cold wall spent
       * three round trips in series where one would do. Started now, awaited where they
       * were, they cost the wall whichever is slowest rather than the sum.
       *
       * On TV both trending lists are asked for, and the day list is discarded when an
       * anchor resolved (`TRENDING_FOR`). That is the one request this can waste, it is a
       * cached read of a shared row, and it runs beside work the wall is waiting for
       * anyway. Which list is *used* is decided below exactly as before, so an anchored
       * TV wall still gets no popularity padding.
       */
      // The early query's read, once (P17-4); every later run reads afresh, as before.
      const trendingEarly = `trending:${medium}`;
      const trendingReads = earlyTaken.current.has(trendingEarly)
        ? readTrending(medium)
        : client.fetchQuery({
            queryKey: trendingKey(medium),
            queryFn: () => readTrending(medium),
            staleTime: EARLY_READ_STALE,
          });
      earlyTaken.current.add(trendingEarly);
      // Under V2 the follow graph is not a candidate source: following alone has no effect.
      // The allowlist-only `v2_metadata_social` prototype asks on the Films wall (`SOCIAL_SOURCE`).
      const socialRead = asksSocial(engine, medium)
        ? socialCandidates(medium)
        : Promise.resolve<string[]>([]);
      const catalogueRead = catalogueRequest
        ? catalogueCandidates(medium, catalogueRequest.languages, catalogueRequest.decades, anchorSeed)
        : Promise.resolve<Candidate[]>([]);
      const collaborativeRead =
        engine === 'v2_hybrid'
          ? collaborativeCandidates(medium)
          : Promise.resolve(new Map<string, Collaborative>());
      // The early read of the same ids, once (P17-4); a refetch reads afresh, as before.
      const similarEarly = `similar:${readIds.join(',')}`;
      const similarRead =
        readIds.length === 0 || earlyTaken.current.has(similarEarly)
          ? cachedSimilar(readIds)
          : client.fetchQuery({
              queryKey: similarKey(readIds),
              queryFn: () => cachedSimilar(readIds),
              staleTime: EARLY_READ_STALE,
            });
      earlyTaken.current.add(similarEarly);
      let lists = await similarRead;
      const selectionKey = [
        userId,
        anchorSeed,
        medium,
        JSON.stringify(filters ?? emptyFilters()),
        liked.map((anchor) => `${anchor.mediaItemId}:${anchor.score}`).join(','),
        engine,
      ].join('|');
      // An empty cached list is a title TMDB has nothing for: known, but no breadth.
      const cachedWithBreadth = new Set(
        [...lists].filter(([, list]) => list.length > 0).map(([id]) => id),
      );
      const chosenIds = new Set(
        rememberSelection(selectionKey, () =>
          idsOf(
            selectAnchors(liked, {
              seed: anchorSeed,
              budget: ANCHOR_BUDGET,
              cached: cachedWithBreadth,
              languages: v2,
            }),
          ),
        ),
      );
      const anchorSeeds = liked.filter((anchor) => chosenIds.has(anchor.mediaItemId));

      // A chosen title below the read bound may still have a cached list; read it rather
      // than spending a fill slot and an edge call to be told so (review m2).
      const read = new Set(readIds);
      const unread = anchorSeeds
        .map((anchor) => anchor.mediaItemId)
        .filter((id) => !read.has(id));
      if (unread.length > 0) lists = new Map([...lists, ...(await cachedSimilar(unread))]);

      // Fill what is missing, best-ranked first, then read those once more. At most
      // `MAX_FILLS_PER_SLATE` — six, the old whole limit — however large the budget, and
      // each fill is a request that every later user of the same anchor avoids.
      const missing = anchorSeeds
        .filter((anchor) => !lists.has(anchor.mediaItemId))
        .map((anchor) => anchor.mediaItemId)
        .slice(0, MAX_FILLS_PER_SLATE);

      /**
       * **A fill blocks the wall only when there would otherwise be no wall** (2026-09-23).
       *
       * Measured against staging: one fill is an edge call at 561ms p50, and six of them
       * in series were 3,368ms — the whole of a cold For You, in front of a reader looking
       * at an empty grid. The cached-list reads either side of them cost 81ms and 60ms.
       *
       * The fills are worth making; waiting for them is what was not. Each one writes a
       * facet that lasts a week and that *every* reader of that title then gets for free,
       * so a fill fired and not awaited is the same work landing a launch later, and the
       * anchor seed only moves on a cold launch anyway.
       *
       * So: if any chosen anchor already has a list with breadth, this slate is a real
       * taste-led slate and the fills are for the next one. If none does, the alternative
       * to waiting is a wall drawn from popularity and whoever the reader follows, labelled
       * "Popular right now" — which is the honest thing to say about it but is not what a
       * reader who has loved eight films should be shown. That case waits, and pays for
       * three at a time rather than one after another.
       *
       * Deliberately **not** awaited and deliberately not invalidating anything: a wall
       * that redrew itself when the fills landed would move under the reader's thumb,
       * which is the defect every other part of this hook is arranged to avoid.
       */
      if (missing.length > 0) {
        const usable = anchorSeeds.filter(
          (anchor) => (lists.get(anchor.mediaItemId)?.length ?? 0) > 0,
        ).length;
        if (usable > 0) {
          void fillAnchors(missing);
        } else {
          await fillAnchors(missing);
          lists = new Map([...lists, ...(await cachedSimilar(missing))]);
        }
      }

      const anchors: Anchor[] = anchorSeeds.map((anchor) => ({
        mediaItemId: anchor.mediaItemId,
        title: anchor.title,
        score: anchor.score,
        similarIds: lists.get(anchor.mediaItemId) ?? [],
      }));

      const anchorsUsed = anchors.filter((anchor) => anchor.similarIds.length > 0).length;

      // The day list only when nothing about this reader anchors the TV wall — see
      // `TRENDING_FOR`. An anchored reader's wall is taste-led, and more trending titles
      // competing for its slots would be popularity padding, which the fix may not add.
      const keptLists =
        medium === 'tv' && anchorsUsed > 0 ? 1 : TRENDING_FOR[medium].length;
      const fallback = [...new Set((await trendingReads).slice(0, keptLists).flat())];
      /**
       * The third source: titles the people this reader follows put in their top band.
       *
       * Founder §17, the approved cheap half. It widens the pool, which is what rotation
       * most needs — a cooldown over a pool of sixty runs out of things to promote — and
       * it is the only source here that is about *people* rather than about titles.
       *
       * **No social claim is composed from it, deliberately.** The RPC returns media item
       * ids and a count and never a person, so this module cannot say "Ravi loved this"
       * even if a future edit wanted to. That is what keeps `rank.ts`' no-fabricated-
       * social-proof rule intact while the pool grows: these arrive as candidates and are
       * scored by the same on-device rules as every other candidate, on evidence that is
       * entirely about the reader.
       *
       * Failing open. It is an enrichment of the pool, and a slate built from two sources
       * instead of three is a slightly narrower slate rather than a broken one.
       */
      const social = await socialRead;
      const collaborative = await collaborativeRead;
      // Only endorsed titles are a source. A disputed one is evidence against a title some
      // other source brought in, and never a reason to show it.
      const collaborativeIds = [...collaborative]
        .filter(([, evidence]) => evidence.support > 0)
        .map(([id]) => id);
      // Under V2 `social` is empty, so the collaborative ids take its place in the order.
      const candidateIds = candidateIdsFrom(anchors, [...social, ...collaborativeIds], fallback);

      const listed = await candidatesFor(candidateIds, medium);

      // `user_media` is everything logged, bucketed or dated — the collection —
      // and is excluded outright: recommending someone a film they logged last week
      // is the fastest way to make a slate look broken.
      //
      // The watchlist is not excluded. The decision is explicit that a watchlisted
      // title stays and is marked Saved: wanting to see something is not having seen
      // it, and a wall that hid everything you saved would quietly punish saving.
      //
      // On TV that includes every show with a logged or ranked season (`metSeries`):
      // the candidates are shows and the collection is seasons, so the ids never met.
      const exclude =
        metSeries.size > 0
          ? new Set([...(watched.data ?? []), ...metSeries])
          : (watched.data ?? new Set<string>());

      // The catalogue fills only what will survive eligibility: the collection and the
      // anchors are not coverage, because `scoreSlate` drops both.
      const filled =
        profile && catalogueRequest
          ? coverageFill(
              listed,
              await catalogueRead,
              profile,
              catalogueRequest,
              new Set([...exclude, ...anchors.map((anchor) => anchor.mediaItemId)]),
            )
          : [];
      const merged = filled.length > 0 ? [...listed, ...filled] : listed;
      // Every candidate the neighbours have an opinion on carries it, whichever source
      // brought it in: a title on an anchor's list that the cohort also loved is both.
      const candidates =
        collaborative.size > 0
          ? merged.map((candidate) => {
              const evidence = collaborative.get(candidate.mediaItemId);
              return evidence ? { ...candidate, collaborative: evidence } : candidate;
            })
          : merged;

      /**
       * Filtered **before** scoring, not after.
       *
       * The difference matters and it is the founder's constraint. `buildSlate` is
       * where the diversity rules live — the franchise ceiling, the genre spread, the
       * saturating anchor term — and they operate over whatever it is given. Filtering
       * its *output* would take a slate those rules had balanced and cut it to whatever
       * survived, leaving four titles that might all be from one series. Filtering the
       * candidates lets the same rules do the same job inside the narrower pool.
       */
      const pool = filters
        ? candidates.filter((candidate) =>
            applyFilters([asCollectionItem(candidate)], filters).length > 0,
          )
        : candidates;

      const inPool = new Set(candidates.map((candidate) => candidate.mediaItemId));

      // Scored, and stopping there. The arrangement is `select`'s job, so that changing
      // it costs a sort rather than everything above this line.
      return {
        scored: scoreSlate({ candidates: pool, anchors, taste, exclude, engine, profile }),
        candidatePool: candidates.map(asCollectionItem),
        anchorsUsed,
        lowData: anchorsUsed === 0,
        socialIds: social,
        taste,
        engine,
        catalogueIds: filled.map((candidate) => candidate.mediaItemId),
        collaborativeIds: collaborativeIds.filter((id) => inPool.has(id)),
      };
    },
  });

  /**
   * Tell the session what this wall is showing, so the next Refresh can rotate past it.
   *
   * In the hook rather than in the screen so that every consumer contributes its
   * exposure without having to remember to — a second surface that renders a For You
   * wall and forgets this line would quietly get the old behaviour back.
   *
   * `noteSlateOnScreen` does not notify, so this effect cannot cause the re-render that
   * would run it again. That is the whole reason the session module has a silent writer:
   * a notifying one is an infinite loop, and it is the obvious way to write this.
   *
   * The whole wall is recorded, not the first nine. A reader who scrolls has seen the
   * twentieth poster, and a wall that only counted what fitted on screen would keep
   * re-offering the bottom half as though it were new.
   */
  const items = slate.data?.items;
  const anchorsUsed = slate.data?.anchorsUsed;
  const poolSize = slate.data?.scored.length;
  const slateEngine = slate.data?.engine ?? 'v1';
  // Read once per process (see `useRecommendationExposure`), which is exactly the
  // baseline this measurement wants: how repetitive the wall is against what previous
  // sessions showed, not against what this render just recorded.
  const exposureAtLaunch = exposure.data;
  /**
   * The wall key an empty slate was last reported for, so `size: 0` is said once.
   *
   * The impression writer is the guard for a wall with something on it and has nothing
   * to record for one without, so an empty wall needs a guard of its own. A ref, keyed
   * on the wall, for the same once-per-slate semantics: a re-render does not repeat it,
   * and a different medium or a different filter set is a different (empty) wall.
   */
  const emptyReported = useRef<string | null>(null);
  /**
   * Whether the durable exposure has settled, either way (independent review of V2, minor 4).
   * A wall drawn before it arrives is redrawn a beat later, so recording the first one would
   * stamp twenty titles the reader barely saw — and V2's same-day suppression would then keep
   * them off the next launch's wall.
   */
  const exposureSettled = !exposure.isPending;
  useEffect(() => {
    if (!items) return;
    const ids = items.map((item) => item.mediaItemId);
    noteSlateOnScreen(wallKey, ids);
    if (!exposureSettled) return;
    /**
     * **An empty wall is a slate too** (2026-09-07), and the question "are
     * recommendation walls sometimes empty" had no number until it was one.
     *
     * `items` is only ever defined once the slate query has *succeeded* — a pending
     * query has no data and a failed one is `isError` — so this is never "still
     * loading" and never a request that fell over. It is the unfiltered wall only: a
     * reader who filtered the wall to Westerns in Korean emptied it themselves, and
     * Clear all is on screen for that. What remains is the case worth counting — the
     * engine scored nothing this reader could be shown.
     */
    if (ids.length === 0) {
      if (isFiltered(filters ?? emptyFilters())) return;
      if (emptyReported.current === wallKey) return;
      emptyReported.current = wallKey;
      track({
        name: 'for_you_slate_shown',
        props: {
          medium,
          size: 0,
          repeat_count: 0,
          liked_titles: likedCount,
          anchors_used: anchorsUsed ?? 0,
          pool_size: poolSize ?? 0,
          engine: slateEngine,
          wall_languages: 0,
        },
      });
      return;
    }
    /**
     * And the durable half, which is the same fact written where a relaunch can read it.
     *
     * `noteImpressions` is guarded twice — by an unchanged-set check here and by the
     * hour-truncated primary key on the server — so this effect firing on every render
     * would still cost one write per wall per hour. Not awaited and its failure is
     * swallowed: nothing on screen depends on it, and the exposure it feeds is read once
     * at launch and never during this session, so there is nothing here to invalidate.
     */
    void noteImpressions(wallKey, ids).then((recorded) => {
      // Only a genuinely new slate, on the impression writer's own guard — so this
      // cannot count a re-render, and it cannot disagree with what was recorded.
      if (recorded.length === 0) return;
      track({
        name: 'for_you_slate_shown',
        props: {
          medium,
          size: ids.length,
          // How much of this wall the reader had already been shown. The number the
          // founder's "Jobs and Creed III again" becomes.
          // "Shown within the last 72 hours", as the series has always meant, although the
          // exposure read now reaches a fortnight (minor 5). Measured from the arrangement's
          // start so it is stable for the wall it describes.
          repeat_count: ids.filter(
            (id) => (exposureAtLaunch?.get(id)?.lastShownAt ?? 0) > arrangementStart - 72 * 3_600_000,
          ).length,
          // Whether rotation has anything to rotate, and what it produced (2026-09-13):
          // three counts, no ids. `liked_titles` is the band anchors are drawn from,
          // `anchors_used` how many of the drawn ones had a TMDB list, `pool_size` how many
          // candidates survived eligibility.
          liked_titles: likedCount,
          anchors_used: anchorsUsed ?? 0,
          pool_size: poolSize ?? 0,
          // Which engine drew it, and how many distinct original languages are on it — the
          // one number V2's language work is answerable by. A count, never a code.
          engine: slateEngine,
          // A title with no recorded language is not a language.
          wall_languages: new Set(items.flatMap((item) => (item.language ? [item.language] : []))).size,
        },
      });
    });
  }, [wallKey, items, medium, filters, exposureAtLaunch, exposureSettled, arrangementStart, likedCount, anchorsUsed, poolSize, slateEngine]);

  /**
   * The three reads above are inputs to this query, so their failures are its failures.
   *
   * **This is the founder's never-ending skeleton on For You.** `enabled` gates on all three being
   * `isSuccess`, which is correct — the slate is scored *from* them and a slate built from
   * `undefined` would be a wall of popularity pretending to be personalisation. What it
   * did not account for is that `isSuccess` is not merely "not yet": once any of the three
   * settles to `error` it stays false, so the slate is never enabled, never fetched, and
   * never leaves `pending` — and `pending` is what the screen draws a skeleton for. Six
   * skeleton rows, for the life of the process, describing a request that was never going
   * to be made. Nothing retried, because nothing had failed; the query had simply not been
   * allowed to start.
   *
   * So a source failure is reported as this query's failure. The screen already has the
   * right branch for that — "Could not load recommendations", with a Try again — and it is
   * checked before `isPending`, so surfacing the error here is all that was missing.
   *
   * `isPending` is suppressed in that state for the same reason: a query that will not be
   * started is not loading, and saying so is what produced the skeleton that never ended.
   */
  const sourceError =
    movies.error ??
    seasons.error ??
    watched.error ??
    (needsLogged ? logged.error : null) ??
    null;

  return {
    data: slate.data,
    isError: slate.isError || sourceError !== null,
    isPending: sourceError === null && slate.isPending,
    /**
     * Retry re-runs **the request that actually failed**, which for a source failure is
     * not this query at all. Refetching the slate would re-run a `queryFn` whose inputs
     * are still missing; refetching the sources flips `enabled` and the slate follows on
     * its own, which is the same path a first successful launch takes.
     *
     * The engine is re-asked on every retry as well (Codex P2 on #301), so an operator's
     * rollback reaches a reader the moment they ask for the wall again. Its answer decides
     * what is refetched: when the engine has **moved**, the slate's key moves with it and
     * the new engine's slate draws on its own — refetching the old key here would run the
     * old engine's `queryFn` once more, catalogue fill and all, for a wall nobody will see.
     */
    refetch: async () => {
      const asked = userId ? engineQuery.refetch() : null;
      if (sourceError) {
        void movies.refetch();
        void seasons.refetch();
        void watched.refetch();
        if (needsLogged) void logged.refetch();
        return;
      }
      const next = asked ? (await asked).data : engine;
      if ((next ?? 'v1') !== engine) return;
      void slate.refetch();
    },
  };
}
