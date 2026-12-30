import { editorial } from '@/ui/tokens/color';
import { act, cleanup, fireEvent, waitFor, within } from '@testing-library/react-native';
import { BackHandler, StyleSheet, type TextStyle, type ViewStyle } from 'react-native';

import { renderWithProviders } from '@/test-utils/render';
import { theme, wineSurfaceTheme } from '@/ui/tokens';
import { HONEY } from '@/ui/tokens/wine';
let mockReturning = false;
import { resetWhatsNewForTests } from '@/features/whats-new/seen';

import { FEED_CARD } from '@/features/feed/FeedPostSurface';

// Not colocated with the screen: everything under app/ is pulled into the bundle by
// expo-router's require.context, which has no exclusion for test files. See
// app-directory.test.ts.
import FeedScreen from '../../../app/(tabs)/feed';
import { GLASS_FADE, TRENDING_BAND_FOOT } from '@/features/trending/TrendingGlass';
import { TILT_ROOM, TILT_ROOM_BELOW, TILT_STAGGER } from '@/ui/components/PosterWall';

/** A Feed heading as drawn: sentence case in the new layout (§68 A2), uppercase in the minimal one. */
const asDrawn = (title: string) => (HONEY ? title : title.toUpperCase());

const WHATS_NEW_KEY = 'user-1.whatsNew.seen';

/**
 * The Feed ↔ Leaderboard toggle, the board's category dropdown and timeframe switch, and
 * the board's rows.
 *
 * ---------------------------------------------------------------------------
 * WHAT THIS FILE GUARDS
 *
 * **Preferences that must not be conflated.** The founder was explicit: the board's
 * *category and timeframe* are remembered across launches, per account, and the *mode* is
 * not. Swapping them would mean the app opening on a scoreboard instead of the homepage.
 * Every persistence test below asserts one and denies the other.
 *
 * **Where the toggle is.** It spent a day in the app bar and the founder's physical
 * review moved it. The app bar is the one row identical on every tab, so a control that
 * appears on exactly one of them makes the app's most stable landmark move. Asserted as
 * an absence up there as well as a presence down here.
 *
 * **The row's hierarchy.** Name and handle share the first line; Match and its evidence
 * take the second; the count is never crushed; the whole row is one tap target.
 *
 * The RPCs are mocked at the boundary rather than the hooks, so the query keys, the
 * enabled-gating, the timeframe argument and the row mapping are all exercised — a
 * hook-level mock would pass with the board wired to the wrong timeframe.
 */

const mockRpc = jest.fn();

jest.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: (name: string, args: Record<string, unknown>) => mockRpc(name, args),
    from: () => {
      const chain: Record<string, unknown> = {
        select: () => chain,
        eq: () => chain,
        in: () => chain,
        or: () => chain,
        gt: () => chain,
        order: () => chain,
        limit: () => chain,
        then: (resolve: (value: unknown) => unknown) =>
          Promise.resolve({ data: [], error: null }).then(resolve),
      };
      return chain;
    },
  },
  startSessionRefresh: () => () => {},
}));

const mockPush = jest.fn();
const mockSetParams = jest.fn();
/**
 * The router's own `setParams`, which a cold start from a link reaches before the root
 * navigator is ready (it throws there: PeopleLinkRouter.test.tsx). The Feed no longer uses it.
 */
const mockRouterSetParams = jest.fn();

/**
 * The route's parameters, mutable so a test can deliver an arrival on People (§A15).
 *
 * A plain object rather than a getter, and reassigned rather than mutated, because the
 * screen's effect keys on the values it read — a mutated object would be the same
 * reference and the effect would not re-run.
 */
let mockParams: Record<string, string | undefined> = {};

/**
 * **The tab bar, captured rather than mounted.**
 *
 * The screen subscribes to its navigator's `tabPress`, which under this runner has no
 * navigator to come from — mounting a real `Tabs` to press one cell would be mounting
 * four other screens to test this one. So the mock records what the screen subscribed
 * with and `pressFeedTab` calls it, which is exactly what React Navigation does with it.
 *
 * `focused` is mutable because "already-selected" is the whole of the contract: the same
 * event fires when the reader arrives from another tab, and the screen must tell those
 * two apart.
 */
const tabPressHandlers: (() => void)[] = [];
const mockNavigation = {
  focused: true,
  addListener: (event: string, handler: () => void) => {
    if (event === 'tabPress') tabPressHandlers.push(handler);
    return () => {};
  },
  isFocused: () => mockNavigation.focused,
  // The Feed clears a consumed link through its own navigation object (C16).
  setParams: (...a: unknown[]) => mockSetParams(...a),
};

const pressFeedTab = () => {
  const handler = tabPressHandlers.at(-1);
  if (!handler) throw new Error('the screen subscribed to no tabPress');
  handler();
};

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, setParams: (...a: unknown[]) => mockRouterSetParams(...a) }),
  // The Feed reads `show=people` so onboarding and an empty feed can open it on People
  // (§A15). Mutable, so a test can deliver that arrival.
  useLocalSearchParams: () => mockParams,
  // The trending shelf refetches on focus. Called immediately here, which is what a
  // focused screen does.
  useFocusEffect: (callback: () => void) => callback(),
  useNavigation: () => mockNavigation,
  useIsFocused: () => mockNavigation.focused,
}));

// §25 on the Feed itself (below). Every other test here starts with this release seen.
jest.unmock('@/features/whats-new/WhatsNewSheet');

/**
 * The trending shelf's titles. Empty unless a test stocks it, which is also what the real
 * hook returns against the empty tables mocked above, so the rest of this file is unmoved.
 */
let mockTrendingItems: unknown[] = [];
jest.mock('@/features/trending/use-trending', () => ({
  useTrending: () => ({ data: { items: mockTrendingItems, stale: false } }),
}));

/** Mutable so a test can sign one reader out and another in. */
const mockProfile = { id: 'user-1' };

jest.mock('@/features/auth', () => ({
  useCurrentProfile: () => ({
    id: mockProfile.id,
    username: 'sai',
    display_name: 'Sai',
    avatar_path: null,
    avatarUri: null,
  }),
}));

/** A real preference store, so a remembered timeframe can be seeded and read back. */
const mockPrefStore: Record<string, unknown> = {};
const mockPrefWrites: { name: string; value: unknown }[] = [];
const mockPrefFailing = new Set<string>();

jest.mock('@/lib/prefs', () => ({
  readPref: (name: string) =>
    mockPrefFailing.has(name)
      ? Promise.reject(new Error('store unavailable'))
      : // §25: every account here has seen this release's notes unless a test says
        // otherwise (by storing null), so the Feed is not under them.
        name.endsWith('.whatsNew.seen') && mockPrefStore[name] === undefined
        ? Promise.resolve(jest.requireActual('@/features/whats-new/release').WHATS_NEW_RELEASE)
        : Promise.resolve(mockPrefStore[name] ?? null),
  writePref: (name: string, value: unknown) => {
    mockPrefWrites.push({ name, value });
    mockPrefStore[name] = value;
    return Promise.resolve();
  },
}));

const mockTrack = jest.fn();
jest.mock('@/lib/analytics', () => ({ track: (event: unknown) => mockTrack(event) }));

/**
 * **Android's hardware Back, captured rather than simulated.**
 *
 * `Platform.OS` is `ios` under this runner and `BackHandler.ios.js` is a stub that
 * never fires, so there is no event to dispatch. The screen registers its handler
 * unconditionally — deliberately, and for this reason among others — so the test takes
 * the callback the screen handed over and calls it, which is exactly what the Android
 * implementation does with it.
 */
const backHandlers: (() => boolean)[] = [];
const pressBack = () => {
  const handler = backHandlers.at(-1);
  if (!handler) throw new Error('the screen registered no hardware-back handler');
  return handler();
};

const TIMEFRAME_KEY = 'user-1.leaderboard.timeframe';
const METRIC_KEY = 'user-1.leaderboard.metric';

/** Board rows and standings, keyed `metric|timeframe` so the views cannot be confused. */
const mockBoard: Record<string, unknown[]> = {};
const mockStanding: Record<string, unknown> = {};
const boardKey = (args: Record<string, unknown>) => `${args.p_metric}|${args.p_timeframe}`;

const entry = (over: Record<string, unknown> = {}) => ({
  user_id: 'u-1',
  username: 'ada',
  display_name: 'Ada',
  avatar_path: null,
  visibility: 'public',
  metric_count: 9,
  rank: 1,
  is_you: false,
  match_percent: null,
  shared_count: 0,
  ...over,
});

beforeEach(() => {
  backHandlers.length = 0;
  tabPressHandlers.length = 0;
  mockNavigation.focused = true;
  mockParams = {};
  mockSetParams.mockClear();
  mockRouterSetParams.mockClear();
  jest
    .spyOn(BackHandler, 'addEventListener')
    .mockImplementation(((_event: string, handler: () => boolean) => {
      backHandlers.push(handler);
      return { remove: () => {} };
    }) as never);

  mockProfile.id = 'user-1';
  mockPush.mockClear();
  mockTrack.mockClear();
  for (const key of Object.keys(mockBoard)) delete mockBoard[key];
  for (const key of Object.keys(mockStanding)) delete mockStanding[key];
  for (const key of Object.keys(mockPrefStore)) delete mockPrefStore[key];
  resetWhatsNewForTests();
  mockPrefWrites.length = 0;
  mockPrefFailing.clear();

  mockTrendingItems = [];
  mockRpc.mockReset();
  mockRpc.mockImplementation((name: string, args: Record<string, unknown>) => {
    if(name==='claim_refresh21') return Promise.resolve({data:mockReturning,error:null});
    if (name === 'leaderboard') {
      return Promise.resolve({ data: mockBoard[boardKey(args)] ?? [], error: null });
    }
    if (name === 'my_leaderboard_standing') {
      return Promise.resolve({
        data: [mockStanding[boardKey(args)] ?? { metric_count: 0, rank: null, entrants: 0 }],
        error: null,
      });
    }
    return Promise.resolve({ data: [], error: null });
  });
});

type View = Awaited<ReturnType<typeof renderWithProviders>>;

const open = async () => {
  const view = await renderWithProviders(<FeedScreen />);
  await waitFor(() => expect(view.getByLabelText('Feed')).toBeTruthy());
  return view;
};

/**
 * **The board's two controls** (founder brief 2026-11-23): the category dropdown, which
 * names the category showing (`Showing All Titles`), and the All time | This month switch,
 * whose selected half is the timeframe. A test reads the board's state off those two.
 */
const TIMEFRAMES = ['All time', 'This month'];

const categoryShowing = (view: View) =>
  String(view.getByTestId('leaderboard-category').props.accessibilityLabel).replace(
    /^Showing /,
    '',
  );

const timeframeShowing = (view: View) =>
  within(view.getByTestId('leaderboard-timeframe'))
    .getAllByRole('radio')
    .filter((cell) => cell.props.accessibilityState?.selected)
    .map((cell) => cell.props.accessibilityLabel as string);

/** The board is showing this category or timeframe. */
const expectShowing = (view: View, value: string) =>
  TIMEFRAMES.includes(value)
    ? expect(timeframeShowing(view)).toEqual([value])
    : expect(categoryShowing(view)).toBe(value);

/** No board on screen: neither of its controls is mounted. */
const expectNoBoard = (view: View) => expect(view.queryByTestId('leaderboard-controls')).toBeNull();

const toBoard = async (view: View, expecting = 'All time') => {
  await fireEvent.press(view.getByLabelText('Leaderboard'));
  await waitFor(() => expectShowing(view, expecting));
};

/** Open the category dropdown's menu. */
const openCategories = async (view: View) => {
  await fireEvent.press(view.getByTestId('leaderboard-category'));
  return within(await view.findByTestId('leaderboard-category-menu'));
};

/** Choose a category in the dropdown; the menu closes on the choice. */
const chooseMetric = async (view: View, to: string) => {
  const menu = await openCategories(view);
  await fireEvent.press(menu.getByRole('menuitem', { name: to }));
  await waitFor(() => expectShowing(view, to));
};

/** The dropdown's categories, read and closed again on the current entry. */
const metricMenu = async (view: View) => {
  const menu = await openCategories(view);
  const names = menu
    .getAllByRole('menuitem')
    .map((item) => item.props.accessibilityLabel as string);
  await fireEvent.press(view.getAllByLabelText('Close').at(-1)!);
  return names;
};

/** Choose a time period on the switch. */
const chooseTimeframe = async (view: View, from: string, to: string) => {
  expectShowing(view, from);
  await fireEvent.press(
    within(view.getByTestId('leaderboard-timeframe')).getByRole('radio', { name: to }),
  );
  await waitFor(() => expectShowing(view, to));
};

// ---------------------------------------------------------------------------

describe('where the toggle lives', () => {
  /**
   * Founder acceptance A. Asserted as an *absence* in the app bar, not merely a presence
   * elsewhere: the bar is the one row identical on every tab, and a control that appears
   * on exactly one of them makes the app's most stable landmark move.
   */
  it('is not in the app bar, which holds the wordmark and the bell', async () => {
    /**
     * Walked from the tree rather than queried by role.
     *
     * `AppHeader` and `SectionHeader` both wear `accessibilityRole="header"`, so a role
     * query is ambiguous here — and the claim is structural anyway: is this control a
     * *descendant* of the app bar? The first header in tree order is the app bar.
     */
    const view = await open();
    const appBar = view.root?.queryAll(
      (node) => node.props.accessibilityRole === 'header',
    )[0];

    expect(appBar).toBeDefined();
    expect(
      appBar?.queryAll((node) => node.props.accessibilityLabel === 'Feed mode') ?? [],
    ).toHaveLength(0);
    // And the bell is still in it, untouched.
    expect(
      appBar?.queryAll((node) => /^Notifications/.test(String(node.props.accessibilityLabel))) ??
        [],
    ).not.toHaveLength(0);
  });

  it('is in the content header row instead', async () => {
    const view = await open();
    expect(view.getByLabelText('Feed mode')).toBeTruthy();
    expect(view.getByLabelText('Leaderboard')).toBeTruthy();
  });

  it('leaves the bell reachable in both modes', async () => {
    const view = await open();
    expect(view.getByLabelText(/^Notifications/)).toBeTruthy();

    await toBoard(view);
    expect(view.getByLabelText(/^Notifications/)).toBeTruthy();
  });
});

// ---------------------------------------------------------------------------

describe('the toggle', () => {
  it('opens on Feed, with the Activity heading and no board', async () => {
    const view = await open();

    expect(view.getByLabelText('Recent activity')).toBeTruthy();
    expectNoBoard(view);
  });

  it('switches to the Leaderboard on the trophy', async () => {
    const view = await open();
    await toBoard(view);

    expect(view.queryByLabelText('Recent activity')).toBeNull();
  });

  it('goes back to the Feed, with the feed untouched', async () => {
    // Founder acceptance: the board replaces the content area rather than being appended
    // to it, so what matters on the way back is that the feed's furniture is where it was.
    const view = await open();
    await toBoard(view);

    await fireEvent.press(view.getByLabelText('Feed'));

    await waitFor(() => expect(view.getByLabelText('Recent activity')).toBeTruthy());
    expectNoBoard(view);
  });

  it('does not read the board until it is opened', async () => {
    await open();
    expect(mockRpc.mock.calls.filter(([name]) => name === 'leaderboard')).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------

/**
 * The two preferences, and the line between them.
 *
 * This is what the founder's §2 is about, and every test here exists because the obvious
 * implementation gets one of the two wrong.
 */
describe('the category and timeframe, remembered — and the mode, not', () => {
  it('opens the board on All Titles and All time when nothing has been chosen', async () => {
    const view = await open();
    await toBoard(view);
    expectShowing(view, 'All Titles');

    await waitFor(() =>
      expect(mockRpc).toHaveBeenCalledWith('leaderboard', {
        p_metric: 'titles',
        p_timeframe: 'all_time',
        p_limit: 50,
      }),
    );
    expect(mockRpc).not.toHaveBeenCalledWith('leaderboard', expect.objectContaining({ p_timeframe: 'month' }));
  });

  it('offers exactly the two timeframes, All time first', async () => {
    // Week and year were ruled out. Asserted as an absence so neither arrives without a
    // decision.
    const view = await open();
    await toBoard(view);
    const group = within(view.getByTestId('leaderboard-timeframe'));

    expect(group.getAllByRole('radio').map((item) => item.props.accessibilityLabel)).toEqual([
      'All time',
      'This month',
    ]);
    expect(view.queryByText('This week')).toBeNull();
    expect(view.queryByText('This year')).toBeNull();
  });

  it('re-reads the board on This month', async () => {
    mockBoard['titles|month'] = [entry({ display_name: 'Bea', username: 'bea' })];
    const view = await open();
    await toBoard(view);

    await chooseTimeframe(view, 'All time', 'This month');

    await waitFor(() => expect(view.getByText('Bea')).toBeTruthy());
    expect(mockRpc).toHaveBeenCalledWith('leaderboard', {
      p_metric: 'titles',
      p_timeframe: 'month',
      p_limit: 50,
    });
  });

  it('records both choices, so the next visit starts there', async () => {
    const view = await open();
    await toBoard(view);
    await chooseTimeframe(view, 'All time', 'This month');
    await chooseMetric(view, 'TV Shows');

    await waitFor(() => {
      expect(mockPrefWrites).toContainEqual({ name: TIMEFRAME_KEY, value: 'month' });
      expect(mockPrefWrites).toContainEqual({ name: METRIC_KEY, value: 'tv' });
    });
  });

  it('keeps both when the board is left and reopened', async () => {
    const view = await open();
    await toBoard(view);
    await chooseTimeframe(view, 'All time', 'This month');
    await chooseMetric(view, 'Reviews');

    await fireEvent.press(view.getByLabelText('Feed'));
    await waitFor(() => expect(view.getByLabelText('Recent activity')).toBeTruthy());
    await toBoard(view, 'This month');
    expectShowing(view, 'Reviews');
    expect(mockRpc).toHaveBeenLastCalledWith(
      expect.any(String),
      expect.objectContaining({ p_metric: 'reviews', p_timeframe: 'month' }),
    );
  });

  /**
   * The pair the founder drew a line between, in one test.
   *
   * A fresh launch opens **Feed** — the mode is not remembered — and tapping Trophy opens
   * on **Movies / This month**, because those are. Getting either half backwards is the
   * mistake this section exists to catch.
   */
  it('opens on Feed after a relaunch, and on the remembered board when asked', async () => {
    const first = await open();
    await toBoard(first);
    await chooseTimeframe(first, 'All time', 'This month');
    await chooseMetric(first, 'Movies');
    // `cleanup()` rather than `unmount()`: the library unmounts every rendered tree again
    // after the test, and one already unmounted by hand makes that pass throw — which
    // breaks the *next* test for a reason that has nothing to do with what it asserts.
    await cleanup();

    const second = await open();

    expect(second.getByLabelText('Recent activity')).toBeTruthy();
    expectNoBoard(second);

    await toBoard(second, 'This month');
    expectShowing(second, 'Movies');
  });

  it('keeps an existing This month preference, stored before this release', async () => {
    mockPrefStore[TIMEFRAME_KEY] = 'month';
    const view = await open();
    await toBoard(view, 'This month');
    expectShowing(view, 'All Titles');
  });

  it('records All time again when the reader switches back', async () => {
    mockPrefStore[TIMEFRAME_KEY] = 'month';
    const view = await open();
    await toBoard(view, 'This month');

    await chooseTimeframe(view, 'This month', 'All time');

    await waitFor(() =>
      expect(mockPrefWrites).toContainEqual({ name: TIMEFRAME_KEY, value: 'all_time' }),
    );
  });

  it('ignores a stored value the controls have no option for', async () => {
    mockPrefStore[TIMEFRAME_KEY] = 'this_week';
    mockPrefStore[METRIC_KEY] = 'watched';
    const view = await open();
    await toBoard(view);
    expectShowing(view, 'All Titles');
  });

  it('gives a second account the defaults rather than the first one’s choices', async () => {
    mockPrefStore[TIMEFRAME_KEY] = 'month';
    mockPrefStore[METRIC_KEY] = 'reviews';
    const view = await open();
    await toBoard(view, 'This month');
    expectShowing(view, 'Reviews');
    await cleanup();

    mockProfile.id = 'user-2';
    const second = await open();
    await toBoard(second);
    expectShowing(second, 'All Titles');
    expect(mockRpc).not.toHaveBeenCalledWith(
      'leaderboard',
      expect.objectContaining({ p_metric: 'reviews', p_timeframe: 'all_time' }),
    );
  });

  it('falls back to the defaults when the preference read fails', async () => {
    // A store that refuses should cost the reader their preference, not hand them the
    // previous account's — the cross-account leak `CollectionScreen` records.
    mockPrefStore[TIMEFRAME_KEY] = 'month';
    mockPrefStore[METRIC_KEY] = 'movies';
    mockPrefFailing.add(TIMEFRAME_KEY);
    mockPrefFailing.add(METRIC_KEY);
    const view = await open();
    await toBoard(view);
    expectShowing(view, 'All Titles');
  });
});

// ---------------------------------------------------------------------------

/**
 * The Leaderboard is people competing (founder physical QA, 2026-09-14).
 *
 * A `People | Top Titles` tab row sat on this board for one OTA and was removed: a
 * community-score list beside a people competition was a second surface for what For You's
 * Top Rated walls already show. Asserted as absences, because the regression would be the
 * tab row or its read quietly coming back.
 */
describe('the board is people only', () => {
  it('draws no Top Titles tab: its only tabs are the four categories', async () => {
    const view = await open();
    await toBoard(view);

    expect(view.queryByText('Top Titles')).toBeNull();
    expect(await metricMenu(view)).toEqual(['All Titles', 'Movies', 'TV Shows', 'Reviews']);
    expect(view.queryAllByRole('tab')).toHaveLength(0);
    // The Feed's own three icons, with Leaderboard the chosen one.
    expect(
      within(view.getByLabelText('Feed mode'))
        .getAllByRole('radio')
        .map((cell) => cell.props.accessibilityState?.selected),
    ).toEqual([false, true, false]);
    // The People board's own furniture is all still there.
    expectShowing(view, 'All time');
    expectShowing(view, 'All Titles');
    expect(await metricMenu(view)).toEqual(['All Titles', 'Movies', 'TV Shows', 'Reviews']);
  });

  it('reads no community-score list from the board', async () => {
    const view = await open();
    await toBoard(view);
    await waitFor(() =>
      expect(mockRpc.mock.calls.some(([name]) => name === 'leaderboard')).toBe(true),
    );

    expect(mockRpc.mock.calls.filter(([name]) => name === 'top_rated_titles')).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------

/**
 * **One layout skeleton for every metric** (founder physical QA, 2026-09-14).
 *
 * The report: Titles looked different from the other three, and the board jumped when a
 * chip was pressed. Reproduced in the code rather than guessed at — three causes, each
 * pinned below:
 *
 *   1. The loading skeleton and the empty state sat in a wrapper with 16pt of extra top
 *      padding (and a second horizontal inset), while rows sat at the top. Rows on one
 *      metric and no rows on another started at different heights.
 *   2. The empty state was full-size, so a metric nobody was on drew a `title2` heading the
 *      metrics with rows did not have — Titles, which usually has rows, looked headerless.
 *   3. A metric switch is a new query key, so the rows collapsed to eighteen skeleton rows
 *      and came back: the visible jump, even when both metrics had rows.
 */
describe('switching metrics keeps the board still', () => {
  /** Every style a node carries, flattened, so geometry can be compared. */
  const styleOf = (node: { props: { style?: unknown } }) =>
    (StyleSheet.flatten(node.props.style as never) ?? {}) as ViewStyle;

  it('starts every state in one content container, at the same top', async () => {
    // Titles has people on it; Reviews has nobody. The two states that used to start at
    // different heights.
    mockBoard['titles|all_time'] = [entry()];
    const view = await open();
    await toBoard(view);
    await waitFor(() => expect(view.getByText('Ada')).toBeTruthy());

    const withRows = view.getByTestId('leaderboard-content');
    expect(styleOf(withRows).paddingTop ?? 0).toBe(0);
    expect(styleOf(withRows).marginTop ?? 0).toBe(0);

    await chooseMetric(view, 'Reviews');
    await waitFor(() => expect(view.getByText('No reviews here yet.')).toBeTruthy());

    const empty = view.getByTestId('leaderboard-content');
    expect(styleOf(empty).paddingTop ?? 0).toBe(0);
    expect(styleOf(empty).marginTop ?? 0).toBe(0);
    /**
     * Nothing between the container and the empty state adds an offset — the wrapper that
     * used to add 16pt (and a second gutter) is gone. The only vertical padding left is the
     * compact `EmptyState`'s own, asserted by value so a change to that component shows up
     * here. Jest has no layout engine, so rendered Y positions cannot be compared directly;
     * what can be pinned is every offset each state introduces, which is what moved.
     */
    const wrapper = styleOf(view.getByTestId('leaderboard-empty'));
    expect(wrapper.paddingTop ?? 0).toBe(0);
    expect(wrapper.paddingHorizontal ?? 0).toBe(0);
    expect(wrapper.marginTop ?? 0).toBe(0);
    const summary = view.getByTestId('leaderboard-empty').queryAll(
      (node: { props: Record<string, unknown> }) => node.props.accessibilityRole === 'summary',
    )[0]!;
    expect(styleOf(summary).paddingVertical).toBe(theme.space[4]);
    expect(styleOf(summary).paddingHorizontal).toBe(theme.layout.gutter);
  });

  it('adds no offset of its own around the loading skeleton either', async () => {
    const base = mockRpc.getMockImplementation()!;
    mockRpc.mockImplementation((name: string, args: Record<string, unknown>) =>
      name === 'leaderboard' ? new Promise(() => {}) : base(name, args),
    );
    const view = await open();
    await toBoard(view);

    const content = view.getByTestId('leaderboard-content');
    await waitFor(() =>
      expect(content.queryAll((node: { props: Record<string, unknown> }) => node.props.testID === 'skeleton')).toHaveLength(1),
    );
    const skeleton = content.queryAll((node: { props: Record<string, unknown> }) => node.props.testID === 'skeleton')[0]!;
    // The skeleton sits directly in the container: no wrapper, no padding, no margin.
    expect(skeleton.parent?.props.testID).toBe('leaderboard-content');
    expect(styleOf(skeleton).paddingTop ?? 0).toBe(0);
    expect(styleOf(skeleton).marginTop ?? 0).toBe(0);
  });

  it('does not start the refresh spinner when a chip is pressed', async () => {
    /**
     * Independent review 82. `refreshing` on iOS is a programmatic pull that slides the page
     * down; bound to `isRefetching`, it went true for every metric switch that kept the
     * previous board. Asserted while the next metric is still in flight.
     */
    mockBoard['titles|all_time'] = [entry()];
    const base = mockRpc.getMockImplementation()!;
    mockRpc.mockImplementation((name: string, args: Record<string, unknown>) =>
      name === 'leaderboard' && args.p_metric === 'movies' ? new Promise(() => {}) : base(name, args),
    );
    const view = await open();
    await toBoard(view);
    await waitFor(() => expect(view.getByText('Ada')).toBeTruthy());

    await chooseMetric(view, 'Movies');

    expect(view.getByTestId('feed-scroll').props.refreshControl.props.refreshing).toBe(false);
    expect(view.getByTestId('leaderboard-content').props.accessibilityState).toMatchObject({
      busy: true,
    });
  });

  it('spins for a real pull on the board, until both reads are answered', async () => {
    /**
     * Review 82b: the first version only waited for `false`, which the old
     * `isRefetching` binding would also have reached. So both re-reads are parked
     * independently and the spinner is observed at each step: on at the pull, still on with
     * one answer in, off only when the second arrives.
     */
    mockBoard['titles|all_time'] = [entry()];
    const view = await open();
    await toBoard(view);
    await waitFor(() => expect(view.getByText('Ada')).toBeTruthy());

    const releases: Record<string, () => void> = {};
    const base = mockRpc.getMockImplementation()!;
    mockRpc.mockImplementation((name: string, args: Record<string, unknown>) => {
      if (name !== 'leaderboard' && name !== 'my_leaderboard_standing') return base(name, args);
      return new Promise((resolve) => {
        releases[name] = () => resolve(base(name, args));
      });
    });

    const control = () => view.getByTestId('feed-scroll').props.refreshControl;
    await act(async () => {
      control().props.onRefresh();
    });
    expect(control().props.refreshing).toBe(true);
    await waitFor(() => expect(Object.keys(releases).sort()).toEqual(['leaderboard', 'my_leaderboard_standing']));

    await act(async () => {
      releases.leaderboard!();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(control().props.refreshing).toBe(true);

    await act(async () => {
      releases.my_leaderboard_standing!();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await waitFor(() => expect(control().props.refreshing).toBe(false));
  });

  it('never pins a standing beside the previous metric’s rows', async () => {
    // Review 82: the board and the standing resolve independently. Here the new metric's
    // standing answers while the board is still parked, so the rows on screen are Titles'.
    mockBoard['titles|all_time'] = [entry()];
    mockStanding['movies|all_time'] = { metric_count: 3, rank: 40, entrants: 50 };
    const base = mockRpc.getMockImplementation()!;
    mockRpc.mockImplementation((name: string, args: Record<string, unknown>) =>
      name === 'leaderboard' && args.p_metric === 'movies' ? new Promise(() => {}) : base(name, args),
    );
    const view = await open();
    await toBoard(view);
    await waitFor(() => expect(view.getByText('Ada')).toBeTruthy());

    await chooseMetric(view, 'Movies');
    await waitFor(() =>
      expect(mockRpc).toHaveBeenCalledWith('my_leaderboard_standing', expect.objectContaining({ p_metric: 'movies' })),
    );
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(view.getByText('Ada')).toBeTruthy();
    expect(view.queryByLabelText(/^You are number/)).toBeNull();
  });

  it('never draws a heading on an empty metric that a metric with rows lacks', async () => {
    // The empty state's title is the compact `callout`, not the `title2` that read as a
    // section header on sparse metrics only.
    const view = await open();
    await toBoard(view);
    await waitFor(() => expect(view.getByText('No watches here yet.')).toBeTruthy());

    const title = view.getByText('No watches here yet.');
    expect((styleOf(title) as TextStyle).fontSize).toBeLessThan(22);
  });

  it('keeps the current rows on screen while the next metric loads, instead of a skeleton', async () => {
    mockBoard['titles|all_time'] = [entry()];
    mockBoard['movies|all_time'] = [entry({ username: 'bea', display_name: 'Bea' })];
    // The movies read is parked, so the moment between pressing the chip and the answer
    // is observable — the moment the board used to collapse.
    let release: () => void = () => {};
    const parked = new Promise<void>((resolve) => {
      release = resolve;
    });
    const base = mockRpc.getMockImplementation()!;
    mockRpc.mockImplementation((name: string, args: Record<string, unknown>) =>
      name === 'leaderboard' && args.p_metric === 'movies'
        ? parked.then(() => base(name, args))
        : base(name, args),
    );

    const view = await open();
    await toBoard(view);
    await waitFor(() => expect(view.getByText('Ada')).toBeTruthy());

    await chooseMetric(view, 'Movies');

    // In flight: the Titles rows stay exactly where they were, and no skeleton replaces them.
    expect(view.getByText('Ada')).toBeTruthy();
    expect(view.queryAllByTestId('skeleton-row', { includeHiddenElements: true })).toHaveLength(0);

    release();
    await waitFor(() => expect(view.getByText('Bea')).toBeTruthy());
    expect(view.queryByText('Ada')).toBeNull();
  });

  it('still shows a skeleton the first time the board has nothing to keep', async () => {
    // Keeping the previous board is for a switch; a board opened for the first time has no
    // previous rows, and a blank area would read as empty rather than loading.
    const base = mockRpc.getMockImplementation()!;
    mockRpc.mockImplementation((name: string, args: Record<string, unknown>) =>
      name === 'leaderboard' ? new Promise(() => {}) : base(name, args),
    );

    const view = await open();
    await toBoard(view);

    await waitFor(() =>
      expect(view.getAllByTestId('skeleton-row', { includeHiddenElements: true }).length).toBe(5),
    );
  });
});

// ---------------------------------------------------------------------------

describe('the metrics', () => {
  it('offers exactly the four, in the founder’s order', async () => {
    const view = await open();
    await toBoard(view);

    expectShowing(view, 'All Titles');
    expect(await metricMenu(view)).toEqual(['All Titles', 'Movies', 'TV Shows', 'Reviews']);
    expect(view.queryByText('Watched')).toBeNull();
  });

  it('re-reads the board on a category, without resetting the timeframe', async () => {
    mockPrefStore[TIMEFRAME_KEY] = 'month';
    mockBoard['titles|month'] = [entry()];
    mockBoard['reviews|month'] = [entry({ username: 'bea', display_name: 'Bea' })];

    const view = await open();
    await toBoard(view, 'This month');
    await waitFor(() => expect(view.getByText('Ada')).toBeTruthy());

    await chooseMetric(view, 'Reviews');

    await waitFor(() => expect(view.getByText('Bea')).toBeTruthy());
    expect(mockRpc).toHaveBeenCalledWith('leaderboard', {
      p_metric: 'reviews',
      p_timeframe: 'month',
      p_limit: 50,
    });
    expectShowing(view, 'This month');
  });

  it('reads each of the four categories on both timeframes', async () => {
    const view = await open();
    await toBoard(view);
    for (const timeframe of ['all_time', 'month'] as const) {
      if (timeframe === 'month') await chooseTimeframe(view, 'All time', 'This month');
      for (const [label, metric] of [
        ['Movies', 'movies'],
        ['TV Shows', 'tv'],
        ['Reviews', 'reviews'],
        ['All Titles', 'titles'],
      ] as const) {
        await chooseMetric(view, label);
        await waitFor(() =>
          expect(mockRpc).toHaveBeenCalledWith('leaderboard', {
            p_metric: metric,
            p_timeframe: timeframe,
            p_limit: 50,
          }),
        );
        expect(mockRpc).toHaveBeenCalledWith('my_leaderboard_standing', {
          p_metric: metric,
          p_timeframe: timeframe,
        });
      }
    }
  });
});

// ---------------------------------------------------------------------------

describe('the row', () => {
  it('draws rank, name, handle and count', async () => {
    mockBoard['titles|all_time'] = [entry({ metric_count: 12, rank: 1 })];
    const view = await open();
    await toBoard(view);

    await waitFor(() => expect(view.getByText('Ada')).toBeTruthy());
    expect(view.getByText('@ada')).toBeTruthy();
    expect(view.getByText('12')).toBeTruthy();
  });

  it('puts Match and its evidence on the second line', async () => {
    mockBoard['titles|all_time'] = [entry({ match_percent: 91, shared_count: 37 })];
    const view = await open();
    await toBoard(view);

    await waitFor(() => expect(view.getByText('91% Match · 37 shared')).toBeTruthy());
  });

  it('says Match TBD, with the count, when there is no score yet', async () => {
    mockBoard['titles|all_time'] = [entry({ match_percent: null, shared_count: 3 })];
    const view = await open();
    await toBoard(view);

    await waitFor(() => expect(view.getByText('Match TBD · 3 shared')).toBeTruthy());
  });

  /**
   * A 100% match with your own catalogue is a tautology, `taste_match` refuses the self
   * case, and an empty `Match TBD · 0 shared` on the row the reader looks at first would
   * be the feature appearing broken. "You" instead.
   */
  it('shows You on the reader’s own row, and never a self-Match', async () => {
    mockBoard['titles|all_time'] = [
      entry({ user_id: 'user-1', username: 'sai', display_name: 'Sai', is_you: true }),
    ];
    const view = await open();
    await toBoard(view);

    await waitFor(() => expect(view.getByText('You')).toBeTruthy());
    expect(view.queryByText(/Match/)).toBeNull();
  });

  it('opens that person’s profile from any part of the row', async () => {
    mockBoard['titles|all_time'] = [entry({ match_percent: 91, shared_count: 37 })];
    const view = await open();
    await toBoard(view);
    await waitFor(() => expect(view.getByText('Ada')).toBeTruthy());

    // The whole row is one Pressable, so tapping the *second* line — not the name, the
    // handle or the avatar — must still navigate.
    await fireEvent.press(view.getByText('91% Match · 37 shared'));

    expect(mockPush).toHaveBeenCalledWith('/u/ada');
  });

  it('opens the reader’s own profile from their own row', async () => {
    mockBoard['titles|all_time'] = [
      entry({ user_id: 'user-1', username: 'sai', display_name: 'Sai', is_you: true }),
    ];
    const view = await open();
    await toBoard(view);
    await waitFor(() => expect(view.getByText('You')).toBeTruthy());

    await fireEvent.press(view.getByText('Sai'));

    expect(mockPush).toHaveBeenCalledWith('/u/sai');
  });

  it('keeps the count when the name and handle are both long', async () => {
    // The count is the other thing this screen is for; a long display name must cost the
    // handle its width, never the number.
    mockBoard['titles|all_time'] = [
      entry({
        display_name: 'Abisola Oluwaseun Adeyemi-Fitzgerald',
        username: 'abisolaoluwaseunadeyemi',
        metric_count: 64,
      }),
    ];
    const view = await open();
    await toBoard(view);

    await waitFor(() => expect(view.getByText('64')).toBeTruthy());
    expect(view.getByText('Abisola Oluwaseun Adeyemi-Fitzgerald')).toBeTruthy();
  });

  it('gives tied people the same rank, as the server reported it', async () => {
    mockBoard['titles|all_time'] = [
      entry({ user_id: 'u-1', username: 'ada', display_name: 'Ada', rank: 1, metric_count: 5 }),
      entry({ user_id: 'u-2', username: 'bea', display_name: 'Bea', rank: 1, metric_count: 5 }),
      entry({ user_id: 'u-3', username: 'cy', display_name: 'Cy', rank: 3, metric_count: 2 }),
    ];
    const view = await open();
    await toBoard(view);

    await waitFor(() => expect(view.getByLabelText(/^Number 1, Ada/)).toBeTruthy());
    expect(view.getByLabelText(/^Number 1, Bea/)).toBeTruthy();
    expect(view.getByLabelText(/^Number 3, Cy/)).toBeTruthy();
  });

  it('pins the reader’s standing when they are past the end of the page', async () => {
    mockBoard['titles|all_time'] = [entry()];
    mockStanding['titles|all_time'] = { metric_count: 2, rank: 84, entrants: 96 };

    const view = await open();
    await toBoard(view);

    await waitFor(() =>
      expect(view.getByLabelText('You are number 84 of 96, 2 titles')).toBeTruthy(),
    );
  });

  it('does not pin a second copy of a row already on screen', async () => {
    mockBoard['titles|all_time'] = [
      entry({ user_id: 'user-1', username: 'sai', display_name: 'Sai', is_you: true }),
    ];
    mockStanding['titles|all_time'] = { metric_count: 9, rank: 1, entrants: 1 };

    const view = await open();
    await toBoard(view);

    await waitFor(() => expect(view.getByText('You')).toBeTruthy());
    expect(view.queryByLabelText(/^You are number/)).toBeNull();
  });

  it('pins nothing for somebody who has done nothing', async () => {
    mockBoard['titles|all_time'] = [entry()];
    mockStanding['titles|all_time'] = { metric_count: 0, rank: null, entrants: 1 };

    const view = await open();
    await toBoard(view);

    await waitFor(() => expect(view.getByText('Ada')).toBeTruthy());
    expect(view.queryByLabelText(/^You are number/)).toBeNull();
  });
});

// ---------------------------------------------------------------------------

/**
 * **A private account on the board, as a row and not as a profile** (20260902000100).
 *
 * The board used to omit an unapproved private account entirely, count and all. The
 * founder reversed that: a board that silently drops people also lies about where the
 * reader stands, and the account somebody cannot see is often the one they most want to
 * ask to follow.
 *
 * **The privacy is the server's**, and these tests are deliberately written so that they
 * would still fail if it were not. The fixtures carry `viewable: false` with
 * `match_percent` and `shared_count` null, which is exactly what `leaderboard` returns —
 * so what is asserted here is that the screen **draws the absence honestly**, not that it
 * conceals something it was handed. A client that received a real Match for such a row
 * would be reading a server that had stopped enforcing the rule, and no test on this
 * side could tell.
 */
describe('a private account on the board', () => {
  const privateEntry = (over: Record<string, unknown> = {}) =>
    entry({
      user_id: 'u-9',
      username: 'kit',
      display_name: 'Kit',
      visibility: 'private',
      viewable: false,
      match_percent: null,
      shared_count: null,
      ...over,
    });

  it('shows the row, with its position and its count', async () => {
    mockBoard['titles|all_time'] = [privateEntry({ rank: 2, metric_count: 7 })];
    const view = await open();
    await toBoard(view);

    await waitFor(() => expect(view.getByText('Kit')).toBeTruthy());
    expect(view.getByText('@kit')).toBeTruthy();
    // The metric that explains the ranking, which is the one aggregate the founder
    // allowed: a position without a number would already imply a band.
    expect(view.getByText('7')).toBeTruthy();
    expect(view.getByLabelText(/^Number 2, Kit/)).toBeTruthy();
  });

  it('says Private to a screen reader and draws no Match line', async () => {
    mockBoard['titles|all_time'] = [privateEntry()];
    const view = await open();
    await toBoard(view);

    await waitFor(() => expect(view.getByText('Kit')).toBeTruthy());
    expect(view.getByLabelText(/Number 1, Kit, @kit, Private/)).toBeTruthy();

    // Neither form. `Match TBD` would be the wrong sentence as well as the wrong
    // number: it means "not enough overlap yet", which is a fact about two catalogues,
    // and it would invite somebody to wait for a figure that is never coming.
    expect(view.queryByText(/Match/)).toBeNull();
    expect(view.queryByText(/shared/)).toBeNull();
  });

  it('never draws a shared count of zero for a row it cannot see', async () => {
    // The specific defect the hook used to have: `shared_count ?? 0`. Harmless while
    // every row was readable, and a claim about a collection this reader has never been
    // let into once they are not.
    mockBoard['titles|all_time'] = [privateEntry()];
    const view = await open();
    await toBoard(view);

    await waitFor(() => expect(view.getByText('Kit')).toBeTruthy());
    expect(view.queryByText('0 shared')).toBeNull();
  });

  it('routes a tap to the profile, where the locked shell and Follow live', async () => {
    // The same destination as any other row. The shell is what refuses — nothing here
    // decides privacy, and a special case would be a second place for it to be wrong.
    mockBoard['titles|all_time'] = [privateEntry()];
    const view = await open();
    await toBoard(view);
    await waitFor(() => expect(view.getByText('Kit')).toBeTruthy());

    await fireEvent.press(view.getByText('Kit'));
    expect(mockPush).toHaveBeenCalledWith('/u/kit');
  });

  it('tells the reader where the tap goes before they take it', async () => {
    mockBoard['titles|all_time'] = [privateEntry()];
    const view = await open();
    await toBoard(view);

    await waitFor(() => expect(view.getByText('Kit')).toBeTruthy());
    const row = view.getByLabelText(/Number 1, Kit/);
    expect(row.props.accessibilityHint).toMatch(/private profile/i);
    expect(row.props.accessibilityHint).toMatch(/follow/i);
  });

  it('gives an approved follower of a private account the ordinary row', async () => {
    // Private and viewable: the distinction the two flags exist for. Same visibility as
    // the rows above, opposite treatment, because approval is what Match is computed
    // across — and a client keying off `visibility` alone would get this one wrong.
    mockBoard['titles|all_time'] = [
      privateEntry({ viewable: true, match_percent: 74, shared_count: 21 }),
    ];
    const view = await open();
    await toBoard(view);

    await waitFor(() => expect(view.getByText('74% Match · 21 shared')).toBeTruthy());
    // The lock stays: the account is still private and the profile still asks.
    expect(view.getByLabelText(/Number 1, Kit, @kit, Private/)).toBeTruthy();
  });

  it('marks no lock on a public account, and none on the reader themselves', async () => {
    mockBoard['titles|all_time'] = [
      entry({ user_id: 'u-1', username: 'ada', display_name: 'Ada', rank: 1 }),
      entry({
        user_id: 'user-1',
        username: 'sai',
        display_name: 'Sai',
        is_you: true,
        visibility: 'private',
        viewable: true,
        rank: 2,
      }),
    ];
    const view = await open();
    await toBoard(view);

    await waitFor(() => expect(view.getByText('Ada')).toBeTruthy());
    expect(view.queryByLabelText(/Ada, @ada, Private/)).toBeNull();
    // Somebody with a private account knows it is private; a lock on their own row is
    // a label rather than information.
    expect(view.queryByLabelText(/Sai, @sai, Private/)).toBeNull();
  });

  it('counts the private row in the board the pinned standing is measured against', async () => {
    // `entrants` comes from the same population, so the denominator and the list agree.
    // They disagreed in the other direction before and were consistent; both moved.
    mockBoard['titles|all_time'] = [entry({ rank: 1 }), privateEntry({ rank: 2 })];
    mockStanding['titles|all_time'] = { metric_count: 1, rank: 3, entrants: 3 };

    const view = await open();
    await toBoard(view);

    await waitFor(() => expect(view.getByText('Kit')).toBeTruthy());
    expect(view.getByLabelText('You are number 3 of 3, 1 title')).toBeTruthy();
  });

  it('keeps every row ordinary against a server that has not taken the migration', async () => {
    // The un-relaunched-server case, which is the mirror of the un-relaunched-phone rule
    // this project already follows: no `viewable` column means "as readable as it always
    // was", never "mute the whole board".
    mockBoard['titles|all_time'] = [entry({ match_percent: 88, shared_count: 12 })];
    delete (mockBoard['titles|all_time'][0] as Record<string, unknown>).viewable;

    const view = await open();
    await toBoard(view);

    await waitFor(() => expect(view.getByText('88% Match · 12 shared')).toBeTruthy());
  });
});

// ---------------------------------------------------------------------------

describe('an empty and sparse beta', () => {
  it('says what is true and invites the reader, per metric', async () => {
    const view = await open();
    await toBoard(view);

    await waitFor(() => expect(view.getByText('No watches here yet.')).toBeTruthy());
    expect(view.getByText('You could take the first spot.')).toBeTruthy();

    await chooseMetric(view, 'Reviews');
    await waitFor(() => expect(view.getByText('No reviews here yet.')).toBeTruthy());
    expect(view.getByText('Yours could be the first.')).toBeTruthy();

    await chooseMetric(view, 'TV Shows');
    await waitFor(() => expect(view.getByText('No shows or seasons here yet.')).toBeTruthy());
  });

  it('says “yet this month” on the monthly board', async () => {
    mockPrefStore[TIMEFRAME_KEY] = 'month';
    const view = await open();
    await toBoard(view, 'This month');

    await waitFor(() => expect(view.getByText('No watches yet this month.')).toBeTruthy());
  });
});

// ---------------------------------------------------------------------------

describe('the two analytics events', () => {
  it('records the view on entering the board, and not on returning to the feed', async () => {
    const view = await open();
    await toBoard(view);

    expect(mockTrack).toHaveBeenCalledWith({
      name: 'leaderboard_viewed',
      props: { metric: 'titles' },
    });

    mockTrack.mockClear();
    await fireEvent.press(view.getByLabelText('Feed'));
    expect(mockTrack).not.toHaveBeenCalled();
  });

  it('records a metric change, and not a re-tap of the current chip', async () => {
    const view = await open();
    await toBoard(view);
    mockTrack.mockClear();

    await chooseMetric(view, 'All Titles');
    expect(mockTrack).not.toHaveBeenCalled();

    await chooseMetric(view, 'Movies');
    expect(mockTrack).toHaveBeenCalledWith({
      name: 'leaderboard_metric_selected',
      props: { metric: 'movies' },
    });
  });
});

// ---------------------------------------------------------------------------

/**
 * **Back out of the board, rather than out of the app** (founder physical bug).
 *
 * Leaderboard is a *mode* of the Feed route, so the navigator had nothing to pop and
 * Android's Back exited bingd. from what the reader experienced as a second screen. The
 * founder's instruction was to fix it without inventing a route, so the assertions here
 * are about the handler's return value: `true` is "consumed", `false` is "carry on as
 * before", and the second is as much of the contract as the first.
 */
describe('the hardware back button', () => {
  it('returns to the Feed from the board, and consumes the press', async () => {
    const view = await open();
    await toBoard(view);

    expect(pressBack()).toBe(true);

    await waitFor(() => expect(view.getByLabelText('Recent activity')).toBeTruthy());
    expectNoBoard(view);
  });

  it('leaves the press alone on the Feed, so normal back behaviour is untouched', async () => {
    await open();
    expect(pressBack()).toBe(false);
  });

  it('keeps the remembered category and timeframe, which are a different preference', async () => {
    // The mode is not persisted and the board's choices are (§2/§6). Leaving the board by
    // Back must not be mistaken for a third thing that resets one of them.
    const view = await open();
    await toBoard(view);
    await chooseTimeframe(view, 'All time', 'This month');
    await chooseMetric(view, 'Movies');

    expect(pressBack()).toBe(true);
    await waitFor(() => expect(view.getByLabelText('Recent activity')).toBeTruthy());

    await toBoard(view, 'This month');
    expectShowing(view, 'Movies');
  });
});

// ---------------------------------------------------------------------------

/**
 * **Re-tapping the Feed tab while the board is showing** (founder, 2026-08-30).
 *
 * The other half of the complaint the hardware-Back handler answers, and the half iOS
 * has: every other tab in this app is its own root, so "press the tab you are on to get
 * back to the top of it" is a habit only this one broke — Leaderboard is a mode of the
 * route, so the press had nothing to pop and left the reader on the board.
 *
 * Both directions are asserted, because the second is what keeps this bounded: a press
 * that arrives while the reader is on *another* tab must change nothing, or coming back
 * to Feed would stop returning you to the board you left.
 */
describe('re-tapping the Feed tab', () => {
  it('returns to the Feed root from the board', async () => {
    const view = await open();
    await toBoard(view);

    pressFeedTab();

    await waitFor(() => expect(view.getByLabelText('Recent activity')).toBeTruthy());
    expectNoBoard(view);
  });

  it('changes nothing when the reader is already on the Feed root', async () => {
    const view = await open();
    expect(view.getByLabelText('Recent activity')).toBeTruthy();

    pressFeedTab();

    await waitFor(() => expect(view.getByLabelText('Recent activity')).toBeTruthy());
    expect(view.getByLabelText('Feed')).toBeTruthy();
  });

  it('does not leave the board when the press arrives from another tab', async () => {
    // `tabPress` fires for the Feed tab whether or not it was the one showing. Only the
    // already-selected case is this feature; the other is somebody navigating here.
    const view = await open();
    await toBoard(view);
    mockNavigation.focused = false;

    pressFeedTab();

    await waitFor(() => expectShowing(view, 'All time'));
  });

  it('keeps the remembered timeframe, exactly as Back does', async () => {
    const view = await open();
    await toBoard(view);
    await chooseTimeframe(view, 'All time', 'This month');

    pressFeedTab();
    await waitFor(() => expect(view.getByLabelText('Recent activity')).toBeTruthy());

    await toBoard(view, 'This month');
  });

  it('does not record a second leaderboard view for the return trip', async () => {
    // Leaving the board is not a decision to look at it, whichever way the reader
    // leaves — the same rule the Back handler follows by calling setMode directly.
    const view = await open();
    await toBoard(view);
    const views = () =>
      mockTrack.mock.calls.filter(
        ([event]) => (event as { name: string }).name === 'leaderboard_viewed',
      ).length;
    expect(views()).toBe(1);

    pressFeedTab();
    await waitFor(() => expect(view.getByLabelText('Recent activity')).toBeTruthy());

    expect(views()).toBe(1);
  });
});

// ---------------------------------------------------------------------------

/**
 * **The content header's left gutter** (founder physical finding).
 *
 * TRENDING NOW was inset and THIS MONTH ▼ was flush against the screen edge, because
 * `SectionHeader` pads itself and a section-sized `MediumSelector` deliberately does
 * not. The assertion is the sum of every horizontal inset from the control up to the
 * root, which is the only version of "where does this sit on the page" that cannot be
 * satisfied by moving the padding somewhere else.
 */
describe('the content header gutter', () => {
  const leftInsetOf = (node: { parent: unknown; props: Record<string, unknown> } | null) => {
    let total = 0;
    let current = node;
    while (current) {
      const style = (StyleSheet.flatten(current.props.style) ?? {}) as ViewStyle;
      total += Number(style.paddingLeft ?? style.paddingHorizontal ?? 0);
      current = current.parent as typeof current;
    }
    return total;
  };

  it('puts the category dropdown and the heading on the page gutter', async () => {
    const view = await open();
    await toBoard(view);

    expect(leftInsetOf(view.getByTestId('leaderboard-category'))).toBe(theme.layout.gutter);
    expect(leftInsetOf(view.getByText(asDrawn('Leaderboard')))).toBe(theme.layout.gutter);
  });

  /**
   * The obvious fix — a gutter on the row itself — would have doubled TRENDING NOW to
   * 32, because `SectionHeader` already carries one. So the row stays unpadded on the
   * left and the inset belongs to the board's occupant alone. Read off the toggle,
   * which is in that row in both modes and is the one thing on it that pads itself
   * nowhere.
   */
  it('leaves the row itself unpadded, so the heading opposite is not doubled', async () => {
    const view = await open();
    expect(leftInsetOf(view.getByLabelText('Feed mode'))).toBe(0);

    await toBoard(view);
    expect(leftInsetOf(view.getByLabelText('Feed mode'))).toBe(0);
  });
});

// ---------------------------------------------------------------------------

/**
 * **People, the third mode** (founder tranche 2026-09-08, §§A2, A3, A15).
 *
 * People was a category of For You and is now a peer of Feed and Leaderboard, reached by
 * the same control. What this file owns is the *mode*: that the control has three cells and
 * still fits, that People replaces the content area exactly as the board does, that the two
 * handlers written for two modes work for three, and that a contextual CTA can open it.
 *
 * The suggestion lists themselves are `PeopleView.test.tsx`, and the privacy rules behind
 * them are in `supabase/tests/`. Nothing here reaches for either.
 */
const toPeople = async (view: View) => {
  await fireEvent.press(view.getByLabelText('People'));
  await waitFor(() => expect(view.getByLabelText('Discover people')).toBeTruthy());
};

describe('the People mode', () => {
  it('is a third cell in the same control, not a fourth tab', async () => {
    const view = await open();

    // One control, three cells, and the group keeps the name it had.
    const group = view.getByLabelText('Feed mode');
    expect(group.props.accessibilityRole).toBe('radiogroup');
    expect(view.getByLabelText('Feed')).toBeTruthy();
    expect(view.getByLabelText('Leaderboard')).toBeTruthy();
    expect(view.getByLabelText('People')).toBeTruthy();
  });

  /**
   * §A3: the heading sits where the timeframe selector sits, in the content header row, and
   * it is **not a dropdown** — there is no header-level choice to make yet, and a chevron
   * that opens nothing is a control that lies. A `MediumSelector` announces itself as
   * "Showing X"; a `SectionHeader` does not, which is what this asserts without depending
   * on a glyph.
   */
  it('draws its heading in the content header row, with no chevron', async () => {
    const view = await open();
    await toPeople(view);

    expect(view.queryByLabelText('Showing Discover people')).toBeNull();
    expect(view.getByLabelText('Discover people')).toBeTruthy();
    // DISCOVER PEOPLE replaced PEOPLE YOU MAY KNOW (founder, UI consistency sprint,
    // 2026-11-10): the same uppercase Maroon label as the other Feed modes' headings.
    expect(view.getByText(asDrawn('Discover people'))).toBeTruthy();
    expect(view.queryByText('PEOPLE YOU MAY KNOW')).toBeNull();
    expect(view.queryByLabelText('People you may know')).toBeNull();
  });

  it('replaces the content area, Trending and Activity included', async () => {
    const view = await open();
    await toPeople(view);

    expect(view.queryByLabelText('Recent activity')).toBeNull();
    expectNoBoard(view);
  });

  it('leaves the feed exactly where it was on the way back', async () => {
    const view = await open();
    await toPeople(view);

    await fireEvent.press(view.getByLabelText('Feed'));

    await waitFor(() => expect(view.getByLabelText('Recent activity')).toBeTruthy());
    expect(view.queryByLabelText('Discover people')).toBeNull();
  });

  it('leaves the bell reachable, like every other mode', async () => {
    const view = await open();
    await toPeople(view);
    expect(view.getByLabelText(/^Notifications/)).toBeTruthy();
  });
});

/**
 * The two handlers that were written when there were two modes.
 *
 * Both said "is the board showing"; both now say "is the Feed showing". A People mode that
 * Android's Back closed the app from, or that re-tapping the tab could not leave, would be
 * the founder's original physical bug reintroduced by a feature that had nothing to do
 * with it.
 */
describe('leaving People the two ways a mode can be left', () => {
  it('returns to the Feed on hardware Back, and consumes the press', async () => {
    const view = await open();
    await toPeople(view);

    expect(pressBack()).toBe(true);

    await waitFor(() => expect(view.getByLabelText('Recent activity')).toBeTruthy());
  });

  it('returns to the Feed root on a re-tap of the tab', async () => {
    const view = await open();
    await toPeople(view);

    pressFeedTab();

    await waitFor(() => expect(view.getByLabelText('Recent activity')).toBeTruthy());
  });
});

/**
 * **Arriving on People from somewhere else** (§A15).
 *
 * The end of onboarding and an empty Feed both send somebody here to find people, and
 * `show=people` is how they say so. The second test is the one that matters: a tab stays
 * mounted, so an initial-state read alone opens nothing for a reader who has already been
 * to the Feed — which is every reader who has just looked at an empty one.
 */
describe('arriving to find people', () => {
  it('opens on People when sent here for that, and consumes the parameter', async () => {
    mockParams = { show: 'people', from: 'onboarding' };
    const view = await open();

    await waitFor(() => expect(view.getByLabelText('Discover people')).toBeTruthy());
    expect(mockSetParams).toHaveBeenCalledWith({ show: undefined, from: undefined });
    expect(mockRouterSetParams).not.toHaveBeenCalled();
    expect(mockTrack).toHaveBeenCalledWith({
      name: 'people_suggestions_viewed',
      props: { source: 'onboarding', mode: 'mutuals' },
    });
  });

  it('opens People on an already-mounted tab, and lets go afterwards', async () => {
    const view = await open();
    expect(view.getByLabelText('Recent activity')).toBeTruthy();

    mockParams = { show: 'people', from: 'sparse_feed' };
    await view.rerender(<FeedScreen />);

    await waitFor(() => expect(view.getByLabelText('Discover people')).toBeTruthy());
    expect(mockTrack).toHaveBeenCalledWith({
      name: 'people_suggestions_viewed',
      props: { source: 'sparse_feed', mode: 'mutuals' },
    });

    // Not stuck: the consumed parameter does not put People back on the next render.
    mockParams = {};
    await fireEvent.press(view.getByLabelText('Feed'));
    await waitFor(() => expect(view.getByLabelText('Recent activity')).toBeTruthy());
    await view.rerender(<FeedScreen />);
    expect(view.getByLabelText('Recent activity')).toBeTruthy();
  });

  it('opens on Feed when nobody asked for People', async () => {
    const view = await open();

    expect(view.getByLabelText('Recent activity')).toBeTruthy();
    expect(mockSetParams).not.toHaveBeenCalled();
  });

  /**
   * A value a stranger typed into a URL is not a `source`. The property is a closed set of
   * four words, so an unrecognised one falls back to the permanent mode's own source rather
   * than being sent through to the vendor.
   */
  it('does not pass an unrecognised source through to analytics', async () => {
    mockParams = { show: 'people', from: 'wherever' };
    await open();

    await waitFor(() =>
      expect(mockTrack).toHaveBeenCalledWith({
        name: 'people_suggestions_viewed',
        props: { source: 'people', mode: 'mutuals' },
      }),
    );
  });

  it('records the view on the toggle too, named as the permanent mode', async () => {
    const view = await open();
    mockTrack.mockClear();
    await toPeople(view);

    expect(mockTrack).toHaveBeenCalledWith({
      name: 'people_suggestions_viewed',
      props: { source: 'people', mode: 'mutuals' },
    });

    // And not again on the way back, which is the rule `leaderboard_viewed` follows.
    mockTrack.mockClear();
    await fireEvent.press(view.getByLabelText('Feed'));
    expect(mockTrack).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------

/**
 * **One heading for the whole tab** (header consistency, founder spec 2026-11-22).
 *
 * Production drew TRENDING NOW, LEADERBOARD and DISCOVER PEOPLE at three sizes: the last two
 * shrank to fit their line and the first did not. Every one is now `FeedHeading` — the same
 * Maroon section heading (13pt since the heading system, 2026-11-22), the same 130%
 * text-size ceiling, and nothing shrunk — and RECENT ACTIVITY is that same type in its
 * secondary place.
 */
describe('the Feed headings', () => {
  const styleOf = (node: { props: { style?: unknown } }) =>
    StyleSheet.flatten(node.props.style as TextStyle) as TextStyle;
  const sizeOf = (node: { props: { style?: unknown } }) => styleOf(node).fontSize;

  /** Everything about a heading that has to match its neighbours. */
  const treatment = (node: { props: Record<string, unknown> & { style?: unknown } }) => {
    const style = styleOf(node);
    return {
      fontSize: style.fontSize,
      lineHeight: style.lineHeight,
      fontFamily: style.fontFamily,
      letterSpacing: style.letterSpacing,
      color: style.color,
      maxFontSizeMultiplier: node.props.maxFontSizeMultiplier,
      numberOfLines: node.props.numberOfLines,
      adjustsFontSizeToFit: node.props.adjustsFontSizeToFit,
    };
  };

  // New layout (§68 A2): DM Serif Display 22/28 in primary ink. Minimal: the 13pt Maroon label.
  const SHARED = {
    fontSize: (HONEY ? theme.typography.title2 : theme.typography.sectionHeading).fontSize,
    lineHeight: (HONEY ? theme.typography.title2 : theme.typography.sectionHeading).lineHeight,
    fontFamily: (HONEY ? theme.typography.title2 : theme.typography.sectionHeading).fontFamily,
    letterSpacing: (HONEY ? theme.typography.title2 : theme.typography.sectionHeading)
      .letterSpacing,
    color: HONEY ? editorial.ink : theme.semantic.action,
    maxFontSizeMultiplier: 1.3,
    numberOfLines: undefined,
    adjustsFontSizeToFit: undefined,
  };
  // On the Wine shelf (§68, site v9) the heading takes the shelf's cream, in either mode.
  const ON_SHELF = HONEY
    ? { ...SHARED, color: wineSurfaceTheme('shelf', theme.scheme).scheme==='light'?editorial.ink:wineSurfaceTheme('shelf', theme.scheme).text.primary }
    : SHARED;

  it('draws TRENDING NOW, then one rule and RECENT ACTIVITY, in the one heading style', async () => {
    mockTrendingItems = [
      {
        mediaItemId: 'film-1',
        kind: 'movie',
        rank: 0,
        popularity: 90,
        title: 'A Film',
        year: 2026,
        posterPath: '/a.jpg',
      },
    ];
    const view = await open();

    await waitFor(() => expect(view.getAllByText(asDrawn('Trending now')).length).toBeGreaterThan(0));
    expect(treatment(view.getAllByText(asDrawn('Trending now'))[0]!)).toEqual(ON_SHELF);
    // The Feed's separator under the shelf, then the heading in the same type.
    const heading = view.getByText(asDrawn('Recent activity'));
    expect(treatment(heading)).toEqual(SHARED);
    expect(view.getByLabelText('Recent activity').props.accessibilityRole).toBe('header');
    expect(view.queryByText('FOLLOWER ACTIVITY')).toBeNull();
    const start = view.getByTestId('feed-activity-start');
    if (HONEY) {
      // §68 A3/A4: the heading row and the tilted rail share one band on the ribbed glass,
      // which ends in one fade; that fade is the whole gap to Recent activity. No curtain,
      // no extra 24 + 24, no rule.
      const band = view.getByTestId('feed-trending-band');
      expect(within(band).getByTestId('feed-content-header')).toBeTruthy();
      expect(within(band).getByTestId('poster-shelf-tilted')).toBeTruthy();
      const glass = within(band).getByTestId('trending-glass', { includeHiddenElements: true });
      expect(glass.props.pointerEvents).toBe('none');
      expect(glass.props.accessibilityElementsHidden).toBe(true);
      const fade = StyleSheet.flatten(
        within(band).getByTestId('trending-glass-fade', { includeHiddenElements: true }).props
          .style,
      ) as ViewStyle & { experimental_backgroundImage?: string };
      // The curtain is kept: the one fade, at its full height, into the page colour.
      expect(fade.height).toBeCloseTo(GLASS_FADE*1.1);
      expect(fade.experimental_backgroundImage).toContain(`${theme.surface.base})`);
      // Extend the fade upward and keep its end fixed.
      const foot = Number(StyleSheet.flatten(band.props.style).paddingBottom);
      expect(foot).toBe(TRENDING_BAND_FOOT);
      expect(StyleSheet.flatten(view.getByTestId("feed-content-header").props.style).paddingBottom).toBe(6);
      expect(foot - GLASS_FADE).toBe(2.5);
      expect(fade.experimental_backgroundImage).toContain(' 80%');
      const startTop = Number(StyleSheet.flatten(start.props.style).paddingTop);
      const lowestEdge = TILT_STAGGER + 2.2;
      expect(TILT_ROOM_BELOW - lowestEdge).toBeGreaterThan(0);
      for (const capTop of [8.6, 6.4]) {
        const visible = TILT_ROOM_BELOW - lowestEdge + foot + startTop + capTop;
        expect(visible).toBeGreaterThanOrEqual(16.5);
        expect(visible).toBeLessThanOrEqual(54);
        expect(startTop+foot).toBeCloseTo(35.5);
        expect(visible-Number(fade.height)).toBeGreaterThan(4);
      }
      expect(start.props.children.filter(Boolean)).toHaveLength(1);
      expect(view.queryByTestId('feed-curtain')).toBeNull();
    } else {
      expect(view.queryByTestId('feed-curtain')).toBeNull();
      expect(view.queryByTestId('feed-curtain-fade')).toBeNull();
      expect(StyleSheet.flatten(start.props.style).paddingTop).toBe(theme.space[4]);
      // The rule, then the heading.
      expect(start.props.children.filter(Boolean)).toHaveLength(2);
    }
  });

  /**
   * **RECENT ACTIVITY keeps TRENDING NOW's distance to what it heads** (heading system,
   * founder brief 2026-11-22: "Recent Activity sits too close to the first Feed card").
   *
   * TRENDING NOW's line sits in the 44pt row it shares with the toggle, 13pt over the shelf,
   * whose rail keeps 4pt of room for a pressed poster: 16 to the artwork's frame, give or
   * take the half point of centring. RECENT ACTIVITY's line was 8 from the first post's
   * outline (the card's own `leading`); its wrapper now adds the heading's share.
   */
  it('puts the first post as far under RECENT ACTIVITY as the shelf is under TRENDING NOW', async () => {
    const view = await open();
    await waitFor(() => expect(view.getByText(asDrawn('Recent activity'))).toBeTruthy());
    const start = StyleSheet.flatten(view.getByTestId('feed-activity-start').props.style);

    // New layout: the serif heading's 28pt line in the 44pt row, then the tilted rail's room.
    const trending = HONEY
      ? (theme.layout.minTapTarget - theme.typography.title2.lineHeight) / 2 + TILT_ROOM
      : (theme.layout.minTapTarget - theme.typography.sectionHeading.lineHeight) / 2 +
        theme.space[1];
    const recent = Number(start.paddingBottom) + FEED_CARD.leading;
    expect(recent).toBe(theme.space[4]);
    expect(Math.abs(recent - trending)).toBeLessThanOrEqual(1);
  });

  it('draws no rule above RECENT ACTIVITY when there is no shelf to divide it from', async () => {
    mockTrendingItems = [];
    const view = await open();
    await waitFor(() => expect(view.getByText(asDrawn('Recent activity'))).toBeTruthy());
    const start = view.getByTestId('feed-activity-start');
    // The heading alone: one child, the header row.
    expect(within(start).getByLabelText('Recent activity').props.accessibilityRole).toBe('header');
    expect(start.props.children.filter(Boolean)).toHaveLength(1);
    expect(view.queryByText(asDrawn('Trending now'))).toBeNull();
    // No shelf, no curtain, in either layout.
    expect(view.queryByTestId('feed-curtain')).toBeNull();
    expect(view.queryByTestId('feed-curtain-fade')).toBeNull();
  });

  it('names the board LEADERBOARD in the same style, once, beside the mode toggle', async () => {
    const view = await open();
    await toBoard(view);
    expect(view.getAllByText(asDrawn('Leaderboard'))).toHaveLength(1);
    const heading = view.getByText(asDrawn('Leaderboard'));
    expect(treatment(heading)).toEqual(SHARED);
    const row = view.getByTestId('feed-content-header');
    expect(within(row).getByText(asDrawn('Leaderboard'))).toBeTruthy();
    expect(within(row).getByLabelText('Feed mode')).toBeTruthy();
  });

  it('names People DISCOVER PEOPLE in the same style, not shrunk to fit', async () => {
    const view = await open();
    await toPeople(view);
    expect(treatment(view.getByText(asDrawn('Discover people')))).toEqual(SHARED);
    expect(sizeOf(view.getByText(asDrawn('Discover people')))).toBe(HONEY ? 22 : 13);
  });
});

// ---------------------------------------------------------------------------

/**
 * **The board's controls** (founder brief 2026-11-23, and its layout correction).
 *
 *     LEADERBOARD                              [Feed] [Trophy] [People]
 *     All Titles ▾                          [ All time | This month ]
 *
 * A compact two-row header. The filter icon, its count and the "All Titles · This month"
 * line are gone, and so is the combined sheet. The category is a quiet `MediumSelector`
 * (`filter` size) and the timeframe is `CompactSwitch`; LEADERBOARD is the one heading, in
 * the toggle's row as TRENDING NOW and DISCOVER PEOPLE are.
 */
describe('the board controls', () => {
  it('draws no filter icon, no count and no summary line', async () => {
    const view = await open();
    await toBoard(view);
    await chooseMetric(view, 'Movies');
    await chooseTimeframe(view, 'All time', 'This month');

    expect(view.queryByTestId('leaderboard-filter-button')).toBeNull();
    expect(view.queryByTestId('leaderboard-filter-button-count')).toBeNull();
    expect(view.queryByTestId('leaderboard-filter-summary')).toBeNull();
    expect(view.queryByLabelText(/^Leaderboard filters/)).toBeNull();
    expect(view.queryByText(/ · /)).toBeNull();
    expect(view.queryByLabelText(/filters/i)).toBeNull();
  });

  it('puts the category on the left and the timeframe on the right of one row, under the heading row', async () => {
    const view = await open();
    await toBoard(view);
    const controls = view.getByTestId('leaderboard-controls');
    expect(within(controls).getByTestId('leaderboard-category')).toBeTruthy();
    expect(within(controls).getByTestId('leaderboard-timeframe')).toBeTruthy();

    // Tree order is reading order: the heading, the mode toggle, the controls, the rows.
    const order = view.root!
      .queryAll(
        (node) =>
          (node.props.accessibilityRole === 'header' && node.props.accessibilityLabel === 'Leaderboard') ||
          node.props.accessibilityLabel === 'Feed mode' ||
          node.props.testID === 'leaderboard-controls' ||
          node.props.testID === 'leaderboard-content',
      )
      .map((node) => node.props.testID ?? node.props.accessibilityLabel);
    expect(order.filter((x, i) => order.indexOf(x) === i)).toEqual([
      'Leaderboard',
      'Feed mode',
      'leaderboard-controls',
      'leaderboard-content',
    ]);
    expect(view.queryByTestId('leaderboard-heading')).toBeNull();
  });

  it('keeps the controls out of the heading row, and the heading out of the controls', async () => {
    const view = await open();
    await toBoard(view);
    const row = view.getByTestId('feed-content-header');
    expect(within(row).queryByTestId('leaderboard-category')).toBeNull();
    expect(within(row).queryByTestId('leaderboard-timeframe')).toBeNull();
    expect(within(view.getByTestId('leaderboard-controls')).queryByText(asDrawn('Leaderboard'))).toBeNull();
  });

  it('closed, the dropdown always names the category showing', async () => {
    const view = await open();
    await toBoard(view);
    for (const label of ['Movies', 'TV Shows', 'Reviews', 'All Titles']) {
      await chooseMetric(view, label);
      expect(within(view.getByTestId('leaderboard-category')).getByText(label)).toBeTruthy();
      expect(view.queryByTestId('leaderboard-category-menu')).toBeNull();
    }
  });

  it('marks the category showing in the open menu', async () => {
    const view = await open();
    await toBoard(view);
    await chooseMetric(view, 'TV Shows');
    const menu = await openCategories(view);
    expect(
      menu
        .getAllByRole('menuitem')
        .map((item) => [item.props.accessibilityLabel, Boolean(item.props.accessibilityState?.selected)]),
    ).toEqual([
      ['All Titles', false],
      ['Movies', false],
      ['TV Shows', true],
      ['Reviews', false],
    ]);
  });

  it('treats re-choosing the category or timeframe on screen as no change', async () => {
    const view = await open();
    await toBoard(view);
    await waitFor(() => expect(mockRpc).toHaveBeenCalledWith('leaderboard', expect.anything()));
    const reads = mockRpc.mock.calls.length;
    const menu = await openCategories(view);
    await fireEvent.press(menu.getByRole('menuitem', { name: 'All Titles' }));
    await fireEvent.press(
      within(view.getByTestId('leaderboard-timeframe')).getByRole('radio', { name: 'All time' }),
    );
    expect(mockRpc.mock.calls.length).toBe(reads);
    expect(mockPrefWrites).toHaveLength(0);
    expect(
      mockTrack.mock.calls.filter(
        ([event]) => (event as { name: string }).name === 'leaderboard_metric_selected',
      ),
    ).toHaveLength(0);
  });

  it('draws neither timeframe as an active filter: one chosen half, Maroon on Parchment', async () => {
    const view = await open();
    await toBoard(view);
    const cells = within(view.getByTestId('leaderboard-timeframe')).getAllByRole('radio');
    expect(cells.map((cell) => Boolean(cell.props.accessibilityState?.selected))).toEqual([
      true,
      false,
    ]);
    expect(view.queryByTestId(/count/)).toBeNull();
  });
});

describe('existing-account refresh on Feed',()=>{
 beforeEach(()=>{mockReturning=true});
 afterEach(()=>{mockReturning=false});
 it('only starts on an affirmative claim, and returns to Feed after the final page',async()=>{
  if(!HONEY)return;
  const view=await renderWithProviders(<FeedScreen/>);
  await view.findByText('What’s new · 1 of 4');
  expect(view.queryByText('Skip')).toBeNull();
  for (const label of ['Next','Next','Next','Done']) {
    await fireEvent.press(view.getByText(label));
  }
  expect(view.queryByText(/What’s new ·/)).toBeNull();
  expect(mockRpc).toHaveBeenCalledWith('claim_refresh21',{p_viewer:'user-1'});
  expect(view.getByLabelText('Feed')).toBeTruthy();
 });
 it('does not claim when navigated by link',async()=>{
  mockParams={show:'people'};
  const view=await open();
  expect(view.queryByText(/What’s new ·/)).toBeNull();
  expect(mockRpc.mock.calls.some(([k])=>k==='claim_refresh21')).toBe(false);
 });
 it('yields to a new deep link',async()=>{
    if(!HONEY)return;
    const view=await renderWithProviders(<FeedScreen/>);
    await view.findByText('What’s new · 1 of 4');
    // show=people arrives on this route (the router's setParams on a mounted tab).
    mockParams = { show: 'people', from: 'onboarding' };
    await view.rerender(<FeedScreen />);
    await waitFor(() => expect(view.getByLabelText('Discover people')).toBeTruthy());
    expect(view.queryByText(/What’s new ·/)).toBeNull();
    expect(mockSetParams).toHaveBeenCalledWith({ show: undefined, from: undefined });

    // Consumed, then a later focus: still not over the page.
    mockParams = {};
    await view.rerender(<FeedScreen />);
    mockNavigation.focused = false;
    await view.rerender(<FeedScreen />);
    mockNavigation.focused = true;
    await view.rerender(<FeedScreen />);
    await act(async () => {});
    expect(view.queryByText(/What’s new ·/)).toBeNull();
    expect(view.getByLabelText('Discover people')).toBeTruthy();
    expect(mockRpc.mock.calls.filter(([k])=>k==='claim_refresh21')).toHaveLength(1);
  });
});

