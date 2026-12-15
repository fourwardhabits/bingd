import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { supabase } from '@/lib/supabase';

import { releaseStatusKey, useRefreshReleaseStatus, useReleaseStatus } from './use-release-status';

jest.mock('@/lib/supabase', () => ({ supabase: { rpc: jest.fn() } }));
jest.mock('@/lib/device-context', () => ({ deviceContext: () => ({ region: 'US', timezone: 'UTC' }) }));

const rpc = supabase.rpc as unknown as jest.Mock;
const year = new Date().getFullYear() + 1;
const title = { id: 'm1', kind: 'movie', release_date: `${year}-03-05`, fetched_at: null };
const withdrawn = {
  state: 'withdrawn',
  scheduled_date: null,
  region: 'US',
  viewer_region: 'US',
  observed_at: new Date().toISOString(),
  read_at: new Date().toISOString(),
  tmdb_status: 'Post Production',
};
const networkError = { data: null, error: { code: '', message: 'TypeError: Network request failed' } };

async function setup() {
  const client = new QueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const hook = await renderHook(
    () => ({ status: useReleaseStatus(title, 'p1'), refresh: useRefreshReleaseStatus(title.id) }),
    { wrapper },
  );
  const query = () => client.getQueryCache().findAll({ queryKey: releaseStatusKey(title.id) })[0];
  return { hook, query };
}

beforeEach(() => {
  rpc.mockReset();
});

it.each<[string, () => Promise<unknown>]>([
  ['a resolved error', () => Promise.resolve(networkError)],
  ['a rejected request', () => Promise.reject(new TypeError('Network request failed'))],
  ['a malformed body', () => Promise.resolve({ data: 'not a row', error: null })],
])('keeps a cached withdrawn answer through %s on pull', async (_, failure) => {
  rpc.mockResolvedValueOnce({ data: withdrawn, error: null });
  const { hook } = await setup();
  await waitFor(() => expect(hook.result.current.status).toBeNull());

  rpc.mockImplementationOnce(failure);
  await act(async () => {
    await Promise.all(hook.result.current.refresh());
  });
  await hook.rerender({});

  expect(rpc).toHaveBeenCalledTimes(2);
  expect(hook.result.current.status).toBeNull();

  // A genuine change on the next successful read still replaces the withdrawal.
  rpc.mockResolvedValueOnce({
    data: { ...withdrawn, state: 'scheduled', scheduled_date: title.release_date },
    error: null,
  });
  await act(async () => {
    await Promise.all(hook.result.current.refresh());
  });
  await waitFor(() => expect(hook.result.current.status?.label).toBe(`Coming March 5, ${year}`));
});

it('falls back to the catalogue year when a cold read fails, and does not retry', async () => {
  rpc.mockResolvedValue(networkError);
  const { hook, query } = await setup();
  await waitFor(() => expect(query()?.state.status).toBe('error'));
  expect(rpc).toHaveBeenCalledTimes(1);
  expect(hook.result.current.status?.label).toBe(`Coming in ${year}`);
});
