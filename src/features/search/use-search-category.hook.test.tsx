import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { queryKeys } from '@/lib/query';

import { categoryById, type SearchCategory } from './categories';
import { emptyFilters } from '../collection/filters';
import { orderedShelf, useSearchCategory, type CategoryShelf } from './use-search-category';

/**
 * L1c: a shelf never shows another viewer's or another shelf's titles while its own request
 * is in flight, and a same-key refetch keeps what it has.
 *
 * Every read is held until the test releases it, so "while the new request is held" is a
 * state the test stands in rather than a race it hopes to win.
 */
type Held = { resolve: (rows: unknown[]) => void };
const mockHeld: Held[] = [];

jest.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: () =>
      new Promise<unknown[]>((resolve) => mockHeld.push({ resolve })).then((rows) => ({
        data: { 'on-repeat': rows },
        error: null,
      })),
    from: () => {
      const chain: Record<string, unknown> = {};
      for (const method of [
        'select',
        'eq',
        'in',
        'gte',
        'lte',
        'not',
        'order',
        'limit',
        'overlaps',
        'gt',
      ]) {
        chain[method] = () => chain;
      }
      chain.then = (resolve: (value: unknown) => unknown) =>
        new Promise<unknown[]>((release) => mockHeld.push({ resolve: release })).then((rows) =>
          resolve({ data: rows, error: null }),
        );
      return chain;
    },
  },
}));

const synthetic: CategoryShelf = {
  items: [
    {
      id: 'first-viewer-rewatch',
      kind: 'movie',
      title: 'First viewer’s rewatch',
      year: 2001,
      posterPath: null,
    },
  ],
  empty: false,
};

const onRepeat = categoryById('on-repeat')!;
const food = categoryById('food-classics')!;

function setup(initial: { category: SearchCategory; viewer: string }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(queryKeys.searchCategory('on-repeat', 'first'), synthetic);
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return { client, wrapper, initial };
}

beforeEach(() => {
  mockHeld.length = 0;
});

it('does not carry the first viewer’s On Repeat to a second viewer while it loads', async () => {
  const { wrapper } = setup({ category: onRepeat, viewer: 'first' });
  const hook = await renderHook(
    ({ viewer }: { viewer: string }) => useSearchCategory(onRepeat, viewer),
    { wrapper, initialProps: { viewer: 'first' } },
  );
  expect(hook.result.current.data).toEqual(synthetic);

  await hook.rerender({ viewer: 'second' });
  await waitFor(() => expect(mockHeld.length).toBeGreaterThan(0));
  // The second viewer's read is held: nothing of the first viewer's may be on screen.
  expect(hook.result.current.data).toBeUndefined();
  expect(hook.result.current.isPlaceholderData).toBe(false);
  expect(hook.result.current.isPending).toBe(true);
});

it('does not show On Repeat under Food Classics while Food Classics loads', async () => {
  const { wrapper } = setup({ category: onRepeat, viewer: 'first' });
  const hook = await renderHook(
    ({ category }: { category: SearchCategory }) => useSearchCategory(category, 'first'),
    { wrapper, initialProps: { category: onRepeat } },
  );
  expect(hook.result.current.data).toEqual(synthetic);

  await hook.rerender({ category: food });
  await waitFor(() => expect(mockHeld.length).toBeGreaterThan(0));
  expect(hook.result.current.data).toBeUndefined();
  expect(hook.result.current.isPlaceholderData).toBe(false);
});

it('keeps its own shelf through a same-key refetch', async () => {
  const { client, wrapper } = setup({ category: onRepeat, viewer: 'first' });
  const hook = await renderHook(() => useSearchCategory(onRepeat, 'first'), { wrapper });
  expect(hook.result.current.data).toEqual(synthetic);
  // Read before the refetch: React Query re-renders only for result fields that were read.
  expect(hook.result.current.isFetching).toBe(false);

  await act(async () => {
    void client.invalidateQueries({ queryKey: queryKeys.searchCategory('on-repeat', 'first') });
  });
  await waitFor(() => expect(mockHeld.length).toBeGreaterThan(0));
  await waitFor(() => expect(hook.result.current.isFetching).toBe(true));
  expect(hook.result.current.data).toEqual(synthetic);
});

it('uses only the current viewer’s unfiltered movie recommendations, preserving editorial ties and fallbacks', () => {
  const client = new QueryClient();
  const items = ['a', 'b', 'c', 'd'].map((id) => ({
    id,
    title: id,
    year: null,
    kind: 'movie' as const,
    posterPath: null,
  }));
  const seed = (who: string, medium: string, id: string, genres: string[] = []) => {
    const key = ['for-you', who, medium, 'inputs', { ...emptyFilters(), genres }, 'v1'];
    client.setQueryData(key, { scored: [{ mediaItemId: id, explanation: { total: 0 } }] });
    return key;
  };
  const key = seed('me', 'movies', 'c');
  seed('you', 'movies', 'b');
  seed('me', 'tv', 'd');
  seed('me', 'movies', 'a', ['Comedy']);
  expect(orderedShelf(client, 'me', items).map((x) => x.id)).toEqual(['c', 'a', 'b', 'd']);
  expect(orderedShelf(client, 'you', items).map((x) => x.id)).toEqual(['b', 'a', 'c', 'd']);
  expect(orderedShelf(client, 'new', items).map((x) => x.id)).toEqual(['a', 'b', 'c', 'd']);
  void client.invalidateQueries({ queryKey: key });
  expect(orderedShelf(client, 'me', items)).toBe(items);
  client.clear();
});

it('does not reuse cached posters after a curated category changes its picks', async () => {
  const { client, wrapper } = setup({ category: food, viewer: 'first' });
  const category: SearchCategory = {
    ...food,
    rule: { kind: 'curated', titles: [{ kind: 'movie', tmdbId: 564, title: 'The Mummy' }] },
  };
  client.setQueryData(queryKeys.searchCategory(category.id, null), synthetic);
  const hook = await renderHook(() => useSearchCategory(category, 'first'), { wrapper });
  await waitFor(() => expect(mockHeld.length).toBeGreaterThan(0));
  expect(hook.result.current.data).toBeUndefined();
});

describe('curated catalogue coverage', () => {
  it.each([14, 0])('uses the available %i titles without a connection error', async (count) => {
    const category: SearchCategory = {
      ...food,
      rule: { kind: 'curated', titles: Array.from({ length: 16 }, (_, i) => ({
        kind: 'movie' as const, tmdbId: i + 1, title: 'Title ' + i,
      })) },
    };
    const { wrapper } = setup({ category, viewer: 'first' });
    const hook = await renderHook(() => useSearchCategory(category, 'first'), { wrapper });
    await waitFor(() => expect(mockHeld.length).toBe(1));
    await act(async () => mockHeld[0]!.resolve(Array.from({ length: count }, (_, i) => ({
      kind: 'movie', tmdb_id: i + 1, id: String(i), title: 'Title ' + i,
      release_date: null, poster_path: '/poster.jpg',
    }))));
    await waitFor(() => expect(hook.result.current.isSuccess).toBe(true));
    expect(hook.result.current.data?.items).toHaveLength(count);
    expect(hook.result.current.data?.empty).toBe(count === 0);
  });
});
