import { renderHook } from '@testing-library/react-native';

import { useForYou } from './use-for-you';

// Count collection traversals, not elapsed time on a shared test runner.
// A second page or a focus repaint should only redraw from the scored slate.
let mockReads = 0;
let mockKey: unknown[] = [];
const mockEmpty: never[] = [];
let mockRows = Array.from({ length: 400 }, (_, i) => ({
  get mediaItemId() {
    mockReads++;
    return 'film-' + i;
  },
  title: 'Film ' + i,
  bucket: 'loved',
  position: i + 1,
  kind: 'movie',
  category: 'movies',
  genres: ['Drama'],
}));
jest.mock('@/features/collection/use-collection', () => ({
  useRankedCollection: (_id: string, type: string) => ({
    data: type === 'movies' ? mockRows : mockEmpty,
    isSuccess: true,
  }),
  useLoggedCollection: () => ({}),
}));
jest.mock('@/features/collection/use-watched', () => ({
  useWatched: () => ({ data: mockEmpty }),
}));
jest.mock('./use-engine', () => ({ useRecommendationEngine: () => ({ data: 'v1' }) }));
jest.mock('./use-dismissed', () => ({ useDismissedTitles: () => ({}) }));
jest.mock('./use-exposure', () => ({ useRecommendationExposure: () => ({}) }));
jest.mock('./session-seed', () => ({
  useRecommendationArrangement: () => ({}),
  recommendationAnchorSeed: () => 7,
  ensureRecommendationLifecycle: () => {},
}));
jest.mock('@tanstack/react-query', () => ({
  useQuery: ({ queryKey }: { queryKey: unknown[] }) => {
    mockKey = queryKey;
    return {};
  },
}));

it('skips repeated scans on pagination and responds to a changed ranking or account', async () => {
  const view = await renderHook(
    ({ user, page }: { user: string; page: number }) =>
      useForYou(user, 'movies', undefined, page),
    { initialProps: { user: 'one', page: 1 } },
  );
  const first = mockKey;
  expect(mockReads).toBeGreaterThan(0);
  mockReads = 0;
  await view.rerender({ user: 'one', page: 2 });
  expect(mockKey).toEqual(first);
  expect(mockReads).toBe(0);
  mockRows = mockRows.slice(1);
  await view.rerender({ user: 'one', page: 2 });
  expect(mockReads).toBeGreaterThan(0);
  expect(mockKey).not.toEqual(first);
  const second = mockKey;
  await view.rerender({ user: 'two', page: 1 });
  expect(mockKey).not.toEqual(second);
  expect(mockKey[1]).toBe('two');
});
