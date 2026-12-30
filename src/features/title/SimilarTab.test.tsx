import { act, fireEvent, waitFor } from '@testing-library/react-native';

import { renderWithProviders } from '@/test-utils/render';

// Not colocated with the screen: everything under app/ is pulled into the bundle by
// expo-router's require.context, which has no exclusion for test files. See
// app-directory.test.ts.
import TitleScreen from '../../../app/title/[id]';

import { hydrateTitleLayout, setTitleLayout } from './title-layout';

/**
 * The Similar tab.
 *
 * Its own file rather than another thousand lines on `TitleScreen.test.tsx`, because the
 * questions it asks need a mock that records *what was read* and not merely how often —
 * "the facet was not asked for before the tab was opened" is a claim about a filter, and
 * the shared harness there only counts reads per table.
 *
 * What is pinned here, in the order the feature was specified:
 *
 *   - it leads a film's tab row and follows Episodes and Seasons; where it is not the
 *     default, nothing is fetched until somebody opens it;
 *   - it is title-specific: two unrelated titles never share one slate for one reader;
 *   - the page's own title, duplicates and unresolvable ids are out, and the budget holds;
 *   - a candidate the reader has already ranked stays, with the score they gave it;
 *   - a season asks its **parent series'** facet and gets series back, never a Season 1;
 *   - the order is TMDB's and nothing on this side reorders it;
 *   - loading, empty and a provider refusal each leave the page usable.
 */

const mockPush = jest.fn();

/** Every read, with the filters it carried. A claim about *what* was asked, not how much. */
type Read = { table: string; filters: Record<string, unknown> };
const reads: Read[] = [];
const tableRows: Record<string, unknown[]> = {};
/** Tables whose read comes back as a PostgREST error, for the degradation tests. */
const mockFailTables = new Set<string>();
/**
 * Tables whose read is parked rather than answered, keyed to the callbacks waiting on it.
 *
 * Every read in this file otherwise resolves in the same microtask as the call, which
 * makes two queries look simultaneous when in production they are not. Parking one is the
 * only way to assert what the screen does *between* them — see the late-scores test.
 */
const mockHeld = new Map<string, (() => void)[]>();

jest.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: () => Promise.resolve({ data: null, error: null }),
    from: (table: string) => {
      const filters: Record<string, unknown> = {};
      const failure = () => (mockFailTables.has(table) ? { message: `${table} unavailable` } : null);
      const rows = () => {
        reads.push({ table, filters: { ...filters } });
        return (tableRows[table] ?? []).filter((row) => {
          const object = row as Record<string, unknown>;
          return Object.entries(filters).every(([key, value]) => object[key] === value);
        });
      };
      /** Answers now, or when the table is released. */
      const held = <T,>(answer: () => T): Promise<T> => {
        const waiting = mockHeld.get(table);
        if (!waiting) return Promise.resolve(answer());
        return new Promise<T>((resolve) => waiting.push(() => resolve(answer())));
      };
      const chain = {
        select: () => chain,
        eq: (column: string, value: unknown) => {
          filters[column] = value;
          return chain;
        },
        // Deliberately not a filter. PostgREST would narrow here; the hook under test
        // rebuilds its order and its membership from the facet's own id list, so leaving
        // this wide is what proves the walk rather than the request is doing that work.
        in: () => chain,
        filter: () => chain,
        order: () => chain,
        limit: () => chain,
        gt: () => chain,
        single: () => held(() => ({ data: rows()[0] ?? null, error: failure() })),
        maybeSingle: () => held(() => ({ data: rows()[0] ?? null, error: failure() })),
        then: (resolve: (value: unknown) => unknown) =>
          held(() => {
            const data = rows();
            return { data, error: failure(), count: data.length };
          }).then(resolve),
      };
      return chain;
    },
  },
  startSessionRefresh: () => () => {},
}));

let mockOpenId = 'film-1';
jest.mock('expo-router', () => ({
  useIsFocused: () => true,
  useRouter: () => ({ push: mockPush }),
  useLocalSearchParams: () => ({ id: mockOpenId }),
  Stack: { Screen: () => null },
}));

jest.mock('@/features/auth', () => ({
  useCurrentProfile: () => ({ id: 'user-1', username: 'sai', display_name: 'Sai' }),
}));

// Enrichment is not what this file is about, and an unmocked one would reach the adapter
// on every render.
jest.mock('@/features/title/use-enrichment', () => ({
  useTitleEnrichment: () => ({ enriching: false }),
  seasonListIsStale: () => false,
}));

/** The one provider call the tab can make, and the only thing it is allowed to cost. */
const mockCacheSimilar = jest.fn();
const mockCacheSimilarForYou = jest.fn();
const mockFetchWatchProviders = jest.fn();
const mockFetchSeasonEpisodes = jest.fn();
jest.mock('@/lib/tmdb-adapter', () => ({
  ...jest.requireActual('@/lib/tmdb-adapter'),
  // The tab's own action since #398. The For You action is mocked separately so a test
  // can prove the tab no longer reaches it.
  cacheSimilarTitle: (...args: unknown[]) => mockCacheSimilar(...args),
  cacheSimilar: (...args: unknown[]) => mockCacheSimilarForYou(...args),
  fetchWatchProviders: (...args: unknown[]) => mockFetchWatchProviders(...args),
  fetchSeasonEpisodes: (...args: unknown[]) => mockFetchSeasonEpisodes(...args),
}));

const mockTrack = jest.fn();
jest.mock('@/lib/analytics', () => ({
  ...jest.requireActual('@/lib/analytics'),
  track: (event: unknown) => mockTrack(event),
}));

jest.mock('expo-localization', () => ({ getLocales: () => [{ regionCode: 'US' }] }));

jest.mock('react-native/Libraries/Linking/Linking', () => ({
  __esModule: true,
  default: {
    openURL: () => {},
    addEventListener: () => ({ remove: () => {} }),
    getInitialURL: () => Promise.resolve(null),
  },
}));

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const film = {
  id: 'film-1',
  kind: 'movie',
  title: 'Inception',
  release_date: '2010-07-16',
  runtime_minutes: 148,
  overview: 'A thief who steals corporate secrets through dream-sharing technology.',
  poster_path: null,
  backdrop_path: null,
  genres: ['Science Fiction', 'Action'],
  provenance: 'tmdb',
  tmdb_id: 27205,
  original_language: 'en',
  popularity: 90,
  parent: null,
};

/**
 * A candidate film.
 *
 * `popularity` is flat across the set unless a test moves it, so the popularity prior
 * cannot separate two candidates by accident and an assertion about order is an assertion
 * about the term the test is actually interested in.
 */
const candidate = (
  n: number,
  overrides: Partial<Record<string, unknown>> = {},
): Record<string, unknown> => ({
  id: `cand-${n}`,
  kind: 'movie',
  title: `Candidate ${n}`,
  release_date: `20${10 + n}-01-01`,
  runtime_minutes: 100,
  overview: null,
  poster_path: `/p${n}.jpg`,
  backdrop_path: null,
  genres: ['Science Fiction'],
  provenance: 'tmdb',
  tmdb_id: 1000 + n,
  original_language: 'en',
  popularity: 50,
  parent: null,
  ...overrides,
});

/** A fresh `similar_title` facet on `mediaItemId`, holding `ids` in the facet's order. */
const facet = (mediaItemId: string, ids: string[], name: 'similar_title' | 'similar' = 'similar_title') => ({
  media_item_id: mediaItemId,
  facet: name,
  payload: { ids },
  expires_at: new Date(Date.now() + 7 * 86400000).toISOString(),
});

const HOUR = 3600_000;

/**
 * The Cinematic page is the default since the release pass (2026-11-07); this file tests
 * the Original page unless a block opts into Cinematic itself, so every test starts there.
 */
beforeEach(async () => {
  await setTitleLayout('original');
});

beforeEach(() => {
  mockOpenId = 'film-1';
  mockPush.mockReset();
  mockTrack.mockReset();
  mockCacheSimilar.mockReset();
  mockCacheSimilar.mockResolvedValue({ id: 'film-1', written: 0 });
  mockCacheSimilarForYou.mockReset();
  mockCacheSimilarForYou.mockResolvedValue({ id: 'film-1', written: 0 });
  mockFetchWatchProviders.mockReset();
  mockFetchWatchProviders.mockResolvedValue({ region: 'US', link: null, providers: [] });
  mockFetchSeasonEpisodes.mockReset();
  mockFetchSeasonEpisodes.mockResolvedValue([]);

  reads.length = 0;
  mockFailTables.clear();
  mockHeld.clear();
  for (const key of Object.keys(tableRows)) delete tableRows[key];
  tableRows.media_items = [film];
  tableRows.user_media = [];
  tableRows.rankings = [];
  tableRows.watchlist = [];
  tableRows.media_cache = [];
  tableRows.watch_tags = [];
  tableRows.public_profiles = [];
});

/**
 * The page, waited for on the tab row rather than on a heading.
 *
 * Similar is on every kind of title, so this is one wait that works for a film, a series
 * and a season — including the malformed season below, whose heading depends on a parent
 * embed that deliberately did not come back.
 */
const open = async () => {
  const view = await renderWithProviders(<TitleScreen />);
  await waitFor(() => expect(view.getByRole('tab', { name: 'Similar' })).toBeTruthy());
  return view;
};

type View = Awaited<ReturnType<typeof open>>;

/**
 * The text a node renders, joined.
 *
 * A tab's accessible name comes from its child `Text` rather than from an
 * `accessibilityLabel` — `SegmentedTabs` only sets one where the label carries a glyph —
 * so an assertion about the tab *row* has to read the tree. Children only: a node's props
 * carry React context objects that close a circle and `JSON.stringify` throws on them.
 */
const textOf = (node: unknown): string => {
  if (typeof node === 'string') return node;
  if (Array.isArray(node)) return node.map(textOf).join('');
  const children = (node as { children?: unknown[] } | null)?.children;
  return Array.isArray(children) ? children.map(textOf).join('') : '';
};

/** How many times the tab's facet itself was read, whoever it was read for. */
const facetReads = () =>
  reads.filter((read) => read.table === 'media_cache' && read.filters.facet === 'similar_title');

/**
 * The candidate names the grid is showing, in the order it is showing them.
 *
 * `PosterGrid` draws no text — that is its whole design, and its own header says why —
 * so a tile is only readable through the accessibility label it exists to carry. The
 * label is `title, year[, scored N out of 10]`, which is also why the score assertions
 * below read the label rather than hunting for a chip.
 */
const shown = (view: View) =>
  view
    .getAllByRole('button')
    .map((node) => String(node.props.accessibilityLabel ?? ''))
    .filter((label) => label.startsWith('Candidate '));

const names = (view: View) => shown(view).map((label) => label.split(',')[0]);

/**
 * The page's pull-to-refresh control.
 *
 * `refreshControl` is a *prop* holding an element rather than a child, so it is never a
 * node in the host tree and cannot be queried for — the same read `TitleScreen.test.tsx`
 * makes, for the same reason.
 */
const refreshControl = (view: View) =>
  view
    .root!.queryAll(() => true)
    .map((node) => node as never as { props?: Record<string, any> })
    .find((node) => node.props?.refreshControl)?.props?.refreshControl;

const holdReadsOf = (table: string) => mockHeld.set(table, []);
const releaseReadsOf = (table: string) => {
  const waiting = mockHeld.get(table) ?? [];
  mockHeld.delete(table);
  for (const answer of waiting) answer();
};

/** The first tile in the grid, as something pressable. */
const firstTile = (view: View) => {
  const [label] = shown(view);
  if (!label) throw new Error('the grid is empty');
  return view.getByLabelText(label);
};

const openSimilar = async (view: View) => {
  await fireEvent.press(view.getByRole('tab', { name: 'Similar' }));
};

// ---------------------------------------------------------------------------
// A film
// ---------------------------------------------------------------------------

describe('Similar, on a film', () => {
  const three = [candidate(1), candidate(2), candidate(3)];

  const withFacet = (ids: string[], rows = three) => {
    tableRows.media_items = [film, ...rows];
    tableRows.media_cache = [facet('film-1', ids)];
  };

  it('leads a film’s tab row and is the tab it opens on', async () => {
    /**
     * Founder, 2026-09-13: **Similar · Cast · Reviews · Videos · Details** on a film.
     *
     * The whole row is asserted, not just the head, because the decision is an order. Cast
     * needs credits and Videos needs a trailer, so both are seeded — a row that happened to
     * omit them would pass an assertion about the head and say nothing about the rest.
     */
    withFacet(['cand-1']);
    tableRows.media_cache!.push(
      {
        media_item_id: 'film-1',
        facet: 'credits',
        payload: { cast: [{ id: 1, name: 'An Actor', character: 'Someone', profile_path: null }], crew: [] },
      },
      {
        media_item_id: 'film-1',
        facet: 'videos',
        payload: {
          results: [
            { id: 'v1', key: 'YoHD9XEInc0', name: 'Trailer', type: 'Trailer', site: 'YouTube', official: true },
          ],
        },
      },
    );

    const view = await open();

    await waitFor(() =>
      expect(view.getAllByRole('tab').map(textOf)).toEqual([
        'Similar',
        'Cast',
        'Reviews',
        'Videos',
        'Details',
      ]),
    );
    // Selected, not merely first — and the grid is on screen without a press.
    expect(view.getByRole('tab', { name: 'Similar' }).props.accessibilityState).toMatchObject({
      selected: true,
    });
    await waitFor(() => expect(names(view)).toEqual(['Candidate 1']));
  });

  it('asks for its similar titles on arrival, because it is the default', async () => {
    // The lazy gate still exists; a film just starts on the tab it guards. One adapter
    // call for a cold facet, made without the reader touching the tab row.
    tableRows.media_items = [film, ...three];
    mockCacheSimilar.mockImplementation(async () => {
      tableRows.media_cache = [facet('film-1', ['cand-1'])];
      return { id: 'film-1', written: 1 };
    });

    const view = await open();

    await waitFor(() => expect(names(view)).toEqual(['Candidate 1']));
    expect(mockCacheSimilar).toHaveBeenCalledTimes(1);
  });

  it('spends exactly one provider request when the facet is cold', async () => {
    tableRows.media_items = [film, ...three];
    // The adapter writes the facet, and the hook re-reads it. Both halves are here so
    // the count below is of a *completed* fill rather than of a failed one.
    mockCacheSimilar.mockImplementation(async () => {
      tableRows.media_cache = [facet('film-1', ['cand-1', 'cand-2', 'cand-3'])];
      return { id: 'film-1', written: 3 };
    });

    const view = await open();
    await openSimilar(view);

    await waitFor(() => expect(names(view)).toHaveLength(3));
    expect(mockCacheSimilar).toHaveBeenCalledTimes(1);
    expect(mockCacheSimilar).toHaveBeenCalledWith('film-1');
  });

  it('asks the provider for nothing when the facet is already warm', async () => {
    withFacet(['cand-1', 'cand-2', 'cand-3']);

    const view = await open();
    await openSimilar(view);

    await waitFor(() => expect(names(view)).toHaveLength(3));
    expect(mockCacheSimilar).not.toHaveBeenCalled();
  });

  it('refills a facet whose week has run out', async () => {
    tableRows.media_items = [film, ...three];
    tableRows.media_cache = [
      {
        ...facet('film-1', ['cand-1']),
        expires_at: new Date(Date.now() - HOUR).toISOString(),
      },
    ];
    mockCacheSimilar.mockImplementation(async () => {
      tableRows.media_cache = [facet('film-1', ['cand-1', 'cand-2'])];
      return { id: 'film-1', written: 2 };
    });

    const view = await open();
    await openSimilar(view);

    await waitFor(() => expect(names(view)).toEqual(['Candidate 1', 'Candidate 2']));
  });

  it('treats an empty list as an answer rather than as a cold cache', async () => {
    // TMDB genuinely associates nothing with plenty of obscure titles and the adapter
    // caches that fact deliberately. Asking again would spend a request per open for ever.
    withFacet([]);

    const view = await open();
    await openSimilar(view);

    await waitFor(() => expect(view.getByText('No similar titles yet')).toBeTruthy());
    expect(mockCacheSimilar).not.toHaveBeenCalled();
  });

  it('says so quietly while somebody else is filling the facet', async () => {
    /**
     * `tmdb_claim_facet`'s two-minute placeholder: unexpired, and carrying `claimed_at`
     * rather than `ids`. Another reader holds the claim, so the adapter refuses ours and
     * returns without fetching, and the row still says nothing.
     *
     * The wrong answer here is "No similar titles yet" — it would be false about a title
     * with plenty, and React Query would hold it for an hour. So this is the error state,
     * which has a pull-to-refresh behind it.
     */
    tableRows.media_items = [film, ...three];
    tableRows.media_cache = [
      {
        media_item_id: 'film-1',
        facet: 'similar_title',
        payload: { claimed_at: new Date().toISOString() },
        expires_at: new Date(Date.now() + 2 * 60_000).toISOString(),
      },
    ];

    const view = await open();
    await openSimilar(view);

    await waitFor(() => expect(view.getByText('Could not load similar titles')).toBeTruthy());
    expect(view.queryByText('No similar titles yet')).toBeNull();
    /**
     * **And the adapter is not called at all** (independent review 80).
     *
     * A claim we can already see is one the adapter could only refuse, so asking would
     * cost an edge-function round trip to be told what the row in hand already said. The
     * earlier version asked once and, with the app's default `retry: 2` behind it, up to
     * three times for one opening of the tab.
     */
    expect(mockCacheSimilar).not.toHaveBeenCalled();
  });

  it('makes one adapter call per opening even when the fill fails', async () => {
    // `retry: false` on this query, against the app-wide default of three attempts. A
    // provider refusal is about the account rather than this title, so the second and
    // third attempts are refused too, having each cost a round trip.
    tableRows.media_items = [film, ...three];
    mockCacheSimilar.mockRejectedValue(new Error('BG429'));

    const view = await open();
    await openSimilar(view);

    await waitFor(() => expect(view.getByText('Could not load similar titles')).toBeTruthy());
    expect(mockCacheSimilar).toHaveBeenCalledTimes(1);
  });

  it('is reached by a pull once the tab is open', async () => {
    tableRows.media_items = [film, ...three];
    mockCacheSimilar.mockRejectedValue(new Error('BG429'));

    const view = await open();
    await openSimilar(view);
    await waitFor(() => expect(view.getByText('Could not load similar titles')).toBeTruthy());

    await act(async () => {
      await refreshControl(view).props.onRefresh();
    });

    // The retry the error state promises, rather than a sentence about a gesture that
    // went nowhere.
    expect(mockCacheSimilar.mock.calls.length).toBeGreaterThan(1);
  });

  it('stays usable when the cache read itself fails', async () => {
    // Not the provider: the database. The tab must land in the same quiet state rather
    // than taking the route's error boundary down with it.
    tableRows.media_items = [film, ...three];
    mockFailTables.add('media_cache');

    const view = await open();
    await openSimilar(view);

    await waitFor(() => expect(view.getByText('Could not load similar titles')).toBeTruthy());
    expect(view.getByText(/^Inception/)).toBeTruthy();
  });

  it('never lists the title the reader is already on', async () => {
    withFacet(['film-1', 'cand-1', 'cand-2']);

    const view = await open();
    await openSimilar(view);

    await waitFor(() => expect(names(view)).toEqual(['Candidate 1', 'Candidate 2']));
  });

  it('shows a repeated id once', async () => {
    withFacet(['cand-1', 'cand-2', 'cand-1']);

    const view = await open();
    await openSimilar(view);

    await waitFor(() => expect(names(view)).toEqual(['Candidate 1', 'Candidate 2']));
  });

  it('drops an id the catalogue cannot resolve', async () => {
    // A row lost to the six-month retention window, or one of the other kind. The facet
    // is a list of ids and nothing guarantees every one of them is still a row.
    withFacet(['cand-1', 'ghost-1', 'cand-2']);

    const view = await open();
    await openSimilar(view);

    await waitFor(() => expect(names(view)).toEqual(['Candidate 1', 'Candidate 2']));
  });

  it('draws nine at most, however many the provider returned', async () => {
    const twenty = Array.from({ length: 20 }, (_, index) => candidate(index + 1));
    withFacet(
      twenty.map((row) => row.id as string),
      twenty,
    );

    const view = await open();
    await openSimilar(view);

    await waitFor(() => expect(names(view).length).toBeGreaterThan(0));
    // Three across, so nine is exactly three rows and the tab ends where the screen does.
    expect(names(view)).toHaveLength(9);
  });

  it('keeps a film the reader has already ranked, and says what they gave it', async () => {
    // For You excludes the whole collection; this tab does not. "What else is like this"
    // is answered well by a film the reader loved, and the chip is what says so.
    withFacet(['cand-1', 'cand-2']);
    tableRows.rankings = [
      {
        user_id: 'user-1',
        media_item_id: 'cand-1',
        bucket: 'loved',
        position: 1,
        category: 'movies',
        created_at: '2026-01-01T00:00:00Z',
        media_items: candidate(1),
      },
    ];

    const view = await open();
    await openSimilar(view);

    await waitFor(() => expect(names(view)).toContain('Candidate 1'));
    await waitFor(() =>
      // `formatScore`'s one decimal, which is the string the Collection wall and the hero
      // already print. Nothing is formatted specially for this tab.
      expect(shown(view).find((label) => label.startsWith('Candidate 1'))).toMatch(
        /scored 10\.0 out of 10/,
      ),
    );
  });

  it('opens a candidate as an ordinary title page', async () => {
    withFacet(['cand-1', 'cand-2']);

    const view = await open();
    await openSimilar(view);
    await waitFor(() => expect(names(view)).toHaveLength(2));
    await fireEvent.press(firstTile(view));

    expect(mockPush).toHaveBeenCalledWith('/title/cand-1');
  });

  it('says so quietly when the provider refuses, and leaves the page working', async () => {
    // The hourly ceiling is a real refusal and it is about the *account*, not about this
    // film. It must never reach the route's error boundary: everything above the tab row
    // is the reader's own data and TMDB has no opinion about any of it.
    tableRows.media_items = [film, ...three];
    mockCacheSimilar.mockRejectedValue(new Error('BG429'));

    const view = await open();
    await openSimilar(view);

    await waitFor(() => expect(view.getByText('Could not load similar titles')).toBeTruthy());
    // The page itself, still there.
    expect(view.getByText(/^Inception/)).toBeTruthy();
    expect(view.getByRole('tab', { name: 'Details' })).toBeTruthy();
  });

  it('shows the list skeleton while the facet is still being filled', async () => {
    tableRows.media_items = [film, ...three];
    // Never settles, which is the only way to observe a pending state that otherwise
    // resolves in the same microtask as the call.
    mockCacheSimilar.mockImplementation(() => new Promise(() => {}));

    const view = await open();
    await openSimilar(view);

    await waitFor(() =>
      expect(view.getAllByTestId('skeleton-row', { includeHiddenElements: true }).length)
        .toBeGreaterThan(0),
    );
  });
});

// ---------------------------------------------------------------------------
// Television
// ---------------------------------------------------------------------------

/**
 * The half that needed a decision rather than an implementation.
 *
 * TMDB's recommendations are **series-level** and Bingd's rankable unit is the season, so
 * the only two honest options were to answer a season page from its parent or not to
 * answer it at all. The adapter already made that choice server-side in `handleSimilar`;
 * these pin the client half of it, and in particular that nothing anywhere picks a
 * season out of a similar series.
 */
describe('the title page\u2019s own facet (#398)', () => {
  const three = [candidate(1), candidate(2), candidate(3)];

  it('reads similar_title, not For You\u2019s similar, when both exist', async () => {
    tableRows.media_items = [film, ...three];
    tableRows.media_cache = [
      facet('film-1', ['cand-3', 'cand-1'], 'similar_title'),
      facet('film-1', ['cand-1', 'cand-2', 'cand-3'], 'similar'),
    ];

    const view = await open();

    await waitFor(() => expect(names(view)).toEqual(['Candidate 3', 'Candidate 1']));
    expect(mockCacheSimilar).not.toHaveBeenCalled();
    expect(mockCacheSimilarForYou).not.toHaveBeenCalled();
  });

  it('fills its own facet when cold and never calls For You\u2019s action', async () => {
    tableRows.media_items = [film, ...three];
    tableRows.media_cache = [facet('film-1', ['cand-1', 'cand-2', 'cand-3'], 'similar')];
    mockCacheSimilar.mockImplementation(async () => {
      tableRows.media_cache!.push(facet('film-1', ['cand-2'], 'similar_title'));
      return { id: 'film-1', written: 1, source: 'blend' };
    });

    const view = await open();

    await waitFor(() => expect(names(view)).toEqual(['Candidate 2']));
    expect(mockCacheSimilar).toHaveBeenCalledWith('film-1');
    expect(mockCacheSimilarForYou).not.toHaveBeenCalled();
  });

  it('falls back to similar when the adapter predates similar-title (BG400)', async () => {
    const { AdapterError } = jest.requireActual('@/lib/tmdb-adapter');
    tableRows.media_items = [film, ...three];
    tableRows.media_cache = [facet('film-1', ['cand-1', 'cand-2'], 'similar')];
    mockCacheSimilar.mockRejectedValue(new AdapterError('BG400', 'Unknown action: similar-title'));

    const view = await open();

    await waitFor(() => expect(names(view)).toEqual(['Candidate 1', 'Candidate 2']));
    // The old facet was warm, so the fallback cost no For You fill either.
    expect(mockCacheSimilarForYou).not.toHaveBeenCalled();
  });

  it('does not fall back on any other adapter failure', async () => {
    const { AdapterError } = jest.requireActual('@/lib/tmdb-adapter');
    tableRows.media_items = [film, ...three];
    tableRows.media_cache = [facet('film-1', ['cand-1'], 'similar')];
    mockCacheSimilar.mockRejectedValue(new AdapterError('BG429', 'Too many requests'));

    const view = await open();

    await waitFor(() => expect(view.getByText('Could not load similar titles')).toBeTruthy());
  });

  // IQA round 1 (2026-12-19). The adapter now also answers BG400 when the database does not
  // know `similar_title` (rolled back, or not yet migrated). With `similar` cold, the
  // fallback must fill it through For You's own action, once, and show it.
  it('falls back to a cold similar by filling it once through For You\u2019s action', async () => {
    const { AdapterError } = jest.requireActual('@/lib/tmdb-adapter');
    tableRows.media_items = [film, ...three];
    tableRows.media_cache = [];
    mockCacheSimilar.mockRejectedValue(new AdapterError('BG400', 'similar-title is not available on this backend'));
    mockCacheSimilarForYou.mockImplementation(async () => {
      tableRows.media_cache!.push(facet('film-1', ['cand-2', 'cand-3'], 'similar'));
      return { id: 'film-1', written: 2 };
    });

    const view = await open();

    await waitFor(() => expect(names(view)).toEqual(['Candidate 2', 'Candidate 3']));
    expect(mockCacheSimilar).toHaveBeenCalledTimes(1);
    expect(mockCacheSimilarForYou).toHaveBeenCalledTimes(1);
    expect(mockCacheSimilarForYou).toHaveBeenCalledWith('film-1');
    // Its own facet first, then For You's on the way back. (Credits and videos are other
    // tabs' reads of the same table, so they are left out of the comparison.)
    const facetsRead = reads
      .filter((r) => r.table === 'media_cache' && String(r.filters.facet).startsWith('similar'))
      .map((r) => r.filters.facet);
    expect(facetsRead[0]).toBe('similar_title');
    expect(new Set(facetsRead)).toEqual(new Set(['similar_title', 'similar']));
  });

  it.each([
    ['BG500', 'Something went wrong'],
    ['BG502', 'The catalogue provider is unavailable'],
    ['BG404', 'No such title'],
    ['BG401', 'Sign in to search titles'],
  ])('does not mask %s as a fallback: the error state shows, For You\u2019s action is never called', async (code, message) => {
    const { AdapterError } = jest.requireActual('@/lib/tmdb-adapter');
    tableRows.media_items = [film, ...three];
    tableRows.media_cache = [facet('film-1', ['cand-1'], 'similar')];
    mockCacheSimilar.mockRejectedValue(new AdapterError(code, message));

    const view = await open();

    await waitFor(() => expect(view.getByText('Could not load similar titles')).toBeTruthy());
    expect(mockCacheSimilarForYou).not.toHaveBeenCalled();
    expect(view.queryByText('Candidate 1')).toBeNull();
  });

  it('does not mask a failure that is not an adapter error at all', async () => {
    tableRows.media_items = [film, ...three];
    tableRows.media_cache = [facet('film-1', ['cand-1'], 'similar')];
    mockCacheSimilar.mockRejectedValue(new TypeError('Network request failed'));

    const view = await open();

    await waitFor(() => expect(view.getByText('Could not load similar titles')).toBeTruthy());
    expect(mockCacheSimilarForYou).not.toHaveBeenCalled();
  });

  it('a BG400 fallback onto a similar somebody is filling is the quiet error, not an empty tab', async () => {
    const { AdapterError } = jest.requireActual('@/lib/tmdb-adapter');
    tableRows.media_items = [film, ...three];
    tableRows.media_cache = [
      {
        media_item_id: 'film-1',
        facet: 'similar',
        payload: { claimed_at: new Date().toISOString() },
        expires_at: new Date(Date.now() + 2 * 60_000).toISOString(),
      },
    ];
    mockCacheSimilar.mockRejectedValue(new AdapterError('BG400', 'Unknown action: similar-title'));

    const view = await open();

    await waitFor(() => expect(view.getByText('Could not load similar titles')).toBeTruthy());
    expect(view.queryByText('No similar titles yet')).toBeNull();
    expect(mockCacheSimilarForYou).not.toHaveBeenCalled();
  });
});

describe('Similar, on television', () => {
  const series = {
    ...film,
    id: 'series-1',
    kind: 'series',
    title: 'Breaking Bad',
    release_date: '2008-01-20',
    runtime_minutes: null,
  };

  const season = {
    ...film,
    id: 'season-1',
    kind: 'season',
    title: 'Season 1',
    season_number: 1,
    release_date: '2008-01-20',
    runtime_minutes: null,
    parent_id: 'series-1',
    parent: {
      id: 'series-1',
      title: 'Breaking Bad',
      poster_path: null,
      backdrop_path: null,
      genres: ['Drama'],
      original_language: 'en',
      certification: 'TV-MA',
    },
  };

  /** A similar *show*. Never a season: the adapter normalises every association to one. */
  const show = (n: number) =>
    candidate(n, { kind: 'series', title: `Candidate ${n}`, runtime_minutes: null });

  it('sits second on a season, after Episodes, which is still the default', async () => {
    // Founder, 2026-09-13: Episodes · Similar · Cast · Reviews · Videos · Details. A season
    // page's job is still "did I watch this season", so its own unit leads.
    mockOpenId = 'season-1';
    tableRows.media_items = [season];

    const view = await open();

    const labels = view.getAllByRole('tab').map(textOf);
    expect(labels.slice(0, 2)).toEqual(['Episodes', 'Similar']);
    expect(labels[labels.length - 1]).toBe('Details');
    expect(view.getByRole('tab', { name: 'Episodes' }).props.accessibilityState).toMatchObject({
      selected: true,
    });
  });

  it('sits second on a series, after Seasons, which is still the default', async () => {
    // A series is not rankable and its page's one job is the way down to a season, so
    // Seasons stays first and selected. Similar follows it, as it follows Episodes.
    mockOpenId = 'series-1';
    tableRows.media_items = [series];

    const view = await open();

    const labels = view.getAllByRole('tab').map(textOf);
    expect(labels.slice(0, 2)).toEqual(['Seasons', 'Similar']);
    expect(view.getByRole('tab', { name: 'Seasons' }).props.accessibilityState).toMatchObject({
      selected: true,
    });
  });

  it('asks for nothing on a season until somebody opens it', async () => {
    // Where Similar is not the default the lazy gate is exactly what it was. A cold facet
    // is the expensive case — it is the one that would spend a provider request — so it is
    // the one the assertion uses.
    mockOpenId = 'season-1';
    tableRows.media_items = [season, show(1)];

    await open();

    expect(facetReads()).toHaveLength(0);
    expect(mockCacheSimilar).not.toHaveBeenCalled();
  });

  it('is not reached by a pull on a season whose Similar tab nobody opened', async () => {
    /**
     * The empty and failed states both say "pull down to try again", so the gesture has
     * to reach this query — and `refetch` is imperative, running even on a disabled
     * query. Wiring it naively would mean a pull from Episodes spends the provider request
     * the tab exists to defer, which is the lazy gate defeated by its own error copy.
     */
    mockOpenId = 'season-1';
    tableRows.media_items = [season, show(1)];

    const view = await open();
    await act(async () => {
      await refreshControl(view).props.onRefresh();
    });

    expect(mockCacheSimilar).not.toHaveBeenCalled();
    expect(facetReads()).toHaveLength(0);
  });

  it('answers a season page out of its parent series facet', async () => {
    mockOpenId = 'season-1';
    tableRows.media_items = [season, show(1), show(2)];
    tableRows.media_cache = [facet('series-1', ['cand-1', 'cand-2'])];

    const view = await open();
    await openSimilar(view);

    await waitFor(() => expect(names(view)).toEqual(['Candidate 1', 'Candidate 2']));
    // The series', and never the season's own — TMDB has no season-level recommendations.
    expect(facetReads().map((read) => read.filters.media_item_id)).toEqual(['series-1']);
  });

  it('hands the adapter the season, which is the call the server documents', async () => {
    mockOpenId = 'season-1';
    tableRows.media_items = [season, show(1)];
    mockCacheSimilar.mockImplementation(async () => {
      tableRows.media_cache = [facet('series-1', ['cand-1'])];
      return { id: 'series-1', written: 1 };
    });

    const view = await open();
    await openSimilar(view);

    await waitFor(() => expect(names(view)).toEqual(['Candidate 1']));
    // `handleSimilar` resolves the season to its series itself, and writes the facet on
    // the series row. Resolving it twice is how the two halves drift apart.
    expect(mockCacheSimilar).toHaveBeenCalledWith('season-1');
  });

  it('never turns a similar show into one of its seasons', async () => {
    // The rule this feature was specified around. A discovery card is the show; which
    // season somebody wants is a question the show's own page asks.
    mockOpenId = 'season-1';
    tableRows.media_items = [
      season,
      show(1),
      // A season of the candidate show, sitting in the catalogue exactly as it would in
      // production. Nothing may reach for it.
      {
        ...candidate(9),
        id: 'cand-1-s1',
        kind: 'season',
        title: 'Season 1',
        season_number: 1,
        parent_id: 'cand-1',
      },
    ];
    tableRows.media_cache = [facet('series-1', ['cand-1'])];

    const view = await open();
    await openSimilar(view);

    await waitFor(() => expect(names(view)).toEqual(['Candidate 1']));
    await fireEvent.press(firstTile(view));

    // The series id. Which is the existing series page, whose first tab is Seasons — the
    // flow the app already has, rather than a second one that picks for the reader.
    expect(mockPush).toHaveBeenCalledWith('/title/cand-1');
    expect(mockPush).not.toHaveBeenCalledWith('/title/cand-1-s1');
  });

  it('never lists the show the season belongs to', async () => {
    /**
     * The season half of "do not list the title the reader is on".
     *
     * A season page's facet belongs to the **series above it**, so the id to exclude is
     * not the page's own — it is the facet's owner. TMDB does not put a series in its own
     * recommendations, but the data model does not forbid it, and a season page listing
     * the show it is a season of is the most obviously wrong row this grid could carry.
     */
    mockOpenId = 'season-1';
    tableRows.media_items = [season, { ...film, id: 'series-1', kind: 'series' }, show(1)];
    tableRows.media_cache = [facet('series-1', ['series-1', 'cand-1'])];

    const view = await open();
    await openSimilar(view);

    await waitFor(() => expect(names(view)).toEqual(['Candidate 1']));
  });

  it('never lists a film under a show', async () => {
    mockOpenId = 'series-1';
    tableRows.media_items = [series, show(1), candidate(2)];
    tableRows.media_cache = [facet('series-1', ['cand-1', 'cand-2'])];

    const view = await open();
    await openSimilar(view);

    await waitFor(() => expect(names(view)).toEqual(['Candidate 1']));
  });

  it('falls back to the adapter when a season has no parent embed', async () => {
    /**
     * Malformed rather than impossible: `parent_id` is `not null` by constraint, but the
     * embed is a read that can come back without it.
     *
     * The client has no series id to read a facet from — and does not need one. The
     * adapter takes a season, resolves the parent itself, and **returns the row it wrote
     * against**, so one call both fills the facet and says whose it is. Giving up here
     * would lose the feature to a shape the server already knows how to handle.
     */
    mockOpenId = 'season-1';
    tableRows.media_items = [{ ...season, parent: null }, show(1)];
    mockCacheSimilar.mockImplementation(async () => {
      tableRows.media_cache = [facet('series-1', ['cand-1'])];
      return { id: 'series-1', written: 1 };
    });

    const view = await open();
    await openSimilar(view);

    await waitFor(() => expect(names(view)).toEqual(['Candidate 1']));
    expect(mockCacheSimilar).toHaveBeenCalledWith('season-1');
    // The owner the *server* named, never one guessed on this side.
    expect(facetReads().map((read) => read.filters.media_item_id)).toEqual(['series-1']);
  });

  it('shows an empty tab for a season the adapter cannot resolve either', async () => {
    // `handleSimilar`'s `malformed_season`: it validates the parent before it claims, so
    // this costs no provider request. Nothing is cached and nothing is shown, which is
    // the honest end of a row that should not exist.
    mockOpenId = 'season-1';
    tableRows.media_items = [{ ...season, parent: null }, show(1)];
    mockCacheSimilar.mockResolvedValue({ id: 'season-1', written: 0, reason: 'malformed_season' });

    const view = await open();
    await openSimilar(view);

    await waitFor(() => expect(view.getByText('No similar titles yet')).toBeTruthy());
  });
});

// ---------------------------------------------------------------------------
// The order, and what may not touch it
// ---------------------------------------------------------------------------

/**
 * **The provider's order, exactly** (founder, 2026-09-12).
 *
 * An earlier version of this tab reranked its candidates through `rank.ts`'
 * `scoreCandidate` — the For You scorer — with the source title as a single anchor.
 * Independent review 79 worked out the arithmetic: position was worth about 0.21 across a
 * twenty-title list and the taste terms up to 0.40, so a candidate low in TMDB's ordering
 * could reach the top of the grid mostly because it suited the reader's general taste.
 * That answers "what would I generally like", which is the For You wall's question and
 * not this tab's.
 *
 * So these are not tests that reranking is *bounded*. They are tests that there is no
 * reranking: the only things between the facet and the grid are resolution, the two
 * exclusions, the dedupe and the budget. Each one puts a thumb on a different scale the
 * old version responded to, and asserts the order did not move.
 */
describe('the order the provider gave', () => {
  const first = candidate(1, { genres: ['Horror'], popularity: 1 });
  const second = candidate(2, { genres: ['Comedy'], popularity: 500 });

  /** A ranked film, carrying the metadata a taste vector would have been built from. */
  const ranked = (mediaItemId: string, genres: string[], language = 'en') => ({
    user_id: 'user-1',
    media_item_id: mediaItemId,
    bucket: 'loved',
    position: 1,
    category: 'movies',
    created_at: '2026-01-01T00:00:00Z',
    media_items: {
      id: mediaItemId,
      kind: 'movie',
      title: 'Something Ranked',
      release_date: '2020-01-01',
      poster_path: null,
      genres,
      runtime_minutes: 100,
      original_language: language,
      parent_id: null,
      parent: null,
    },
  });

  beforeEach(() => {
    tableRows.media_items = [film, first, second];
    // TMDB's order: the unpopular horror film first.
    tableRows.media_cache = [facet('film-1', ['cand-1', 'cand-2'])];
  });

  it('is kept for a reader who has ranked nothing', async () => {
    const view = await open();
    await openSimilar(view);

    await waitFor(() => expect(names(view)).toEqual(['Candidate 1', 'Candidate 2']));
  });

  it('is not moved by what the reader has ranked', async () => {
    // A wholly Comedy collection, and a comedy TMDB put second. The old version promoted
    // it; nothing here looks at a genre at all.
    tableRows.rankings = [
      ranked('ranked-1', ['Comedy']),
      ranked('ranked-2', ['Comedy']),
      ranked('ranked-3', ['Comedy']),
      ranked('ranked-4', ['Comedy']),
      ranked('ranked-5', ['Comedy']),
    ];

    const view = await open();
    await openSimilar(view);

    await waitFor(() => expect(names(view)).toEqual(['Candidate 1', 'Candidate 2']));
  });

  it('is not moved by the language the reader watches in', async () => {
    tableRows.rankings = [ranked('ranked-1', ['Comedy'], 'fr'), ranked('ranked-2', [], 'fr')];
    tableRows.media_items = [
      film,
      { ...first, original_language: 'en' },
      { ...second, original_language: 'fr' },
    ];

    const view = await open();
    await openSimilar(view);

    await waitFor(() => expect(names(view)).toEqual(['Candidate 1', 'Candidate 2']));
  });

  it('is not moved by popularity, which TMDB has already weighed', async () => {
    /**
     * The founder's fourth instruction, and the one most easily lost.
     *
     * `rank.ts` weights popularity at 0.10 and two adjacent provider positions differ by
     * less than that near the top, so keeping the prior "only as a tie-break" would in
     * fact have reordered the list. These two candidates are 1 and 500 on TMDB's own
     * scale and the order is still the facet's.
     */
    const view = await open();
    await openSimilar(view);

    await waitFor(() => expect(names(view)).toEqual(['Candidate 1', 'Candidate 2']));
  });

  it('shows the reader their own score without moving the tile it is on', async () => {
    // The personalisation V1 does have, and its whole boundary: the chip changes what a
    // tile says, never where it sits. `Candidate 2` is the one the reader loved, and it
    // stays second, where TMDB put it.
    tableRows.rankings = [
      {
        user_id: 'user-1',
        media_item_id: 'cand-2',
        bucket: 'loved',
        position: 1,
        category: 'movies',
      },
    ];

    const view = await open();
    await openSimilar(view);

    await waitFor(() => expect(names(view)).toEqual(['Candidate 1', 'Candidate 2']));
    expect(shown(view)[1]).toMatch(/scored 10\.0 out of 10/);
    expect(shown(view)[0]).not.toMatch(/scored/);
  });

  it('does not re-order when the reader’s scores arrive after the grid', async () => {
    /**
     * The order is settled before the chips exist, and stays settled when they land.
     *
     * Every read in this file otherwise answers in the same microtask, which makes the
     * two queries look simultaneous and would let a reordering-on-score bug pass
     * unnoticed. Parking `rankings` is what separates them: the grid renders from the
     * facet alone, and the assertion after the release is that nothing moved — only that
     * a chip appeared, on the tile that was already second.
     */
    tableRows.rankings = [
      {
        user_id: 'user-1',
        media_item_id: 'cand-2',
        bucket: 'loved',
        position: 1,
        category: 'movies',
      },
    ];
    holdReadsOf('rankings');

    const view = await open();
    await openSimilar(view);

    await waitFor(() => expect(names(view)).toEqual(['Candidate 1', 'Candidate 2']));
    // Drawn, and carrying no score yet.
    expect(shown(view).some((label) => /scored/.test(label))).toBe(false);

    await act(async () => {
      releaseReadsOf('rankings');
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    await waitFor(() => expect(shown(view)[1]).toMatch(/scored 10\.0 out of 10/));
    expect(names(view)).toEqual(['Candidate 1', 'Candidate 2']);
  });

  it('gives two unrelated titles two different slates for the same reader', async () => {
    /**
     * **The quality invariant, asserted across two pages** (founder, 2026-09-13).
     *
     * Similar is title-specific first. The failure it must never have is the one a
     * reader-driven source produces: every title page for one person converging on the
     * same handful of "things you would like". So the reader here is as strongly
     * personalised as a fixture can make them — a wholly Comedy collection — and the
     * catalogue holds a For You-shaped pool that suits them perfectly: comedies, very
     * popular, sitting in the trending list and in nobody's facet.
     *
     * Two unrelated films, each with its own facet. Each page must show exactly its own
     * facet, the two slates must share nothing, and none of the For You pool may reach
     * either. A version that drew on the reader rather than the title would fail all three.
     *
     * Two renders in one test, which this suite otherwise avoids: the first view is
     * unmounted before the second is drawn and is never read again.
     */
    const horror = [
      candidate(11, { title: 'Candidate Horror 1', genres: ['Horror'] }),
      candidate(12, { title: 'Candidate Horror 2', genres: ['Horror'] }),
    ];
    const western = [
      candidate(21, { title: 'Candidate Western 1', genres: ['Western'] }),
      candidate(22, { title: 'Candidate Western 2', genres: ['Western'] }),
    ];
    const forYouPool = [
      candidate(91, { id: 'fy-1', title: 'Candidate Crowd Pleaser 1', genres: ['Comedy'], popularity: 900 }),
      candidate(92, { id: 'fy-2', title: 'Candidate Crowd Pleaser 2', genres: ['Comedy'], popularity: 800 }),
    ];
    const secondFilm = { ...film, id: 'film-2', title: 'A Western', genres: ['Western'] };

    tableRows.media_items = [film, secondFilm, ...horror, ...western, ...forYouPool];
    tableRows.media_cache = [
      facet('film-1', ['cand-11', 'cand-12']),
      facet('film-2', ['cand-21', 'cand-22']),
    ];
    tableRows.provider_list_cache = [
      { list_key: 'trending.movie.week', payload: { ids: ['fy-1', 'fy-2'] } },
    ];
    tableRows.rankings = [1, 2, 3, 4, 5].map((n) => ({
      user_id: 'user-1',
      media_item_id: `ranked-${n}`,
      bucket: 'loved',
      position: n,
      category: 'movies',
    }));

    const first = await open();
    await waitFor(() =>
      expect(names(first)).toEqual(['Candidate Horror 1', 'Candidate Horror 2']),
    );
    const firstSlate = names(first);
    await first.unmount();

    mockOpenId = 'film-2';
    const second = await open();
    await waitFor(() =>
      expect(names(second)).toEqual(['Candidate Western 1', 'Candidate Western 2']),
    );
    const secondSlate = names(second);

    expect(firstSlate.filter((name) => secondSlate.includes(name))).toEqual([]);
    for (const slate of [firstSlate, secondSlate]) {
      expect(slate.some((name) => (name ?? '').startsWith('Candidate Crowd Pleaser'))).toBe(false);
    }
  });

  it('lets nothing that is not in the facet reach the grid', async () => {
    // The failure this guards against is the tab quietly becoming For You. `trend-1` is a
    // perfect taste match sitting in the catalogue, and it is not in the facet.
    tableRows.media_items = [
      film,
      first,
      second,
      candidate(3, { id: 'trend-1', title: 'Candidate 3', genres: ['Comedy'], popularity: 900 }),
    ];
    tableRows.rankings = [ranked('ranked-1', ['Comedy'])];

    const view = await open();
    await openSimilar(view);

    await waitFor(() => expect(names(view)).toEqual(['Candidate 1', 'Candidate 2']));
  });

  it('draws the grid when the reader’s scores cannot be read', async () => {
    // The chips are a decoration on a grid, not a gate in front of one. A failed
    // `rankings` read costs the chips and nothing else.
    tableRows.rankings = [ranked('ranked-1', ['Comedy'])];
    mockFailTables.add('rankings');

    const view = await open();
    await openSimilar(view);

    await waitFor(() => expect(names(view)).toEqual(['Candidate 1', 'Candidate 2']));
    expect(shown(view).some((label) => /scored/.test(label))).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Analytics
// ---------------------------------------------------------------------------

describe('what the tab reports', () => {
  beforeEach(() => {
    tableRows.media_items = [film, candidate(1)];
    tableRows.media_cache = [facet('film-1', ['cand-1'])];
  });

  it('does not count a film arriving on Similar, or a press of the tab already showing', async () => {
    // On a film Similar is the default, so being there is a page view and not a choice.
    // Pressing the selected tab changes nothing on screen and must change nothing on the
    // wire either — the guard reads `activeTab`, because `tab` is still null here.
    const view = await open();
    await openSimilar(view);

    expect(mockTrack).not.toHaveBeenCalledWith(
      expect.objectContaining({ name: 'similar_tab_opened' }),
    );
  });

  it('records a deliberate move to Similar, with which medium it was', async () => {
    const view = await open();
    await fireEvent.press(view.getByRole('tab', { name: 'Details' }));
    await openSimilar(view);

    expect(mockTrack).toHaveBeenCalledWith({
      name: 'similar_tab_opened',
      props: { medium: 'movies' },
    });
  });

  it('records a title opened from it, and carries nothing but the medium', async () => {
    /**
     * **`medium` and no second property**, asserted as an exact object rather than with
     * `objectContaining`, because the thing worth pinning is the absence.
     *
     * An earlier draft carried `personalized`, which described a rerank this tab no
     * longer does (founder, 2026-09-12). A flag that is now `false` for every reader on
     * every title is a column of one value, and the spec refuses those.
     */
    const view = await open();
    await openSimilar(view);
    await waitFor(() => expect(names(view)).toHaveLength(1));
    await fireEvent.press(firstTile(view));

    expect(mockTrack).toHaveBeenCalledWith({
      name: 'similar_title_opened',
      props: { medium: 'movies' },
    });
  });
});

// ---------------------------------------------------------------------------
// The lifecycle, last in the file on purpose
// ---------------------------------------------------------------------------

/**
 * **These live at the foot of the file deliberately.**
 *
 * A round trip through the tab row presses the same `Similar` control twice, and in this
 * repo's RNTL setup two presses of one element inside a single test leave the renderer
 * broken for every render *after* it — later tests then fail with "unable to find an
 * element" and nothing points at the cause. There is nothing after these, so the cost is
 * contained, and the behaviour is worth a test: the whole feature is a claim about when
 * work happens.
 */
describe('coming back to the tab', () => {
  beforeEach(() => {
    tableRows.media_items = [film, candidate(1), candidate(2)];
    mockCacheSimilar.mockImplementation(async () => {
      tableRows.media_cache = [facet('film-1', ['cand-1', 'cand-2'])];
      return { id: 'film-1', written: 2 };
    });
  });

  it('serves the grid from cache and asks nobody again', async () => {
    // No first press: on a film Similar is the tab the page opens on, so the round trip is
    // one press of Details and one of Similar.
    const view = await open();
    await waitFor(() => expect(names(view)).toEqual(['Candidate 1', 'Candidate 2']));

    await fireEvent.press(view.getByRole('tab', { name: 'Details' }));
    await fireEvent.press(view.getByRole('tab', { name: 'Similar' }));

    // Straight back to the grid: no skeleton, and the hour of staleTime means no second
    // fill. The second press is the point of the test and the reason for its placement.
    await waitFor(() => expect(names(view)).toEqual(['Candidate 1', 'Candidate 2']));
    expect(mockCacheSimilar).toHaveBeenCalledTimes(1);
    expect(view.queryAllByTestId('skeleton-row', { includeHiddenElements: true })).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// The Cinematic page
// ---------------------------------------------------------------------------

/**
 * **Six at first, then the rest of the same list** (final title refinement, 2026-11-06).
 * Similar moved above the details and shows two rows of three; See more draws the rest of
 * the nine `useSimilarTitles` already holds, in the same order, without a second fetch.
 */
describe('Similar, on the Cinematic page', () => {
  beforeEach(async () => {
    await hydrateTitleLayout();
    await setTitleLayout('immersive');
  });
  afterEach(async () => {
    await setTitleLayout('original');
  });

  const withCandidates = (n: number) => {
    const rows = Array.from({ length: n }, (_, index) => candidate(index + 1));
    tableRows.media_items = [film, ...rows];
    tableRows.media_cache = [facet('film-1', rows.map((row) => row.id as string))];
  };
  const openCinematic = async () => {
    const view = await renderWithProviders(<TitleScreen />);
    await waitFor(() => expect(view.getByTestId('immersive-section-similar')).toBeTruthy());
    return view;
  };
  const nth = (n: number) => Array.from({ length: n }, (_, index) => `Candidate ${index + 1}`);

  it('shows six, and See more draws the rest of the same nine in order', async () => {
    withCandidates(12);
    const view = await openCinematic();
    await waitFor(() => expect(names(view)).toEqual(nth(6)));
    const facetCalls = facetReads().length;

    await fireEvent.press(view.getByRole('button', { name: 'See 3 more similar titles' }));
    expect(names(view)).toEqual(nth(9));
    // The same list, not a second read.
    expect(facetReads()).toHaveLength(facetCalls);

    await fireEvent.press(view.getByRole('button', { name: 'Show fewer similar titles' }));
    expect(names(view)).toEqual(nth(6));
  });

  it('offers no See more when there are six or fewer', async () => {
    withCandidates(4);
    const view = await openCinematic();
    await waitFor(() => expect(names(view)).toEqual(nth(4)));
    expect(view.queryByRole('button', { name: /more similar titles/ })).toBeNull();
  });

  it('opens a candidate as an ordinary title page', async () => {
    withCandidates(7);
    const view = await openCinematic();
    await waitFor(() => expect(names(view)).toHaveLength(6));
    await fireEvent.press(view.getAllByRole('button').find((node) => String(node.props.accessibilityLabel ?? '').startsWith('Candidate 2,'))!);
    expect(mockPush).toHaveBeenCalledWith('/title/cand-2');
    expect(mockTrack).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'similar_title_opened' }),
    );
  });
});
