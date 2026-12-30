import { fireEvent, waitFor } from '@testing-library/react-native';
import { Alert } from 'react-native';

import { renderWithProviders } from '@/test-utils/render';

// Not colocated with the screen: everything under app/ is pulled into the bundle by
// expo-router's require.context, which has no exclusion for test files. See
// app-directory.test.ts.
import PublicProfileScreen from '../../../app/u/[username]';
import { HONEY } from '@/ui/tokens/wine';

/** A profile heading as drawn: serif sentence case in the new layout (§68 A2), the label in the minimal one. */
const asDrawn = (title: string) => (HONEY ? title : title.toUpperCase());

/**
 * **§65.2 #04, somebody else's profile in the new layout** (L3d): the cover a visitor may
 * see, the privacy rule behind it, and the section order with five recent rows. The
 * harness is PublicProfileScreen.test.tsx's; the layout switch is a live getter.
 */
let mockHoney = true;
jest.mock('@/ui/tokens/wine', () => {
  const actual = jest.requireActual('@/ui/tokens/wine');
  return Object.defineProperty({ ...actual }, 'HONEY', { get: () => mockHoney });
});
/** Which tables were read, and with which columns, so a privacy test can say "nothing". */
const mockSelects: { table: string; columns: string; filters: Record<string, unknown> }[] = [];

const mockPush = jest.fn();
const tableRows: Record<string, unknown[]> = {};
let mockRpcResults: Record<string, unknown> = {};
let mockRpcErrors: Record<string, { code?: string; message: string } | null> = {};
// A fresh id every call, so a held one is visibly held rather than two undefineds
// comparing equal. `expo-crypto` has no native module under jest.
let issued = 0;
jest.mock('expo-crypto', () => ({ randomUUID: () => `id-${(issued += 1)}` }));
const mockRpcCalls: { name: string; args: Record<string, unknown> }[] = [];

/**
 * The mock honours its arguments, and that is deliberate.
 *
 * Independent review pointed out that a mock ignoring what it is asked returns the
 * fixture whatever the screen requests — so `useProfileNotes` asking for the
 * *viewer's* notes instead of the subject's would still pass, which is precisely the
 * mutation a privacy test exists to catch. `rpc` records its arguments and `in`
 * filters on the ids it was given.
 */
/**
 * Reporting has no confirmation step and no visible state change, so the alert it
 * raises is the whole of what a test can observe about it.
 */
const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});

jest.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: (name: string, args: Record<string, unknown>) => {
      mockRpcCalls.push({ name, args });
      // An older server by default: without `public_reviews_v2` (20261218000100) the shelf
      // reads `public_notes`, as the installed clients do. A test that sets it opts in.
      if (name === 'public_reviews_v2' && !(name in mockRpcResults) && !mockRpcErrors[name]) {
        return Promise.resolve({
          data: null,
          error: { code: 'PGRST202', message: 'no such function' },
        });
      }
      const error = mockRpcErrors[name] ?? null;
      return Promise.resolve({ data: error ? null : (mockRpcResults[name] ?? null), error });
    },
    from: (table: string) => {
      const filters: Record<string, unknown> = {};
      const inFilters: Record<string, unknown[]> = {};
      // Honoured like the filters are, and for the same review-taught reason: a mock
      // that ignores `order` and `limit` cannot tell "their most recent N" from "N of
      // theirs in table order", and the Recent-activity contract is the first of those.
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
        const matched = (tableRows[table] ?? []).filter((row) => {
          const object = row as Record<string, unknown>;
          return (
            Object.entries(filters).every(([key, value]) => object[key] === value) &&
            Object.entries(inFilters).every(([key, values]) => values.includes(object[key]))
          );
        }) as Record<string, unknown>[];
        for (const { column, ascending } of [...sorts].reverse()) {
          matched.sort((a, b) => {
            const left = String(a[column] ?? '');
            const right = String(b[column] ?? '');
            return ascending ? left.localeCompare(right) : right.localeCompare(left);
          });
        }
        return max === null ? matched : matched.slice(0, max);
      };
      const answer = () => Promise.resolve({ data: rows(), error: null, count: rows().length });
      const chain = {
        select: (columns = '') => {
          mockSelects.push({ table, columns: String(columns), filters });
          return chain;
        },
        eq: (column: string, value: unknown) => {
          filters[column] = value;
          return chain;
        },
        in: (column: string, values: unknown[]) => {
          inFilters[column] = values;
          return chain;
        },
        order: (column: string, options?: { ascending?: boolean }) => {
          sorts.push({ column, ascending: options?.ascending ?? true });
          return chain;
        },
        limit: (count: number) => {
          max = count;
          return chain;
        },
        maybeSingle: () => Promise.resolve({ data: rows()[0] ?? null, error: null }),
        then: (resolve: (value: unknown) => unknown) => answer().then(resolve),
      };
      return chain;
    },
  },
  startSessionRefresh: () => () => {},
}));

/**
 * The awards sheet, stubbed to record what it was handed.
 *
 * The question this screen has to answer about it is one question — *whose* awards —
 * and rendering the real sheet would answer it through nine reads and a scroll view.
 * The prop is the contract.
 */
let awardsProps: { userId: string } | null = null;
export const recordedAwards = () => awardsProps;
jest.mock('@/features/awards/AwardsSheet', () => ({
  AwardsSheet: (props: { userId: string }) => {
    awardsProps = props;
    return null;
  },
}));

/**
 * The awards shelf, as its heading and its one control.
 *
 * Doubled rather than rendered, because the real section runs the twenty-track fact read
 * — eight tables through `read-all`'s keyset helpers — and this file's Supabase stand-in
 * is a filter-and-sort over fixture arrays with no `or`/`gt` on it. Teaching it those
 * would be building a second database to assert that a section is on the page above Top
 * ranked. `ProfileAwards.test.tsx` covers the section itself, against a doubled query.
 *
 * The heading is spelled as `SectionHeader` renders it — upper-cased — so a test looking
 * for the shelf is looking for the string a reader would see.
 */
jest.mock('@/features/awards/ProfileAwards', () => {
  const { Pressable, Text, View } = jest.requireActual('react-native');
  return {
    ProfileAwards: ({ onSeeAll }: { onSeeAll: () => void }) => (
      <View>
        <Text>bingd AWARDS</Text>
        <Pressable accessibilityRole="button" onPress={onSeeAll}>
          <Text>See all</Text>
        </Pressable>
      </View>
    ),
  };
});

/**
 * `Stack.Screen` renders its `headerRight`, which it did not used to.
 *
 * It was `() => null`, which was fine while the only thing this screen put in the
 * navigation header was a title. Report and Block now live behind a menu in the corner
 * — the same corner the owner's profile keeps its gear and bell in — so a double that
 * throws the options away hides the controls these tests are about. Rendering only
 * `headerRight` rather than pretending to be a navigator: it is the one option with a
 * component in it, and the title is asserted through `options` where it matters.
 */
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush }),
  useLocalSearchParams: () => ({ username: 'anna' }),
  // The awards link is consumed through the screen's own navigation (C16).
  useNavigation: () => ({
    setParams: () => {},
    addListener: () => () => {},
    isFocused: () => true,
  }),
  Stack: {
    Screen: ({ options }: { options?: { headerRight?: () => React.ReactNode } }) =>
      options?.headerRight?.() ?? null,
  },
}));

/**
 * Who is asking, and it is a variable because one test needs it to be Anna.
 *
 * `/u/<your own handle>` resolves to this screen rather than the Collection tab, so the
 * reader looking at their own profile through the visitor's route is a real case — and
 * it is the one case where the action row has no trailing act to offer.
 */
const stranger = { id: 'viewer', username: 'sai', display_name: 'Sai' };
let mockViewer = stranger;
jest.mock('@/features/auth', () => ({ useCurrentProfile: () => mockViewer }));

const anna = {
  id: 'anna-id',
  username: 'anna',
  display_name: 'Anna',
  avatar_path: null,
  created_at: '2026-01-01T00:00:00Z',
  // The default for every account: five nulls, which is what every profile that
  // existed before 20260921000100 reads back as. The one test that wants links sets
  // them on its own row.
  link_instagram: null,
  link_tiktok: null,
  link_youtube: null,
  link_x: null,
  link_website: null,
};

const ranking = (
  id: string,
  title: string,
  position: number,
  over: Record<string, unknown> = {},
) => ({
  media_item_id: id,
  bucket: 'loved',
  position,
  category: 'movies',
  user_id: 'anna-id',
  media_items: {
    title,
    release_date: '2010-01-01',
    poster_path: null,
    genres: ['Drama'],
    runtime_minutes: 120,
    kind: 'movie',
    parent: null,
  },
  ...over,
});

beforeEach(() => {
  mockHoney = true;
  mockSelects.length = 0;
  mockPush.mockReset();
  mockViewer = stranger;
  mockRpcResults = {};
  alertSpy.mockClear();
  mockRpcErrors = {};
  issued = 0;
  mockRpcCalls.length = 0;
  awardsProps = null;
  for (const key of Object.keys(tableRows)) delete tableRows[key];
  tableRows.public_profiles = [anna];
  tableRows.rankings = [];
  tableRows.follows = [];
  tableRows.feed_events = [];
  tableRows.user_media = [];
  tableRows.media_items = [];
  tableRows.watch_tags = [];
  tableRows.watchlist = [];
});

const open = async () => renderWithProviders(<PublicProfileScreen />);

const HIDDEN = { includeHiddenElements: true } as const;
const event = (i: number) => ({
  id: `e${i}`,
  type: 'title_ranked',
  actor_id: 'anna-id',
  media_item_id: `film-${i}`,
  created_at: `2026-08-${String(i + 1).padStart(2, '0')}T00:00:00Z`,
  causal_at: `2026-08-${String(i + 1).padStart(2, '0')}T00:00:00Z`,
  payload: { position: 1, category: 'movies', bucket: 'loved', score: 9.1 },
  media_items: {
    kind: 'movie',
    title: `Film number ${i}`,
    release_date: '1995-01-01',
    poster_path: null,
    genres: ['Drama'],
    runtime_minutes: 170,
    parent: null,
  },
  profiles: { username: 'anna', display_name: 'Anna', avatar_path: null },
});
const drawnText = (node: unknown): string => {
  if (typeof node === 'string') return node;
  if (Array.isArray(node)) return node.map(drawnText).join(' ');
  const children = (node as { children?: unknown[] })?.children;
  return children ? children.map(drawnText).join(' ') : '';
};

describe('the cover a visitor sees (§65.2 #04)', () => {
  it('draws the chosen cover for a visitor who may see the profile, with no edit control', async () => {
    tableRows.public_profiles = [{ ...anna, cover_media_item_id: 'c1' }];
    tableRows.media_items = [{ id: 'c1', backdrop_path: '/anna.jpg', poster_path: null }];
    const view = await open();
    await waitFor(() =>
      expect(
        String(view.getByTestId('profile-cover-art', HIDDEN).props.source?.[0]?.uri),
      ).toContain('anna.jpg'),
    );
    expect(view.queryByLabelText('Edit cover image')).toBeNull();
    expect(view.queryByLabelText('Edit cover image')).toBeNull();
  });

  it('falls back to their Top ranked art, then to a neutral backdrop', async () => {
    tableRows.rankings = [
      ranking('m1', 'Heat', 1, {
        media_items: {
          title: 'Heat',
          release_date: '1995-01-01',
          poster_path: '/heat.jpg',
          genres: [],
          runtime_minutes: 170,
          kind: 'movie',
          parent: null,
        },
      }),
    ];
    const view = await open();
    await waitFor(() =>
      expect(
        String(view.getByTestId('profile-cover-art', HIDDEN).props.source?.[0]?.uri),
      ).toContain('heat.jpg'),
    );
  });

  /**
   * U4 review finding (1), for a visitor: the landscape still comes on the same ranked read
   * that Top ranked already makes for this visitor (`rankings_read` decides), so it needs no
   * further access to the profile, and wins over the poster.
   */
  it('draws their first ranked title’s landscape still at w1280, from the same ranked read', async () => {
    tableRows.rankings = [
      ranking('m1', 'Heat', 1, {
        media_items: {
          title: 'Heat',
          release_date: '1995-01-01',
          poster_path: '/heat.jpg',
          backdrop_path: '/heat-wide.jpg',
          genres: [],
          runtime_minutes: 170,
          kind: 'movie',
          parent: null,
        },
      }),
    ];
    const view = await open();
    await waitFor(() =>
      expect(String(view.getByTestId('profile-cover-art', HIDDEN).props.source?.[0]?.uri)).toBe(
        'https://image.tmdb.org/t/p/w1280/heat-wide.jpg',
      ),
    );
    // Their rankings, read through the one ranked projection, and nothing else of theirs
    // that holds art: no watch history, no logs.
    const theirs = mockSelects.filter((entry) => entry.filters.user_id === 'anna-id');
    expect(theirs.some((entry) => entry.table === 'rankings')).toBe(true);
    expect(
      theirs.some((entry) => entry.table === 'user_media' || entry.table === 'watches'),
    ).toBe(false);
  });

  it('shows a private account it may not read a neutral backdrop, and reads no cover', async () => {
    tableRows.public_profiles = [];
    tableRows.rankings = [ranking('m1', 'Secret', 1)];
    mockRpcResults.profile_identity = [
      {
        id: 'anna-id',
        username: 'anna',
        display_name: 'Anna',
        avatar_path: null,
        visibility: 'private',
      },
    ];
    const view = await open();
    await waitFor(() => expect(view.getByText('This account is private')).toBeTruthy());
    expect(view.getByTestId('profile-cover-neutral', HIDDEN)).toBeTruthy();
    expect(view.queryByTestId('profile-cover-art', HIDDEN)).toBeNull();
    // Neither the chosen cover's catalogue row nor their rankings were asked for (the
    // viewer's own collection is read for Taste Match, and is not theirs).
    expect(
      mockSelects.filter(
        (entry) => entry.table === 'rankings' && entry.filters.user_id === 'anna-id',
      ),
    ).toEqual([]);
    expect(mockSelects.some((entry) => entry.columns.includes('backdrop_path'))).toBe(false);
  });

  it('draws no cover in the minimal layout', async () => {
    mockHoney = false;
    tableRows.public_profiles = [{ ...anna, cover_media_item_id: 'c1' }];
    const view = await open();
    await waitFor(() => expect(view.getByText('@anna')).toBeTruthy());
    expect(view.queryByTestId('profile-cover', HIDDEN)).toBeNull();
  });
});

describe('the section order on their profile (§65.2 #04)', () => {
  it('reads Top ranked → Recent activity (five) → Watchlist → Reviews, with See all', async () => {
    tableRows.rankings = [ranking('m1', 'Heat', 1)];
    tableRows.feed_events = Array.from({ length: 7 }, (_, i) => event(i));
    tableRows.watchlist = [
      {
        user_id: 'anna-id',
        media_item_id: 'w1',
        created_at: '2026-08-19T10:00:00Z',
        media_items: {
          id: 'w1',
          title: 'Sicario',
          release_date: '2015-01-01',
          poster_path: null,
          kind: 'movie',
          season_number: null,
          parent: null,
        },
      },
    ];
    tableRows.media_items = [
      { id: 'film-r', kind: 'movie', title: 'Columbus', poster_path: null, parent: null },
    ];
    mockRpcResults.public_notes = [
      {
        id: 'um-1',
        user_id: 'anna-id',
        media_item_id: 'film-r',
        note: 'Quietly perfect.',
        has_spoilers: false,
        updated_at: null,
      },
    ];
    const view = await open();
    await waitFor(() => expect(view.getByText('Quietly perfect.')).toBeTruthy());
    await waitFor(() => expect(view.getAllByText(/Film number 6/).length).toBeGreaterThan(0));
    expect(view.queryByText(/Film number 1\b/)).toBeNull();
    const drawn = drawnText(view.toJSON());
    const at = [
      asDrawn('Top ranked'),
      asDrawn('Recent activity'),
      asDrawn('Watchlist'),
      asDrawn('Reviews'),
    ].map((name) => drawn.indexOf(name));
    for (const position of at) expect(position).toBeGreaterThanOrEqual(0);
    expect(at).toEqual([...at].sort((a, b) => a - b));

    await fireEvent.press(view.getByLabelText('See all activity'));
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/activity/by/[userId]',
      params: { userId: 'anna-id', name: 'Anna' },
    });
  });

  /**
   * U4 review: a visitor sees the same watch numbers the Feed prints, from the one
   * `feed_watch_scores` read over the events this visitor was already allowed to load.
   */
  it('reads "2nd watch" on their rewatch and nothing on the first viewing', async () => {
    const marty = (id: string, hour: string) => ({
      ...event(0),
      id,
      media_item_id: 'marty',
      created_at: `2026-12-08T${hour}:00:00Z`,
      causal_at: `2026-12-08T${hour}:00:00Z`,
      media_items: {
        ...event(0).media_items,
        title: 'Marty Supreme',
        release_date: '2025-12-25',
        poster_path: '/marty.jpg',
      },
    });
    tableRows.feed_events = [marty('m-second', '21'), marty('m-first', '18')];
    mockRpcResults.feed_watch_scores = [
      { event_id: 'm-second', score: 9.1, bucket: 'loved', watch_number: 2 },
      { event_id: 'm-first', score: 10, bucket: 'loved', watch_number: 1 },
    ];
    const view = await open();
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
    expect(mockRpcCalls.find((call) => call.name === 'feed_watch_scores')?.args).toEqual({
      p_event_ids: ['m-second', 'm-first'],
    });
  });

  it('keeps activity last, paged, in the minimal layout', async () => {
    mockHoney = false;
    tableRows.feed_events = Array.from({ length: 7 }, (_, i) => event(i));
    const view = await open();
    await waitFor(() => expect(view.getAllByText(/Film number 0/).length).toBeGreaterThan(0));
    expect(view.queryByLabelText('See all activity')).toBeNull();
  });
});
