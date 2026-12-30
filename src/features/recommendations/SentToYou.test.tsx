import { act, fireEvent, waitFor } from '@testing-library/react-native';
import { showFacet } from '@/test-utils/filter-facets';

import { prefStore } from '@/test-utils/prefs-store';
import { renderWithProviders } from '@/test-utils/render';

// Not colocated with the screen: everything under app/ is pulled into the bundle by
// expo-router's require.context, which has no exclusion for test files. See
// app-directory.test.ts.
import RecommendationsScreen from '../../../app/(tabs)/recommendations';

import { resetDismissLanes } from './use-dismiss-received';
import { resetMarkSentSeen } from './use-mark-sent-seen';
import { SENT_LIMIT, relativeTime, resetSentToYouSource } from './use-sent-to-you';

const mockPush = jest.fn();
const mockRpc = jest.fn();
let mockRpcResults: Record<string, unknown> = {};
let mockWatchlist: unknown[] = [];

/**
 * What each RPC fails with, when it is asked to. Keyed by name so one call can be made
 * to fail while the rest of the screen keeps loading — a failure that took the whole
 * screen down with it would prove nothing about what the bookmark does.
 */
let mockRpcErrors: Record<string, unknown> = {};
/**
 * Recommendations the server holds as removed from Sent to You (20261130001200): written by a
 * successful `dismiss_received_recommendation` / `restore_received_recommendation`, and left
 * out of both list reads, as the recipient policy does.
 */
const mockDismissed = new Set<string>();
/**
 * RPCs held unanswered until the test releases them: a slow server, for the open-menu race.
 * A gate rather than a timer, so the order of events is the test's and not the machine's
 * load (a 400 ms timer answered before the menu opened on a loaded runner, C11 QA).
 */
const mockRpcHeld: Record<string, { gate: Promise<void>; release: () => void }> = {};
const holdRpc = (name: string) => {
  let release = () => {};
  const gate = new Promise<void>((done) => {
    release = done;
  });
  mockRpcHeld[name] = { gate, release };
  return release;
};
/**
 * How many times each table has actually been read.
 *
 * An invalidation only means something if a read follows it, so the reconciliation tests
 * assert the refetch rather than that a helper was called. Independent review 21e: the
 * mutant survived because the integration was missing, not because an assertion was weak.
 */
const mockReads: Record<string, number> = {};

/**
 * Hermetic: For You remembers its selection per account (2026-11-12), and the real store's
 * memory mirror would carry one test's Top Rated or TV into the next. See `prefs-store`.
 */
jest.mock('@/lib/prefs', () => jest.requireActual('@/test-utils/prefs-store').prefsModule);
beforeEach(() => prefStore.reset());

jest.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: (name: string, args: unknown) => {
      mockRpc(name, args);
      const error = mockRpcErrors[name] ?? null;
      const id = (args as { p_recommendation_id?: string } | null)?.p_recommendation_id ?? '';
      if (!error && name === 'dismiss_received_recommendation') mockDismissed.add(id);
      if (!error && name === 'restore_received_recommendation') mockDismissed.delete(id);
      const served = mockRpcResults[name] ?? null;
      const data =
        Array.isArray(served) && name.startsWith('recommendations_to_me')
          ? served.filter((row: { id: string }) => !mockDismissed.has(row.id))
          : served;
      const answer = { data: error ? null : data, error };
      const held = mockRpcHeld[name];
      return held ? held.gate.then(() => answer) : Promise.resolve(answer);
    },
    from: (table: string) => {
      mockReads[table] = (mockReads[table] ?? 0) + 1;
      const chain = {
        select: () => chain,
        eq: () => chain,
        // `useSentToYou` asks `rankings` which of the ids it just fetched this reader
        // has already ranked. Swallowing `in` would make that read answer for the
        // whole table, which is a different question.
        in: () => chain,
        // `useWatchlist` pages by keyset (`lib/read-all.ts`): `.gt(...).order(...).limit(...)`.
        // Without these two the real watchlist read threw here, and a bookmark that waits for
        // a settled watchlist (L1l) never had one; LogScreen.test records the same correction.
        gt: () => chain,
        limit: () => chain,
        order: () => chain,
        then: (resolve: (value: unknown) => unknown) => {
          if (mockFailing.has(table)) {
            return resolve({ data: null, error: { code: '08006', message: 'unreachable' } });
          }
          if (table === 'watchlist') return resolve({ data: mockWatchlist, error: null });
          if (table === 'rankings') {
            return resolve({
              data: mockRanked.map((id) => ({ media_item_id: id })),
              error: null,
            });
          }
          return resolve({ data: [], error: null });
        },
      };
      return chain;
    },
  },
}));

/** Media items this reader has already ranked, as `rankings` would report them. */
let mockRanked: string[] = [];
/** Tables whose reads come back as a Postgres error. */
const mockFailing = new Set<string>();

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
  useLocalSearchParams: () => ({}),
  useRouter: () => ({ push: mockPush, replace: () => {}, back: () => {} }),
  Stack: { Screen: () => null },
}));

// A real string, as on a device: `mark_recommendations_seen` sends one per attempt (FU1113-E).
let mockOperation = 0;
jest.mock('expo-crypto', () => ({ randomUUID: () => `operation-${++mockOperation}` }));

jest.mock('@/features/auth', () => ({
  useCurrentProfile: () => ({
    id: 'user-1',
    username: 'sai',
    display_name: 'Sai',
    avatar_path: null,
    avatarUri: null,
  }),
}));

/**
 * For You's engine is three cached queries and a scorer, and none of it is what these
 * tests are about. The wall is stood in for; the half under test is the human one and
 * the filter state the two share.
 */
const mockSlate = {
  items: [],
  candidatePool: [
    {
      mediaItemId: 'pool-1',
      title: 'A Comedy',
      seriesTitle: null,
      kind: 'movie',
      year: 2020,
      posterPath: null,
      genres: ['Comedy'],
      language: 'en',
      runtimeMinutes: null,
      score: null,
      bucket: null,
      watchedOn: null,
    },
    {
      mediaItemId: 'pool-2',
      title: 'A Horror',
      seriesTitle: null,
      kind: 'movie',
      year: 2020,
      posterPath: null,
      genres: ['Horror'],
      language: 'en',
      runtimeMinutes: null,
      score: null,
      bucket: null,
      watchedOn: null,
    },
  ],
  anchorsUsed: 0,
  lowData: true,
  taste: null,
};

jest.mock('@/features/recommendations/use-for-you', () => ({
  useForYou: () => ({
    data: mockSlate,
    isPending: false,
    isError: false,
    refetch: () => Promise.resolve(),
  }),
}));

const recommendation = (over: Record<string, unknown> = {}) => ({
  id: 'r1',
  sender_id: 'user-2',
  sender_username: 'ada',
  sender_display_name: 'Ada',
  sender_avatar_path: null,
  media_item_id: 'film-1',
  media_kind: 'movie',
  media_title: 'Inception',
  series_title: null,
  poster_path: null,
  release_date: '2010-07-16',
  genres: ['Comedy'],
  original_language: 'en',
  runtime_minutes: 148,
  recommended_at: '2026-08-15T10:00:00.000Z',
  opened_at: null,
  ...over,
});

/**
 * Sent to you is the first chip in the filter row rather than a tab of its own.
 *
 * It was a peer of the whole engine, which made the top of the screen a two-level
 * navigation for one wall. As a chip it is what it always was: a narrowing of "things
 * to watch" down to "things people sent me".
 */
const openSent = async (view: Awaited<ReturnType<typeof renderWithProviders>>) => {
  await fireEvent.press(view.getByText(/^Sent to You/));
};

beforeEach(() => {
  mockPush.mockReset();
  mockRpc.mockReset();
  mockRpcResults = { my_notifications: [], recommendations_to_me: [] };
  // A backend without 20261121000400 unless a test says otherwise: these tests are about the
  // legacy `recommendations_to_me` path, which the client falls back to on PGRST202.
  mockRpcErrors = { recommendations_to_me_page: { code: 'PGRST202', message: 'not found' } };
  for (const key of Object.keys(mockRpcHeld)) {
    mockRpcHeld[key]!.release();
    delete mockRpcHeld[key];
  }
  mockWatchlist = [];
  mockRanked = [];
  mockFailing.clear();
  for (const key of Object.keys(mockReads)) delete mockReads[key];
  resetMarkSentSeen();
  mockDismissed.clear();
  resetDismissLanes();
  // Re-tapping's tests leave the tab unfocused, and an unfocused tab marks nothing.
  mockNavigation.focused = true;
});

describe('the wall and the list', () => {
  /**
   * **The Recommended ▾ menu stays open when Sent to You lands under it** (2026-11-11).
   * The list's loading state drew the toolbar in a fragment and the loaded list drew it in
   * a scroller, so a menu opened before the list arrived closed by itself when it did.
   */
  it('leaves the menu open when the list lands under it', async () => {
    mockRpcResults.recommendations_to_me = [recommendation()];
    const release = holdRpc('recommendations_to_me');
    const view = await renderWithProviders(<RecommendationsScreen />);
    await fireEvent.press(await view.findByLabelText(/^Sent to You/));
    // Before: the list's read has gone out and has not been answered.
    await waitFor(() =>
      expect(mockRpc.mock.calls.some(([name]) => name === 'recommendations_to_me')).toBe(true),
    );
    expect(view.queryByText('Inception (2010)')).toBeNull();

    await fireEvent.press(view.getByLabelText(/^Showing /));
    await view.findByRole('menuitem', { name: /^Top Rated/ });
    // During: the menu is open over a list that still has not landed.
    expect(view.queryByText('Inception (2010)')).toBeNull();
    expect(view.getByLabelText(/^Showing /).props.accessibilityState).toMatchObject({
      expanded: true,
    });

    // After: the list arrives while the menu is open, and the menu stays.
    await act(async () => {
      release();
    });
    await waitFor(() => expect(view.getByText('Inception (2010)')).toBeTruthy());
    expect(view.getByRole('menuitem', { name: /^Top Rated/ })).toBeTruthy();
    expect(view.getByLabelText(/^Showing /).props.accessibilityState).toMatchObject({
      expanded: true,
    });
  });

  it('keeps human recommendations out of the algorithmic wall', async () => {
    mockRpcResults.recommendations_to_me = [recommendation()];
    const view = await renderWithProviders(<RecommendationsScreen />);

    // The wall is showing and the friend's title is not on it. PRD §13: the engine may
    // only give reasons it can reproduce from stored signals, and a friend's opinion is
    // not one of them.
    //
    // Asserted on the category control rather than on a heading, because the headings
    // are gone: a screen reached from a tab called For you does not need a band of
    // prose saying For you.
    await waitFor(() => expect(view.getByLabelText('Showing Recommended')).toBeTruthy());
    expect(view.getByRole('radio', { name: 'Movies' }).props.accessibilityState?.selected).toBe(true);
    expect(view.queryByText('Inception')).toBeNull();
    expect(view.queryByText('For you')).toBeNull();
    expect(view.queryByText('Based on your taste')).toBeNull();
    expect(view.queryByText(/^Inspired by/)).toBeNull();
  });

  it('counts what has not been opened on the shortcut itself', async () => {
    mockRpcResults.recommendations_to_me = [
      recommendation(),
      recommendation({ id: 'r2', media_item_id: 'film-2', opened_at: '2026-08-16T10:00:00.000Z' }),
    ];
    const view = await renderWithProviders(<RecommendationsScreen />);

    // The count is the shortcut's badge now, and its label says it in full.
    await waitFor(() =>
      expect(view.getByRole('button', { name: 'Sent to You, 1 new' })).toBeTruthy(),
    );
    expect(view.getByText('1', { includeHiddenElements: true })).toBeTruthy();
  });

  /**
   * **D5: the shortcut counts and says unread, as "new"** (founder, 2026-11-13). Unread is
   * neither opened nor seen in the list (FU1113-E), so a seen-but-unopened row and an
   * opened row are not counted, and the spoken label says "new", not "unopened".
   */
  it('speaks the unread count as new: two unread, one seen, one opened give 2 new', async () => {
    mockRpcResults.recommendations_to_me = [
      recommendation(),
      recommendation({ id: 'r2', media_item_id: 'film-2' }),
      recommendation({ id: 'r3', media_item_id: 'film-3', seen_at: '2026-08-16T09:00:00.000Z' }),
      recommendation({ id: 'r4', media_item_id: 'film-4', opened_at: '2026-08-16T10:00:00.000Z' }),
    ];
    const view = await renderWithProviders(<RecommendationsScreen />);

    await waitFor(() =>
      expect(view.getByRole('button', { name: 'Sent to You, 2 new' })).toBeTruthy(),
    );
    expect(view.getByText('2', { includeHiddenElements: true })).toBeTruthy();
    expect(view.queryByLabelText(/unopened/)).toBeNull();
  });

  /**
   * **Codex review, #290.** A full page of unopened rows, every one already seen: nothing in
   * hand is unread, but the server orders by opened only, so unread rows may sit past the
   * cap. The shortcut keeps an indicator rather than going blank.
   */
  it('keeps an indicator when a capped page is all seen but unopened', async () => {
    mockRpcResults.recommendations_to_me = Array.from({ length: SENT_LIMIT }, (_, i) =>
      recommendation({
        id: `r${i}`,
        media_item_id: `film-${i}`,
        seen_at: '2026-08-16T09:00:00.000Z',
      }),
    );
    const view = await renderWithProviders(<RecommendationsScreen />);

    await waitFor(() =>
      expect(view.getByRole('button', { name: 'Sent to You, more may be new' })).toBeTruthy(),
    );
    expect(view.getByText('New', { includeHiddenElements: true })).toBeTruthy();
  });

  it('names the sender and how long ago, which is what the row is for', async () => {
    mockRpcResults.recommendations_to_me = [recommendation()];
    const view = await renderWithProviders(<RecommendationsScreen />);
    await openSent(view);

    await waitFor(() => expect(view.getByText('Inception (2010)')).toBeTruthy());
    expect(view.getByText(/Ada recommended this · /)).toBeTruthy();
  });

  it('puts unopened first, in the order the server returned', async () => {
    // The server orders unopened first and newest within that. The client must not
    // re-sort: two sorts over one list is how a screen comes to disagree with the
    // count above it.
    mockRpcResults.recommendations_to_me = [
      recommendation({ id: 'r2', media_item_id: 'film-2', media_title: 'Heat' }),
      recommendation({ id: 'r1', media_item_id: 'film-1', opened_at: '2026-08-16T10:00:00.000Z' }),
    ];
    const view = await renderWithProviders(<RecommendationsScreen />);
    await openSent(view);

    await waitFor(() => expect(view.getByText('Heat (2010)')).toBeTruthy());
    const titles = view
      .getAllByText(/\(2010\)$/)
      .map((node) => [node.props.children].flat().join(''));
    expect(titles).toEqual(['Heat (2010)', 'Inception (2010)']);
  });

  it('tints only what is unread, and a failed mark leaves it tinted (FU1113-E)', async () => {
    // The mark fails, so the server's own word stands: the unopened, unseen row keeps the
    // tint and the dot; the opened one and the already-seen one never had them.
    mockRpcErrors.mark_recommendations_seen = { code: '08006', message: 'unreachable' };
    mockRpcResults.recommendations_to_me = [
      recommendation({ id: 'r2', media_item_id: 'film-2', media_title: 'Heat' }),
      recommendation({ id: 'r3', media_item_id: 'film-3', seen_at: '2026-08-16T09:00:00.000Z' }),
      recommendation({ id: 'r1', media_item_id: 'film-1', opened_at: '2026-08-16T10:00:00.000Z' }),
    ];
    const view = await renderWithProviders(<RecommendationsScreen />);
    await openSent(view);

    await waitFor(() =>
      expect(mockRpc).toHaveBeenCalledWith('mark_recommendations_seen', {
        p_operation_id: expect.any(String),
        p_ids: ['r2'],
      }),
    );
    await waitFor(() => expect(view.getByTestId('sent-unopened-film-2')).toBeTruthy());
    expect(view.queryByTestId('sent-unopened-film-3')).toBeNull();
    expect(view.queryByTestId('sent-unopened-film-1')).toBeNull();
    expect(view.getByRole('button', { name: 'Sent to You, 1 new' })).toBeTruthy();
  });

  it('records the open on the way to the title, once', async () => {
    mockRpcResults.recommendations_to_me = [recommendation()];
    const view = await renderWithProviders(<RecommendationsScreen />);
    await openSent(view);

    await waitFor(() => expect(view.getByText('Inception (2010)')).toBeTruthy());
    await fireEvent.press(view.getByText('Inception (2010)'));

    // A plain title route since the note (20260929000100): the title page asks who
    // recommended it however the reader arrives, and this tap only seeds that answer.
    expect(mockPush).toHaveBeenCalledWith('/title/film-1');
    await waitFor(() =>
      expect(mockRpc).toHaveBeenCalledWith('mark_recommendation_opened', {
        p_recommendation_id: 'r1',
      }),
    );
  });

  it('does not re-record an open for a row that has one', async () => {
    mockRpcResults.recommendations_to_me = [
      recommendation({ opened_at: '2026-08-16T10:00:00.000Z' }),
    ];
    const view = await renderWithProviders(<RecommendationsScreen />);
    await openSent(view);

    await waitFor(() => expect(view.getByText('Inception (2010)')).toBeTruthy());
    await fireEvent.press(view.getByText('Inception (2010)'));

    expect(mockPush).toHaveBeenCalledWith('/title/film-1');
    expect(mockRpc).not.toHaveBeenCalledWith('mark_recommendation_opened', expect.anything());
  });

  it('shows the watchlist state and can change it from the row', async () => {
    mockRpcResults.recommendations_to_me = [recommendation()];
    const view = await renderWithProviders(<RecommendationsScreen />);
    await openSent(view);

    await waitFor(() =>
      expect(view.getByLabelText('Add Inception to your watchlist')).toBeTruthy(),
    );
    await fireEvent.press(view.getByLabelText('Add Inception to your watchlist'));

    await waitFor(() =>
      expect(mockRpc).toHaveBeenCalledWith(
        'set_watchlist',
        expect.objectContaining({ p_media_item_id: 'film-1', p_present: true }),
      ),
    );
  });

  /**
   * **A bookmark that commits and loses its reply.**
   *
   * `set_watchlist` writes the row, the connection dies before the 200 arrives, and
   * `writes.ts` reports `{ failed, changed }` (`lib/write-outcome.ts`). This screen used
   * to alert and return before invalidating, so the title stayed saved on the server and
   * unsaved on screen, and Queue Dragon went on counting the number from before it.
   * Independent review 21e, Major 3.
   */
  it('refetches the watchlist when a save may have landed anyway', async () => {
    mockRpcResults.recommendations_to_me = [recommendation()];
    // No SQLSTATE: the request was never answered, so nothing here can tell a refusal
    // from a commit whose reply was lost.
    mockRpcErrors.set_watchlist = { code: '', message: 'TypeError: Network request failed' };

    const view = await renderWithProviders(<RecommendationsScreen />);
    await openSent(view);
    await waitFor(() =>
      expect(view.getByLabelText('Add Inception to your watchlist')).toBeTruthy(),
    );
    const before = mockReads.watchlist ?? 0;

    await fireEvent.press(view.getByLabelText('Add Inception to your watchlist'));

    await waitFor(() => expect(mockReads.watchlist ?? 0).toBeGreaterThan(before));
  });

  it('refetches it for 08007 too, which carries a code and still proves nothing', async () => {
    // The finding that reopened all of this: `transaction_resolution_unknown` is a
    // SQLSTATE whose meaning is that the outcome is unknown. The previous rule — "an
    // error with a code means the server said no" — classified this as a refusal.
    mockRpcResults.recommendations_to_me = [recommendation()];
    mockRpcErrors.set_watchlist = { code: '08007', message: 'transaction resolution unknown' };

    const view = await renderWithProviders(<RecommendationsScreen />);
    await openSent(view);
    await waitFor(() =>
      expect(view.getByLabelText('Add Inception to your watchlist')).toBeTruthy(),
    );
    const before = mockReads.watchlist ?? 0;

    await fireEvent.press(view.getByLabelText('Add Inception to your watchlist'));

    await waitFor(() => expect(mockReads.watchlist ?? 0).toBeGreaterThan(before));
  });

  it('leaves the cache alone when the server refused outright', async () => {
    // The other half of the trade: a refusal this app raises on purpose proves nothing
    // was written, and a refetch there would be a round trip bought with nothing.
    mockRpcResults.recommendations_to_me = [recommendation()];
    mockRpcErrors.set_watchlist = { code: '42501', message: 'suspended' };

    const view = await renderWithProviders(<RecommendationsScreen />);
    await openSent(view);
    await waitFor(() =>
      expect(view.getByLabelText('Add Inception to your watchlist')).toBeTruthy(),
    );
    const before = mockReads.watchlist ?? 0;

    await fireEvent.press(view.getByLabelText('Add Inception to your watchlist'));

    await waitFor(() =>
      expect(mockRpc).toHaveBeenCalledWith('set_watchlist', expect.anything()),
    );
    expect(mockReads.watchlist ?? 0).toBe(before);
  });

  it('says nothing has been sent rather than showing an empty list', async () => {
    const view = await renderWithProviders(<RecommendationsScreen />);
    await openSent(view);

    await waitFor(() => expect(view.getByText('Nothing sent your way yet')).toBeTruthy());
  });
});

describe('the shared filter state', () => {
  it('survives a tab change and narrows both lists', async () => {
    mockRpcResults.recommendations_to_me = [
      recommendation(),
      recommendation({
        id: 'r2',
        media_item_id: 'film-2',
        media_title: 'Hereditary',
        genres: ['Horror'],
      }),
    ];
    const view = await renderWithProviders(<RecommendationsScreen />);

    // Choose Comedy on For you.
    await fireEvent.press(view.getByRole('button', { name: 'Filters' }));
    await showFacet(view, 'Genre');
    await waitFor(() => expect(view.getByText('Comedy')).toBeTruthy());
    await fireEvent.press(view.getByText('Comedy'));
    await fireEvent.press(view.getByText('Apply'));

    await waitFor(() => expect(view.getByRole('button', { name: 'Filters, 1 on' })).toBeTruthy());

    // Switch tabs. The founder's example: Comedy stays on, and only the Comedy
    // recommendation survives.
    await openSent(view);

    await waitFor(() => expect(view.getByText('Inception (2010)')).toBeTruthy());
    expect(view.queryByText('Hereditary (2010)')).toBeNull();
    expect(view.getByRole('button', { name: 'Filters, 1 on' })).toBeTruthy();
  });

  it('offers one obvious Clear all', async () => {
    mockRpcResults.recommendations_to_me = [
      recommendation({ id: 'r2', media_item_id: 'film-2', media_title: 'Hereditary', genres: ['Horror'] }),
    ];
    const view = await renderWithProviders(<RecommendationsScreen />);

    await fireEvent.press(view.getByRole('button', { name: 'Filters' }));

    await showFacet(view, 'Genre');
    await waitFor(() => expect(view.getByText('Comedy')).toBeTruthy());
    await fireEvent.press(view.getByText('Comedy'));
    await fireEvent.press(view.getByText('Apply'));

    await openSent(view);
    // Everything is filtered out, and the empty state points at the control rather
    // than growing a second one beside it.
    await waitFor(() => expect(view.getByText('Nothing matches your filters')).toBeTruthy());
    expect(view.getAllByLabelText('Clear all')).toHaveLength(1);

    await fireEvent.press(view.getByLabelText('Clear all'));
    await waitFor(() => expect(view.getByText('Hereditary (2010)')).toBeTruthy());
  });

  it('does not change a recommendation by filtering it out', async () => {
    mockRpcResults.recommendations_to_me = [recommendation()];
    const view = await renderWithProviders(<RecommendationsScreen />);

    await fireEvent.press(view.getByRole('button', { name: 'Filters' }));

    await showFacet(view, 'Genre');
    await waitFor(() => expect(view.getByText('Horror')).toBeTruthy());
    await fireEvent.press(view.getByText('Horror'));
    await fireEvent.press(view.getByText('Apply'));
    await openSent(view);

    await waitFor(() => expect(view.getByText('Nothing matches your filters')).toBeTruthy());
    // Filtering is a view. Nothing about it may reach the record — no open, no delete.
    expect(mockRpc).not.toHaveBeenCalledWith('mark_recommendation_opened', expect.anything());
  });
});

/**
 * **A title you have already ranked is not a recommendation** (founder, physical iOS
 * 1.0.1 build 8).
 *
 * *The Last of Us* was sitting in Sent to you on an account that had ranked it. Not a
 * stale row in the historical sense — the current invariant: `recommendations_to_me`
 * returns every delivered recommendation the recipient policy admits, and nothing asked
 * whether the recipient had since watched the thing. `fulfilled_at` exists but is
 * granted to nobody, is absent from the RPC's result, and is null on every row older
 * than the migration that added it, so it could not have answered this.
 *
 * The question asked instead is "has this reader ranked this media item", against
 * `rankings`. It is true of a recommendation from any era, needs no migration, and
 * destroys nothing.
 */
describe('a recommendation the reader has already ranked', () => {
  it('is absent, however old the row is', async () => {
    mockRpcResults.recommendations_to_me = [
      recommendation(),
      recommendation({ id: 'r2', media_item_id: 'film-2', media_title: 'Hereditary' }),
    ];
    // No fulfilment stamp anywhere: this is the pre-20260827000600 row the founder
    // found, and the ranking is the whole of the evidence.
    mockRanked = ['film-1'];

    const view = await renderWithProviders(<RecommendationsScreen />);
    await openSent(view);

    await waitFor(() => expect(view.getByText('Hereditary (2010)')).toBeTruthy());
    expect(view.queryByText('Inception (2010)')).toBeNull();
  });

  it('leaves an unranked recommendation exactly where it was', async () => {
    mockRpcResults.recommendations_to_me = [recommendation()];
    mockRanked = ['film-9'];

    const view = await renderWithProviders(<RecommendationsScreen />);
    await openSent(view);

    await waitFor(() => expect(view.getByText('Inception (2010)')).toBeTruthy());
  });

  it('reads the media item, so one season does not retire another', async () => {
    mockRpcResults.recommendations_to_me = [
      recommendation({
        id: 'r1',
        media_item_id: 'tlou-s1',
        media_kind: 'season',
        media_title: 'Season 1',
        series_title: 'The Last of Us',
      }),
      recommendation({
        id: 'r2',
        media_item_id: 'tlou-s2',
        media_kind: 'season',
        media_title: 'Season 2',
        series_title: 'The Last of Us',
      }),
    ];
    mockRanked = ['tlou-s1'];

    const view = await renderWithProviders(<RecommendationsScreen />);
    await openSent(view);
    // Seasons are on the TV side of the switch (founder QA, 2026-11-15). Its name carries
    // "new recommendations" once the list has landed (founder QA B6), so matched as a prefix.
    await fireEvent.press(view.getByRole('radio', { name: /^TV/ }));

    // Having watched Season 1 says nothing about Season 2, which is the same identity
    // rule the spoiler mask and the watchlist already use.
    await waitFor(() => expect(view.getByText('The Last of Us, S2 (2010)')).toBeTruthy());
    expect(view.queryByText('The Last of Us, S1 (2010)')).toBeNull();
  });

  it('says nothing has been sent when every row was already ranked', async () => {
    mockRpcResults.recommendations_to_me = [recommendation()];
    mockRanked = ['film-1'];

    const view = await renderWithProviders(<RecommendationsScreen />);
    await openSent(view);

    // The list is empty because there is nothing outstanding, not because a filter is
    // on — so it is the "nothing sent your way" state and not the filter one.
    await waitFor(() => expect(view.getByText('Nothing sent your way yet')).toBeTruthy());
    expect(view.queryByText('Nothing matches your filters')).toBeNull();
  });

  it('keeps the list when the ranking read fails, rather than emptying it', async () => {
    mockRpcResults.recommendations_to_me = [recommendation()];
    mockRanked = ['film-1'];
    mockFailing.add('rankings');

    const view = await renderWithProviders(<RecommendationsScreen />);
    await openSent(view);

    // Not knowing costs one recommendation staying on screen for a refresh. The other
    // answer would empty somebody's whole Sent to you because a supplementary query
    // timed out.
    await waitFor(() => expect(view.getByText('Inception (2010)')).toBeTruthy());
  });

  it('tells the sender nothing, then or ever', async () => {
    mockRpcResults.recommendations_to_me = [recommendation()];
    mockRanked = ['film-1'];

    const view = await renderWithProviders(<RecommendationsScreen />);
    await openSent(view);
    await waitFor(() => expect(view.getByText('Nothing sent your way yet')).toBeTruthy());

    // Hiding is a read. Fulfilment stays where it is — inside the ranking transaction,
    // once each — so an old row cannot be turned into a notification years later.
    expect(mockRpc).not.toHaveBeenCalledWith(
      'mark_recommendation_opened',
      expect.anything(),
    );
  });
});

describe('how recently', () => {
  const now = Date.parse('2026-08-17T12:00:00.000Z');

  it('reads as an interval while the interval is the useful fact', () => {
    expect(relativeTime('2026-08-17T11:59:30.000Z', now)).toBe('just now');
    expect(relativeTime('2026-08-17T11:30:00.000Z', now)).toBe('30m ago');
    expect(relativeTime('2026-08-17T06:00:00.000Z', now)).toBe('6h ago');
    expect(relativeTime('2026-08-15T12:00:00.000Z', now)).toBe('2d ago');
  });

  it('becomes a date once the interval has stopped meaning anything', () => {
    expect(relativeTime('2026-06-01T12:00:00.000Z', now)).toMatch(/2026/);
  });
});

/**
 * **Re-tapping the For You tab** (founder, physical iOS 1.0.1 build 8).
 *
 * Sent to you, Group Picks and the two Top Rated walls are modes of this one route, so
 * pressing the tab you are already on had nothing to pop and left the reader looking at
 * the thing they were trying to leave. The root is the personalised wall.
 */
describe('re-tapping the For You tab', () => {
  beforeEach(() => {
    mockTabPress.length = 0;
    mockNavigation.focused = true;
  });

  it('returns to the wall from Sent to you', async () => {
    mockRpcResults.recommendations_to_me = [recommendation()];
    const view = await renderWithProviders(<RecommendationsScreen />);
    await openSent(view);
    await waitFor(() => expect(view.getByText('Inception (2010)')).toBeTruthy());

    await act(async () => pressTab());

    // The list is gone and the chip is off, which together are "back on the wall". The
    // wall itself is stood in for in this file — see the note on `mockSlate`.
    await waitFor(() => expect(view.queryByText('Inception (2010)')).toBeNull());
    expect(view.getByText(/^Sent to You/).props.accessibilityState?.selected).not.toBe(true);
  });

  it('keeps the filters, which are answers the reader gave on purpose', async () => {
    mockRpcResults.recommendations_to_me = [recommendation()];
    const view = await renderWithProviders(<RecommendationsScreen />);

    await fireEvent.press(view.getByRole('button', { name: 'Filters' }));

    await showFacet(view, 'Genre');
    await waitFor(() => expect(view.getByText('Comedy')).toBeTruthy());
    await fireEvent.press(view.getByText('Comedy'));
    await fireEvent.press(view.getByText('Apply'));
    await openSent(view);

    await act(async () => pressTab());

    // Going back to the top of a section is not a reason to throw away what somebody
    // chose. The same rule Collection's own note states about its medium and filters.
    await waitFor(() => expect(view.getByRole('button', { name: 'Filters, 1 on' })).toBeTruthy());
  });

  it('stays where it is when the press arrives from another tab', async () => {
    mockRpcResults.recommendations_to_me = [recommendation()];
    const view = await renderWithProviders(<RecommendationsScreen />);
    await openSent(view);
    await waitFor(() => expect(view.getByText('Inception (2010)')).toBeTruthy());

    mockNavigation.focused = false;
    await act(async () => pressTab());

    expect(view.getByText('Inception (2010)')).toBeTruthy();
  });
});

/**
 * The sender's note in the row (20260929000100): the third line, up to two lines, quoted,
 * in place of the metadata it displaces. A row with no note is exactly what it was.
 */
describe('a note in the row', () => {
  it('shows the note as the third line, and leaves the metadata to the title page', async () => {
    mockRpcResults.recommendations_to_me = [
      recommendation({ message: 'The second half is insane.' }),
    ];
    const view = await renderWithProviders(<RecommendationsScreen />);
    await openSent(view);

    await waitFor(() => expect(view.getByText('“The second half is insane.”')).toBeTruthy());
    expect(view.getByText('“The second half is insane.”').props.numberOfLines).toBe(2);
    expect(view.queryByText(/148m/)).toBeNull();
  });

  it('keeps the metadata line when there is no note', async () => {
    mockRpcResults.recommendations_to_me = [recommendation({ message: null })];
    const view = await renderWithProviders(<RecommendationsScreen />);
    await openSent(view);

    await waitFor(() => expect(view.getByText(/148m/)).toBeTruthy());
    expect(view.queryByText(/“/)).toBeNull();
  });

  it('still records the open of a recommendation that carries a note', async () => {
    mockRpcResults.recommendations_to_me = [recommendation({ message: 'Watch it.' })];
    const view = await renderWithProviders(<RecommendationsScreen />);
    await openSent(view);

    await waitFor(() => expect(view.getByText('Inception (2010)')).toBeTruthy());
    await fireEvent.press(view.getByText('Inception (2010)'));
    await waitFor(() =>
      expect(mockRpc).toHaveBeenCalledWith('mark_recommendation_opened', {
        p_recommendation_id: 'r1',
      }),
    );
  });
});

/**
 * Sent to You read state (FU1113-E, 20261121000100). Unread is neither opened nor seen;
 * the list being on screen, loaded, marks what it draws as seen — and nothing else.
 */
describe('reading Sent to You', () => {
  const marks = () => mockRpc.mock.calls.filter(([name]) => name === 'mark_recommendations_seen');

  it('does not mark anything while For You is on screen', async () => {
    mockRpcResults.recommendations_to_me = [recommendation()];
    const view = await renderWithProviders(<RecommendationsScreen />);

    await waitFor(() =>
      expect(view.getByRole('button', { name: 'Sent to You, 1 new' })).toBeTruthy(),
    );
    await act(async () => {
      await new Promise((done) => setTimeout(done, 50));
    });
    expect(marks()).toHaveLength(0);
  });

  it('clears the dot and the tint for what it loaded, once', async () => {
    mockRpcResults.recommendations_to_me = [
      recommendation(),
      recommendation({ id: 'r2', media_item_id: 'film-2', media_title: 'Heat' }),
    ];
    const view = await renderWithProviders(<RecommendationsScreen />);
    await waitFor(() =>
      expect(view.getByRole('button', { name: 'Sent to You, 2 new' })).toBeTruthy(),
    );

    await openSent(view);

    await waitFor(() => expect(marks()).toHaveLength(1));
    expect(marks()[0][1]).toEqual({ p_operation_id: expect.any(String), p_ids: ['r1', 'r2'] });
    await waitFor(() => expect(view.queryByTestId('sent-unopened-film-1')).toBeNull());
    expect(view.queryByTestId('sent-unopened-film-2')).toBeNull();
    expect(view.getByRole('button', { name: 'Sent to You' })).toBeTruthy();
    // Both rows are still listed: reading removes nothing.
    expect(view.getByText('Inception (2010)')).toBeTruthy();
    expect(view.getByText('Heat (2010)')).toBeTruthy();
    expect(marks()).toHaveLength(1);
  });

  it('never opens, adds, dismisses or saves anything by reading', async () => {
    mockRpcResults.recommendations_to_me = [recommendation()];
    const view = await renderWithProviders(<RecommendationsScreen />);
    await openSent(view);

    await waitFor(() => expect(marks()).toHaveLength(1));
    const others = mockRpc.mock.calls
      .map(([name]) => name as string)
      .filter((name) =>
        /mark_recommendation_opened|add_recommendation|dismiss|watchlist|rank/.test(name),
      );
    expect(others).toEqual([]);
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('marks nothing while another tab is the focused one', async () => {
    mockRpcResults.recommendations_to_me = [recommendation()];
    // The tab is mounted while another one is selected. (Focus changes after mount arrive
    // as focus/blur events, which `use-mark-sent-seen.test.tsx` drives; this stand-in
    // navigator only reports `isFocused`.)
    mockNavigation.focused = false;
    const view = await renderWithProviders(<RecommendationsScreen />);
    await openSent(view);

    await waitFor(() => expect(view.getByText('Inception (2010)')).toBeTruthy());
    await act(async () => {
      await new Promise((done) => setTimeout(done, 50));
    });
    expect(marks()).toHaveLength(0);
    expect(view.getByTestId('sent-unopened-film-1')).toBeTruthy();
  });

  it('marks nothing when the list failed to load', async () => {
    mockRpcErrors.recommendations_to_me = { code: '08006', message: 'unreachable' };
    const view = await renderWithProviders(<RecommendationsScreen />);
    await openSent(view);

    await waitFor(() => expect(view.getByText('Could not load these')).toBeTruthy());
    expect(marks()).toHaveLength(0);
  });

  it('still records the open of a row it has marked seen', async () => {
    mockRpcResults.recommendations_to_me = [recommendation()];
    const view = await renderWithProviders(<RecommendationsScreen />);
    await openSent(view);
    await waitFor(() => expect(marks()).toHaveLength(1));

    await fireEvent.press(view.getByText('Inception (2010)'));
    await waitFor(() =>
      expect(mockRpc).toHaveBeenCalledWith('mark_recommendation_opened', {
        p_recommendation_id: 'r1',
      }),
    );
  });
});

/**
 * **Unread past the cap is reachable** (#290 Codex P2 #5, 20261121000400). Against a backend
 * with `recommendations_to_me_page`, seen rows sort after unread ones, so a reader who has
 * seen a full page of unread recommendations gets the next unread ones on the next fetch —
 * and until then the shortcut keeps saying more may be new, because the rank it reads is the
 * fetch-time one, not the optimistic mark.
 */
describe('Sent to You on the unread-first backend', () => {
  const marks = () => mockRpc.mock.calls.filter(([name]) => name === 'mark_recommendations_seen');
  const pageCalls = () =>
    mockRpc.mock.calls.filter(([name]) => name === 'recommendations_to_me_page');

  beforeEach(() => {
    delete mockRpcErrors.recommendations_to_me_page;
    resetSentToYouSource();
    mockRpcResults.mark_recommendations_seen = { status: 'ok', marked: 0 };
  });

  it('keeps the capped indicator after seeing a full unread page, then brings the next unread first', async () => {
    mockRpcResults.recommendations_to_me_page = Array.from({ length: SENT_LIMIT }, (_, i) =>
      recommendation({
        id: `u${i}`,
        media_item_id: `film-u${i}`,
        media_title: `Unread ${i}`,
        read_rank: 0,
      }),
    );
    const view = await renderWithProviders(<RecommendationsScreen />);
    await waitFor(() =>
      expect(
        view.getByRole('button', { name: `Sent to You, at least ${SENT_LIMIT} new` }),
      ).toBeTruthy(),
    );
    expect(mockRpc).not.toHaveBeenCalledWith('recommendations_to_me', expect.anything());

    await openSent(view);
    await waitFor(() => expect(marks()).toHaveLength(1));
    expect(marks()[0][1]).toMatchObject({ p_ids: expect.arrayContaining(['u0', 'u199']) });

    // Nothing in hand is unread now, but the page was all unread when fetched: more may be.
    await waitFor(() =>
      expect(view.getByRole('button', { name: 'Sent to You, more may be new' })).toBeTruthy(),
    );
    expect(view.getByText('New', { includeHiddenElements: true })).toBeTruthy();
    // Marking does not refetch, so the rows do not jump under the reader.
    expect(pageCalls()).toHaveLength(1);
    expect(view.getByText('Unread 0 (2010)')).toBeTruthy();

    // The next fetch: the five unread rows past the old cap come first, the seen ones after.
    mockRpcResults.recommendations_to_me_page = [
      ...Array.from({ length: 5 }, (_, i) =>
        recommendation({
          id: `n${i}`,
          media_item_id: `film-n${i}`,
          media_title: `Next ${i}`,
          read_rank: 0,
        }),
      ),
      ...Array.from({ length: SENT_LIMIT - 5 }, (_, i) =>
        recommendation({
          id: `u${i}`,
          media_item_id: `film-u${i}`,
          media_title: `Unread ${i}`,
          seen_at: '2026-08-16T09:00:00.000Z',
          read_rank: 1,
        }),
      ),
    ];
    await act(async () => {
      await view.client.invalidateQueries({ queryKey: ['sent-to-you', 'user-1'] });
    });

    await waitFor(() => expect(view.getByText('Next 0 (2010)')).toBeTruthy());
    const titles = view
      .getAllByText(/\(2010\)$/)
      .map((node) => [node.props.children].flat().join(''));
    expect(titles.slice(0, 6)).toEqual([
      'Next 0 (2010)',
      'Next 1 (2010)',
      'Next 2 (2010)',
      'Next 3 (2010)',
      'Next 4 (2010)',
      'Unread 0 (2010)',
    ]);
    await waitFor(() => expect(marks()).toHaveLength(2));
    expect(marks()[1][1]).toMatchObject({ p_ids: ['n0', 'n1', 'n2', 'n3', 'n4'] });
    // The page now ends in seen rows, so every unread one is in hand: the count is exact.
    await waitFor(() => expect(view.getByRole('button', { name: 'Sent to You' })).toBeTruthy());
  });
});

/**
 * **Sent to You follows the Movies / TV switch** (founder QA, 2026-11-15). Movies lists
 * films; TV lists whole series and single seasons. What the other side holds is not drawn,
 * so it is not marked seen: it stays unread until the reader switches to it.
 */
describe('Sent to You and the Movies / TV switch', () => {
  const marks = () => mockRpc.mock.calls.filter(([name]) => name === 'mark_recommendations_seen');
  const mixed = () => [
    recommendation(),
    recommendation({
      id: 'r2',
      media_item_id: 'tlou-s1',
      media_kind: 'season',
      media_title: 'Season 1',
      series_title: 'The Last of Us',
    }),
    recommendation({
      id: 'r3',
      media_item_id: 'severance',
      media_kind: 'series',
      media_title: 'Severance',
    }),
  ];

  it('lists films on Movies, and series and seasons on TV', async () => {
    mockRpcResults.recommendations_to_me = mixed();
    const view = await renderWithProviders(<RecommendationsScreen />);
    await openSent(view);

    await waitFor(() => expect(view.getByText('Inception (2010)')).toBeTruthy());
    expect(view.queryByText('The Last of Us, S1 (2010)')).toBeNull();
    expect(view.queryByText(/Severance/)).toBeNull();

    await fireEvent.press(view.getByRole('radio', { name: 'TV, new recommendations' }));

    await waitFor(() => expect(view.getByText('The Last of Us, S1 (2010)')).toBeTruthy());
    expect(view.getByText(/Severance/)).toBeTruthy();
    expect(view.queryByText('Inception (2010)')).toBeNull();
  });

  /**
   * Since founder QA B6 the shortcut counts the side on screen (it said "3 new" over 1 film
   * and 2 TV rows before), so the TV rows' newness is the dot on TV, which stays through
   * reading Movies because reading Movies does not see them.
   */
  it('marks only the side on screen, and the other side when the reader switches to it', async () => {
    mockRpcResults.recommendations_to_me = mixed();
    const view = await renderWithProviders(<RecommendationsScreen />);
    await waitFor(() =>
      expect(view.getByRole('button', { name: 'Sent to You, 1 new' })).toBeTruthy(),
    );
    expect(view.getByRole('radio', { name: 'TV, new recommendations' })).toBeTruthy();
    await openSent(view);

    await waitFor(() => expect(marks()).toHaveLength(1));
    expect(marks()[0][1]).toEqual({ p_operation_id: expect.any(String), p_ids: ['r1'] });
    // Movies is read, so its count clears. The TV rows were not on screen: still new.
    await waitFor(() => expect(view.getByRole('button', { name: 'Sent to You' })).toBeTruthy());
    expect(view.getByTestId('compact-switch-indicator-tv', { includeHiddenElements: true })).toBeTruthy();

    await fireEvent.press(view.getByRole('radio', { name: 'TV, new recommendations' }));

    await waitFor(() => expect(marks()).toHaveLength(2));
    expect([...(marks()[1][1] as { p_ids: string[] }).p_ids].sort()).toEqual(['r2', 'r3']);
    // Both sides read: no count, and no dot on either half.
    await waitFor(() => expect(view.getByRole('button', { name: 'Sent to You' })).toBeTruthy());
    expect(view.getByRole('radio', { name: 'Movies' })).toBeTruthy();
    expect(view.queryByTestId('compact-switch-indicator-movies', { includeHiddenElements: true })).toBeNull();
    expect(view.queryByTestId('compact-switch-indicator-tv', { includeHiddenElements: true })).toBeNull();
    // Seeing is not opening.
    expect(mockRpc.mock.calls.some(([name]) => name === 'mark_recommendation_opened')).toBe(
      false,
    );
  });

  it('says the other side has them, rather than blaming a filter', async () => {
    mockRpcResults.recommendations_to_me = [mixed()[1]];
    const view = await renderWithProviders(<RecommendationsScreen />);
    await openSent(view);

    await waitFor(() => expect(view.getByText('No movies sent your way yet')).toBeTruthy());
    expect(view.getByText('Switch to TV to see what people have sent you.')).toBeTruthy();
    expect(view.queryByText('Nothing matches your filters')).toBeNull();
    expect(view.queryByText('Nothing sent your way yet')).toBeNull();
    // Nothing was drawn, so nothing was marked.
    await act(async () => {
      await new Promise((done) => setTimeout(done, 50));
    });
    expect(marks()).toHaveLength(0);
  });
});

/**
 * **The shortcut counts the side on screen; the other side is a dot** (founder QA B6,
 * 2026-11-15). Movies counts unread films, TV unread series and seasons, over every fetched
 * row on that side whatever the filters say. A side with unread rows while the other is
 * selected gets a dot on its half of the switch, said as "TV, new recommendations".
 */
describe('the Sent to You count follows Movies / TV', () => {
  const marks = () => mockRpc.mock.calls.filter(([name]) => name === 'mark_recommendations_seen');
  const show = (id: string, over: Record<string, unknown> = {}) =>
    recommendation({ id, media_item_id: id, media_kind: 'series', media_title: id, ...over });
  const film = (id: string, over: Record<string, unknown> = {}) =>
    recommendation({ id, media_item_id: id, media_title: id, ...over });

  beforeEach(() => {
    mockRpcResults.mark_recommendations_seen = { status: 'ok', marked: 0 };
  });

  it('shows 1 on Movies and 2 on TV for one unread film and two unread shows', async () => {
    mockRpcResults.recommendations_to_me = [film('f1'), show('s1'), show('s2')];
    const view = await renderWithProviders(<RecommendationsScreen />);

    await waitFor(() =>
      expect(view.getByRole('button', { name: 'Sent to You, 1 new' })).toBeTruthy(),
    );
    expect(view.getByText('1', { includeHiddenElements: true })).toBeTruthy();
    expect(view.getByRole('radio', { name: 'TV, new recommendations' })).toBeTruthy();
    // The selected half never carries the dot: its count is the shortcut's.
    expect(view.getByRole('radio', { name: 'Movies' })).toBeTruthy();
    expect(view.queryByTestId('compact-switch-indicator-movies', { includeHiddenElements: true })).toBeNull();

    // Switching the wall's medium, with the list closed, sees nothing.
    await fireEvent.press(view.getByRole('radio', { name: 'TV, new recommendations' }));
    await waitFor(() =>
      expect(view.getByRole('button', { name: 'Sent to You, 2 new' })).toBeTruthy(),
    );
    expect(view.getByRole('radio', { name: 'Movies, new recommendations' })).toBeTruthy();
    expect(view.queryByTestId('compact-switch-indicator-tv', { includeHiddenElements: true })).toBeNull();
    await act(async () => {
      await new Promise((done) => setTimeout(done, 50));
    });
    expect(marks()).toHaveLength(0);
  });

  it('draws no count when the side on screen has none, and the dot on the side that does', async () => {
    mockRpcResults.recommendations_to_me = [
      film('f1', { seen_at: '2026-08-16T09:00:00.000Z' }),
      film('f2', { opened_at: '2026-08-16T10:00:00.000Z' }),
      show('s1'),
    ];
    const view = await renderWithProviders(<RecommendationsScreen />);

    await waitFor(() =>
      expect(view.getByRole('radio', { name: 'TV, new recommendations' })).toBeTruthy(),
    );
    expect(view.getByRole('button', { name: 'Sent to You' })).toBeTruthy();
    expect(view.queryByText('1', { includeHiddenElements: true })).toBeNull();
    expect(view.queryByText('New', { includeHiddenElements: true })).toBeNull();
  });

  it('counts every row on this side, not only those the filters leave', async () => {
    // Two unread films, one a Horror. A Comedy filter hides it from the list, not from the
    // count: hiding is not reading, and it is still new when the filter comes off.
    mockRpcResults.recommendations_to_me = [film('f1'), film('f2', { genres: ['Horror'] })];
    const view = await renderWithProviders(<RecommendationsScreen />);
    await waitFor(() =>
      expect(view.getByRole('button', { name: 'Sent to You, 2 new' })).toBeTruthy(),
    );

    await fireEvent.press(view.getByRole('button', { name: 'Filters' }));

    await showFacet(view, 'Genre');
    await waitFor(() => expect(view.getByText('Comedy')).toBeTruthy());
    await fireEvent.press(view.getByText('Comedy'));
    await fireEvent.press(view.getByText('Apply'));
    await waitFor(() => expect(view.getByRole('button', { name: 'Filters, 1 on' })).toBeTruthy());
    expect(view.getByRole('button', { name: 'Sent to You, 2 new' })).toBeTruthy();

    await openSent(view);
    await waitFor(() => expect(marks()).toHaveLength(1));
    expect(marks()[0][1]).toMatchObject({ p_ids: ['f1'] });
    await waitFor(() =>
      expect(view.getByRole('button', { name: 'Sent to You, 1 new' })).toBeTruthy(),
    );
  });

  it('clears Movies by reading Movies, and keeps the TV dot until TV is read', async () => {
    mockRpcResults.recommendations_to_me = [film('f1'), show('s1'), show('s2')];
    const view = await renderWithProviders(<RecommendationsScreen />);
    await waitFor(() =>
      expect(view.getByRole('button', { name: 'Sent to You, 1 new' })).toBeTruthy(),
    );

    await openSent(view);
    await waitFor(() => expect(marks()).toHaveLength(1));
    expect(marks()[0][1]).toMatchObject({ p_ids: ['f1'] });
    await waitFor(() => expect(view.getByRole('button', { name: 'Sent to You' })).toBeTruthy());
    expect(view.getByRole('radio', { name: 'TV, new recommendations' })).toBeTruthy();
    expect(view.getByTestId('compact-switch-indicator-tv', { includeHiddenElements: true })).toBeTruthy();
    // Nothing else was marked: the shows were never drawn.
    await act(async () => {
      await new Promise((done) => setTimeout(done, 50));
    });
    expect(marks()).toHaveLength(1);
  });

  /**
   * The cap, per side. A full unread-first page that was all unread when fetched is a floor
   * for both sides, because the rows past it may be of either medium; the side's own rows
   * are fewer than the cap and would wrongly read as exact if they were asked instead.
   */
  it('says "at least" on both sides of a capped page, and New on a read side', async () => {
    delete mockRpcErrors.recommendations_to_me_page;
    resetSentToYouSource();
    mockRpcResults.recommendations_to_me_page = [
      ...Array.from({ length: 120 }, (_, i) => film(`f${i}`, { read_rank: 0 })),
      ...Array.from({ length: SENT_LIMIT - 120 }, (_, i) => show(`s${i}`, { read_rank: 0 })),
    ];
    const view = await renderWithProviders(<RecommendationsScreen />);

    await waitFor(() =>
      expect(view.getByRole('button', { name: 'Sent to You, at least 120 new' })).toBeTruthy(),
    );
    expect(view.getByText('120+', { includeHiddenElements: true })).toBeTruthy();
    expect(view.getByRole('radio', { name: 'TV, new recommendations' })).toBeTruthy();

    // Reading Movies: nothing in hand on Movies is unread, but more films may be past the cap.
    await openSent(view);
    await waitFor(() => expect(marks()).toHaveLength(1));
    expect((marks()[0][1] as { p_ids: string[] }).p_ids).toHaveLength(120);
    await waitFor(() =>
      expect(view.getByRole('button', { name: 'Sent to You, more may be new' })).toBeTruthy(),
    );
    expect(view.getByRole('radio', { name: 'TV, new recommendations' })).toBeTruthy();

    await fireEvent.press(view.getByRole('radio', { name: 'TV, new recommendations' }));
    await waitFor(() => expect(marks()).toHaveLength(2));
    expect((marks()[1][1] as { p_ids: string[] }).p_ids).toHaveLength(SENT_LIMIT - 120);
    // Both read and the page still a floor: New, and no dot, since no row proves either side.
    await waitFor(() =>
      expect(view.getByRole('button', { name: 'Sent to You, more may be new' })).toBeTruthy(),
    );
    expect(view.queryByTestId('compact-switch-indicator-movies', { includeHiddenElements: true })).toBeNull();
  });

  it('puts no dot on the switch over Top Rated, where Sent to You is not drawn', async () => {
    mockRpcResults.recommendations_to_me = [film('f1'), show('s1')];
    const view = await renderWithProviders(<RecommendationsScreen />);
    await waitFor(() =>
      expect(view.getByRole('radio', { name: 'TV, new recommendations' })).toBeTruthy(),
    );

    await fireEvent.press(view.getByLabelText(/^Showing /));
    await fireEvent.press(await view.findByRole('menuitem', { name: /^Top Rated/ }));

    await waitFor(() => expect(view.getByRole('radio', { name: 'TV' })).toBeTruthy());
    expect(view.queryByTestId('compact-switch-indicator-tv', { includeHiddenElements: true })).toBeNull();
  });
});

/**
 * **Remove from Sent to You** (founder request, 2026-11-22; 20261130001200). The row's ⋯
 * opens the menu, the one row there removes it at once, and the notice over the list offers
 * Undo. It is a different act from seeing, opening, bookmarking, a request's Dismiss and For
 * You's "not interested", and the tests below hold each of those apart.
 */
describe('removing a recommendation from Sent to You', () => {
  const dismissals = () =>
    mockRpc.mock.calls.filter(([name]) => name === 'dismiss_received_recommendation');
  const restores = () =>
    mockRpc.mock.calls.filter(([name]) => name === 'restore_received_recommendation');

  const removeFromMenu = async (
    view: Awaited<ReturnType<typeof renderWithProviders>>,
    name = 'Inception',
  ) => {
    await fireEvent.press(await view.findByLabelText(`More options for ${name}`));
    await fireEvent.press(await view.findByRole('button', { name: 'Remove from Sent to You' }));
  };

  beforeEach(() => {
    mockRpcResults.dismiss_received_recommendation = { status: 'ok', dismissed: true };
    mockRpcResults.restore_received_recommendation = { status: 'ok', restored: true };
  });

  it('offers it behind a compact ⋯ beside the bookmark, saying the sender is not told', async () => {
    mockRpcResults.recommendations_to_me = [recommendation()];
    const view = await renderWithProviders(<RecommendationsScreen />);
    await openSent(view);

    const more = await view.findByLabelText('More options for Inception');
    expect(more.props.accessibilityHint).toBe('Remove it from Sent to You');
    expect(view.getByLabelText('Add Inception to your watchlist')).toBeTruthy();

    await fireEvent.press(more);
    const row = await view.findByRole('button', { name: 'Remove from Sent to You' });
    expect(row.props.accessibilityHint).toBe('Ada won’t be told');
    // Opening the menu does nothing by itself.
    expect(dismissals()).toHaveLength(0);
  });

  it('removes the row at once, with Undo, and calls nothing else', async () => {
    mockRpcResults.recommendations_to_me = [
      recommendation(),
      recommendation({ id: 'r2', media_item_id: 'film-2', media_title: 'Heat' }),
    ];
    const view = await renderWithProviders(<RecommendationsScreen />);
    await openSent(view);
    await waitFor(() => expect(view.getByText('Inception (2010)')).toBeTruthy());

    await removeFromMenu(view);

    await waitFor(() => expect(view.queryByText('Inception (2010)')).toBeNull());
    expect(view.getByText('Heat (2010)')).toBeTruthy();
    expect(dismissals()).toEqual([
      [
        'dismiss_received_recommendation',
        { p_operation_id: expect.stringMatching(/^operation-/), p_recommendation_id: 'r1' },
      ],
    ]);
    expect(view.getByText('Removed “Inception” from Sent to You')).toBeTruthy();
    expect(view.getByRole('button', { name: 'Undo' })).toBeTruthy();

    // Not opened, not a pending request's dismiss, not For You's not-interested, not saved.
    const others = mockRpc.mock.calls
      .map(([name]) => name as string)
      .filter((name) =>
        /mark_recommendation_opened|add_recommendation|^dismiss_recommendation|dismiss_for_you|dismiss_all|watchlist|rank/.test(
          name,
        ),
      );
    expect(others).toEqual([]);
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('Undo puts it back', async () => {
    mockRpcResults.recommendations_to_me = [recommendation()];
    const view = await renderWithProviders(<RecommendationsScreen />);
    await openSent(view);
    await removeFromMenu(view);
    await waitFor(() => expect(view.getByText('Nothing sent your way yet')).toBeTruthy());

    await fireEvent.press(view.getByRole('button', { name: 'Undo' }));

    await waitFor(() => expect(view.getByText('Inception (2010)')).toBeTruthy());
    expect(restores()).toEqual([
      [
        'restore_received_recommendation',
        { p_operation_id: expect.stringMatching(/^operation-/), p_recommendation_id: 'r1' },
      ],
    ]);
    // A fresh id for the Undo: the dismissal's own id is spent.
    expect(restores()[0][1].p_operation_id).not.toBe(dismissals()[0][1].p_operation_id);
    expect(view.queryByText('Removed “Inception” from Sent to You')).toBeNull();
  });

  it('removes one sender’s recommendation of a title and keeps another sender’s', async () => {
    mockRpcResults.recommendations_to_me = [
      recommendation(),
      recommendation({
        id: 'r2',
        sender_id: 'user-3',
        sender_username: 'ben',
        sender_display_name: 'Ben',
      }),
    ];
    const view = await renderWithProviders(<RecommendationsScreen />);
    await openSent(view);
    await waitFor(() => expect(view.getAllByText('Inception (2010)')).toHaveLength(2));

    const [adasMenu] = view.getAllByLabelText('More options for Inception');
    if (!adasMenu) throw new Error('no ⋯ on the first row');
    await fireEvent.press(adasMenu);
    await fireEvent.press(await view.findByRole('button', { name: 'Remove from Sent to You' }));

    await waitFor(() => expect(view.getAllByText('Inception (2010)')).toHaveLength(1));
    expect(view.getByText(/Ben recommended this · /)).toBeTruthy();
    expect(view.queryByText(/Ada recommended this · /)).toBeNull();
    expect(dismissals()[0][1]).toMatchObject({ p_recommendation_id: 'r1' });
  });

  it('a refusal puts the row back and says so', async () => {
    mockRpcResults.recommendations_to_me = [recommendation()];
    mockRpcErrors.dismiss_received_recommendation = { code: '42501', message: 'suspended' };
    const view = await renderWithProviders(<RecommendationsScreen />);
    await openSent(view);
    await removeFromMenu(view);

    await waitFor(() =>
      expect(view.getByText('Your account cannot make changes right now.')).toBeTruthy(),
    );
    expect(view.getByText('Inception (2010)')).toBeTruthy();
    expect(view.queryByRole('button', { name: 'Undo' })).toBeNull();
  });

  it('the bookmark saves without removing, and a saved row can still be removed', async () => {
    mockRpcResults.recommendations_to_me = [recommendation()];
    const view = await renderWithProviders(<RecommendationsScreen />);
    await openSent(view);

    await fireEvent.press(await view.findByLabelText('Add Inception to your watchlist'));
    await waitFor(() =>
      expect(mockRpc).toHaveBeenCalledWith('set_watchlist', expect.anything()),
    );
    expect(view.getByText('Inception (2010)')).toBeTruthy();
    expect(dismissals()).toHaveLength(0);

    await removeFromMenu(view);
    await waitFor(() => expect(view.queryByText('Inception (2010)')).toBeNull());
    // Removing is not unsaving.
    expect(
      mockRpc.mock.calls.filter(
        ([name, args]) =>
          name === 'set_watchlist' && (args as { p_present: boolean }).p_present === false,
      ),
    ).toEqual([]);
  });

  it('opening a recommendation never removes it', async () => {
    mockRpcResults.recommendations_to_me = [recommendation()];
    const view = await renderWithProviders(<RecommendationsScreen />);
    await openSent(view);
    await waitFor(() => expect(view.getByText('Inception (2010)')).toBeTruthy());

    await fireEvent.press(view.getByText('Inception (2010)'));
    await waitFor(() =>
      expect(mockRpc).toHaveBeenCalledWith('mark_recommendation_opened', expect.anything()),
    );
    expect(dismissals()).toHaveLength(0);
  });
});
