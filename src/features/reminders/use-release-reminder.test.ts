import { act, waitFor } from '@testing-library/react-native';

import { renderHookWithProviders } from '@/test-utils/render';

import { useReleaseReminder } from './use-release-reminder';

/**
 * Remind me's client half: single-flight taps, success only on the server's word, and no
 * button on a backend without the feature.
 */
const mockRpc = jest.fn();
let mockRow: { cancelled_at: string | null } | null = null;
let mockReadError: unknown = null;
jest.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: (...args: unknown[]) => mockRpc(...args),
    from: () => {
      const chain: Record<string, unknown> = {};
      Object.assign(chain, {
        select: () => chain,
        eq: () => chain,
        maybeSingle: () => Promise.resolve({ data: mockReadError ? null : mockRow, error: mockReadError }),
      });
      return chain;
    },
  },
}));
const mockTrack = jest.fn();
jest.mock('@/lib/analytics', () => ({
  ...jest.requireActual('@/lib/analytics'),
  track: (event: unknown) => mockTrack(event),
}));
let issued = 0;
jest.mock('expo-crypto', () => ({ randomUUID: () => `op-${(issued += 1)}` }));

beforeEach(() => {
  mockRpc.mockReset();
  mockTrack.mockReset();
  mockRow = null;
  mockReadError = null;
});

const mount = async () => {
  const hook = await renderHookWithProviders(() => useReleaseReminder('user-1', 'film-1', true));
  await waitFor(() => expect(hook.result.current.available).toBe(true));
  return hook;
};

it('sends one request for a burst of taps (repeated taps are idempotent)', async () => {
  let answer: (value: unknown) => void = () => {};
  mockRpc.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
  const { result } = await mount();

  await act(async () => {
    void result.current.toggle();
    void result.current.toggle();
    void result.current.toggle();
  });
  expect(mockRpc).toHaveBeenCalledTimes(1);
  await act(async () => answer({ data: { status: 'ok', on: true, watchlisted: true }, error: null }));

  await waitFor(() => expect(result.current.on).toBe(true));
  expect(mockTrack).toHaveBeenCalledWith({ name: 'watchlist_added', props: { surface: 'title' } });
});

it('reports watchlist_added only when this request added it', async () => {
  mockRpc.mockResolvedValue({ data: { status: 'ok', on: true, watchlisted: false }, error: null });
  const { result } = await mount();
  await act(async () => result.current.toggle());
  expect(result.current.on).toBe(true);
  expect(mockTrack).not.toHaveBeenCalled();
});

it('does not report success on a failure', async () => {
  mockRpc.mockResolvedValue({ data: null, error: { message: 'network' } });
  const { result } = await mount();
  await act(async () => result.current.toggle());
  expect(result.current.on).toBe(false);
  expect(result.current.error).toBe('Couldn’t set the reminder. Try again.');
});

it('turns a set reminder off', async () => {
  mockRow = { cancelled_at: null };
  mockRpc.mockResolvedValue({ data: { status: 'ok', on: false }, error: null });
  const { result } = await mount();
  expect(result.current.on).toBe(true);
  await act(async () => result.current.toggle());
  expect(mockRpc.mock.calls[0][1]).toMatchObject({ p_on: false });
  expect(result.current.on).toBe(false);
});

it('is unavailable when the backend has no reminders table', async () => {
  mockReadError = { code: '42P01', message: 'relation does not exist' };
  const { result } = await renderHookWithProviders(() => useReleaseReminder('user-1', 'film-1', true));
  await waitFor(() => expect(result.current.available).toBe(false));
  await act(async () => result.current.toggle());
  expect(result.current.available).toBe(false);
});
