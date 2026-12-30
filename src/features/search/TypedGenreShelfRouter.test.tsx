import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, waitFor } from '@testing-library/react-native';
import { Stack, Tabs, router } from 'expo-router';
import { renderRouter, screen } from 'expo-router/testing-library';
import type { ReactNode } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';

// Not colocated with the screens: everything under app/ is pulled into the bundle by
// expo-router's require.context, which has no exclusion for test files.
import LogScreen from '../../../app/(tabs)/log';
import SearchCategoryScreen from '../../../app/search/[category]';

/**
 * **A typed genre reaches its shelf** (§65.2 #03, L3j: the new layout's typed Search).
 *
 * `genreForQuery` resolved "sci fi", "sci-fi", "scifi" and "science fiction" to Science
 * Fiction and had no caller: once the idle discovery gave way to typed results, none of the
 * four spellings had a way to the shelf Browse genres opens (QA, with the real router). The
 * real LogScreen and the real shelf screen, in a Stack over Tabs as the app has them: each
 * spelling offers the row with no title matches, the row opens the actual shelf, and Back
 * returns to Search with the query still typed. All, Movies and TV carry it; Cast and Users
 * do not; ordinary queries, and words that are only a property of every object, get none.
 * The minimal layout is unchanged.
 */

jest.mock('@/lib/analytics', () => ({ track: () => {} }));
let mockIssued = 0;
jest.mock('expo-crypto', () => ({ randomUUID: () => `op-${(mockIssued += 1)}` }));

const mockPrefs = new Map<string, unknown>();
jest.mock('@/lib/prefs', () => ({
  readPref: (name: string) => Promise.resolve(mockPrefs.get(name) ?? null),
  writePref: (name: string, value: unknown) => {
    mockPrefs.set(name, value);
    return Promise.resolve();
  },
}));

jest.mock('@/features/auth', () => ({
  useCurrentProfile: () => ({ id: 'viewer', username: 'sai', display_name: 'Sai' }),
}));

let mockHoney = true;
// A live getter: Babel's spread helper would read the value once, at mock time.
jest.mock('@/ui/tokens/wine', () =>
  Object.defineProperty({ ...jest.requireActual('@/ui/tokens/wine') }, 'HONEY', {
    get: () => mockHoney,
  }),
);

const FILM = {
  id: 'film-1',
  kind: 'movie',
  title: 'Inception',
  release_date: '2010-07-16',
  poster_path: null,
  provenance: 'wikidata',
};
const DUNE = {
  id: 'dune',
  kind: 'movie',
  title: 'Dune',
  release_date: '2021-10-22',
  poster_path: '/dune.jpg',
  genres: ['Science Fiction'],
  popularity: 90,
};

jest.mock('@/lib/supabase', () => ({
  supabase: {
    // The catalogue's title search matches "incep" only: every genre spelling has no title.
    rpc: (name: string, args: Record<string, unknown>) =>
      Promise.resolve({
        data:
          name === 'search_titles' && JSON.stringify(args).toLowerCase().includes('incep')
            ? [FILM]
            : [],
        error: null,
      }),
    from: (table: string) => {
      // Only the genre shelf asks `media_items` for an overlap; nothing else gets Dune.
      let genreRead = false;
      const chain: Record<string, unknown> = {};
      for (const name of [
        'select',
        'eq',
        'in',
        'gt',
        'lt',
        'not',
        'is',
        'or',
        'order',
        'limit',
        'range',
        'ilike',
      ])
        chain[name] = () => chain;
      chain.overlaps = () => {
        genreRead = true;
        return chain;
      };
      chain.maybeSingle = () => Promise.resolve({ data: null, error: null });
      chain.then = (resolve: (value: unknown) => unknown, reject?: (e: unknown) => unknown) =>
        Promise.resolve({
          data: table === 'media_items' && genreRead ? [DUNE] : [],
          error: null,
        }).then(resolve, reject);
      return chain;
    },
  },
  startSessionRefresh: () => () => {},
}));

jest.mock('@/lib/tmdb-adapter', () => {
  class MockAdapterError extends Error {
    code = 'BG000';
    get isRateLimit() {
      return false;
    }
  }
  return {
    AdapterError: MockAdapterError,
    searchProvider: () => Promise.resolve([]),
    searchProviderWithPeople: () => Promise.resolve([]),
    enrichTitle: () => Promise.resolve({ enriched: false }),
    searchCast: () => Promise.resolve([]),
  };
});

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
  '(tabs)/_layout': () => <Tabs />,
  '(tabs)/log': LogScreen,
  'search/[category]': SearchCategoryScreen,
};

const launch = async () => {
  const pending = renderRouter(APP, {
    initialUrl: '/log',
    wrapper,
  }) as unknown as Promise<unknown> & {
    getPathname(): string;
  };
  await pending;
  return { pathname: () => decodeURIComponent(pending.getPathname()) };
};

const field = () => screen.getByLabelText('Search');
/** Types a query and waits for the idle discovery to give way to typed results. */
const type = async (query: string) => {
  await waitFor(() => expect(field()).toBeTruthy());
  await fireEvent.changeText(field(), query);
  await waitFor(() => expect(screen.queryByTestId('search-discovery')).toBeNull());
  await act(async () => {
    jest.advanceTimersByTime(400);
  });
};
const BROWSE = { name: 'Browse Science Fiction' } as const;

beforeEach(() => {
  mockHoney = true;
  mockPrefs.clear();
});

describe('the new layout', () => {
  it.each(['sci fi', 'sci-fi', 'scifi', 'science fiction'])(
    '"%s" offers the Science Fiction shelf with no title matches, opens it, and Back keeps the query',
    async (spelling) => {
      const app = await launch();
      await waitFor(() => expect(screen.getByTestId('search-discovery')).toBeTruthy());
      await type(spelling);

      await fireEvent.press(await screen.findByRole('button', BROWSE));
      await waitFor(() => expect(app.pathname()).toBe('/search/genre:Science Fiction'));
      // The actual shelf, read by its own rule: the genre's titles, not the query's.
      expect(await screen.findByLabelText(/^Dune/)).toBeTruthy();

      await act(async () => {
        router.back();
      });
      await waitFor(() => expect(app.pathname()).toBe('/log'));
      expect(field().props.value).toBe(spelling);
      expect(screen.getByRole('button', BROWSE)).toBeTruthy();
    },
  );

  it('rides with All, Movies and TV, and is not offered under Cast or Users', async () => {
    await launch();
    await type('sci fi');
    expect(await screen.findByRole('button', BROWSE)).toBeTruthy();
    for (const [chip, offered] of [
      ['Movies', true],
      ['TV', true],
      ['Cast', false],
      ['Users', false],
      ['All', true],
    ] as const) {
      await fireEvent.press(screen.getByRole('button', { name: chip }));
      await act(async () => {
        jest.advanceTimersByTime(400);
      });
      if (offered) expect(screen.getByRole('button', BROWSE)).toBeTruthy();
      else expect(screen.queryByRole('button', BROWSE)).toBeNull();
    }
  });

  it('an ordinary query keeps its results and offers no shelf; nor does an object property', async () => {
    await launch();
    await type('inception');
    expect(await screen.findByText(/Inception/)).toBeTruthy();
    expect(screen.queryByTestId('search-genre-browse')).toBeNull();

    await type('constructor');
    expect(screen.queryByTestId('search-genre-browse')).toBeNull();
  });
});

describe('the minimal layout', () => {
  it('is unchanged: a typed genre offers no row', async () => {
    mockHoney = false;
    await launch();
    await type('sci fi');
    expect(screen.queryByTestId('search-genre-browse')).toBeNull();
  });
});
