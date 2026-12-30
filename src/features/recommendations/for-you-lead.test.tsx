import { editorial } from '@/ui/tokens/color';
import { act, fireEvent, waitFor, within } from '@testing-library/react-native';

import { StyleSheet } from 'react-native';

import { ThemeContext, themeNamed } from '@/ui/tokens';
import { prefStore } from '@/test-utils/prefs-store';
import { renderWithProviders } from '@/test-utils/render';

// Not colocated with the screen: everything under app/ is pulled into the bundle by
// expo-router's require.context, which has no exclusion for test files. See
// app-directory.test.ts.
import RecommendationsScreen from '../../../app/(tabs)/recommendations';

/**
 * §65.2 #06 (L3c): Recommended's lead title, and Find for a Group opening its own page, in
 * the new layout; neither in the minimal one. Harness from for-you-top-rated.test.tsx.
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

const mockCatalogue: Record<string, Record<string, unknown>> = {};
/** The reader's own `rankings` rows: what `useMyScores` derives their score chips from. */
let mockRankings: Record<string, unknown>[] = [];
/** Set to hold the watchlist read until it resolves (L1l-ui). */
let mockWatchlistGate: Promise<void> | null = null;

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
        then: (resolve: (value: unknown) => unknown) => {
          const answer = () =>
            resolve({
              data:
                table === 'media_items'
                  ? wanted.map((id) => mockCatalogue[id]).filter(Boolean)
                  : table === 'rankings'
                    ? mockRankings
                    : [],
              error: null,
            });
          // L1l-ui: the watchlist read can be held, as a slow one is.
          return table === 'watchlist' && mockWatchlistGate
            ? mockWatchlistGate.then(answer)
            : answer();
        },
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

/** A three-title slate: the lead and two below it. Each test may give the lead its art. */
type SlateItem = {
  mediaItemId: string;
  title: string;
  year: number;
  posterPath: string | null;
  backdropPath?: string | null;
  kind: 'movie' | 'series';
  genres?: string[];
  explanation: Record<string, never>;
};
const slate = (): SlateItem[] => [
  {
    mediaItemId: 'slate-1',
    title: 'A Personal Pick',
    year: 2011,
    posterPath: null,
    kind: 'movie',
    explanation: {},
  },
  {
    mediaItemId: 'slate-2',
    title: 'The Second Pick',
    year: 2015,
    posterPath: null,
    kind: 'movie',
    explanation: {},
  },
  {
    mediaItemId: 'slate-3',
    title: 'The Third Pick',
    year: 2019,
    posterPath: null,
    kind: 'movie',
    explanation: {},
  },
];
let mockSlateItems: SlateItem[] = slate();
jest.mock('@/features/recommendations/use-for-you', () => ({
  ...jest.requireActual('@/features/recommendations/use-for-you'),
  useForYou: () => ({
    data: {
      items: mockSlateItems,
      candidatePool: [],
      anchorsUsed: 2,
      lowData: false,
      taste: { sampleSize: 12 },
    },
    isPending: false,
    isError: false,
    refetch: () => Promise.resolve(),
  }),
}));

// The reason is the engine's own sentence; its wording is rank.test.ts's business.
jest.mock('@/features/recommendations/rank', () => ({
  ...jest.requireActual('@/features/recommendations/rank'),
  headlineFor: () => 'Because you loved Heat',
}));

let mockHoney = true;
// A live getter, defined rather than spread: Babel's spread helper would read it once, at
// mock time, before `mockHoney` is set.
jest.mock('@/ui/tokens/wine', () =>
  Object.defineProperty({ ...jest.requireActual('@/ui/tokens/wine') }, 'HONEY', {
    get: () => mockHoney,
  }),
);

const mockSetWatchlist = jest.fn(async (_args: unknown) => ({ outcome: 'ok' as const }));
jest.mock('@/features/collection/writes', () => ({
  ...jest.requireActual('@/features/collection/writes'),
  newOperationId: () => 'op-1',
  setWatchlist: (args: unknown) => mockSetWatchlist(args),
}));

const mockDismiss = jest.fn(async (_id: string) => ({ ok: true as const }));
jest.mock('@/features/recommendations/use-dismissed', () => ({
  ...jest.requireActual('@/features/recommendations/use-dismissed'),
  useDismissTitle: () => (id: string) => mockDismiss(id),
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
  mockHoney = true;
  mockSlateItems = slate();
  mockWatchlistGate = null;
  mockSetWatchlist.mockClear();
  mockDismiss.mockClear();
});

describe('the lead recommendation (new layout)', () => {
  it('uses section ink for Recommended and bold primary ink for the movie and keeps the lead’s bottom rule', async () => {
    const light = themeNamed('light');
    const view = await renderWithProviders(
      <ThemeContext.Provider value={light}>
        <RecommendationsScreen />
      </ThemeContext.Provider>,
    );
    const lead = await view.findByTestId('for-you-lead');
    expect(view.getByTestId('for-you-mode-label')).toHaveStyle({ color: editorial.ink });
    expect(view.getByTestId('for-you-lead-title')).toHaveStyle({
      color: light.text.primary, fontFamily: 'PlayfairDisplay_700Bold',
    });
    expect(lead).toHaveStyle({
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: light.border.strong,
      paddingBottom: light.space[3],
      marginBottom: light.space[3],
    });
  });

  it('draws the first title above the wall, with its reason, and not again below', async () => {
    const view = await open();
    const lead = await view.findByTestId('for-you-lead');
    // §16: the site's lead has no caption above it; the reason says why.
    expect(within(lead).queryByText('Top pick for you')).toBeNull();
    expect(within(lead).getByText('A Personal Pick')).toBeTruthy();
    expect(within(lead).getByText('Because you loved Heat')).toBeTruthy();
    expect(
      within(lead).getByLabelText('A Personal Pick, 2011. Because you loved Heat'),
    ).toBeTruthy();
    // Once on screen: the wall below starts at the second title.
    expect(view.getAllByLabelText(/^A Personal Pick/)).toHaveLength(1);
    expect(view.getByLabelText(/^The Second Pick, 2015/)).toBeTruthy();
    expect(view.getByLabelText(/^The Third Pick, 2019/)).toBeTruthy();
  });

  it('rotates the actual feature on pull even when the ranked slate repeats', async () => {
    const view = await open();
    for (const title of ['The Second Pick', 'The Third Pick', 'A Personal Pick']) {
      const owner = view.root!.queryAll(
        (node) => node.props.refreshControl?.props?.testID === 'for-you-refresh',
      )[0]!;
      await act(async () => { owner.props.refreshControl.props.onRefresh(); });
      expect(within(view.getByTestId('for-you-lead')).getByText(title)).toBeTruthy();
      for (const item of mockSlateItems) {
        expect(view.getAllByLabelText(new RegExp('^' + item.title))).toHaveLength(1);
      }
    }
  });

  it('opens the title, saves it and dismisses it with the wall’s own handlers', async () => {
    const view = await open();
    const lead = await view.findByTestId('for-you-lead');
    await fireEvent.press(within(lead).getByLabelText(/^A Personal Pick, 2011/));
    expect(mockPush).toHaveBeenCalledWith('/title/slate-1');

    await fireEvent.press(within(lead).getByLabelText('Save A Personal Pick to watchlist'));
    await waitFor(() =>
      expect(mockSetWatchlist).toHaveBeenCalledWith(
        expect.objectContaining({ mediaItemId: 'slate-1', present: true }),
      ),
    );

    await fireEvent.press(within(lead).getByLabelText('Not interested in A Personal Pick'));
    await waitFor(() => expect(mockDismiss).toHaveBeenCalledWith('slate-1'));
  });

  it('does not offer Save until the watchlist has been read (L1l-ui)', async () => {
    let release: () => void = () => {};
    mockWatchlistGate = new Promise<void>((resolve) => (release = resolve));
    const view = await open();
    const lead = await view.findByTestId('for-you-lead');
    const save = within(lead).getByTestId('for-you-lead-save');
    expect(save.props.accessibilityState).toEqual(
      expect.objectContaining({ selected: false, disabled: true }),
    );
    await fireEvent.press(save);
    expect(mockSetWatchlist).not.toHaveBeenCalled();

    await act(async () => release());
    await waitFor(() =>
      expect(within(lead).getByTestId('for-you-lead-save').props.accessibilityState).toEqual(
        expect.objectContaining({ disabled: false }),
      ),
    );
    await fireEvent.press(within(lead).getByLabelText('Save A Personal Pick to watchlist'));
    await waitFor(() =>
      expect(mockSetWatchlist).toHaveBeenCalledWith(
        expect.objectContaining({ mediaItemId: 'slate-1', present: true }),
      ),
    );
  });

  const uriOf = (node: { props: { source?: unknown } }) => {
    const source = node.props.source as { uri?: string } | { uri?: string }[];
    return Array.isArray(source) ? source[0]?.uri : source?.uri;
  };

  it('draws the slate’s own still for the lead, with its year and genres (§16)', async () => {
    mockSlateItems[0] = {
      ...mockSlateItems[0]!,
      posterPath: '/pick.jpg',
      backdropPath: '/pick-still.jpg',
      genres: ['Crime', 'Drama', 'Thriller'],
    };
    const view = await open();
    const lead = await view.findByTestId('for-you-lead');
    expect(uriOf(within(lead).getByTestId('for-you-lead-backdrop'))).toBe(
      'https://image.tmdb.org/t/p/w1280/pick-still.jpg',
    );
    expect(within(lead).queryByTestId('for-you-lead-poster')).toBeNull();
    expect(within(lead).getByText('2011 · Crime · Drama')).toBeTruthy();
    // The still came with the slate: no read of its own.
    expect(mockRpc).not.toHaveBeenCalledWith('media_items', expect.anything());
  });

  it('centres the whole poster for a slate with no still, as one cached before it was read', async () => {
    mockSlateItems[0] = { ...mockSlateItems[0]!, posterPath: '/pick.jpg' };
    delete mockSlateItems[0].backdropPath;
    const view = await open();
    const lead = await view.findByTestId('for-you-lead');
    expect(within(lead).queryByTestId('for-you-lead-backdrop')).toBeNull();
    const poster = within(lead).getByTestId('for-you-lead-poster-image');
    expect(uriOf(poster)).toBe('https://image.tmdb.org/t/p/w500/pick.jpg');
    expect(poster.props.contentFit).toBe('contain');
  });

  it('keeps the same lead over the list, with the list starting at the second title', async () => {
    mockSlateItems[0] = { ...mockSlateItems[0]!, backdropPath: '/pick-still.jpg' };
    const view = await open();
    await view.findByTestId('for-you-lead');
    await fireEvent.press(
      within(view.getByTestId('for-you-view-mode')).getByRole('radio', { name: 'List view' }),
    );
    const lead = await view.findByTestId('for-you-lead');
    expect(within(lead).getByTestId('for-you-lead-backdrop')).toBeTruthy();
    // The list is the wall from its second title: the lead is nowhere in it.
    const list = view.getByTestId('for-you-list');
    expect(within(list).queryByTestId('for-you-row-actions-slate-1')).toBeNull();
    expect(within(list).getByTestId('for-you-row-actions-slate-2')).toBeTruthy();
    expect(within(list).getByTestId('for-you-row-actions-slate-3')).toBeTruthy();
    expect(view.getAllByLabelText('Not interested in A Personal Pick')).toHaveLength(1);
  });

  it('leads Recommended TV with a show the same way', async () => {
    mockSlateItems = slate().map((item) => ({ ...item, kind: 'series' as const }));
    mockSlateItems[0] = { ...mockSlateItems[0]!, backdropPath: '/show-still.jpg' };
    const view = await open();
    await choose(view, 'Recommended TV');
    const lead = await view.findByTestId('for-you-lead');
    expect(uriOf(within(lead).getByTestId('for-you-lead-backdrop'))).toBe(
      'https://image.tmdb.org/t/p/w1280/show-still.jpg',
    );
    await fireEvent.press(within(lead).getByLabelText(/^A Personal Pick, 2011/));
    expect(mockPush).toHaveBeenCalledWith('/title/slate-1');
    expect(view.getAllByLabelText(/^A Personal Pick/)).toHaveLength(1);
  });

  it('is not on Top Rated', async () => {
    const view = await open();
    await choose(view, 'Top Rated Movies');
    await waitFor(() => expect(view.getByLabelText('The Highest, 2014')).toBeTruthy());
    expect(view.queryByTestId('for-you-lead')).toBeNull();
  });

  it('opens Find for a Group inline and returns to the lead on explicit close', async () => {
    const view = await open();
    await fireEvent.scroll(view.getByTestId('for-you-wall'), {
      nativeEvent: {
        contentOffset: { x: 0, y: 210 },
        layoutMeasurement: { height: 400, width: 320 },
        contentSize: { height: 2000, width: 320 },
      },
    });
    await fireEvent.press(view.getByText('Find for a Group'));
    expect(mockPush).not.toHaveBeenCalled();
    expect(view.getByTestId('group-picks-page')).toBeTruthy();
    expect(view.queryByTestId('for-you-lead')).toBeNull();
    await fireEvent.press(view.getByText('Find for a Group'));
    expect(view.queryByTestId('group-picks-page')).toBeNull();
    expect(await view.findByTestId('for-you-lead')).toBeTruthy();
    expect(view.getByTestId('for-you-wall').props.contentOffset).toEqual({ x: 0, y: 210 });
  });
});

describe('the minimal layout', () => {
  beforeEach(() => {
    mockHoney = false;
  });

  it('has no lead: the wall starts at the first title', async () => {
    const view = await open();
    await waitFor(() => expect(view.getByLabelText(/^A Personal Pick, 2011/)).toBeTruthy());
    expect(view.queryByTestId('for-you-lead')).toBeNull();
  });

  it('opens the participant picker without pushing a route', async () => {
    const view = await open();
    await fireEvent.press(view.getByText('Find for a Group'));
    expect(mockPush).not.toHaveBeenCalledWith(
      expect.objectContaining({ pathname: '/group-picks' }),
    );
    await waitFor(() =>
      expect(
        view.getAllByText(process.env.EXPO_PUBLIC_BINGD_HONEY === '1' ? "Who's watching?" : 'Group Recommendations', { includeHiddenElements: true }).length,
      ).toBeGreaterThan(0),
    );
  });
});
