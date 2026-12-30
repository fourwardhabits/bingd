import { useInfiniteQuery, useQuery, type QueryClient } from '@tanstack/react-query';

import { awardAnnouncement } from '@/features/awards/announcement';
import { GOAL_LABEL } from '@/features/goals/goals';
import type { Bucket } from '@/features/collection/score';
import { avatarUri } from '@/lib/images';
import { effectiveCertification, productGenres } from '@/lib/media-metadata';
import { queryKeys } from '@/lib/query';
import { supabase } from '@/lib/supabase';
import { compactName, type MediaKind } from '@/lib/titles';

import {
  FEED_ACTIVITY_TYPES,
  isWatchActivity,
  PROFILE_ACTIVITY_TYPES,
  type ActivityType,
} from './activity';

export type FeedNote = {
  text: string;
  hasSpoilers: boolean;
};

export type FeedItem = {
  id: string;
  type: ActivityType;
  actorId: string;
  actorUsername: string;
  actorName: string;
  actorAvatarUri: string | null;
  mediaItemId: string | null;
  kind: MediaKind | null;
  /**
   * The name to print. For a season this is "Parks and Recreation, S2", because a
   * feed never shows the parent series alongside it and "Season 2" on its own names
   * nothing (founder amendments, 2026-08-16 and 2026-08-18). The year is separate,
   * below, so the row can print it in its own weight.
   */
  title: string | null;
  year: number | null;
  posterPath: string | null;
  /**
   * The wide artwork the Feed card leads with (cinematic Feed, 2026-11-04), and the
   * parent series' pair beside it.
   *
   * A season has no backdrop of its own from this provider (`lib/hero.ts` says why), so
   * the series' is the one a season card actually draws; its poster is the last fallback
   * before the card falls back to the initials frame. Plain columns on `media_items`,
   * whose read policy is `using (true)`, so selecting them widens no authorisation.
   */
  backdropPath: string | null;
  parentBackdropPath: string | null;
  parentPosterPath: string | null;
  /**
   * The genres to print — the row's own, or the parent series' where a season has
   * none, which is every season the catalogue holds (`lib/media-metadata.ts`).
   *
   * Resolved here rather than at the row, so the three surfaces that render an
   * activity cannot disagree about what a season's genres are.
   */
  genres: string[];
  /** The US rating, resolved the same own-then-parent way. `PG-13`, `TV-MA`, null. */
  certification: string | null;
  /** A movie's length. Null for a season and a series — see `activityMetadata`. */
  runtimeMinutes: number | null;
  /** A season's episode count (`20260820000400`). Null everywhere else. */
  episodeCount: number | null;
  createdAt: string;
  awardMoment?: string;
  position: number | null;
  /**
   * What the actor rates this title **now** — read live, like the note below
   * (`attachScores`, 20261002000100). Null when they no longer have it ranked.
   *
   * It was the `_rank_finalize` snapshot in `payload.score` (20260815010000), and that
   * snapshot is still written, still read here as the starting value and still what this
   * falls back to if the live read fails. What changed is that it is no longer the
   * answer, because it is stale in two ways at once:
   *
   *   · a correction posts no new activity (20260826000500, 20261001000100), so
   *     *Edit ranking* left the old number on the card — the founder's report of
   *     2026-09-19; and
   *   · a score is a title's place *within its band*, so ranking anything at all
   *     re-scores every other title in that band and quietly invalidates every earlier
   *     card (`collection/score.ts` says this is why the score is never stored).
   *
   * The old header argued a snapshot was "more correct... the feed shows the moment",
   * and the founder's decision is that the badge carries no date, sits beside a live
   * note, and is read as a current opinion. Score-at-the-time is placement history and
   * belongs to the ledger Watch History adds, not to an undated badge.
   *
   * `position` and `bucket` travel with it for the same reason and from the same read —
   * a correction into another band moves the badge's tint, not only its number.
   */
  score: number | null;
  bucket: Bucket | null;
  /**
   * Which viewing a ranking post belongs to, from 2 up (`feed_watch_scores`,
   * 20261014000100). Null on a first viewing, a single-viewing title, and a post that
   * maps to no viewing. The card says `2nd watch` from it.
   */
  watchNumber: number | null;
  /** A rewatch's own post (payload.again): it carries its own viewing's review, never the title's. */
  isRewatch?: boolean;
  category: 'movies' | 'tv_seasons' | 'tv_shows' | null;
  /**
   * **A TV ranking update** (20261114000300): a standalone re-ranking of a show or a season
   * that moved it, which the server posts as a `title_ranked` marked `update`. The row
   * reads "updated their ranking of" rather than "ranked". A movie's correction posts
   * nothing, so a film's row is never one of these.
   */
  update: boolean;
  /**
   * The actor's public note on this title, live rather than snapshotted.
   *
   * The opposite choice from the score, and for a reason: a score is a fact about a
   * moment, and a note is a piece of writing its author can correct, retract or make
   * private. Showing a stale copy of one would mean a note deleted an hour ago is
   * still being read, which is the whole point of the visibility control.
   */
  note: FeedNote | null;
  /**
   * Which review `note` is (B1225): `user_media.id` for the title's review,
   * `watch_events.id` for one viewing's. It is the id every other surface reads the same
   * review by, so a reveal is remembered across them. Absent when the server sent none.
   */
  noteId?: string;
  /**
   * Who the actor says they watched it with (PRD §14), as names.
   *
   * Read live rather than snapshotted into the payload, for the same reason the note
   * is: the tagged person can hide a tag from their side at any time, and a
   * denormalised copy would keep showing them in other people's feeds after they
   * had said not to.
   */
  companions: string[];
  /**
   * The award, for an `award_earned` row — and only there (20260828000100).
   *
   * Keys resolve the badge through `badgeFor`. **The two strings come from
   * `awardAnnouncement` rather than from the payload** (2026-08-29): the earned tier's
   * name, and the threshold sentence explaining what was done for it. The payload's own
   * names are that function's fallback for a track this bundle predates, which is why
   * they are not carried separately here — a second copy is a second thing to disagree.
   *
   * `title` rides the announcement's name, which is what makes the sentence read
   * "Abisola earned the Whisper award" through the ordinary grammar.
   */
  award: {
    key: string;
    tierKey: string;
    /** The emphasised name: the earned tier, or the family name on a metal track. */
    title: string;
    /** "Wrote 20 comments" — the row's second line. Null for an unknown track. */
    achievement: string | null;
  } | null;
  /**
   * The goal, for a `goal_completed` row — and only there (20260829000200).
   *
   * Shaped like `award` above and for the same reason: the sentence slot carries the
   * goal's name ("their 2026 Movies goal"), and this is what the row needs to draw its
   * lead and route its tap. Null on every other type.
   */
  goal: { year: number; category: 'movies' | 'tv_seasons'; target: number } | null;
  /**
   * The people a `follow_added` row is about — and only there (`20260912000100`).
   *
   * **As far as *this* viewer is allowed to know**, which is the whole reason it is a list
   * rather than a name and a count on the row. `follow_activity_people` applies
   * `can_identify_profile` per caller, so a story about five follows arrives here holding
   * however many of them the reader may identify; the sentence and the sheet are both
   * built from this array, so neither can promise somebody the other refuses to show.
   *
   * Empty on every other type, and an empty array on a follow row means the row is
   * dropped — see `attachFollowPeople`.
   */
  followed: FollowedPerson[];
  /**
   * How many titles one Unranked sitting ranked (`ranking_batch` only, 20261020000100).
   * The row names the first and counts the rest, so the tail is this less one.
   */
  rankedCount: number | null;
  /**
   * How many titles one watchlist post holds (`watchlist_added` only, 20261125000100).
   * Null on a post written before grouping, which is a single title; the row names the
   * first title and counts the rest.
   */
  watchlistCount: number | null;
  /**
   * **An activity session** (20261130000900), or null for every other post, a legacy group
   * included. A session post's row names its newest title (`mediaItemId`, `title`), and this
   * says what was done to it and how the rest divide, so the sentence never claims every
   * title was ranked, or every title saved. Only on a post of two or more titles.
   */
  session: FeedSession | null;
  /**
   * The time the card prints: a session's latest activity, else `createdAt`. A session moves
   * to its latest activity in the Feed (its `causal_at`), so this is the time that matches
   * its place.
   */
  activityAt: string;
};

export type FeedSession = {
  /** What was done to the newest title, which the sentence names. */
  leadAction: 'ranked' | 'saved';
  total: number;
  ranked: number;
  saved: number;
  /** Changes whenever the session gains a member, even when the count does not. */
  version: string;
};

/** One person named by a follow story. Identity only: this is a discovery list. */
export type FollowedPerson = {
  id: string;
  username: string;
  name: string;
  avatarUri: string | null;
  /** True when the account is private, so the control offers Request rather than Follow. */
  isPrivate: boolean;
};

type Embedded<T> = T | T[] | null;

/**
 * The parent series of a season, which this read has always embedded for its title.
 *
 * It now carries two more columns, and they are the cheap half of the founder's
 * standardised subheading: TMDB publishes genres and a content rating on the *series*
 * and never on a season, so before this a feed row about `Severance, S2` had no genres
 * and no rating to print — not because they were unknown, but because they were one
 * join away on a join that was already being made.
 */
type ParentShape = {
  title: string | null;
  /** Both for the Feed card's artwork fallback (cinematic Feed, 2026-11-04). */
  backdrop_path?: string | null;
  poster_path?: string | null;
  genres: string[] | null;
  original_language: string | null;
  certification: string | null;
};

type MediaShape = {
  kind: MediaKind;
  title: string;
  season_number: number | null;
  release_date: string | null;
  poster_path: string | null;
  /** Optional: a fixture or an older embed without it reads as no backdrop. */
  backdrop_path?: string | null;
  genres: string[] | null;
  original_language: string | null;
  certification: string | null;
  runtime_minutes: number | null;
  episode_count: number | null;
  parent: Embedded<ParentShape>;
};

type ProfileShape = {
  username: string;
  display_name: string | null;
  avatar_path: string | null;
};

type FeedRow = {
  id: string;
  type: string;
  actor_id: string;
  media_item_id: string | null;
  created_at: string;
  /** Both 20260901000100. Optional for a bundle reading a database without them. */
  causal_at?: string | null;
  causal_step?: number | null;
  payload: {
    position?: number;
    category?: 'movies' | 'tv_seasons' | 'tv_shows';
    score?: number;
    /** A TV ranking update (20261114000300). */
    update?: boolean;
    /** A separately posted rewatch; see log_rewatch / payload.again. */
    again?: boolean;
    bucket?: Bucket;
    /**
     * ranking_batch rows (20261020000100): how many titles that sitting placed.
     * watchlist_added rows (20261125000100): how many titles that post holds.
     */
    count?: number;
    /**
     * B1225 W (20261225000100): a grouped post that manual removals inside its window left
     * with no member; `count` is then 0. The row, its conversation and its deep link stay,
     * and the page reader skips it (`isEmptiedGroup`).
     */
    empty?: boolean;
    sitting?: string;
    /**
     * An activity session (20261130000900): a grouped post whose rankings and saves share one
     * fixed half hour. `lead_action` is what was done to the newest title (the row's own
     * `media_item_id`), `ranked` / `saved` split `count`, and `last_activity_at` is the time
     * the card prints. Absent on every post written before sessions.
     */
    session?: boolean;
    lead_action?: 'ranked' | 'saved';
    ranked?: number;
    saved?: number;
    last_activity_at?: string;
    /** award_earned rows only (20260828000100). */
    award?: string;
    tier?: string;
    award_name?: string;
    tier_label?: string;
    goal_version?: number;
    /** goal_completed rows only (20260829000200). `category` is shared with rankings. */
    year?: number;
    target?: number;
  } | null;
  media_items: Embedded<MediaShape>;
  profiles: Embedded<ProfileShape>;
};

type NoteRow = {
  /** `user_media.id`, the review's own name (B1225). */
  id?: string | null;
  user_id: string;
  media_item_id: string;
  note: string;
  has_spoilers: boolean;
};

type CompanionRow = {
  tagger_id: string;
  media_item_id: string;
  profiles: Embedded<{ display_name: string | null; username: string }>;
};

/** One row of `follow_activity_people` (`20260912000100`). */
type FollowPersonRow = {
  event_id: string;
  user_id: string;
  username: string;
  display_name: string | null;
  avatar_path: string | null;
  visibility: string;
};

/**
 * PostgREST returns a to-one embed as an object and a to-many as an array, and
 * its generated types say array for both.
 *
 * Indexing `[0]` into the object therefore yields undefined and every fallback
 * fires at once — which is exactly how the feed came to read "Someone ranked a
 * title." on every row, including the user's own activity, where an unnamed
 * actor is impossible by construction.
 */
const one = <T>(value: Embedded<T>): T | null =>
  (Array.isArray(value) ? value[0] : value) ?? null;

/**
 * How many activities one page of the feed is.
 *
 * Twenty, for two reasons that pull in opposite directions and meet here. The list is a
 * `ScrollView` of full-height rows, not a virtualised list, so every row in a page is
 * mounted and every poster in it is fetched — which argues for a small page. And the
 * next page is requested a screenful before the reader reaches the end, so a page has to
 * be longer than a screen or the fetch starts the moment the previous one lands — which
 * argues for a large one. Twenty is roughly two phone screens of activity.
 *
 * **It was 30, fetched once, with no second page at all**, and that is the defect this
 * replaces: a reader whose network had produced 31 eligible activities saw the thirtieth
 * and then nothing, with no way to tell that from having reached the end.
 */
export const FEED_PAGE_SIZE = 20;

/**
 * Where the next page starts: the last row of the previous one, by the feed's own sort.
 *
 * All three keys, because the sort is `(causal_at desc, causal_step desc, id asc)` and a
 * cursor naming fewer of them cannot say "strictly after this row" — the three feed
 * events one ranking writes share a `causal_at` to the microsecond by construction
 * (20260901000100), so a timestamp alone would either re-serve them or skip them.
 */
export type FeedCursor = {
  causalAt: string;
  causalStep: number;
  id: string;
};

/** One page of the feed. `cursor` is null once the server has no more rows. */
export type FeedPage = {
  items: FeedItem[];
  cursor: FeedCursor | null;
};

/**
 * The viewer's feed, a page at a time.
 *
 * Keyset rather than `OFFSET`, and the reason is the one thing a social feed does
 * constantly: it grows at the top. Under `OFFSET`, an activity posted while the reader
 * is on page 2 shifts every later row down by one, and page 3 then re-serves a row page 2
 * already showed — a duplicate for every insert, and a skipped row for every delete. A
 * keyset asks "the rows after *this* row", which is a question a write at the top of the
 * list cannot change the answer to.
 *
 * The follow set is re-read on every page rather than threaded through the page params.
 * It is one indexed select against a table the reader owns half of, and holding it still
 * would mean somebody who followed an account mid-scroll kept paging through the old set
 * until they refreshed.
 */
export function useFeed(userId: string) {
  return useInfiniteQuery({
    queryKey: queryKeys.feed(userId),
    initialPageParam: null as FeedCursor | null,
    // React Query stops asking the moment this returns null, which is what makes
    // `hasNextPage` false at the true end — and what stops the bottom of the list from
    // requesting a page that does not exist.
    getNextPageParam: (last: FeedPage) => last.cursor,
    queryFn: async ({ pageParam }): Promise<FeedPage> => {
      const { data: follows, error: followsError } = await supabase
        .from('follows')
        .select('followee_id')
        .eq('follower_id', userId)
        .eq('state', 'approved');
      if (followsError) throw followsError;

      return activityPage(
        [userId, ...(follows ?? []).map((row) => row.followee_id)],
        FEED_PAGE_SIZE,
        pageParam,
        // Follow stories are Feed-only (`PROFILE_ACTIVITY_TYPES` says why), and the
        // reader's own are dropped here rather than filtered out of the query — see
        // `activityPage`.
        { types: FEED_ACTIVITY_TYPES, hideOwnFollows: userId },
      );
    },
  });
}

/**
 * Drop every page but the first, so a refresh re-reads one page instead of all of them.
 *
 * `refetch()` on an infinite query re-runs every page it is currently holding, in order:
 * somebody who had scrolled to page 5 and pulled to refresh would spend five round trips
 * to see what is new at the top. Trimming first makes the gesture mean what it looks like
 * — go back to the newest page — and it deliberately does **not** clear the entry, so the
 * rows already on screen stay drawn under the spinner instead of flashing to a skeleton.
 *
 * Nothing here touches the scroll position. Pull-to-refresh happens at the top of the
 * list by definition, so there is nothing below to preserve and nothing to jump.
 */
export function trimFeedToFirstPage(queryClient: QueryClient, userId: string) {
  queryClient.setQueryData(
    queryKeys.feed(userId),
    (old: { pages: FeedPage[]; pageParams: unknown[] } | undefined) =>
      old && old.pages.length > 1
        ? { pages: old.pages.slice(0, 1), pageParams: old.pageParams.slice(0, 1) }
        : old,
  );
}

/**
 * The loaded pages as one list, with any activity that appears twice kept once.
 *
 * The keyset makes a duplicate impossible between two *adjacent* pages, but not across a
 * refresh: `trimFeedToFirstPage` shortens the list, and the next page after that is read
 * against a first page that has moved. Deduping by `id` where the pages are joined is a
 * cheap total guarantee, and it is also what keeps React's keys unique — a duplicated key
 * is a rendering fault and not merely a cosmetic one.
 */
export function feedItems(pages: FeedPage[] | undefined): FeedItem[] {
  const seen = new Set<string>();
  const items: FeedItem[] = [];
  for (const page of pages ?? []) {
    for (const item of page.items) {
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      items.push(item);
    }
  }
  return items;
}

/**
 * One person's activity, for their profile.
 *
 * Deliberately not "filter the viewer's feed down to this actor", which is what the
 * profile did first and which is wrong in a way that looks like emptiness: the feed
 * query spans the viewer's *follow set*, so a public account they have not followed
 * has no rows in it at all, and every such profile would show an empty Recent
 * activity while the person plainly has some.
 *
 * Asking about the actor directly is also no less safe. `feed_events_read` is
 * `can_i_view(actor_id)`, so a private account the viewer does not follow returns
 * nothing here exactly as it does anywhere else — the authorisation was never coming
 * from the follow set, it was coming from the policy.
 *
 * ---------------------------------------------------------------------------
 * PAGED, ON THE FEED'S OWN KEYSET
 *
 * **It read five rows, once, with no second page** — the same defect `useFeed` was
 * given pages for, one screen later. A profile said "Recent activity" and meant "the
 * five most recent", and there was nothing on the page to tell that from a history five
 * events long. The founder's decision is that it continues as the reader scrolls.
 *
 * The cursor is `useFeed`'s, unchanged, and that reuse is safe for one specific reason
 * rather than by resemblance: this is the *same call* — `activityPage`, the same
 * projection, the same `(causal_at desc, causal_step desc, id asc)` order, the same
 * `feed_events_read` policy — narrowed to one actor by the argument the function already
 * took. A keyset is only valid over the sort it was built for, so a profile that ordered
 * its activity differently could not have this cursor; this one orders it identically.
 *
 * The page size is `FEED_PAGE_SIZE` rather than a second number. Twenty is what the
 * project already means by "a page of activity", the rows are the same rows, and a
 * profile-only constant would be a second thing to keep in step for no stated reason.
 * ---------------------------------------------------------------------------
 */
export function useActorActivity(actorId: string | null, limit = FEED_PAGE_SIZE) {
  return useInfiniteQuery({
    queryKey: ['actor-activity', actorId, limit],
    enabled: Boolean(actorId),
    initialPageParam: null as FeedCursor | null,
    // Null at the true end, which is what makes `hasNextPage` false and stops the
    // bottom of a profile asking for a page that does not exist.
    getNextPageParam: (last: FeedPage) => last.cursor,
    // `PROFILE_ACTIVITY_TYPES` by default, which is every type except follow stories: see
    // that constant for why a profile is not the place for one.
    queryFn: async ({ pageParam }): Promise<FeedPage> =>
      activityPage([actorId as string], limit, pageParam),
  });
}

/**
 * The profile's counterpart to {@link trimFeedToFirstPage}, and it exists for the same
 * reason: `refetch()` on an infinite query re-runs every page it holds, so pulling to
 * refresh a profile scrolled to page four would spend four round trips to see what is
 * new at the top.
 *
 * Keyed on `(actorId, limit)` because that is the query key, and the limit is a
 * parameter rather than a constant at the call site — passing it keeps this honest if a
 * caller ever asks for a different page size.
 *
 * Deliberately does not remove the entry: the rows already on screen stay drawn under
 * the spinner instead of flashing to a skeleton.
 */
export function trimActorActivityToFirstPage(
  queryClient: QueryClient,
  actorId: string | null,
  limit = FEED_PAGE_SIZE,
) {
  queryClient.setQueryData(
    ['actor-activity', actorId, limit],
    (old: { pages: FeedPage[]; pageParams: unknown[] } | undefined) =>
      old && old.pages.length > 1
        ? { pages: old.pages.slice(0, 1), pageParams: old.pageParams.slice(0, 1) }
        : old,
  );
}

/**
 * Everything an activity row needs, as one projection.
 *
 * Named rather than repeated because three reads now use it — the feed, one person's
 * activity, and one single event for the comment-thread page — and a projection that
 * drifts between them is three surfaces disagreeing about what an activity *is*. It was
 * inline when there were two callers in one function; a third caller in another function
 * is where that stops being safe.
 */
const ACTIVITY_SELECT =
  'id, type, actor_id, media_item_id, created_at, causal_at, causal_step, payload, ' +
  // The parent series, so a season can be named — and, since the founder standardised
  // the subheading, so it can be described and rated too. A self-join through parent_id,
  // which PostgREST resolves as an embed like any other, and a left one: a movie comes
  // back with `parent: null`.
  // `original_language` is here for the product genre and for nothing else: a
  // Japanese animated title is Anime rather than Animation (2026-08-30), and the
  // predicate needs the language as well as the genres. A season inherits its show's,
  // which is why the parent embed takes it too.
  // Named by its column, like `profiles:actor_id` below: feed_events has more than one
  // path to media_items (the grouped post's membership, 20261020000100), and a bare
  // `media_items(` is PGRST201, HTTP 300, whenever a second path exists (#209 QA).
  // `backdrop_path` on both, for the Feed card's wide artwork (cinematic Feed,
  // 2026-11-04) — and the parent's poster, which is a season card's last fallback.
  'media_items:media_item_id(kind, title,season_number, release_date, poster_path, backdrop_path, ' +
  'genres, original_language, certification, runtime_minutes, episode_count, ' +
  'parent:parent_id(title, genres, original_language, certification, backdrop_path, poster_path)), ' +
  'profiles:actor_id(username, display_name, avatar_path)';

/**
 * Where the next page begins, taken from the **raw row** rather than the hydrated item.
 *
 * That distinction is load-bearing. `hydrate` drops a row whose actor cannot be named, so
 * a cursor built from the items would rewind past every dropped row and serve the tail of
 * the page a second time.
 *
 * The two fallbacks are for a bundle reading a database written before 20260901000100.
 * Both columns are `not null` today; the fallbacks exist so such a row produces a cursor
 * rather than `undefined` in a filter.
 */
function cursorFor(row: FeedRow): FeedCursor {
  return {
    causalAt: row.causal_at ?? row.created_at,
    causalStep: row.causal_step ?? 0,
    id: row.id,
  };
}

/**
 * "Strictly after this row, in the feed's order", as one PostgREST `or`.
 *
 * The lexicographic expansion of `(causal_at desc, causal_step desc, id asc)`, written
 * out because PostgREST has no row-value comparison. Read down it: an older instant; or
 * the same instant and an earlier step; or the same instant and the same step, and a
 * later id. Every remaining row satisfies exactly one branch, which is what makes this
 * boundary neither skip a row nor repeat one — and the `id` branch is what makes it
 * total across the three rows one ranking writes in a single transaction.
 *
 * The timestamp is quoted so PostgREST takes it whole. It holds no comma and no
 * parenthesis, so it cannot break out of the `and(...)` grouping either way.
 */
function keyset(cursor: FeedCursor): string {
  const at = `"${cursor.causalAt}"`;
  return [
    `causal_at.lt.${at}`,
    `and(causal_at.eq.${at},causal_step.lt.${cursor.causalStep})`,
    `and(causal_at.eq.${at},causal_step.eq.${cursor.causalStep},id.gt.${cursor.id})`,
  ].join(',');
}

/**
 * One page of activity, hydrated, with the cursor for the next one.
 *
 * The loop is here for a single case and is bounded because of it: `hydrate` drops rows,
 * so a page can come back full from the server and empty after hydration. Returning that
 * as it stands would end the feed on a page of nothing — `hasNextPage` would still be
 * true, but a page that adds no rows adds no scroll, and so nothing would ever ask for
 * the one after it. Four reads is far past anything a healthy database produces (a
 * dropped row means a broken join, or a policy hiding a row it should not), and the bound
 * is what stops a pathological account spinning here.
 */
async function activityPage(
  actorIds: string[],
  limit: number,
  cursor: FeedCursor | null,
  {
    types = PROFILE_ACTIVITY_TYPES,
    hideOwnFollows,
  }: { types?: readonly ActivityType[]; hideOwnFollows?: string } = {},
): Promise<FeedPage> {
  if (!actorIds.length) return { items: [], cursor: null };

  const items: FeedItem[] = [];
  let next = cursor;
  for (let read = 0; read < 4; read += 1) {
    const rows = await activityRows(actorIds, limit, next, types);
    /**
     * A short page is the end of the feed, and it is the only end signal there is:
     * asking for one row more than needed, to find out, would cost a round trip on
     * every page to save one at the very last.
     *
     * **From the raw rows, before anything is dropped.** Both filters below shorten the
     * list, and a cursor taken after them would rewind past every dropped row and serve
     * the tail of this page again — the same rule `cursorFor`'s own header states.
     */
    next = rows.length === limit ? cursorFor(rows[rows.length - 1] as FeedRow) : null;
    /**
     * **The reader's own follow stories, out** (§A10, last line).
     *
     * The Feed's actor set is the reader plus the people they follow, which is what puts
     * their own rankings in their own feed — and that is right for a ranking and wrong for
     * a follow: "You followed Ravi and 4 others" is the app telling somebody what they
     * just did. Dropped here rather than in the query because PostgREST is already
     * spending its one top-level `or` on the keyset, and a second `or` would be `AND`ed
     * with it into a predicate neither clause means.
     *
     * Costs at most one wasted row an hour per reader, which is what the aggregation
     * window bounds it to.
     */
    /**
     * **And a grouped post that manual removals emptied** (B1225 W): its row stays for its
     * conversation and deep link, but there is nothing to draw. Dropped here with the follow
     * stories, after the cursor, so the page boundary never moves.
     */
    const shown = rows.filter((row) => !isEmptiedGroup(row));
    const kept = hideOwnFollows
      ? shown.filter((row) => !(row.type === 'follow_added' && row.actor_id === hideOwnFollows))
      : shown;
    items.push(...(await hydrate(kept)));
    if (items.length || !next) break;
  }
  return { items, cursor: next };
}

/**
 * **A grouped post with nothing left to draw** (B1225 W, 20261225000100).
 *
 * A removal inside a session's open window takes the title out of its post, and the last
 * one leaves the post with no member. The server keeps the row (its id, its reactions and
 * comments, every link to it) and marks it `empty` with a count of 0; the Feed and the
 * profile's Recent activity skip it. Both marks are required, so a later writer that puts a
 * member back and only moves the count still has its post drawn.
 */
function isEmptiedGroup(row: FeedRow) {
  return (
    (row.type === 'watchlist_added' || row.type === 'ranking_batch') &&
    row.payload?.empty === true &&
    row.payload?.count === 0
  );
}

/** The shared read. `actorIds` is a filter, never the authorisation. */
async function activityRows(
  actorIds: string[],
  limit: number,
  cursor: FeedCursor | null,
  types: readonly ActivityType[],
): Promise<FeedRow[]> {
  const rows = supabase.from('feed_events').select(ACTIVITY_SELECT);

  const { data, error } = await (cursor ? rows.or(keyset(cursor)) : rows)
    .in('actor_id', actorIds)
    .in('type', [...types])
    /**
     * **Three keys, and the last two are what make one action read in order**
     * (20260901000100, corrected 20260902000100).
     *
     * Ranking a film can complete a goal and earn an award, and all three rows have to
     * sit together in one place and in one order. Two different reasons, which is why
     * one key was not enough:
     *
     *   - **an award is written in the ranking's own transaction**, so `created_at` —
     *     which defaults to `now()`, and `now()` is transaction time — is identical to
     *     the microsecond. On a single sort key the order was then whatever the plan
     *     returned, and it moved between refetches and across page boundaries.
     *     `causal_step` is the writers stating it: 0 the act, 1 the goal it
     *     completed, 2 and up the awards it earned.
     *   - **a goal is not.** It is completed by a watch date, `log_watched` posts no
     *     activity of its own, and the completion commits seconds *after* the ranking.
     *     That is a real later timestamp and no tiebreak can reach it, so the row
     *     carries `causal_at`: its own instant, except that a completion inherits the
     *     timestamp of the activity it belongs under, which is what keeps the group
     *     together. `created_at` is untouched and is still what `relativeTime` draws.
     *
     * **`causal_step` DESCENDS, and that is the 2026-08-30 correction.** It ascended,
     * which put the ranking at the top of its own group and the award it earned beneath
     * it. This feed is **reverse chronological**: the award happened *after* the ranking
     * that earned it, so newest-first puts it *above*.
     *
     *     Suraj earned the Hitchhiker award       causal_step 2 -- the later event
     *     Suraj ranked Fullmetal Alchemist, S1    causal_step 0 -- the act that caused it
     *
     * The earlier pass reasoned "cause before consequence", which is the right order for
     * a sentence and the wrong one for a list read newest downwards. Descending states
     * the same causal fact -- a higher step is a later event -- in the direction the list
     * is actually read, and two awards earned by one action keep the fixed order
     * `_maybe_award_unlocks` gave them.
     *
     * `id` last makes the sort **total** — it is a primary key — which is what
     * pagination and refetch need. Two rows the first two keys cannot separate would
     * otherwise be free to swap between pages and drop or duplicate an activity.
     */
    .order('causal_at', { ascending: false })
    .order('causal_step', { ascending: false })
    .order('id', { ascending: true })
    .limit(limit);
  if (error) throw error;

  return (data ?? []) as unknown as FeedRow[];
}

/**
 * One activity, by its id.
 *
 * Exists for the comment-thread page, and it cannot be expressed as a filter over
 * `activityBy`: a notification is about the reader's **own** activity, which never
 * appears in their own feed — the feed spans the people they follow. Filtering a list
 * that structurally cannot contain the row is how the old routing concluded there was no
 * per-event surface to send anybody to.
 *
 * **The authorisation is `feed_events_read`, which is `can_i_view(actor_id)`, and nothing
 * here adds to it.** A row the caller may not see simply does not come back, and the
 * caller renders "This conversation is no longer available." That is the same silence a
 * deleted event gives, which is what stops a notification deep link confirming that a
 * particular activity exists on an account that has since gone private.
 *
 * `.limit(1)` and not `.single()`: `single()` treats no rows as an *error*, and an
 * unavailable conversation is an ordinary outcome on this path rather than a fault.
 */
async function oneActivity(eventId: string, followed = false): Promise<FeedItem | null> {
  const { data, error } = await supabase
    .from('feed_events')
    .select(ACTIVITY_SELECT)
    .eq('id', eventId)
    // The profile set, which is the right one here: this exists for the comment-thread
    // page, and a follow story carries no comments to open one from.
    .in('type', [...PROFILE_ACTIVITY_TYPES])
    .limit(1);
  if (error) throw error;

  const items = await hydrate((data ?? []) as unknown as FeedRow[]);
  if (items[0] || followed) return items[0] ?? null;

  /**
   * **A link to an activity that is now shown through a group** (20261128000100, Codex,
   * PR 313). The row is hidden, never deleted, so an old link finds nothing; the server
   * says which visible group shows it, if this reader may see that group, and the page
   * opens the group instead. Once only: a group is never itself shown through another.
   */
  const { data: groupId, error: lookupError } = await supabase.rpc('feed_event_presentation', {
    p_event_id: eventId,
  });
  if (lookupError || typeof groupId !== 'string') return null;
  return oneActivity(groupId, true);
}

/**
 * The activity a comment notification is about, with its note and companions.
 *
 * Keyed by the viewer as well as the event, like every viewer-relative key in this app:
 * what a reader may see of one activity genuinely differs between accounts, and a key
 * without the account serves one reader another's answer after a switch on a shared
 * device (reviews 6, 10 and 10b).
 */
export function useActivityEvent(eventId: string | null, viewerId: string) {
  return useQuery({
    queryKey: ['activity-event', viewerId, eventId],
    enabled: Boolean(eventId),
    queryFn: () => oneActivity(eventId as string),
  });
}

/**
 * The award a row is about, resolved once.
 *
 * A named helper rather than an inline ternary because `hydrate` reads it twice — for
 * the sentence's emphasised slot and for the row's own award object — and two inline
 * copies of the same condition are two places for the fallback chain to drift.
 */
function award(row: FeedRow): FeedItem['award'] {
  if (row.type !== 'award_earned' || !row.payload?.award || !row.payload?.tier) return null;
  const said = awardAnnouncement(
    {
      key: row.payload.award,
      tierKey: row.payload.tier,
      name: row.payload.award_name ?? null,
      tierLabel: row.payload.tier_label ?? null,
      goalVersion: row.payload.goal_version ?? 2,
    },
    // The feed's own last resort. Its sentence is "Abisola earned the … award", where
    // "a new Award" would read as a title nobody has heard of.
    'bingd Award',
  );
  return {
    key: row.payload.award,
    tierKey: row.payload.tier,
    title: said.title,
    achievement: said.achievement,
  };
}

/**
 * A session post's summary (20261130000900), from the row alone, so the sentence is right on
 * the first frame and never waits for the rail. Null for a single title and for any post the
 * server did not write as a session, which keeps its legacy treatment.
 */
export function sessionOf(row: Pick<FeedRow, 'type' | 'payload' | 'created_at'>): FeedSession | null {
  const payload = row.payload;
  if (row.type !== 'ranking_batch' && row.type !== 'watchlist_added') return null;
  if (payload?.session !== true || typeof payload.count !== 'number') return null;
  const total = Math.trunc(payload.count);
  if (!(total > 1)) return null;
  const ranked = typeof payload.ranked === 'number' ? Math.trunc(payload.ranked) : null;
  const saved = typeof payload.saved === 'number' ? Math.trunc(payload.saved) : null;
  const leadAction =
    payload.lead_action === 'saved' || payload.lead_action === 'ranked'
      ? payload.lead_action
      : row.type === 'watchlist_added'
        ? 'saved'
        : 'ranked';
  return {
    leadAction,
    total,
    // A row that predates the split is one family, by its type.
    ranked: ranked ?? (row.type === 'ranking_batch' ? total : 0),
    saved: saved ?? (row.type === 'watchlist_added' ? total : 0),
    version: `${total}:${payload.last_activity_at ?? row.created_at}`,
  };
}

/** Rows to items: the actor rule, the season naming, the notes and the companions. */
async function hydrate(rows: FeedRow[]): Promise<FeedItem[]> {
  const items: FeedItem[] = [];

  for (const row of rows) {
    const profile = one(row.profiles);
    const media = one(row.media_items);

    // An activity item whose subject is "Someone" is not an activity item.
    // An unresolvable actor means a failed join or a policy hiding a row
    // that should be visible, and absorbing that behind a plausible
    // fallback is what let the bug above survive to a screenshot. A feed
    // with three items is honest; five, two of them about nobody, is not.
    const actorName = profile?.display_name || profile?.username;
    if (!actorName) continue;

    // Resolved once, here, against the parent embed above. `productGenres` is the
    // same helper the title page and the collection filter use, so a season's genres
    // mean one thing across the app rather than "whatever this query happened to
    // select" -- and an anime season reads Anime on every one of them.
    const parent = media ? one(media.parent) : null;
    const subject = media
      ? {
          kind: media.kind,
          genres: media.genres,
          language: media.original_language,
          certification: media.certification,
          parent: parent
            ? {
                genres: parent.genres,
                language: parent.original_language,
                certification: parent.certification,
              }
            : null,
        }
      : null;

    items.push({
      id: row.id,
      type: row.type as FeedItem['type'],
      actorId: row.actor_id,
      actorUsername: profile?.username ?? '',
      actorName,
      actorAvatarUri: avatarUri(profile?.avatar_path),
      mediaItemId: row.media_item_id,
      kind: media?.kind ?? null,
      // For an award the "title" is the award's name — the sentence slot is the
      // same slot, and "Abisola earned Movie Muncher" is the founder's copy.
      title: media
        ? compactName({
            kind: media.kind,
            title: media.title,
            seriesTitle: parent?.title ?? null,
            seasonNumber: media.season_number,
          })
        : row.type === 'award_earned'
          ? // The earned tier, resolved from `tracks.ts`. `awardAnnouncement` falls back
            // to the payload's names and finally to "bingd Award", so this slot is never
            // a track key and never empty.
            (award(row)?.title ?? 'bingd Award')
          : // And for a goal it is the goal's own name, so the sentence reads
            // "Abisola hit their 2026 Movies goal" through the same three slots.
            row.type === 'goal_completed' &&
            row.payload?.year &&
            (row.payload?.category === 'movies' || row.payload?.category === 'tv_seasons')
            ? `${row.payload.year} ${GOAL_LABEL[row.payload.category]} goal`
            : null,
      year: media?.release_date ? Number(media.release_date.slice(0, 4)) : null,
      posterPath: media?.poster_path ?? null,
      backdropPath: media?.backdrop_path ?? null,
      parentBackdropPath: parent?.backdrop_path ?? null,
      parentPosterPath: parent?.poster_path ?? null,
      genres: subject ? productGenres(subject) : [],
      certification: subject ? effectiveCertification(subject) : null,
      runtimeMinutes: media?.runtime_minutes ?? null,
      episodeCount: media?.episode_count ?? null,
      createdAt: row.created_at,
      ...(row.type === 'award_earned' ? { awardMoment: row.causal_at ?? row.created_at } : {}),
      position: row.payload?.position ?? null,
      score: row.payload?.score ?? null,
      bucket: row.payload?.bucket ?? null,
      category: row.payload?.category ?? null,
      update: row.type === 'title_ranked' && row.payload?.update === true,
      isRewatch: row.type === 'title_ranked' && row.payload?.again === true,
      note: null,
      companions: [],
      watchNumber: null,
      // Filled by `attachFollowPeople` below, per viewer, and only on a follow row.
      followed: [],
      rankedCount:
        row.type === 'ranking_batch' && typeof row.payload?.count === 'number'
          ? row.payload.count
          : null,
      watchlistCount:
        row.type === 'watchlist_added' && typeof row.payload?.count === 'number'
          ? row.payload.count
          : null,
      session: sessionOf(row),
      activityAt:
        row.payload?.session === true && typeof row.payload?.last_activity_at === 'string'
          ? row.payload.last_activity_at
          : row.created_at,
      award: award(row),
      goal:
        row.type === 'goal_completed' &&
        row.payload?.year &&
        // A goal counts films or seasons; a whole show is never a goal category.
        (row.payload?.category === 'movies' || row.payload?.category === 'tv_seasons')
          ? {
              year: Number(row.payload.year),
              category: row.payload.category,
              target: Number(row.payload.target ?? 0),
            }
          : null,
    });
  }

  /**
   * Notes and companions attach to activities about having *watched* the thing, and
   * to no others.
   *
   * Both are matched on (actor, media item) rather than on event id, deliberately and
   * for good reasons documented below — a note is read live so its author can retract
   * it, a tag is read live so the tagged person can withdraw it. The cost of that key
   * is that it cannot tell one of an actor's events about a title from another, so a
   * `watchlist_added` row for a film its actor later watched would inherit the review
   * and the companions of the watching. "Suraj added Dune to their watchlist with
   * Anna", under a note calling it the best thing he saw all year.
   *
   * Filtering the input is the whole fix, and it also narrows the two queries.
   */
  const watched = items.filter((item) => isWatchActivity(item.type));
  // Title-level public enrichments stay on the post they belong to. A backdated viewing
  // may change the ordinal. The post's payload still identifies a rewatch, whose own
  // companions are owner-only.
  const titleLevel = watched.filter((item) => !item.isRewatch);
  const follows = items.filter((item) => item.type === 'follow_added');
  /**
   * **`title_ranked`, and a sitting that placed exactly one title.**
   *
   * `_rank_finalize` is the only writer of a payload carrying a score, so everything here
   * has none and borrows the live one below. The rule is still narrow on purpose: scoring
   * the other watch activities would put a number on rows that have never had one — a
   * `season_completed` card would suddenly assert a rating.
   *
   * **The single-title sitting** (founder, production QA, 2026-09-25: *Solo: A Star Wars
   * Story*). Ranking one title through the Unranked flow produced a card with the poster,
   * the avatar and the sentence of an ordinary ranking post and **no badge**, because a
   * `ranking_batch` payload is `{count, sitting}` and carries no score. A reader should
   * not be able to tell which door a single ranking came through, so it borrows the live
   * score exactly as a pre-snapshot `title_ranked` post does.
   *
   * **Only at `count === 1`.** Above that the representative title is a stand-in for a
   * set, and one of its scores on the row would read as the sitting's — so the grouped
   * treatment keeps no badge, and the *N more* tail is what the row offers instead.
   */
  const ranked = items.filter(
    (item) =>
      Boolean(item.mediaItemId) &&
      (item.type === 'title_ranked' ||
        (item.type === 'ranking_batch' && (item.rankedCount ?? 1) === 1)),
  );
  // The posts of one viewing: a rewatch's, and a first ranking's (which names no watch).
  const perWatch = watched.filter((item) => item.isRewatch || item.type === 'title_ranked');
  const [, , , , watchScores, watchReviews] = await Promise.all([
    attachNotes(titleLevel),
    attachCompanions(titleLevel),
    attachScores(ranked),
    attachFollowPeople(follows),
    readWatchScores(ranked),
    readWatchReviews(perWatch),
  ]);
  // After the title notes, because a title review is never replaced by a watch's.
  applyWatchReviews(perWatch, watchReviews);
  // After the live scores, because a superseded viewing's frozen score replaces them.
  applyWatchScores(ranked, watchScores);

  /**
   * **A follow story with nobody the reader may see is not a row.**
   *
   * The one place in this function where an item is dropped for a reason other than an
   * unresolvable actor, and it is the same kind of reason: a row whose sentence would read
   * "Abi followed" is not an activity item. It happens legitimately — a story about one
   * person who has since blocked the reader, or a story whose only member is the reader
   * themselves, which `follow_activity_people` excludes because a Follow control pointed at
   * yourself cannot exist.
   *
   * Dropping rather than substituting a count is the §A12 rule enforced at the last
   * moment it can be: nothing about a member the viewer may not identify reaches the
   * screen, not even the fact that there was one.
   */
  return items.filter((item) => item.type !== 'follow_added' || item.followed.length > 0);
}

/**
 * Public notes for the events just read, in one round trip.
 *
 * `public_notes` takes both filters and applies them together, so this asks for
 * "notes by these authors on these titles" and matches the pairs up here. The
 * cross-product is a superset of what is wanted and every row in it is one the
 * caller may read, so the only cost is a few rows that find no home.
 *
 * A failure here is swallowed rather than propagated. A note is an enrichment of an
 * activity item; losing the whole feed because the note read failed would trade a
 * small absence for a total one.
 */
export async function attachNotes(items: FeedItem[]) {
  const authors = [...new Set(items.map((item) => item.actorId))];
  const titles = [...new Set(items.map((item) => item.mediaItemId).filter(Boolean))] as string[];
  if (!authors.length || !titles.length) return;

  const { data, error } = await supabase.rpc('public_notes', {
    p_user_ids: authors.slice(0, 50),
    p_media_item_ids: titles.slice(0, 50),
    p_limit: 100,
  });
  if (error || !data) return;

  const byPair = new Map<string, { note: FeedNote; id: string | undefined }>();
  for (const row of data as NoteRow[]) {
    byPair.set(`${row.user_id}:${row.media_item_id}`, {
      note: { text: row.note, hasSpoilers: row.has_spoilers },
      id: row.id || undefined,
    });
  }

  for (const item of items) {
    if (!item.mediaItemId) continue;
    const found = byPair.get(`${item.actorId}:${item.mediaItemId}`);
    item.note = found?.note ?? null;
    // The review's own name travels with it, and never outlives it (B1225).
    item.noteId = found?.id;
  }
}

/** One row of `watch_reviews_for_posts` (20261218000100). */
type WatchReviewRow = {
  event_id: string;
  /** That viewing's `watch_events.id`, the review's own name (B1225). */
  watch_event_id?: string | null;
  note: string;
  has_spoilers: boolean;
};

/**
 * **A post of one viewing carries that viewing's own review** (B403R, founder, 2026-12-18).
 *
 * A rewatch post shows only what its author shared about that viewing, read by event id,
 * so B's post never shows A's text and a private C's post shows none. The first ranking's
 * post, which names no watch, is the first watch's: it shows that viewing's shared review
 * only when the title has no public review for `attachNotes` to put there. Public only: the
 * server answers no private viewing, the author's own included.
 *
 * One batched read for the page, in the same `Promise.all` as the others, so it adds no
 * wait. A failed read, or a server without the function, leaves the posts as before.
 */
async function readWatchReviews(items: FeedItem[]): Promise<WatchReviewRow[]> {
  const ids = items.map((item) => item.id).slice(0, 50);
  if (!ids.length) return [];
  try {
    const { data, error } = await supabase.rpc('watch_reviews_for_posts', { p_event_ids: ids });
    if (error || !Array.isArray(data)) return [];
    return data as WatchReviewRow[];
  } catch {
    // An enrichment: a thrown read must not take the page down with it.
    return [];
  }
}

export function applyWatchReviews(items: FeedItem[], rows: readonly WatchReviewRow[]) {
  const byEvent = new Map(rows.map((row) => [row.event_id, row]));
  for (const item of items) {
    const row = byEvent.get(item.id);
    if (!row) continue;
    // A rewatch post never carries the title's review; any other keeps the one it has.
    if (item.isRewatch || !item.note) {
      item.note = { text: row.note, hasSpoilers: row.has_spoilers };
      item.noteId = row.watch_event_id || undefined;
    }
  }
}

/** One row of `public_scores` (`20261002000100`). */
type ScoreRow = {
  user_id: string;
  media_item_id: string;
  category: 'movies' | 'tv_seasons' | 'tv_shows';
  bucket: Bucket;
  position: number;
  score: number;
};

/**
 * The **current** score, band and ordinal for the ranking rows on this page, in one
 * round trip (`20261002000100`).
 *
 * The badge on a ranking card is a claim about what its owner thinks of the film, and
 * the payload it used to come from is a record of what they thought when they placed
 * it. Those two are the same number only until the next thing they rank: a score is a
 * position *within a band*, so one insertion re-scores the whole band, and a correction
 * — which posts no new activity at all (20260826000500, 20261001000100) — changes the
 * number with no new payload to carry it. The founder's report was the second case; the
 * first is quietly true of almost every card older than the reader's last ranking.
 *
 * One call for the page, in the same `Promise.all` as the notes and the comment counts,
 * so this costs no round trip the feed was not already waiting on. The server does one
 * `band_bounds` per distinct (person, category, band) named by the page rather than one
 * per row — a ranking read per card is exactly the N+1 the feed's pagination work was
 * done to avoid.
 *
 * ---------------------------------------------------------------------------
 * A FAILED READ KEEPS THE SNAPSHOT; A SUCCESSFUL ONE IS BELIEVED ABSOLUTELY
 *
 * The distinction is the whole of the error handling, and it is not the shape
 * `attachNotes` uses, which clears to null either way.
 *
 *   · **The read failed** — offline, a policy error, or a bundle talking to a backend
 *     older than this migration, which is every deployment until it is applied. Nothing
 *     is known, so nothing is changed and the card keeps the payload snapshot it has
 *     always drawn. An app running ahead of its database degrades to the old behaviour
 *     rather than to a feed of blank badges.
 *
 *   · **The read succeeded and the pair is absent** — the actor no longer has this
 *     title ranked. `rank_unrank` leaves the activity standing (20260818000100
 *     deliberately left that path alone), so the row still says "ranked" and there is
 *     no rating behind it. The badge goes. A number nobody holds any more is the exact
 *     false claim this function exists to stop.
 */
async function attachScores(items: FeedItem[]) {
  const actors = [...new Set(items.map((item) => item.actorId))];
  const titles = [...new Set(items.map((item) => item.mediaItemId).filter(Boolean))] as string[];
  if (!actors.length || !titles.length) return;

  const { data, error } = await supabase.rpc('public_scores', {
    // The server refuses more than fifty per filter; a page is twenty events, so these
    // slices are a floor under a pathological caller rather than a real limit.
    p_user_ids: actors.slice(0, 50),
    p_media_item_ids: titles.slice(0, 50),
  });
  if (error || !data) return;

  const byPair = new Map<string, ScoreRow>();
  for (const row of data as ScoreRow[]) {
    byPair.set(`${row.user_id}:${row.media_item_id}`, row);
  }

  for (const item of items) {
    if (!item.mediaItemId) continue;
    const live = byPair.get(`${item.actorId}:${item.mediaItemId}`);
    // No longer ranked: the post still says "ranked", but no number stands behind it.
    if (!live) {
      item.score = null;
      item.bucket = null;
      item.position = null;
      continue;
    }
    /**
     * **Ranked: the post shows its own watch's score** (founder delta QA, 2026-09-21).
     * `payload.score` is the score of the watch this post is about. The server keeps the
     * MOST RECENT watch's post in step with a pure Edit ranking
     * (20261016000100) and leaves every earlier watch's post frozen, so this reads the
     * payload and never the live score — a band that grew cannot move any card.
     *
     * Only a post written before the snapshot existed (no `payload.score`) borrows the
     * live score, score and band together.
     */
    if (item.score === null || item.score === undefined) {
      item.score = Number(live.score);
      item.bucket = live.bucket;
      item.position = live.position;
    }
  }
}

/** One row of `feed_watch_scores` (`20261014000100`). */
type WatchScoreRow = {
  event_id: string;
  score: number | string | null;
  bucket: Bucket | null;
  watch_number: number | null;
};

/**
 * **A post keeps its own viewing's score** (founder QA, 2026-09-21).
 *
 * Watch Heat (8.0), watch it again and re-rank it (8.5): the first post stays 8.0 and
 * the second reads 8.5, and neither moves when the reader later updates their rating. The
 * server answers only for titles with two or more viewings, with each post's own frozen
 * score and band (20261015000100) and the watch number the card prints.
 *
 * Read in the same `Promise.all` as the live scores, so it costs no extra wait. A failed
 * read — or a backend without the function — changes nothing: the live score stands.
 */
async function readWatchScores(items: FeedItem[]): Promise<WatchScoreRow[]> {
  const ids = items.map((item) => item.id).slice(0, 50);
  if (!ids.length) return [];
  try {
    const { data, error } = await supabase.rpc('feed_watch_scores', { p_event_ids: ids });
    if (error || !Array.isArray(data)) return [];
    return data as WatchScoreRow[];
  } catch {
    // An enrichment: a thrown read must not take the page down with it.
    return [];
  }
}

export function applyWatchScores(items: FeedItem[], rows: readonly WatchScoreRow[]) {
  const byEvent = new Map(rows.map((row) => [row.event_id, row]));
  for (const item of items) {
    const row = byEvent.get(item.id);
    if (!row) continue;
    item.watchNumber = row.watch_number !== null && row.watch_number >= 2 ? row.watch_number : null;
    if (row.score !== null && row.bucket !== null) {
      // Score and band together, as `attachScores` insists. The live ordinal is not this
      // viewing's, so it goes rather than sitting beside a number it does not describe.
      item.score = Number(row.score);
      item.bucket = row.bucket;
      item.position = null;
    }
  }
}

/**
 * Watch tags for the events just read, in one round trip.
 *
 * A plain select rather than an RPC: `watch_tags_read` resolves through
 * `watch_tag_visible(id)`, which already folds the block, the tagged person's removal
 * and the tagger's profile visibility into one answer. A tag this viewer may not see
 * simply does not come back, and nothing here has to know why.
 *
 * Swallowed on failure for the same reason the notes are — a companion line is an
 * enrichment, and losing the feed over one is a bad trade.
 */
async function attachCompanions(items: FeedItem[]) {
  const taggers = [...new Set(items.map((item) => item.actorId))].slice(0, 50);
  const titles = [
    ...new Set(items.map((item) => item.mediaItemId).filter(Boolean)),
  ].slice(0, 50) as string[];
  if (!taggers.length || !titles.length) return;

  const { data, error } = await supabase
    .from('watch_tags')
    .select('tagger_id, media_item_id, profiles:tagged_id(display_name, username)')
    .in('tagger_id', taggers)
    .in('media_item_id', titles)
    // Belt as well as braces: `watch_tag_visible` already hides a withdrawn tag from
    // everyone, so this filter changes no result. It is here so that a reader of
    // this query does not have to know that to know the list is the live one.
    .eq('removed_by_tagger', false);
  if (error || !data) return;

  const byPair = new Map<string, string[]>();
  for (const row of data as unknown as CompanionRow[]) {
    const profile = one(row.profiles);
    const name = profile?.display_name || profile?.username;
    if (!name) continue;
    const key = `${row.tagger_id}:${row.media_item_id}`;
    byPair.set(key, [...(byPair.get(key) ?? []), name]);
  }

  for (const item of items) {
    if (!item.mediaItemId) continue;
    item.companions = byPair.get(`${item.actorId}:${item.mediaItemId}`) ?? [];
  }
}

/**
 * The people the follow stories on this page are about, in one round trip.
 *
 * `follow_activity_people` is the only read path into `feed_follow_targets`, which has row
 * security on and no policy (`20260912000100`): the predicate that decides who may be
 * named — `can_identify_profile` — is server-only, and a policy expression cannot call it.
 * So this is a definer RPC taking event ids and no viewer, and everything about *who* is
 * decided there rather than here. Nothing in this file filters people, and there is no
 * client path that could start.
 *
 * One call for the whole page rather than one per row, which matters more here than it
 * looks: the RPC resolves `can_identify_profile` per person, so a row-at-a-time version
 * would be a request per follow story and the aggregation window exists precisely so a
 * social session produces several of them.
 *
 * Swallowed on failure, exactly as the notes and the companions are — with one difference
 * that is the point rather than an accident: a story whose people did not load ends up
 * with an empty array, and `hydrate` drops it. So a failed enrichment costs the reader a
 * row they cannot act on, never a row that says "Abi followed" and nothing else.
 */
async function attachFollowPeople(items: FeedItem[]) {
  if (!items.length) return;

  const { data, error } = await supabase.rpc('follow_activity_people', {
    // The server caps this at fifty; a page of the feed is twenty events, so the slice is
    // a floor under a pathological caller rather than a real limit.
    p_event_ids: items.map((item) => item.id).slice(0, 50),
    /**
     * There is no `p_limit`, and since `20260912000400` there is no such argument to pass.
     *
     * The first version of this tranche had one, defaulting to a number: the client took
     * whatever page came back and derived an exact "and 24 others" from its length, which is
     * a row lying about a set the sheet cannot show. Two attempts to make the limit agree
     * with the story's own ceiling both failed — a literal disagreed the moment the ceiling
     * was configured differently, and reading the configuration disagreed across *time*,
     * because a story built at fifty and read at ten is forty members silently dropped.
     *
     * So the reader truncates nothing and the count below can be exact. The bound is the
     * writer's: `_post_follow_activity` stops appending at `feed.follow_story_max_people`,
     * which is why this stays a small read.
     */
  });
  if (error || !data) return;

  const byEvent = new Map<string, FollowedPerson[]>();
  for (const row of data as FollowPersonRow[]) {
    const name = row.display_name || row.username;
    if (!name) continue;
    byEvent.set(row.event_id, [
      ...(byEvent.get(row.event_id) ?? []),
      {
        id: row.user_id,
        username: row.username,
        name,
        avatarUri: avatarUri(row.avatar_path),
        isPrivate: row.visibility === 'private',
      },
    ]);
  }

  for (const item of items) {
    // The server orders by when each follow joined the story, so the name in the
    // sentence's emphasised slot is stable across refetches.
    item.followed = byEvent.get(item.id) ?? [];
  }
}
