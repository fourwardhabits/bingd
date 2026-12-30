import { act, fireEvent, waitFor, within } from '@testing-library/react-native';
import { Alert } from 'react-native';

import { prefStore } from '@/test-utils/prefs-store';
import { renderWithProviders } from '@/test-utils/render';

// Not colocated with the screen: everything under app/ is pulled into the bundle by
// expo-router's require.context, which has no exclusion for test files.
import RecommendationsScreen from '../../../app/(tabs)/recommendations';

/**
 * **For You after a read has failed, and its bookmarks before the watchlist is known** (L1l,
 * shared: both layouts).
 *
 * 1. A Recommended wall that was drawn and whose sources then failed hid the failure: the
 *    full-page error is for a wall that never arrived, so a cached slate stayed up with no
 *    word that it was stale, and a pull only reshuffled it (or, on an empty slate, did
 *    nothing). The wall now keeps its titles under a line with a working Try again, a pull
 *    asks again, and an empty cached wall shows the failure rather than "nothing".
 * 2. A bookmark tapped while the watchlist was loading, or after its read failed, decided
 *    from an empty set and saved a title that was already saved; a second tap during the
 *    re-read after a write decided from the list before it.
 *
 * `useForYou` is stood in for so its failure is the test's to set; the watchlist is read
 * through the real `useWatchlist` at the `supabase` boundary, so its loading and failure are
 * the query's own.
 */

const mockPush = jest.fn();

jest.mock('@/lib/prefs', () => jest.requireActual('@/test-utils/prefs-store').prefsModule);

/** The reader's watchlist rows, a held read, and a failing one. */
let mockWatchlistRows: Record<string, unknown>[] = [];
let mockWatchlistFails = false;
let mockWatchlistGate: Promise<void> | null = null;
let mockWatchlistReads = 0;

jest.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: () => Promise.resolve({ data: null, error: null }),
    from: (table: string) => {
      const chain: Record<string, unknown> = {};
      for (const name of ['select', 'eq', 'gt', 'limit', 'order', 'in', 'is', 'not'])
        chain[name] = () => chain;
      chain.then = (resolve: (value: unknown) => unknown, reject?: (e: unknown) => unknown) => {
        if (table !== 'watchlist')
          return Promise.resolve({ data: [], error: null }).then(resolve, reject);
        mockWatchlistReads += 1;
        const answer = () =>
          mockWatchlistFails
            ? { data: null, error: { message: 'offline' } }
            : { data: mockWatchlistRows, error: null };
        return (mockWatchlistGate ?? Promise.resolve()).then(answer).then(resolve, reject);
      };
      return chain;
    },
  },
}));

jest.mock('expo-router', () => ({
  useNavigation: () => ({ addListener: () => () => {}, isFocused: () => true }),
  useFocusEffect: () => {},
  useLocalSearchParams: () => ({}),
  useRouter: () => ({ push: mockPush, replace: () => {}, back: () => {} }),
  Stack: { Screen: () => null },
}));

jest.mock('expo-crypto', () => ({ randomUUID: () => 'operation-id' }));

jest.mock('@/features/auth', () => ({
  useCurrentProfile: () => ({
    id: 'user-1',
    username: 'sai',
    display_name: 'Sai',
    avatar_path: null,
    avatarUri: null,
  }),
}));

const pick = (id: string, title: string, year: number) => ({
  mediaItemId: id,
  title,
  year,
  posterPath: null,
  kind: 'movie',
  explanation: {},
});
const slateOf = (items: ReturnType<typeof pick>[]) => ({
  items,
  candidatePool: [],
  anchorsUsed: 2,
  lowData: false,
  taste: { sampleSize: 12 },
});
const THREE = [
  pick('slate-1', 'A Personal Pick', 2011),
  pick('slate-2', 'The Second Pick', 2015),
  pick('slate-3', 'The Third Pick', 2019),
];

/** What `useForYou` answers: the test sets whether its read failed under a cached slate. */
let mockSlate: { data: unknown; isError: boolean; isPending: boolean } = {
  data: slateOf(THREE),
  isError: false,
  isPending: false,
};
const mockSlateRefetch = jest.fn(() => Promise.resolve());
jest.mock('@/features/recommendations/use-for-you', () => ({
  ...jest.requireActual('@/features/recommendations/use-for-you'),
  useForYou: () => ({ ...mockSlate, refetch: () => mockSlateRefetch() }),
}));

const mockReshuffle = jest.fn();
jest.mock('@/features/recommendations/session-seed', () => {
  const actual = jest.requireActual('@/features/recommendations/session-seed');
  return {
    ...actual,
    refreshRecommendations: () => {
      mockReshuffle();
      actual.refreshRecommendations();
    },
  };
});

jest.mock('@/features/recommendations/rank', () => ({
  ...jest.requireActual('@/features/recommendations/rank'),
  headlineFor: () => 'Because you loved Heat',
}));

const mockSetWatchlist = jest.fn(async (_args: unknown) => ({ outcome: 'ok' as const }));
jest.mock('@/features/collection/writes', () => ({
  ...jest.requireActual('@/features/collection/writes'),
  newOperationId: () => 'op-1',
  setWatchlist: (args: unknown) => mockSetWatchlist(args),
}));

const saved = (id: string) => ({
  media_item_id: id,
  created_at: '2026-12-01T00:00:00Z',
  media_items: {
    title: 'The Third Pick',
    season_number: null,
    release_date: '2019-01-01',
    poster_path: null,
    genres: ['Drama'],
    runtime_minutes: 100,
    kind: 'movie',
    original_language: 'en',
    parent: null,
  },
});

/** A gate the test opens: a read that is still on its way. */
const hold = () => {
  let open: () => void = () => {};
  mockWatchlistGate = new Promise<void>((resolve) => (open = resolve));
  return async () => {
    mockWatchlistGate = null;
    await act(async () => open());
  };
};

const open = async () => {
  const view = await renderWithProviders(<RecommendationsScreen />);
  await waitFor(() => expect(view.getByLabelText(/^Showing /)).toBeTruthy());
  return view;
};

const REFRESH_CONTROL = 'for-you-refresh';
type Instance = { props: Record<string, unknown> };
const pullToRefresh = async (view: {
  root: { queryAll: (m: (n: Instance) => boolean) => Instance[] } | null;
}) => {
  const owners = view.root?.queryAll((node) => {
    const control = node.props?.refreshControl as
      { props?: Record<string, unknown> } | undefined;
    return control?.props?.testID === REFRESH_CONTROL;
  });
  const control = owners?.[0]?.props.refreshControl as
    { props: { onRefresh?: () => void } } | undefined;
  expect(control?.props.onRefresh).toBeDefined();
  await act(async () => {
    control?.props.onRefresh?.();
  });
};

const SAVE_THIRD = 'Save The Third Pick to watchlist';
const REMOVE_THIRD = 'Remove The Third Pick from watchlist';
/** Settled: the read has answered, and the screen has drawn its answer. */
const settle = async () => {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
};

let alert: jest.SpyInstance;
beforeEach(() => {
  prefStore.reset();
  mockSlate = { data: slateOf(THREE), isError: false, isPending: false };
  mockSlateRefetch.mockClear();
  mockReshuffle.mockClear();
  mockSetWatchlist.mockClear();
  mockWatchlistRows = [];
  mockWatchlistFails = false;
  mockWatchlistGate = null;
  mockWatchlistReads = 0;
  alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
});
afterEach(() => alert.mockRestore());

describe('a Recommended wall whose read fails after it was drawn', () => {
  it('keeps its titles under a line that says so, and Try again asks the failed sources again', async () => {
    mockSlate = { data: slateOf(THREE), isError: true, isPending: false };
    const view = await open();
    const notice = await view.findByTestId('wall-refresh-failed');
    expect(
      within(notice).getByText(
        'Could not refresh recommendations. Showing the last ones loaded.',
      ),
    ).toBeTruthy();
    expect(view.getByLabelText(SAVE_THIRD)).toBeTruthy();
    expect(view.queryByText('Could not load recommendations')).toBeNull();

    await fireEvent.press(within(notice).getByText('Try again'));
    expect(mockSlateRefetch).toHaveBeenCalledTimes(1);
  });

  it('a pull asks again rather than reshuffling the stale wall', async () => {
    mockSlate = { data: slateOf(THREE), isError: true, isPending: false };
    const view = await open();
    await view.findByTestId('wall-refresh-failed');
    await pullToRefresh(view);
    expect(mockSlateRefetch).toHaveBeenCalledTimes(1);
    expect(mockReshuffle).not.toHaveBeenCalled();
  });

  it('an empty cached wall that failed shows the failure and its retry, not an empty wall', async () => {
    mockSlate = { data: slateOf([]), isError: true, isPending: false };
    const view = await open();
    expect(await view.findByText('Could not load recommendations')).toBeTruthy();
    expect(view.queryByTestId('wall-refresh-failed')).toBeNull();
    await fireEvent.press(view.getByText('Try again'));
    expect(mockSlateRefetch).toHaveBeenCalledTimes(1);

    await pullToRefresh(view);
    expect(mockSlateRefetch).toHaveBeenCalledTimes(2);
  });

  it('a healthy wall draws no line, and a pull still reshuffles it', async () => {
    const view = await open();
    await waitFor(() => expect(view.getByLabelText(SAVE_THIRD)).toBeTruthy());
    expect(view.queryByTestId('wall-refresh-failed')).toBeNull();
    await pullToRefresh(view);
    expect(mockReshuffle).toHaveBeenCalledTimes(1);
    expect(mockSlateRefetch).not.toHaveBeenCalled();
  });
});

describe('a wall bookmark decides only from a settled watchlist', () => {
  it('while the watchlist is loading a tap writes nothing; once read, the tap removes the saved title', async () => {
    mockWatchlistRows = [saved('slate-3')];
    const release = hold();
    const view = await open();
    // Unread, the tile can only say "Save": the tap must not take that as the answer.
    await fireEvent.press(view.getByLabelText(SAVE_THIRD));
    await settle();
    expect(mockSetWatchlist).not.toHaveBeenCalled();

    await release();
    await fireEvent.press(await view.findByLabelText(REMOVE_THIRD));
    await waitFor(() => expect(mockSetWatchlist).toHaveBeenCalledTimes(1));
    expect(mockSetWatchlist).toHaveBeenCalledWith(
      expect.objectContaining({ mediaItemId: 'slate-3', present: false }),
    );
  });

  it('a failed watchlist read is asked again, and says so, rather than written past', async () => {
    mockWatchlistFails = true;
    const view = await open();
    await waitFor(() => expect(mockWatchlistReads).toBe(1));
    await settle();

    mockWatchlistFails = false;
    mockWatchlistRows = [saved('slate-3')];
    await fireEvent.press(view.getByLabelText(SAVE_THIRD));
    expect(mockSetWatchlist).not.toHaveBeenCalled();
    expect(alert).toHaveBeenCalledWith(
      'Could not load your watchlist',
      'Check your connection and try again.',
    );
    await waitFor(() => expect(mockWatchlistReads).toBe(2));

    await fireEvent.press(await view.findByLabelText(REMOVE_THIRD));
    await waitFor(() => expect(mockSetWatchlist).toHaveBeenCalledTimes(1));
    expect(mockSetWatchlist).toHaveBeenCalledWith(
      expect.objectContaining({ mediaItemId: 'slate-3', present: false }),
    );
  });

  it('a second tap during the re-read after a write waits for the watchlist it decides from', async () => {
    const view = await open();
    await waitFor(() => expect(mockWatchlistReads).toBe(1));
    await settle();

    const release = hold();
    mockWatchlistRows = [saved('slate-3')];
    await fireEvent.press(view.getByLabelText(SAVE_THIRD));
    await waitFor(() => expect(mockSetWatchlist).toHaveBeenCalledTimes(1));
    expect(mockSetWatchlist).toHaveBeenLastCalledWith(
      expect.objectContaining({ mediaItemId: 'slate-3', present: true }),
    );
    await waitFor(() => expect(mockWatchlistReads).toBe(2));

    // The re-read is still out: the tile still says Save, and a tap now would save again.
    await fireEvent.press(view.getByLabelText(SAVE_THIRD));
    await settle();
    expect(mockSetWatchlist).toHaveBeenCalledTimes(1);

    await release();
    await fireEvent.press(await view.findByLabelText(REMOVE_THIRD));
    await waitFor(() => expect(mockSetWatchlist).toHaveBeenCalledTimes(2));
    expect(mockSetWatchlist).toHaveBeenLastCalledWith(
      expect.objectContaining({ mediaItemId: 'slate-3', present: false }),
    );
  });
});
