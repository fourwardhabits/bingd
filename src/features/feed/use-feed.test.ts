import { act, waitFor } from '@testing-library/react-native';

import { renderHookWithProviders } from '@/test-utils/render';

import { feedItems, FEED_PAGE_SIZE, useActorActivity, useFeed } from './use-feed';

let mockFeedRows: unknown[] = [];
let mockNoteRows: unknown[] = [];
let mockWatchTagRows: unknown[] = [];
let mockNoteError: unknown = null;
/** `follow_activity_people`'s answer: who a follow story is about, for *this* viewer. */
let mockFollowPeopleRows: unknown[] = [];
let mockFollowPeopleError: unknown = null;
/**
 * `public_scores`' answer: what each actor rates each title **now** (20261002000100).
 *
 * `null` rather than `[]` is the third state and it is the one the fallback turns on —
 * it stands for a read that did not happen, which is an offline device or, until the
 * migration is applied everywhere, a bundle talking to an older backend. An empty array
 * is a read that happened and found no ranking.
 */
let mockScoreRows: unknown[] | null = [];
let mockScoreError: unknown = null;
/** `feed_watch_scores`' answer (20261014000100); `null` is a failed read. */
let mockWatchScoreRows: unknown[] | null = [];
/** `watch_reviews_for_posts`' answer (20261218000100); `null` is a server without it. */
let mockWatchReviewRows: unknown[] | null = null;
const rpcCalls: { name: string; args: Record<string, unknown> }[] = [];
/**
 * Every `.order()` the feed asks for, per table.
 *
 * Recorded rather than discarded, because the ordering **is** the contract here. The
 * rows come back from a stub in whatever order the fixture wrote them, so no assertion
 * over the returned array could tell a correct sort from a missing one -- the sort
 * happens in PostgreSQL. What this file can prove is which clause was requested, and
 * `supabase/tests/physical-qa.test.mjs` proves what that clause does to real rows.
 * Together they are the property; on its own neither is.
 */
const orderCalls: Record<string, { column: string; ascending: boolean }[]> = {};

/**
 * Every read of `feed_events`, in order, with what the caller asked for.
 *
 * Recorded because pagination *is* the request: no assertion over the rows a stub
 * returned could tell a page-2 read from a repeated page-1 read. What this file can
 * prove is the filter, the projection and the limit on each successive read, and that
 * page 2's differs from page 1's in exactly one clause.
 */
type MockFeedRead = {
  select: string | null;
  or: string | null;
  in: Record<string, unknown[]>;
  limit: number | null;
};
const mockFeedReads: MockFeedRead[] = [];

/**
 * What the next read of `feed_events` returns, one entry per read.
 *
 * The queue is how a two-page feed is expressed: shift an answer per read, and fall
 * back to `mockFeedRows` once it is empty, so every suite written before pagination
 * existed keeps its single-page behaviour untouched.
 */
let mockFeedQueue: { rows?: unknown[]; error?: unknown }[] = [];

jest.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: (name: string, args: Record<string, unknown>) => {
      rpcCalls.push({ name, args });
      // Branched by name since `follow_activity_people` arrived (20260912000100). It was one
      // answer for every RPC, which was true while `public_notes` was the only one — a
      // second reader taking that answer would have been handed a page of notes.
      if (name === 'follow_activity_people') {
        return Promise.resolve({
          data: mockFollowPeopleError ? null : mockFollowPeopleRows,
          error: mockFollowPeopleError,
        });
      }
      if (name === 'watch_reviews_for_posts') {
        return Promise.resolve(
          mockWatchReviewRows
            ? { data: mockWatchReviewRows, error: null }
            : { data: null, error: { code: 'PGRST202', message: 'no such function' } },
        );
      }
      if (name === 'feed_watch_scores') {
        return Promise.resolve(
          mockWatchScoreRows
            ? { data: mockWatchScoreRows, error: null }
            : { data: null, error: { code: 'PGRST202', message: 'no such function' } },
        );
      }
      if (name === 'public_scores') {
        return Promise.resolve({
          data: mockScoreError ? null : mockScoreRows,
          error: mockScoreError,
        });
      }
      return Promise.resolve({
        data: mockNoteError ? null : mockNoteRows,
        error: mockNoteError,
      });
    },
    from: (table: string) => {
      const chain: Record<string, unknown> = {};
      orderCalls[table] ??= [];
      const read: MockFeedRead = { select: null, or: null, in: {}, limit: null };
      const result = () => {
        if (table === 'follows') {
          return Promise.resolve({ data: [{ followee_id: 'friend' }], error: null });
        }
        if (table === 'watch_tags') return Promise.resolve({ data: mockWatchTagRows, error: null });
        if (table !== 'feed_events') return Promise.resolve({ data: [], error: null });
        mockFeedReads.push(read);
        const next = mockFeedQueue.shift();
        if (next?.error) return Promise.resolve({ data: null, error: next.error });
        return Promise.resolve({ data: next?.rows ?? mockFeedRows, error: null });
      };
      Object.assign(chain, {
        select: (columns: string) => {
          read.select = columns;
          return chain;
        },
        eq: () => chain,
        or: (filter: string) => {
          read.or = filter;
          return chain;
        },
        in: (column: string, values: unknown[]) => {
          read.in[column] = values;
          return chain;
        },
        order: (column: string, options?: { ascending?: boolean }) => {
          orderCalls[table]?.push({ column, ascending: options?.ascending !== false });
          return chain;
        },
        limit: (count: number) => {
          read.limit = count;
          return result();
        },
        then: (resolve: (value: unknown) => unknown) => result().then(resolve),
      });
      return chain;
    },
  },
  startSessionRefresh: () => () => {},
}));

const media = {
  kind: 'movie',
  title: 'Inception',
  release_date: '2010-07-16',
  poster_path: '/p.jpg',
  genres: ['Science Fiction'],
  runtime_minutes: 148,
  parent: null,
};

const profile = { username: 'sai', display_name: 'Sai', avatar_path: null };

const event = (over: Record<string, unknown> = {}) => {
  const row = {
    id: 'event-1',
    type: 'title_ranked',
    actor_id: 'user-1',
    media_item_id: 'film-1',
    created_at: '2026-08-15T00:00:00Z',
    causal_step: 0,
    payload: { position: 1, category: 'movies', bucket: 'loved', score: 8.7 },
    media_items: media,
    profiles: profile,
    ...over,
  };
  // The feed's sort key (20260901000100). `not null` in the schema and equal to
  // `created_at` for everything but a goal completion, so a fixture that omits it is a
  // row the database cannot produce — and the ordering the screen is being asked about
  // would be decided by the id tiebreak instead.
  return { causal_at: row.created_at, ...row };
};

/**
 * Mount the feed and wait for its first page.
 *
 * Returns the *flattened* list, through the same `feedItems` the screen uses, so every
 * assertion in this file is about what a reader sees rather than about a page shape.
 */
const load = async () => {
  const view = await renderHookWithProviders(() => useFeed('user-1'));
  await waitFor(() => expect(view.result.current.isPending).toBe(false));
  return feedItems(view.result.current.data?.pages);
};

/**
 * Mount the feed and keep the hook, for the tests that page it.
 *
 * The hook body reads the fields the assertions below read, and that is not decoration.
 * React Query tracks which properties a component touched **during render** and re-renders
 * only when one of those changes; a hook that returns the result object without reading
 * anything from it tracks nothing, and a test reading `isError` off it afterwards is
 * reading a snapshot that was never refreshed. Touching them here is what subscribes.
 */
const open = async () => {
  const view = await renderHookWithProviders(() => {
    const query = useFeed('user-1');
    void query.status;
    void query.isError;
    void query.hasNextPage;
    void query.isFetchingNextPage;
    void query.data;
    return query;
  });
  await waitFor(() => expect(view.result.current.isPending).toBe(false));
  return {
    view,
    feed: () => view.result.current,
    items: () => feedItems(view.result.current.data?.pages),
  };
};

/** The single item under test, so each assertion is not preceded by a null check. */
const only = async () => {
  const [item] = await load();
  if (!item) throw new Error('the feed returned nothing');
  return item;
};

beforeEach(() => {
  mockWatchScoreRows = [];
  mockWatchReviewRows = null;
  mockFeedRows = [];
  mockNoteRows = [];
  mockWatchTagRows = [];
  mockNoteError = null;
  mockFollowPeopleRows = [];
  mockFollowPeopleError = null;
  // The default is a read that succeeded and found the ranking the fixture event is
  // about, still where the event says it is — so every suite written before the live
  // read existed keeps the behaviour it was asserting.
  mockScoreRows = [
    {
      user_id: 'user-1',
      media_item_id: 'film-1',
      category: 'movies',
      bucket: 'loved',
      position: 1,
      score: 8.7,
    },
  ];
  mockScoreError = null;
  rpcCalls.length = 0;
  mockFeedReads.length = 0;
  mockFeedQueue = [];
});

describe('the embedded profile', () => {
  it('reads a to-one embed returned as an object', async () => {
    // The whole "Someone ranked a title." bug in one assertion. PostgREST hands
    // back an object here and its types say array, so `profiles[0]` was
    // undefined on every row and every fallback fired at once.
    mockFeedRows = [event()];

    const item = await only();
    expect(item.actorName).toBe('Sai');
    expect(item.title).toBe('Inception');
  });

  it('still reads one returned as an array', async () => {
    // Belt and braces: a to-many embed, or a PostgREST version that shapes this
    // differently, must not reintroduce the bug in the other direction.
    mockFeedRows = [event({ profiles: [profile], media_items: [media] })];

    const item = await only();
    expect(item.actorName).toBe('Sai');
    expect(item.title).toBe('Inception');
  });

  it('falls back to the username when there is no display name', async () => {
    mockFeedRows = [event({ profiles: { ...profile, display_name: null } })];

    const item = await only();
    expect(item.actorName).toBe('sai');
  });

  it('drops an item whose actor cannot be named', async () => {
    // Omission, not "Someone". A feed with one item is honest; two, one of them
    // about nobody, is not. screens.md §7.
    mockFeedRows = [event(), event({ id: 'event-2', profiles: null })];

    const items = await load();
    expect(items.map((item) => item.id)).toEqual(['event-1']);
  });

  it('drops an item whose profile has only an empty name', async () => {
    mockFeedRows = [event({ profiles: { username: '', display_name: '', avatar_path: null } })];
    expect(await load()).toHaveLength(0);
  });
});

/**
 * The founder's report, 2026-09-19: rank a film, look at the Feed, rerank it, look
 * again — and the Feed still shows the first score.
 *
 * The cause was not a cache. `_rank_finalize` snapshotted the score into
 * `feed_events.payload` (20260815010000) and this hook drew the snapshot; a correction
 * posts no new activity at all (20260826000500, confirmed by 20261001000100), so there
 * was no new payload and a refetch returned the same stale number. The wider case is
 * worse and is asserted below too: a score is a position *within a band*, so ranking
 * anything re-scores every other title in that band and stales every earlier card.
 *
 * The fix is `public_scores` (20261002000100), read once per page beside the notes.
 * These tests are about the hook believing it, so they set the RPC's answer directly;
 * `supabase/tests/feed-score-is-current.test.mjs` proves the RPC's own arithmetic
 * against real rows.
 */
/**
 * Superseded 2026-09-21 (founder delta QA): a ranking card keeps the score it was posted
 * with — the opinion at that watch — and the live read only decides whether a badge is
 * drawn at all. The current score belongs to the title page, Collection and Search.
 */
describe('a ranking card keeps the score it was posted with', () => {
  /** `public_scores`' row for the fixture's (actor, title) pair. */
  const live = (over: Record<string, unknown> = {}) => ({
    user_id: 'user-1',
    media_item_id: 'film-1',
    category: 'movies',
    bucket: 'loved',
    position: 1,
    score: 8.7,
    ...over,
  });

  it('keeps the posted score after a later pure rerank', async () => {
    // Posted at 8.7; the reader has since corrected the rating to 9.4. A correction is
    // not a watch, so the card keeps the opinion it was posted with.
    mockFeedRows = [event()];
    mockScoreRows = [live({ score: 9.4, position: 2 })];

    const item = await only();
    expect(item.score).toBe(8.7);
    expect(item.bucket).toBe('loved');
  });

  it('keeps the posted band too, so a later rebucket does not re-tint an old card', async () => {
    mockFeedRows = [event()];
    mockScoreRows = [live({ bucket: 'fine', score: 5.2, position: 40 })];

    const item = await only();
    expect(item.score).toBe(8.7);
    expect(item.bucket).toBe('loved');
  });

  it('does not drift when a later ranking re-scores its band', async () => {
    mockFeedRows = [event()];
    mockScoreRows = [live({ score: 8.4 })];

    expect((await only()).score).toBe(8.7);
  });

  it('asks once for the whole page, not once per card', async () => {
    // The feed's pagination work exists to keep a page a fixed number of round trips.
    // A ranking read per card is the N+1 that would undo it.
    mockFeedRows = [
      event(),
      event({ id: 'event-2', actor_id: 'friend', media_item_id: 'film-2' }),
      event({ id: 'event-3', media_item_id: 'film-3' }),
    ];
    mockScoreRows = [live(), live({ media_item_id: 'film-3', score: 7.1, position: 9 })];

    await load();

    const calls = rpcCalls.filter((call) => call.name === 'public_scores');
    expect(calls).toHaveLength(1);
    // Two filters, deduplicated, and the cross-product is resolved by pair on the way
    // back — the same shape `public_notes` is called with.
    expect(calls[0]?.args.p_user_ids).toEqual(['user-1', 'friend']);
    expect(calls[0]?.args.p_media_item_ids).toEqual(['film-1', 'film-2', 'film-3']);
  });

  it('matches by pair, so one actor does not take another actor’s score', async () => {
    mockFeedRows = [
      event(),
      event({ id: 'event-2', actor_id: 'friend', profiles: { ...profile, username: 'abi' } }),
    ];
    // Only the first pair is still ranked, so only its card keeps a badge.
    mockScoreRows = [live({ score: 9.9 })];

    const items = await load();
    expect(items.map((item) => item.score)).toEqual([8.7, null]);
  });

  it('drops the badge when the actor no longer has the title ranked', async () => {
    // `rank_unrank` takes the position away and leaves the activity standing
    // (20260818000100 deliberately left that path alone). The row still says "ranked";
    // there is no rating behind it, and a number nobody holds is the false claim this
    // read exists to stop.
    mockFeedRows = [event()];
    mockScoreRows = [];

    const item = await only();
    expect(item.score).toBeNull();
    expect(item.bucket).toBeNull();
    expect(item.position).toBeNull();
  });

  it('keeps the snapshot when the read fails, rather than blanking every badge', async () => {
    // Offline, a policy error, or a bundle whose backend predates the migration. Nothing
    // is known, so nothing is claimed — the card degrades to the behaviour it had before
    // this read existed instead of to an empty one.
    mockFeedRows = [event()];
    mockScoreError = { message: 'function public_scores does not exist' };

    const item = await only();
    expect(item.score).toBe(8.7);
    expect(item.bucket).toBe('loved');
  });

  it('borrows the live score only for a post written before the snapshot existed', async () => {
    mockFeedRows = [event({ payload: { position: 3, category: 'movies' } })];
    mockScoreRows = [live({ score: 7.7, bucket: 'fine' })];

    const item = await only();
    expect(item.score).toBe(7.7);
    expect(item.bucket).toBe('fine');
  });

  it('is null on an event written before the snapshot existed and never ranked since', async () => {
    mockFeedRows = [event({ payload: { position: 3, category: 'movies' } })];
    mockScoreRows = [];

    const item = await only();
    expect(item.score).toBeNull();
    expect(item.bucket).toBeNull();
  });

  it('asks about the page that just landed, and never about the ones before it', async () => {
    // The shape the reactions read had to be rebuilt into (`social-reads-at-scale`): a
    // hook keyed by *everything loaded so far* re-reads the whole scroll on every page
    // and outgrows PostgREST's `in.(...)` ceiling somewhere past 390 ids. This read is
    // per page by construction — it runs inside `hydrate`, over one page's rows — and
    // that is worth an assertion rather than a comment, because the failure is
    // invisible until the scroll is long.
    mockFeedQueue = [
      { rows: fullPage(0).map((row, i) => ({ ...row, media_item_id: `film-a-${i}` })) },
      { rows: fullPage(50).map((row, i) => ({ ...row, media_item_id: `film-b-${i}` })) },
    ];
    const { feed } = await open();

    await act(async () => {
      await feed().fetchNextPage();
    });

    const calls = rpcCalls.filter((call) => call.name === 'public_scores');
    expect(calls).toHaveLength(2);
    for (const call of calls) {
      // One page of titles, inside the server's fifty-per-filter ceiling, and never
      // the union of both pages.
      expect(call.args.p_media_item_ids).toHaveLength(FEED_PAGE_SIZE);
    }
    expect(calls[1]?.args.p_media_item_ids).not.toEqual(calls[0]?.args.p_media_item_ids);
  });

  it('does not ask about, or score, an activity that never carried a badge', async () => {
    // A watchlist add and a season completion have never drawn a score, and giving them
    // one here would be a redesign of the card rather than a correction of a number.
    mockFeedRows = [
      event({ id: 'event-2', type: 'watchlist_added', payload: null }),
      event({ id: 'event-3', type: 'season_completed', payload: null }),
    ];

    const items = await load();
    expect(items.map((item) => item.score)).toEqual([null, null]);
    expect(rpcCalls.filter((call) => call.name === 'public_scores')).toHaveLength(0);
  });
});

describe('the title card', () => {
  it('carries the year, runtime and genres the compact row needs', async () => {
    mockFeedRows = [event()];

    const item = await only();
    expect(item.year).toBe(2010);
    expect(item.runtimeMinutes).toBe(148);
    expect(item.genres).toEqual(['Science Fiction']);
  });

  it('survives a media row with nothing but a title', async () => {
    mockFeedRows = [
      event({
        media_items: {
          kind: 'movie',
          title: 'Untitled',
          release_date: null,
          poster_path: null,
          genres: null,
          runtime_minutes: null,
          parent: null,
        },
      }),
    ];

    const item = await only();
    expect(item.year).toBeNull();
    expect(item.genres).toEqual([]);
  });
});

/**
 * "Suraj Kandukuri ranked Season 2" was the device-test finding. A feed never shows
 * the parent series beside the season, so the season's own title names nothing.
 */
describe('a season in the feed', () => {
  const season = (parent: unknown) => ({
    kind: 'season',
    title: 'Season 2',
    release_date: '2010-09-17',
    poster_path: null,
    genres: ['Comedy'],
    runtime_minutes: 22,
    parent,
  });

  it('carries the series name with it', async () => {
    mockFeedRows = [event({ media_items: season({ title: 'Parks and Recreation' }) })];

    const item = await only();
    expect(item.title).toBe('Parks and Recreation, S2');
    expect(item.kind).toBe('season');
  });

  it('reads the parent embed whether it arrives as an object or an array', async () => {
    mockFeedRows = [event({ media_items: season([{ title: 'Parks and Recreation' }]) })];
    expect((await only()).title).toBe('Parks and Recreation, S2');
  });

  it('falls back to the season alone rather than to nothing', async () => {
    mockFeedRows = [event({ media_items: season(null) })];
    expect((await only()).title).toBe('Season 2');
  });
});

describe('the note attached to an activity', () => {
  it('asks for public notes by the actors and titles on screen', async () => {
    mockFeedRows = [event()];
    await load();

    const call = rpcCalls.find((c) => c.name === 'public_notes');
    expect(call?.args.p_user_ids).toEqual(['user-1']);
    expect(call?.args.p_media_item_ids).toEqual(['film-1']);
  });

  it('matches a note to its own author and title, not to the other pairing', async () => {
    mockFeedRows = [
      event(),
      event({ id: 'event-2', actor_id: 'friend', media_item_id: 'film-2' }),
    ];
    // The RPC filters are a cross product, so it can legitimately return a pair
    // that belongs to neither event. Matching on both halves is what stops one
    // person's note appearing under another person's activity.
    mockNoteRows = [
      {
        user_id: 'user-1',
        media_item_id: 'film-2',
        note: 'wrong pairing',
        has_spoilers: false,
      },
      { user_id: 'friend', media_item_id: 'film-2', note: 'the right one', has_spoilers: true },
    ];

    const [mine, theirs] = await load();
    expect(mine?.note).toBeNull();
    expect(theirs?.note).toEqual({ text: 'the right one', hasSpoilers: true });
  });

  it('keeps the feed when the note read fails', async () => {
    // A note is an enrichment. Losing the whole feed because it could not be
    // fetched trades a small absence for a total one.
    mockFeedRows = [event()];
    mockNoteError = { message: 'nope' };

    const item = await only();
    expect(item.title).toBe('Inception');
    expect(item.note).toBeNull();
  });
});

/**
 * Founder Feed finalization, 2026-08-20, items 2, 7 and 8.
 *
 * A watchlist add is now activity, and the standardised subheading needs two fields
 * the read was not asking for — the content rating, and a season's episode count.
 */
describe('a watchlist add in the feed', () => {
  it('is fetched, and is not mistaken for a watch', async () => {
    mockFeedRows = [event({ type: 'watchlist_added', payload: {} })];

    const item = await only();
    expect(item.type).toBe('watchlist_added');
    expect(item.title).toBe('Inception');
    // No ranking happened, so there is no score and the badge does not draw.
    expect(item.score).toBeNull();
  });

  it('carries neither a note nor companions, even when the actor wrote one', async () => {
    // The trap this closes. Notes and tags are matched on (actor, title) rather than
    // on the event — deliberately, so both stay live and retractable — which means a
    // watchlist row for a film its actor later watched, reviewed and tagged would
    // otherwise render "added Dune to their watchlist with Anna" under a verdict on
    // the film. An intention is not a viewing.
    mockFeedRows = [
      event({ id: 'watch-1', type: 'title_ranked' }),
      event({ id: 'watch-2', type: 'watchlist_added', payload: {} }),
    ];
    mockNoteRows = [
      {
        user_id: 'user-1',
        media_item_id: 'film-1',
        note: 'Best of the year.',
        has_spoilers: false,
      },
    ];

    const [ranked, saved] = await load();
    expect(ranked?.note).toEqual({ text: 'Best of the year.', hasSpoilers: false });
    expect(saved?.note).toBeNull();
    expect(saved?.companions).toEqual([]);
  });

  it('does not ask the note RPC about an activity that cannot have one', async () => {
    mockFeedRows = [event({ type: 'watchlist_added', payload: {} })];
    await load();

    expect(rpcCalls.find((c) => c.name === 'public_notes')).toBeUndefined();
  });
});

describe('an award in the feed (20260828000100)', () => {
  const awardEvent = () =>
    event({
      type: 'award_earned',
      media_item_id: null,
      media_items: null,
      payload: {
        award: 'movie-muncher',
        tier: 'bronze',
        award_name: 'Movie Muncher',
        tier_label: 'Bronze',
      },
    });

  it('puts the award name in the sentence slot, so the grammar reads "earned Movie Muncher"', async () => {
    mockFeedRows = [awardEvent()];

    const item = await only();
    expect(item.type).toBe('award_earned');
    // No media row at all — the title is the payload's award name, not a film.
    expect(item.mediaItemId).toBeNull();
    // Movie Muncher's tiers are metals, so the family name IS the earned name —
    // `awardAnnouncement`'s one exception, and the reason the founder's own example
    // copy reads "earned the Movie Muncher award".
    expect(item.title).toBe('Movie Muncher');
    expect(item.award).toEqual({
      key: 'movie-muncher',
      tierKey: 'bronze',
      title: 'Movie Muncher',
      // The second line, from the canonical threshold rather than from "Bronze".
      achievement: 'Watched 50 movies',
    });
    // Nothing film-shaped leaks onto the row: no score badge, no poster path.
    expect(item.score).toBeNull();
    expect(item.posterPath).toBeNull();
  });

  it('carries neither a note nor companions, and asks the note RPC nothing', async () => {
    // An award is not a watch claim, so the (actor, title) note/tag joins must not
    // run — the watchlist row's rule, restated for the second non-watch type.
    mockFeedRows = [awardEvent()];
    const item = await only();

    expect(item.note).toBeNull();
    expect(item.companions).toEqual([]);
    expect(rpcCalls.find((c) => c.name === 'public_notes')).toBeUndefined();
  });

  it('titles a creative track by the tier that was earned, not by the family', async () => {
    // The founder's mismatch: the notification said "Comment Gremlin" — the track's
    // family name — while the Awards sheet said "Whisper", the tier actually earned.
    // Both surfaces read `awardAnnouncement` now, and this is the half of it the feed
    // draws.
    mockFeedRows = [
      event({
        type: 'award_earned',
        media_item_id: null,
        media_items: null,
        payload: {
          award: 'comment-gremlin',
          tier: 'whisper',
          award_name: 'Comment Gremlin',
          tier_label: 'Whisper',
        },
      }),
    ];

    const item = await only();
    expect(item.title).toBe('Whisper');
    expect(item.award?.achievement).toBe('Wrote 20 comments');
  });

  it('falls back to the payload for a track this bundle has never heard of', async () => {
    // A row can outlive the bundle that understands it. The two wrong answers are not
    // equal: printing the key would be showing somebody `future-track`, which
    // `tracks.ts` forbids in as many words. The threshold line is dropped rather than
    // guessed at, because a second line naming the wrong number is worse than none.
    mockFeedRows = [
      event({
        type: 'award_earned',
        media_item_id: null,
        media_items: null,
        payload: {
          award: 'future-track',
          tier: 'tier-1',
          award_name: 'Future Track',
          tier_label: 'First',
        },
      }),
    ];

    const item = await only();
    expect(item.title).toBe('Future Track');
    expect(item.award?.achievement).toBeNull();
  });

  it('still says something honest when the payload predates the names', async () => {
    mockFeedRows = [
      event({
        type: 'award_earned',
        media_item_id: null,
        media_items: null,
        payload: { award: 'future-track', tier: 'tier-1' },
      }),
    ];

    const item = await only();
    // No leading article: the sentence supplies one now ("earned the …"), and
    // `tailFor` drops its trailing "award" for a name that already says it — so this
    // row reads "Abisola earned the bingd Award" rather than stacking either word.
    // The inbox's own last resort is "a new Award", because its sentence is "You
    // earned …" — which is why `awardAnnouncement` takes the fallback rather than
    // choosing one for both surfaces.
    expect(item.title).toBe('bingd Award');
    expect(item.award?.achievement).toBeNull();
  });
});

describe('the fields the subheading needs', () => {
  it('reads a movie’s own rating and runtime', async () => {
    mockFeedRows = [
      event({ media_items: { ...media, certification: 'PG-13', episode_count: null } }),
    ];

    const item = await only();
    expect(item.certification).toBe('PG-13');
    expect(item.runtimeMinutes).toBe(148);
    expect(item.episodeCount).toBeNull();
  });

  it('gives a season its episode count and its series’ rating and genres', async () => {
    // `tmdb_upsert_seasons` writes neither genres nor a certification, and TMDB
    // publishes the rating on the series. Both come off the parent embed this query
    // was already making for the title.
    mockFeedRows = [
      event({
        media_items: {
          kind: 'season',
          title: 'Season 2',
          season_number: 2,
          release_date: '2025-01-17',
          poster_path: null,
          genres: [],
          certification: null,
          runtime_minutes: 50,
          episode_count: 8,
          parent: {
            title: 'Severance',
            genres: ['Drama', 'Thriller'],
            certification: 'TV-MA',
          },
        },
      }),
    ];

    const item = await only();
    expect(item.title).toBe('Severance, S2');
    expect(item.certification).toBe('TV-MA');
    expect(item.genres).toEqual(['Drama', 'Thriller']);
    expect(item.episodeCount).toBe(8);
  });

  it('leaves both absent when nobody published them', async () => {
    mockFeedRows = [event()];

    const item = await only();
    expect(item.certification).toBeNull();
    expect(item.episodeCount).toBeNull();
  });
});

/**
 * **The causal order, as the query asks for it** (20260902000100).
 *
 * The founder's report: ranking a film that earns an award showed the ranking above the
 * award, and this feed is newest-first. The award is the later event.
 *
 * The fix is one word in the ORDER BY and deliberately **not** a reverse of the array
 * the hook returns. A client-side reversal would fix the screen and break pagination:
 * the second page is fetched by the server in server order, so a list assembled by
 * reversing each page would interleave the two wrongly at the seam. So what is asserted
 * here is the clause, on the exact query every one of the three activity surfaces runs.
 */
describe('the feed asks for its rows newest-first, consequences above causes', () => {
  const clause = () => orderCalls['feed_events'] ?? [];

  // Module-level, and every other suite in this file also loads the feed. Cleared
  // here so an assertion is about this load rather than about every load so far.
  beforeEach(() => {
    orderCalls['feed_events'] = [];
  });

  it('orders by causal_at descending, then causal_step descending, then id', async () => {
    mockFeedRows = [event()];
    await load();

    expect(clause()).toEqual([
      // The group's own instant. A goal completion inherits the timestamp of the
      // activity it belongs under, which is what holds a causal group together.
      { column: 'causal_at', ascending: false },
      // **Descending**, which is the correction. 0 is the act, 1 the goal it completed,
      // 2 and up the awards it earned; a higher step is a later event, so newest-first
      // puts the award above the ranking that produced it.
      { column: 'causal_step', ascending: false },
      // Total, because it is a primary key. Without it two rows the first two keys
      // cannot separate are free to swap between pages, which drops or duplicates an
      // activity at a page boundary.
      { column: 'id', ascending: true },
    ]);
  });

  it('asks for the same clause on every fetch, so a refetch cannot reorder the list', async () => {
    // One reader, `activityBy`, serves the feed, a profile's activity and a paginated
    // page alike. Two loads therefore have to produce two identical clauses -- and a
    // per-call ordering, or a sort applied only on first paint, is what this refuses.
    mockFeedRows = [event()];
    await load();
    const first = [...clause()];
    orderCalls['feed_events'] = [];
    await load();

    expect(clause()).toEqual(first);
  });
});

/**
 * ---------------------------------------------------------------------------
 * PAGINATION (2026-09-04)
 *
 * The defect: the feed read 30 rows once and never asked for a thirty-first. A network
 * that had produced more than thirty eligible activities showed thirty of them and then
 * looked finished, which is indistinguishable from having reached the end.
 *
 * What follows asserts the *requests*, not the returned arrays, and deliberately. The
 * rows come back from a stub in whatever order the fixture wrote them, so no assertion
 * over the result could tell a correct page 2 from page 1 fetched twice. The requests are
 * what the client controls; `supabase/tests` is what proves PostgreSQL agrees.
 */

/** A row `n` steps down the fixture list, so a page has distinguishable members. */
const nth = (n: number, over: Record<string, unknown> = {}) =>
  event({
    id: `event-${String(n).padStart(3, '0')}`,
    created_at: `2026-08-${String(28 - (n % 27)).padStart(2, '0')}T00:00:00Z`,
    ...over,
  });

/** A full page of distinct rows, which is what tells the reader there may be more. */
const fullPage = (from = 0) => Array.from({ length: FEED_PAGE_SIZE }, (_, i) => nth(from + i));

const feedRead = (n: number) => {
  const read = mockFeedReads[n];
  if (!read) throw new Error(`the feed made ${mockFeedReads.length} reads, not ${n + 1}`);
  return read;
};

describe('the first page', () => {
  it('asks for one page of rows and no more', async () => {
    mockFeedRows = fullPage();
    const items = await load();

    expect(feedRead(0).limit).toBe(FEED_PAGE_SIZE);
    expect(items).toHaveLength(FEED_PAGE_SIZE);
  });

  it('is twenty rows, which is the founder-facing number', async () => {
    // Written out rather than derived, so a change to the constant has to be a
    // deliberate change to this line as well.
    expect(FEED_PAGE_SIZE).toBe(20);
  });

  it('carries no keyset, because there is nothing before it', async () => {
    mockFeedRows = [event()];
    await load();

    expect(feedRead(0).or).toBeNull();
  });

  it('ends the feed when the server returns fewer rows than a page', async () => {
    // The true-end signal, and the only one there is: a short page means exhausted.
    mockFeedRows = [event(), event({ id: 'event-2' })];
    const { feed } = await open();

    expect(feed().hasNextPage).toBe(false);
  });

  it('offers a next page when the server filled the one it was asked for', async () => {
    mockFeedRows = fullPage();
    const { feed } = await open();

    expect(feed().hasNextPage).toBe(true);
  });
});

describe('the cursor into the next page', () => {
  /** Page one full, page two short, so the list settles after two reads. */
  const twoPages = () => {
    mockFeedQueue = [{ rows: fullPage() }, { rows: [nth(99)] }];
  };

  it('asks for rows strictly older than the last row of the page before it', async () => {
    twoPages();
    const { feed } = await open();
    const last = fullPage().at(-1) as { id: string; created_at: string };

    await act(async () => {
      await feed().fetchNextPage();
    });

    // The three branches of `(causal_at desc, causal_step desc, id asc)`, written out
    // because PostgREST has no row-value comparison. Read down them: an older instant;
    // or the same instant and an earlier step; or the same instant, the same step, and
    // a later id.
    expect(feedRead(1).or).toBe(
      [
        `causal_at.lt."${last.created_at}"`,
        `and(causal_at.eq."${last.created_at}",causal_step.lt.0)`,
        `and(causal_at.eq."${last.created_at}",causal_step.eq.0,id.gt.${last.id})`,
      ].join(','),
    );
  });

  it('tiebreaks on id, so rows sharing a timestamp cannot straddle the boundary', async () => {
    /**
     * The case this exists for: the three feed events one ranking writes share a
     * `causal_at` to the microsecond by construction (20260901000100). A cursor naming
     * only the timestamp would either re-serve all three or skip all three, depending on
     * which way the comparison went — so the last branch has to name the id.
     */
    const shared = '2026-08-20T12:00:00Z';
    mockFeedQueue = [
      {
        rows: Array.from({ length: FEED_PAGE_SIZE }, (_, i) =>
          nth(i, { created_at: shared, causal_at: shared, causal_step: 0 }),
        ),
      },
      { rows: [] },
    ];
    const { feed } = await open();
    await act(async () => {
      await feed().fetchNextPage();
    });

    const or = feedRead(1).or ?? '';
    expect(or).toContain(`causal_step.eq.0,id.gt.event-019`);
    // And never a bare timestamp comparison on its own, which would drop the other two.
    expect(or.split(',and(')).toHaveLength(3);
  });

  it('carries the step, so an award does not re-serve the ranking that earned it', async () => {
    // causal_step descends: 2 is the award, 0 the act. A page ending on the award has
    // to ask for the *lower* steps of the same instant next.
    const at = '2026-08-21T09:00:00Z';
    mockFeedQueue = [
      {
        rows: [
          ...Array.from({ length: FEED_PAGE_SIZE - 1 }, (_, i) => nth(i)),
          nth(50, { created_at: at, causal_at: at, causal_step: 2 }),
        ],
      },
      { rows: [] },
    ];
    const { feed } = await open();
    await act(async () => {
      await feed().fetchNextPage();
    });

    expect(feedRead(1).or).toContain(`and(causal_at.eq."${at}",causal_step.lt.2)`);
  });

  it('is taken from the raw row, not from the hydrated item', async () => {
    /**
     * `hydrate` drops a row whose actor cannot be named. A cursor built from the items
     * would therefore rewind past every dropped row, and the next page would re-serve
     * the tail of this one. The last row here is unnameable, so the two answers differ.
     */
    mockFeedQueue = [
      {
        rows: [
          ...Array.from({ length: FEED_PAGE_SIZE - 1 }, (_, i) => nth(i)),
          nth(77, { profiles: null }),
        ],
      },
      { rows: [] },
    ];
    const { feed } = await open();
    await act(async () => {
      await feed().fetchNextPage();
    });

    expect(feedRead(1).or).toContain('id.gt.event-077');
  });

  it('keeps asking past a page that hydrated away to nothing', async () => {
    /**
     * A page that comes back full and hydrates to zero items adds no rows, and a page
     * that adds no rows adds no scroll — so nothing on the screen would ever ask for the
     * one after it, and the feed would end on a lie. The read refills instead, bounded.
     */
    mockFeedQueue = [
      { rows: Array.from({ length: FEED_PAGE_SIZE }, (_, i) => nth(i, { profiles: null })) },
      { rows: [nth(200)] },
    ];
    const items = await load();

    expect(mockFeedReads).toHaveLength(2);
    expect(items.map((item) => item.id)).toEqual(['event-200']);
  });

  it('gives up rather than looping when every page hydrates away', async () => {
    mockFeedRows = Array.from({ length: FEED_PAGE_SIZE }, (_, i) => nth(i, { profiles: null }));
    const items = await load();

    expect(items).toHaveLength(0);
    // Bounded. A pathological account must not spin here.
    expect(mockFeedReads.length).toBeLessThanOrEqual(4);
  });
});

describe('what pagination must not change', () => {
  const secondRead = async () => {
    mockFeedQueue = [{ rows: fullPage() }, { rows: [] }];
    const { feed } = await open();
    await act(async () => {
      await feed().fetchNextPage();
    });
    return { first: feedRead(0), second: feedRead(1) };
  };

  it('reads the same columns on every page', async () => {
    // A projection that narrowed on page 2 would give the seam a different-looking row.
    const { first, second } = await secondRead();
    expect(second.select).toBe(first.select);
  });

  it('keeps the actor filter, which is what scopes the feed to the follow set', async () => {
    const { first, second } = await secondRead();
    expect(second.in.actor_id).toEqual(first.in.actor_id);
    expect(first.in.actor_id).toEqual(['user-1', 'friend']);
  });

  it('keeps the type filter, which is what excludes an ineligible event', async () => {
    /**
     * The eligibility rule is two-sided and neither side is here: `feed_events_read` is
     * `can_i_view(actor_id)`, so a private account, a block and a deleted row all come
     * back as no rows, from PostgreSQL, on every page alike — this client cannot weaken
     * that and does not try. What it *can* drop is the type allow-list, which is the one
     * eligibility filter written on this side. So: still there, and identical.
     */
    const { first, second } = await secondRead();
    expect(second.in.type).toEqual(first.in.type);
    expect(first.in.type).toEqual(expect.arrayContaining(['title_ranked', 'watchlist_added']));
  });

  it('asks for the same sort on every page', async () => {
    // Already asserted for a refetch above; asserted here for a *page*, which is the
    // case where a changed clause would silently skip and duplicate rows rather than
    // merely reorder them.
    orderCalls['feed_events'] = [];
    await secondRead();
    const clause = orderCalls['feed_events'] ?? [];

    expect(clause.slice(0, 3)).toEqual(clause.slice(3, 6));
  });

  /**
   * **One person's activity is paged too, on this same cursor** (founder, 2026-09-06).
   *
   * It read five rows once and stopped, and a profile had no way to say that "Recent
   * activity" meant "the five most recent" rather than "the five that exist". The
   * founder's decision is that it continues as the reader scrolls.
   *
   * The reuse is safe for a specific reason rather than by resemblance: this is the same
   * `activityPage` call, the same projection, the same `(causal_at desc, causal_step
   * desc, id asc)` order and the same `feed_events_read` policy, narrowed to one actor
   * by an argument the function already took. A keyset is only valid over the sort it
   * was built for, and this is that sort — which is what these three assertions pin.
   */
  it('pages one person’s activity on the feed’s own cursor', async () => {
    mockFeedQueue = [{ rows: fullPage() }, { rows: [nth(300)] }];
    const view = await renderHookWithProviders(() => {
      // Touched during render, which is what subscribes: React Query tracks the
      // properties a component read and re-renders only when one of those changes.
      // See `open` above — an untouched `isError` is a snapshot that never refreshes.
      const query = useActorActivity('user-1');
      void query.status;
      void query.isError;
      void query.hasNextPage;
      void query.isFetchingNextPage;
      void query.data;
      return query;
    });
    await waitFor(() => expect(view.result.current.isPending).toBe(false));

    // Page one asks for no cursor, and asks about this actor alone.
    expect(feedRead(0).or).toBeNull();
    expect(feedRead(0).in.actor_id).toEqual(['user-1']);
    expect(feedRead(0).limit).toBe(FEED_PAGE_SIZE);

    await act(async () => {
      await view.result.current.fetchNextPage();
    });

    // Page two carries the keyset, and is still scoped to the same one actor. A page
    // that widened the actor filter would serve somebody else's history under this
    // person's heading.
    expect(feedRead(1).or).toContain('causal_at.lt.');
    expect(feedRead(1).in.actor_id).toEqual(['user-1']);
  });

  it('stops asking at the true end, so a short history is quiet', async () => {
    // A page shorter than the limit is the end — `cursorFor` is only built when the
    // server filled the page — and `getNextPageParam` returning null is what makes the
    // bottom of a profile stop requesting anything at all.
    mockFeedQueue = [{ rows: [event()] }];
    const view = await renderHookWithProviders(() => {
      // Touched during render, which is what subscribes: React Query tracks the
      // properties a component read and re-renders only when one of those changes.
      // See `open` above — an untouched `isError` is a snapshot that never refreshes.
      const query = useActorActivity('user-1');
      void query.status;
      void query.isError;
      void query.hasNextPage;
      void query.isFetchingNextPage;
      void query.data;
      return query;
    });
    await waitFor(() => expect(view.result.current.isPending).toBe(false));

    expect(view.result.current.hasNextPage).toBe(false);
  });

  it('keeps the rows already on screen when a later page fails', async () => {
    // The founder's requirement, on the profile as much as on the feed: a page that
    // fails is a footer, not an empty history.
    mockFeedQueue = [{ rows: fullPage() }, { error: { message: 'network' } }];
    const view = await renderHookWithProviders(() => {
      // Touched during render, which is what subscribes: React Query tracks the
      // properties a component read and re-renders only when one of those changes.
      // See `open` above — an untouched `isError` is a snapshot that never refreshes.
      const query = useActorActivity('user-1');
      void query.status;
      void query.isError;
      void query.hasNextPage;
      void query.isFetchingNextPage;
      void query.data;
      return query;
    });
    await waitFor(() => expect(view.result.current.isPending).toBe(false));

    await act(async () => {
      await view.result.current.fetchNextPage().catch(() => {});
    });
    await waitFor(() => expect(view.result.current.isError).toBe(true));

    expect(feedItems(view.result.current.data?.pages)).toHaveLength(FEED_PAGE_SIZE);
  });
});

describe('a page that fails', () => {
  it('keeps the rows already on screen', async () => {
    mockFeedQueue = [{ rows: fullPage() }, { error: { message: 'network' } }];
    const { feed, items } = await open();

    await act(async () => {
      await feed()
        .fetchNextPage()
        .catch(() => {});
    });
    await waitFor(() => expect(feed().isError).toBe(true));

    // The whole point: an error on page 2 is a footer, not an empty screen.
    expect(items()).toHaveLength(FEED_PAGE_SIZE);
  });

  it('loads on retry, from the cursor of the page that succeeded', async () => {
    mockFeedQueue = [{ rows: fullPage() }, { error: { message: 'network' } }];
    const { feed, items } = await open();
    await act(async () => {
      await feed()
        .fetchNextPage()
        .catch(() => {});
    });
    await waitFor(() => expect(feed().isError).toBe(true));

    mockFeedQueue = [{ rows: [nth(300)] }];
    await act(async () => {
      await feed().fetchNextPage();
    });

    await waitFor(() => expect(items()).toHaveLength(FEED_PAGE_SIZE + 1));
    // The retry asked the same question the failure did, and asked it once.
    expect(feedRead(2).or).toBe(feedRead(1).or);
    expect(feed().hasNextPage).toBe(false);
  });
});

describe('pages joined into a list', () => {
  it('keeps one copy of an activity that appears in two of them', async () => {
    /**
     * The keyset makes this impossible between *adjacent* pages. It is not impossible
     * across a refresh, where the first page is re-read and the next page is measured
     * from a boundary that has moved — and a duplicated React key is a rendering fault,
     * not merely a cosmetic one.
     */
    const items = feedItems([
      { items: [{ id: 'a' }, { id: 'b' }] as never, cursor: null },
      { items: [{ id: 'b' }, { id: 'c' }] as never, cursor: null },
    ]);

    expect(items.map((item) => item.id)).toEqual(['a', 'b', 'c']);
  });

  it('preserves the order the pages arrived in', async () => {
    const items = feedItems([
      { items: [{ id: 'a' }] as never, cursor: null },
      { items: [{ id: 'b' }] as never, cursor: null },
    ]);

    expect(items.map((item) => item.id)).toEqual(['a', 'b']);
  });

  it('is empty for a feed that has not loaded', async () => {
    expect(feedItems(undefined)).toEqual([]);
  });
});

/**
 * Follow stories in the feed (`20260912000100`, founder §§A9–A14).
 *
 * The read, the hydration and the two drops — which is everything about follow activity
 * this file can prove. Who a story may name is `follow_activity_people`'s decision and is
 * asserted against real policies in `supabase/tests/follow-activity.test.mjs`; what is
 * asserted here is that the client asks the right question and believes the answer.
 */
describe('follow stories', () => {
  const followRow = (over: Record<string, unknown> = {}) =>
    event({
      id: 'follow-1',
      type: 'follow_added',
      actor_id: 'friend',
      media_item_id: null,
      media_items: null,
      payload: {},
      profiles: { username: 'abi', display_name: 'Abi', avatar_path: null },
      ...over,
    });

  const named = (eventId: string, username: string, over: Record<string, unknown> = {}) => ({
    event_id: eventId,
    user_id: `${username}-id`,
    username,
    display_name: username[0]?.toUpperCase() + username.slice(1),
    avatar_path: null,
    visibility: 'public',
    ...over,
  });

  it('asks the feed for follow stories and the profile does not', async () => {
    mockFeedRows = [event()];
    await load();
    expect(mockFeedReads[0]?.in.type).toContain('follow_added');

    mockFeedReads.length = 0;
    const view = await renderHookWithProviders(() => useActorActivity('friend'));
    await waitFor(() => expect(view.result.current.isPending).toBe(false));

    // `PROFILE_ACTIVITY_TYPES`: a profile's Recent activity is what somebody watched, and a
    // follow story between two rankings would be the audit log §A9 refuses to build.
    expect(mockFeedReads[0]?.in.type).not.toContain('follow_added');
    expect(mockFeedReads[0]?.in.type).toContain('title_ranked');
  });

  /**
   * **A grouped sitting is eligible on both surfaces** (founder, 2026-09-24), which is
   * where it parts company with a follow story.
   *
   * A sitting is genuine ranking activity — the same act the individual Rank path already
   * posts to a profile — so hiding the grouped one would make one act appear or disappear
   * depending on how the reader reached it. One event, asked for twice; never two rows.
   */
  it('asks for a grouped ranking sitting on the feed and on a profile', async () => {
    mockFeedRows = [event()];
    await load();
    expect(mockFeedReads[0]?.in.type).toContain('ranking_batch');

    mockFeedReads.length = 0;
    const view = await renderHookWithProviders(() => useActorActivity('friend'));
    await waitFor(() => expect(view.result.current.isPending).toBe(false));

    expect(mockFeedReads[0]?.in.type).toContain('ranking_batch');
    // ... and scoped to that one actor, so it appears on its author's profile and nobody
    // else's. The grouped post is no exception to the rule every profile read follows.
    expect(mockFeedReads[0]?.in.actor_id).toEqual(['friend']);
  });

  it('reads one grouped sitting as one item, with its count', async () => {
    mockFeedRows = [
      event({
        id: 'batch-1',
        type: 'ranking_batch',
        payload: { sitting: 'sitting-1', count: 18 },
      }),
    ];

    const items = await load();

    // One event in, one item out: the grouping happened on the server, and the client
    // must not split or duplicate it.
    const batches = items.filter((item) => item.type === 'ranking_batch');
    expect(batches).toHaveLength(1);
    expect(batches[0]?.rankedCount).toBe(18);
  });

  it('leaves ordinary activity exactly as it was', async () => {
    mockFeedRows = [
      event({ id: 'ranked-1', type: 'title_ranked' }),
      event({ id: 'batch-1', type: 'ranking_batch', payload: { sitting: 's', count: 3 } }),
    ];

    const items = await load();

    // The grouped row carries a count and an ordinary one does not — the field is scoped
    // to the type rather than filled in for everything.
    expect(items.find((i) => i.id === 'ranked-1')?.rankedCount).toBeNull();
    expect(items.find((i) => i.id === 'batch-1')?.rankedCount).toBe(3);
    expect(items).toHaveLength(2);
  });

  /**
   * **#209 QA, 2026-09-25.** Staging answered every activity read with HTTP 300, PGRST201:
   * the grouped post's membership table gave `feed_events` a second path to `media_items`,
   * and a bare `media_items(` embed cannot choose. The embed names its column now, as
   * `profiles:actor_id` always has. (The schema side is `client-embeds.test.mjs` and
   * `20261022000100`; this is the part a mock can see.)
   */
  it('names the column its title embed follows, so a second path cannot make it ambiguous', async () => {
    mockFeedRows = [event()];
    await load();
    expect(mockFeedReads[0]?.select).toContain('media_items:media_item_id(');
    expect(mockFeedReads[0]?.select).not.toMatch(/(^|[\s,])media_items\(/);
  });

  it('one malformed grouped sitting does not take the rest of the page with it', async () => {
    mockFeedRows = [
      event({ id: 'ranked-1', type: 'title_ranked' }),
      // No count, a count that is not a number, and a title that could not be embedded.
      event({ id: 'batch-a', type: 'ranking_batch', payload: { sitting: 's-a' } }),
      event({ id: 'batch-b', type: 'ranking_batch', payload: { sitting: 's-b', count: '3' } }),
      event({ id: 'batch-c', type: 'ranking_batch', payload: null, media_items: null }),
      event({ id: 'logged-1', type: 'title_logged', payload: {} }),
    ];

    const items = await load();

    expect(items.find((i) => i.id === 'ranked-1')).toBeDefined();
    expect(items.find((i) => i.id === 'logged-1')).toBeDefined();
    expect(items.find((i) => i.id === 'batch-a')?.rankedCount).toBeNull();
    expect(items.find((i) => i.id === 'batch-b')?.rankedCount).toBeNull();
  });

  /**
   * **A watchlist session is one post** (20261125000100). The grouping happens on the
   * server; the client reads the count off the post and never splits or merges a post.
   */
  it('reads a grouped watchlist post as one item, with its count', async () => {
    mockFeedRows = [
      event({ id: 'watch-1', type: 'watchlist_added', payload: { count: 5 } }),
      event({ id: 'legacy-1', type: 'watchlist_added', payload: {} }),
      event({ id: 'batch-1', type: 'ranking_batch', payload: { sitting: 's', count: 3 } }),
    ];

    const items = await load();

    expect(items).toHaveLength(3);
    expect(items.find((i) => i.id === 'watch-1')?.watchlistCount).toBe(5);
    // A post written before grouping carries no count, and reads as one title.
    expect(items.find((i) => i.id === 'legacy-1')?.watchlistCount).toBeNull();
    // Scoped to the type: a ranking sitting's count is not a watchlist count, and the
    // reverse holds too.
    expect(items.find((i) => i.id === 'batch-1')?.watchlistCount).toBeNull();
    expect(items.find((i) => i.id === 'watch-1')?.rankedCount).toBeNull();
  });

  /**
   * **A grouped post that manual removals emptied is not drawn** (B1225 W, 20261225000100).
   *
   * A removal inside a session's open window takes the title out of its post; the last one
   * leaves the post with no member. The server keeps the row, for its conversation and its
   * deep link, and marks it `empty` with a count of 0. The Feed and the profile's Recent
   * activity read through the same page reader, and that reader drops it. Both marks are
   * required: a count above zero is drawn whatever the flag says.
   */
  it('drops a grouped post that manual removals emptied, and keeps every other post', async () => {
    mockFeedRows = [
      event({
        id: 'emptied-watch',
        type: 'watchlist_added',
        payload: { count: 0, empty: true, session: true },
      }),
      event({
        id: 'emptied-session',
        type: 'ranking_batch',
        payload: { count: 0, empty: true, session: true },
      }),
      event({ id: 'watch-2', type: 'watchlist_added', payload: { count: 2, session: true } }),
      event({ id: 'flag-only', type: 'watchlist_added', payload: { count: 1, empty: true } }),
      event({ id: 'legacy-1', type: 'watchlist_added', payload: {} }),
      event({ id: 'ranked-1', type: 'title_ranked' }),
    ];

    const ids = (await load()).map((i) => i.id);

    expect(ids).not.toContain('emptied-watch');
    expect(ids).not.toContain('emptied-session');
    expect(ids).toEqual(expect.arrayContaining(['watch-2', 'flag-only', 'legacy-1', 'ranked-1']));
  });

  /**
   * **And the page boundary does not move** (B1225 W). The cursor is taken from the raw
   * rows before anything is dropped, so a page that was all emptied posts is read past,
   * from its last raw row, rather than served again or ending the feed.
   */
  it('a page that manual removals emptied whole is read past from its last raw row', async () => {
    const emptied = Array.from({ length: FEED_PAGE_SIZE }, (_, n) =>
      event({
        id: `emptied-${n}`,
        type: 'watchlist_added',
        payload: { count: 0, empty: true, session: true },
      }),
    );
    mockFeedQueue = [
      { rows: emptied },
      { rows: [event({ id: 'after-emptied', type: 'title_ranked' })] },
    ];
    const start = mockFeedReads.length;

    const items = await load();

    const reads = mockFeedReads.slice(start);
    expect(items.map((i) => i.id)).toEqual(['after-emptied']);
    expect(reads).toHaveLength(2);
    expect(reads[0]?.limit).toBe(FEED_PAGE_SIZE);
    expect(reads[0]?.or).toBeNull();
    expect(reads[1]?.or).toEqual(expect.stringContaining(`emptied-${FEED_PAGE_SIZE - 1}`));
  });

  it('a refetch after the post grows shows the new count on the same post, in the same place', async () => {
    const grown = (count: number) => [
      event({ id: 'newer', type: 'title_ranked', created_at: '2026-11-15T10:20:00Z' }),
      event({
        id: 'watch-1',
        type: 'watchlist_added',
        payload: { count },
        created_at: '2026-11-15T10:00:00Z',
      }),
    ];
    mockFeedRows = grown(2);
    const first = await load();
    mockFeedRows = grown(4);
    const second = await load();

    expect(second.map((i) => i.id)).toEqual(first.map((i) => i.id));
    expect(first.find((i) => i.id === 'watch-1')?.watchlistCount).toBe(2);
    expect(second.find((i) => i.id === 'watch-1')?.watchlistCount).toBe(4);
  });

  it('a malformed watchlist count reads as a single title rather than failing the page', async () => {
    mockFeedRows = [
      event({ id: 'watch-a', type: 'watchlist_added', payload: { count: '3' } }),
      event({ id: 'watch-b', type: 'watchlist_added', payload: null }),
    ];
    const items = await load();
    expect(items.find((i) => i.id === 'watch-a')?.watchlistCount).toBeNull();
    expect(items.find((i) => i.id === 'watch-b')?.watchlistCount).toBeNull();
  });

  it('resolves who a story is about, in one call for the page', async () => {
    mockFeedRows = [followRow(), followRow({ id: 'follow-2' }), event()];
    mockFollowPeopleRows = [
      named('follow-1', 'ravi'),
      named('follow-1', 'ben'),
      named('follow-2', 'cy'),
    ];

    const items = await load();
    const first = items.find((item) => item.id === 'follow-1');

    expect(first?.followed.map((person) => person.username)).toEqual(['ravi', 'ben']);
    expect(items.find((item) => item.id === 'follow-2')?.followed).toHaveLength(1);
    // An ordinary ranking row carries none, and is not asked about.
    expect(items.find((item) => item.id === 'event-1')?.followed).toEqual([]);

    const calls = rpcCalls.filter((call) => call.name === 'follow_activity_people');
    expect(calls).toHaveLength(1);
    expect(calls[0]?.args.p_event_ids).toEqual(['follow-1', 'follow-2']);
  });

  it('does not ask at all when the page holds no follow story', async () => {
    mockFeedRows = [event()];
    await load();

    expect(rpcCalls.filter((call) => call.name === 'follow_activity_people')).toHaveLength(0);
  });

  it('marks a private member so the row can offer Request rather than Follow', async () => {
    mockFeedRows = [followRow()];
    mockFollowPeopleRows = [named('follow-1', 'ravi', { visibility: 'private' })];

    const items = await load();

    expect(items[0]?.followed[0]?.isPrivate).toBe(true);
  });

  /**
   * **A story with nobody the reader may see is not a row** (§A12).
   *
   * It happens legitimately: a story about one person who has since blocked the reader, or
   * one whose only member is the reader themselves — `follow_activity_people` excludes the
   * caller, because a Follow control pointed at yourself cannot exist. Dropping is the
   * honest outcome; a row reading "Abi followed" is a sentence with a hole in it.
   */
  it('drops a story the reader may see nobody in', async () => {
    mockFeedRows = [followRow(), event()];
    mockFollowPeopleRows = [];

    const items = await load();

    expect(items.map((item) => item.id)).toEqual(['event-1']);
  });

  it('drops it when the resolution failed, rather than drawing half a sentence', async () => {
    mockFeedRows = [followRow(), event()];
    mockFollowPeopleError = { message: 'nope' };

    const items = await load();

    // The ranking survives: a failed enrichment costs the row it belonged to and no more,
    // which is the rule the notes and the companions already follow.
    expect(items.map((item) => item.id)).toEqual(['event-1']);
  });

  /**
   * **The reader's own follow stories, out of their own feed** (§A10, last line).
   *
   * The feed's actor set is the reader plus the people they follow, which is what puts
   * their own rankings in their own feed — right for a ranking and wrong for a follow:
   * "You followed Ravi and 4 others" is the app telling somebody what they just did.
   *
   * Their own *rankings* must survive it, which is the other half of the assertion and the
   * one a too-broad filter would break.
   */
  it('drops the reader’s own follow story and keeps their own ranking', async () => {
    mockFeedRows = [
      followRow({ id: 'mine', actor_id: 'user-1' }),
      followRow({ id: 'theirs' }),
      event({ id: 'my-ranking', actor_id: 'user-1' }),
    ];
    mockFollowPeopleRows = [named('theirs', 'ravi'), named('mine', 'ravi')];

    const items = await load();

    expect(items.map((item) => item.id)).toEqual(['theirs', 'my-ranking']);
    // And it is dropped before the read, so the RPC is never asked about it.
    const calls = rpcCalls.filter((call) => call.name === 'follow_activity_people');
    expect(calls[0]?.args.p_event_ids).toEqual(['theirs']);
  });

  /**
   * The cursor comes from the **raw** rows, before either drop. A cursor taken after them
   * would rewind past every dropped row and serve the tail of this page a second time —
   * which is exactly the duplicate the keyset exists to make impossible.
   */
  it('pages from the last row the server sent, not the last row it kept', async () => {
    const page = Array.from({ length: FEED_PAGE_SIZE }, (_, i) =>
      i === FEED_PAGE_SIZE - 1
        ? followRow({ id: 'last', actor_id: 'user-1', created_at: '2026-08-01T00:00:00Z' })
        : event({ id: `event-${i}`, created_at: '2026-08-15T00:00:00Z' }),
    );
    mockFeedQueue = [{ rows: page }, { rows: [] }];

    const { feed, view } = await open();
    await act(async () => {
      await feed().fetchNextPage();
    });
    await waitFor(() => expect(view.result.current.isFetchingNextPage).toBe(false));

    // The dropped row's own timestamp, which is the boundary the server was given.
    expect(mockFeedReads[1]?.or).toContain('2026-08-01T00:00:00Z');
  });
});

/**
 * **Each post keeps its own watch's score** (founder delta QA, 2026-09-21): Watch 1 at 9.0,
 * Watch 2 re-ranked to 8.3 — and a later pure rerank to 7.1 moves neither card, only the
 * current score. `supabase/tests/watch-details.test.mjs` proves the RPC on real rows.
 */
describe('a rewatch keeps each post at its own viewing', () => {
  const posted = (id: string, score: number, bucket: string, watch?: string) =>
    event({
      id,
      payload: {
        position: 1,
        category: 'movies',
        bucket,
        score,
        ...(watch ? { again: true, watch_event_id: watch } : {}),
      },
    });
  // The current opinion, after a later Edit ranking.
  const current = {
    user_id: 'user-1',
    media_item_id: 'film-1',
    category: 'movies',
    bucket: 'fine',
    position: 4,
    score: 7.1,
  };

  it('keeps Watch 1 at 9.0 and Watch 2 at 8.3 after a later rerank, and numbers the rewatch', async () => {
    mockFeedRows = [posted('post-2', 8.3, 'loved', 'w2'), posted('post-1', 9.0, 'loved')];
    mockScoreRows = [current];
    mockWatchScoreRows = [
      { event_id: 'post-1', score: '9.0', bucket: 'loved', watch_number: null },
      { event_id: 'post-2', score: '8.3', bucket: 'loved', watch_number: 2 },
    ];

    const items = await load();
    const byId = new Map(items.map((item) => [item.id, item]));
    expect(byId.get('post-1')).toMatchObject({ score: 9, bucket: 'loved', watchNumber: null });
    expect(byId.get('post-2')).toMatchObject({ score: 8.3, bucket: 'loved', watchNumber: 2 });
    expect(rpcCalls.filter((call) => call.name === 'feed_watch_scores')).toHaveLength(1);
  });

  it('does not copy a title-level review from Watch 1 to a new rewatch post', async () => {
    mockFeedRows = [posted('post-2', 8.5, 'loved', 'w2'), posted('post-1', 8.0, 'loved')];
    mockNoteRows = [
      {
        user_id: 'user-1',
        media_item_id: 'film-1',
        note: 'Review from the first viewing.',
        has_spoilers: true,
      },
    ];
    mockWatchScoreRows = [
      { event_id: 'post-1', score: '8.0', bucket: 'loved', watch_number: null },
      { event_id: 'post-2', score: '8.5', bucket: 'loved', watch_number: 2 },
    ];

    const byId = new Map((await load()).map((item) => [item.id, item]));
    expect(byId.get('post-1')?.note).toEqual({
      text: 'Review from the first viewing.',
      hasSpoilers: true,
    });
    expect(byId.get('post-2')).toMatchObject({ watchNumber: 2, score: 8.5, isRewatch: true });
    expect(byId.get('post-2')?.note).toBeNull();
  });

  it('shows B its own shared review and A the title review (B403R)', async () => {
    mockFeedRows = [posted('post-2', 9.1, 'loved', 'w2'), posted('post-1', 10, 'loved')];
    mockNoteRows = [
      { user_id: 'user-1', media_item_id: 'film-1', note: 'A: the ending', has_spoilers: true },
    ];
    mockWatchReviewRows = [
      { event_id: 'post-2', watch_event_id: 'w2', note: 'B: kinder second time', has_spoilers: false },
    ];

    const byId = new Map((await load()).map((item) => [item.id, item]));
    expect(byId.get('post-1')?.note).toEqual({ text: 'A: the ending', hasSpoilers: true });
    expect(byId.get('post-2')?.note).toEqual({ text: 'B: kinder second time', hasSpoilers: false });
    const asked = rpcCalls.find((call) => call.name === 'watch_reviews_for_posts');
    // One read for the page's posts of one viewing: the rewatch's and the first ranking's.
    expect(asked?.args).toEqual({ p_event_ids: ['post-2', 'post-1'] });
  });

  it('shows no text on a rewatch post whose viewing is private (C)', async () => {
    mockFeedRows = [posted('post-3', 9.1, 'loved', 'w3'), posted('post-1', 10, 'loved')];
    mockNoteRows = [
      { user_id: 'user-1', media_item_id: 'film-1', note: 'A: the ending', has_spoilers: true },
    ];
    // The server answers public viewings only: C is not in its answer.
    mockWatchReviewRows = [];

    const byId = new Map((await load()).map((item) => [item.id, item]));
    expect(byId.get('post-3')?.note).toBeNull();
    expect(byId.get('post-1')?.note?.text).toBe('A: the ending');
  });

  it('shows a shared first viewing’s review on the first post, when there is no title review', async () => {
    mockFeedRows = [posted('post-2', 9.1, 'loved', 'w2'), posted('post-1', 10, 'loved')];
    mockNoteRows = [];
    mockWatchReviewRows = [
      { event_id: 'post-1', watch_event_id: 'w1', note: 'First: shared', has_spoilers: true },
      { event_id: 'post-2', watch_event_id: 'w2', note: 'B: kinder second time', has_spoilers: false },
    ];

    const byId = new Map((await load()).map((item) => [item.id, item]));
    expect(byId.get('post-1')?.note).toEqual({ text: 'First: shared', hasSpoilers: true });
    expect(byId.get('post-2')?.note?.text).toBe('B: kinder second time');
    // One batched read for the page's ranking posts.
    const asked = rpcCalls.filter((call) => call.name === 'watch_reviews_for_posts');
    expect(asked).toHaveLength(1);
    expect(asked[0]!.args).toEqual({ p_event_ids: ['post-2', 'post-1'] });
  });

  it('never puts a watch review over the title review on the first post', async () => {
    mockFeedRows = [posted('post-1', 10, 'loved')];
    mockNoteRows = [
      { user_id: 'user-1', media_item_id: 'film-1', note: 'A: the ending', has_spoilers: true },
    ];
    mockWatchReviewRows = [
      { event_id: 'post-1', watch_event_id: 'w1', note: 'First: shared', has_spoilers: false },
    ];

    const keptTitleReview = await only();
    expect(keptTitleReview.note).toEqual({ text: 'A: the ending', hasSpoilers: true });
    // It keeps the title's review, so it keeps that review's name, not the viewing's (B1225).
    expect(keptTitleReview.noteId).not.toBe('w1');
  });

  it('keeps public watch tags on the first post and gives none to the rewatch post', async () => {
    mockFeedRows = [posted('post-2', 8.5, 'loved', 'w2'), posted('post-1', 8.0, 'loved')];
    mockWatchTagRows = [
      { tagger_id: 'user-1', media_item_id: 'film-1', profiles: { display_name: 'Anna', username: 'anna' } },
    ];
    mockWatchScoreRows = [
      { event_id: 'post-1', score: '8.0', bucket: 'loved', watch_number: null },
      { event_id: 'post-2', score: '8.5', bucket: 'loved', watch_number: 2 },
    ];

    const byId = new Map((await load()).map((item) => [item.id, item]));
    expect(byId.get('post-1')?.companions).toEqual([expect.stringMatching(/anna/i)]);
    expect(byId.get('post-2')?.companions).toEqual([]);
  });

  it('does not borrow the review even if the optional watch-score lookup fails', async () => {
    mockFeedRows = [posted('post-2', 8.5, 'loved', 'w2')];
    mockWatchScoreRows = null;
    mockNoteRows = [
      { user_id: 'user-1', media_item_id: 'film-1', note: 'Old review', has_spoilers: false },
    ];

    const item = await only();
    expect(item).toMatchObject({ isRewatch: true, score: 8.5, watchNumber: null, note: null });
    expect(rpcCalls.find((call) => call.name === 'public_notes')).toBeUndefined();
  });

  it('keeps the posted score, and no watch line, when the watch read fails', async () => {
    mockFeedRows = [posted('post-2', 8.3, 'loved', 'w2')];
    mockScoreRows = [current];
    mockWatchScoreRows = null;

    expect(await only()).toMatchObject({ score: 8.3, watchNumber: null });
  });

  it('does not duplicate posts', async () => {
    mockFeedRows = [posted('post-2', 8.3, 'loved', 'w2'), posted('post-1', 9.0, 'loved')];
    mockWatchScoreRows = [
      { event_id: 'post-2', score: '8.3', bucket: 'loved', watch_number: 2 },
    ];
    expect(await load()).toHaveLength(2);
  });

  /**
   * B401 R preservation (GREEN on f71b42c): a backdated viewing may renumber the original
   * post's watch, but the review stays where it was published. Only a post marked as a
   * rewatch (`payload.again`) gives the review up; an ordinal never decides it. #400's
   * legacy watch-number guard fails this.
   */
  it('keeps the review on the original post when a backdated watch renumbers it', async () => {
    mockFeedRows = [
      event({
        id: 'post-1',
        payload: { position: 1, category: 'movies', bucket: 'loved', score: 9.0, watch_event_id: 'w1' },
      }),
    ];
    mockNoteRows = [
      {
        user_id: 'user-1',
        media_item_id: 'film-1',
        note: 'Review from the first viewing.',
        has_spoilers: true,
      },
    ];
    mockWatchScoreRows = [{ event_id: 'post-1', score: '9.0', bucket: 'loved', watch_number: 2 }];

    expect(await only()).toMatchObject({
      watchNumber: 2,
      note: { text: 'Review from the first viewing.', hasSpoilers: true },
    });
  });
});

/**
 * **Shows and TV updates in the feed** (TV show & season ranking, 2026-11-14). A show's
 * ranking is an ordinary `title_ranked` in category `tv_shows`; a standalone TV re-ranking
 * that moved the title carries `update: true`. Neither changes anything else about a row.
 */
describe('a show, and a TV ranking update, in the feed', () => {
  it('carries a show ranking and its category through unchanged', async () => {
    mockFeedRows = [
      event({
        media_item_id: 'show-1',
        payload: { position: 2, category: 'tv_shows', bucket: 'loved', score: 9.1 },
        media_items: { ...media, kind: 'series', title: 'Shameless', runtime_minutes: null },
      }),
    ];
    const item = await only();
    expect(item).toMatchObject({ kind: 'series', category: 'tv_shows', update: false });
  });

  it('marks an update post, and only a title_ranked one', async () => {
    mockFeedRows = [
      event({
        payload: {
          position: 4,
          category: 'tv_seasons',
          bucket: 'fine',
          score: 5.2,
          update: true,
        },
        media_items: { ...media, kind: 'season', title: 'Season 4' },
      }),
    ];
    expect((await only()).update).toBe(true);
  });
});
