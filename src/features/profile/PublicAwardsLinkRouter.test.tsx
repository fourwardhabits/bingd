import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, waitFor } from '@testing-library/react-native';
import { Stack, router } from 'expo-router';
import { renderRouter, screen } from 'expo-router/testing-library';
import type { ReactNode } from 'react';
import { Text } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

// Not colocated with the screen: everything under app/ is pulled into the bundle by
// expo-router's require.context, which has no exclusion for test files.
import PublicProfileScreen from '../../../app/u/[username]';

/**
 * **A visitor's awards link, through the real router** (C16, shared; §65.2 04/07 deep links).
 *
 * `/u/anna?awards=1` opens Anna's bingd Awards over her profile (the Feed's award rows link
 * there). The screen consumed the parameter with the router's `setParams`, which a cold
 * start reaches before the navigation container is ready: "Attempted to navigate before
 * mounting the Root Layout component". It now clears it through its own navigation object,
 * as the tabs do (L1h). The real PublicProfileScreen and the real AwardsSheet, in a root
 * Stack beside `/welcome`. Both layouts.
 */

jest.mock('@/lib/analytics', () => ({ track: () => {} }));
jest.mock('expo-crypto', () => ({ randomUUID: () => 'id-1' }));

const tableRows: Record<string, unknown[]> = {};
jest.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: () => Promise.resolve({ data: null, error: null }),
    from: (table: string) => {
      const filters: Record<string, unknown> = {};
      const rows = () =>
        (tableRows[table] ?? []).filter((row) =>
          Object.entries(filters).every(
            ([key, value]) => (row as Record<string, unknown>)[key] === value,
          ),
        );
      const chain: Record<string, unknown> = {};
      for (const name of [
        'select',
        'in',
        'neq',
        'gt',
        'lt',
        'or',
        'is',
        'not',
        'order',
        'range',
        'limit',
      ])
        chain[name] = () => chain;
      Object.assign(chain, {
        eq: (column: string, value: unknown) => {
          filters[column] = value;
          return chain;
        },
        maybeSingle: () => Promise.resolve({ data: rows()[0] ?? null, error: null }),
        single: () => Promise.resolve({ data: rows()[0] ?? null, error: null }),
        then: (resolve: (value: unknown) => unknown, reject?: (e: unknown) => unknown) =>
          Promise.resolve({ data: rows(), error: null, count: rows().length }).then(
            resolve,
            reject,
          ),
      });
      return chain;
    },
  },
  startSessionRefresh: () => () => {},
}));

jest.mock('@/features/auth', () => ({
  useCurrentProfile: () => ({ id: 'viewer', username: 'sai', display_name: 'Sai' }),
}));
jest.mock('@/lib/prefs', () => ({
  readPref: () => Promise.resolve(null),
  writePref: () => Promise.resolve(),
}));

const ANNA = {
  id: 'anna-id',
  username: 'anna',
  display_name: 'Anna',
  avatar_path: null,
  created_at: '2026-01-01T00:00:00Z',
  link_instagram: null,
  link_tiktok: null,
  link_youtube: null,
  link_x: null,
  link_website: null,
};

const METRICS = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 47, left: 0, right: 0, bottom: 34 },
};
const wrapper = ({ children }: { children: ReactNode }) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return (
    <QueryClientProvider client={client}>
      <SafeAreaProvider initialMetrics={METRICS}>{children}</SafeAreaProvider>
    </QueryClientProvider>
  );
};

const APP = {
  _layout: () => <Stack />,
  welcome: () => <Text>Welcome</Text>,
  'u/[username]': PublicProfileScreen,
};

/** renderRouter's route readers live on the promise RNTL v14's render returns. */
const launch = async (initialUrl: string) => {
  const pending = renderRouter(APP, { initialUrl, wrapper }) as unknown as Promise<unknown> & {
    getPathname(): string;
    getSearchParams(): Record<string, string | string[]>;
  };
  await pending;
  return { pathname: () => pending.getPathname(), params: () => pending.getSearchParams() };
};

const awardsOpen = () => expect(screen.getAllByText('bingd Awards').length).toBeGreaterThan(0);

beforeEach(() => {
  for (const key of Object.keys(tableRows)) delete tableRows[key];
  tableRows.public_profiles = [ANNA];
});

describe("a visitor's awards link, through the real router", () => {
  it('a cold start at /u/anna?awards=1 opens the awards and clears the link, without an error', async () => {
    const app = await launch('/u/anna?awards=1');
    await waitFor(awardsOpen);
    expect(app.pathname()).toBe('/u/anna');
    await waitFor(() => expect(app.params()).toEqual({ username: 'anna' }));
  });

  it('from a mounted /welcome: opens, closes, and a fresh request opens it again', async () => {
    const app = await launch('/welcome');
    await act(async () => {
      router.push('/u/anna?awards=1');
    });
    await waitFor(awardsOpen);
    await waitFor(() => expect(app.params()).toEqual({ username: 'anna' }));

    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByText('bingd Awards')).toBeNull());
    // Consumed: a re-render does not reopen it.
    await act(async () => {
      jest.advanceTimersByTime(1200);
    });
    expect(screen.queryByText('bingd Awards')).toBeNull();

    // A fresh request on the mounted route opens it again.
    await act(async () => {
      router.setParams({ awards: '1' });
    });
    await waitFor(awardsOpen);
    await waitFor(() => expect(app.params()).toEqual({ username: 'anna' }));
  });
});
