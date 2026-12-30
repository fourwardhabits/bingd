import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { useState } from 'react';
import { FlatList, Pressable, Text } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { useWatchHistory } from '@/features/watch-history/use-watch-history';
import type { Postgrest } from '@/test-utils/postgrest';

// Imported from `app/` by path, as the other Watch History suites do.
import WatchHistoryScreen from '../../../app/title/[id]/history';

/**
 * **`?edit=` opens the watch it names, once the rows are fresh** (L1n, shared).
 *
 * The title page's Edit on a watch review links here with `?edit=<watch>`. The request
 * was spent on the first rows the screen had, cached ones included, so a watch missing
 * from the cache (logged a moment ago, or on another device) never opened when the fresh
 * rows brought it. And a watch deep in a long history opened an editor outside the list's
 * first window, where nobody could see it.
 */

let mockParams: Record<string, string> = { id: 'film-1' };
jest.mock('expo-router', () => ({
  useLocalSearchParams: () => mockParams,
  useRouter: () => ({
    back: jest.fn(),
    replace: jest.fn(),
    push: jest.fn(),
    canGoBack: () => true,
  }),
  Stack: { Screen: () => null },
}));
jest.mock('@/features/collection/LogSheet', () => ({ LogSheet: () => null }));
jest.mock('@/features/ranking/RankingSheet', () => ({ RankingSheet: () => null }));
jest.mock('@/features/awards/celebration-queue', () => ({
  useCelebrationHandoff: () => jest.fn(),
}));
jest.mock('@/features/watch-history/use-history-title', () => ({
  useHistoryTitle: () => ({
    data: { id: 'film-1', title: 'Heat', year: 1995, posterUri: null, kind: 'movie' },
  }),
}));
jest.mock('@/features/auth/session', () => ({
  useCurrentProfile: () => ({ id: 'user-1', username: 'qa_a', display_name: 'QA account A' }),
}));
jest.mock('@/lib/analytics', () => ({ track: jest.fn() }));
jest.mock('@/features/collection/use-companions', () => ({
  ...jest.requireActual('@/features/collection/use-companions'),
  useTaggablePeople: () => ({ data: [], isPending: false }),
}));
jest.mock('@/features/collection/use-log-state', () => ({
  useLogState: () => ({
    data: {
      note: '',
      noteVisibility: 'private',
      noteSpoilers: false,
      noteVersion: null,
      ranked: true,
    },
  }),
}));

/** The PostgREST stand-in, with the watch read held while a test holds `gate`. */
let mockGate: Promise<void> | null = null;
jest.mock('@/lib/supabase', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { createPostgrest } = require('@/test-utils/postgrest');
  const client = createPostgrest();
  (globalThis as { __pg?: unknown }).__pg = client;
  const from = (table: string) => {
    const chain = client.from(table) as { then: (...a: unknown[]) => unknown };
    const gate = mockGate;
    if (table === 'watch_events' && gate) {
      const then = chain.then.bind(chain);
      chain.then = (...args: unknown[]) => gate.then(() => then(...args));
    }
    return chain;
  };
  return { supabase: { from, rpc: client.rpc }, startSessionRefresh: () => () => {} };
});

const pg = () => (globalThis as unknown as { __pg: Postgrest }).__pg;

const eventRow = (id: string, watchedOn: string) => ({
  id,
  note_visibility: 'private',
  note_has_spoilers: false,
  media_item_id: 'film-1',
  watched_on: watchedOn,
  basis: 'reader',
  import_ref: null,
  recorded_at: `${watchedOn}T20:00:00Z`,
  note: null,
  companions: [],
});

/** `n` watches, one a month back from 2026-12. Their ids are `w1` (oldest) … `wn`. */
const watches = (n: number) =>
  Array.from({ length: n }, (_, i) => {
    const month = 11 - (i % 12);
    const year = 2026 - Math.floor(i / 12);
    return eventRow(`w${n - i}`, `${year}-${String(month + 1).padStart(2, '0')}-01`);
  });

/**
 * The screen, behind a switch, under a client a sibling keeps the history cached in: what
 * the app has when the reader comes back to a title whose history was read before.
 */
function App() {
  const [open, setOpen] = useState(false);
  useWatchHistory('user-1', 'film-1');
  return open ? (
    <WatchHistoryScreen />
  ) : (
    <Pressable onPress={() => setOpen(true)}>
      <Text>Open history</Text>
    </Pressable>
  );
}

async function mountApp() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0, staleTime: 0 } },
  });
  const view = await render(
    <QueryClientProvider client={client}>
      <SafeAreaProvider
        initialMetrics={{
          frame: { x: 0, y: 0, width: 390, height: 844 },
          insets: { top: 47, left: 0, right: 0, bottom: 34 },
        }}
      >
        <App />
      </SafeAreaProvider>
    </QueryClientProvider>,
  );
  return { client, view };
}

let release: () => void = () => {};
const hold = () => {
  mockGate = new Promise<void>((resolve) => (release = resolve));
};

let scrollToIndex: jest.SpyInstance;
beforeEach(() => {
  mockGate = null;
  mockParams = { id: 'film-1' };
  pg().tables.watch_events = [];
  scrollToIndex = jest.spyOn(FlatList.prototype, 'scrollToIndex').mockImplementation(() => {});
});
afterEach(() => {
  release();
  jest.restoreAllMocks();
});

const openHistory = async (view: Awaited<ReturnType<typeof mountApp>>['view']) => {
  await fireEvent.press(view.getByText('Open history'));
};

it('cached rows without the watch: waits for the fresh read, then opens it', async () => {
  pg().tables.watch_events = [eventRow('w1', '2024-03-10')];
  const { view, client } = await mountApp();
  await waitFor(() =>
    expect(client.getQueryData(['watch-history', 'user-1', 'film-1'])).toBeTruthy(),
  );

  // w2 is logged on another device; the link arrives while the fresh read is still out.
  pg().tables.watch_events = [eventRow('w1', '2024-03-10'), eventRow('w2', '2026-11-02')];
  hold();
  mockParams = { id: 'film-1', edit: 'w2' };
  await openHistory(view);
  await waitFor(() => expect(view.getByTestId('watch-row-w1')).toBeTruthy());
  expect(view.queryByTestId('watch-row-w2')).toBeNull();
  expect(view.queryByTestId(/^watch-editor-/)).toBeNull();

  await act(async () => release());
  await waitFor(() => expect(view.getByTestId('watch-editor-w2')).toBeTruthy());
  expect(view.queryByTestId('watch-editor-w1')).toBeNull();
  // Brought on screen: newest first, so w2 is the first row.
  expect(scrollToIndex).toHaveBeenCalledWith(expect.objectContaining({ index: 0 }));
});

it('cached rows that already hold the watch: opens it at once', async () => {
  pg().tables.watch_events = [eventRow('w1', '2024-03-10'), eventRow('w2', '2026-11-02')];
  const { view } = await mountApp();
  await act(async () => {});
  hold();
  mockParams = { id: 'film-1', edit: 'w1' };
  await openHistory(view);
  await waitFor(() => expect(view.getByTestId('watch-editor-w1')).toBeTruthy());
  expect(scrollToIndex).toHaveBeenCalledWith(expect.objectContaining({ index: 1 }));
});

it('a settled answer without the watch opens nothing, and the request is spent', async () => {
  pg().tables.watch_events = [eventRow('w1', '2024-03-10')];
  const { view, client } = await mountApp();
  await act(async () => {});
  mockParams = { id: 'film-1', edit: 'w2' };
  await openHistory(view);
  await waitFor(() => expect(view.getByTestId('watch-row-w1')).toBeTruthy());
  await waitFor(() =>
    expect(client.isFetching({ queryKey: ['watch-history', 'user-1', 'film-1'] })).toBe(0),
  );
  expect(view.queryByTestId(/^watch-editor-/)).toBeNull();

  // w2 turning up in a later refresh does not open an editor the reader has moved past.
  pg().tables.watch_events = [eventRow('w1', '2024-03-10'), eventRow('w2', '2026-11-02')];
  await act(async () => client.invalidateQueries({ queryKey: ['watch-history'] }));
  await waitFor(() => expect(view.getByTestId('watch-row-w2')).toBeTruthy());
  expect(view.queryByTestId(/^watch-editor-/)).toBeNull();
});

it('a watch beyond the first window is scrolled to, retrying when the list has not measured it', async () => {
  pg().tables.watch_events = watches(30);
  // The list cannot reach index 26 before it has measured near it: the first ask fails.
  let asks = 0;
  scrollToIndex.mockImplementation(function (this: FlatList, params: { index: number }) {
    asks += 1;
    if (asks === 1) {
      (
        this.props as { onScrollToIndexFailed?: (info: unknown) => void }
      ).onScrollToIndexFailed?.({
        index: params.index,
        highestMeasuredFrameIndex: 9,
        averageItemLength: 120,
      });
    }
  });
  const scrollToOffset = jest
    .spyOn(FlatList.prototype, 'scrollToOffset')
    .mockImplementation(() => {});
  jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate'] });
  try {
    mockParams = { id: 'film-1', edit: 'w4' };
    const { view } = await mountApp();
    await openHistory(view);
    await waitFor(() => expect(scrollToIndex).toHaveBeenCalledTimes(1));
    // Newest first: w30 is index 0, so w4 is index 26 — past the first ten rows drawn.
    expect(scrollToIndex).toHaveBeenLastCalledWith(expect.objectContaining({ index: 26 }));
    expect(view.queryByTestId('watch-row-w4')).toBeNull();
    expect(scrollToOffset).toHaveBeenCalledWith(expect.objectContaining({ offset: 120 * 26 }));

    await act(async () => {
      jest.advanceTimersByTime(100);
    });
    expect(scrollToIndex).toHaveBeenCalledTimes(2);
    expect(scrollToIndex).toHaveBeenLastCalledWith(expect.objectContaining({ index: 26 }));

    // Reached: nothing asks again, however long the reader stays.
    await act(async () => {
      jest.advanceTimersByTime(1000);
    });
    expect(scrollToIndex).toHaveBeenCalledTimes(2);
    await view.unmount();
  } finally {
    jest.useRealTimers();
  }
});

it('gives up after a few failed asks rather than looping', async () => {
  pg().tables.watch_events = watches(30);
  scrollToIndex.mockImplementation(function (this: FlatList, params: { index: number }) {
    (this.props as { onScrollToIndexFailed?: (info: unknown) => void }).onScrollToIndexFailed?.(
      {
        index: params.index,
        highestMeasuredFrameIndex: 9,
        averageItemLength: 120,
      },
    );
  });
  jest.spyOn(FlatList.prototype, 'scrollToOffset').mockImplementation(() => {});
  jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate'] });
  try {
    mockParams = { id: 'film-1', edit: 'w4' };
    const { view } = await mountApp();
    await openHistory(view);
    await waitFor(() => expect(scrollToIndex).toHaveBeenCalled());
    await act(async () => {
      jest.advanceTimersByTime(2000);
    });
    expect(scrollToIndex).toHaveBeenCalledTimes(4);
    await view.unmount();
  } finally {
    jest.useRealTimers();
  }
});

/**
 * **A retry finds the watch where it is now** (L1p, shared). The retry used to ask for the
 * index the list failed on; a history that shrank before it ran (a watch removed, a
 * refresh) put another watch's row there, or none.
 */
describe('a delayed retry after the history changed (L1p)', () => {
  const failFirst = () => {
    let asks = 0;
    scrollToIndex.mockImplementation(function (this: FlatList, params: { index: number }) {
      asks += 1;
      if (asks === 1) {
        (
          this.props as { onScrollToIndexFailed?: (info: unknown) => void }
        ).onScrollToIndexFailed?.({
          index: params.index,
          highestMeasuredFrameIndex: 9,
          averageItemLength: 120,
        });
      }
    });
    jest.spyOn(FlatList.prototype, 'scrollToOffset').mockImplementation(() => {});
  };
  /** The history read again, and drawn: the query's notices go out on a 0 ms timer. */
  const refetch = async (client: QueryClient) => {
    await act(async () => {
      await client.refetchQueries({ queryKey: ['watch-history', 'user-1', 'film-1'] });
    });
    await act(async () => {
      jest.advanceTimersByTime(0);
    });
  };

  it('a newer watch removed before the retry: it asks for the requested watch’s new index', async () => {
    pg().tables.watch_events = watches(30);
    failFirst();
    jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate'] });
    try {
      mockParams = { id: 'film-1', edit: 'w4' };
      const { view, client } = await mountApp();
      await openHistory(view);
      await waitFor(() => expect(scrollToIndex).toHaveBeenCalledTimes(1));
      expect(scrollToIndex).toHaveBeenLastCalledWith(expect.objectContaining({ index: 26 }));

      // w30, the newest, is removed elsewhere; the history reads 29 watches before the retry.
      pg().tables.watch_events = watches(30).filter((row) => row.id !== 'w30');
      await refetch(client);
      expect(view.queryByTestId('watch-row-w30')).toBeNull();

      await act(async () => {
        jest.advanceTimersByTime(100);
      });
      expect(scrollToIndex).toHaveBeenCalledTimes(2);
      expect(scrollToIndex).toHaveBeenLastCalledWith(expect.objectContaining({ index: 25 }));
      await view.unmount();
    } finally {
      jest.useRealTimers();
    }
  });

  it('the requested watch itself removed before the retry: nothing is asked again', async () => {
    pg().tables.watch_events = watches(30);
    failFirst();
    jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate'] });
    try {
      mockParams = { id: 'film-1', edit: 'w4' };
      const { view, client } = await mountApp();
      await openHistory(view);
      await waitFor(() => expect(scrollToIndex).toHaveBeenCalledTimes(1));

      pg().tables.watch_events = watches(30).filter((row) => row.id !== 'w4');
      await refetch(client);

      await act(async () => {
        jest.advanceTimersByTime(1000);
      });
      expect(scrollToIndex).toHaveBeenCalledTimes(1);
      await view.unmount();
    } finally {
      jest.useRealTimers();
    }
  });
});
