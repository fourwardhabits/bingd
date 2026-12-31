import { act, fireEvent, waitFor } from '@testing-library/react-native';
import { Platform } from 'react-native';
import { track } from '@/lib/analytics';
import { ImportScreen } from './ImportScreen';
import { renderWithProviders } from '@/test-utils/render';
import ImportRoute from '../../../app/settings/import';
import { DirectQuickAdd } from './DirectQuickAdd';
import { useQuickAddVisit } from './quick-visit';
import { QuickAdd } from './QuickAdd';
import { QuickChoices } from './QuickChoices';
let mockParams: { quick?: string; job?: string } = {};
jest.mock('@/features/auth', () => ({ useCurrentProfile: () => ({ id: 'viewer' }) }));
jest.mock('./ImportScreen', () => ({
  ImportScreen: jest.fn(() => null),
}));
let mockRemove: (() => void) | undefined;
const mockNavigation = {
  addListener: (_event: string, handler: () => void) => {
    mockRemove = handler;
    return () => { mockRemove = undefined; };
  },
};
const mockBack = jest.fn();
const mockReplace = jest.fn();
jest.mock('@/lib/analytics', () => ({ track: jest.fn() }));
jest.mock('expo-router', () => ({
  useNavigation: () => mockNavigation,
  useIsFocused: () => true,
  Stack: { Screen: () => null },
  useLocalSearchParams: () => mockParams,
  useRouter: () => ({ back: mockBack, replace: mockReplace, canGoBack: () => true }),
}));
const mockRpc = jest.fn();
const mockSelect = jest.fn();
const mockIn = jest.fn();
const mockStore = new Map();
let mockDiskFull = false;
let mockEntries: unknown[] = [];
const mockItems = [
  { id: 'a', title: 'Fargo', genres: [], release_date: '2014-04-15', poster_path: null },
  { id: 'b', title: 'Lost', genres: [], release_date: '2004-01-01', poster_path: null },
];
jest.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: (...a: unknown[]) => mockRpc(...a),
    from: () => {
      const q = {
        select: (fields: string) => {
          mockSelect(fields);
          return q;
        },
        eq: () => q,
        gt: () => q,
        lte: () => q,
        not: () => q,
        order: () => q,
        in: (column: string, values: unknown[]) => {
          mockIn(column, values);
          return { data: mockItems };
        },
        limit: () => ({ data: mockItems }),
      };
      return q;
    },
  },
}));
jest.mock('@/features/collection/use-collection', () => ({
  useLoggedCollection: () => ({ data: { entries: mockEntries } }),
}));
jest.mock('@/features/search/use-title-search', () => ({
  useTitleSearch: () => ({ results: [] }),
}));
jest.mock('@/lib/prefs', () => ({
  readPref: async (k: string) => mockStore.get(k),
  writePref: async (k: string, v: unknown) => {
    if (mockDiskFull) throw Error('disk full');
    mockStore.set(k, v);
  },
}));
jest.mock('expo-crypto', () => ({ randomUUID: () => 'one-operation' }));
beforeEach(() => {
  mockParams = {};
  jest.mocked(ImportScreen).mockClear();
  jest.mocked(track).mockClear();
  mockDiskFull = false;
  mockEntries = [];
  mockRpc.mockReset();
  mockSelect.mockClear();
  mockIn.mockClear();
  mockBack.mockReset();
  mockReplace.mockReset();
  mockStore.clear();
});
it('selects and deselects, preserves the operation on timeout and closes once with actual totals', async () => {
  const close = jest.fn();
  mockRpc
    .mockRejectedValueOnce(Error('offline'))
    .mockResolvedValueOnce({ data: { added: ['a'] } });
  const v = await renderWithProviders(<QuickAdd user="viewer" kind="series" onClose={close} />);
  const a = await v.findByLabelText('Fargo (2014)');
  await fireEvent.press(a);
  expect(v.getByTestId('quick-check')).toHaveStyle({ borderRadius: 13, width: 26, height: 26 });
  await fireEvent.press(a);
  expect(v.queryByTestId('quick-check')).toBeNull();
  await fireEvent.press(a);
  await fireEvent.press(v.getByLabelText('Lost (2004)'));
  await fireEvent.press(v.getByText('Add 2 TV shows'));
  await fireEvent.press(await v.findByText('Retry save'));
  await waitFor(() => expect(close).toHaveBeenCalledWith(1, 1));
  expect(mockRpc.mock.calls[0]).toEqual([
    'quick_add',
    { p_viewer: 'viewer', p_ids: ['a', 'b'], p_operation: 'one-operation', p_kind: 'series' },
  ]);
  expect(mockRpc.mock.calls[0]).toEqual(mockRpc.mock.calls[1]);
});
it('excludes a logged season’s show and restores a draft only to its owner', async () => {
  mockEntries = [
    { kind: 'season', seriesId: 'a', mediaItemId: 'season', genres: [], year: 2014 },
  ];
  const render = (user: string) =>
    renderWithProviders(<QuickAdd user={user} kind="series" onClose={jest.fn()} />);
  const v = await render('viewer');
  await fireEvent.press(await v.findByLabelText('Lost (2004)'));
  expect(v.queryByLabelText('Fargo (2014)')).toBeNull();
  await v.unmount();
  const other = await render('other');
  await other.findByLabelText('Lost (2004)');
  expect(other.getByText('Select TV shows')).toBeTruthy();
  await other.unmount();
  const again = await render('viewer');
  await again.findByText('Add 1 TV show');
  expect(mockRpc).not.toHaveBeenCalled();
});
it('clears a resumed selection that was already logged elsewhere', async () => {
  const key = 'viewer.quick-add.series';
  mockStore.set(key, { items: [mockItems[0]], operation: null, added: 0, skipped: 0 });
  mockEntries = [{ kind: 'series', mediaItemId: 'a', genres: [], year: 2014 }];
  const v = await renderWithProviders(
    <QuickAdd user="viewer" kind="series" onClose={jest.fn()} />,
  );
  await v.findByLabelText('Lost (2004)');
  await waitFor(() => expect(mockStore.get(key)).toBeNull());
  expect(mockRpc).not.toHaveBeenCalled();
});
it('keeps the pick count when taps are delivered in one render', async () => {
  const v = await renderWithProviders(
    <QuickAdd user="viewer" kind="series" onClose={jest.fn()} />,
  );
  const a = await v.findByLabelText('Fargo (2014)');
  const b = v.getByLabelText('Lost (2004)');
  await act(async () => {
    a.props.onClick({
      currentTarget: 1,
      target: 1,
      stopPropagation: jest.fn(),
      nativeEvent: {},
    });
    b.props.onClick({
      currentTarget: 2,
      target: 2,
      stopPropagation: jest.fn(),
      nativeEvent: {},
    });
  });
  expect(v.getByText('Add 2 TV shows')).toBeTruthy();
});
it('lets Back exit a pending save, ignores a late callback and retries the same receipt', async () => {
  const close = jest.fn();
  let finish!: (v: unknown) => void;
  mockRpc
    .mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    )
    .mockResolvedValueOnce({ data: { added: ['a'] } });
  const open = () =>
    renderWithProviders(<QuickAdd user="viewer" kind="series" onClose={close} />);
  const v = await open();
  await fireEvent.press(await v.findByLabelText('Fargo (2014)'));
  await fireEvent.press(v.getByText('Add 1 TV show'));
  await waitFor(() => expect(mockRpc).toHaveBeenCalledTimes(1));
  await fireEvent.press(v.getByLabelText('Back'));
  expect(close).toHaveBeenCalledWith(0, 0);
  await v.unmount();
  finish({ data: { added: ['a'] } });
  const again = await open();
  await fireEvent.press(await again.findByText('Retry save'));
  await waitFor(() => expect(close).toHaveBeenLastCalledWith(1, 0));
  expect(close).toHaveBeenCalledTimes(2);
  expect(mockRpc.mock.calls[0]).toEqual(mockRpc.mock.calls[1]);
});
it('lets the viewer remove just an unavailable pick after definitive rejection', async () => {
  mockStore.set('viewer.quick-add.series', {
    items: [mockItems[0], { ...mockItems[1], id: 'gone', title: 'Removed' }],
    operation: null,
    added: 0,
    skipped: 0,
  });
  const close = jest.fn();
  mockRpc
    .mockResolvedValueOnce({ error: { code: '22023' } })
    .mockResolvedValueOnce({ data: { added: ['a'] } });
  const v = await renderWithProviders(<QuickAdd user="viewer" kind="series" onClose={close} />);
  await fireEvent.press(await v.findByText('Add 2 TV shows'));
  await fireEvent.press(await v.findByText('Remove unavailable (1)'));
  await fireEvent.press(v.getByText('Add 1 TV show'));
  await waitFor(() => expect(close).toHaveBeenCalledWith(1, 0));
  expect(mockRpc.mock.calls[1][1].p_ids).toEqual(['a']);
});
it('counts the first 200 once when a later save fails and the viewer returns', async () => {
  const items = Array.from({ length: 201 }, (_, i) => ({ ...mockItems[0], id: String(i) }));
  const key = 'viewer.quick-add.series';
  mockStore.set(key, { items, operation: null, added: 0, skipped: 0 });
  const close = jest.fn();
  mockRpc
    .mockResolvedValueOnce({ data: { added: items.slice(0, 200).map((t) => t.id) } })
    .mockRejectedValueOnce(Error('timeout'))
    .mockResolvedValueOnce({ data: { added: ['200'] } });
  const open = () =>
    renderWithProviders(<QuickAdd user="viewer" kind="series" onClose={close} />);
  const v = await open();
  await fireEvent.press(await v.findByText('Add 201 TV shows'));
  await v.findByText('Retry save');
  await fireEvent.press(v.getByLabelText('Back'));
  expect(close).toHaveBeenCalledWith(200, 0);
  await v.unmount();
  const again = await open();
  await fireEvent.press(await again.findByText('Retry save'));
  await waitFor(() => expect(close).toHaveBeenLastCalledWith(1, 0));
  expect(mockStore.get(key)).toBeNull();
});
it('does not send without a durable receipt and allows a fresh batch to be edited', async () => {
  const v = await renderWithProviders(
    <QuickAdd user="disk" kind="series" onClose={jest.fn()} />,
  );
  await fireEvent.press(await v.findByLabelText('Fargo (2014)'));
  mockDiskFull = true;
  await fireEvent.press(v.getByText('Add 1 TV show'));
  await v.findByText(/Free up space/);
  expect(mockRpc).not.toHaveBeenCalled();
  mockDiskFull = false;
  await fireEvent.press(v.getByLabelText('Fargo (2014)'));
  expect(v.getByText('Select TV shows')).toBeTruthy();
});
it('distinguishes saved counts this visit from unsaved selections', async () => {
  mockStore.set('viewer.quick-add.series', {
    items: mockItems,
    operation: null,
    added: 0,
    skipped: 0,
  });
  const v = await renderWithProviders(
    <QuickChoices
      user="viewer"
      counts={{ movie: 13, series: 9, skipped: 0 }}
      onPick={jest.fn()}
    />,
  );
  await v.findByText('Resume · 2 selected');
  expect(v.getByText('13 movies saved · Add more')).toBeTruthy();
  expect(v.getByText('9 TV shows saved · Add more')).toBeTruthy();
});

function Visit({ kind }: { kind: 'movie' | 'series' }) {
  useQuickAddVisit('viewer');
  return <DirectQuickAdd key={kind} user="viewer" kind={kind} />;
}

describe('direct Quick Add', () => {
  beforeEach(() => {
    mockRpc.mockImplementation(async (name) =>
      name === 'quick_add' ? { data: { added: ['a'] } } : { data: false },
    );
  });
  it('keeps the draft when system Back removes the route without the grid button', async () => {
    mockParams = { quick: 'movie' };
    const v = await renderWithProviders(<ImportRoute />);
    await fireEvent.press(await v.findByLabelText('Fargo (2014)'));
    mockRemove!();
    await v.unmount();
    expect(jest.mocked(track).mock.calls.filter(([e]) => e.name === 'quick_add_closed')).toHaveLength(1);
    expect(mockBack).not.toHaveBeenCalled();
    expect(mockRpc.mock.calls.map(([rpc]) => rpc)).toEqual(['claim_quick_add']);
    const reopened = await renderWithProviders(<ImportRoute />);
    await reopened.findByText('Add 1 movie');
  });

  it('prioritizes notification jobs and clears earlier movie saves on a file ranking handoff', async () => {
    function RouteVisit() {
      useQuickAddVisit('viewer');
      return <ImportRoute />;
    }
    mockParams = { quick: 'movie' };
    const v = await renderWithProviders(<RouteVisit />);
    await fireEvent.press(await v.findByLabelText('Fargo (2014)'));
    await fireEvent.press(v.getByText('Add 1 movie'));
    await fireEvent.press(await v.findByText('Done'));
    mockParams = { quick: 'series', job: 'file-job' };
    await v.rerender(<RouteVisit />);
    const job = jest.mocked(ImportScreen).mock.calls.at(-1)![0];
    expect(job.jobId).toBe('file-job');
    await act(async () => { job.onBeforeRank!(); });
    mockParams = { quick: 'series' };
    await v.rerender(<RouteVisit />);
    await fireEvent.press(await v.findByLabelText('Fargo (2014)'));
    await fireEvent.press(v.getByText('Add 1 TV show'));
    await fireEvent.press(await v.findByText('Start ranking'));
    await waitFor(() =>
      expect(mockReplace).toHaveBeenCalledWith('/rank-session?medium=tv_shows&start=backlog'),
    );
  });

  it('waits for iOS dismissal before entering ranking once', async () => {
    if (Platform.OS !== 'ios') return;
    const exits = (globalThis as unknown as {
      __modalDismissals: { hold: boolean; pending: (() => void)[] };
    }).__modalDismissals;
    exits.hold = true;
    const v = await renderWithProviders(<Visit kind="movie" />);
    await fireEvent.press(await v.findByLabelText('Fargo (2014)'));
    await fireEvent.press(v.getByText('Add 1 movie'));
    await fireEvent.press(await v.findByText('Start ranking'));
    expect(mockReplace).not.toHaveBeenCalled();
    expect(exits.pending).toHaveLength(1);
    await act(async () => { exits.pending.shift()!(); });
    expect(mockReplace).toHaveBeenCalledTimes(1);
  });

  it('restores unfinished picks from a direct link without saving or ranking on Back', async () => {
    mockParams = { quick: 'series' };
    const v = await renderWithProviders(<ImportRoute />);
    await fireEvent.press(await v.findByLabelText('Fargo (2014)'));
    await fireEvent.press(v.getByLabelText('Back'));
    expect(mockBack).toHaveBeenCalledTimes(1);
    expect(mockReplace).not.toHaveBeenCalled();
    expect(mockRpc.mock.calls.map(([rpc]) => rpc)).toEqual(['claim_quick_add']);
    await v.unmount();
    const reopened = await renderWithProviders(<ImportRoute />);
    await reopened.findByText('Add 1 TV show');
    expect(reopened.queryByText('Start ranking')).toBeNull();
  });

  it.each([
    ['movie', 'movie', 'movies'],
    ['series', 'TV show', 'tv_shows'],
  ] as const)('ranks a saved %s without opening Collection', async (kind, unit, queue) => {
    const v = await renderWithProviders(<Visit kind={kind} />);
    await fireEvent.press(await v.findByLabelText('Fargo (2014)'));
    expect(v.queryByText('Start ranking')).toBeNull();
    await fireEvent.press(v.getByText('Add 1 ' + unit));
    await v.findByText('1 ' + unit + ' added');
    expect(v.getByText('Done')).toBeTruthy();
    expect(mockBack).not.toHaveBeenCalled();
    await fireEvent.press(v.getByText('Start ranking'));
    await waitFor(() =>
      expect(mockReplace).toHaveBeenCalledWith(
        '/rank-session?medium=' + queue + '&start=backlog',
      ),
    );
    expect(mockReplace).toHaveBeenCalledTimes(1);
  });

  it('Done returns to Settings, then a second medium in this visit starts with movies', async () => {
    const v = await renderWithProviders(<Visit kind="movie" />);
    await fireEvent.press(await v.findByLabelText('Fargo (2014)'));
    await fireEvent.press(v.getByText('Add 1 movie'));
    await fireEvent.press(await v.findByText('Done'));
    await waitFor(() => expect(mockBack).toHaveBeenCalledTimes(1));
    expect(mockReplace).not.toHaveBeenCalled();
    await v.rerender(<Visit kind="series" />);
    await fireEvent.press(await v.findByLabelText('Fargo (2014)'));
    await fireEvent.press(v.getByText('Add 1 TV show'));
    await v.findByText('1 TV show added');
    expect(v.getByText('This visit, you added 1 movie and 1 TV show. Movies come first.')).toBeTruthy();
    await fireEvent.press(v.getByText('Start ranking'));
    await waitFor(() =>
      expect(mockReplace).toHaveBeenCalledWith('/rank-session?medium=movies&start=backlog'),
    );
  });

  it('never offers ranking for duplicates and never claims a failed save', async () => {
    mockRpc
      .mockResolvedValueOnce({ data: false })
      .mockRejectedValueOnce(Error('offline'))
      .mockResolvedValueOnce({ data: { added: [] } });
    const v = await renderWithProviders(<Visit kind="movie" />);
    await fireEvent.press(await v.findByLabelText('Fargo (2014)'));
    await fireEvent.press(v.getByText('Add 1 movie'));
    await v.findByText('Retry save');
    expect(v.queryByText('Done')).toBeNull();
    await fireEvent.press(v.getByText('Retry save'));
    await v.findByText('Already in your collection');
    expect(v.queryByText('Start ranking')).toBeNull();
    await fireEvent.press(v.getByText('Done'));
    await waitFor(() => expect(mockBack).toHaveBeenCalledTimes(1));
  });
});

it.each([
  ['movie', 496243, 48311],
  ['series', 2316, 2996],
] as const)('fetches only the intended %s starters by TMDB ID', async (kind, wanted, other) => {
  const v = await renderWithProviders(<QuickAdd user="viewer" kind={kind} onClose={jest.fn()} />);
  await v.findByLabelText('Fargo (2014)');
  expect(mockIn).toHaveBeenCalledTimes(1);
  expect(mockIn).toHaveBeenCalledWith('tmdb_id', expect.arrayContaining([wanted]));
  expect(mockIn.mock.calls[0]![1]).not.toContain(other);
  expect(mockSelect).toHaveBeenCalledWith(expect.stringContaining('tmdb_id'));
});
