import { act, fireEvent, waitFor, within } from '@testing-library/react-native';
import { Alert, StyleSheet } from 'react-native';

import { ProfileIdentity } from '@/features/profile/ProfileIdentity';
import { renderWithProviders } from '@/test-utils/render';
import { StatRow } from '@/ui/components';

// Not colocated with the screen: everything under app/ is pulled into the bundle by
// expo-router's require.context, which has no exclusion for test files. See
// app-directory.test.ts.
import ProfileActivityScreen from '../../../app/activity/by/[userId]';
import ProfileScreen from '../../../app/(tabs)/profile';
import EditProfileScreen from '../../../app/settings/profile';
import { HONEY } from '@/ui/tokens/wine';

/** A profile heading as drawn: serif sentence case in the new layout (§68 A2), the label in the minimal one. */
const asDrawn = (title: string) => (HONEY ? title : title.toUpperCase());

/**
 * **§65.2 #04, the owner's profile in the new layout** (L3d), plus the enlarged-text reflow
 * from §65 QA. The harness is ProfileScreen.test.tsx's; the layout switch is a live getter
 * so one file covers the new layout and the minimal one.
 */
let mockHoney = true;
jest.mock('@/ui/tokens/wine', () => {
  const actual = jest.requireActual('@/ui/tokens/wine');
  return Object.defineProperty({ ...actual }, 'HONEY', { get: () => mockHoney });
});

let mockWindow = { width: 390, height: 844, scale: 3, fontScale: 1 };
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => mockWindow,
}));

/** The catalogue search the cover sheet runs, and the owner's public reviews. */
let mockSearch: Record<string, unknown>[] = [];
let mockNotes: Record<string, unknown>[] = [];
let mockParams: Record<string, string> = {};

const mockTables: Record<string, unknown[]> = {};
/**
 * Tables whose reads come back as a Postgres error.
 *
 * A stand-in that can only succeed can only test half a screen, and the half it cannot
 * test is the one the founder's TestFlight build was stuck in: every surface here holds
 * `data ?? []`, so a failed read and an empty account are the same value by the time the
 * render sees them.
 */
const mockFailing = new Set<string>();
/** Reads served per table, so a retry can be shown to have re-issued a real request. */
const mockReads: Record<string, number> = {};
/**
 * A PostgREST error to answer with, by table (single-row reads) or RPC name (L3m): 42703 for a
 * backend without the cover column, 08006 for a dropped connection.
 */
const mockErrors: Record<string, { code: string; message: string }> = {};
/** Every other RPC the screen made, in order — a reaction, for one. */
const mockRpcCalls: { name: string; args: Record<string, unknown> }[] = [];
/** What an RPC answers when a test sets one: `feed_watch_scores`, for the watch numbers. */
const mockRpcData: Record<string, unknown> = {};
// Recorded, because where the gear leads is a decision this screen makes.
const mockPush = jest.fn();

jest.mock('@/lib/supabase', () => ({
  supabase: {
    /**
     * `profile_title_counts` answers from the same tables the screen's other reads use, so a
     * test that seeds rankings or watched rows sees the stat row the server would draw:
     * distinct titles across both, films as Movies and seasons as TV (20260917001600). It
     * fails with the rankings read, because both are the one "your counts" request to the
     * reader, and the fallback tests below are about that request.
     */
    rpc: (name: string, args: { p_user?: string } = {}) => {
      if (name !== 'profile_title_counts') {
        mockRpcCalls.push({ name, args });
        if (name === 'search_titles') return Promise.resolve({ data: mockSearch, error: null });
        if (mockErrors[name]) return Promise.resolve({ data: null, error: mockErrors[name] });
        if (name === 'public_reviews_v2')
          return Promise.resolve({ data: mockNotes, error: null });
        if (name in mockRpcData)
          return Promise.resolve({ data: mockRpcData[name], error: null });
        return Promise.resolve({ data: null, error: null });
      }
      mockReads[name] = (mockReads[name] ?? 0) + 1;
      if (mockFailing.has('rankings') || mockFailing.has(name)) {
        return Promise.resolve({ data: null, error: { message: 'offline' } });
      }
      const kindOf = new Map<string, string>();
      const mine = (row: Record<string, unknown>) => row.user_id === args.p_user;
      for (const row of (mockTables.rankings ?? []) as Record<string, unknown>[]) {
        if (mine(row)) {
          kindOf.set(
            String(row.media_item_id),
            row.category === 'tv_seasons' ? 'season' : 'movie',
          );
        }
      }
      for (const row of (mockTables.user_media ?? []) as Record<string, unknown>[]) {
        if (!mine(row)) continue;
        const item = row.media_items as { kind?: string } | undefined;
        kindOf.set(String(row.media_item_id), item?.kind ?? 'movie');
      }
      const kinds = [...kindOf.values()];
      return Promise.resolve({
        data: [
          {
            movies: kinds.filter((kind) => kind === 'movie').length,
            tv: kinds.filter((kind) => kind === 'season').length,
          },
        ],
        error: null,
      });
    },
    from: (table: string) => {
      /**
       * Predicates rather than a column→value map, because `in` filters too now.
       *
       * The stand-in used to swallow `in`, `order` and `limit`, which made the one
       * bug this screen actually shipped untestable: Recent activity was the follow
       * feed's newest-30 window filtered down to oneself, so a busier follow set
       * pushed one's own history out of the window — behaviour that only exists
       * once ordering and the limit are real.
       */
      const filters: ((row: Record<string, unknown>) => boolean)[] = [];
      /**
       * A LIST of keys, not one (20260901000100). The feed's canonical order is three
       * keys deep — `causal_at desc, causal_step asc, id asc` — and a stand-in that
       * kept only the last one answered in id order, which is the shape of "no order at
       * all" wearing a sort. Applied in reverse with a stable sort, which is how a
       * multi-key comparison is expressed with the one Array.sort gives you.
       */
      const sorts: { column: string; ascending: boolean }[] = [];
      let max: number | null = null;
      const rows = () => {
        const matched = (mockTables[table] ?? []).filter((row) =>
          filters.every((keep) => keep(row as Record<string, unknown>)),
        ) as Record<string, unknown>[];
        for (const { column, ascending } of [...sorts].reverse()) {
          matched.sort((a, b) => {
            const left = String(a[column] ?? '');
            const right = String(b[column] ?? '');
            return ascending ? left.localeCompare(right) : right.localeCompare(left);
          });
        }
        return max === null ? matched : matched.slice(0, max);
      };
      const answer = () => {
        mockReads[table] = (mockReads[table] ?? 0) + 1;
        return mockFailing.has(table)
          ? Promise.resolve({
              // Shaped like PostgREST's, and never shown to anybody: what the screen may
              // say about it is "check your connection", which is the whole point.
              data: null,
              error: { code: '08006', message: 'connection failure' },
              count: null,
            })
          : Promise.resolve({ data: rows(), error: null, count: rows().length });
      };
      const chain = {
        select: () => chain,
        eq: (column: string, value: unknown) => {
          filters.push((row) => row[column] === value);
          return chain;
        },
        in: (column: string, values: unknown[]) => {
          filters.push((row) => values.includes(row[column]));
          return chain;
        },
        // The goals read bounds its year with these. Without them it threw, so Goals
        // sat in its error state in every test here and its sheet could not be opened.
        gte: (column: string, value: string) => {
          filters.push((row) => String(row[column] ?? '') >= value);
          return chain;
        },
        lte: (column: string, value: string) => {
          filters.push((row) => String(row[column] ?? '') <= value);
          return chain;
        },
        // Both return the chain rather than the answer, because the queries on
        // this screen end on different links: the watchlist on `order`, the
        // feed on `limit`. The chain is itself thenable, so awaiting either
        // works.
        limit: (count: number) => {
          max = count;
          return chain;
        },
        order: (column: string, options?: { ascending?: boolean }) => {
          sorts.push({ column, ascending: options?.ascending ?? true });
          return chain;
        },
        maybeSingle: () => {
          mockReads[table] = (mockReads[table] ?? 0) + 1;
          return Promise.resolve(
            mockErrors[table]
              ? { data: null, error: mockErrors[table] }
              : { data: rows()[0] ?? null, error: null },
          );
        },
        then: (resolve: (value: unknown) => unknown) => answer().then(resolve),
      };
      return chain;
    },
  },
  startSessionRefresh: () => () => {},
}));

/**
 * The awards shelf, as its heading and its one control.
 *
 * Doubled rather than rendered, because the real section runs the twenty-track fact read
 * — eight tables through `read-all`'s keyset helpers — and this file's Supabase stand-in
 * is a filter-and-sort over fixture arrays with no `or`/`gt` on it. Teaching it those
 * would be building a second database to assert that a section sits above Goals.
 * `ProfileAwards.test.tsx` covers the section itself, against a doubled query.
 *
 * The heading is spelled as `SectionHeader` renders it — upper-cased — so a test looking
 * for the shelf is looking for the string a reader would see.
 */
jest.mock('@/features/awards/ProfileAwards', () => {
  const { Pressable, Text, View } = jest.requireActual('react-native');
  return {
    ProfileAwards: ({
      onSeeAll,
      headingSize,
    }: {
      onSeeAll: () => void;
      headingSize?: string;
    }) => (
      // Carries the heading size the Profile tab asked for, so the 15pt test can read it.
      <View testID={`awards-heading-${headingSize ?? 'standard'}`}>
        <Text>bingd AWARDS</Text>
        <Pressable accessibilityRole="button" onPress={onSeeAll}>
          <Text>See all</Text>
        </Pressable>
      </View>
    ),
  };
});

/** See the `useNavigation` stand-in below. */
const mockTabPress: (() => void)[] = [];
const mockNavigation = {
  focused: true,
  addListener: (event: string, handler: () => void) => {
    if (event === 'tabPress') mockTabPress.push(handler);
    return () => {};
  },
  isFocused: () => mockNavigation.focused,
};

jest.mock('expo-router', () => ({
  // The tab bar, captured rather than mounted: the screen subscribes to its navigator's
  // `tabPress`, and `pressTab` calls what it subscribed with, which is exactly what React
  // Navigation does with it. `focused` is mutable because "already-selected" is the whole
  // of the contract.
  useNavigation: () => mockNavigation,
  // The inbox query refetches when the screen it is on regains focus, so anything
  // rendering a bell reaches for this. A no-op here: focus is not what these test.
  useFocusEffect: () => {},
  useRouter: () => ({ push: mockPush, back: () => {} }),
  Stack: { Screen: ({ options }: { options?: { headerRight?: () => React.ReactNode } }) => options?.headerRight?.() ?? null },
  // No params, which is how this tab is reached everywhere except from an award
  // notification — that one arrives as `?awards=1` and opens the sheet on mount
  // (`features/notifications/routing.ts`). These tests are about the tab itself, so
  // they assert the ordinary arrival.
  useLocalSearchParams: () => mockParams,
}));

// Edit profile's guard for unsaved edits: recorded, so a test can see it still holds them.
let mockGuardOn = false;
jest.mock('expo-router/react-navigation', () => ({
  usePreventRemove: (prevent: boolean) => {
    mockGuardOn = prevent;
  },
}));
// An image pipeline and a permission dialog, neither of which is what this is about.
jest.mock('@/features/profile/AvatarPicker', () => ({ AvatarPicker: () => null }));

jest.mock('@/features/auth', () => ({
  useCurrentProfile: () => ({
    id: 'user-1',
    username: 'sai',
    display_name: 'Sai',
    // Present, because where the bio is drawn is one of the things this file asserts.
    bio: 'Films, mostly.',
    avatar_path: null,
    avatarUri: null,
    // Two of the five, so this file can assert both halves at once: the ones that are
    // set are drawn, and the three that are not leave nothing behind.
    link_instagram: 'sai',
    link_tiktok: null,
    link_youtube: null,
    link_x: null,
    link_website: 'https://example.com',
  }),
}));

const movie = (id: string, title: string) => ({
  id,
  title,
  release_date: '2010-01-01',
  poster_path: null,
  genres: ['Drama'],
  runtime_minutes: 120,
  kind: 'movie',
});

const rankedRow = (id: string, position: number) => ({
  media_item_id: id,
  position,
  bucket: 'loved',
  category: 'movies',
  user_id: 'user-1',
  media_items: movie(id, `Film ${id}`),
});

beforeEach(() => {
  mockHoney = true;
  mockWindow = { width: 390, height: 844, scale: 3, fontScale: 1 };
  mockSearch = [];
  mockNotes = [];
  mockParams = {};
  mockRpcCalls.length = 0;
  mockPush.mockReset();
  mockFailing.clear();
  for (const key of Object.keys(mockReads)) delete mockReads[key];
  for (const key of Object.keys(mockErrors)) delete mockErrors[key];
  for (const key of Object.keys(mockRpcData)) delete mockRpcData[key];
  for (const key of Object.keys(mockTables)) delete mockTables[key];
  mockTables.follows = [];
  mockTables.rankings = [];
  mockTables.user_media = [];
  mockTables.watchlist = [];
  mockTables.feed_events = [];
});

/** The owner's Edit profile, where the cover is chosen in the new layout (§68). */
const openEditor = async () => {
  const view = await renderWithProviders(<EditProfileScreen />);
  await waitFor(() => expect(view.getByDisplayValue('Sai')).toBeTruthy());
  return view;
};

const open = async () => {
  const view = await renderWithProviders(<ProfileScreen />);
  // The @handle rather than the display name: the name also appears inside
  // every activity sentence once the feed loads.
  await waitFor(() => expect(view.getByText('@sai')).toBeTruthy());
  return view;
};

/**
 * Every string the tree draws, in the order it draws them, as one string.
 *
 * Walking children rather than `JSON.stringify(view.toJSON())`, because the
 * serialised tree carries provider props that point back at themselves.
 */
const renderedText = (node: unknown): string => {
  if (typeof node === 'string') return node;
  if (Array.isArray(node)) return node.map(renderedText).join(' ');
  const children = (node as { children?: unknown[] })?.children;
  return children ? children.map(renderedText).join(' ') : '';
};

/**
 * The Try again that belongs to one could-not-load block.
 *
 * Found by walking up from that block's own title rather than by asking for the only
 * "Try again" on the page, because a screen with one failed read usually has two — the
 * whole point of this fix is that each surface answers for itself and can be recovered
 * on its own. The nearest ancestor holding both is the `EmptyState`, so bottom-up
 * cannot reach past it into a neighbour's.
 */

const withPoster = (id: string, title: string, poster: string) => ({
  ...movie(id, title),
  poster_path: poster,
});
const rankedWithArt = (id: string, position: number, poster: string) => ({
  ...rankedRow(id, position),
  media_items: withPoster(id, `Film ${id}`, poster),
});
const activityRow = (i: number) => ({
  id: `e${i}`,
  actor_id: 'user-1',
  type: 'title_ranked',
  media_item_id: `film-${i}`,
  created_at: `2026-08-${String(i + 1).padStart(2, '0')}T00:00:00Z`,
  causal_at: `2026-08-${String(i + 1).padStart(2, '0')}T00:00:00Z`,
  causal_step: 0,
  metadata: {},
  profiles: { id: 'user-1', display_name: 'Sai', username: 'sai', avatar_path: null },
  media_items: movie(`film-${i}`, `Film number ${i}`),
});
const HIDDEN = { includeHiddenElements: true } as const;

/**
 * U4 review: two same-day rankings of one film, the second viewing scored 9.1 and the first
 * 10.0. `feed_watch_scores` answers each post's own frozen score and watch number (2 and 1),
 * the read the Feed already uses.
 */
const martyEvent = (id: string, hour: string) => ({
  ...activityRow(0),
  id,
  media_item_id: 'marty',
  created_at: `2026-12-08T${hour}:00:00Z`,
  causal_at: `2026-12-08T${hour}:00:00Z`,
  media_items: {
    ...movie('marty', 'Marty Supreme'),
    release_date: '2025-12-25',
    poster_path: '/marty.jpg',
  },
});
const seedTwoMartyViewings = () => {
  mockTables.feed_events = [martyEvent('m-second', '21'), martyEvent('m-first', '18')];
  mockRpcData.feed_watch_scores = [
    { event_id: 'm-second', score: 9.1, bucket: 'loved', watch_number: 2 },
    { event_id: 'm-first', score: 10, bucket: 'loved', watch_number: 1 },
  ];
};
/** Both viewings: their watch lines, scores and poster links, as the screen draws them. */
const expectTwoMartyViewings = async (view: Awaited<ReturnType<typeof open>>) => {
  await waitFor(() => expect(view.getAllByTestId('activity-watch-label')).toHaveLength(2));
  expect(
    view.getAllByTestId('activity-watch-label').map((node) => node.props.children),
  ).toEqual(['2nd watch · 2025', '2025']);
  expect(view.getByLabelText(/^9\.1 out of 10/)).toBeTruthy();
  expect(view.getByLabelText(/^10(\.0)? out of 10/)).toBeTruthy();
  const posters = view.getAllByRole('button', { name: /^Marty Supreme, 2025/ });
  expect(posters).toHaveLength(2);
  for (const poster of posters) await fireEvent.press(poster);
  expect(mockPush.mock.calls.filter(([to]) => to === '/title/marty')).toHaveLength(2);
};

describe('the cover (§65.2 #04)', () => {
  it('is automatic from Top ranked art, never from history, with no control on it', async () => {
    mockTables.rankings = [rankedWithArt('m1', 1, '/top.jpg')];
    // Watched but unranked: history the cover must not draw from.
    mockTables.user_media = [
      {
        user_id: 'user-1',
        media_item_id: 'h1',
        media_items: withPoster('h1', 'Secret', '/history.jpg'),
      },
    ];
    const view = await open();
    await waitFor(() => expect(view.getByTestId('profile-cover-art', HIDDEN)).toBeTruthy());
    const uri = String(
      view.getByTestId('profile-cover-art', HIDDEN).props.source?.[0]?.uri ?? '',
    );
    expect(uri).toContain('top.jpg');
    expect(uri).not.toContain('history.jpg');
    // §68 (Suraj's U4 review): chosen from Edit profile, so nothing on the cover itself,
    // and one Edit profile action on the page.
    expect(view.queryByTestId('profile-cover-edit', HIDDEN)).toBeNull();
    expect(view.queryByLabelText('Edit cover image')).toBeNull();
    const cover = view.getByTestId('profile-cover', HIDDEN);
    expect(within(cover).queryAllByRole('button', HIDDEN)).toHaveLength(0);
    expect(view.queryByRole('button', { name: /^Edit profile/ })).toBeNull();
  });

  /**
   * The automatic cover is landscape where the title has a still (§68 plan: landscape art,
   * then a centred poster, then neutral). The still arrives on the same ranked read; the
   * order stays Top ranked's, so a later title's still never jumps the first title.
   */
  it('takes the first ranked title’s landscape still over its poster', async () => {
    mockTables.rankings = [
      {
        ...rankedRow('m1', 1),
        media_items: { ...withPoster('m1', 'Film m1', '/top.jpg'), backdrop_path: '/wide.jpg' },
      },
      {
        ...rankedRow('m2', 2),
        media_items: {
          ...withPoster('m2', 'Film m2', '/next.jpg'),
          backdrop_path: '/next-wide.jpg',
        },
      },
    ];
    const view = await open();
    await waitFor(() =>
      expect(
        String(view.getByTestId('profile-cover-art', HIDDEN).props.source?.[0]?.uri),
      ).toContain('wide.jpg'),
    );
    const uri = String(view.getByTestId('profile-cover-art', HIDDEN).props.source?.[0]?.uri);
    expect(uri).toMatch(/\/wide\.jpg$/);
    expect(uri).not.toContain('top.jpg');
  });

  /**
   * U4 review finding (1), the reviewer's own fixture: an owner whose first ranked title has
   * both images. Automatic draws the same w1280 landscape still a chosen cover draws, not
   * the w500 poster; the poster is only the fallback for a title with no still.
   */
  it('draws Automatic at the chosen cover’s w1280 still when the title has both images', async () => {
    mockTables.rankings = [
      {
        ...rankedRow('m1', 1),
        media_items: {
          ...withPoster('m1', 'Marty Supreme', '/qa-0.jpg'),
          backdrop_path: '/backdrop.jpg',
        },
      },
    ];
    const view = await open();
    await waitFor(() =>
      expect(
        String(view.getByTestId('profile-cover-art', HIDDEN).props.source?.[0]?.uri),
      ).toContain('backdrop.jpg'),
    );
    const uri = String(view.getByTestId('profile-cover-art', HIDDEN).props.source?.[0]?.uri);
    expect(uri).toBe('https://image.tmdb.org/t/p/w1280/backdrop.jpg');
    expect(uri).not.toContain('qa-0.jpg');
  });

  it('keeps the poster when the first ranked title has no still', async () => {
    mockTables.rankings = [
      {
        ...rankedRow('m1', 1),
        media_items: { ...withPoster('m1', 'Film m1', '/qa-0.jpg'), backdrop_path: null },
      },
    ];
    const view = await open();
    await waitFor(() =>
      expect(
        String(view.getByTestId('profile-cover-art', HIDDEN).props.source?.[0]?.uri),
      ).toContain('qa-0.jpg'),
    );
    expect(
      String(view.getByTestId('profile-cover-art', HIDDEN).props.source?.[0]?.uri),
    ).toContain('/w500/');
  });

  it('draws a neutral backdrop when nothing has art', async () => {
    const view = await open();
    await waitFor(() => expect(view.getByTestId('profile-cover-neutral', HIDDEN)).toBeTruthy());
    expect(view.queryByTestId('profile-cover-art', HIDDEN)).toBeNull();
  });

  it('draws the chosen cover over the automatic one, and offers Change and Reset', async () => {
    mockTables.rankings = [rankedWithArt('m1', 1, '/top.jpg')];
    mockTables.public_profiles = [{ id: 'user-1', cover_media_item_id: 'c1' }];
    mockTables.media_items = [{ id: 'c1', backdrop_path: '/chosen.jpg', poster_path: null }];
    const page = await open();
    await waitFor(() =>
      expect(
        String(page.getByTestId('profile-cover-art', HIDDEN).props.source?.[0]?.uri),
      ).toContain('chosen.jpg'),
    );
    await page.unmount();
    const view = await openEditor();
    await waitFor(() =>
      expect(
        String(view.getByTestId('cover-setting-art', HIDDEN).props.source?.[0]?.uri),
      ).toContain('chosen.jpg'),
    );
    await fireEvent.press(view.getByLabelText('Edit cover image'));
    expect(await view.findByText('Reset to automatic')).toBeTruthy();
    await fireEvent.press(view.getByText('Reset to automatic'));
    expect(mockRpcCalls.some((call) => call.name === 'set_profile_cover')).toBe(false);
    expect(mockGuardOn).toBe(true);
    await fireEvent.press(view.getByRole('button', { name: 'Save changes' }));
    await waitFor(() =>
      expect(mockRpcCalls.find((call) => call.name === 'set_profile_cover')?.args).toEqual({
        p_media_item_id: null,
      }),
    );
  });

  it('chooses a film or series by title, never a season, and writes it', async () => {
    mockSearch = [
      {
        id: 's1',
        kind: 'series',
        title: 'The Bear',
        release_date: '2022-06-23',
        poster_path: '/bear.jpg',
      },
      {
        id: 'se1',
        kind: 'season',
        title: 'The Bear: Season 1',
        release_date: null,
        poster_path: '/s.jpg',
      },
      {
        id: 'f1',
        kind: 'movie',
        title: 'Bearings',
        release_date: '2001-01-01',
        poster_path: null,
      },
    ];
    const view = await openEditor();
    await fireEvent.press(await view.findByLabelText('Edit cover image'));
    expect(view.queryByText('Reset to automatic')).toBeNull();
    await fireEvent.changeText(
      view.getByLabelText('Search films and series for a cover'),
      'bear',
    );
    await waitFor(
      () => expect(mockRpcCalls.some((call) => call.name === 'search_titles')).toBe(true),
      { timeout: 3000 },
    );
    // The row is one control named for the title, its year and its kind.
    const row = await view.findByLabelText(/^The Bear, 2022, Series/, HIDDEN);
    // A season and a title with no art are not offered.
    expect(view.queryByText('The Bear: Season 1', HIDDEN)).toBeNull();
    expect(view.queryByText('Bearings', HIDDEN)).toBeNull();
    await fireEvent.press(row);
    expect(mockRpcCalls.some((call) => call.name === 'set_profile_cover')).toBe(false);
    expect(mockGuardOn).toBe(true);
    await fireEvent.press(view.getByRole('button', { name: 'Save changes' }));
    await waitFor(() =>
      expect(mockRpcCalls.find((call) => call.name === 'set_profile_cover')?.args).toEqual({
        p_media_item_id: 's1',
      }),
    );
  });

  /** The owner page's pull to refresh. */
  const pull = async (view: Awaited<ReturnType<typeof open>>) => {
    const control = view
      .root!.queryAll(() => true)
      .map((node) => node as never as { props?: Record<string, any> })
      .find((node) => node.props?.refreshControl)?.props?.refreshControl;
    expect(control).toBeTruthy();
    await act(async () => {
      control.props.onRefresh();
    });
  };
  const COLUMN_MISSING = { code: '42703', message: 'column does not exist' };
  const OFFLINE = { code: '08006', message: 'connection failure' };

  it('offers no Cover control on a backend without the column (42703, L3m)', async () => {
    mockTables.rankings = [rankedWithArt('m1', 1, '/top.jpg')];
    mockErrors.public_profiles = COLUMN_MISSING;
    const view = await open();
    // The automatic cover still draws; only the impossible write is withheld.
    await waitFor(() => expect(view.getByTestId('profile-cover-art', HIDDEN)).toBeTruthy());
    await waitFor(() => expect(mockReads.public_profiles ?? 0).toBeGreaterThan(0));
    expect(view.queryByText(/Check your connection/, HIDDEN)).toBeNull();
    await view.unmount();
    // Nor does Edit profile offer the impossible write.
    const editor = await openEditor();
    await waitFor(() => expect(mockReads.public_profiles ?? 0).toBeGreaterThan(1));
    expect(editor.queryByTestId('cover-setting', HIDDEN)).toBeNull();
    expect(editor.queryByLabelText('Edit cover image')).toBeNull();
  });

  it('says a failed cover read failed, and recovers on Try again', async () => {
    mockTables.public_profiles = [{ id: 'user-1', cover_media_item_id: 'c1' }];
    mockTables.media_items = [{ id: 'c1', backdrop_path: '/chosen.jpg', poster_path: null }];
    mockErrors.public_profiles = OFFLINE;
    const view = await openEditor();
    expect((await view.findByTestId('cover-setting-source')).props.children).toBe(
      'Could not check your current cover.',
    );
    await fireEvent.press(await view.findByLabelText('Edit cover image'));
    expect(
      await view.findByText(
        'Could not check your current cover. Check your connection and try again.',
      ),
    ).toBeTruthy();
    // Not called automatic, and no Reset while the answer is unknown.
    expect(view.queryByText(/^Automatic:/)).toBeNull();
    expect(view.queryByText('Reset to automatic')).toBeNull();

    delete mockErrors.public_profiles;
    await fireEvent.press(view.getByTestId('cover-retry'));
    expect(await view.findByText('Reset to automatic')).toBeTruthy();
    expect(view.getByTestId('cover-sheet-source').props.children).toBe(
      'You chose this cover. Visitors who can see your profile see it too.',
    );
  });

  it('a pull re-reads the cover and Reviews, and a transient failure recovers', async () => {
    mockTables.public_profiles = [{ id: 'user-1', cover_media_item_id: 'c1' }];
    // One row for both reads: the cover's art, and the reviewed title Reviews names.
    mockTables.media_items = [
      {
        id: 'c1',
        kind: 'movie',
        title: 'Chosen Film',
        backdrop_path: '/chosen.jpg',
        poster_path: null,
        parent: null,
      },
    ];
    mockNotes = [
      {
        id: 'n1',
        media_item_id: 'c1',
        note: 'Still thinking about it.',
        has_spoilers: false,
        updated_at: '2026-12-01T00:00:00Z',
      },
    ];
    mockErrors.public_profiles = OFFLINE;
    mockErrors.public_reviews_v2 = OFFLINE;
    const view = await open();
    await waitFor(() => expect(mockReads.public_profiles ?? 0).toBeGreaterThan(0));
    await waitFor(() =>
      expect(mockRpcCalls.filter((call) => call.name === 'public_reviews_v2')).toHaveLength(1),
    );
    expect(view.queryByTestId('profile-reviews', HIDDEN)).toBeNull();
    expect(view.queryByTestId('profile-cover-art', HIDDEN)).toBeNull();

    delete mockErrors.public_profiles;
    delete mockErrors.public_reviews_v2;
    await pull(view);
    await waitFor(() =>
      expect(
        String(view.getByTestId('profile-cover-art', HIDDEN).props.source?.[0]?.uri),
      ).toContain('chosen.jpg'),
    );
    expect(await view.findByTestId('profile-reviews', HIDDEN)).toBeTruthy();
    expect(mockRpcCalls.filter((call) => call.name === 'public_reviews_v2')).toHaveLength(2);
  });

  it('a pull picks up a cover chosen elsewhere', async () => {
    mockTables.rankings = [rankedWithArt('m1', 1, '/top.jpg')];
    const view = await open();
    await waitFor(() =>
      expect(
        String(view.getByTestId('profile-cover-art', HIDDEN).props.source?.[0]?.uri),
      ).toContain('top.jpg'),
    );
    mockTables.public_profiles = [{ id: 'user-1', cover_media_item_id: 'c1' }];
    mockTables.media_items = [{ id: 'c1', backdrop_path: '/chosen.jpg', poster_path: null }];
    await pull(view);
    await waitFor(() =>
      expect(
        String(view.getByTestId('profile-cover-art', HIDDEN).props.source?.[0]?.uri),
      ).toContain('chosen.jpg'),
    );
  });

  it('says covers are unavailable when the write has no function, not a connection fault', async () => {
    mockErrors.set_profile_cover = { code: 'PGRST202', message: 'function not found' };
    mockTables.rankings = [rankedWithArt('m1', 1, '/top.jpg')];
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    try {
      const view = await openEditor();
      await fireEvent.press(await view.findByLabelText('Edit cover image'));
      await fireEvent.press(await view.findByLabelText('Use Film m1 as your cover', HIDDEN));
    expect(mockRpcCalls.some((call) => call.name === 'set_profile_cover')).toBe(false);
    expect(mockGuardOn).toBe(true);
    await fireEvent.press(view.getByRole('button', { name: 'Save changes' }));
      expect(await view.findByText('Covers are not available yet.')).toBeTruthy();
      expect(mockGuardOn).toBe(true);
    } finally {
      alert.mockRestore();
    }
  });

  it('is absent in the minimal layout, which reads no cover', async () => {
    mockHoney = false;
    mockTables.public_profiles = [{ id: 'user-1', cover_media_item_id: 'c1' }];
    const view = await open();
    expect(view.queryByTestId('profile-cover', HIDDEN)).toBeNull();
    expect(mockReads.public_profiles ?? 0).toBe(0);
    await view.unmount();
    const editor = await openEditor();
    expect(editor.queryByTestId('cover-setting', HIDDEN)).toBeNull();
    expect(mockReads.public_profiles ?? 0).toBe(0);
  });

  it('keeps all profile edits local after choosing a cover', async () => {
    mockTables.rankings = [rankedWithArt('m1', 1, '/top.jpg')];
    const view = await openEditor();
    await fireEvent.changeText(view.getByDisplayValue('Sai'), 'Sai K');
    await fireEvent.changeText(view.getByDisplayValue('Films, mostly.'), 'Films, always.');
    await fireEvent.changeText(view.getByLabelText('Handle'), 'sai_k');
    expect(mockGuardOn).toBe(true);

    // Open and close without choosing: nothing is written, the form is as it was.
    await fireEvent.press(await view.findByLabelText('Edit cover image'));
    await fireEvent.press(await view.findByRole('button', { name: /^(Close|Done)$/ }));
    expect(mockRpcCalls.some((call) => call.name === 'set_profile_cover')).toBe(false);
    expect(view.queryByTestId('cover-setting-saved')).toBeNull();
    expect(view.getByDisplayValue('Sai K')).toBeTruthy();

    await fireEvent.press(await view.findByLabelText('Edit cover image'));
    await fireEvent.press(await view.findByLabelText('Use Film m1 as your cover', HIDDEN));
    expect(mockRpcCalls.some((call) => call.name === 'set_profile_cover')).toBe(false);
    expect(view.getByText('New cover preview. Tap Save to apply.')).toBeTruthy();
    expect(view.getByDisplayValue('Sai K')).toBeTruthy();
    expect(view.getByDisplayValue('Films, always.')).toBeTruthy();
    expect(view.getByLabelText('Handle').props.value).toBe('sai_k');
    expect(mockRpcCalls.some((call) => call.name === 'save_profile')).toBe(false);
    expect(mockGuardOn).toBe(true);
  });
});

describe('Edit and Settings are separate (§65.2 #04)', () => {
  it('keeps editing in Settings', async () => {
    const view = await open();
    expect(view.queryByTestId('profile-edit')).toBeNull();
    await fireEvent.press(view.getByLabelText('Settings'));
    expect(mockPush).toHaveBeenLastCalledWith('/settings');
  });

  it('keeps the minimal layout’s controls', async () => {
    mockHoney = false;
    const view = await open();
    expect(view.queryByTestId('profile-edit')).toBeNull();
  });
});

describe('the section order and five recent rows (§65.2 #04)', () => {
  const headings = (view: Awaited<ReturnType<typeof open>>, names: string[]) => {
    const drawn = renderedText(view.toJSON());
    return names.map((name) => drawn.indexOf(name));
  };

  it('reads Top ranked → Recent activity → Watchlist → Lists → Reviews', async () => {
    mockTables.rankings = [rankedRow('m1', 1)];
    mockTables.feed_events = [activityRow(0)];
    mockTables.watchlist = [
      {
        user_id: 'user-1',
        media_item_id: 'w1',
        created_at: '2026-08-19T10:00:00Z',
        media_items: { ...movie('w1', 'Sicario'), season_number: null, parent: null },
      },
    ];
    mockNotes = [
      {
        id: 'n1',
        media_item_id: 'r1',
        note: 'A quiet one.',
        has_spoilers: false,
        updated_at: null,
      },
    ];
    mockTables.media_items = [
      { id: 'r1', kind: 'movie', title: 'Columbus', poster_path: null, parent: null },
    ];
    const view = await open();
    await waitFor(() => expect(view.getByTestId('profile-reviews')).toBeTruthy());
    await waitFor(() => expect(view.getByText(asDrawn('Watchlist'))).toBeTruthy());
    const [top, activity, watchlist, lists, reviews] = headings(view, [
      asDrawn('Top ranked'),
      asDrawn('Recent activity'),
      asDrawn('Watchlist'),
      asDrawn('Lists'),
      asDrawn('Reviews'),
    ]);
    for (const at of [top, activity, watchlist, lists, reviews])
      expect(at).toBeGreaterThanOrEqual(0);
    expect(top).toBeLessThan(activity!);
    expect(activity!).toBeLessThan(watchlist!);
    expect(watchlist!).toBeLessThan(lists!);
    expect(lists!).toBeLessThan(reviews!);
    expect(view.getByText('A quiet one.')).toBeTruthy();
  });

  it('shows five rows, opens the full activity, and never pages from the profile', async () => {
    mockTables.feed_events = Array.from({ length: 8 }, (_, i) => activityRow(i));
    const view = await open();
    await waitFor(() => expect(view.getAllByText(/Film number 7/)).toHaveLength(1));
    for (const i of [7, 6, 5, 4, 3])
      expect(view.getAllByText(new RegExp(`Film number ${i}`))).toHaveLength(1);
    expect(view.queryByText(/Film number 2/)).toBeNull();

    const reads = mockReads.feed_events ?? 0;
    // A flick to the bottom of the profile asks for nothing more.
    type Node = { type: unknown; parent: Node | null };
    let scroller = view.getByText('@sai') as unknown as Node | null;
    while (scroller && scroller.type !== 'RCTScrollView') scroller = scroller.parent;
    await fireEvent.scroll(scroller as never, {
      nativeEvent: {
        contentOffset: { y: 5000, x: 0 },
        contentSize: { height: 5600, width: 390 },
        layoutMeasurement: { height: 800, width: 390 },
      },
    });
    await act(async () => {});
    expect(mockReads.feed_events ?? 0).toBe(reads);

    await fireEvent.press(view.getByLabelText('See all activity'));
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/activity/by/[userId]',
      params: { userId: 'user-1', name: 'Sai' },
    });
  });

  it('keeps the whole paged list last in the minimal layout', async () => {
    mockHoney = false;
    mockTables.feed_events = Array.from({ length: 8 }, (_, i) => activityRow(i));
    const view = await open();
    await waitFor(() => expect(view.getAllByText(/Film number 0/)).toHaveLength(1));
    expect(view.queryByLabelText('See all activity')).toBeNull();
    expect(view.queryByTestId('profile-reviews')).toBeNull();
  });
});

describe('watch numbers on the profile’s rows (U4 review)', () => {
  it('reads "2nd watch" on the owner’s rewatch, nothing on the first viewing', async () => {
    seedTwoMartyViewings();
    const view = await open();
    await expectTwoMartyViewings(view);
    // From the one read the rows already make: the same event ids, no other table.
    expect(mockRpcCalls.find((call) => call.name === 'feed_watch_scores')?.args).toEqual({
      p_event_ids: ['m-second', 'm-first'],
    });
  });

  it('reads it on the full activity screen too', async () => {
    seedTwoMartyViewings();
    mockParams = { userId: 'user-1', name: 'Sai' };
    const view = await renderWithProviders(<ProfileActivityScreen />);
    await expectTwoMartyViewings(view);
  });

  it('draws no watch label, and still draws the row, when the watch read fails', async () => {
    mockTables.feed_events = [martyEvent('m-second', '21')];
    mockErrors.feed_watch_scores = { code: '08006', message: 'connection lost' };
    const view = await open();
    await waitFor(() => expect(view.getByText('Marty Supreme')).toBeTruthy());
    expect(
      view.queryAllByTestId('activity-watch-label').map((node) => node.props.children),
    ).toEqual(['2025']);
  });

  it('leaves the minimal layout’s rows as they were', async () => {
    mockHoney = false;
    seedTwoMartyViewings();
    const view = await open();
    await waitFor(() => expect(view.getAllByText(/Marty Supreme/).length).toBeGreaterThan(0));
    expect(view.queryByText(/2nd watch/)).toBeNull();
  });
});

describe('the full activity screen', () => {
  it('draws every row, newest first, and says when the list has ended', async () => {
    mockParams = { userId: 'user-1', name: 'Sai' };
    mockTables.feed_events = Array.from({ length: 8 }, (_, i) => activityRow(i));
    const view = await renderWithProviders(<ProfileActivityScreen />);
    await waitFor(() => expect(view.getAllByText(/Film number 0/)).toHaveLength(1));
    const drawn = renderedText(view.toJSON());
    expect(drawn.indexOf('Film number 7')).toBeLessThan(drawn.indexOf('Film number 0'));
    expect(view.getByText(/That’s the end of the list/)).toBeTruthy();
  });

  it('offers a retry when the first read fails', async () => {
    mockParams = { userId: 'user-1' };
    mockFailing.add('feed_events');
    const view = await renderWithProviders(<ProfileActivityScreen />);
    expect(await view.findByText('Could not load this activity')).toBeTruthy();
  });
});

describe('a goal opens its progress and titles, with edit and clear (§65.2 #04)', () => {
  const year = String(new Date().getFullYear());

  it('shows the bar in the sheet, and Clear writes an empty target after confirming', async () => {
    mockTables.watch_goals = [
      { user_id: 'user-1', year: Number(year), category: 'movies', target: 10 },
    ];
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const view = await open();
    await fireEvent.press(await view.findByLabelText(/^Movies, 0 of 10/));
    expect(await view.findByTestId('goal-sheet-progress', HIDDEN)).toBeTruthy();
    expect(view.getByTestId('goal-sheet-edit', HIDDEN)).toBeTruthy();

    await fireEvent.press(view.getByTestId('goal-sheet-clear', HIDDEN));
    const buttons = alert.mock.calls.at(-1)?.[2] as { text: string; onPress?: () => void }[];
    expect(buttons.map((button) => button.text)).toEqual(['Cancel', 'Clear goal']);
    await act(async () => {
      buttons[1]!.onPress?.();
    });
    await waitFor(() =>
      expect(mockRpcCalls.find((call) => call.name === 'set_watch_goal')?.args).toMatchObject({
        p_category: 'movies',
        p_target: null,
      }),
    );
    alert.mockRestore();
  });

  it('opens the editor from the sheet', async () => {
    mockTables.watch_goals = [
      { user_id: 'user-1', year: Number(year), category: 'movies', target: 10 },
    ];
    const view = await open();
    await fireEvent.press(await view.findByLabelText(/^Movies, 0 of 10/));
    await fireEvent.press(await view.findByTestId('goal-sheet-edit', HIDDEN));
    expect(await view.findByText('Save')).toBeTruthy();
  });

  it('opens the titles alone in the minimal layout', async () => {
    mockHoney = false;
    mockTables.watch_goals = [
      { user_id: 'user-1', year: Number(year), category: 'movies', target: 10 },
    ];
    const view = await open();
    await fireEvent.press(await view.findByLabelText(/^Movies, 0 of 10/));
    await waitFor(() => expect(view.getAllByText(/counted/, HIDDEN).length).toBeGreaterThan(0));
    expect(view.queryByTestId('goal-sheet-progress', HIDDEN)).toBeNull();
    expect(view.queryByTestId('goal-sheet-clear', HIDDEN)).toBeNull();
  });
});

describe('enlarged text (§65 QA)', () => {
  const STATS = [
    { label: 'Followers', value: 1234 },
    { label: 'Following', value: 56 },
    { label: 'Movies', value: 789 },
    { label: 'TV Shows', value: 12 },
  ];

  it('puts four stats in two rows of two at 320pt × 1.6, in reading order', async () => {
    mockWindow = { width: 320, height: 640, scale: 2, fontScale: 1.6 };
    const view = await renderWithProviders(<StatRow stats={STATS} inCard centered />);
    const rows = view.getAllByTestId('stat-grid-row');
    expect(rows).toHaveLength(2);
    expect(within(rows[0]!).getByLabelText('Followers: 1234')).toBeTruthy();
    expect(within(rows[0]!).getByLabelText('Following: 56')).toBeTruthy();
    expect(within(rows[1]!).getByLabelText('Movies: 789')).toBeTruthy();
    expect(within(rows[1]!).getByLabelText('TV Shows: 12')).toBeTruthy();
    // One rule per row, between its two cells.
    expect(view.getAllByTestId('stat-rule', HIDDEN)).toHaveLength(2);
  });

  it('keeps one row of four at ordinary text, and in the minimal layout', async () => {
    mockWindow = { width: 390, height: 844, scale: 3, fontScale: 1 };
    let view = await renderWithProviders(<StatRow stats={STATS} />);
    expect(view.queryByTestId('stat-grid')).toBeNull();
    expect(view.getAllByTestId('stat-rule', HIDDEN)).toHaveLength(3);
    await view.unmount();

    mockHoney = false;
    mockWindow = { width: 320, height: 640, scale: 2, fontScale: 1.6 };
    view = await renderWithProviders(<StatRow stats={STATS} />);
    expect(view.queryByTestId('stat-grid')).toBeNull();
  });

  const identity = (name: string, links: Record<string, string | null>) => (
    <ProfileIdentity
      name={name}
      username="handle"
      bio={null}
      avatarUri={null}
      socialLinks={links}
      card
    />
  );
  const NONE = { instagram: null, tiktok: null, youtube: null, x: null, website: null };
  const TWO = { ...NONE, instagram: 'sai', website: 'https://example.com' };
  const FIVE = {
    instagram: 'sai',
    tiktok: 'sai',
    youtube: 'sai',
    x: 'sai',
    website: 'https://example.com',
  };
  const linkCount = (view: Awaited<ReturnType<typeof renderWithProviders>>) =>
    view.queryAllByRole('link').length;

  it('gives a long name two lines in the new layout, one in the minimal', async () => {
    const long = 'Alexandria Montgomery-Okonkwo';
    let view = await renderWithProviders(identity(long, NONE));
    expect(view.getByTestId('profile-name').props.numberOfLines).toBe(2);
    await view.unmount();
    mockHoney = false;
    view = await renderWithProviders(identity(long, NONE));
    expect(view.getByTestId('profile-name').props.numberOfLines).toBe(1);
  });

  /** The identity row's direction: photo beside the name (`row`) or above it (`column`). */
  const direction = (view: Awaited<ReturnType<typeof renderWithProviders>>) =>
    StyleSheet.flatten(view.getByTestId('profile-identity-row').props.style).flexDirection;

  it('puts a name under the photo only when a word of it cannot fit beside it (L3l)', async () => {
    // 320pt at 1.6x: "Alexandria" broke mid-word beside the photo (Alexandri / a).
    mockWindow = { width: 320, height: 640, scale: 2, fontScale: 1.6 };
    let view = await renderWithProviders(identity('Alexandria', NONE));
    expect(direction(view)).toBe('column');
    expect(view.getByTestId('profile-name').props.numberOfLines).toBe(2);
    await view.unmount();
    // Words that fit keep the row at the same size: a short name, and a long one that
    // breaks between its words (a space or a hyphen) rather than inside one.
    for (const name of ['Sai', 'Ana Li-Okafor']) {
      view = await renderWithProviders(identity(name, NONE));
      expect(direction(view)).toBe('row');
      await view.unmount();
    }

    // Regular geometry keeps the photo beside the name: 390pt and 320pt at 1x.
    for (const window of [
      { width: 390, height: 844, scale: 3, fontScale: 1 },
      { width: 320, height: 640, scale: 2, fontScale: 1 },
    ]) {
      mockWindow = window;
      view = await renderWithProviders(identity('Alexandria', NONE));
      expect(direction(view)).toBe('row');
      await view.unmount();
    }

    // The minimal layout is unchanged at any size.
    mockHoney = false;
    mockWindow = { width: 320, height: 640, scale: 2, fontScale: 1.6 };
    view = await renderWithProviders(identity('Alexandria', NONE));
    expect(direction(view)).toBe('row');
  });

  it('draws zero, two and five links, beside a short name only when they fit', async () => {
    let view = await renderWithProviders(identity('Sai', NONE));
    expect(linkCount(view)).toBe(0);
    await view.unmount();

    view = await renderWithProviders(identity('Sai', TWO));
    expect(linkCount(view)).toBe(2);
    await view.unmount();

    view = await renderWithProviders(identity('Sai', FIVE));
    expect(linkCount(view)).toBe(5);
    await view.unmount();

    // The same two links with a long name, or at large text, wrap under the bio instead.
    view = await renderWithProviders(identity('Alexandria Montgomery-Okonkwo', TWO));
    expect(linkCount(view)).toBe(2);
    await view.unmount();
    mockWindow = { width: 320, height: 640, scale: 2, fontScale: 1.6 };
    view = await renderWithProviders(identity('Sai', FIVE));
    expect(linkCount(view)).toBe(5);
  });
});
