import { act, fireEvent, waitFor, within } from '@testing-library/react-native';
import { Alert } from 'react-native';

import { personPreview } from '@/features/person/preview';
import { clearProviderCooldown } from '@/features/search/provider-budget';
import { parentView, searchFieldSite, type Host } from '@/test-utils/hit-rect';
import { renderWithProviders } from '@/test-utils/render';
import { HONEY } from '@/ui/tokens/wine';

// Not colocated with the screen: everything under app/ is pulled into the bundle by
// expo-router's require.context, which has no exclusion for test files, so a test living
// next to its route ships the testing library to users. See app-directory.test.ts.
import LogScreen from '../../../app/(tabs)/log';

const mockRpc = jest.fn();
const mockPush = jest.fn();
const tableRows: Record<string, unknown[]> = {};
const mockPrefs = new Map<string, unknown>();

// Prefs are SecureStore underneath, which has no test double here. The screen
// only cares that a value written comes back, so the map is the whole contract.
jest.mock('@/lib/prefs', () => ({
  readPref: (name: string) => Promise.resolve(mockPrefs.get(name) ?? null),
  writePref: (name: string, value: unknown) => {
    mockPrefs.set(name, value);
    return Promise.resolve();
  },
}));

jest.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: (...args: unknown[]) => mockRpc(...args),
    from: (table: string) => {
      const filters: Record<string, unknown> = {};
      const inFilters: Record<string, unknown[]> = {};
      const rows = () => {
        const source = tableRows[table] ?? [];
        return source.filter((row) => {
          const object = row as Record<string, unknown>;
          for (const [key, value] of Object.entries(filters)) {
            if (object[key] !== value) return false;
          }
          for (const [key, value] of Object.entries(inFilters)) {
            if (!value.includes(object[key])) return false;
          }
          return true;
        });
      };
      const chain = {
        select: () => chain,
        eq: (column: string, value: unknown) => {
          filters[column] = value;
          return chain;
        },
        in: (column: string, values: unknown[]) => {
          inFilters[column] = values;
          return chain;
        },
        // Both return the chain rather than resolving. `useWatchlist` pages by keyset
        // (`lib/read-all.ts`), so its call is `.order(...).limit(...)` and `then` is what
        // resolves it — an `order` that resolved made `.limit` a call on a promise. The
        // same correction `TitleScreen.test` records.
        order: () => chain,
        limit: () => chain,
        gt: () => chain,
        single: () => Promise.resolve({ data: rows()[0] ?? null, error: null }),
        maybeSingle: () => Promise.resolve({ data: rows()[0] ?? null, error: null }),
        then: (resolve: (value: unknown) => unknown) => resolve({ data: rows(), error: null }),
      };
      return chain;
    },
  },
  startSessionRefresh: () => () => {},
}));

/**
 * **The tab bar, captured rather than mounted.**
 *
 * The screen subscribes to its navigator's `tabPress`, which under this runner has no
 * navigator to come from. The mock records what the screen subscribed with and
 * `pressSearchTab` calls it, which is exactly what React Navigation does with it.
 */
const mockTabPress: (() => void)[] = [];
const mockNavigation = {
  focused: true,
  addListener: (event: string, handler: () => void) => {
    if (event === 'tabPress') mockTabPress.push(handler);
    return () => {};
  },
  isFocused: () => mockNavigation.focused,
  // The screen clears a consumed link through its own navigation object (C16).
  setParams: (...a: unknown[]) => mockSetParams(...a),
};

const pressSearchTab = () => {
  const handler = mockTabPress.at(-1);
  if (!handler) throw new Error('the screen subscribed to no tabPress');
  handler();
};

// The route's own params: `show: 'users'` is People's "Find people" (`memberSearch()`).
let mockParams: Record<string, string | string[] | undefined> = {};
const mockSetParams = jest.fn();
const mockRouterSetParams = jest.fn();
jest.mock('expo-router', () => ({
  useNavigation: () => mockNavigation,
  useLocalSearchParams: () => mockParams,
  // The router's setParams throws before the root navigator is ready (C16): unused now.
  useRouter: () => ({ push: mockPush, setParams: mockRouterSetParams }),
}));

// The wider search, which is a real network call in production and must be a decision
// here. Without this it failed by accident in every test, which is not the same as
// failing deliberately in one.
const mockSearchProvider = jest.fn();
const mockSearchCast = jest.fn();

jest.mock('@/lib/tmdb-adapter', () => {
  class MockAdapterError extends Error {
    code: string;
    constructor(code: string, message: string) {
      super(message);
      this.code = code;
    }
    get isRateLimit() {
      return this.code === 'BG429';
    }
  }
  return {
    AdapterError: MockAdapterError,
    searchProvider: (...args: unknown[]) => mockSearchProvider(...args),
    // The hook asks for titles and performers together; a bare title list from the stub is
    // read as titles with no performers.
    searchProviderWithPeople: (...args: unknown[]) => mockSearchProvider(...args),
    // The season picker may ask for a series to be re-read when its season list has gone
    // stale (2026-08-30). Stubbed to "nothing was written" so the screen tests stay about
    // the screen; the freshness rule itself is asserted in `use-enrichment.test.ts`.
    enrichTitle: () => Promise.resolve({ enriched: false }),
    searchCast: (...args: unknown[]) => mockSearchCast(...args),
  };
});

/**
 * **Which dataset the results list is showing**, as the screen names it to `useScrollReset`.
 *
 * The hook's own behaviour (a changed key scrolls to the top, an unchanged one does not) is
 * `use-scroll-reset.test.ts`. What the screen owns is *when the key changes*, so the real
 * hook runs and each render's key and list ref are recorded beside it.
 */
const mockListKeys: string[] = [];
const mockListRefs: { current: unknown }[] = [];
jest.mock('@/features/search/use-scroll-reset', () => {
  const actual = jest.requireActual('@/features/search/use-scroll-reset');
  return {
    ...actual,
    useScrollReset: (key: string) => {
      const ref = actual.useScrollReset(key);
      mockListKeys.push(key);
      mockListRefs.push(ref);
      return ref;
    },
  };
});

/** The distinct datasets the list has shown, in order: one entry per change of key. */
const listKeyChanges = () =>
  mockListKeys.filter((key, index) => index === 0 || mockListKeys[index - 1] !== key);

jest.mock('@/features/auth', () => ({
  useCurrentProfile: () => ({ id: 'user-1', username: 'sai', display_name: 'Sai' }),
}));

let issued = 0;
jest.mock('expo-crypto', () => ({
  randomUUID: () => `operation-${(issued += 1)}`,
}));

const series = {
  id: 'series-1',
  kind: 'series',
  title: 'Breaking Bad',
  release_date: '2008-01-20',
  poster_path: '/bb.jpg',
  provenance: 'wikidata',
};

const film = {
  id: 'film-1',
  kind: 'movie',
  title: 'Inception',
  release_date: '2010-07-16',
  poster_path: null,
  provenance: 'wikidata',
};

beforeEach(() => {
  issued = 0;
  mockListKeys.length = 0;
  mockListRefs.length = 0;
  // The hourly cooldown is module state shared by both provider searches, so a rate-limit
  // test must not leave the next test's wider search switched off.
  clearProviderCooldown();
  mockSearchProvider.mockReset();
  mockSearchProvider.mockResolvedValue([]);
  mockSearchCast.mockReset();
  mockSearchCast.mockResolvedValue([]);
  mockRpc.mockReset();
  mockPush.mockReset();
  mockParams = {};
  mockSetParams.mockReset();
  mockRouterSetParams.mockReset();
  mockPrefs.clear();
  for (const key of Object.keys(tableRows)) delete tableRows[key];
  mockRpc.mockImplementation((fn: string) =>
    fn === 'search_titles'
      ? Promise.resolve({ data: [series, film], error: null })
      : Promise.resolve({ data: { status: 'ok' }, error: null }),
  );
  tableRows.user_media = [];
  tableRows.rankings = [];
  tableRows.watchlist = [];
  tableRows.media_items = [
    { id: 'series-1', genres: ['Crime', 'Drama'], runtime_minutes: null, kind: 'series' },
    { id: 'film-1', genres: ['Sci-Fi'], runtime_minutes: 148, kind: 'movie' },
    {
      id: 'season-1',
      parent_id: 'series-1',
      season_number: 1,
      title: 'Season 1',
      release_date: '2008-01-20',
      poster_path: null,
      kind: 'season',
      fetched_at: new Date().toISOString(),
    },
    {
      id: 'season-2',
      parent_id: 'series-1',
      season_number: 2,
      title: 'Season 2',
      release_date: '2009-03-08',
      poster_path: null,
      kind: 'season',
      fetched_at: new Date().toISOString(),
    },
  ];
});

const callsTo = (fn: string) => mockRpc.mock.calls.filter(([name]) => name === fn);

const search = async (term: string) => {
  const view = await renderWithProviders(<LogScreen />);
  await fireEvent.changeText(view.getByLabelText('Search'), term);
  return view;
};

const SERIES_ROW = 'Breaking Bad, 2008, Series · 2 seasons';
const FILM_ROW = 'Inception, 2010';

/**
 * The Log tab (screens.md §2).
 *
 * A whole show is ranked in its own pool since 2026-11-14 (20261114000200), so a series row
 * behaves as a film's does: the row opens the title, and `+` starts a show-level ranking.
 * Its seasons are ranked from the show's page.
 */
describe('a series in the results', () => {
  it('opens title detail from the row', async () => {
    const view = await search('breaking');

    await waitFor(() => expect(view.getByLabelText(SERIES_ROW)).toBeTruthy());
    await fireEvent.press(view.getByLabelText(SERIES_ROW));
    expect(mockPush).toHaveBeenCalledWith('/title/series-1');
    expect(view.queryByLabelText('How was it?')).toBeNull();
  });

  /**
   * **+ on a series ranks the show** (TV show & season ranking, 2026-11-14). The season
   * picker it used to open is gone from this path: a whole show is ranked in its own pool,
   * and its seasons are ranked from the show's page.
   */
  it('starts a show-level ranking from the + action, with no season picker', async () => {
    const view = await search('breaking');

    await waitFor(() => expect(view.getByLabelText(SERIES_ROW)).toBeTruthy());
    await fireEvent.press(view.getByLabelText('Log Breaking Bad'));

    await waitFor(() => expect(view.getByLabelText('How was it?')).toBeTruthy());
    expect(view.queryByText('Season 2')).toBeNull();
    await fireEvent.press(view.getByLabelText('I liked it'));
    await waitFor(() => expect(callsTo('log_title')).toHaveLength(1));

    expect(callsTo('log_title')[0][1]).toMatchObject({ p_media_item_id: 'series-1' });
  });
});

describe('a film in the results', () => {
  it('starts logging from the + action', async () => {
    const view = await search('inception');

    await waitFor(() => expect(view.getByLabelText(FILM_ROW)).toBeTruthy());
    await fireEvent.press(view.getByLabelText('Log Inception'));

    await waitFor(() => expect(view.getByLabelText('How was it?')).toBeTruthy());
    await fireEvent.press(view.getByLabelText('It was fine'));

    await waitFor(() => expect(callsTo('log_title')).toHaveLength(1));
    expect(callsTo('log_title')[0][1]).toMatchObject({
      p_media_item_id: 'film-1',
      p_bucket: 'fine',
    });
  });

  /**
   * End to end across the two sheets: the bucket save and the comparison it opens are
   * separate components wired by the screen, and the title has to survive the hand-off.
   * Sending `rank_start` a different id than `log_title` got would rank the wrong film
   * and look entirely normal doing it.
   *
   * No "Find where it lands" step any more — the comparison opens on the bucket tap.
   */
  it('hands the comparison the same title it just logged, with no second tap', async () => {
    const view = await search('inception');

    await waitFor(() => expect(view.getByLabelText(FILM_ROW)).toBeTruthy());
    await fireEvent.press(view.getByLabelText('Log Inception'));
    await waitFor(() => expect(view.getByLabelText('How was it?')).toBeTruthy());
    await fireEvent.press(view.getByLabelText('It was fine'));

    await waitFor(() => expect(callsTo('rank_start')).toHaveLength(1));
    expect(callsTo('rank_start')[0][1]).toMatchObject({
      p_media_item_id: 'film-1',
      p_bucket: 'fine',
    });
  });
});

/**
 * **Arriving from People's "Find people"** (founder, nav cohesion sprint, 2026-11-06):
 * Search opens on its Users list, says so before anything is typed, and consumes the
 * param so a later visit is an ordinary one.
 */
describe('arriving on Users', () => {
  it('opens on Users with a prompt about people, and clears the request', async () => {
    mockParams = { show: 'users' };
    const view = await renderWithProviders(<LogScreen />);

    expect(view.getByText('Find people')).toBeTruthy();
    expect(view.getByText('Search by name or @username.')).toBeTruthy();
    expect(view.queryByText('What did you watch?')).toBeNull();
    expect(mockSetParams).toHaveBeenCalledWith({ show: undefined });
    expect(mockRouterSetParams).not.toHaveBeenCalled();
  });

  it('searches members alone once something is typed', async () => {
    mockParams = { show: 'users' };
    mockRpc.mockImplementation((fn: string) =>
      Promise.resolve({
        data:
          fn === 'search_users'
            ? [
                {
                  id: 'user-anna',
                  username: 'anna',
                  display_name: 'Anna Rivers',
                  avatar_path: null,
                  visibility: 'public',
                },
              ]
            : fn === 'follow_state_with'
              ? []
              : [],
        error: null,
      }),
    );
    const view = await renderWithProviders(<LogScreen />);

    await fireEvent.changeText(view.getByLabelText('Search'), 'ann');
    await waitFor(() => expect(view.getByText('Anna Rivers')).toBeTruthy());
    const users = view.getByRole('button', { name: 'Users' });
    expect(users.props.accessibilityState).toMatchObject({ selected: true });
  });

  it('takes a repeated param once, rather than re-rendering for ever', async () => {
    // A new array on every render, as the router hands a repeated query param over
    // (independent review 1): compared as-is, it set state on every render.
    let reads = 0;
    Object.defineProperty(mockParams, 'show', {
      get: () => {
        reads += 1;
        return ['users', 'users'];
      },
      enumerable: true,
      configurable: true,
    });
    const view = await renderWithProviders(<LogScreen />);

    expect(view.getByText('Find people')).toBeTruthy();
    expect(mockSetParams).toHaveBeenCalledWith({ show: undefined });
    expect(mockRouterSetParams).not.toHaveBeenCalled();
    expect(reads).toBeLessThan(20);
  });

  it('is an ordinary Search without the param', async () => {
    const view = await renderWithProviders(<LogScreen />);
    expect(view.getByTestId('search-categories')).toBeTruthy();
    expect(mockSetParams).not.toHaveBeenCalled();
  });
});

describe('before anything is typed', () => {
  it('leads with discovery when history is empty', async () => {
    const view = await renderWithProviders(<LogScreen />);

    expect(view.getByTestId('search-categories')).toBeTruthy();
    if (HONEY) expect(mockRpc.mock.calls).toEqual([['discovery_v2']]);
    else expect(mockRpc).not.toHaveBeenCalled();
  });

  it('shows no instructions or empty recent section on first use', async () => {
    const view = await renderWithProviders(<LogScreen />);
    expect(view.queryByText('What did you watch?')).toBeNull();
    expect(view.queryByText(/tap \+ to rank it/)).toBeNull();
    expect(view.queryByTestId('search-recent')).toBeNull();
  });

  it('offers the last search above discovery', async () => {
    mockPrefs.set('user-1.search.recent', ['breaking bad']);
    const view = await renderWithProviders(<LogScreen />);

    await waitFor(() =>
      expect(view.getByLabelText('Recent searches').props.accessibilityRole).toBe('header'),
    );
    expect(view.queryByText('What did you watch?')).toBeNull();
  });

  it('re-runs a recent search when it is tapped', async () => {
    mockPrefs.set('user-1.search.recent', ['breaking bad']);
    const view = await renderWithProviders(<LogScreen />);

    await waitFor(() =>
      expect(view.getByLabelText('Search again for breaking bad')).toBeTruthy(),
    );
    await fireEvent.press(view.getByLabelText('Search again for breaking bad'));

    await waitFor(() => expect(view.getByLabelText(SERIES_ROW)).toBeTruthy());
  });

  it('clears the history', async () => {
    mockPrefs.set('user-1.search.recent', ['breaking bad']);
    const view = await renderWithProviders(<LogScreen />);

    await waitFor(() =>
      expect(view.getByLabelText('Recent searches').props.accessibilityRole).toBe('header'),
    );
    await fireEvent.press(view.getByRole('button', { name: 'Clear' }));

    await waitFor(() => expect(view.queryByTestId('search-recent')).toBeNull());
    expect(view.getByTestId('search-categories')).toBeTruthy();
  });
});

/**
 * The founder's device showed five entries — `100%`, `100% l`, `100% lo`, `100% lov`,
 * `100% love` — which is one search recorded five times, once per keystroke that
 * happened to return rows. These tests type the way a person types, one character at a
 * time, and assert on what storage holds at the end of it.
 */
describe('recent search history', () => {
  const type = async (view: Awaited<ReturnType<typeof renderWithProviders>>, term: string) => {
    const field = view.getByLabelText('Search');
    for (let length = 1; length <= term.length; length += 1) {
      await fireEvent.changeText(field, term.slice(0, length));
    }
  };

  const stored = () => mockPrefs.get('user-1.search.recent');

  it('writes nothing while the user is still typing', async () => {
    const view = await renderWithProviders(<LogScreen />);
    await type(view, 'breaking');

    // Every one of those eight prefixes returns rows from the stub, which is exactly
    // the condition the old implementation recorded on.
    await waitFor(() => expect(view.getByLabelText(SERIES_ROW)).toBeTruthy());
    expect(stored()).toBeUndefined();
  });

  it('records the submitted query, and only it', async () => {
    const view = await renderWithProviders(<LogScreen />);
    await type(view, 'breaking');
    await waitFor(() => expect(view.getByLabelText(SERIES_ROW)).toBeTruthy());

    await fireEvent(view.getByLabelText('Search'), 'submitEditing');

    // One entry. Not `b`, `br`, `bre` … and not `breaking` seven times over.
    await waitFor(() => expect(stored()).toEqual(['breaking']));
  });

  it('records the title when a result is opened, not the query that found it', async () => {
    const view = await renderWithProviders(<LogScreen />);
    await type(view, 'breaking');
    await waitFor(() => expect(view.getByLabelText(SERIES_ROW)).toBeTruthy());

    await fireEvent.press(view.getByLabelText(SERIES_ROW));

    await waitFor(() => expect(stored()).toEqual(['Breaking Bad']));
  });

  it('records the title when logging starts from a result', async () => {
    const view = await renderWithProviders(<LogScreen />);
    await type(view, 'inception');
    await waitFor(() => expect(view.getByLabelText(FILM_ROW)).toBeTruthy());

    await fireEvent.press(view.getByLabelText('Log Inception'));

    await waitFor(() => expect(stored()).toEqual(['Inception']));
  });

  it('does not list one title twice when it is opened twice', async () => {
    const view = await renderWithProviders(<LogScreen />);
    await type(view, 'breaking');
    await waitFor(() => expect(view.getByLabelText(SERIES_ROW)).toBeTruthy());

    await fireEvent.press(view.getByLabelText(SERIES_ROW));
    await waitFor(() => expect(stored()).toEqual(['Breaking Bad']));
    await fireEvent.press(view.getByLabelText(SERIES_ROW));

    await waitFor(() => expect(stored()).toEqual(['Breaking Bad']));
  });
});

describe('the kind filter', () => {
  it('is hidden until there is something to filter', async () => {
    const view = await renderWithProviders(<LogScreen />);
    expect(view.queryByRole('button', { name: 'Movies' })).toBeNull();
  });

  it('narrows the results to one kind', async () => {
    const view = await search('a');
    await fireEvent.changeText(view.getByLabelText('Search'), 'thing');

    await waitFor(() => expect(view.getByLabelText(SERIES_ROW)).toBeTruthy());
    expect(view.getByLabelText(FILM_ROW)).toBeTruthy();

    await fireEvent.press(view.getByRole('button', { name: 'Movies' }));

    await waitFor(() => expect(view.queryByLabelText(SERIES_ROW)).toBeNull());
    expect(view.getByLabelText(FILM_ROW)).toBeTruthy();
  });

  it('says the filter is hiding things, not that nothing matched', async () => {
    mockRpc.mockImplementation((fn: string) =>
      fn === 'search_titles'
        ? Promise.resolve({ data: [series], error: null })
        : Promise.resolve({ data: { status: 'ok' }, error: null }),
    );

    const view = await search('breaking');
    await waitFor(() => expect(view.getByLabelText(SERIES_ROW)).toBeTruthy());

    await fireEvent.press(view.getByRole('button', { name: 'Movies' }));

    // "Nothing matches that" would be a lie: the search worked and the user is
    // looking at their own filter.
    await waitFor(() => expect(view.getByText('Nothing in this filter')).toBeTruthy());
  });
});

/**
 * A short list has to say when it is a short list.
 *
 * Independent review's finding on the search change: the rate-limit and failure
 * messages were only reachable when the results list was *empty*, so the one case that
 * most needed them was the one they missed. Rows found locally, the wider lookup
 * refused, and a reader taking six results as the whole catalogue — which is the
 * founder's original `spiderman` complaint reappearing one step further along, with
 * the app now silent about why.
 */
describe('when the wider search cannot answer', () => {
  const AdapterError = jest.requireMock('@/lib/tmdb-adapter').AdapterError;

  /** Long enough for the 800ms provider debounce to settle. */
  const settle = async () => {
    await new Promise((resolve) => setTimeout(resolve, 1000));
  };

  it('says the list may be incomplete rather than showing it as final', async () => {
    mockSearchProvider.mockRejectedValue(new AdapterError('BG500', 'upstream failed'));

    const view = await search('breaking');
    await waitFor(() => expect(view.getByLabelText(SERIES_ROW)).toBeTruthy());
    await settle();

    await waitFor(() =>
      expect(
        view.getByText('The wider search did not answer, so this may not be everything.'),
      ).toBeTruthy(),
    );
    // The local rows are still there and still usable — the message is a footer, not a
    // replacement for the answer the app does have.
    expect(view.getByLabelText(SERIES_ROW)).toBeTruthy();
    expect(view.getByLabelText('Search wider again')).toBeTruthy();
  });

  it('names a rate limit as a rate limit, so it does not read as an empty catalogue', async () => {
    mockSearchProvider.mockRejectedValue(new AdapterError('BG429', 'too many'));

    const view = await search('breaking');
    await waitFor(() => expect(view.getByLabelText(SERIES_ROW)).toBeTruthy());
    await settle();

    await waitFor(() =>
      expect(
        view.getByText(
          /^Too many searches to look wider just now\. These are from your catalogue only\. Wider search is back at .+\.$/,
        ),
      ).toBeTruthy(),
    );
  });

  it('actually retries the half that failed', async () => {
    mockSearchProvider.mockRejectedValue(new AdapterError('BG500', 'upstream failed'));

    const view = await search('breaking');
    await waitFor(() => expect(view.getByLabelText(SERIES_ROW)).toBeTruthy());
    await settle();
    await waitFor(() => expect(view.getByLabelText('Search wider again')).toBeTruthy());

    const before = mockSearchProvider.mock.calls.length;
    await fireEvent.press(view.getByLabelText('Search wider again'));

    // The button used to call the *local* query's refetch. Every failure it is offered
    // for is a provider failure, so it re-ran the half that had already succeeded and
    // left the half that had not — a control that looked like a retry and could not
    // have fixed anything.
    await waitFor(() => expect(mockSearchProvider.mock.calls.length).toBeGreaterThan(before));
  });

  it('says nothing when the wider search worked and had nothing to add', async () => {
    const view = await search('breaking');
    await waitFor(() => expect(view.getByLabelText(SERIES_ROW)).toBeTruthy());
    await settle();

    expect(view.queryByLabelText('Search wider again')).toBeNull();
  });
});

/**
 * People in Search (founder addendum 2026-08-16 §2, unified by the external-beta
 * polish).
 *
 * The rules being asserted: filters are All | Movies | TV | Cast | Users over **one
 * continuous list** — no Users section heading, no separator; under All titles stay
 * dominant, person rows appear above them only for meaningful matches; a user row is
 * visually distinct from a title row (the row says its kind, not a heading); tap opens
 * the authorized profile.
 *
 * What is deliberately **not** asserted here is who may be found. That is
 * `search_users`' job and it is tested against a real database in
 * `supabase/tests/user-search.test.mjs` — a client-side test of a privacy rule would
 * only be asserting the fixture.
 */
describe('finding people', () => {
  const anna = {
    id: 'user-anna',
    username: 'anna',
    display_name: 'Anna Rivers',
    avatar_path: null,
    visibility: 'public',
  };
  const deanna = {
    id: 'user-deanna',
    username: 'deanna',
    display_name: 'Deanna Troi',
    avatar_path: null,
    visibility: 'public',
  };

  const withPeople = (people: unknown[], relationships: unknown[] = []) => {
    mockRpc.mockImplementation((fn: string) => {
      if (fn === 'search_titles') return Promise.resolve({ data: [series, film], error: null });
      if (fn === 'search_users') return Promise.resolve({ data: people, error: null });
      if (fn === 'follow_state_with') {
        return Promise.resolve({ data: relationships, error: null });
      }
      return Promise.resolve({ data: { status: 'ok' }, error: null });
    });
  };

  /**
   * **Cast and Users, in that order, and no People** (founder, 2026-09-13).
   *
   * With performers searchable, "People" would name two different things. Cast is
   * people credited on films and shows; Users is people with a Bingd account.
   */
  it('offers All, Movies, TV, Cast and Users, in that order, and no People chip', async () => {
    withPeople([]);
    const view = await search('anna');
    await waitFor(() => expect(view.getByLabelText(FILM_ROW)).toBeTruthy());

    const labels = ['All', 'Movies', 'TV', 'Cast', 'Users'];
    const chips = labels.map((label) => view.getByRole('button', { name: label }));
    // Tree order is render order, which is the order the row draws them in. By role, because
    // the TV section header says TV too.
    const all = view.getAllByRole('button', { name: /^(All|Movies|TV|Cast|Users)$/ });
    expect(all).toEqual(chips);
    expect(view.queryByText('People')).toBeNull();
  });

  /** Render order of the rows and section headers that matter, by accessible name. */
  const order = (view: Awaited<ReturnType<typeof search>>, pattern: RegExp) =>
    view.getAllByLabelText(pattern).map((node) => node.props.accessibilityLabel as string);

  /**
   * **Under All, accounts are a section, not rows mixed into the titles** (founder,
   * 2026-09-13). Titles lead; a meaningful account match follows under a Users header.
   */
  it('shows a partial account match as a Users section after the title sections', async () => {
    // The account answer is held back until the titles are on screen. FlashList recycles
    // cells, so a section that rendered first keeps its early position in the host tree
    // even after rows are inserted above it; on a device the layout is by data order.
    // The order rule itself is asserted directly in `all-sections.test.ts`.
    mockRpc.mockImplementation((fn: string) => {
      if (fn === 'search_titles') return Promise.resolve({ data: [series, film], error: null });
      if (fn === 'search_users') {
        return new Promise((resolve) =>
          setTimeout(() => resolve({ data: [anna], error: null }), 600),
        );
      }
      return Promise.resolve({ data: [], error: null });
    });
    const view = await search('ann');
    await waitFor(() => expect(view.getByLabelText(FILM_ROW)).toBeTruthy());
    await waitFor(() => expect(view.getByLabelText('Anna Rivers, @anna')).toBeTruthy());

    // Movies, then TV, then the Users section below them.
    expect(
      order(view, /^(Movies|TV|Users|Anna Rivers, @anna|Inception, 2010|Breaking Bad, 2008)/),
    ).toEqual(['Movies', FILM_ROW, 'TV', SERIES_ROW, 'Users', 'Anna Rivers, @anna']);
    // A restrained section header, announced as a header.
    expect(view.getByLabelText('Users').props.accessibilityRole).toBe('header');
  });

  it('keeps an exact handle below the title sections, never above rows already drawn', async () => {
    // Inserting a section above titles a reader may be about to tap moves them under
    // their thumb. Only an `@` query leads with Users.
    mockRpc.mockImplementation((fn: string) => {
      if (fn === 'search_titles') return Promise.resolve({ data: [series, film], error: null });
      if (fn === 'search_users') {
        return new Promise((resolve) =>
          setTimeout(() => resolve({ data: [anna], error: null }), 600),
        );
      }
      return Promise.resolve({ data: [], error: null });
    });
    const view = await search('anna');
    await waitFor(() => expect(view.getByLabelText(FILM_ROW)).toBeTruthy());
    await waitFor(() => expect(view.getByLabelText('Anna Rivers, @anna')).toBeTruthy());

    expect(order(view, /^(Users|Anna Rivers, @anna|Inception, 2010)/)).toEqual([
      FILM_ROW,
      'Users',
      'Anna Rivers, @anna',
    ]);
  });

  it('leads with Users for an @ query, with the title sections below', async () => {
    withPeople([anna]);
    const view = await search('@anna');
    await waitFor(() => expect(view.getByLabelText('Anna Rivers, @anna')).toBeTruthy());
    await waitFor(() => expect(view.getByLabelText(FILM_ROW)).toBeTruthy());

    expect(order(view, /^(Movies|Users|Anna Rivers, @anna|Inception, 2010)/)).toEqual([
      'Users',
      'Anna Rivers, @anna',
      'Movies',
      FILM_ROW,
    ]);
  });

  it('draws only the sections a title search has: Movies and TV, no Cast, no Users', async () => {
    withPeople([]);
    const view = await search('breaking');
    await waitFor(() => expect(view.getByLabelText(SERIES_ROW)).toBeTruthy());

    expect(view.getByLabelText('Movies').props.accessibilityRole).toBe('header');
    expect(view.getByLabelText('TV').props.accessibilityRole).toBe('header');
    expect(view.queryByLabelText('Users')).toBeNull();
    expect(view.queryByLabelText('Cast')).toBeNull();
    // Nothing of the old hybrid page.
    expect(view.queryByLabelText('Titles')).toBeNull();
    expect(view.queryByLabelText('More titles')).toBeNull();
  });

  it('keeps a middle-of-the-handle match out of a plain query', async () => {
    // `deanna` genuinely matches "ann" and the server genuinely returns it. Leading a
    // page of films with a stranger is the wrong answer to a query about a title.
    withPeople([deanna]);
    const view = await search('ann');
    await waitFor(() => expect(view.getByLabelText(FILM_ROW)).toBeTruthy());

    expect(view.queryByLabelText('Deanna Troi, @deanna')).toBeNull();
  });

  /**
   * **`@` is a hint, not a mode.**
   *
   * It lifts the gate — somebody typing a handle sigil is naming a person — and it does
   * **not** suppress titles, because a film can legitimately begin with `@` and a search
   * that stopped looking would simply fail to find those.
   */
  it('lifts the gate for an @ query, and still searches titles', async () => {
    withPeople([deanna]);
    const view = await search('@ann');
    // Titles first, and asserting them is half the point: `@` must not suppress them.
    await waitFor(() => expect(view.getByLabelText(FILM_ROW)).toBeTruthy());

    await waitFor(() => expect(view.getByLabelText('Deanna Troi, @deanna')).toBeTruthy());
  });

  it('matches the handle without the sigil', async () => {
    withPeople([anna]);
    const view = await search('@anna');

    await waitFor(() => expect(view.getByLabelText('Anna Rivers, @anna')).toBeTruthy());
    // The stored handle has no `@`, so sending one would match nothing.
    const calls = mockRpc.mock.calls.filter(([fn]: [string]) => fn === 'search_users');
    expect(calls.at(-1)?.[1]).toMatchObject({ p_query: 'anna' });
  });

  /**
   * **See all selects the Users chip**, where every account already is. It replaced
   * "See all N people", which widened the list in place.
   */
  it('previews three accounts, and See all selects Users', async () => {
    const many = Array.from({ length: 5 }, (_, index) => ({
      id: `user-${index}`,
      username: `anna${index}`,
      display_name: `Anna ${index}`,
      avatar_path: null,
      visibility: 'public',
    }));
    withPeople(many);
    const view = await search('anna');

    await waitFor(() => expect(view.getByLabelText('Anna 0, @anna0')).toBeTruthy());
    expect(view.getByLabelText('Anna 2, @anna2')).toBeTruthy();
    expect(view.queryByLabelText('Anna 3, @anna3')).toBeNull();

    await fireEvent.press(view.getByLabelText('See all users'));

    await waitFor(() => expect(view.getByLabelText('Anna 4, @anna4')).toBeTruthy());
    // The Users chip is now the selected one, and the titles are gone with it.
    expect(view.getByRole('button', { name: 'Users' }).props.accessibilityState).toMatchObject({
      selected: true,
    });
    expect(view.queryByLabelText(FILM_ROW)).toBeNull();
    // No second round trip: the query already asked for the server's ceiling.
    const calls = mockRpc.mock.calls.filter(([fn]: [string]) => fn === 'search_users');
    expect(calls.every(([, args]: [string, { p_limit: number }]) => args.p_limit === 30)).toBe(
      true,
    );
  });

  it('says nothing about members when nobody matched', async () => {
    // No person rows, no empty state of their own. A title search that found titles is
    // not a failed member search, and saying so would be noise on every ordinary query.
    withPeople([]);
    const view = await search('anna');
    await waitFor(() => expect(view.getByLabelText(FILM_ROW)).toBeTruthy());

    expect(view.queryByLabelText(/, @/)).toBeNull();
  });

  /**
   * **A private account is findable, and the row says so** (`20260819000100`).
   *
   * Private stopped meaning "nobody can find me" and went back to meaning "my activity
   * is private". A row identical to a public one would set up a surprise — the tap
   * leads to a locked profile and the Follow becomes a request somebody has to answer —
   * so the word is the difference between a considered ask and an accidental one.
   */
  it('marks a private account as private', async () => {
    withPeople([{ ...anna, visibility: 'private' }]);
    const view = await search('anna');

    await waitFor(() =>
      expect(view.getByLabelText('Anna Rivers, @anna, Private')).toBeTruthy(),
    );
  });

  it('prefers the relationship to the word Private, where there is one', async () => {
    // "Following" is the more useful word for an account already approved, and it
    // already implies the rest.
    withPeople(
      [{ ...anna, visibility: 'private' }],
      [{ user_id: 'user-anna', following: 'approved', followed_by: null, blocked: false }],
    );
    const view = await search('anna');

    await waitFor(() =>
      expect(view.getByLabelText('Anna Rivers, @anna, Following')).toBeTruthy(),
    );
  });

  it('says nothing extra on a public account with no relationship', async () => {
    withPeople(
      [anna],
      [{ user_id: 'user-anna', following: null, followed_by: null, blocked: false }],
    );
    const view = await search('anna');

    await waitFor(() => expect(view.getByLabelText('Anna Rivers, @anna')).toBeTruthy());
  });

  it('names the relationship on the row, and offers no control there', async () => {
    withPeople(
      [anna],
      [{ user_id: 'user-anna', following: 'approved', followed_by: null, blocked: false }],
    );
    const view = await search('anna');

    await waitFor(() =>
      expect(view.getByLabelText('Anna Rivers, @anna, Following')).toBeTruthy(),
    );
    // A Follow button in a search result is one mis-tap from a relationship the user
    // did not mean to start, and the other person is notified either way.
    expect(view.queryByText('Follow')).toBeNull();
  });

  it('says nothing where there is no relationship yet', async () => {
    withPeople(
      [anna],
      [{ user_id: 'user-anna', following: null, followed_by: null, blocked: false }],
    );
    const view = await search('anna');

    await waitFor(() => expect(view.getByLabelText('Anna Rivers, @anna')).toBeTruthy());
  });

  it('opens the profile when a person is tapped', async () => {
    withPeople([anna]);
    const view = await search('anna');
    await waitFor(() => expect(view.getByLabelText('Anna Rivers, @anna')).toBeTruthy());

    await fireEvent.press(view.getByLabelText('Anna Rivers, @anna'));

    expect(mockPush).toHaveBeenCalledWith('/u/anna');
  });

  /**
   * **The Users chip lifts the gate and hides the titles.**
   *
   * Choosing Users is the statement of intent `meaningfulMatch` exists to infer from
   * a plain query, so the middle-of-the-handle match the gate keeps out of All is shown
   * here — and the title list is simply absent rather than "filtered to nothing".
   */
  it('Users shows every name match and no titles', async () => {
    withPeople([deanna]);
    const view = await search('ann');
    // Under All this match is gated out (asserted above) and the titles show.
    await waitFor(() => expect(view.getByLabelText(FILM_ROW)).toBeTruthy());

    await fireEvent.press(view.getByRole('button', { name: 'Users' }));

    await waitFor(() => expect(view.getByLabelText('Deanna Troi, @deanna')).toBeTruthy());
    expect(view.queryByLabelText(FILM_ROW)).toBeNull();
  });

  it('Users shows everybody at once, with no See all', async () => {
    const many = Array.from({ length: 5 }, (_, index) => ({
      id: `user-${index}`,
      username: `anna${index}`,
      display_name: `Anna ${index}`,
      avatar_path: null,
      visibility: 'public',
    }));
    withPeople(many);
    const view = await search('anna');
    await waitFor(() => expect(view.getByLabelText('Anna 0, @anna0')).toBeTruthy());

    await fireEvent.press(view.getByRole('button', { name: 'Users' }));

    await waitFor(() => expect(view.getByLabelText('Anna 4, @anna4')).toBeTruthy());
    expect(view.queryByText(/^See all/)).toBeNull();
  });

  it('keeps the people on screen when the title search fails (review 61)', async () => {
    // The one-list contract cuts both ways: a failed *title* query must not blank
    // rows the *member* query already delivered. The failure is a footer under them.
    mockRpc.mockImplementation((fn: string) => {
      if (fn === 'search_titles')
        return Promise.resolve({ data: null, error: { message: 'boom' } });
      if (fn === 'search_users') return Promise.resolve({ data: [anna], error: null });
      if (fn === 'follow_state_with') return Promise.resolve({ data: [], error: null });
      return Promise.resolve({ data: { status: 'ok' }, error: null });
    });
    const view = await search('anna');

    await waitFor(() => expect(view.getByLabelText('Anna Rivers, @anna')).toBeTruthy());
    await waitFor(() => expect(view.getByText('Could not search titles')).toBeTruthy());
    expect(view.getByText('Try again')).toBeTruthy();
  });

  it('keeps the search field below the brand row, not inside it', async () => {
    // The founder's header rhythm: row one is the bingd. brand, row two is the
    // screen's acting control — the same position the category selector holds on
    // For You and Collection. The compaction that put the field *beside* the
    // lockup is the layout this asserts against.
    const view = await search('');

    type Node = { props?: Record<string, unknown>; children?: unknown[] } | string | null;
    const hasSearchField = (node: Node): boolean => {
      if (!node || typeof node === 'string') return false;
      if (node.props?.accessibilityLabel === 'Search') return true;
      return (node.children ?? []).some((child) => hasSearchField(child as Node));
    };
    const findHeader = (node: Node): Node => {
      if (!node || typeof node === 'string') return null;
      if (node.props?.accessibilityRole === 'header') return node;
      for (const child of node.children ?? []) {
        const found = findHeader(child as Node);
        if (found) return found;
      }
      return null;
    };

    const tree = view.toJSON() as Node;
    const header = findHeader(tree);
    expect(header).toBeTruthy();
    // The brand header exists and the field is not a descendant of it…
    expect(hasSearchField(header)).toBe(false);
    // …while the screen still has the field, below.
    expect(hasSearchField(tree)).toBe(true);
  });

  it('Users says who it could not find, in its own words', async () => {
    withPeople([]);
    const view = await search('anna');
    await waitFor(() => expect(view.getByLabelText(FILM_ROW)).toBeTruthy());

    await fireEvent.press(view.getByRole('button', { name: 'Users' }));

    await waitFor(() => expect(view.getByText('Nobody by that name')).toBeTruthy());
    // Not the title empty state: a person search that found nobody is not a
    // catalogue miss.
    expect(view.queryByText('Nothing matches that')).toBeNull();
  });
});

// ---------------------------------------------------------------------------

/**
 * **More results past TMDB's first page** (2026-09-14): a quiet link at the end of the
 * titles, and a retry that asks again for the page that failed and nothing else.
 */
describe('more results', () => {
  const AdapterError = jest.requireMock('@/lib/tmdb-adapter').AdapterError;

  const settle = async () => {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 1000));
    });
  };

  const remote = (id: string, name: string, kind: 'movie' | 'series' = 'movie') => ({
    id,
    kind,
    title: name,
    release_date: '2012-01-01',
    poster_path: null,
    provenance: 'tmdb',
    genres: [],
    runtime_minutes: 120,
  });

  const pages = (second: () => Promise<unknown>) =>
    mockSearchProvider.mockImplementation(
      (_query: string, _limit: number, pageNumber: number) =>
        pageNumber === 1
          ? Promise.resolve({
              titles: [remote('p1-a', 'Breaking Point')],
              people: [],
              page: 1,
              totalPages: 2,
            })
          : second(),
    );

  it('offers more results at the end of the titles, and loads the next page when asked', async () => {
    pages(() =>
      Promise.resolve({
        titles: [remote('p2-a', 'Breaking Away')],
        people: [],
        page: 2,
        totalPages: 2,
      }),
    );
    const view = await search('breaking');
    await settle();
    // All is previews, and asks for no further page; Movies is the whole list.
    expect(view.queryByLabelText('Show more results')).toBeNull();
    await fireEvent.press(view.getByRole('button', { name: 'Movies' }));

    await waitFor(() => expect(view.getByLabelText('Show more results')).toBeTruthy());
    expect(mockSearchProvider.mock.calls.map(([, , pageNumber]) => pageNumber)).toEqual([1]);

    await fireEvent.press(view.getByLabelText('Show more results'));

    await waitFor(() => expect(view.getByLabelText('Breaking Away, 2012')).toBeTruthy());
    expect(mockSearchProvider.mock.calls.map(([, , pageNumber]) => pageNumber)).toEqual([1, 2]);
    // The provider has no page 3, so the link is gone.
    expect(view.queryByLabelText('Show more results')).toBeNull();
  });

  it('retries only the page that failed', async () => {
    pages(() => Promise.reject(new AdapterError('BG502', 'upstream')));
    const view = await search('breaking');
    await settle();
    await fireEvent.press(view.getByRole('button', { name: 'Movies' }));
    await waitFor(() => expect(view.getByLabelText('Show more results')).toBeTruthy());

    await fireEvent.press(view.getByLabelText('Show more results'));
    await waitFor(() => expect(view.getByText('More results did not load.')).toBeTruthy());

    await fireEvent.press(view.getByLabelText('Load more results again'));
    await settle();

    // Page 1 was never asked for again.
    expect(mockSearchProvider.mock.calls.map(([, , pageNumber]) => pageNumber)).toEqual([
      1, 2, 2,
    ]);
  });

  it('says so, with a retry, when searching further under a filter fails', async () => {
    mockRpc.mockImplementation((fn: string) =>
      fn === 'search_titles'
        ? Promise.resolve({ data: [series], error: null })
        : Promise.resolve({ data: [], error: null }),
    );
    mockSearchProvider.mockImplementation(
      (_query: string, _limit: number, pageNumber: number) =>
        pageNumber === 1
          ? Promise.resolve({
              titles: [remote('p1-show', 'Breaking Point', 'series')],
              people: [],
              page: 1,
              totalPages: 2,
            })
          : Promise.reject(new AdapterError('BG502', 'upstream')),
    );
    const view = await search('breaking');
    await settle();
    await waitFor(() => expect(view.getByLabelText(SERIES_ROW)).toBeTruthy());

    await fireEvent.press(view.getByRole('button', { name: 'Movies' }));
    await waitFor(() => expect(view.getByText('Search further')).toBeTruthy());
    await fireEvent.press(view.getByText('Search further'));

    await waitFor(() => expect(view.getByText('More results did not load')).toBeTruthy());
    expect(view.getByText('Try again')).toBeTruthy();
  });

  it('offers to search further when a filter hides every row of the first page', async () => {
    mockRpc.mockImplementation((fn: string) =>
      fn === 'search_titles'
        ? Promise.resolve({ data: [series], error: null })
        : Promise.resolve({ data: [], error: null }),
    );
    // Page 1 holds a series and no films; page 2 has one.
    mockSearchProvider.mockImplementation(
      (_query: string, _limit: number, pageNumber: number) =>
        Promise.resolve(
          pageNumber === 1
            ? {
                titles: [remote('p1-show', 'Breaking Point', 'series')],
                people: [],
                page: 1,
                totalPages: 2,
              }
            : {
                titles: [remote('p2-film', 'Breaking Away')],
                people: [],
                page: 2,
                totalPages: 2,
              },
        ),
    );
    const view = await search('breaking');
    await settle();
    await waitFor(() => expect(view.getByLabelText(SERIES_ROW)).toBeTruthy());

    await fireEvent.press(view.getByRole('button', { name: 'Movies' }));
    await waitFor(() => expect(view.getByText('Nothing in this filter')).toBeTruthy());

    await fireEvent.press(view.getByText('Search further'));

    await waitFor(() => expect(view.getByLabelText('Breaking Away, 2012')).toBeTruthy());
  });
});

// ---------------------------------------------------------------------------

/**
 * **All is grouped, and every See all is a chip** (founder, 2026-09-14): Movies, TV, Cast and
 * Users previews; See all selects that chip with the query kept; a list that becomes a
 * different list starts at its top, and one that only grows does not move.
 */
describe('the grouped All page', () => {
  const settle = async () => {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 1000));
    });
  };

  const remote = (id: string, name: string, kind: 'movie' | 'series' = 'movie') => ({
    id,
    kind,
    title: name,
    release_date: '2012-01-01',
    poster_path: null,
    provenance: 'tmdb',
    genres: [],
    runtime_minutes: 120,
  });

  const films = (count: number) =>
    Array.from({ length: count }, (_, index) =>
      remote(`f${index}`, `Breaking Film ${index + 1}`),
    );

  const lastKey = () => mockListKeys.at(-1);

  it('offers See all on a section whose chip holds more, and it selects that chip with the query kept', async () => {
    mockSearchProvider.mockResolvedValue({
      titles: films(5),
      people: [],
      page: 1,
      totalPages: 1,
    });
    const view = await search('breaking');
    await settle();
    await waitFor(() => expect(view.getByLabelText('See all movies')).toBeTruthy());
    // TV has one series and no further page: no See all where there is nothing more.
    expect(view.getByLabelText('TV')).toBeTruthy();
    expect(view.queryByLabelText('See all TV')).toBeNull();
    // Three films in the preview, the local one first, not all six.
    expect(view.getByLabelText(FILM_ROW)).toBeTruthy();
    expect(view.queryByLabelText('Breaking Film 2, 2012')).toBeTruthy();
    expect(view.queryByLabelText('Breaking Film 3, 2012')).toBeNull();

    await fireEvent.press(view.getByLabelText('See all movies'));

    await waitFor(() =>
      expect(
        view.getByRole('button', { name: 'Movies' }).props.accessibilityState,
      ).toMatchObject({
        selected: true,
      }),
    );
    expect(view.getByLabelText('Search').props.value).toBe('breaking');
    await waitFor(() => expect(view.getByLabelText('Breaking Film 5, 2012')).toBeTruthy());
    expect(view.queryByLabelText('Movies')).toBeNull();
    expect(view.queryByLabelText(SERIES_ROW)).toBeNull();
    // The Movies list is a different dataset, so it starts at its top.
    expect(lastKey()).toBe('movies|breaking');
  });

  it('See all on TV selects TV', async () => {
    mockSearchProvider.mockResolvedValue({
      titles: [
        remote('s1', 'Breaking Point', 'series'),
        remote('s2', 'Breaking In', 'series'),
        remote('s3', 'Breaking Ground', 'series'),
      ],
      people: [],
      page: 1,
      totalPages: 1,
    });
    const view = await search('breaking');
    await settle();
    await waitFor(() => expect(view.getByLabelText('See all TV')).toBeTruthy());

    await fireEvent.press(view.getByLabelText('See all TV'));

    await waitFor(() =>
      expect(view.getByRole('button', { name: 'TV' }).props.accessibilityState).toMatchObject({
        selected: true,
      }),
    );
    expect(view.queryByLabelText(FILM_ROW)).toBeNull();
    expect(lastKey()).toBe('tv|breaking');
  });

  it('starts a switched chip and a new query at the top, and gives the list its ref', async () => {
    const view = await search('breaking');
    await settle();
    await waitFor(() => expect(view.getByLabelText(FILM_ROW)).toBeTruthy());
    // The list the key is for is really mounted and really scrollable.
    expect(
      typeof (mockListRefs.at(-1)?.current as { scrollToOffset?: unknown } | null)
        ?.scrollToOffset,
    ).toBe('function');

    await fireEvent.press(view.getByRole('button', { name: 'TV' }));
    await fireEvent.changeText(view.getByLabelText('Search'), 'Breaking  Bad');
    await settle();
    // Only case and spacing: the same search, so not a new list.
    await fireEvent.changeText(view.getByLabelText('Search'), 'breaking bad');
    await settle();

    expect(listKeyChanges().slice(-3)).toEqual([
      'all|breaking',
      'tv|breaking',
      'tv|breaking bad',
    ]);
  });

  it('does not move the list when a further page is appended to it', async () => {
    mockSearchProvider.mockImplementation(
      (_query: string, _limit: number, pageNumber: number) =>
        Promise.resolve(
          pageNumber === 1
            ? { titles: [remote('p1-a', 'Breaking Point')], people: [], page: 1, totalPages: 2 }
            : { titles: [remote('p2-a', 'Breaking Away')], people: [], page: 2, totalPages: 2 },
        ),
    );
    const view = await search('breaking');
    await settle();
    await fireEvent.press(view.getByRole('button', { name: 'Movies' }));
    await waitFor(() => expect(view.getByLabelText('Show more results')).toBeTruthy());
    const before = listKeyChanges();

    await fireEvent.press(view.getByLabelText('Show more results'));
    await waitFor(() => expect(view.getByLabelText('Breaking Away, 2012')).toBeTruthy());

    expect(listKeyChanges()).toEqual(before);
    expect(before.at(-1)).toBe('movies|breaking');
  });

  it('holds a Users section that answered first until the provider titles have landed', async () => {
    // Independent review: accounts answer at once, TMDB a second later. A Users section drawn
    // in between would be pushed down under a reader's thumb by the title sections.
    let releaseProvider: (value: unknown) => void = () => {};
    mockSearchProvider.mockImplementation(
      () =>
        new Promise((resolve) => {
          releaseProvider = resolve;
        }),
    );
    mockRpc.mockImplementation((fn: string) => {
      if (fn === 'search_titles') return Promise.resolve({ data: [], error: null });
      if (fn === 'search_users') {
        return Promise.resolve({
          data: [
            {
              id: 'u-b',
              username: 'breaking',
              display_name: 'Breaking News',
              avatar_path: null,
              visibility: 'public',
            },
          ],
          error: null,
        });
      }
      return Promise.resolve({ data: [], error: null });
    });
    const view = await search('breaking');
    await settle();
    await waitFor(() => expect(mockSearchProvider).toHaveBeenCalled());

    // The accounts are in hand, the titles are not: no Users section yet.
    expect(view.queryByLabelText('Breaking News, @breaking')).toBeNull();

    await act(async () => {
      releaseProvider({
        titles: [remote('p1', 'Breaking Point')],
        people: [],
        page: 1,
        totalPages: 1,
      });
    });

    await waitFor(() => expect(view.getByLabelText('Breaking News, @breaking')).toBeTruthy());
    expect(view.getByLabelText('Breaking Point, 2012')).toBeTruthy();
  });

  it('gives the Cast list its scroll reset too', async () => {
    mockSearchCast.mockResolvedValue([
      { id: 6193, name: 'Leonardo DiCaprio', profilePath: null, knownFor: [], popularity: 8.2 },
    ]);
    const view = await search('leo');
    await waitFor(() => expect(view.getByRole('button', { name: 'Cast' })).toBeTruthy());
    await fireEvent.press(view.getByRole('button', { name: 'Cast' }));
    await settle();
    await waitFor(() => expect(view.getByLabelText(/^Leonardo DiCaprio/)).toBeTruthy());

    expect(lastKey()).toBe('cast|leo');
    expect(
      typeof (mockListRefs.at(-1)?.current as { scrollToOffset?: unknown } | null)
        ?.scrollToOffset,
    ).toBe('function');
  });

  it('still leads Movies with the exact title, and lists it once', async () => {
    mockRpc.mockImplementation((fn: string) =>
      fn === 'search_titles'
        ? Promise.resolve({
            data: [
              { ...film, id: 'darko', title: 'Donnie Darko' },
              { ...film, id: 'lookup', title: "Don't Look Up" },
            ],
            error: null,
          })
        : Promise.resolve({ data: [], error: null }),
    );
    mockSearchProvider.mockResolvedValue({
      titles: [remote('lookup', "Don't Look Up"), remote('don-2006', 'Don')],
      people: [],
      page: 1,
      totalPages: 3,
    });
    const view = await search('don');
    await settle();

    await waitFor(() =>
      expect(order(view, /^(Movies|Don, 2012|Donnie Darko|Don't Look Up)/).slice(0, 2)).toEqual(
        ['Movies', 'Don, 2012'],
      ),
    );
    expect(view.getAllByLabelText(/^Don't Look Up/)).toHaveLength(1);
  });

  /** Render order of labelled nodes. */
  const order = (view: Awaited<ReturnType<typeof search>>, pattern: RegExp) =>
    view.getAllByLabelText(pattern).map((node) => node.props.accessibilityLabel as string);
});

// ---------------------------------------------------------------------------

/**
 * **Cast search** (founder, 2026-09-13): search an actor, open them, browse what they
 * have been in.
 *
 * The rules: Cast is its own list of performers from TMDB; a row carries a portrait, a
 * name and what they are known for; opening one goes to the person page by TMDB id; and
 * nothing is spent on it unless the Cast chip is chosen — nor on a title search that no
 * row under Cast or Users could draw.
 */
describe('Cast search', () => {
  const settle = async () => {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 1000));
    });
  };

  const leo = {
    id: 6193,
    name: 'Leonardo DiCaprio',
    profilePath: '/leo.jpg',
    knownFor: ['Inception', 'Titanic', 'The Revenant'],
    popularity: 7.8,
  };

  const chooseCast = async (term: string) => {
    const view = await search(term);
    await waitFor(() => expect(view.getByText('Cast')).toBeTruthy());
    await fireEvent.press(view.getByText('Cast'));
    return view;
  };

  it('lists performers with what they are known for, and opens their filmography', async () => {
    mockSearchCast.mockResolvedValue([leo]);
    const view = await chooseCast('leonardo dicaprio');
    await settle();

    const row = await waitFor(() =>
      view.getByLabelText('Leonardo DiCaprio, known for Inception, Titanic, The Revenant'),
    );
    expect(view.getByText('Inception · Titanic · The Revenant')).toBeTruthy();
    // Performers only: the title rows the same query found locally are not in this list.
    expect(view.queryByLabelText(FILM_ROW)).toBeNull();

    await fireEvent.press(row);
    expect(mockPush).toHaveBeenCalledWith('/person/6193');
    // The name and portrait this row drew, for the person page to show while it loads.
    expect(personPreview('6193')).toEqual({
      name: 'Leonardo DiCaprio',
      profilePath: '/leo.jpg',
    });
  });

  it('sends one normalised query, however it was capitalised or spaced', async () => {
    const view = await chooseCast('Leonardo  DiCaprio ');
    await settle();

    await waitFor(() => expect(mockSearchCast).toHaveBeenCalled());
    await waitFor(() => expect(view.getByText('Nobody in the cast by that name')).toBeTruthy());
    expect(mockSearchCast.mock.calls.map(([query]) => query)).toEqual(['leonardo dicaprio']);
  });

  it('spends nothing on Cast unless the Cast chip is chosen', async () => {
    const view = await search('leonardo');
    await waitFor(() => expect(view.getByLabelText(FILM_ROW)).toBeTruthy());
    await settle();

    expect(mockSearchCast).not.toHaveBeenCalled();
  });

  /**
   * **Under All, the performers a query plainly means are a Cast section** (founder,
   * 2026-09-13), built from the performers the title search's own provider answer named,
   * so it costs no request of its own.
   */
  const LEO_ROW = 'Leonardo DiCaprio, known for Inception, Titanic, The Revenant';
  const castOrder = (view: Awaited<ReturnType<typeof search>>) =>
    view
      .getAllByLabelText(
        /^(Movies|TV|Cast|Leonardo DiCaprio, known for|Inception, 2010|Breaking Bad, 2008)/,
      )
      .map((node) => node.props.accessibilityLabel as string);
  /** A performer TMDB also returned whom the All gate leaves off the preview. */
  const namesake = {
    id: 42,
    name: 'Leonardo Nam',
    profilePath: null,
    knownFor: [],
    popularity: null,
  };

  it('shows a performer’s whole name as a Cast section on the first screen, at no extra request', async () => {
    mockSearchProvider.mockResolvedValue({ titles: [], people: [leo] });
    const view = await search('leonardo dicaprio');
    await settle();

    await waitFor(() => expect(view.getByLabelText(LEO_ROW)).toBeTruthy());
    // Below the title sections, never inserted above rows already drawn.
    expect(castOrder(view)).toEqual(['Movies', FILM_ROW, 'TV', SERIES_ROW, 'Cast', LEO_ROW]);
    expect(view.getByLabelText('Cast').props.accessibilityRole).toBe('header');
    expect(mockSearchCast).not.toHaveBeenCalled();
  });

  it('shows a partial performer match as a Cast section after the title sections', async () => {
    mockSearchProvider.mockResolvedValue({ titles: [], people: [leo] });
    const view = await search('leo');
    await settle();

    await waitFor(() => expect(view.getByLabelText(LEO_ROW)).toBeTruthy());
    expect(castOrder(view)).toEqual(['Movies', FILM_ROW, 'TV', SERIES_ROW, 'Cast', LEO_ROW]);
    // One performer, and nobody else TMDB named: nothing more for See all to open.
    expect(view.queryByLabelText('See all cast')).toBeNull();
  });

  it('leaves a weak performer match off All entirely', async () => {
    mockSearchProvider.mockResolvedValue({
      titles: [],
      people: [{ id: 1, name: 'Aggy Dune', profilePath: null, knownFor: [], popularity: 0.4 }],
    });
    const view = await search('dune');
    await settle();
    // The provider did answer with that person, so an absent section is the gate's doing.
    await waitFor(() => expect(mockSearchProvider).toHaveBeenCalledWith('dune', 20, 1));
    await waitFor(() => expect(view.getByLabelText(FILM_ROW)).toBeTruthy());

    expect(view.queryByLabelText('Cast')).toBeNull();
    expect(view.queryByLabelText(/^Aggy Dune/)).toBeNull();
  });

  it('opens a performer from All on their filmography', async () => {
    mockSearchProvider.mockResolvedValue({ titles: [], people: [leo] });
    const view = await search('leonardo dicaprio');
    await settle();
    const row = await waitFor(() => view.getByLabelText(LEO_ROW));

    await fireEvent.press(row);

    expect(mockPush).toHaveBeenCalledWith('/person/6193');
  });

  it('See all on the Cast section selects Cast', async () => {
    mockSearchProvider.mockResolvedValue({ titles: [], people: [leo, namesake] });
    mockSearchCast.mockResolvedValue([leo]);
    const view = await search('leonardo dicaprio');
    await settle();
    await waitFor(() => expect(view.getByLabelText('See all cast')).toBeTruthy());

    await fireEvent.press(view.getByLabelText('See all cast'));
    await settle();

    expect(view.getByRole('button', { name: 'Cast' }).props.accessibilityState).toMatchObject({
      selected: true,
    });
    await waitFor(() => expect(mockSearchCast).toHaveBeenCalledWith('leonardo dicaprio'));
    // The Cast chip's own list, not the section: no Titles header, no title rows.
    expect(view.queryByLabelText('Titles')).toBeNull();
    expect(view.queryByLabelText(FILM_ROW)).toBeNull();
  });

  it('names each See all for what it opens when Cast and Users are both on the page', async () => {
    mockSearchProvider.mockResolvedValue({ titles: [], people: [leo, namesake] });
    mockRpc.mockImplementation((fn: string) => {
      if (fn === 'search_titles') return Promise.resolve({ data: [series, film], error: null });
      if (fn === 'search_users') {
        return Promise.resolve({
          data: [
            {
              id: 'u-leo',
              username: 'leonardo',
              display_name: 'Leo Fan',
              avatar_path: null,
              visibility: 'public',
            },
            // Returned by the server, left off the preview by the account gate.
            {
              id: 'u-other',
              username: 'bernardo',
              display_name: 'Bernardo',
              avatar_path: null,
              visibility: 'public',
            },
          ],
          error: null,
        });
      }
      return Promise.resolve({ data: [], error: null });
    });
    const view = await search('leonardo');
    await settle();

    await waitFor(() => expect(view.getByLabelText('See all cast')).toBeTruthy());
    expect(view.getByLabelText('See all users')).toBeTruthy();
  });

  it('draws no sections under Movies, which is titles only', async () => {
    mockSearchProvider.mockResolvedValue({ titles: [], people: [leo] });
    const view = await search('leonardo dicaprio');
    await settle();
    await waitFor(() => expect(view.getByLabelText(LEO_ROW)).toBeTruthy());

    await fireEvent.press(view.getByRole('button', { name: 'Movies' }));

    await waitFor(() => expect(view.queryByLabelText(LEO_ROW)).toBeNull());
    expect(view.queryByLabelText('Cast')).toBeNull();
    expect(view.getByLabelText(FILM_ROW)).toBeTruthy();
  });

  it('spends no title provider request while narrowed to Cast or Users', async () => {
    const view = await search('le');
    await waitFor(() => expect(view.getByText('Users')).toBeTruthy());
    await fireEvent.press(view.getByRole('button', { name: 'Users' }));
    await fireEvent.changeText(view.getByLabelText('Search'), 'leonardo');
    await settle();

    await fireEvent.press(view.getByText('Cast'));
    await fireEvent.changeText(view.getByLabelText('Search'), 'kate winslet');
    await settle();

    const asked = mockSearchProvider.mock.calls.map(([query]) => query);
    expect(asked).not.toContain('leonardo');
    expect(asked).not.toContain('kate winslet');
    // …and Cast, which is chosen, did ask.
    expect(mockSearchCast).toHaveBeenCalledWith('kate winslet');
  });

  it('says when Cast search comes back once the hour is spent', async () => {
    const AdapterError = jest.requireMock('@/lib/tmdb-adapter').AdapterError;
    mockSearchCast.mockRejectedValue(new AdapterError('BG429', 'too many'));
    const view = await chooseCast('leonardo');
    await settle();

    await waitFor(() => expect(view.getByText('Too many searches')).toBeTruthy());
    expect(
      view.getByText(
        /^Cast search is back at .+\. Titles in your catalogue still show under All\.$/,
      ),
    ).toBeTruthy();
    // A person may still ask: the device cannot know about another account's hour.
    expect(view.getByText('Try again')).toBeTruthy();
  });

  it('holds every provider search once the server has refused this hour', async () => {
    // One budget: a refusal on Cast is a refusal for the title search too, so neither
    // asks again before the hour turns — each such request is guaranteed to be refused.
    const AdapterError = jest.requireMock('@/lib/tmdb-adapter').AdapterError;
    mockSearchCast.mockRejectedValue(new AdapterError('BG429', 'too many'));
    const view = await chooseCast('leonardo');
    await settle();
    await waitFor(() => expect(view.getByText('Too many searches')).toBeTruthy());

    await fireEvent.press(view.getByText('All'));
    await fireEvent.changeText(view.getByLabelText('Search'), 'inception');
    await settle();

    expect(mockSearchProvider.mock.calls.map(([query]) => query)).not.toContain('inception');
    // Local titles still show, and the list says why it is only those.
    await waitFor(() => expect(view.getByLabelText(FILM_ROW)).toBeTruthy());
    expect(view.getByText(/^Too many searches to look wider just now\./)).toBeTruthy();
  });

  it('offers a retry when the Cast search fails for any other reason', async () => {
    const AdapterError = jest.requireMock('@/lib/tmdb-adapter').AdapterError;
    mockSearchCast.mockRejectedValueOnce(new AdapterError('BG502', 'upstream'));
    const view = await chooseCast('leonardo');
    await settle();

    await waitFor(() => expect(view.getByText('Could not search cast')).toBeTruthy());
    mockSearchCast.mockResolvedValue([leo]);
    await fireEvent.press(view.getByText('Try again'));

    await waitFor(() => expect(view.getByText('Leonardo DiCaprio')).toBeTruthy());
  });
});

// ---------------------------------------------------------------------------

/**
 * **The poster beside a title result** (founder, 2026-08-28 §1).
 *
 * This was already how Search drew a title row — `TitleRow` has carried a `Poster`
 * since it was written, and the screen passes `posterUri(result.poster_path)` — so §1
 * required no change to the app. It required *this*, because "already correct" is only
 * worth anything if it stays that way, and nothing in the suite would have noticed the
 * artwork column being dropped in a future density pass.
 *
 * The two states both matter: the list stays a compact list either way, so a title with
 * no artwork must not become a shorter row than the one above it.
 */
describe('artwork on a title result', () => {
  /**
   * How many loaded images the row holds, optionally of one exact URL.
   *
   * Walked from the row rather than queried, for the reason the toggle test in
   * `FeedMode` walks too: the claim is structural — is the artwork *inside this row* —
   * and a screen-wide query would be satisfied by a poster belonging to the row above.
   */
  const posterIn = (
    row: { queryAll: (fn: (node: { props: Record<string, unknown> }) => boolean) => unknown[] },
    uri: string | null,
  ) =>
    row.queryAll((node) => {
      // `expo-image` normalises `source` to an array before it reaches the native view.
      const [source] = (node.props.source as { uri?: string }[] | undefined) ?? [];
      return Boolean(source?.uri) && (uri === null || source?.uri === uri);
    }).length;

  it('shows the catalogue poster beside the title and its metadata', async () => {
    const view = await search('breaking');
    const row = await view.findByLabelText(SERIES_ROW);

    // TMDB's row bucket, built by `posterUri` — the size is a display decision and the
    // stored value is a path, so asserting the whole URL is asserting that seam too.
    expect(posterIn(row, 'https://image.tmdb.org/t/p/w342/bb.jpg')).toBe(1);
    // And the hierarchy the poster sits beside is untouched.
    // The new layout moves the year onto the metadata line (BI3): said once, not twice.
    if (HONEY) {
      expect(view.getByText('Breaking Bad')).toBeTruthy();
      expect(view.getByText(/^2008 · Series/)).toBeTruthy();
      expect(view.queryByText('Breaking Bad (2008)')).toBeNull();
      expect(String(row.props.accessibilityLabel).match(/2008/g)).toHaveLength(1);
    } else {
      expect(view.getByText('Breaking Bad (2008)')).toBeTruthy();
    }
  });

  (HONEY ? it : it.skip)('sets a film\u2019s year on its metadata line, spoken once (BI3)', async () => {
    const view = await search('incep');
    const row = await view.findByLabelText(FILM_ROW);
    expect(within(row).getByText('Inception')).toBeTruthy();
    expect(within(row).getByText(/^2010 · /)).toBeTruthy();
    expect(view.queryByText('Inception (2010)')).toBeNull();
    expect(String(row.props.accessibilityLabel).match(/2010/g)).toHaveLength(1);
  });

  it('falls back to the neutral artwork for a title with none', async () => {
    // `film` carries `poster_path: null`, which is most of the seed catalogue.
    const view = await search('inception');
    const row = await view.findByLabelText(FILM_ROW);

    expect(posterIn(row, null)).toBe(0);
    // The designed placeholder rather than a gap: the title's initials, which for a
    // one-word title is one letter.
    expect(within(row).getByText('I')).toBeTruthy();
  });

  it('keeps the row action beside the artwork', async () => {
    // A poster column that pushed the + off the row would be the founder's "preserve
    // existing row actions" going wrong quietly.
    const view = await search('inception');
    await view.findByLabelText(FILM_ROW);
    expect(view.getByLabelText('Log Inception')).toBeTruthy();
  });
});

const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
beforeEach(() => alertSpy.mockClear());

/**
 * **Search is a capture surface** (founder, 2026-09-06).
 *
 * The job is somebody seeing a film named on Instagram, opening bingd., searching it,
 * saving it and leaving. That was Search → title detail → find the bookmark → back out.
 *
 * What these tests are mostly about is that the quick action is **the canonical path and
 * not a Search-shaped copy of it**: the same `set_watchlist` RPC with the same argument
 * shape, so the server writes the same row and the same `watchlist_added` feed event it
 * would have written from the Feed, For You or the title page. A save from Search is a
 * save.
 */
describe('saving from a search result', () => {
  const bookmark = (title: string) => `Add ${title} to Watchlist`;
  const saved = (title: string) => `Remove ${title} from Watchlist`;

  it('offers the bookmark beside the existing + on a film', async () => {
    const view = await search('inception');

    await waitFor(() => expect(view.getByLabelText(FILM_ROW)).toBeTruthy());
    expect(view.getByLabelText(bookmark('Inception'))).toBeTruthy();
    // The action that was already there, in the place it was already in.
    expect(view.getByLabelText('Log Inception')).toBeTruthy();
  });

  it('offers it on a series too, which is a real watchlist target', async () => {
    // A series cannot be *logged* — the season is the rankable unit — but it can be
    // saved, and `20260906000100` is the invariant that takes it off again when the last
    // released season is watched. Withholding the bookmark here would be a Search-only
    // product rule.
    const view = await search('breaking');

    await waitFor(() => expect(view.getByLabelText(SERIES_ROW)).toBeTruthy());
    expect(view.getByLabelText(bookmark('Breaking Bad'))).toBeTruthy();
  });

  it('offers nothing of the sort on a person', async () => {
    // People rows are their own branch of the list and carry Follow, not a bookmark.
    // A person is not a watchlist target under any product rule, so the control must not
    // be reachable by any label on that row.
    const view = await search('inception');

    await waitFor(() => expect(view.getByLabelText(FILM_ROW)).toBeTruthy());
    const bookmarks = view.queryAllByLabelText(/to Watchlist$/);
    // One per title result and not one more.
    expect(bookmarks).toHaveLength(2);
  });

  it('adds through the canonical RPC, with the canonical arguments', async () => {
    const view = await search('inception');

    await waitFor(() => expect(view.getByLabelText(bookmark('Inception'))).toBeTruthy());
    await fireEvent.press(view.getByLabelText(bookmark('Inception')));

    await waitFor(() => expect(callsTo('set_watchlist')).toHaveLength(1));
    // Exactly the call the Feed makes. `p_present: true`, a fresh operation id, and no
    // Search-specific argument — which is what makes the feed event and every downstream
    // consequence identical.
    expect(callsTo('set_watchlist')[0]![1]).toEqual({
      p_operation_id: expect.any(String),
      p_media_item_id: 'film-1',
      p_present: true,
    });
  });

  it('shows the saved treatment once it is on the list', async () => {
    tableRows.watchlist = [{ user_id: 'user-1', media_item_id: 'film-1', created_at: 'now' }];
    const view = await search('inception');

    await waitFor(() => expect(view.getByLabelText(saved('Inception'))).toBeTruthy());
    expect(view.getByLabelText(saved('Inception')).props.accessibilityState.selected).toBe(
      true,
    );
    expect(view.queryByLabelText(bookmark('Inception'))).toBeNull();
  });

  it('removes when it is already saved', async () => {
    tableRows.watchlist = [{ user_id: 'user-1', media_item_id: 'film-1', created_at: 'now' }];
    const view = await search('inception');

    await waitFor(() => expect(view.getByLabelText(saved('Inception'))).toBeTruthy());
    await fireEvent.press(view.getByLabelText(saved('Inception')));

    await waitFor(() => expect(callsTo('set_watchlist')).toHaveLength(1));
    expect(callsTo('set_watchlist')[0]![1]).toMatchObject({ p_present: false });
  });

  it('spends one operation id on one intent, however many times it is tapped', async () => {
    // Two ids for one tap-and-tap-again is two rows the server has to reconcile.
    //
    /**
     * Held open, so the second tap lands while the first is still going.
     *
     * Three un-awaited `fireEvent.press` calls would be the sharper test — one tick, no
     * re-render, which is the case only the synchronous ref in `toggleWatchlist` can
     * refuse — and it is not available here: overlapping `act()` scopes damage the *next*
     * test in the file as a confusing "unable to find", which is the trap
     * `ReactionControl.test` already records. So this asserts the guard the reader can
     * actually see, and the ref stands behind it for the tick the renderer will not
     * reproduce.
     */
    let settle: (value: unknown) => void = () => {};
    mockRpc.mockImplementation((fn: string) =>
      fn === 'search_titles'
        ? Promise.resolve({ data: [series, film], error: null })
        : fn === 'set_watchlist'
          ? new Promise((resolve) => (settle = resolve))
          : Promise.resolve({ data: { status: 'ok' }, error: null }),
    );

    const view = await search('inception');
    await waitFor(() => expect(view.getByLabelText(bookmark('Inception'))).toBeTruthy());
    await fireEvent.press(view.getByLabelText(bookmark('Inception')));

    // In flight: one call, and the control says so rather than accepting another.
    expect(callsTo('set_watchlist')).toHaveLength(1);
    const control = view.getByLabelText(bookmark('Inception'));
    expect(control.props.accessibilityState.disabled).toBe(true);

    await fireEvent.press(control);
    expect(callsTo('set_watchlist')).toHaveLength(1);

    // Settled and drained inside the test, so the handler's tail cannot resume during
    // the next one.
    settle({ data: { status: 'ok' }, error: null });
    await waitFor(() =>
      expect(view.getByLabelText(bookmark('Inception')).props.accessibilityState.disabled).toBe(
        false,
      ),
    );
    expect(callsTo('set_watchlist')).toHaveLength(1);
  });

  it('says so rather than pretending, when the write is refused', async () => {
    mockRpc.mockImplementation((fn: string) =>
      fn === 'search_titles'
        ? Promise.resolve({ data: [series, film], error: null })
        : fn === 'set_watchlist'
          ? Promise.resolve({ data: null, error: { message: 'nope', code: 'P0001' } })
          : Promise.resolve({ data: { status: 'ok' }, error: null }),
    );

    const view = await search('inception');
    await waitFor(() => expect(view.getByLabelText(bookmark('Inception'))).toBeTruthy());
    await fireEvent.press(view.getByLabelText(bookmark('Inception')));

    await waitFor(() => expect(alertSpy).toHaveBeenCalled());
    expect(alertSpy.mock.calls[0]![0]).toBe('Could not update watchlist');
    // And the row does not lie about the outcome.
    expect(view.getByLabelText(bookmark('Inception'))).toBeTruthy();
  });

  it('saves without ranking, logging, recommending or leaving the screen', async () => {
    // The bookmark is one write and nothing else. Each of these would be a different
    // product act arriving under a control that does not name it.
    const view = await search('inception');

    await waitFor(() => expect(view.getByLabelText(bookmark('Inception'))).toBeTruthy());
    await fireEvent.press(view.getByLabelText(bookmark('Inception')));
    await waitFor(() => expect(callsTo('set_watchlist')).toHaveLength(1));

    expect(callsTo('rank_start')).toHaveLength(0);
    expect(callsTo('log_watched')).toHaveLength(0);
    expect(callsTo('log_title')).toHaveLength(0);
    expect(callsTo('recommend')).toHaveLength(0);
    // No navigation, and no log sheet: the reader saves and carries on searching.
    expect(mockPush).not.toHaveBeenCalled();
    expect(view.queryByLabelText('How was it?')).toBeNull();
  });

  it('does not open the title underneath it', async () => {
    // Both controls live in `trailing`, outside the row's own press target. A bookmark
    // that also navigated would be the opposite of a quick capture.
    const view = await search('inception');

    await waitFor(() => expect(view.getByLabelText(bookmark('Inception'))).toBeTruthy());
    await fireEvent.press(view.getByLabelText(bookmark('Inception')));

    expect(mockPush).not.toHaveBeenCalled();
  });

  it('leaves the + doing exactly what it did', async () => {
    const view = await search('inception');

    await waitFor(() => expect(view.getByLabelText('Log Inception')).toBeTruthy());
    await fireEvent.press(view.getByLabelText('Log Inception'));

    await waitFor(() => expect(view.getByLabelText('How was it?')).toBeTruthy());
    expect(callsTo('set_watchlist')).toHaveLength(0);
  });

  it('leaves the row itself opening the title', async () => {
    const view = await search('inception');

    await waitFor(() => expect(view.getByLabelText(FILM_ROW)).toBeTruthy());
    await fireEvent.press(view.getByLabelText(FILM_ROW));

    expect(mockPush).toHaveBeenCalledWith('/title/film-1');
    expect(callsTo('set_watchlist')).toHaveLength(0);
  });

  it('keeps both controls independently reachable on a long title', async () => {
    // A two-line title is the layout case: the row grows with its text and the actions
    // stay a row of two, each with its own label and its own target.
    const long = 'The Assassination of Jesse James by the Coward Robert Ford';
    mockRpc.mockImplementation((fn: string) =>
      fn === 'search_titles'
        ? Promise.resolve({
            data: [{ ...film, id: 'film-2', title: long }],
            error: null,
          })
        : Promise.resolve({ data: { status: 'ok' }, error: null }),
    );
    tableRows.media_items = [
      { id: 'film-2', genres: ['Drama'], runtime_minutes: 160, kind: 'movie' },
    ];

    const view = await search('jesse');

    await waitFor(() => expect(view.getByLabelText(bookmark(long))).toBeTruthy());
    expect(view.getByLabelText(`Log ${long}`)).toBeTruthy();

    await fireEvent.press(view.getByLabelText(bookmark(long)));
    await waitFor(() => expect(callsTo('set_watchlist')).toHaveLength(1));
    expect(callsTo('set_watchlist')[0]![1]).toMatchObject({ p_media_item_id: 'film-2' });
  });
});

/**
 * **Ranking state first, Watchlist second** (founder, 2026-09-06).
 *
 * The founder's own use case is what settled the order: see a title recommended
 * somewhere else, search bingd., act, leave. Ranking is what the app is for, so the
 * ranking control leads — and it is not a generic `+`. A row that showed a bare plus over
 * a title the reader has already rated 9.0 was throwing away the single most useful thing
 * bingd. knows about them.
 *
 * Three leading states, each honest about what pressing it does, and all three opening
 * the **same** `LogSheet` every other entry point opens. There is no Search-specific
 * ranking path: the sheet already knows how to reopen a ranked title for a rebucket or a
 * rerank, and a second route into ranking is how two flows come to disagree.
 */
describe('the leading action is the reader’s own ranking state', () => {
  /** A film this reader has ranked. `rankings` is what turns logged into ranked. */
  const rankedFilm = () => {
    tableRows.user_media = [{ user_id: 'user-1', media_item_id: 'film-1', bucket: 'loved' }];
    tableRows.rankings = [
      {
        user_id: 'user-1',
        media_item_id: 'film-1',
        bucket: 'loved',
        position: 1,
        category: 'movies',
      },
    ];
  };

  it('shows the personal score on a ranked movie', async () => {
    rankedFilm();
    const view = await search('inception');

    // One title in a one-title band is the top of it: 10.0.
    await waitFor(() => expect(view.getByLabelText(/^10\.0 out of 10/)).toBeTruthy());
  });

  it('opens the canonical log sheet when the score is pressed, not a search-only rerank', async () => {
    rankedFilm();
    const view = await search('inception');

    await waitFor(() => expect(view.getByLabelText(/^10\.0 out of 10/)).toBeTruthy());
    await fireEvent.press(view.getByLabelText(/^10\.0 out of 10/));

    // The same sheet `+` opens, which is the sheet that knows about rebucket and rerank.
    await waitFor(() => expect(view.getByLabelText('How was it?')).toBeTruthy());
  });

  /**
   * **Binary on the row, three states underneath** (founder, final UI simplification
   * 2026-09-21). A title watched or imported and never ranked, and a ranking left
   * unfinished, draw the same `+` as a title never touched — no dashed ring, no Finish.
   * What differs is the tap: the ordinary log sheet, or straight back into the session.
   */
  it('draws the ordinary + for a title watched or imported and never ranked, and logs it', async () => {
    tableRows.user_media = [{ user_id: 'user-1', media_item_id: 'film-1', bucket: null }];
    tableRows.rankings = [];
    const view = await search('inception');

    await waitFor(() => expect(view.getByLabelText('Log Inception')).toBeTruthy());
    expect(view.queryByLabelText('Not ranked. Rank this title.')).toBeNull();
    expect(view.queryByLabelText(/Finish ranking/)).toBeNull();

    await fireEvent.press(view.getByLabelText('Log Inception'));
    await waitFor(() => expect(view.getByLabelText('How was it?')).toBeTruthy());
    expect(mockRpc.mock.calls.filter(([fn]) => fn === 'rank_start')).toHaveLength(0);
  });

  it('draws the same + for an unfinished ranking, and resumes it instead of asking again', async () => {
    tableRows.user_media = [{ user_id: 'user-1', media_item_id: 'film-1', bucket: 'fine' }];
    tableRows.rankings = [];
    const view = await search('inception');

    await waitFor(() => expect(view.getByLabelText('Log Inception')).toBeTruthy());
    expect(view.queryByLabelText(/Finish ranking/)).toBeNull();
    expect(view.queryByLabelText('Not ranked. Rank this title.')).toBeNull();

    await fireEvent.press(view.getByLabelText('Log Inception'));
    // rank_start in the bucket already chosen — the server resumes that session, with its
    // answers, and never opens a second — and no "How was it?".
    await waitFor(() =>
      expect(mockRpc.mock.calls.filter(([fn]) => fn === 'rank_start')).toHaveLength(1),
    );
    expect(mockRpc.mock.calls.find(([fn]) => fn === 'rank_start')?.[1]).toMatchObject({
      p_media_item_id: 'film-1',
      p_bucket: 'fine',
    });
    expect(view.queryByLabelText('How was it?')).toBeNull();
  });

  it('leads an unlogged title with the ordinary log action', async () => {
    const view = await search('inception');

    await waitFor(() => expect(view.getByLabelText('Log Inception')).toBeTruthy());
    expect(view.queryByLabelText(/out of 10/)).toBeNull();
    expect(view.queryByLabelText('Not ranked. Rank this title.')).toBeNull();
  });

  it('puts the show’s own score on a ranked series, and no Rank badge', async () => {
    /**
     * A whole show is ranked in its own pool since 2026-11-14, so a ranked show reads
     * exactly as a ranked film does: its own explicit score, never one made up from its
     * seasons. No Rank badge either way: the row's control is the score or the `+`.
     */
    tableRows.user_media = [{ user_id: 'user-1', media_item_id: 'series-1', bucket: 'loved' }];
    tableRows.rankings = [
      {
        user_id: 'user-1',
        media_item_id: 'series-1',
        bucket: 'loved',
        position: 1,
        category: 'tv_shows',
      },
    ];
    const view = await search('breaking');

    await waitFor(() => expect(view.getByLabelText(SERIES_ROW)).toBeTruthy());
    await waitFor(() => expect(view.getByLabelText(/10\.0 out of 10/)).toBeTruthy());
    expect(view.queryByLabelText('Log Breaking Bad')).toBeNull();
    expect(view.queryByLabelText('Not ranked. Rank this title.')).toBeNull();
  });

  it('never scores a series from its ranked seasons', async () => {
    tableRows.rankings = [
      {
        user_id: 'user-1',
        media_item_id: 'season-2',
        bucket: 'loved',
        position: 1,
        category: 'tv_seasons',
      },
    ];
    const view = await search('breaking');

    await waitFor(() => expect(view.getByLabelText(SERIES_ROW)).toBeTruthy());
    expect(view.getByLabelText('Log Breaking Bad')).toBeTruthy();
    expect(view.queryByLabelText(/out of 10/)).toBeNull();
  });

  it('offers no watchlist or ranking control on a person', async () => {
    mockRpc.mockImplementation((fn: string) =>
      fn === 'search_users'
        ? Promise.resolve({
            data: [
              {
                user_id: 'anna-id',
                username: 'anna',
                display_name: 'Anna',
                avatar_path: null,
                visibility: 'public',
              },
            ],
            error: null,
          })
        : Promise.resolve({ data: [], error: null }),
    );
    const view = await search('anna');

    await waitFor(() => expect(view.getByText('@anna')).toBeTruthy());
    expect(view.queryByLabelText(/to Watchlist$/)).toBeNull();
    expect(view.queryByLabelText(/out of 10/)).toBeNull();
  });
});

describe('the two controls are independent', () => {
  /**
   * The compact-row contract (founder QA, 2026-09-21; TitleRowActions): a ranked title
   * shows its score circle and nothing else — no bookmark beside a title already rated.
   */
  it('shows a ranked title its score circle alone, with no Watchlist control', async () => {
    tableRows.user_media = [{ user_id: 'user-1', media_item_id: 'film-1', bucket: 'loved' }];
    tableRows.rankings = [
      {
        user_id: 'user-1',
        media_item_id: 'film-1',
        bucket: 'loved',
        position: 1,
        category: 'movies',
      },
    ];
    const view = await search('inception');

    await waitFor(() => expect(view.getByLabelText(/^10\.0 out of 10/)).toBeTruthy());
    expect(view.queryByLabelText('Add Inception to Watchlist')).toBeNull();
    expect(view.queryByLabelText('Log Inception')).toBeNull();
  });

  it('saves an unranked title to the watchlist without touching the ranking state', async () => {
    const view = await search('inception');

    await waitFor(() => expect(view.getByLabelText('Add Inception to Watchlist')).toBeTruthy());
    await fireEvent.press(view.getByLabelText('Add Inception to Watchlist'));

    await waitFor(() =>
      expect(mockRpc).toHaveBeenCalledWith('set_watchlist', expect.anything()),
    );
    expect(mockRpc).not.toHaveBeenCalledWith('rank_start', expect.anything());
  });

  it('offers the watchlist on a title that has never been ranked', async () => {
    const view = await search('inception');

    await waitFor(() => expect(view.getByLabelText('Add Inception to Watchlist')).toBeTruthy());
    expect(view.getByLabelText('Log Inception')).toBeTruthy();
  });

  it('keeps both controls reachable on a long title', async () => {
    // The row is a fixed leading badge and a fixed trailing bookmark with the name
    // between them; a name that grows must take the middle rather than push either off.
    mockRpc.mockImplementation((fn: string) =>
      fn === 'search_titles'
        ? Promise.resolve({
            data: [
              {
                ...film,
                title:
                  'The Assassination of Jesse James by the Coward Robert Ford, Extended Edition',
              },
            ],
            error: null,
          })
        : Promise.resolve({ data: { status: 'ok' }, error: null }),
    );
    const view = await search('jesse');

    await waitFor(() =>
      expect(view.getByLabelText(/^Add The Assassination of Jesse James/)).toBeTruthy(),
    );
    expect(view.getByLabelText(/^Log The Assassination of Jesse James/)).toBeTruthy();
  });
});

/**
 * **A series says what the reader has already done with it** (founder, physical Android,
 * 2026-09-07).
 *
 * The exact report: the reader had ranked *Terrace House: Aloha State* S1, Collection
 * showed the ranked season correctly, and searching the show returned a series row with
 * a bare `+` that looked like a title they had never opened. Two surfaces disagreeing
 * about the same fact, at the same moment, in the same session.
 *
 * The cause was structural rather than cosmetic: the fact is recorded against the
 * *season* and the row is about the *series*, and the logged-collection read carried the
 * parent's title but never the parent's id — so Search had no way to ask which series a
 * logged season belonged to. It carries `seriesId` now.
 *
 * What a series must still never do is show a score. Seasons are the rankable unit
 * (PRD §10), so the `+` stays — it opens the season picker, which is the right next step
 * for a reader with one season ranked and two to go.
 */
describe('a series whose seasons the reader has already watched', () => {
  /** The Terrace House shape: one series, two seasons, S1 ranked. */
  const terraceHouse = () => {
    mockRpc.mockImplementation((fn: string) =>
      fn === 'search_titles'
        ? Promise.resolve({
            data: [
              {
                id: 'series-th',
                kind: 'series',
                title: 'Terrace House: Aloha State',
                release_date: '2016-11-01',
                poster_path: null,
                provenance: 'wikidata',
              },
            ],
            error: null,
          })
        : Promise.resolve({ data: { status: 'ok' }, error: null }),
    );
    tableRows.media_items = [
      { id: 'series-th', genres: ['Reality'], runtime_minutes: null, kind: 'series' },
      {
        id: 'th-s1',
        parent_id: 'series-th',
        season_number: 1,
        title: 'Season 1',
        release_date: '2016-11-01',
        poster_path: null,
        kind: 'season',
        fetched_at: new Date().toISOString(),
      },
      {
        id: 'th-s2',
        parent_id: 'series-th',
        season_number: 2,
        title: 'Season 2',
        release_date: '2017-05-30',
        poster_path: null,
        kind: 'season',
        fetched_at: new Date().toISOString(),
      },
    ];
  };

  /** One logged season, in the shape the collection read returns it. */
  const loggedSeason = (id: string) => ({
    user_id: 'user-1',
    media_item_id: id,
    bucket: 'loved',
    watched_on: '2026-08-01',
    created_at: '2026-08-01T00:00:00Z',
    media_items: {
      title: 'Season 1',
      season_number: 1,
      release_date: '2016-11-01',
      poster_path: null,
      genres: ['Reality'],
      runtime_minutes: null,
      kind: 'season',
      parent_id: 'series-th',
    },
  });

  it('says how many of its seasons the reader has ranked', async () => {
    terraceHouse();
    tableRows.user_media = [loggedSeason('th-s1')];
    tableRows.rankings = [
      {
        user_id: 'user-1',
        media_item_id: 'th-s1',
        bucket: 'loved',
        position: 1,
        category: 'tv_seasons',
      },
    ];

    const view = await search('terrace');

    await waitFor(() =>
      expect(
        view.getByLabelText('Terrace House: Aloha State, 2016, Series · 2 seasons · 1 ranked'),
      ).toBeTruthy(),
    );
  });

  it('says watched for a season logged without a ranking', async () => {
    terraceHouse();
    tableRows.user_media = [loggedSeason('th-s1')];

    const view = await search('terrace');

    await waitFor(() =>
      expect(
        view.getByLabelText('Terrace House: Aloha State, 2016, Series · 2 seasons · 1 watched'),
      ).toBeTruthy(),
    );
  });

  it('still shows no score and no Rank badge, because a series has neither', async () => {
    terraceHouse();
    tableRows.user_media = [loggedSeason('th-s1')];
    tableRows.rankings = [
      {
        user_id: 'user-1',
        media_item_id: 'th-s1',
        bucket: 'loved',
        position: 1,
        category: 'tv_seasons',
      },
    ];

    const view = await search('terrace');

    await waitFor(() =>
      expect(view.getByLabelText(/^Terrace House: Aloha State/)).toBeTruthy(),
    );
    expect(view.queryByLabelText(/out of 10/)).toBeNull();
    expect(view.queryByLabelText('Not ranked. Rank this title.')).toBeNull();
  });

  it('keeps the + as the way into ranking the show, whatever its seasons say', async () => {
    // One season ranked, two to go: the series line says so, and the `+` ranks the show
    // itself (2026-11-14). The seasons are ranked from the show's page.
    terraceHouse();
    tableRows.user_media = [loggedSeason('th-s1')];

    const view = await search('terrace');

    await waitFor(() =>
      expect(view.getByLabelText('Log Terrace House: Aloha State')).toBeTruthy(),
    );
    await fireEvent.press(view.getByLabelText('Log Terrace House: Aloha State'));

    await waitFor(() => expect(view.getByLabelText('How was it?')).toBeTruthy());
    expect(view.queryByText('Season 2')).toBeNull();
  });

  it('says nothing extra about a series the reader has never touched', async () => {
    terraceHouse();

    const view = await search('terrace');

    await waitFor(() =>
      expect(
        view.getByLabelText('Terrace House: Aloha State, 2016, Series · 2 seasons'),
      ).toBeTruthy(),
    );
  });

  it('does not attribute one series’ seasons to another', async () => {
    // Aloha State and Tokyo are different shows with identically-named seasons. The
    // join is on the parent id for exactly this reason: titles are not identifiers.
    terraceHouse();
    tableRows.user_media = [
      {
        ...loggedSeason('tokyo-s1'),
        media_items: {
          ...loggedSeason('tokyo-s1').media_items,
          parent_id: 'series-th-tokyo',
        },
      },
    ];

    const view = await search('terrace');

    await waitFor(() =>
      expect(
        view.getByLabelText('Terrace House: Aloha State, 2016, Series · 2 seasons'),
      ).toBeTruthy(),
    );
  });

  it('leaves the watchlist control second, after the ranking state', async () => {
    /**
     * The founder's order, asserted off the tree rather than by presence: ranking leads
     * because ranking is what the app is for, and saving-for-later follows it. Presence
     * tests are what let the two swap silently, which is how the row came to read
     * bookmark-then-plus in the first place.
     */
    terraceHouse();
    tableRows.user_media = [loggedSeason('th-s1')];

    const view = await search('terrace');

    await waitFor(() =>
      expect(view.getByLabelText('Log Terrace House: Aloha State')).toBeTruthy(),
    );

    const labels: string[] = [];
    const walk = (node: unknown): void => {
      if (!node || typeof node === 'string') return;
      if (Array.isArray(node)) return void node.forEach(walk);
      const n = node as { props?: { accessibilityLabel?: string }; children?: unknown[] };
      if (n.props?.accessibilityLabel) labels.push(n.props.accessibilityLabel);
      walk(n.children ?? []);
    };
    walk(view.toJSON());

    expect(labels.indexOf('Log Terrace House: Aloha State')).toBeGreaterThanOrEqual(0);
    expect(labels.indexOf('Log Terrace House: Aloha State')).toBeLessThan(
      labels.indexOf('Add Terrace House: Aloha State to Watchlist'),
    );
  });
});

/**
 * **Re-tapping the Search tab** (founder, physical iOS 1.0.1 build 8).
 *
 * Search has no nested route — a query, a filter and a widened member list are states of
 * this one screen — so the habit that works on every other tab did nothing here. Its root
 * is an empty field with the keyboard up, which is the state the tab exists to put
 * somebody in.
 */
describe('re-tapping the Search tab', () => {
  beforeEach(() => {
    mockTabPress.length = 0;
    mockNavigation.focused = true;
  });

  it('clears the query and puts the cursor back in the field', async () => {
    const view = await search('inception');
    await waitFor(() => expect(view.getByLabelText(FILM_ROW)).toBeTruthy());

    await act(async () => pressSearchTab());

    await waitFor(() => expect(view.queryByLabelText(FILM_ROW)).toBeNull());
    expect(view.getByLabelText('Search').props.value).toBe('');
    // The cursor going back into the field is an imperative call through the ref
    // SearchField forwards, which this runner has no keyboard to observe. That the ref
    // reaches the input at all is asserted in SearchField.test.tsx.
  });

  it('changes nothing when the press arrives from another tab', async () => {
    // `tabPress` fires for this tab whether or not it was the one showing. Only the
    // already-selected case is this feature; the other is somebody navigating here, and
    // throwing their search away on arrival would be a different change.
    const view = await search('inception');
    await waitFor(() => expect(view.getByLabelText(FILM_ROW)).toBeTruthy());

    mockNavigation.focused = false;
    await act(async () => pressSearchTab());

    expect(view.getByLabelText(FILM_ROW)).toBeTruthy();
    expect(view.getByLabelText('Search').props.value).toBe('inception');
  });
});

/**
 * **The clear button answers 44 × 44 here, and the field has not moved** (A11Y-44,
 * design-system v3 A.2 #11). `SearchField`'s box is now 44pt around the 40pt field it
 * draws; this call site gives the extra 4pt back from space already around the field, so
 * the drawn field is the same distance from what is above and below it as before (flush under the header seam, `space[2]` above the filters).
 * Laid out from the rendered styles (`hit-rect.ts`).
 */
describe('the search field', () => {
  it('gives Clear a 44pt target and keeps the field where it was', async () => {
    const view = await search('dune');
    const input = view.getByLabelText('Search') as unknown as Host;
    // input → drawn field → SearchField → searchRow → the screen's column.
    let root = input;
    for (let i = 0; i < 4; i += 1) root = parentView(root);
    const site = searchFieldSite(root, input, 360);

    expect(site.clear.height).toBeGreaterThanOrEqual(44);
    expect(site.clear.width).toBeGreaterThanOrEqual(44);
    if (HONEY) {
      // §68 site v9: the find box is 48 tall, 18 under the deep masthead (no seam to
      // overlap), with 12 before the first heading's row. Measured from the header's
      // content. The centred 34-unit row has 10 units of maroon on either side.
      expect(site.row.height).toBe(48);
      expect(site.spaceAbove).toBe(20 + 10);
      expect(site.spaceBelow).toBe(12);
    } else {
      expect(site.row.height).toBe(40);
      expect(site.spaceAbove).toBe(0);
      expect(site.spaceBelow).toBe(8);
    }
    expect(site.insideParent).toBe(true);
  });
});

/**
 * **A chip reads only what it draws** (B403Q, 2026-12-18).
 *
 * Movies and TV draw titles and no members, so they never ask `search_users`; Users and
 * Cast draw no titles, so they never ask `search_titles`. Each was a round trip on every
 * settled query for a list nobody could see.
 */
describe('requests per chip', () => {
  const queried = (fn: string, term: string) =>
    callsTo(fn).filter(([, args]) => (args as { p_query?: string }).p_query === term);

  it('Movies searches titles and never members', async () => {
    const view = await search('inception');
    await waitFor(() => expect(view.getByLabelText(FILM_ROW)).toBeTruthy());
    await fireEvent.press(view.getByRole('button', { name: 'Movies' }));
    await fireEvent.changeText(view.getByLabelText('Search'), 'inceptio');

    await waitFor(() => expect(queried('search_titles', 'inceptio')).toHaveLength(1));
    // Past both debounces, so a members search would have been made by now.
    await new Promise((resolve) => setTimeout(resolve, 900));
    expect(queried('search_users', 'inceptio')).toHaveLength(0);
  });

  it('Users searches members and never the catalogue', async () => {
    const view = await search('inception');
    await waitFor(() => expect(view.getByLabelText(FILM_ROW)).toBeTruthy());
    await fireEvent.press(view.getByRole('button', { name: 'Users' }));
    await fireEvent.changeText(view.getByLabelText('Search'), 'annabel');

    await waitFor(() => expect(queried('search_users', 'annabel')).toHaveLength(1));
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(queried('search_titles', 'annabel')).toHaveLength(0);
  });

  it('Cast searches performers and neither the catalogue nor members', async () => {
    const view = await search('inception');
    await waitFor(() => expect(view.getByLabelText(FILM_ROW)).toBeTruthy());
    await fireEvent.press(view.getByRole('button', { name: 'Cast' }));
    await fireEvent.changeText(view.getByLabelText('Search'), 'zendaya');

    await waitFor(() => expect(mockSearchCast).toHaveBeenCalled(), { timeout: 2_000 });
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(queried('search_titles', 'zendaya')).toHaveLength(0);
    expect(queried('search_users', 'zendaya')).toHaveLength(0);
  });

  it('back on All, both are asked for the query on screen', async () => {
    const view = await search('inception');
    await waitFor(() => expect(view.getByLabelText(FILM_ROW)).toBeTruthy());
    await fireEvent.press(view.getByRole('button', { name: 'Users' }));
    await fireEvent.changeText(view.getByLabelText('Search'), 'inceptio');
    await waitFor(() => expect(queried('search_users', 'inceptio')).toHaveLength(1));
    await fireEvent.press(view.getByRole('button', { name: 'All' }));

    await waitFor(() => expect(queried('search_titles', 'inceptio')).toHaveLength(1));
    await waitFor(() => expect(view.getByLabelText(FILM_ROW)).toBeTruthy());
  });
});

/**
 * **What matched is said on the row, and survives the merge** (B403Q, 2026-12-18).
 *
 * The adapter marks a row it found through a typed language ("MAD Telugu") or a performer's
 * confirmed credits ("Happy Days Tamannaah"). The local pass answers first and can hold the
 * same row without the mark, and other rows besides; the marked row keeps its mark, leads,
 * and appears once.
 */
describe('matched cues on result rows', () => {
  const local = (id: string, title: string, date: string) => ({
    id,
    kind: 'movie',
    title,
    release_date: date,
    poster_path: null,
    provenance: 'tmdb',
  });
  const remote = (id: string, title: string, date: string, match?: object) => ({
    ...local(id, title, date),
    genres: [],
    runtime_minutes: null,
    ...(match ? { match } : {}),
  });
  const answer = (titles: unknown[]) => ({ titles, people: [], page: 1, totalPages: 1 });

  it('a typed language is on the row, and the confirmed hit leads the local rows, once', async () => {
    mockRpc.mockImplementation((fn: string) =>
      fn === 'search_titles'
        ? Promise.resolve({
            data: [
              local('madness', 'Madness', '2015-01-01'),
              local('mad-te', 'MAD', '2023-10-06'),
            ],
            error: null,
          })
        : Promise.resolve({ data: [], error: null }),
    );
    mockSearchProvider.mockResolvedValue(
      answer([
        remote('mad-te', 'MAD', '2023-10-06', { language: 'te' }),
        remote('mad-2016', 'Mad', '2016-08-01'),
      ]),
    );
    const view = await search('mad telugu');

    await waitFor(() => expect(view.getByLabelText('MAD, 2023, Telugu')).toBeTruthy(), {
      timeout: 3_000,
    });
    // Its order is proven on the hook (use-title-search.test.ts): FlashList recycles cells, so
    // in this renderer a row that moves up keeps its old cell and the tree is not the drawn order.
    expect(view.getAllByLabelText(/^MAD, 2023/)).toHaveLength(1);
    expect(view.getByLabelText('Madness, 2015')).toBeTruthy();
    expect(view.getByLabelText('Mad, 2016')).toBeTruthy();

    await fireEvent.press(view.getByRole('button', { name: 'Movies' }));
    await waitFor(() => expect(view.getByLabelText('MAD, 2023, Telugu')).toBeTruthy());
    expect(view.getAllByLabelText(/^MAD, 2023/)).toHaveLength(1);
  });

  it('a confirmed performer is on the row: "Happy Days Tamannaah"', async () => {
    mockRpc.mockImplementation((fn: string) =>
      fn === 'search_titles'
        ? Promise.resolve({
            data: [local('happy-days-tv', 'Happy Days', '1974-01-15')],
            error: null,
          })
        : Promise.resolve({ data: [], error: null }),
    );
    mockSearchProvider.mockResolvedValue(
      answer([
        remote('happy-days-te', 'Happy Days', '2007-10-02', { person: 'Tamannaah Bhatia' }),
      ]),
    );
    const view = await search('happy days tamannaah');

    await waitFor(
      () => expect(view.getByLabelText('Happy Days, 2007, With Tamannaah Bhatia')).toBeTruthy(),
      {
        timeout: 3_000,
      },
    );
    expect(view.getByLabelText('Happy Days, 1974')).toBeTruthy();
  });

  it('a performer and a language: "Nani Telugu"', async () => {
    mockSearchProvider.mockResolvedValue(
      answer([remote('jersey', 'Jersey', '2019-04-19', { person: 'Nani', language: 'te' })]),
    );
    const view = await search('nani telugu');
    await waitFor(
      () => expect(view.getByLabelText('Jersey, 2019, With Nani · Telugu')).toBeTruthy(),
      {
        timeout: 3_000,
      },
    );
  });
});

describe('relationships for hidden members', () => {
  it('a chip with no members never looks up follow state, even for members it has cached', async () => {
    const person = (id: string, username: string, name: string) => ({
      id,
      username,
      display_name: name,
      avatar_path: null,
      visibility: 'public',
    });
    mockRpc.mockImplementation((fn: string, args: { p_query?: string }) => {
      if (fn === 'search_titles') return Promise.resolve({ data: [film], error: null });
      if (fn === 'search_users') {
        return Promise.resolve({
          data:
            args.p_query === 'deanna'
              ? [person('u-d', 'deanna', 'Deanna Troi')]
              : [person('u-a', 'anna', 'Anna Rivers')],
          error: null,
        });
      }
      // Deanna's follow state fails, so it is not cached: the next observer would ask again.
      if (fn === 'follow_state_with') {
        const ids = (args as unknown as { p_user_ids: string[] }).p_user_ids;
        return Promise.resolve(
          ids.includes('u-d')
            ? { data: null, error: { message: 'offline' } }
            : { data: [], error: null },
        );
      }
      return Promise.resolve({ data: { status: 'ok' }, error: null });
    });
    const forDeanna = () =>
      callsTo('follow_state_with').filter(([, a]) =>
        (a as { p_user_ids: string[] }).p_user_ids.includes('u-d'),
      );
    const view = await renderWithProviders(<LogScreen />);
    // The app's client keeps a member list for minutes after it is off screen; this test
    // client drops it at once (gcTime 0). Keep that one cache as the app does.
    view.client.setQueryDefaults(['user-search'], { gcTime: 5 * 60_000 });
    await fireEvent.changeText(view.getByLabelText('Search'), 'deanna');
    await waitFor(() => expect(forDeanna().length).toBeGreaterThan(0));
    await fireEvent.changeText(view.getByLabelText('Search'), 'anna');
    await waitFor(() => expect(view.getByLabelText(FILM_ROW)).toBeTruthy());
    await new Promise((resolve) => setTimeout(resolve, 300));
    const before = forDeanna().length;

    await fireEvent.press(view.getByRole('button', { name: 'Movies' }));
    // Back to a query whose members are cached: nothing about them is drawn under Movies.
    await fireEvent.changeText(view.getByLabelText('Search'), 'deanna');
    await new Promise((resolve) => setTimeout(resolve, 1_000));
    expect(forDeanna()).toHaveLength(before);
  });
});
