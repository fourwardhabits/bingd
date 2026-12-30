import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import {
  invalidateAfterCollectionChange,
  invalidateAfterImport,
} from '@/features/collection/invalidate';
import { queryKeys } from '@/lib/query';

import { categoryById } from './categories';
import { useSearchCategory } from './use-search-category';

/**
 * **On Repeat follows the reader's watches without a manual refresh** (L1j, §65.2 #03).
 *
 * The shelf is fresh for five minutes, so a warm shelf only moves when something invalidates
 * it. Each case mounts the real hook, lets it read, changes the watch rows underneath it, and
 * then calls the real invalidation the app's writers call: the watch history's reconcile and
 * every collection writer (`invalidateAfterCollectionChange`), and an import
 * (`invalidateAfterImport`). Nothing here refetches by hand.
 */
type Watch = { id: string; user_id: string; media_item_id: string };
const mockWatches: Watch[] = [];
const mockTitles = [
  { id: 'm1', kind: 'movie', title: 'Heat', year: 1995, poster_path: '/heat.jpg' },
  { id: 'm2', kind: 'movie', title: 'Ronin', year: 1998, poster_path: '/ronin.jpg' },
];
const mockReads = { watches: 0, catalogue: 0 };

jest.mock('@/lib/supabase', () => ({
  supabase: {
    from: (table: string) => {
      const eq: Record<string, unknown> = {};
      let inIds: unknown[] | null = null;
      let afterId: string | null = null;
      let limit = Infinity;
      const chain: Record<string, unknown> = {};
      for (const method of ['select', 'not', 'order', 'overlaps', 'gte', 'lte'])
        chain[method] = () => chain;
      chain.eq = (column: string, value: unknown) => ((eq[column] = value), chain);
      chain.in = (column: string, values: unknown[]) => (
        column === 'id' && (inIds = values),
        chain
      );
      chain.gt = (_column: string, value: string) => ((afterId = value), chain);
      chain.limit = (count: number) => ((limit = count), chain);
      chain.then = (resolve: (value: unknown) => unknown) => {
        let data: unknown[];
        if (table === 'watch_events') {
          mockReads.watches += 1;
          data = mockWatches
            .filter(
              (row) => row.user_id === eq.user_id && (afterId === null || row.id > afterId),
            )
            .sort((a, b) => (a.id < b.id ? -1 : 1))
            .slice(0, limit);
        } else {
          if (inIds === null) mockReads.catalogue += 1;
          data = mockTitles.filter((row) => inIds === null || inIds.includes(row.id));
        }
        return Promise.resolve({ data, error: null }).then(resolve);
      };
      return chain;
    },
  },
}));

const onRepeat = categoryById('on-repeat')!;
const VIEWER = 'viewer-1';
const watch = (id: string, mediaItemId: string, user = VIEWER): Watch => ({
  id,
  user_id: user,
  media_item_id: mediaItemId,
});

function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return { client, hook: renderHook(() => useSearchCategory(onRepeat, VIEWER), { wrapper }) };
}

const ids = (data: { items: { id: string }[] } | undefined) =>
  data?.items.map((item) => item.id);

beforeEach(() => {
  mockWatches.length = 0;
  mockReads.watches = 0;
  mockReads.catalogue = 0;
});

it('a rewatch puts a title on a warm empty shelf, through the collection reconcile', async () => {
  mockWatches.push(watch('w1', 'm1'));
  const { client, hook } = mount();
  const view = await hook;
  await waitFor(() => expect(ids(view.result.current.data)).toEqual([]));
  expect(
    client.getQueryState(queryKeys.searchCategory('on-repeat', VIEWER))?.isInvalidated,
  ).toBe(false);

  // The second viewing, then what the history screen's reconcile calls.
  mockWatches.push(watch('w2', 'm1'));
  await act(async () => invalidateAfterCollectionChange(client, VIEWER, 'm1', {}));
  await waitFor(() => expect(ids(view.result.current.data)).toEqual(['m1']));
});

it('removing a viewing takes the title off a warm populated shelf', async () => {
  mockWatches.push(watch('w1', 'm1'), watch('w2', 'm1'), watch('w3', 'm2'), watch('w4', 'm2'));
  const { client, hook } = mount();
  const view = await hook;
  await waitFor(() => expect(ids(view.result.current.data)).toEqual(['m1', 'm2']));

  mockWatches.splice(
    mockWatches.findIndex((row) => row.id === 'w2'),
    1,
  );
  await act(async () => invalidateAfterCollectionChange(client, VIEWER, 'm1', {}));
  await waitFor(() => expect(ids(view.result.current.data)).toEqual(['m2']));

  // And the last repeat going empties it.
  mockWatches.splice(
    mockWatches.findIndex((row) => row.id === 'w4'),
    1,
  );
  await act(async () => invalidateAfterCollectionChange(client, VIEWER, 'm2', {}));
  await waitFor(() => expect(view.result.current.data).toEqual({ items: [], empty: true }));
});

it('an import refreshes a warm shelf', async () => {
  const { client, hook } = mount();
  const view = await hook;
  await waitFor(() => expect(view.result.current.data?.empty).toBe(true));

  mockWatches.push(watch('w1', 'm2'), watch('w2', 'm2'), watch('w3', 'm2'));
  await act(async () => invalidateAfterImport(client));
  await waitFor(() => expect(ids(view.result.current.data)).toEqual(['m2']));
});

it('leaves another reader’s shelf and the catalogue shelves alone', async () => {
  const { client, hook } = mount();
  await hook;
  const other = queryKeys.searchCategory('on-repeat', 'viewer-2');
  const catalogue = queryKeys.searchCategory('food-classics', null);
  client.setQueryData(other, { items: [], empty: true });
  client.setQueryData(catalogue, { items: [], empty: true });

  await act(async () => invalidateAfterCollectionChange(client, VIEWER, 'm1', {}));
  expect(client.getQueryState(other)?.isInvalidated).toBe(false);
  expect(client.getQueryState(catalogue)?.isInvalidated).toBe(false);

  await act(async () => invalidateAfterImport(client));
  expect(client.getQueryState(catalogue)?.isInvalidated).toBe(false);
});
