import { badgeFor } from '@/features/awards/badges';
import { act, fireEvent, waitFor, within } from '@testing-library/react-native';
import { Share, StyleSheet, type TextStyle } from 'react-native';

import { renderWithProviders } from '@/test-utils/render';
import { theme } from '@/ui/tokens';
import { HONEY } from '@/ui/tokens/wine';
import { AVATAR_MEET } from '@/features/profile/ProfileCover';

// Not colocated with the screen: everything under app/ is pulled into the bundle by
// expo-router's require.context, which has no exclusion for test files. See
// app-directory.test.ts.
import ProfileScreen from '../../../app/(tabs)/profile';

/** A profile heading as drawn: serif sentence case in the new layout (§68 A2), the label in the minimal one. */
const asDrawn = (title: string) => (HONEY ? title : title.toUpperCase());
/** §68 C: the owner's actions are text actions in sentence case in the new layout. */
const SHARE = HONEY ? 'Share profile' : 'Share Profile';
const TV_SHOWS = 'TV Shows';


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
/** Every other RPC the screen made, in order — a reaction, for one. */
const mockRpcCalls: { name: string; args: Record<string, unknown> }[] = [];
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
        maybeSingle: () => Promise.resolve({ data: rows()[0] ?? null, error: null }),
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
    ProfileAwards: ({ onSeeAll, headingSize }: { onSeeAll: () => void; headingSize?: string }) => (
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
let mockProfileParams: { goalYear?: string; awards?: string } = {};
const mockNavigation = {
  setParams: jest.fn((params: { goalYear?: string }) => {
    mockProfileParams = { ...mockProfileParams, ...params };
  }),
  focused: true,
  addListener: (event: string, handler: () => void) => {
    if (event === 'tabPress') mockTabPress.push(handler);
    return () => {};
  },
  isFocused: () => mockNavigation.focused,
};

const pressTab = () => {
  const handler = mockTabPress.at(-1);
  if (!handler) throw new Error('the screen subscribed to no tabPress');
  handler();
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
  useRouter: () => ({ push: mockPush }),
  useLocalSearchParams: () => mockProfileParams,
}));

/**
 * The status bar, as a stand-in (as `TitleScreen.test.tsx` does). The new layout's masthead
 * mounts one, and React Native's keeps the id of the last update it scheduled in a static
 * that outlives a test: scheduled under the streak test's fake timers, then cleared by the
 * next test on real ones, that id leaves Node's immediate queue spinning and the suite
 * never ends (R2, test-only). `Masthead.test.tsx` holds the bar itself.
 */
jest.mock('expo-status-bar', () => ({ StatusBar: () => null }));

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
  mockPush.mockReset();
  mockNavigation.setParams.mockClear();
  mockProfileParams = {};
  mockRpcCalls.length = 0;
  mockFailing.clear();
  for (const key of Object.keys(mockReads)) delete mockReads[key];
  for (const key of Object.keys(mockTables)) delete mockTables[key];
  mockTables.follows = [];
  mockTables.rankings = [];
  mockTables.user_media = [];
  mockTables.watchlist = [];
  mockTables.feed_events = [];
});

const open = async () => {
  const view = await renderWithProviders(<ProfileScreen />);
  // The @handle rather than the display name: the name also appears inside
  // every activity sentence once the feed loads.
  await waitFor(() => expect(view.getByText('@sai')).toBeTruthy());
  return view;
};

/** The value rendered beneath a stat's label, read off its grouped announcement. */
const stat = async (view: Awaited<ReturnType<typeof open>>, label: string) => {
  const node = await view.findByLabelText(new RegExp(`^${label}: `));
  return String(node.props.accessibilityLabel).split(': ')[1];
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
const retryUnder = (view: Awaited<ReturnType<typeof open>>, title: string) => {
  let node: ReturnType<typeof view.getByText> | null = view.getByText(title);
  while (node && !within(node).queryByText('Try again')) node = node.parent;
  if (!node) throw new Error(`Nothing to retry under "${title}"`);
  return within(node).getByText('Try again');
};

/**
 * The Watchlist stat is gone, and its two tests with it.
 *
 * It read `top.length` — the length of the top-six ranked slice — so an account with
 * six rankings and an empty watchlist reported six. That was fixed; the founder's
 * acceptance pass then removed the stat itself. Five columns cram a three-digit number
 * into a wrap, and Watched and Watchlist are the reader's own working state rather than
 * a description of their collection: they belong in Collection, where they can be acted
 * on. The four that remain are the four a visitor already saw, which is what makes the
 * two profiles one product.
 */
/**
 * The controls at the top, which the founder restored after the device pass.
 *
 * Share Profile is the primary one because a profile is the thing you hand somebody so
 * they can follow you. Edit Profile is housekeeping and already has a home behind the
 * gear, so promoting it to the page’s main control made the most common act the
 * second-most prominent one.
 */
describe('the profile controls', () => {
  it('leads with Share Profile', async () => {
    const view = await open();

    await waitFor(() => expect(view.getByText(SHARE)).toBeTruthy());
    expect(view.queryByText('Edit Profile')).toBeNull();
  });

  /**
   * One link, and it is the profile's.
   *
   * Asserted as an exact call rather than with `toContain`, because what this test is
   * really guarding is what is *absent*. Sharing a profile is an act of identity, and
   * the sender chose to hand somebody their page — a recruitment link appended
   * underneath would make it an advertisement they did not agree to send. The same rule
   * the off-platform title share was corrected to follow (`RecommendSheet.tsx`).
   *
   * Inviting is a separate, deliberate tap on this same screen: `InviteFriendsButton`
   * is the only place `create_invite_link` is reached from, and it is the only share in
   * the product whose payload carries `/i/<token>`.
   */
  it('shares the profile URL alone, with no invitation stapled to it', async () => {
    const share = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction' });
    const view = await open();

    await waitFor(() => expect(view.getByText(SHARE)).toBeTruthy());
    await fireEvent.press(view.getByText(SHARE));

    await waitFor(() => expect(share).toHaveBeenCalled());
    expect(share).toHaveBeenCalledWith({
      message: 'https://bingd.app/u/sai',
      url: 'https://bingd.app/u/sai',
    });
    share.mockRestore();
  });

  it('offers Invite friends beneath the pair', async () => {
    // The own profile is the one page about the person doing the inviting, so it is
    // the entry point for the invite link — `/u/[username]` deliberately has no such
    // control (see PublicProfileScreen.test.tsx).
    const view = await open();

    await waitFor(() =>
      expect(view.getByRole('button', { name: 'Invite friends' })).toBeTruthy(),
    );
  });

  it('offers settings as a gear, and no second bell (UI cohesion pass)', async () => {
    const view = await open();

    await waitFor(() => expect(view.getByLabelText('Settings')).toBeTruthy());
    // The inbox's door is Feed's bell; Profile's header carries the gear alone.
    expect(view.queryByLabelText(/^Notifications/)).toBeNull();
  });

  it('opens settings from the gear', async () => {
    const view = await open();
    await waitFor(() => expect(view.getByLabelText('Settings')).toBeTruthy());

    await fireEvent.press(view.getByLabelText('Settings'));
    expect(mockPush).toHaveBeenCalledWith('/settings');
  });
});

/**
 * **A goal's Save works on the first press while the keyboard is up** (2026-09-16).
 *
 * The reader typed a target, pressed Save, watched the sheet slide down as the keyboard
 * went, and nothing saved; the second Save worked. The goal sheet is a `<Modal>`, but
 * React Native's touch responder walks the *React* tree, so this screen's scroller is an
 * ancestor of every control on it — and a scroller left at the default
 * `keyboardShouldPersistTaps="never"` claims a touch in the capture phase whenever a text
 * field is focused, before the control underneath is asked, and spends it lowering the
 * keyboard.
 *
 * A test renderer has no keyboard and no responder negotiation, so pressing Save here
 * would pass either way. What it can see is the property that decides it: no scroller
 * above the sheet's controls may be one that eats the first tap.
 */
describe('a goal sheet opened over the profile', () => {
  const scrollersAbove = (node: { parent: unknown; type: unknown; props: Record<string, unknown> }) => {
    const found: unknown[] = [];
    let current: typeof node | null = node;
    while (current) {
      if (current.type === 'RCTScrollView') found.push(current.props.keyboardShouldPersistTaps);
      current = current.parent as typeof node | null;
    }
    return found;
  };

  it('has no scroller above Save that spends the first tap on the keyboard', async () => {
    mockTables.watch_goals = [];
    const view = await open();

    await waitFor(() => expect(view.getByText('Set a goal')).toBeTruthy());
    await fireEvent.press(view.getByText('Set a goal'));

    const save = view.getByText('Save');
    const scrollers = scrollersAbove(save as never);
    // The profile's own scroller is above it — which is the whole finding.
    expect(scrollers.length).toBeGreaterThan(0);
    for (const persists of scrollers) expect(['handled', 'always']).toContain(persists);
  });

  it('and none above the fields, which sit inside the sheet’s own scroller', async () => {
    mockTables.watch_goals = [];
    const view = await open();

    await waitFor(() => expect(view.getByText('Set a goal')).toBeTruthy());
    await fireEvent.press(view.getByText('Set a goal'));

    // Two scrollers above a field — the sheet's and the profile's — and neither may eat a
    // press on a control while the keyboard is up.
    const scrollers = scrollersAbove(view.getByLabelText('Movies') as never);
    expect(scrollers.length).toBeGreaterThan(1);
    for (const persists of scrollers) expect(['handled', 'always']).toContain(persists);
  });
});

describe('the stat row', () => {
  it('shows the four that describe the collection, and no more', async () => {
    mockTables.rankings = [1, 2, 3].map((n) => rankedRow(`film-${n}`, n));

    const view = await open();

    await waitFor(async () => expect(await stat(view, 'Movies')).toBe('3'));
    expect(await stat(view, 'Followers')).toBeDefined();
    expect(await stat(view, 'Following')).toBeDefined();
    expect(await stat(view, TV_SHOWS)).toBeDefined();
    expect(view.queryByLabelText(/^Watchlist: /)).toBeNull();
    expect(view.queryByLabelText(/^Watched: /)).toBeNull();
  });

  it('leaves no dash behind once the counts have landed', async () => {
    mockTables.rankings = [1, 2].map((n) => rankedRow(`film-${n}`, n));

    const view = await open();

    await waitFor(async () => expect(await stat(view, 'Movies')).toBe('2'));
    // The success case has to be *visibly* different from the two states below it, or
    // "it loaded" and "it never will" are the same screen.
    expect(view.queryByText('—')).toBeNull();
    expect(view.queryByText('Could not load your counts')).toBeNull();
  });

  /**
   * **Movies is the watched collection, not the ranked count** (founder, 2026-09-12). An
   * imported Letterboxd history has no rankings, and "Movies: 5" beside twenty-five watched
   * films is the defect physical QA found. A film both ranked and imported counts once.
   */
  it('counts imported watched films in Movies, and a ranked one that is also imported once', async () => {
    mockTables.rankings = [rankedRow('film-1', 1), rankedRow('film-2', 2)];
    mockTables.user_media = ['film-2', 'film-3', 'film-4'].map((id) => ({
      user_id: 'user-1',
      media_item_id: id,
      source: 'imported',
      media_items: movie(id, `Film ${id}`),
    }));

    const view = await open();

    await waitFor(async () => expect(await stat(view, 'Movies')).toBe('4'));
  });

  it('says zero for an account that genuinely has none', async () => {
    // Deliberate, and not the same answer as a failed read: nobody follows this account
    // and it has ranked nothing, which is a fact rather than an absence of one.
    const view = await open();

    await waitFor(async () => expect(await stat(view, 'Followers')).toBe('0'));
    expect(await stat(view, 'Movies')).toBe('0');
    expect(view.queryByText('Could not load your counts')).toBeNull();
  });
});

describe('recent activity', () => {
  const activity = (id: string, actor: string, name: string) => ({
    id,
    type: 'title_ranked',
    actor_id: actor,
    media_item_id: 'film-1',
    created_at: '2026-08-15T00:00:00Z',
    // See `withCausalAt`: a row without this is one the database cannot produce.
    causal_at: '2026-08-15T00:00:00Z',
    causal_step: 0,
    payload: { position: 1, category: 'movies', bucket: 'loved', score: 9.1 },
    media_items: movie('film-1', 'Inception'),
    profiles: { username: name, display_name: name, avatar_path: null },
  });

  it('shows only this profile\u2019s own activity', async () => {
    // A friend's ranking under a heading on your own profile is a different
    // claim from the one the heading makes. The query asks about this actor
    // alone, so the friend's event must never arrive here at all.
    mockTables.feed_events = [
      activity('e1', 'user-1', 'Sai'),
      activity('e2', 'friend', 'Anna'),
    ];

    const view = await open();
    // A regex, because the title and its year share one Text node: the activity
    // row stopped repeating the title inside its sentence on 2026-08-16, so the
    // only place it appears is beside the year.
    await waitFor(() => expect(view.getAllByText(/Inception/)).toHaveLength(1));
    expect(view.queryByText('Anna')).toBeNull();
  });

  it('shows old activity even when the people you follow are busier', async () => {
    /**
     * The founder's report, as a fixture: a substantial history, none of it recent,
     * behind a follow set that out-posts them. The old implementation filtered the
     * follow feed — the newest 30 events across *everyone* — down to oneself, so
     * thirty fresher events from a friend left nothing of one's own to filter, and
     * the section claimed "Nothing here yet" about an account with years of it.
     * Recent activity asks about the actor directly now; how old the newest ranking
     * is was never supposed to matter.
     */
    mockTables.follows = [{ follower_id: 'user-1', followee_id: 'friend', state: 'approved' }];
    mockTables.feed_events = [
      {
        ...activity('mine', 'user-1', 'Sai'),
        created_at: '2026-01-01T00:00:00Z',
        causal_at: '2026-01-01T00:00:00Z',
      },
      ...Array.from({ length: 30 }, (_, i) => ({
        ...activity(`friend-${i}`, 'friend', 'Anna'),
        media_item_id: 'film-2',
        media_items: movie('film-2', 'Heat'),
        created_at: `2026-08-15T00:00:${String(i).padStart(2, '0')}Z`,
        causal_at: `2026-08-15T00:00:${String(i).padStart(2, '0')}Z`,
      })),
    ];

    const view = await open();

    await waitFor(() => expect(view.getAllByText(/Inception/)).toHaveLength(1));
    expect(view.queryByText(/Heat/)).toBeNull();
    expect(view.queryByText('Nothing here yet')).toBeNull();
  });

  it('puts a new ranking first, newest down to oldest', async () => {
    /**
     * The rest of the contract: a fresh activity takes the top slot, and the order down
     * the section is the order down the feed.
     *
     * **This used to assert that the sixth event was dropped.** The section read five
     * rows once and stopped, which is the defect the founder's 2026-09-06 pass replaced
     * with pages: six of somebody's events are now six rows, and the section keeps
     * going as the reader scrolls rather than ending at an arbitrary number with
     * nothing on the page saying so.
     */
    mockTables.feed_events = Array.from({ length: 6 }, (_, i) => ({
      ...activity(`e${i}`, 'user-1', 'Sai'),
      media_item_id: `film-${i}`,
      media_items: movie(`film-${i}`, `Film number ${i}`),
      created_at: `2026-08-0${i + 1}T00:00:00Z`,
      causal_at: `2026-08-0${i + 1}T00:00:00Z`,
    }));

    const view = await open();

    await waitFor(() => expect(view.getAllByText(/Film number 5/)).toHaveLength(1));
    const drawn = renderedText(view.toJSON());
    expect(drawn.indexOf('Film number 5')).toBeLessThan(drawn.indexOf('Film number 4'));
    if (HONEY) {
      // The new layout (§65.2 #04): five rows here, newest first, and See all for the rest.
      expect(view.queryByText(/Film number 0/)).toBeNull();
      expect(drawn.indexOf('Film number 2')).toBeLessThan(drawn.indexOf('Film number 1'));
      expect(view.getByLabelText('See all activity')).toBeTruthy();
      return;
    }
    // The sixth is on the page now. A first page is twenty, so all six fit in it.
    expect(view.getAllByText(/Film number 0/)).toHaveLength(1);
    expect(drawn.indexOf('Film number 1')).toBeLessThan(drawn.indexOf('Film number 0'));
  });

  it('stops asking once the history has run out, and says the list has ended', async () => {
    // `getNextPageParam` returns null on a page shorter than the limit, which is what
    // makes the bottom of the profile quiet rather than requesting a page that does not
    // exist. The line under it is how a reader tells "the end" from "still loading".
    mockTables.feed_events = [activity('only', 'user-1', 'Sai')];

    const view = await open();

    if (HONEY) {
      // The new layout pages on the full activity screen, so the profile draws its rows and
      // See all, and no end-of-list line of its own (§65.2 #04).
      await waitFor(() => expect(view.getByLabelText('See all activity')).toBeTruthy());
      expect(view.queryByText(/That’s the end of the list/)).toBeNull();
      return;
    }
    await waitFor(() => expect(view.getByText(/That’s the end of the list/)).toBeTruthy());
  });

  /**
   * **You can react to yourself, here too** (founder, 2026-11-11). Every row on your own
   * profile is yours, and each offers the heart as the Feed does; your reaction is
   * counted and named with everybody else's (`use-reactions.ts`, the one rule the Feed
   * uses), and a tap saves it through `set_reaction`.
   */
  it('offers a reaction on your own rows, and counts yours with other people’s', async () => {
    mockTables.feed_events = [activity('e1', 'user-1', 'Sai')];
    const reactor = (id: string, name: string) => ({
      feed_event_id: 'e1',
      user_id: id,
      kind: 'love',
      created_at: '2026-08-16T00:00:00Z',
      profiles: { id, display_name: name, username: name.toLowerCase(), avatar_path: null },
    });
    mockTables.reactions = [reactor('user-1', 'Sai'), reactor('priya', 'Priya')];

    const view = await open();

    await waitFor(() =>
      expect(view.getByLabelText('You and Priya like this. See who reacted.')).toBeTruthy(),
    );
    const mine = view.getByLabelText(/You reacted to/);
    mockRpcCalls.length = 0;
    fireEvent.press(mine);
    // Pressed while reacted, so the toggle takes it back: the ordinary writer, no refusal.
    await waitFor(() =>
      expect(mockRpcCalls.find((call) => call.name === 'set_reaction')?.args).toMatchObject({
        p_feed_event_id: 'e1',
        p_kind: null,
      }),
    );
  });

  it('offers the heart on your own row nobody has reacted to', async () => {
    mockTables.feed_events = [activity('e1', 'user-1', 'Sai')];
    mockTables.reactions = [];
    const view = await open();
    const heart = await waitFor(() => view.getByLabelText(/^React to/));
    mockRpcCalls.length = 0;
    fireEvent.press(heart);
    await waitFor(() =>
      expect(mockRpcCalls.find((call) => call.name === 'set_reaction')?.args).toMatchObject({
        p_feed_event_id: 'e1',
        p_kind: 'love',
      }),
    );
  });

  it('says so when there is none, rather than leaving a bare heading', async () => {
    const view = await open();
    await waitFor(() => expect(view.getByText('Nothing here yet')).toBeTruthy());
  });

  it('never renders an unnamed actor', async () => {
    // On one's own profile an unnamed actor is impossible by construction, so
    // an item reading "Someone" here is unambiguously a bug — and it was one,
    // on every row, until the to-one embed was read correctly.
    mockTables.feed_events = [{ ...activity('e1', 'user-1', 'Sai'), profiles: null }];

    const view = await open();
    await waitFor(() => expect(view.getByText('Nothing here yet')).toBeTruthy());
    expect(view.queryByText(/Someone/)).toBeNull();
  });
});

describe('top ranked', () => {
  it('is a poster wall of six, headed like every other section', async () => {
    mockTables.rankings = [1, 2, 3, 4, 5, 6, 7].map((n) => rankedRow(`film-${n}`, n));

    const view = await open();
    // By label, not by text: the header is uppercased in CSS, so the accessible
    // name is the sentence case one and the rendered string is not.
    await waitFor(() => expect(view.getByLabelText('Top ranked')).toBeTruthy());

    // Six, not seven: two full rows of three. A single row of a three-column
    // grid reads as a stub, and a partial third row reads as a bug.
    await waitFor(() => expect(view.queryByLabelText(/Film film-7/)).toBeNull());
    expect(view.getByLabelText(/Film film-6/)).toBeTruthy();
  });

  it('invites a first ranking when there are none', async () => {
    const view = await open();
    await waitFor(() => expect(view.getByText('Nothing ranked yet')).toBeTruthy());
    // An invitation, not an apology. The distinction is the subject of the block below.
    expect(view.queryByText('Could not load these rankings')).toBeNull();
  });
});

/**
 * **The founder's TestFlight report, as three assertions.** Identity drew; the counts
 * stayed `—`, Your 2026 stayed a skeleton and Top Ranked stayed a skeleton, for as long
 * as anybody was willing to wait.
 *
 * Every one of those surfaces tested `isPending` and nothing else, so a query that had
 * *failed* — pending false, data undefined — fell through to whichever branch handled the
 * absence of data. On the counts that was the loading dash; on Top Ranked it was "Nothing
 * ranked yet", which turned a broken request into a claim about how much the reader had
 * ranked. Neither could be retried without leaving the tab.
 *
 * The rule these hold the screen to: after a read has failed, no surface shows a skeleton
 * or a placeholder, each says which of them failed, and each can re-run its own request.
 */
describe('when a read behind this screen fails', () => {
  const failedActivity = (id: string) => ({
    id,
    type: 'title_ranked',
    actor_id: 'user-1',
    media_item_id: 'film-1',
    created_at: '2026-08-15T00:00:00Z',
    causal_at: '2026-08-15T00:00:00Z',
    causal_step: 0,
    payload: { position: 1, category: 'movies', bucket: 'loved', score: 9.1 },
    media_items: movie('film-1', 'Inception'),
    profiles: { username: 'Sai', display_name: 'Sai', avatar_path: null },
  });

  it('admits the counts could not be read, rather than dashing them forever', async () => {
    mockFailing.add('rankings');

    const view = await open();

    await waitFor(() => expect(view.getByText('Could not load your counts')).toBeTruthy());
    // `—` is a promise that a number is coming, and `?? 0` would have been worse still:
    // "0 followers" is a claim about the account rather than a missing answer.
    expect(view.queryByText('—')).toBeNull();
    expect(view.queryByLabelText(/^Followers: /)).toBeNull();
    expect(retryUnder(view, 'Could not load your counts')).toBeTruthy();
  });

  it('falls back to the ranked counts when only the watched counts cannot be read', async () => {
    // A bundle ahead of its backend (no `profile_title_counts` yet) keeps the whole row.
    mockFailing.add('profile_title_counts');
    mockTables.rankings = [rankedRow('film-1', 1), rankedRow('film-2', 2)];

    const view = await open();

    await waitFor(async () => expect(await stat(view, 'Movies')).toBe('2'));
    expect(view.queryByText('Could not load your counts')).toBeNull();
    expect(view.getByLabelText(/^Followers: /)).toBeTruthy();
  });

  it('re-issues the counts read on Try again, and shows what comes back', async () => {
    mockFailing.add('rankings');
    mockTables.rankings = [rankedRow('film-1', 1)];

    const view = await open();
    await waitFor(() => expect(view.getByText('Could not load your counts')).toBeTruthy());
    // The counts are one request since 20260917001600: `profile_title_counts`.
    const before = mockReads.profile_title_counts ?? 0;

    mockFailing.delete('rankings');
    await fireEvent.press(retryUnder(view, 'Could not load your counts'));

    // The read count, not just the copy: a "Try again" that re-renders the same cached
    // failure is the same dead end with a button on it.
    await waitFor(async () => expect(await stat(view, 'Movies')).toBe('1'));
    expect(mockReads.profile_title_counts ?? 0).toBeGreaterThan(before);
    expect(view.queryByText('Could not load your counts')).toBeNull();
  });

  it('does not report an unread collection as an empty one', async () => {
    mockFailing.add('rankings');
    mockTables.rankings = [1, 2, 3].map((n) => rankedRow(`film-${n}`, n));

    const view = await open();

    await waitFor(() => expect(view.getByText('Could not load these rankings')).toBeTruthy());
    // The lie this replaced. Three films are ranked; the request for them did not return.
    expect(view.queryByText('Nothing ranked yet')).toBeNull();
  });

  it('repairs both halves of the wall from its one Try again', async () => {
    mockFailing.add('rankings');
    mockTables.rankings = [rankedRow('film-1', 1)];

    const view = await open();
    await waitFor(() => expect(view.getByText('Could not load these rankings')).toBeTruthy());
    const before = mockReads.rankings ?? 0;

    mockFailing.delete('rankings');
    await fireEvent.press(retryUnder(view, 'Could not load these rankings'));

    await waitFor(() => expect(view.getByLabelText(/Film film-1/)).toBeTruthy());
    // Movies and TV seasons are two reads and one wall, so one retry owes both.
    expect(mockReads.rankings ?? 0).toBeGreaterThanOrEqual(before + 2);
  });

  it('says the activity could not be read, rather than that there is none', async () => {
    mockFailing.add('feed_events');

    const view = await open();

    await waitFor(() => expect(view.getByText('Could not load your activity')).toBeTruthy());
    expect(view.queryByText('Nothing here yet')).toBeNull();
    expect(retryUnder(view, 'Could not load your activity')).toBeTruthy();
  });

  it('re-issues the activity read on Try again', async () => {
    mockFailing.add('feed_events');
    mockTables.feed_events = [failedActivity('e1')];

    const view = await open();
    await waitFor(() => expect(view.getByText('Could not load your activity')).toBeTruthy());
    const before = mockReads.feed_events ?? 0;

    mockFailing.delete('feed_events');
    await fireEvent.press(retryUnder(view, 'Could not load your activity'));

    await waitFor(() => expect(view.getAllByText(/Inception/)).toHaveLength(1));
    expect(mockReads.feed_events ?? 0).toBeGreaterThan(before);
    expect(view.queryByText('Could not load your activity')).toBeNull();
  });

  it('never puts the server’s own words on the screen', async () => {
    mockFailing.add('rankings');
    mockFailing.add('feed_events');

    const view = await open();

    await waitFor(() => expect(view.getByText('Could not load your counts')).toBeTruthy());
    // What the stand-in fails with. A reader is owed "check your connection"; a Postgres
    // code is a developer's sentence printed at somebody who cannot act on it.
    expect(view.queryByText(/08006/)).toBeNull();
    expect(view.queryByText(/connection failure/)).toBeNull();
  });
});

/**
 * **The order of the page, which the founder's final pass rearranged.**
 *
 * Identity, then the bio across the full width, then the stats, then the controls, then
 * the goals and the collection below them.
 *
 * Two things moved. The bio left the identity column, where it had two thirds of the
 * screen and competed with the name for it; and Share Profile and bingd. Awards moved
 * *below* the stat row, so identity flows into the numbers that describe it without a
 * row of buttons interrupting, and the two controls sit next to the goals and the
 * poster wall they actually lead to.
 *
 * Asserted through the order the page reads in rather than through any measurement,
 * because the sequence a reader's eye takes is what was wrong.
 */
describe('the shape of the page', () => {
  /**
   * Every string the page draws, in the order it draws them.
   *
   * An element whose children are all strings is joined into one entry, because
   * `<Text>@{username}</Text>` is two children and "@sai" is one thing on the screen.
   */
  const textsInOrder = (node: unknown, out: string[] = []): string[] => {
    if (typeof node === 'string') {
      out.push(node);
      return out;
    }
    if (Array.isArray(node)) {
      for (const child of node) textsInOrder(child, out);
      return out;
    }
    const children = (node as { children?: unknown[] })?.children;
    if (!children) return out;
    if (children.every((child) => typeof child === 'string')) {
      out.push(children.join(''));
      return out;
    }
    for (const child of children) textsInOrder(child, out);
    return out;
  };

  /** Where each of these first appears in that order. */
  const positions = (view: Awaited<ReturnType<typeof open>>, wanted: string[]) => {
    const texts = textsInOrder(view.toJSON());
    return wanted.map((want) => ({
      want,
      at: texts.findIndex((text) => text.includes(want)),
    }));
  };

  it('reads identity, bio, stats, buttons, Your 2026, then awards', async () => {
    /**
     * **Your 2026 moved above bingd. Awards** (founder, physical Android, 2026-09-07).
     *
     * The order was awards then goals, on "identity before intention". The founder
     * reversed it: an owner opens their own profile for the year they are having, so
     * the half of the page that is still moving comes before the half that has settled.
     *
     * The clock is pinned to September 2026, as the streak test below does: the heading
     * is the device's current year, so a literal `Your 2026` against a moving clock
     * failed the first time CI ran on 1 January (PR #415).
     */
    jest.useFakeTimers().setSystemTime(new Date(2026, 8, 2, 12));
    try {
      const view = await open();
      await waitFor(() => expect(view.getByText('Nothing ranked yet')).toBeTruthy());

      const found = positions(view, [
        '@sai',
        'Films, mostly.',
        'Followers',
        SHARE,
        // `bingd. Awards` was the second button in this row until 2026-09-06. It is a
        // section now and Invite friends took the slot — see `ProfileActions`.
        'Invite friends',
        // `SectionHeader` upper-cases, so both shelves are matched on what they render.
        asDrawn('Your 2026'),
        'bingd AWARDS',
        // Top ranked’s empty state, which is its only marker on an empty account.
        'Nothing ranked yet',
      ]);

      // Present at all, first: a missing piece would otherwise sort to the front as -1.
      for (const piece of found) expect([piece.want, piece.at >= 0]).toEqual([piece.want, true]);

      const order = found.map((piece) => piece.at);
      expect(order).toEqual([...order].sort((a, b) => a - b));
    } finally {
      jest.useRealTimers();
    }
  });

  /**
   * **The weekly streak is on the owner's own profile, and this is where that is
   * asserted** (founder, physical iOS 1.0.1 build 8).
   *
   * The streak has its own tests, and they all passed while the founder could not find
   * the row on a device: `StreakLine` decides what to say, and this screen decides
   * whether anything gets to say it. Nothing had ever asserted the second half, so the
   * row could be dropped from the profile shell — by moving `GoalsSection`, by losing
   * `streakUserId`, by wrapping either in a condition — and every streak test would
   * still be green.
   *
   * The rankings carry `created_at` inside the current week, which is the whole of what
   * `weeklyStreak` needs to answer with a live run. The clock is pinned so the fixture
   * is not a different week on the day this runs.
   */
  it('draws the weekly streak under Your 2026', async () => {
    jest.useFakeTimers().setSystemTime(new Date(2026, 8, 2, 12));
    try {
      const thisWeek = new Date(2026, 8, 1, 9).toISOString();
      mockTables.rankings = [1, 2].map((n) => ({
        ...rankedRow(`film-${n}`, n),
        created_at: thisWeek,
      }));

      const view = await open();

      await waitFor(() => expect(view.getByText(HONEY ? /^1 week streak/ : /🔥 1 week streak/)).toBeTruthy());
      const found = positions(view, [asDrawn('Your 2026'), HONEY ? '1 week streak' : '🔥', 'bingd AWARDS']);
      for (const piece of found)
        expect([piece.want, piece.at >= 0]).toEqual([piece.want, true]);
      const order = found.map((piece) => piece.at);
      expect(order).toEqual([...order].sort((a, b) => a - b));
    } finally {
      jest.useRealTimers();
    }
  });

  it('puts the Watchlist immediately after Top ranked', async () => {
    /**
     * **The founder's ordering decision, asserted as an ordering.** Top ranked says what
     * this person loves; Watchlist says what they want to watch next, and the second is
     * the one somebody else can act on — "I want to watch that too" is a reason to message
     * them. Anything between the two would break that reading, so the adjacency is the
     * test rather than mere presence.
     */
    mockTables.watchlist = [
      {
        user_id: 'user-1',
        media_item_id: 'w1',
        created_at: '2026-08-19T10:00:00Z',
        media_items: { ...movie('w1', 'Sicario'), season_number: null, parent: null },
      },
    ];

    const view = await open();
    await waitFor(() => expect(view.getByText(asDrawn('Watchlist'))).toBeTruthy());

    // `SectionHeader` upper-cases, so these are the headings as they appear in the tree.
    const found = positions(view, [asDrawn('Top ranked'), asDrawn('Watchlist'), asDrawn('Recent activity')]);
    for (const piece of found) expect([piece.want, piece.at >= 0]).toEqual([piece.want, true]);
    const [top, watchlist, activity] = found.map((piece) => piece.at);
    if (HONEY) {
      // §65.2 #04 in the new layout: Top ranked → Recent activity → Watchlist.
      expect(top).toBeLessThan(activity!);
      expect(activity!).toBeLessThan(watchlist!);
      return;
    }
    expect(top).toBeLessThan(watchlist!);
    expect(watchlist!).toBeLessThan(activity!);
  });

  it('shows no Watchlist section for an account that has saved nothing', async () => {
    // Same rule as everywhere else on this screen: a section with nothing in it is not a
    // section. On somebody else's profile this is also the privacy behaviour — see
    // `ProfileWatchlist.test.tsx`.
    const view = await open();
    await waitFor(() => expect(view.getByText(asDrawn('Top ranked'))).toBeTruthy());
    expect(view.queryByText(asDrawn('Watchlist'))).toBeNull();
  });

  it('keeps the bio out of the name column, where it used to wrap early', async () => {
    const view = await open();
    await waitFor(() => expect(view.getByText('@sai')).toBeTruthy());

    // The bio is drawn after the handle and before the stats, which is the full-width
    // block between the identity header and the counts — not a third line inside the
    // column the photo leaves.
    const [handle, bio, followers] = positions(view, ['@sai', 'Films, mostly.', 'Followers']);
    expect(handle!.at).toBeLessThan(bio!.at);
    expect(bio!.at).toBeLessThan(followers!.at);
  });

  it('shows no Taste Match against yourself', async () => {
    const view = await open();
    await waitFor(() => expect(view.getByText('@sai')).toBeTruthy());
    // A 100% match with your own catalogue is a tautology, and the badge slot under the
    // avatar is empty on this screen by construction.
    expect(view.queryByText('Match')).toBeNull();
  });
});

/**
 * **The goals year across local midnight on 31 December** (PR #415).
 *
 * `Your <year>` is `currentYear()`, the device's local year, read when `GoalsSection`
 * renders. So opening the profile after midnight, or coming back to it and making it render
 * again, has to show the new year. That year's goals are read under the new year's key,
 * last year's goals stay attached to last year, and a year with no goals set offers to set
 * one.
 *
 * Not covered here: a profile left open across midnight with nothing causing a render. No
 * test in this file claims it refreshes by itself.
 */
describe('the goals year at midnight on 31 December', () => {
  const goal2026 = { user_id: 'user-1', year: 2026, category: 'movies', target: 52 };

  it('shows Your 2026 with its goal before midnight', async () => {
    jest.useFakeTimers().setSystemTime(new Date(2026, 11, 31, 23, 58));
    try {
      mockTables.watch_goals = [goal2026];
      const view = await open();

      await waitFor(() => expect(view.getByText(/^0 of 52 /)).toBeTruthy());
      expect(view.getByText(asDrawn('Your 2026'))).toBeTruthy();
      expect(view.queryByText(asDrawn('Your 2027'))).toBeNull();
      expect(view.queryByText('Set a goal')).toBeNull();
    } finally {
      jest.useRealTimers();
    }
  });

  it('opened after midnight, shows Your 2027 and offers a goal, leaving 2026’s alone', async () => {
    jest.useFakeTimers().setSystemTime(new Date(2027, 0, 1, 0, 2));
    try {
      mockTables.watch_goals = [goal2026];
      const view = await open();

      await waitFor(() => expect(view.getByText('Set a goal')).toBeTruthy());
      expect(view.getByText(asDrawn('Your 2027'))).toBeTruthy();
      expect(view.queryByText(asDrawn('Your 2026'))).toBeNull();
      // 2026's target is not carried into 2027.
      expect(view.queryByText(/^0 of 52 /)).toBeNull();
    } finally {
      jest.useRealTimers();
    }
  });

  it('when the profile is returned to after midnight, moves to the new year', async () => {
    jest.useFakeTimers().setSystemTime(new Date(2026, 11, 31, 23, 58));
    try {
      mockTables.watch_goals = [goal2026];
      const view = await open();
      await waitFor(() => expect(view.getByText(/^0 of 52 /)).toBeTruthy());
      expect(view.getByText(asDrawn('Your 2026'))).toBeTruthy();

      // Midnight passes while the profile is mounted. Returning to it renders it again.
      jest.setSystemTime(new Date(2027, 0, 1, 0, 2));
      await view.rerender(<ProfileScreen />);

      await waitFor(() => expect(view.getByText(asDrawn('Your 2027'))).toBeTruthy());
      expect(view.queryByText(asDrawn('Your 2026'))).toBeNull();
      await waitFor(() => expect(view.getByText('Set a goal')).toBeTruthy());
      expect(view.queryByText(/^0 of 52 /)).toBeNull();
    } finally {
      jest.useRealTimers();
    }
  });
});

/**
 * **The founder's physical-QA finding, as a regression.**
 *
 * "Suraj Kandukuri earned the Spark award" rendered the canonical Spark glyph in the
 * Feed and a beige tile reading **S** here. The data was never missing: this row is the
 * same `FeedItem` from the same `activityPage` call the feed reads, so `event.award` was
 * populated all along. Only the feed passed `lead`, so `ActivityRow` fell back to a
 * poster that does not exist and `MissingArtwork` drew the initial of the award's name.
 *
 * `ActivityLead.test.tsx` asserts what the resolver returns. This asserts that the
 * profile *asks* it — which is the half that was broken, and the half a unit test on the
 * resolver could never have caught.
 */
describe('an award in Recent activity', () => {
  const awardActivity = () => ({
    id: 'award-1',
    type: 'award_earned',
    actor_id: 'user-1',
    media_item_id: null,
    created_at: '2026-08-15T00:00:00Z',
    causal_at: '2026-08-15T00:00:00Z',
    causal_step: 2,
    payload: {
      award: 'boom-club',
      tier: 'spark',
      award_name: 'Boom Club',
      tier_label: 'Spark',
    },
    media_items: null,
    profiles: { username: 'Sai', display_name: 'Sai', avatar_path: null },
  });

  it('leads with the canonical award artwork, not the initial of its name', async () => {
    mockTables.feed_events = [awardActivity()];
    const view = await open();

    await waitFor(() => expect(view.getByText(/Spark/)).toBeTruthy());

    if (HONEY) {
      expect(badgeFor('boom-club', 'spark').kind).toBe('art');
      expect(renderedText(view.toJSON())).not.toContain('✨');
    } else {
      expect(renderedText(view.toJSON())).toContain('✨');
    }
  });

  it('keeps the sentence, the timestamp and the comment control it already had', async () => {
    // The artwork was the only thing wrong. Everything else about the row is ordinary
    // and stays that way — including the actor avatar overlaid on the lead, which is
    // why the row still contains a lone initial and why the assertion above is about
    // the badge being present rather than about a letter being absent.
    mockTables.feed_events = [awardActivity()];
    const view = await open();

    // §68 C: on the actor's own page the row names the act alone ("Earned the …").
    await waitFor(() => expect(view.getByText(/earned the/i)).toBeTruthy());
    expect(view.getByText(/Spark/)).toBeTruthy();
    expect(view.getByLabelText(/Comment on Sai's activity/)).toBeTruthy();
    expect(renderedText(view.toJSON())).toContain('2026');
  });
});

/**
 * **Re-tapping the Profile tab** (founder, physical iOS 1.0.1 build 8).
 *
 * The nested states here are sheets, and a sheet is a place a reader experiences as a
 * second screen — so pressing the tab you are already on should leave it. Today every
 * one of them is a real `Modal` with `accessibilityViewIsModal`, so the tab bar is not
 * touchable while one is up; the behaviour is asserted anyway, because "the tab returns
 * you to the top of this section" is meant to be a property of the screen rather than a
 * consequence of one component's presentation.
 */
describe('re-tapping the Profile tab', () => {
  beforeEach(() => {
    mockTabPress.length = 0;
    mockNavigation.focused = true;
  });

  it('closes the awards sheet', async () => {
    const view = await open();
    await fireEvent.press(view.getByText('See all'));
    await waitFor(() => expect(view.getByLabelText('bingd Awards')).toBeTruthy());

    await act(async () => pressTab());

    await waitFor(() => expect(view.queryByLabelText('bingd Awards')).toBeNull());
  });

  it('leaves it open when the press arrives from another tab', async () => {
    const view = await open();
    await fireEvent.press(view.getByText('See all'));
    await waitFor(() => expect(view.getByLabelText('bingd Awards')).toBeTruthy());

    mockNavigation.focused = false;
    await act(async () => pressTab());

    expect(view.getByLabelText('bingd Awards')).toBeTruthy();
  });
});

/**
 * The five optional links, on the reader's own profile (20260921000100).
 *
 * The component that draws them is asserted in `ProfileSocialLinks.test.tsx`. What
 * belongs here is the other half: that this screen reads them off the session profile
 * and hands them over — a screen that forgot the prop would pass every test in that file
 * and draw nothing at all on the one profile its owner looks at most.
 */
describe('social links', () => {
  it('draws the ones this account has set, and nothing for the ones it has not', async () => {
    const view = await open();

    await waitFor(() => expect(view.getByText('@sai')).toBeTruthy());
    expect(view.getAllByRole('link').map((node) => node.props.accessibilityLabel)).toEqual([
      'Open Instagram profile',
      'Open website',
    ]);
  });
});

/**
 * **The Profile tab's six headings are section headings** (heading system, 2026-11-22):
 * YOUR 2026, bingd AWARDS (bingd still lower-case), TOP RANKED, WATCHLIST, LISTS and RECENT
 * ACTIVITY, in `sectionHeading` — the size somebody else's profile now draws the same
 * sections at, too (`PublicProfileScreen.test.tsx`).
 */
describe('the Profile headings', () => {
  it('draws all six as section headings', async () => {
    mockTables.watchlist = [
      {
        user_id: 'user-1',
        media_item_id: 'w1',
        created_at: '2026-08-19T10:00:00Z',
        media_items: { ...movie('w1', 'Sicario'), season_number: null, parent: null },
      },
    ];
    const view = await open();
    await waitFor(() => expect(view.getByText(asDrawn('Watchlist'))).toBeTruthy());

    // bingd AWARDS is stubbed in this file (see the mock above), so here it is the size
    // the tab asks for; `ProfileAwards.test.tsx` asserts the section draws it at that size.
    expect(view.getByTestId('awards-heading-large')).toBeTruthy();

    const headings = [(HONEY ? /^Your \d{4}$/ : /^YOUR \d{4}$/), asDrawn('Top ranked'), asDrawn('Watchlist'), asDrawn('Lists'), asDrawn('Recent activity')];
    const sizes = headings.map((heading) => {
      const style = StyleSheet.flatten(view.getByText(heading).props.style) as TextStyle | undefined;
      return [String(heading), style?.fontSize];
    });
    expect(sizes).toEqual(
      headings.map((heading) => [
        String(heading),
        (HONEY ? theme.typography.title2 : theme.typography.sectionHeading).fontSize,
      ]),
    );
  });
});

/**
 * **One profile card** (founder Preview QA, 2026-11-07): the identity, stats and the two
 * actions on one raised surface, the actions centred side by side.
 */
describe('the profile card', () => {
  it('holds the identity, the stats and the centred actions on one raised surface', async () => {
    const view = await open();
    if (HONEY) {
      // §68 C, BI3: no card. The identity is on the page: the name leads at the left, level
      // with the photo, which alone meets the cover at the right; one rule above the stats and
      // one above two text actions. Editing lives in Settings, so no Edit profile here.
      expect(view.queryByTestId('profile-card')).toBeNull();
      const identity = view.getByTestId('profile-identity');
      const flat = StyleSheet.flatten(identity.props.style);
      expect(flat.backgroundColor).toBeUndefined();
      expect(flat.borderWidth).toBeUndefined();
      const top = within(identity).getByTestId('profile-identity-row');
      expect(StyleSheet.flatten(top.props.style).marginTop).toBe(-AVATAR_MEET);
      const [lead, trail] = top.children as unknown as Parameters<typeof within>[0][];
      expect(within(lead!).getByTestId('profile-name')).toBeTruthy();
      expect(within(trail!).getByTestId('profile-avatar-ring')).toBeTruthy();
      expect(within(top).queryByRole('button', { name: 'Edit profile' })).toBeNull();
      expect(within(identity).getByText('@sai')).toBeTruthy();
      expect(within(identity).getAllByTestId('profile-rule')).toHaveLength(2);
      expect(within(identity).getByTestId('profile-handle-row')).toBeTruthy();
      const actions = within(identity).getByTestId('profile-actions-pair');
      for (const button of within(actions).getAllByRole('button')) {
        expect(button).toHaveStyle({ borderColor: theme.semantic.action, borderWidth: 2, minHeight: 36 });
      }
      expect(within(actions).getByRole('button', { name: 'Share profile' })).toBeTruthy();
      expect(within(actions).getByRole('button', { name: 'Invite friends' })).toBeTruthy();
      return;
    }
    const card = view.getByTestId('profile-card');
    const style = StyleSheet.flatten(card.props.style);
    expect(style.backgroundColor).toBeDefined();
    expect(style.borderRadius).toBeGreaterThan(0);
    expect(within(card).getByText('@sai')).toBeTruthy();
    expect(within(card).getByText('Share Profile')).toBeTruthy();
    expect(within(card).getByText('Invite friends')).toBeTruthy();
    const row = StyleSheet.flatten(within(card).getByTestId('profile-actions-compact').props.style);
    expect(row).toMatchObject({ flexDirection: 'row', justifyContent: 'center' });
  });
});


describe('New Year goal reminder arrival', () => {
  beforeEach(() => {
    jest.useFakeTimers().setSystemTime(new Date(2027, 0, 2, 10));
    mockTables.watch_goals = [{ user_id: 'user-1', year: 2026, category: 'movies', target: 52 }];
  });
  afterEach(() => { jest.useRealTimers(); });

  it('opens once on cold arrival and writes only a deliberate 2027 target', async () => {
    mockProfileParams = { goalYear: '2027' };
    const view = await open();
    const field = await view.findByLabelText('Movies');
    expect(field.props.value).toBe('');
    expect(view.getByText('Your 2027 goals')).toBeTruthy();
    expect(mockRpcCalls.filter((c) => c.name === 'set_watch_goal')).toEqual([]);
    await fireEvent.changeText(field, '24');
    await fireEvent.press(view.getByText('Save'));
    await waitFor(() => expect(view.queryByText('Your 2027 goals')).toBeNull());
    expect(mockRpcCalls.filter((c) => c.name === 'set_watch_goal')).toEqual([
      { name: 'set_watch_goal', args: { p_year: 2027, p_category: 'movies', p_target: 24 } },
    ]);
    expect(mockProfileParams.goalYear).toBeUndefined();
  });

  it('works on a mounted tab, and cancel does not reopen or save', async () => {
    const view = await open();
    await view.findByText('Set a goal');
    mockProfileParams = { goalYear: '2027' };
    await view.rerender(<ProfileScreen />);
    await fireEvent.press(await view.findByText('Cancel'));
    await view.rerender(<ProfileScreen />);
    expect(view.queryByText('Your 2027 goals')).toBeNull();
    expect(mockProfileParams.goalYear).toBeUndefined();
    expect(mockRpcCalls.filter((c) => c.name === 'set_watch_goal')).toEqual([]);
  });

  it.each(['stale', 'malformed', 'already set', 'read failed'])('does not open for %s', async (why) => {
    mockProfileParams = { goalYear: why === 'stale' ? '2026' : why === 'malformed' ? '2027x' : '2027' };
    if (why === 'already set') {
      mockTables.watch_goals!.push({ user_id: 'user-1', year: 2027, category: 'movies', target: 20 });
    }
    if (why === 'read failed') mockFailing.add('watch_goals');
    const view = await open();
    await waitFor(() => expect(mockProfileParams.goalYear).toBeUndefined());
    expect(view.queryByText('Your 2027 goals')).toBeNull();
    expect(mockRpcCalls.filter((c) => c.name === 'set_watch_goal')).toEqual([]);
  });
});
