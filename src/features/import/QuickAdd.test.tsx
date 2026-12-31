import { act, fireEvent, waitFor } from '@testing-library/react-native';
import { renderWithProviders } from '@/test-utils/render';
import { QuickAdd } from './QuickAdd';
import { QuickChoices } from './QuickChoices';
jest.mock('expo-router', () => ({ useIsFocused: () => true }));
const mockRpc = jest.fn();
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
        select: () => q,
        eq: () => q,
        gt: () => q,
        lte: () => q,
        not: () => q,
        order: () => q,
        in: () => ({ data: mockItems }),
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
  mockDiskFull = false;
  mockEntries = [];
  mockRpc.mockReset();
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
