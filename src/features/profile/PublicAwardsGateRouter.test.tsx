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
 * **A visitor's Awards opens only over a profile this viewer can read** (L1k, shared).
 *
 * `?awards=1` (and the Awards tile) set the sheet open, and the sheet mounted whatever the
 * profile read came to: an account readable only as an identity (private), an account the
 * viewer has blocked, and a handle with nobody behind it all drew bingd Awards, and the
 * private one read that account's award facts by its identity id. Three subjects × three
 * ways in — a cold start at the link, a push from a mounted screen, and the link set on the
 * same mounted profile — and none may draw the sheet or start its reads. A request waits
 * while the profile is loading, opens over a readable one, and is spent either way.
 */

jest.mock('@/lib/analytics', () => ({ track: () => {} }));
jest.mock('expo-crypto', () => ({ randomUUID: () => 'id-1' }));

const tableRows: Record<string, unknown[]> = {};
const rpcAnswers: Record<string, unknown> = {};
const mockCalls: string[] = [];
/** Held while set: the `public_profiles` read, as a slow profile read is. */
let mockProfileGate: Promise<void> | null = null;
jest.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: (name: string) => {
      mockCalls.push(`rpc:${name}`);
      return Promise.resolve({ data: rpcAnswers[name] ?? null, error: null });
    },
    from: (table: string) => {
      mockCalls.push(`from:${table}`);
      const filters: Record<string, unknown> = {};
      const rows = () =>
        (tableRows[table] ?? []).filter((row) =>
          Object.entries(filters).every(
            ([key, value]) => (row as Record<string, unknown>)[key] === value,
          ),
        );
      const gate = table === 'public_profiles' ? mockProfileGate : null;
      const answer = <T,>(value: () => T) =>
        gate ? gate.then(() => value()) : Promise.resolve(value());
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
        maybeSingle: () => answer(() => ({ data: rows()[0] ?? null, error: null })),
        single: () => answer(() => ({ data: rows()[0] ?? null, error: null })),
        then: (resolve: (value: unknown) => unknown, reject?: (e: unknown) => unknown) =>
          answer(() => ({ data: rows(), error: null, count: rows().length })).then(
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
const ANNA_IDENTITY = {
  id: 'anna-id',
  username: 'anna',
  display_name: 'Anna',
  avatar_path: null,
  visibility: 'private',
};
const ANNA_BLOCKED = {
  user_id: 'anna-id',
  username: 'anna',
  display_name: 'Anna',
  avatar_path: null,
};

/**
 * Counted whether or not an open sheet hides the page from assistive technology: on the
 * unfixed screen the sheet drew over these states, and the test is about the sheet.
 */
const HIDDEN_TOO = { includeHiddenElements: true } as const;

/** What the screen draws for each subject once its reads have settled. */
const SUBJECTS = {
  'a private account (identity only)': {
    seed: () => {
      rpcAnswers.profile_identity = [ANNA_IDENTITY];
    },
    settled: () => screen.getByText('This account is private', HIDDEN_TOO),
  },
  'an account the viewer blocked': {
    seed: () => {
      rpcAnswers.my_blocks = [ANNA_BLOCKED];
    },
    settled: () => screen.getByText('You blocked @anna', HIDDEN_TOO),
  },
  'a handle with nobody behind it': {
    seed: () => {},
    settled: () => screen.getByText('This profile is not available.', HIDDEN_TOO),
  },
} as const;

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

const launch = async (initialUrl: string) => {
  const pending = renderRouter(APP, { initialUrl, wrapper }) as unknown as Promise<unknown> & {
    getPathname(): string;
    getSearchParams(): Record<string, string | string[]>;
  };
  await pending;
  return { pathname: () => pending.getPathname(), params: () => pending.getSearchParams() };
};

/** The three ways a request arrives. */
const ENTRIES = {
  'a cold start at the link': () => launch('/u/anna?awards=1'),
  'a push from a mounted screen': async () => {
    const app = await launch('/welcome');
    await act(async () => {
      router.push('/u/anna?awards=1');
    });
    return app;
  },
  'the link set on the same mounted profile': async () => {
    const app = await launch('/u/anna');
    await act(async () => {
      jest.advanceTimersByTime(50);
    });
    await act(async () => {
      router.setParams({ awards: '1' });
    });
    return app;
  },
} as const;

/** The sheet's own reads: `invited_signup_count` is asked by the awards facts and nothing else here. */
const awardsRead = () => mockCalls.some((call) => call === 'rpc:invited_signup_count');

beforeEach(() => {
  for (const key of Object.keys(tableRows)) delete tableRows[key];
  for (const key of Object.keys(rpcAnswers)) delete rpcAnswers[key];
  mockCalls.length = 0;
  mockProfileGate = null;
});

describe.each(Object.keys(SUBJECTS) as (keyof typeof SUBJECTS)[])('%s', (subject) => {
  it.each(Object.keys(ENTRIES) as (keyof typeof ENTRIES)[])(
    '%s: no Awards sheet, none of its reads, and the request is spent',
    async (entry) => {
      SUBJECTS[subject].seed();
      const app = await ENTRIES[entry]();
      await waitFor(() => expect(SUBJECTS[subject].settled()).toBeTruthy());
      await act(async () => {
        jest.advanceTimersByTime(1200);
      });
      expect(screen.queryByText('bingd Awards', HIDDEN_TOO)).toBeNull();
      expect(awardsRead()).toBe(false);
      await waitFor(() => expect(app.params()).toEqual({ username: 'anna' }));
    },
  );
});

it('a request waits while the profile loads, then opens over a readable one', async () => {
  tableRows.public_profiles = [ANNA];
  let release: () => void = () => {};
  mockProfileGate = new Promise<void>((resolve) => (release = resolve));
  await launch('/u/anna?awards=1');
  await act(async () => {
    jest.advanceTimersByTime(300);
  });
  expect(screen.queryByText('bingd Awards', HIDDEN_TOO)).toBeNull();
  expect(awardsRead()).toBe(false);
  await act(async () => release());
  await waitFor(() => expect(screen.getAllByText('bingd Awards').length).toBeGreaterThan(0));
  await waitFor(() => expect(awardsRead()).toBe(true));
});

it('a refused request is spent: unblocking afterwards shows the profile, not the sheet', async () => {
  rpcAnswers.my_blocks = [ANNA_BLOCKED];
  await launch('/u/anna?awards=1');
  await waitFor(() => expect(screen.getByText('You blocked @anna', HIDDEN_TOO)).toBeTruthy());

  // Unblock: the server's answer, then the profile readable again.
  rpcAnswers.unblock_user = null;
  delete rpcAnswers.my_blocks;
  tableRows.public_profiles = [ANNA];
  await fireEvent.press(screen.getByRole('button', { name: 'Unblock' }));
  await waitFor(() => expect(screen.queryByText('You blocked @anna')).toBeNull());
  await act(async () => {
    jest.advanceTimersByTime(1200);
  });
  expect(screen.queryByText('bingd Awards', HIDDEN_TOO)).toBeNull();
});
