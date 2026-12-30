import { QueryClient } from '@tanstack/react-query';

import { queryKeys } from '@/lib/query';

import { fetchTitle, warmTitle } from './warm-title';

const mockSingle = jest.fn();
jest.mock('@/lib/supabase', () => ({
  supabase: {
    from: () => ({ select: () => ({ eq: () => ({ single: () => mockSingle() }) }) }),
  },
}));
jest.mock('../title-accent/cache', () => ({ hydrateAccentCache: async () => {} }));
const mockBackdrop = jest.fn();
jest.mock('../title-accent/use-title-accent', () => ({
  warmBackdrop: (...args: unknown[]) => mockBackdrop(...args),
}));

it('starts one shared read on tap and samples the series backdrop for a season', async () => {
  const client = new QueryClient({
    defaultOptions: { queries: { gcTime: 0, staleTime: 60_000 } },
  });
  const row = { id: 'season', title: 'Season 3', parent: [{ backdrop_path: '/art.jpg' }] };
  mockSingle.mockResolvedValue({ data: row, error: null });
  warmTitle(client, 'season');
  expect(mockSingle).toHaveBeenCalledTimes(1);
  const read = () =>
    client.fetchQuery({
      queryKey: queryKeys.title('season'),
      queryFn: () => fetchTitle('season'),
    });
  expect(await read()).toEqual(row);
  expect(await read()).toEqual(row);
  expect(mockSingle).toHaveBeenCalledTimes(1);
  expect(mockBackdrop).toHaveBeenCalledWith(
    expect.stringContaining('/w1280/art.jpg'),
    390 / 289,
  );
  expect(client.getQueryData([...queryKeys.title('season'), 'personal', 'a'])).toBeUndefined();
  client.clear();
});
