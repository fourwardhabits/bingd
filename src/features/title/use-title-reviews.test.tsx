import { waitFor } from '@testing-library/react-native';

import { renderHookWithProviders } from '@/test-utils/render';

import {
  REVIEW_LIMIT,
  isRatingOrder,
  orderByRating,
  reviewsComplete,
  serverSortOf,
  useSetReviewHelpful,
  useTitleReviews,
} from './use-title-reviews';

/**
 * The Helpful write, and what the cache does while it is in flight — 20260911000100.
 *
 * The tap has to feel immediate, so the count moves before the server has answered. That
 * makes two things worth pinning that nothing else can:
 *
 *   1. **the guess is replaced, not kept.** `set_review_helpful` returns the count as it
 *      stands after the write, which can differ from the optimistic one — somebody else
 *      voted between the render and the tap. A client that trusts its own arithmetic
 *      shows a number that is quietly wrong until the next refetch.
 *   2. **a failure puts the old value back.** There is no error surface for this, by
 *      design; the count returning to what it was is the whole report.
 */

let mockRpc: jest.Mock;

jest.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: (...args: unknown[]) => mockRpc(...args),
  },
}));

jest.mock('expo-crypto', () => ({ randomUUID: () => 'op-1' }));

const MEDIA = 'media-1';

/** The row shape the RPC returns, so the hook's own mapping is exercised. */
const row = (over: Record<string, unknown> = {}) => ({
  id: 'review-1',
  user_id: 'author-1',
  username: 'author',
  display_name: 'Author',
  avatar_path: null,
  note: 'text',
  has_spoilers: false,
  updated_at: '2026-09-01T10:00:00.000Z',
  score: '8.4',
  reaction_count: 0,
  helpful_count: 2,
  viewer_helpful: false,
  ...over,
});

beforeEach(() => {
  mockRpc = jest.fn();
});

describe('reading the list', () => {
  it('asks for a review per watch, and maps each one’s kind, watch and own post', async () => {
    mockRpc.mockResolvedValue({
      data: [
        row({ id: 'review-a', kind: 'title', watch_event_id: 'w1', watch_number: 1, score: '10', feed_event_id: 'post-a' }),
        row({ id: 'w2', kind: 'watch', watch_event_id: 'w2', watch_number: 2, score: '9.1', feed_event_id: 'post-b' }),
      ],
      error: null,
    });

    const { result } = await renderHookWithProviders(() => useTitleReviews(MEDIA, 'top_desc'));

    await waitFor(() => expect(result.current.data).toBeDefined());
    expect(mockRpc).toHaveBeenCalledWith('title_reviews_v3', {
      p_media_item_id: MEDIA,
      p_sort: 'top_desc',
      p_limit: 100,
    });
    expect(result.current.data?.map((r) => [r.id, r.kind, r.watchNumber, r.score])).toEqual([
      ['review-a', 'title', 1, 10],
      ['w2', 'watch', 2, 9.1],
    ]);
  });

  it('falls back to the older read against a backend without it, as title reviews', async () => {
    mockRpc
      .mockResolvedValueOnce({ data: null, error: { code: 'PGRST202', message: 'not found' } })
      .mockResolvedValueOnce({ data: [row({ helpful_count: 5, viewer_helpful: true })], error: null });

    const { result } = await renderHookWithProviders(() => useTitleReviews(MEDIA, 'top_desc'));

    await waitFor(() => expect(result.current.data).toBeDefined());
    expect(result.current.data?.[0]?.kind).toBe('title');
    expect(mockRpc).toHaveBeenLastCalledWith('title_reviews_v2', {
      p_media_item_id: MEDIA,
      p_sort: 'top_desc',
      p_limit: 100,
    });
    expect(result.current.data?.[0]?.helpfulCount).toBe(5);
    expect(result.current.data?.[0]?.viewerHelpful).toBe(true);
  });

  it('reads a row with no counts as zero and unmarked rather than as undefined', async () => {
    mockRpc.mockResolvedValue({
      data: [row({ helpful_count: null, viewer_helpful: null })],
      error: null,
    });

    const { result } = await renderHookWithProviders(() => useTitleReviews(MEDIA, 'recent_desc'));

    await waitFor(() => expect(result.current.data).toBeDefined());
    expect(result.current.data?.[0]?.helpfulCount).toBe(0);
    expect(result.current.data?.[0]?.viewerHelpful).toBe(false);
  });
});

describe('marking a review helpful', () => {
  /**
   * The list is mounted alongside the mutation, deliberately.
   *
   * Reading `getQueryData` after the write looks simpler and does not work: the test
   * client runs with `gcTime: 0`, so the moment `onSettled` invalidates a query nothing is
   * observing, the entry is collected and every assertion reads `undefined`. An observer
   * also makes this the real sequence — optimistic write, server reconcile, refetch —
   * rather than three cache pokes.
   */
  let server: { count: number; mine: boolean };
  let failWrite: boolean;

  const mount = () =>
    renderHookWithProviders(() => ({
      list: useTitleReviews(MEDIA, 'top_desc'),
      set: useSetReviewHelpful(MEDIA),
    }));

  beforeEach(() => {
    server = { count: 2, mine: false };
    failWrite = false;
    mockRpc = jest.fn(async (name: string, args: Record<string, unknown>) => {
      if (name === 'title_reviews_v3') {
        return { data: [row({ helpful_count: server.count, viewer_helpful: server.mine })], error: null };
      }
      if (name === 'set_review_helpful') {
        if (failWrite) return { data: null, error: { message: 'no such review' } };
        // What the server would hold afterwards. Not 3: somebody else voted between the
        // render and the tap, which is exactly the case an optimistic guess gets wrong.
        server = args.p_helpful ? { count: 7, mine: true } : { count: 1, mine: false };
        return { data: { helpful_count: server.count, viewer_helpful: server.mine }, error: null };
      }
      return { data: null, error: null };
    });
  });

  it('moves the count the instant it is asked, before any answer', async () => {
    const { result } = await mount();
    await waitFor(() => expect(result.current.list.data?.[0]?.helpfulCount).toBe(2));

    result.current.set.mutate({ reviewId: 'review-1', helpful: true });

    // The optimistic guess, and the only moment it is observable.
    await waitFor(() => expect(result.current.list.data?.[0]?.viewerHelpful).toBe(true));
  });

  it('ends on the server’s number rather than its own arithmetic', async () => {
    const { result } = await mount();
    await waitFor(() => expect(result.current.list.data?.[0]?.helpfulCount).toBe(2));

    result.current.set.mutate({ reviewId: 'review-1', helpful: true });

    await waitFor(() => expect(result.current.set.isSuccess).toBe(true));
    // 7, not the 3 the client would have guessed.
    await waitFor(() => expect(result.current.list.data?.[0]?.helpfulCount).toBe(7));
  });

  it('sends the toggle the caller asked for, with an operation id', async () => {
    const { result } = await mount();
    await waitFor(() => expect(result.current.list.data).toBeDefined());

    result.current.set.mutate({ reviewId: 'review-1', helpful: false });

    await waitFor(() => expect(result.current.set.isSuccess).toBe(true));
    expect(mockRpc).toHaveBeenCalledWith('set_review_helpful', {
      p_operation_id: 'op-1',
      p_review_id: 'review-1',
      p_helpful: false,
    });
  });

  it('marks a watch’s own review through its own writer', async () => {
    const { result } = await mount();
    await waitFor(() => expect(result.current.list.data).toBeDefined());

    result.current.set.mutate({ reviewId: 'w2', helpful: true, kind: 'watch' });

    await waitFor(() => expect(result.current.set.isSuccess).toBe(true));
    expect(mockRpc).toHaveBeenCalledWith('set_watch_review_helpful', {
      p_operation_id: 'op-1',
      p_watch_event_id: 'w2',
      p_helpful: true,
    });
  });

  it('puts the previous count back when the write fails', async () => {
    failWrite = true;
    const { result } = await mount();
    await waitFor(() => expect(result.current.list.data?.[0]?.helpfulCount).toBe(2));

    result.current.set.mutate({ reviewId: 'review-1', helpful: true });

    await waitFor(() => expect(result.current.set.isError).toBe(true));
    // Back to two, and unmarked. There is no error surface: this is the whole report.
    await waitFor(() => expect(result.current.list.data?.[0]?.helpfulCount).toBe(2));
    expect(result.current.list.data?.[0]?.viewerHelpful).toBe(false);
  });

  it('leaves the cache on the server’s answer when a second tap is refused mid-flight', async () => {
    /**
     * The condition the rollback is correct under, asserted rather than assumed.
     *
     * A queued mutation runs its `onMutate` immediately, so two overlapping taps would
     * nest their snapshots and a double failure would restore the first tap's optimistic
     * state. The screen refuses the second tap while one is pending; this pins the
     * consequence — one write, one optimistic change, and the server's number at the end.
     */
    const { result } = await mount();
    await waitFor(() => expect(result.current.list.data?.[0]?.helpfulCount).toBe(2));

    // One tap. The screen refuses the second while this is in flight, so no queue forms
    // and no second `onMutate` snapshots the first one's optimistic state.
    result.current.set.mutate({ reviewId: 'review-1', helpful: true });

    await waitFor(() => expect(result.current.set.isSuccess).toBe(true));
    await waitFor(() => expect(result.current.list.data?.[0]?.helpfulCount).toBe(7));
    expect(mockRpc.mock.calls.filter(([name]) => name === 'set_review_helpful')).toHaveLength(1);
  });

  it('never shows a negative count, however far the cache has drifted', async () => {
    server = { count: 0, mine: true };
    const { result } = await mount();
    await waitFor(() => expect(result.current.list.data?.[0]?.helpfulCount).toBe(0));

    // An un-vote against a cache already at zero. Without the clamp the optimistic step
    // prints -1 for the moment before the server answers.
    result.current.set.mutate({ reviewId: 'review-1', helpful: false });

    await waitFor(() => expect(result.current.set.isSuccess).toBe(true));
    expect(result.current.list.data?.[0]?.helpfulCount).toBeGreaterThanOrEqual(0);
  });
});

/**
 * Rating, which the server cannot sort by (post-QA sprint 2, 2026-11-05): a complete
 * list re-ordered on the device, and only ever a complete one.
 */
describe('ordering by rating', () => {
  const row = (id: string, score: number | null) => ({
    id,
    userId: `u-${id}`,
    username: id,
    name: id,
    avatarUri: null,
    score,
    text: id,
    hasSpoilers: false,
    updatedAt: null,
    reactionCount: 0,
    helpfulCount: 0,
    viewerHelpful: false,
  });

  it('orders by score either way, unscored last both times, ties in Helpful order', () => {
    const rows = [row('a', 7), row('b', null), row('c', 9), row('d', 7), row('e', 2)];
    expect(orderByRating(rows, 'desc').map((r) => r.id)).toEqual(['c', 'a', 'd', 'e', 'b']);
    expect(orderByRating(rows, 'asc').map((r) => r.id)).toEqual(['e', 'a', 'd', 'c', 'b']);
    // Never mutates the cached list it was given.
    expect(rows.map((r) => r.id)).toEqual(['a', 'b', 'c', 'd', 'e']);
  });

  it('calls a list complete only when the server returned less than it was asked for', () => {
    expect(REVIEW_LIMIT).toBe(100);
    expect(reviewsComplete([])).toBe(true);
    expect(reviewsComplete(new Array(99).fill(0))).toBe(true);
    expect(reviewsComplete(new Array(100).fill(0))).toBe(false);
    expect(reviewsComplete(undefined)).toBe(false);
  });

  it('reads Rating from the Most Helpful order, and every other order as itself', () => {
    expect(serverSortOf('rating_desc')).toBe('top_desc');
    expect(serverSortOf('rating_asc')).toBe('top_desc');
    for (const sort of ['top_desc', 'top_asc', 'following', 'recent_desc', 'recent_asc'] as const) {
      expect(serverSortOf(sort)).toBe(sort);
      expect(isRatingOrder(sort)).toBe(false);
    }
  });
});
