import { waitFor } from '@testing-library/react-native';

import { renderHookWithProviders } from '@/test-utils/render';

import { resetImpressions } from './impressions';
import { resetRecommendationSession } from './session-seed';
import { useForYou } from './use-for-you';

/**
 * **A cold For You's first catalogue reads leave with the rankings** (P17-4).
 *
 * The trending list and the cached `similar` lists of the liked band are the same for every
 * reader and depend on nothing but the medium and the rankings. They used to leave only once
 * every gate of the slate had settled, so the slowest of those (here, the dismissed titles,
 * held back on purpose) stood in front of the wall's first catalogue read. Counted, not
 * timed: which reads have left while a gate is still out, and that the slate then reuses
 * them rather than asking again.
 */

jest.mock('@/lib/analytics', () => ({ track: jest.fn() }));

const mockReads: Record<string, number> = {};
const mockSimilarIds: string[][] = [];
let mockTables: Record<string, unknown[]> = {};
/** The dismissed read, held until the test lets it go. */
let mockReleaseDismissed: (() => void) | null = null;

jest.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: () => Promise.resolve({ data: null, error: null }),
    from: (table: string) => {
      mockReads[table] = (mockReads[table] ?? 0) + 1;
      const chain: Record<string, unknown> = {};
      for (const method of ['select', 'eq', 'gt', 'gte', 'lte', 'order', 'limit', 'not', 'is']) {
        chain[method] = () => chain;
      }
      chain.in = (column: string, values: string[]) => {
        if (table === 'media_cache' && column === 'media_item_id') mockSimilarIds.push([...values]);
        return chain;
      };
      chain.maybeSingle = () => Promise.resolve({ data: (mockTables[table] ?? [])[0] ?? null, error: null });
      chain.then = (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) => {
        const answer = { data: mockTables[table] ?? [], error: null };
        if (table === 'recommendation_feedback') {
          return new Promise((done) => {
            mockReleaseDismissed = () => done(answer);
          }).then(resolve, reject);
        }
        return Promise.resolve(answer).then(resolve, reject);
      };
      return chain;
    },
  },
}));

const mockLoved = Array.from({ length: 6 }, (_, index) => ({
  mediaItemId: `film-${index}`,
  title: `Film ${index}`,
  year: 2010 + index,
  posterPath: null,
  bucket: 'loved' as const,
  position: index + 1,
  kind: 'movie' as const,
  category: 'movies' as const,
  genres: ['Drama'],
  language: 'en',
  score: 9 - index / 10,
}));
jest.mock('@/features/collection/use-collection', () => ({
  useRankedCollection: (_id: string, type: string) => ({
    data: type === 'movies' ? mockLoved : [],
    isSuccess: true,
    isPending: false,
  }),
  useLoggedCollection: () => ({ data: { entries: [] }, isSuccess: true, isPending: false }),
}));
jest.mock('@/features/collection/use-watched', () => ({
  useWatched: () => ({ data: new Set<string>(), isSuccess: true, isPending: false }),
}));
jest.mock('./use-engine', () => ({
  useRecommendationEngine: () => ({ data: 'v1', isPending: false, isSuccess: true }),
  ENGINE_REREAD_MS: 60_000,
}));

beforeEach(() => {
  for (const key of Object.keys(mockReads)) delete mockReads[key];
  mockSimilarIds.length = 0;
  mockReleaseDismissed = null;
  mockTables = {
    provider_list_cache: [{ payload: { ids: ['pop-1', 'pop-2'] } }],
    // Every liked title already has a cached list, so no fill (and no read after one) runs:
    // the only `media_cache` reads are the ones this is about.
    media_cache: Array.from({ length: 6 }, (_, index) => ({
      media_item_id: `film-${index}`,
      payload: { ids: [`rec-${index}`] },
      expires_at: '2999-01-01T00:00:00.000Z',
    })),
    media_items: [],
  };
  resetRecommendationSession();
  resetImpressions();
});

it('reads trending and the cached lists while a gate is still out, then reuses both', async () => {
  const view = await renderHookWithProviders(() => useForYou('user-1', 'movies', undefined, 1));
  // The dismissed read is still out, so the slate has not started...
  await waitFor(() => expect(mockReleaseDismissed).not.toBeNull());
  // ...but its two public reads already have, for the liked band's ids.
  await waitFor(() => expect(mockReads.media_cache).toBe(1));
  expect(mockReads.provider_list_cache).toBe(1);
  expect(mockSimilarIds).toEqual([mockLoved.map((row) => row.mediaItemId)]);
  // The candidate read is the slate's own: not yet.
  expect(mockReads.media_items ?? 0).toBe(0);
  expect(view.result.current.isPending).toBe(true);

  mockReleaseDismissed!();
  await waitFor(() => expect(view.result.current.isPending).toBe(false));
  // The slate ran, and asked neither again.
  expect(mockReads.media_items).toBeGreaterThanOrEqual(1);
  expect(mockReads.media_cache).toBe(1);
  expect(mockReads.provider_list_cache).toBe(1);
});

it('asks the reader’s own lists only after the rankings it reads them for', async () => {
  // No account: nothing is read at all, the public lists included.
  await renderHookWithProviders(() => useForYou('', 'movies', undefined, 1));
  await new Promise((done) => setTimeout(done, 10));
  expect(mockReads.media_cache ?? 0).toBe(0);
  expect(mockReads.provider_list_cache ?? 0).toBe(0);
});
