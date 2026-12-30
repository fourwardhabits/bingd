import { act, fireEvent, waitFor, within } from '@testing-library/react-native';
import { showFacet } from '@/test-utils/filter-facets';

import { prefStore } from '@/test-utils/prefs-store';
import { renderWithProviders } from '@/test-utils/render';

// Not colocated with the screen: everything under app/ is pulled into the bundle by
// expo-router's require.context, which has no exclusion for test files. See
// app-directory.test.ts.
import RecommendationsScreen from '../../../app/(tabs)/recommendations';

/**
 * L1e (§65.2 #06): a later Top Rated page that fails. Harness shared with
 * for-you-top-rated.test.tsx, plus a cursor that can fail on its own.
 *
 * Top Rated, as a mode of For You (founder, 2026-09-09).
 *
 * The engine is `top_rated_titles`, which `supabase/tests/top-rated.test.mjs` holds to
 * `community_score` over real collections. What this file is about is the *screen*: that
 * choosing a Top Rated entry draws the community's wall in the server's order, that the
 * two controls which are about particular people leave with it, that the filters do not,
 * and that switching away and back costs the personalised wall nothing.
 *
 * The RPC is stood in for at the `supabase` boundary rather than by mocking the hook, so
 * the cursor the screen sends back on page two is the cursor the hook actually built —
 * that is the half of pagination a mocked hook cannot check.
 */

const mockPush = jest.fn();
const mockRpc = jest.fn();

/** One page of `top_rated_titles` rows, in the order the server would return them. */
type Row = { media_item_id: string; score: number; rating_count: number; min_ratings: number };
let mockTopRatedPages: Record<string, Row[]> = {};
/** Set to a message to make the RPC answer with an error rather than rows. */
let mockTopRatedError: string | null = null;
/**
 * How late `top_rated_titles` answers, in real milliseconds. Zero answers at once. A test
 * sets it to have the wall arrive while the reader is already acting, as it does on a slow
 * runner (`pickWall` below explains why that matters).
 */
let mockTopRatedDelayMs = 0;
/** Cursors (`p_after_id`, or 'first') whose page answers with an error. */
let mockFailingCursors = new Set<string>();

const mockCatalogue: Record<string, Record<string, unknown>> = {};
/** The reader's own `rankings` rows: what `useMyScores` derives their score chips from. */
let mockRankings: Record<string, unknown>[] = [];

/**
 * Hermetic: For You remembers its selection per account (2026-11-12), and the real store's
 * memory mirror would carry one test's Top Rated or TV into the next. See `prefs-store`.
 */
jest.mock('@/lib/prefs', () => jest.requireActual('@/test-utils/prefs-store').prefsModule);
beforeEach(() => prefStore.reset());

jest.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: (name: string, args: Record<string, unknown>) => {
      mockRpc(name, args);
      if (name === 'top_rated_titles') {
        if (mockTopRatedError)
          return Promise.resolve({ data: null, error: { message: mockTopRatedError } });
        const key = (args.p_after_id as string | null) ?? 'first';
        // L1e: one cursor can fail on its own, as an interrupted page two does.
        if (mockFailingCursors.has(key))
          return Promise.resolve({ data: null, error: { message: 'network lost' } });
        const answer = { data: mockTopRatedPages[key] ?? [], error: null };
        return mockTopRatedDelayMs > 0
          ? new Promise((resolve) => setTimeout(() => resolve(answer), mockTopRatedDelayMs))
          : Promise.resolve(answer);
      }
      return Promise.resolve({ data: null, error: null });
    },
    from: (table: string) => {
      let wanted: string[] = [];
      const chain: Record<string, unknown> = {
        select: () => chain,
        eq: () => chain,
        gt: () => chain,
        limit: () => chain,
        order: () => chain,
        in: (_column: string, ids: string[]) => {
          wanted = ids;
          return chain;
        },
        then: (resolve: (value: unknown) => unknown) =>
          resolve({
            data:
              table === 'media_items'
                ? wanted.map((id) => mockCatalogue[id]).filter(Boolean)
                : table === 'rankings'
                  ? mockRankings
                  : [],
            error: null,
          }),
      };
      return chain;
    },
  },
}));

jest.mock('expo-router', () => ({
  // The tab-press listener every tab screen subscribes to (`useTabReset`). A navigator
  // that never fires is the right stand-in: these files are not about that behaviour.
  useNavigation: () => ({ addListener: () => () => {}, isFocused: () => true }),
  useFocusEffect: () => {},
  useLocalSearchParams: () => ({}),
  useRouter: () => ({ push: mockPush, replace: () => {}, back: () => {} }),
  Stack: { Screen: () => null },
}));

jest.mock('expo-crypto', () => ({ randomUUID: () => 'operation-id' }));

jest.mock('@/features/auth', () => ({
  useCurrentProfile: () => ({
    id: 'user-1',
    username: 'sai',
    display_name: 'Sai',
    avatar_path: null,
    avatarUri: null,
  }),
}));

/** The personalised wall, stood in for: this file is not about the slate. */
jest.mock('@/features/recommendations/use-for-you', () => ({
  ...jest.requireActual('@/features/recommendations/use-for-you'),
  useForYou: () => ({
    data: {
      items: [
        { mediaItemId: 'slate-1', title: 'A Personal Pick', year: 2011, posterPath: null },
      ],
      candidatePool: [],
      anchorsUsed: 2,
      lowData: false,
      taste: null,
    },
    isPending: false,
    isError: false,
    refetch: () => Promise.resolve(),
  }),
}));

const media = (id: string, title: string, genre: string, kind = 'movie', year = 2014) => ({
  id,
  title,
  season_number: null,
  release_date: `${year}-01-01`,
  poster_path: null,
  runtime_minutes: 120,
  kind,
  genres: [genre],
  original_language: 'en',
  parent: null,
});

const row = (id: string, score: number, count = 7): Row => ({
  media_item_id: id,
  score,
  rating_count: count,
  min_ratings: 5,
});

const open = async () => {
  const view = await renderWithProviders(<RecommendationsScreen />);
  await waitFor(() => expect(view.getByLabelText(/^Showing /)).toBeTruthy());
  return view;
};

/**
 * Opens the Recommended / Top Rated dropdown and picks a wall — **once the wall on screen
 * has finished arriving**.
 *
 * This is the For You flake (CI run 42943045415, attempt 1: "Unable to find an element
 * with role: menuitem"). The toolbar that holds the dropdown is drawn *above* a wall that
 * is still loading and *inside* the wall's scroller once it has loaded (`wallScrolls` in
 * `app/(tabs)/recommendations.tsx`), so the dropdown is unmounted and mounted afresh when
 * a wall lands. And its anchored menu opens a beat after the press: it measures the
 * control first, and under Jest `measureInWindow` never answers, so it opens from its
 * 120ms fallback timer. A wall that lands at any point between the press and the press on
 * the menu item moves the toolbar: before the timer, the timer opens the menu on the
 * dropdown that has just been unmounted; after it, the remount takes the open menu down
 * before `findByRole` (which polls) sees it. Either way the dropdown on screen is closed
 * and there is no menu to find, however long the test waits. Whether the wall landed in
 * that window was down to how fast the runner was (the CI snapshot shows the wall loaded
 * and the dropdown `expanded: false`).
 *
 * So the test opens the dropdown on a settled wall, as a person does: they tap the control
 * they can see, not one that is about to move. The `a slow server` case below sets the
 * race up every run — the wall answers after the press — so this helper is what keeps it
 * passing. It guards the helper, not the screen: the remount itself is screen behaviour
 * (see the PR).
 *
 * The screen no longer remounts the dropdown (2026-11-11): the toolbar is in the same
 * scroller in every state, and `a wall that lands under an open menu` below pins that. The
 * wait stays, because it is still how a person uses the control.
 */
const pickWall = async (
  view: Awaited<ReturnType<typeof open>>,
  wall: 'Recommended' | 'Top Rated',
) => {
  await waitFor(() => expect(view.queryByTestId('skeleton-grid')).toBeNull());
  await fireEvent.press(view.getByLabelText(/^Showing /));
  await fireEvent.press(await view.findByRole('menuitem', { name: new RegExp(`^${wall}`) }));
};

/**
 * The wall and the medium are two controls (founder final polish, 2026-11-04): the page's
 * dropdown on the left (Recommended / Top Rated) and the Movies | TV switch on the right,
 * the same pair Collection uses. `choose` takes the four walls by their full names.
 */
const choose = async (view: Awaited<ReturnType<typeof open>>, category: string) => {
  const [, wall, medium] = /^(Recommended|Top Rated) (Movies|TV)$/.exec(category) ?? [];
  if ((wall !== 'Recommended' && wall !== 'Top Rated') || !medium)
    throw new Error(`not a For You wall: ${category}`);
  if (view.getByLabelText(/^Showing /).props.accessibilityLabel !== `Showing ${wall}`) {
    await pickWall(view, wall);
  }
  await fireEvent.press(
    within(view.getByLabelText('Medium')).getByRole('radio', { name: medium }),
  );
};

beforeEach(() => {
  mockPush.mockReset();
  mockRpc.mockReset();
  for (const key of Object.keys(mockCatalogue)) delete mockCatalogue[key];
  Object.assign(mockCatalogue, {
    'best-1': media('best-1', 'The Highest', 'Drama'),
    'best-2': media('best-2', 'The Second', 'Comedy'),
    'best-3': media('best-3', 'The Third', 'Drama'),
  });
  mockTopRatedPages = { first: [row('best-1', 9.4), row('best-2', 9.1), row('best-3', 8.8)] };
  mockTopRatedError = null;
  mockTopRatedDelayMs = 0;
  mockRankings = [];
});

beforeEach(() => {
  mockFailingCursors = new Set();
});

/** Twenty-three films, each the mean of five raters: one full page and a short second one. */
const seedTwentyThree = () => {
  const all = Array.from({ length: 23 }, (_, index) =>
    row(`film-${String(index).padStart(2, '0')}`, 9.9 - index / 20, 5),
  );
  for (const item of all) {
    mockCatalogue[item.media_item_id] = media(
      item.media_item_id,
      `Film ${item.media_item_id}`,
      'Drama',
    );
  }
  mockTopRatedPages = { first: all.slice(0, 20), 'film-19': all.slice(20) };
  return all;
};

const nearBottom = {
  nativeEvent: {
    contentOffset: { y: 4000 },
    contentSize: { height: 4200, width: 320 },
    layoutMeasurement: { height: 600, width: 320 },
  },
};

const topRatedCalls = () =>
  mockRpc.mock.calls
    .filter(([name]) => name === 'top_rated_titles')
    .map(([, args]) => args as Record<string, unknown>);

const tiles = (view: Awaited<ReturnType<typeof open>>) =>
  view
    .getAllByLabelText(/^Film film-\d\d, 2014$/)
    .map((node) => node.props.accessibilityLabel as string);

/** Loads page one, then scrolls into a page two that fails. */
const failPageTwo = async () => {
  seedTwentyThree();
  mockFailingCursors.add('film-19');
  const view = await open();
  await choose(view, 'Top Rated Movies');
  await waitFor(() => expect(view.getByLabelText('Film film-19, 2014')).toBeTruthy());
  await fireEvent.scroll(view.getByTestId('for-you-wall'), nearBottom);
  await waitFor(() =>
    expect(topRatedCalls().some((args) => args.p_after_id === 'film-19')).toBe(true),
  );
  return view;
};

describe('an interrupted page two', () => {
  it('keeps all twenty loaded titles and the wall they scroll in', async () => {
    const view = await failPageTwo();
    await waitFor(() => expect(view.queryByText('Could not load Top Rated')).toBeNull());
    expect(view.getByTestId('for-you-wall')).toBeTruthy();
    expect(new Set(tiles(view)).size).toBe(20);
  });

  it('asks for nothing more on its own: scrolling is not a retry', async () => {
    const view = await failPageTwo();
    const before = topRatedCalls().length;
    for (let i = 0; i < 6; i += 1)
      await fireEvent.scroll(view.getByTestId('for-you-wall'), nearBottom);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(topRatedCalls()).toHaveLength(before);
  });

  it('a first load that fails still gets the full-page failure', async () => {
    seedTwentyThree();
    mockFailingCursors.add('first');
    const view = await open();
    await choose(view, 'Top Rated Movies');
    await waitFor(() => expect(view.getByText('Could not load Top Rated')).toBeTruthy());
    mockFailingCursors.clear();
    await fireEvent.press(view.getByText('Try again'));
    await waitFor(() => expect(view.getByLabelText('Film film-00, 2014')).toBeTruthy());
  });
});

describe('a filtered wall whose next page fails', () => {
  it('does not refetch the failed page on its own, however often it settles', async () => {
    // Twenty Dramas and no Comedy until a later page, so the filter auto-advances.
    seedTwentyThree();
    mockCatalogue['film-05'] = media('film-05', 'Film film-05', 'Comedy', 'movie', 1994);
    mockTopRatedPages['film-19'] = [row('late-comedy', 6, 5)];
    mockCatalogue['late-comedy'] = media('late-comedy', 'A Late Comedy', 'Comedy');
    const view = await open();
    await choose(view, 'Top Rated Movies');
    await waitFor(() => expect(view.getByLabelText('Film film-00, 2014')).toBeTruthy());

    mockFailingCursors.add('film-19');
    await fireEvent.press(view.getByRole('button', { name: 'Filters' }));
    await showFacet(view, 'Genre');
    await waitFor(() => expect(view.getByText('Comedy')).toBeTruthy());
    await fireEvent.press(view.getByText('Comedy'));
    await showFacet(view, 'Decade');
    await fireEvent.press(view.getByText('2010s'));
    await fireEvent.press(view.getByText('Apply'));

    await waitFor(() =>
      expect(topRatedCalls().filter((args) => args.p_after_id === 'film-19')).toHaveLength(1),
    );
    // Settle repeatedly: rerenders, scrolls and time. Still one request for that page.
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(topRatedCalls().filter((args) => args.p_after_id === 'film-19')).toHaveLength(1);
  });
});

/** L1e-ui: the footer is the one way to ask for a failed page again. */
describe('retrying the failed page from the footer', () => {
  it('asks for the failed cursor once, adds the last three, and ends the wall', async () => {
    const view = await failPageTwo();
    await waitFor(() => expect(view.getByTestId('wall-next-page-failed')).toBeTruthy());
    expect(view.getByText('Could not load more Top Rated titles.')).toBeTruthy();

    mockFailingCursors.clear();
    const before = topRatedCalls().length;
    await fireEvent.press(
      within(view.getByTestId('wall-next-page-failed')).getByText('Try again'),
    );

    await waitFor(() => expect(view.getByLabelText('Film film-22, 2014')).toBeTruthy());
    const after = topRatedCalls().slice(before);
    // Exactly the failed page, by its cursor — page one is not read again.
    expect(after).toHaveLength(1);
    expect(after[0]).toMatchObject({ p_after_id: 'film-19', p_after_count: 5 });
    // Twenty-three titles, each once, in the server's order.
    const shown = tiles(view);
    expect(shown).toHaveLength(23);
    expect(new Set(shown).size).toBe(23);
    expect(shown[0]).toBe('Film film-00, 2014');
    expect(shown[22]).toBe('Film film-22, 2014');
    expect(view.queryByTestId('wall-next-page-failed')).toBeNull();

    // Exhausted: a short page ended the wall, so scrolling asks for nothing.
    const settled = topRatedCalls().length;
    for (let i = 0; i < 3; i += 1)
      await fireEvent.scroll(view.getByTestId('for-you-wall'), nearBottom);
    expect(topRatedCalls()).toHaveLength(settled);
  });

  it('a retry that fails again leaves the wall and the footer, and asks nothing on its own', async () => {
    const view = await failPageTwo();
    await waitFor(() => expect(view.getByTestId('wall-next-page-failed')).toBeTruthy());
    const before = topRatedCalls().length;
    await fireEvent.press(
      within(view.getByTestId('wall-next-page-failed')).getByText('Try again'),
    );
    await waitFor(() => expect(topRatedCalls()).toHaveLength(before + 1));
    await waitFor(() => expect(view.getByTestId('wall-next-page-failed')).toBeTruthy());
    expect(new Set(tiles(view)).size).toBe(20);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(topRatedCalls()).toHaveLength(before + 1);
  });

  it('a double tap while the retry is in flight is one request', async () => {
    const view = await failPageTwo();
    await waitFor(() => expect(view.getByTestId('wall-next-page-failed')).toBeTruthy());
    mockFailingCursors.clear();
    mockTopRatedDelayMs = 80;
    const before = topRatedCalls().length;
    const button = within(view.getByTestId('wall-next-page-failed')).getByText('Try again');
    await fireEvent.press(button);
    // The footer becomes a progress indicator, so there is no second button to press.
    await waitFor(() => expect(view.getByTestId('wall-next-page-retrying')).toBeTruthy());
    expect(view.queryByTestId('wall-next-page-failed')).toBeNull();
    await waitFor(() => expect(view.getByLabelText('Film film-22, 2014')).toBeTruthy());
    expect(topRatedCalls().slice(before)).toHaveLength(1);
  });

  it('a filtered search stopped by a failure says so and retries that page', async () => {
    seedTwentyThree();
    mockCatalogue['film-05'] = media('film-05', 'Film film-05', 'Comedy', 'movie', 1994);
    mockTopRatedPages['film-19'] = [row('late-comedy', 6, 5)];
    mockCatalogue['late-comedy'] = media('late-comedy', 'A Late Comedy', 'Comedy');
    const view = await open();
    await choose(view, 'Top Rated Movies');
    await waitFor(() => expect(view.getByLabelText('Film film-00, 2014')).toBeTruthy());
    mockFailingCursors.add('film-19');
    await fireEvent.press(view.getByRole('button', { name: 'Filters' }));
    await showFacet(view, 'Genre');
    await waitFor(() => expect(view.getByText('Comedy')).toBeTruthy());
    await fireEvent.press(view.getByText('Comedy'));
    await showFacet(view, 'Decade');
    await fireEvent.press(view.getByText('2010s'));
    await fireEvent.press(view.getByText('Apply'));

    await waitFor(() => expect(view.getByText('Could not look further')).toBeTruthy());
    expect(view.queryByText('Nothing matches those filters')).toBeNull();
    mockFailingCursors.clear();
    await fireEvent.press(view.getByText('Try again'));
    await waitFor(() => expect(view.getByLabelText('A Late Comedy, 2014')).toBeTruthy());
    expect(topRatedCalls().filter((args) => args.p_after_id === 'film-19')).toHaveLength(2);
  });
});

/** The wall's pull, by the id on its refresh control (as `for-you-stability.test.tsx`). */
const pullToRefresh = async (view: Awaited<ReturnType<typeof open>>) => {
  type Instance = { props: Record<string, unknown> };
  const owners = (
    view.root as unknown as { queryAll: (m: (n: Instance) => boolean) => Instance[] } | null
  )?.queryAll((node) => {
    const control = node.props?.refreshControl as
      { props?: Record<string, unknown> } | undefined;
    return control?.props?.testID === 'for-you-refresh';
  });
  const control = owners?.[0]?.props.refreshControl as
    { props: { onRefresh?: () => void } } | undefined;
  expect(control?.props.onRefresh).toBeDefined();
  await act(async () => {
    control?.props.onRefresh?.();
  });
};

/**
 * L1l: a loaded wall whose refresh fails says so and offers the read again, over the titles
 * it already has. A failed page two is still the footer's alone (L1e).
 */
describe('a loaded Top Rated wall whose refresh fails', () => {
  it('keeps its titles under the refresh line, and Try again reads the wall again', async () => {
    seedTwentyThree();
    const view = await open();
    await choose(view, 'Top Rated Movies');
    await waitFor(() => expect(view.getByLabelText('Film film-00, 2014')).toBeTruthy());

    mockFailingCursors.add('first');
    await pullToRefresh(view);
    const notice = await view.findByTestId('wall-refresh-failed');
    expect(
      within(notice).getByText('Could not refresh Top Rated. Showing the last ones loaded.'),
    ).toBeTruthy();
    expect(view.getByLabelText('Film film-00, 2014')).toBeTruthy();
    expect(view.queryByTestId('wall-next-page-failed')).toBeNull();

    mockFailingCursors.clear();
    await fireEvent.press(within(notice).getByText('Try again'));
    await waitFor(() => expect(view.queryByTestId('wall-refresh-failed')).toBeNull());
    expect(view.getByLabelText('Film film-00, 2014')).toBeTruthy();
  });

  it('a failed page two is still the footer, with no refresh line', async () => {
    const view = await failPageTwo();
    await waitFor(() => expect(view.getByTestId('wall-next-page-failed')).toBeTruthy());
    expect(view.queryByTestId('wall-refresh-failed')).toBeNull();
  });
});
