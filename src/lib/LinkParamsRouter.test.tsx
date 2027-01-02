import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, waitFor } from '@testing-library/react-native';
import { Stack, Tabs, router } from 'expo-router';
import { renderRouter, screen } from 'expo-router/testing-library';
import type { ReactNode } from 'react';
import { Text } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

// Not colocated with the screens: everything under app/ is pulled into the bundle by
// expo-router's require.context, which has no exclusion for test files.
import CollectionScreen from '../../app/(tabs)/collection';
import FeedScreen from '../../app/(tabs)/feed';
import LogScreen from '../../app/(tabs)/log';
import ProfileScreen from '../../app/(tabs)/profile';

/**
 * **A tab's own link parameter, consumed through the real router** (C16, shared behaviour).
 *
 * Four tabs open something on arrival and then consume their parameter:
 * - the Feed's `show=people` (Discover people);
 * - Search's `show=users` (Find people);
 * - Collection's `show=unranked` (Movies, on Unranked);
 * - Profile's `awards=1` (bingd Awards).
 *
 * Every other suite for them mocks expo-router, so none could see two defects of the
 * router's own `setParams`, which each tab used:
 * - **a cold start at the link** mounts the tab in the same commit as the root
 *   navigator, before the navigation container is ready, and `router.setParams` threw
 *   "Attempted to navigate before mounting the Root Layout component";
 * - **a tab entered by `router.replace`** from an already-mounted screen (here
 *   `/welcome`) applied its link but kept the parameter: the router's `setParams` went
 *   to the route being replaced.
 *
 * Each tab now clears its parameter through its own navigation object. The topology is the
 * app's: a root Stack holding `welcome` and the tab navigator. Both layouts.
 */

const mockTrack = jest.fn();
jest.mock('@/lib/analytics', () => ({ track: (...a: unknown[]) => mockTrack(...a) }));

/** Table rows by name; everything else answers empty. */
const mockTables: Record<string, unknown[]> = {};
jest.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: (name: string) => Promise.resolve({
      data: name === 'award_book_v2' ? { counts: {}, earned: {}, pins: [] } : [],
      error: null,
    }),
    from: (table: string) => {
      const chain: Record<string, unknown> = {};
      const result = () => Promise.resolve({ data: mockTables[table] ?? [], error: null });
      for (const name of [
        'select',
        'eq',
        'neq',
        'in',
        'gt',
        'gte',
        'lt',
        'lte',
        'or',
        'is',
        'not',
        'ilike',
        'order',
        'range',
        'limit',
      ])
        chain[name] = () => chain;
      Object.assign(chain, {
        maybeSingle: () => Promise.resolve({ data: null, error: null }),
        single: () => Promise.resolve({ data: null, error: null }),
        then: (resolve: (value: unknown) => unknown, reject?: (e: unknown) => unknown) =>
          result().then(resolve, reject),
      });
      return chain;
    },
    storage: { from: () => ({ getPublicUrl: () => ({ data: { publicUrl: '' } }) }) },
  },
  startSessionRefresh: () => () => {},
}));

jest.mock('@/features/auth', () => ({
  useCurrentProfile: () => ({
    id: 'user-1',
    username: 'sai',
    display_name: 'Sai',
    avatar_path: null,
    avatarUri: null,
  }),
}));

const mockPrefStore: Record<string, unknown> = {};
jest.mock('@/lib/prefs', () => ({
  readPref: (name: string) => Promise.resolve(mockPrefStore[name] ?? null),
  writePref: (name: string, value: unknown) => {
    mockPrefStore[name] = value;
    return Promise.resolve();
  },
}));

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
  _layout: () => <Stack screenOptions={{ headerShown: false }} />,
  welcome: () => <Text>Welcome</Text>,
  '(tabs)/_layout': () => <Tabs screenOptions={{ headerShown: false }} />,
  '(tabs)/index': FeedScreen,
  '(tabs)/log': LogScreen,
  '(tabs)/collection': CollectionScreen,
  '(tabs)/profile': ProfileScreen,
};

/**
 * renderRouter attaches its route readers to what RNTL's render returns, which is a
 * promise as of RNTL v14: they are on the promise, not on what it resolves to.
 */
const launch = async (initialUrl: string) => {
  const pending = renderRouter(APP, { initialUrl, wrapper }) as unknown as Promise<unknown> & {
    getPathname(): string;
    getSearchParams(): Record<string, string | string[]>;
  };
  await pending;
  return { pathname: () => pending.getPathname(), params: () => pending.getSearchParams() };
};

/** An unranked film, which is what makes Collection's Unranked side eligible. */
const UNRANKED_FILM = {
  media_item_id: 'm1',
  bucket: null,
  watched_on: null,
  media_items: {
    kind: 'movie',
    title: 'Film m1',
    season_number: null,
    release_date: '2020-01-01',
    poster_path: null,
    genres: [],
    runtime_minutes: 100,
    original_language: 'en',
    parent: null,
  },
};

const CASES = [
  {
    tab: 'Annual goals',
    url: `/profile?goalYear=${new Date().getFullYear()}`,
    pathname: '/profile',
    applied: () => expect(screen.getByText(`Your ${new Date().getFullYear()} goals`)).toBeTruthy(),
  },
  {
    tab: 'Feed',
    url: '/?show=people&from=onboarding',
    pathname: '/',
    applied: () => expect(screen.getByLabelText('Discover people')).toBeTruthy(),
  },
  {
    tab: 'Search',
    url: '/log?show=users',
    pathname: '/log',
    applied: () => expect(screen.getByText('Find people')).toBeTruthy(),
  },
  {
    tab: 'Collection',
    url: '/collection?show=unranked',
    pathname: '/collection',
    applied: () =>
      expect(screen.getByTestId('collection-mode-label').props.children).toBe('Unranked'),
  },
  {
    tab: 'Profile',
    url: '/profile?awards=1',
    pathname: '/profile',
    applied: () => expect(screen.getAllByText('bingd Awards').length).toBeGreaterThan(0),
  },
] as const;

beforeEach(() => {
  mockTrack.mockClear();
  for (const key of Object.keys(mockPrefStore)) delete mockPrefStore[key];
  for (const key of Object.keys(mockTables)) delete mockTables[key];
  mockTables.user_media = [UNRANKED_FILM];
});

describe.each(CASES)('$tab, through the real router', ({ url, pathname, applied }) => {
  it(`a cold start at ${url} applies the link and clears it, without an error`, async () => {
    const app = await launch(url);

    await waitFor(applied);
    expect(app.pathname()).toBe(pathname);
    await waitFor(() => expect(app.params()).toEqual({}));
  });

  it(`router.replace into ${url} from a mounted /welcome applies the link and clears it`, async () => {
    const app = await launch('/welcome');
    expect(screen.getByText('Welcome')).toBeTruthy();

    await act(async () => {
      router.replace(url as never);
    });
    await waitFor(applied);
    expect(app.pathname()).toBe(pathname);
    // Still clear well after arrival: nothing puts it back. renderRouter runs on Jest's
    // fake timers, so the 1.2 seconds are advanced rather than waited.
    await act(async () => {
      jest.advanceTimersByTime(1200);
    });
    expect(app.params()).toEqual({});
    await waitFor(applied);
  });
});
