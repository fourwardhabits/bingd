import { fireEvent, waitFor } from '@testing-library/react-native';
import { renderWithProviders } from '@/test-utils/render';
import { QuickAdd } from './QuickAdd';
const mockRpc = jest.fn();
const mockStore = new Map();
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
  writePref: async (k: string, v: unknown) => mockStore.set(k, v),
}));
jest.mock('expo-crypto', () => ({ randomUUID: () => 'one-operation' }));
beforeEach(() => {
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
  await fireEvent.press(a);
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
  await other.findByText('Add 0 TV shows');
  await other.unmount();
  const again = await render('viewer');
  await again.findByText('Add 1 TV show');
  expect(mockRpc).not.toHaveBeenCalled();
});
