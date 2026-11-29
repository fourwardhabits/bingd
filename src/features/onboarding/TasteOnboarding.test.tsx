import { act, fireEvent, waitFor, within } from '@testing-library/react-native';
import { Platform } from 'react-native';

import { parentView, searchFieldSite, type Host } from '@/test-utils/hit-rect';
import { renderWithProviders } from '@/test-utils/render';

import { clearCelebrations, hasCelebrations } from '@/features/awards/celebration-queue';
import { queryKeys } from '@/lib/query';
import { TAB_ROUTES } from '@/lib/routes';

import { resetRankingOutcome, resetSelectionStore } from './pick-five';
import { resetOnboardingStages } from './use-onboarding-stage';
import { resetStepViewedForTests } from './step-viewed';
import { resetTasteIntent } from './use-taste-onboarding';

// Not colocated with the route: everything under app/ is bundled by expo-router's
// require.context. See app-directory.test.ts.
import TasteScreen from '../../../app/onboarding/taste';

/**
 * Dismissals waiting to be acknowledged, when a test wants to stand inside the gap.
 *
 * iOS takes about 300ms to slide a sheet away and only then calls `onDismiss`. That gap
 * is where the bug lived, so one test below holds it open deliberately.
 */
/** The shared faithful Modal lives in jest.setup.js; this drives its held dismissals. */
const dismissals = () =>
  (globalThis as unknown as { __modalDismissals: { hold: boolean; pending: (() => void)[] } })
    .__modalDismissals;
const releaseDismissals = async () => {
  const waiting = dismissals().pending.splice(0);
  // Inside `act`: each of these calls `setStep`, and driving React state from outside it
  // is what makes the suite print the act warning with a stack pointing here.
  await act(async () => {
    waiting.forEach((done) => done());
  });
};

/**
 * The other end of the same 300ms, and the half the freeze actually came from.
 *
 * A sheet is on screen and takes touches while it is still sliding up, so a placement or
 * a Close can land before iOS has finished presenting it. A dismissal issued in that
 * window is refused outright and its completion never runs. `shows().hold` stands inside
 * the entrance the way `dismissals().hold` stands inside the exit, and `refused` counts
 * the requests UIKit would have thrown away.
 */
const shows = () =>
  (
    globalThis as unknown as {
      __modalShows: { hold: boolean; pending: (() => void)[]; refused: number };
    }
  ).__modalShows;
const releaseShows = async () => {
  const waiting = shows().pending.splice(0);
  await act(async () => {
    waiting.forEach((arrive) => arrive());
  });
};

/**
 * The first five, as a loop: pick, rank, pick, rank (founder, physical iOS 1.0.1 build 9).
 *
 * ---------------------------------------------------------------------------
 * WHAT THIS FILE IS DEFENDING
 *
 * The founder chose *I liked it* for the first movie, finished the comparisons, met the
 * post-rank completion sheet, closed it, and onboarding stopped. The cause was two React
 * Native modals asked to present at once: the log sheet opened over the run while the
 * bucket sheet's subject — derived from a cursor that had already advanced — became the
 * *second* movie. iOS presents one and refuses the other, and closing the one that exists
 * leaves a screen whose only remaining control is a modal that will never appear.
 *
 * So the assertions here are about the **shape of the state**, not about the symptom:
 *
 *   - exactly one sheet is ever mounted, at every point in the loop;
 *   - every placement ends on the full reveal inside that sheet, and the run waits for Done;
 *   - the loop returns to the picker after every Done, five times;
 *   - a dismissal at either sheet returns to the picker rather than to a cursor;
 *   - a relaunch anywhere in the run lands on the picker, at the right number;
 *   - a title that has been ranked is never offered again, so no step can fail to advance.
 *
 * ---------------------------------------------------------------------------
 * WHY EACH TEST PRESSES AT MOST TWO DISTINCT CONTROLS
 *
 * Two `fireEvent.press` calls on the *same element* in one test leave this file's renderer
 * returning empty trees for every test after it, and the failures surface as "unable to
 * find an element" somewhere unrelated. Each case below therefore seeds the state it is
 * about and presses through one step of the loop, rather than driving five iterations in
 * one test.
 */

const mockRpc = jest.fn();
const mockReplace = jest.fn();
/**
 * What the screen reports (OB-1). The real `track` with no PostHog key is a no-op, so
 * recording it here changes nothing any other case in this file observes.
 */
const mockTrack = jest.fn();
jest.mock('@/lib/analytics', () => ({
  ...jest.requireActual('@/lib/analytics'),
  track: (event: unknown) => mockTrack(event),
}));
const mockPrefs = new Map<string, unknown>();
let mockWriteFails = false;
/** A preference write that never settles — the Keychain lane of review 47's hang. */
let mockWriteHangs = false;
/** Preference names whose *read* rejects — the SecureStore lane of the build-4 pin. */
const mockReadFails = new Set<string>();
/** Preference names whose read never settles — review 47's first blocker, pinned. */
const mockReadHangs = new Set<string>();
const mockTableRows: Record<string, unknown[]> = {};
/** Rows a `count: 'exact', head: true` select should report, keyed by table. */
const mockCounts: Record<string, number> = {};

/**
 * The operating-system half of the notification step, controllable per test.
 *
 * `push-permission.ts` runs real in this suite — it is part of the path under test —
 * and everything it touches of the platform comes through `push.ts`, so this one mock
 * stands in for the phone. `unavailable` is the default so the many tests that are not
 * about notifications skip the step, exactly as a simulator does.
 */
const mockPushEnv = {
  permission: 'unavailable' as string,
  requestResult: 'granted' as string,
  registered: 0,
};

jest.mock('@/features/notifications/push', () => ({
  pushPermission: () => Promise.resolve(mockPushEnv.permission),
  requestPushPermission: () => Promise.resolve(mockPushEnv.requestResult),
  noteFailure: jest.fn(),
  pushPlatform: () => 'ios',
  pushSessionEpoch: () => 0,
  acquirePushToken: () => Promise.resolve('ExponentPushToken[test]'),
  registerPushToken: () => {
    mockPushEnv.registered += 1;
    return Promise.resolve('ok');
  },
  revokePushToken: () => Promise.resolve('ok'),
  rememberToken: jest.fn(),
  forgetToken: jest.fn(),
  trackDispatchedWrite: (write: Promise<unknown>) => write,
}));

jest.mock('@/lib/prefs', () => ({
  readPref: (name: string) => {
    if (mockReadHangs.has(name)) return new Promise(() => {});
    if (mockReadFails.has(name)) return Promise.reject(new Error('secure store unavailable'));
    return Promise.resolve(mockPrefs.get(name) ?? null);
  },
  writePref: (name: string, value: unknown) => {
    if (mockWriteHangs) return new Promise(() => {});
    if (mockWriteFails) return Promise.reject(new Error('secure store unavailable'));
    mockPrefs.set(name, value);
    return Promise.resolve();
  },
}));

/**
 * Tables whose read is parked rather than answered, keyed to the callbacks waiting on it.
 *
 * Two cases below are about what the screen does *while* a read is in flight, and every
 * read here otherwise answers in the same microtask as the call — which is why neither
 * had a test.
 */
const mockHeld = new Map<string, (() => void)[]>();
const holdReadsOf = (table: string) => mockHeld.set(table, []);
const releaseReadsOf = (table: string) => {
  const waiting = mockHeld.get(table) ?? [];
  mockHeld.delete(table);
  for (const answer of waiting) answer();
};
/** Answers now, or when the table is released. */
const held = <T,>(table: string, answer: () => T): Promise<T> => {
  const waiting = mockHeld.get(table);
  if (!waiting) return Promise.resolve(answer());
  return new Promise<T>((resolve) => waiting.push(() => resolve(answer())));
};

jest.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: (...args: unknown[]) => mockRpc(...args),
    from: (table: string) => {
      const chain: Record<string, unknown> = {};
      const rows = () => {
        /**
         * The award ledger, as the ranking's own snapshot-then-diff sees it when a
         * placement earns something: empty when the sheet opens, holding the award when it
         * asks again after the placement. Counted by read rather than written by
         * `rank_start`, because the snapshot and the opener run in the same commit and
         * their order is not what this file is about.
         */
        if (table === 'award_unlocks' && mockAwardOnPlacement) {
          mockLedgerReads += 1;
          return mockLedgerReads > 1
            ? [{ award_key: 'lol-mode', tier_key: 'giggle', earned_at: '2026-09-13T00:00:00Z' }]
            : [];
        }
        return mockTableRows[table] ?? [];
      };
      Object.assign(chain, {
        select: () => chain,
        eq: () => chain,
        in: () => chain,
        filter: () => chain,
        limit: () => chain,
        // Chainable, not terminal: `useRankedCollection` reads
        // `.order(...).limit(...)` and takes its rows from the awaited builder, so an
        // `order` that resolved here would leave `limit` undefined on a promise.
        order: () => chain,
        // The keyset cursor `read-all.ts` applies between pages.
        gt: () => chain,
        single: () => held(table, () => ({ data: rows()[0] ?? null, error: null })),
        maybeSingle: () => held(table, () => ({ data: rows()[0] ?? null, error: null })),
        then: (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => void) => {
          void held(table, () => ({
            data: rows(),
            error: null,
            count: mockCounts[table] ?? rows().length,
          })).then(resolve, reject);
        },
      });
      return chain;
    },
  },
  startSessionRefresh: () => () => {},
}));

const mockPush = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({ replace: mockReplace, push: mockPush }),
  Stack: { Screen: () => null },
}));

jest.mock('@/features/auth', () => ({
  useCurrentProfile: () => ({ id: 'user-1', username: 'sai', display_name: 'Sai' }),
  useCurrentUserId: () => 'user-1',
  useAuth: () => ({ status: 'ready', userId: 'user-1' }),
  // A visible stand-in rather than null, so this suite can assert the escape route is
  // offered without dragging the real sign-out stack into a screen test — the
  // behaviour behind the label is `account-escape.test.tsx`'s job.
  UseDifferentAccountButton: () => {
    const React = jest.requireActual('react');
    const { Text } = jest.requireActual('react-native');
    return React.createElement(Text, null, 'Use a different account');
  },
}));

let issued = 0;
jest.mock('expo-crypto', () => ({ randomUUID: () => `operation-${(issued += 1)}` }));

const film = {
  id: 'film-1',
  kind: 'movie',
  title: 'Inception',
  release_date: '2010-07-16',
  poster_path: null,
  provenance: 'wikidata',
};

const series = {
  id: 'series-1',
  kind: 'series',
  title: 'Inception: The Series',
  release_date: '2015-01-01',
  poster_path: null,
  provenance: 'wikidata',
};

/** One row of `rankings`, as `useRankedCollection` reads them. */
const rankedRow = (id: string, title: string, position: number) => ({
  media_item_id: id,
  bucket: 'loved',
  position,
  category: 'movies',
  created_at: '2026-09-09T00:00:00Z',
  media_items: {
    title,
    season_number: null,
    release_date: '2010-01-01',
    poster_path: null,
    genres: [],
    runtime_minutes: 100,
    kind: 'movie',
    original_language: 'en',
    parent_id: null,
    parent: null,
  },
});

/** `n` movies already ranked by this account, which is the whole of the run's progress. */
const alreadyRanked = (n: number) => {
  mockTableRows.rankings = Array.from({ length: n }, (_, index) =>
    rankedRow(`done-${index + 1}`, `Ranked ${index + 1}`, index + 1),
  );
};

/** What `starter_movies` and the catalogue read behind it answer with. */
const starterGrid = (ids: string[]) => {
  mockStarterIds = ids;
  mockTableRows.media_items = ids.map((id, index) => ({
    id,
    title: id === 'film-1' ? 'Inception' : `Starter ${index + 1}`,
    release_date: '2010-07-16',
    poster_path: null,
  }));
};

let mockStarterIds: string[] = [];
/** Whether a placement writes an award to the ledger, as the database trigger would. */
let mockAwardOnPlacement = false;
let mockLedgerReads = 0;

beforeEach(() => {
  mockAwardOnPlacement = false;
  mockLedgerReads = 0;
  mockTrack.mockReset();
  resetStepViewedForTests();
  mockPush.mockReset();
  clearCelebrations();
  // Dismissals acknowledge themselves unless a test says otherwise, which is what a
  // device does. Reset both halves so a held one cannot leak into the next case.
  issued = 0;
  mockRpc.mockReset();
  mockReplace.mockReset();
  mockPrefs.clear();
  for (const key of Object.keys(mockTableRows)) delete mockTableRows[key];
  for (const key of Object.keys(mockCounts)) delete mockCounts[key];
  mockStarterIds = [];
  mockHeld.clear();
  /**
   * The server, as far as this screen is concerned.
   *
   * `rank_start` answers `done` — the empty-band case, where the first title needs no
   * comparison — **and appends the row to `rankings`**, because the placement is the
   * progress: `apply` invalidates that key, the screen refetches it, and the count it
   * reads back is what moves the flow on. A mock that returned a placement without
   * writing one would let every assertion about the loop pass over a run that never
   * advanced.
   */
  mockRpc.mockImplementation((fn: string, args: Record<string, unknown> = {}) => {
    if (fn === 'search_titles') return Promise.resolve({ data: [film, series], error: null });
    if (fn === 'starter_movies') {
      return Promise.resolve({
        data: mockStarterIds.map((id) => ({
          media_item_id: id,
          score: 9.1,
          rating_count: 12,
          min_ratings: 3,
          source: 'community',
        })),
        error: null,
      });
    }
    if (fn === 'rank_start') {
      const id = args.p_media_item_id as string;
      const position = (mockTableRows.rankings ?? []).length + 1;
      mockTableRows.rankings = [
        ...(mockTableRows.rankings ?? []),
        rankedRow(id, `Placed ${position}`, position),
      ];
      return Promise.resolve({
        data: { done: true, position, category: 'movies', bucket: 'loved', score: 9 },
        error: null,
      });
    }
    return Promise.resolve({ data: { status: 'ok' }, error: null });
  });
  mockTableRows.media_items = [];
  mockTableRows.rankings = [];
  mockTableRows.user_media = [];
  mockCounts.rankings = 0;
  mockCounts.user_media = 0;
  // In the flow. The screen enrols only an account the state says is new, and sends
  // anyone else to the feed — so a test that wants the screen has to say which it is.
  mockPrefs.set('user-1.onboarding.taste.phase', 'active');
  mockWriteFails = false;
  mockWriteHangs = false;
  mockReadFails.clear();
  mockReadHangs.clear();
  mockPushEnv.permission = 'unavailable';
  mockPushEnv.requestResult = 'granted';
  mockPushEnv.registered = 0;
  resetTasteIntent();
  resetRankingOutcome();
  resetSelectionStore();
  resetOnboardingStages();
});

const callsTo = (fn: string) => mockRpc.mock.calls.filter(([name]) => name === fn);

/**
 * A band with something in it: `rank_start` asks one question and `rank_answer` places.
 *
 * The default server places outright, which presents the sheet straight onto the reveal.
 * Tests about a comparison ask for this. Called after `starterGrid`, which replaces the
 * catalogue rows: the pivot is put first, because the comparison card reads the first row.
 */
const askOneComparison = (score = 8.7) => {
  mockTableRows.media_items = [
    { id: 'pivot-1', title: 'The Pivot', release_date: '2001-01-01', poster_path: null },
    ...(mockTableRows.media_items ?? []),
  ];
  const server = mockRpc.getMockImplementation()!;
  mockRpc.mockImplementation((fn: string, args: Record<string, unknown> = {}) => {
    if (fn === 'rank_start') {
      return Promise.resolve({
        data: { done: false, session_id: 'session-1', pivot: 'pivot-1' },
        error: null,
      });
    }
    if (fn === 'rank_answer') {
      const position = (mockTableRows.rankings ?? []).length + 1;
      mockTableRows.rankings = [
        ...(mockTableRows.rankings ?? []),
        rankedRow('film-1', `Placed ${position}`, position),
      ];
      return Promise.resolve({
        data: { done: true, position, category: 'movies', bucket: 'loved', score },
        error: null,
      });
    }
    return server(fn, args);
  });
};

/** The subject's card, once the pivot has loaded and the pair is answerable. */
const answerable = async (view: Awaited<ReturnType<typeof open>>, title: string) => {
  await waitFor(() =>
    expect(view.getByLabelText(`Choose ${title}`).props.accessibilityState.disabled).toBe(
      false,
    ),
  );
  return view.getByLabelText(`Choose ${title}`);
};

/** The picker, drawn and ready. */
const open = async () => {
  const view = await renderWithProviders(<TasteScreen />);
  await waitFor(() => expect(view.getByLabelText(/of 5 movies (ranked|picked)/)).toBeTruthy());
  return view;
};

const search = async (view: Awaited<ReturnType<typeof open>>, term: string) => {
  await fireEvent.changeText(view.getByLabelText('Search for a movie'), term);
  await waitFor(() => expect(view.getByLabelText(/Inception, 2010/)).toBeTruthy());
};

/**
 * Answer *How was it?* and then finish the dismissal the way iOS would.
 *
 * ---------------------------------------------------------------------------
 * **The second half is the test playing UIKit's part, and it is not a workaround.**
 *
 * Since the 2026-09-10 freeze fix the run does not go straight from the bucket sheet to
 * the comparison sheet. It waits in `handoff` until the bucket sheet's presentation is
 * actually gone, because UIKit refuses to present a view controller over one that is
 * still dismissing and the transparent window left behind eats every touch. On iOS the
 * signal is `<Modal onDismiss>`; jest has no UIKit and never fires it, so the run
 * correctly waits forever here unless the test supplies it.
 *
 * `onDismiss` is only passed by the bucket sheet, so the modal carrying one is the modal
 * being dismissed — no other sheet has to be told apart from it.
 *
 * **What this cannot prove**: that iOS really serialises the two presentations. Only a
 * device can. What it does prove is the contract this side of the boundary — that the
 * comparison sheet is not asked for until the dismissal is acknowledged, and that the run
 * completes when it is.
 */
const chooseBucket = async (view: Awaited<ReturnType<typeof open>>, label = 'I liked it') => {
  await fireEvent.press(view.getByLabelText(label));
  // The bucket sheet closes, the mocked modal reports its dismissal, and the run leaves
  // `handoff` for the comparison. Waiting on the question being *gone* is the observable
  // half of that; the comparison arriving is what each caller then asserts.
  await waitFor(() => expect(view.queryByText('How was it?')).toBeNull());
};

/**
 * The reveal a placement ends on — the same one the Log tab and a title page draw (founder,
 * physical preview QA, Round 3, 2026-09-13) — found by the sentence it speaks.
 *
 * By the score rather than the name: the reveal names the title the way the refetched
 * collection does, and this suite's server writes its rows as *Placed n*.
 */
const revealOf = (view: Awaited<ReturnType<typeof open>>) =>
  view.findByLabelText(/ scored \d+\.\d out of 10\./);

/** Wait for the reveal and press its Done, which is the only way on from a placement. */
const closeReveal = async (view: Awaited<ReturnType<typeof open>>) => {
  await revealOf(view);
  await fireEvent.press(view.getByRole('button', { name: 'Done' }));
};


// ---------------------------------------------------------------------------
// The five-first run (founder brief, 2026-11-29)
// ---------------------------------------------------------------------------

const FIVE = ['film-1', 'film-2', 'film-3', 'film-4', 'film-5'];
const LABELS = ['Inception', 'Starter 2', 'Starter 3', 'Starter 4', 'Starter 5'];

const events = (name: string) =>
  mockTrack.mock.calls.map(([event]) => event).filter((event) => event.name === name);

/** Taps grid tiles, once each. */
const pickAll = async (view: Awaited<ReturnType<typeof open>>, labels: readonly string[]) => {
  for (const label of labels) {
    await waitFor(() => expect(view.getByLabelText(label)).toBeTruthy());
    await fireEvent.press(view.getByLabelText(label));
  }
};

const startButton = (view: Awaited<ReturnType<typeof open>>) => view.getByTestId('start-ranking');

/** The bucket question for the next movie, answered; resolves once its rank_start was asked. */
const answerNext = async (view: Awaited<ReturnType<typeof open>>, turn: number) => {
  await waitFor(() => expect(view.getByText('How was it?')).toBeTruthy());
  await fireEvent.press(view.getByLabelText('I liked it'));
  await waitFor(() => expect(callsTo('rank_start').length).toBeGreaterThanOrEqual(turn));
};

/** Five chosen from the grid and the run started. */
const chooseFiveAndStart = async () => {
  starterGrid(FIVE);
  const view = await open();
  await pickAll(view, LABELS);
  await waitFor(() => expect(view.getByLabelText('5 of 5 movies picked')).toBeTruthy());
  await fireEvent.press(startButton(view));
  return view;
};

/** The whole run on the default server, which places every movie outright. */
const runFive = async () => {
  const view = await chooseFiveAndStart();
  for (let turn = 1; turn <= 5; turn += 1) await answerNext(view, turn);
  await waitFor(() => expect(view.getByText('Your First Five')).toBeTruthy());
  return view;
};

describe('the selection', () => {
  it('asks for five movies up front, in the founder’s words', async () => {
    const view = await open();
    expect(view.getByText("Pick five movies you've seen")).toBeTruthy();
    expect(view.getByLabelText('0 of 5 movies picked')).toBeTruthy();
    expect(view.queryByText(/five films/i)).toBeNull();
  });

  it('selects with one tap, shows it, and interrupts with nothing', async () => {
    starterGrid(FIVE);
    const view = await open();
    await pickAll(view, ['Inception']);

    await waitFor(() => expect(view.getByLabelText('1 of 5 movies picked')).toBeTruthy());
    expect(view.getByLabelText('Inception').props.accessibilityState).toMatchObject({
      checked: true,
    });
    // No bucket, no comparison, no reveal, no write.
    expect(view.queryByText('How was it?')).toBeNull();
    expect(callsTo('set_bucket')).toHaveLength(0);
    expect(callsTo('rank_start')).toHaveLength(0);
    expect(view.getByLabelText('Remove Inception')).toBeTruthy();
  });

  it('holds exactly five unique titles: a sixth tap changes nothing', async () => {
    starterGrid([...FIVE, 'film-6']);
    const view = await open();
    await pickAll(view, [...LABELS, 'Starter 6']);

    await waitFor(() => expect(view.getByLabelText('5 of 5 movies picked')).toBeTruthy());
    expect(view.getByLabelText('Starter 6').props.accessibilityState).toMatchObject({
      checked: false,
      disabled: true,
    });
  });

  it('does not count a movie twice when search offers one already chosen', async () => {
    starterGrid(FIVE);
    const view = await open();
    await pickAll(view, ['Inception']);
    await search(view, 'inception');
    await fireEvent.press(view.getByLabelText(/Inception, 2010/));

    // The search tap is a toggle on the same id: it un-chooses rather than duplicating.
    await waitFor(() => expect(view.getByLabelText('0 of 5 movies picked')).toBeTruthy());
  });

  it('removes from the tray and lets another be chosen in its place', async () => {
    starterGrid([...FIVE, 'film-6']);
    const view = await open();
    await pickAll(view, LABELS);
    await fireEvent.press(view.getByLabelText('Remove Starter 3'));
    await waitFor(() => expect(view.getByLabelText('4 of 5 movies picked')).toBeTruthy());
    await pickAll(view, ['Starter 6']);

    await waitFor(() => expect(view.getByLabelText('5 of 5 movies picked')).toBeTruthy());
    expect(view.getByLabelText('Starter 3').props.accessibilityState.checked).toBe(false);
    expect(view.getByLabelText('Starter 6').props.accessibilityState.checked).toBe(true);
  });

  it('keeps the start disabled until five are chosen', async () => {
    starterGrid(FIVE);
    const view = await open();
    await pickAll(view, LABELS.slice(0, 4));

    await waitFor(() => expect(view.getByLabelText('4 of 5 movies picked')).toBeTruthy());
    await fireEvent.press(startButton(view));
    expect(view.queryByText('How was it?')).toBeNull();
  });

  it('stores the selection for this account, in the order chosen', async () => {
    starterGrid(FIVE);
    const view = await open();
    await pickAll(view, ['Starter 3', 'Inception']);

    await waitFor(() =>
      expect(
        (mockPrefs.get('user-1.onboarding.taste.selection') as { id: string }[] | undefined)?.map(
          (item) => item.id,
        ),
      ).toEqual(['film-3', 'film-1']),
    );
  });
});

describe('the ranking run', () => {
  it('ranks all five in the order chosen and ends on Your First Five', async () => {
    await runFive();

    expect(callsTo('set_bucket')).toHaveLength(5);
    expect(callsTo('rank_start').map(([, args]) => args.p_media_item_id)).toEqual(FIVE);
    expect(shows().refused).toBe(0);
  });

  it('draws no per-movie reveal between movies', async () => {
    const view = await chooseFiveAndStart();
    await answerNext(view, 1);

    await waitFor(() => expect(view.getByText('How was it?')).toBeTruthy());
    expect(view.queryByLabelText(/ scored \d+\.\d out of 10\./)).toBeNull();
    expect(view.queryByRole('button', { name: 'Done' })).toBeNull();
  });

  it('keeps the movie being ranked on the left until it is placed', async () => {
    starterGrid(FIVE);
    askOneComparison();
    const view = await open();
    await pickAll(view, LABELS);
    await fireEvent.press(startButton(view));
    await answerNext(view, 1);
    await answerable(view, 'Inception');

    const cards = view.getAllByLabelText(/^Choose /);
    expect(cards[0]!.props.accessibilityLabel).toBe('Choose Inception');
    expect(cards[1]!.props.accessibilityLabel).toBe('Choose The Pivot');
  });

  it('numbers each placement 1 to 5 for the funnel, counting the empty-band ones', async () => {
    await runFive();
    const completions = events('ranking_completed');
    expect(completions.map((event) => event.props.first_five_index)).toEqual([1, 2, 3, 4, 5]);
    expect(completions.every((event) => event.props.surface === 'onboarding')).toBe(true);
  });

  it('measures each phase with the existing two step events', async () => {
    await runFive();
    expect(events('onboarding_step_viewed').map((event) => event.props.step)).toEqual([
      'pick',
      'rank',
      'payoff',
    ]);
    expect(
      events('onboarding_step_completed').map((event) => [event.props.step, event.props.outcome]),
    ).toEqual([
      ['pick', 'continued'],
      ['rank', 'continued'],
    ]);
  });

});

describe('the count onboarding_completed reports', () => {
  it('follows the placements, rather than the zero a fresh signup was seeded with', async () => {
    const view = await chooseFiveAndStart();
    // What `create-profile` writes for a brand-new account, and nothing ever refetched.
    view.client.setQueryData(queryKeys.tasteOnboarding('user-1'), { ranked: 0, needed: true });
    for (let turn = 1; turn <= 5; turn += 1) await answerNext(view, turn);
    await waitFor(() => expect(view.getByText('Your First Five')).toBeTruthy());

    expect(
      view.client.getQueryData<{ ranked: number }>(queryKeys.tasteOnboarding('user-1'))?.ranked,
    ).toBe(5);
  });
});

describe('the modal handoffs', () => {
  it('places the first movie with no comparison, and waits for the sheet to arrive before leaving', async () => {
    shows().hold = true;
    const view = await chooseFiveAndStart();
    // The bucket sheet's own entrance is held too: let it in.
    await releaseShows();
    await fireEvent.press(view.getByLabelText('I liked it'));
    await waitFor(() => expect(callsTo('rank_start')).toHaveLength(1));
    await waitFor(() => expect(view.getByTestId('placement-quiet')).toBeTruthy());

    // Placed while the comparison sheet is still sliding up: no dismissal requested yet.
    expect(shows().refused).toBe(0);
    expect(view.queryByText('How was it?')).toBeNull();

    shows().hold = false;
    await releaseShows();
    await waitFor(() => expect(view.getByText('How was it?')).toBeTruthy());
    expect(shows().refused).toBe(0);
  });

  it('presents the next bucket question only once the comparison sheet has gone (iOS)', async () => {
    const view = await chooseFiveAndStart();
    await waitFor(() => expect(view.getByText('How was it?')).toBeTruthy());
    dismissals().hold = true;
    await fireEvent.press(view.getByLabelText('I liked it'));
    // The bucket sheet's dismissal, held: no comparison until it is acknowledged.
    expect(callsTo('rank_start')).toHaveLength(0);
    await releaseDismissals();
    await waitFor(() => expect(callsTo('rank_start')).toHaveLength(1));
    await waitFor(() => expect(dismissals().pending.length).toBeGreaterThan(0));

    // The comparison sheet is dismissing: the next question is not asked for over it.
    expect(callsTo('set_bucket')).toHaveLength(1);
    expect(view.getByTestId('placement-quiet')).toBeTruthy();

    dismissals().hold = false;
    await releaseDismissals();
    await waitFor(() => expect(view.getByText('How was it?')).toBeTruthy());
    expect(shows().refused).toBe(0);
  });

  it('runs straight through on Android, where no dismissal is acknowledged', async () => {
    const restore = jest.replaceProperty(Platform, 'OS', 'android');
    try {
      dismissals().hold = true;
      const view = await chooseFiveAndStart();
      for (let turn = 1; turn <= 5; turn += 1) await answerNext(view, turn);
      await waitFor(() => expect(view.getByText('Your First Five')).toBeTruthy());
      expect(callsTo('rank_start')).toHaveLength(5);
    } finally {
      restore.restore();
    }
  });
});

describe('interruptions', () => {
  it('pauses on the picker when a comparison is closed, and resumes the same movie', async () => {
    starterGrid(FIVE);
    askOneComparison();
    const view = await open();
    await pickAll(view, LABELS);
    await fireEvent.press(startButton(view));
    await answerNext(view, 1);
    await answerable(view, 'Inception');

    await fireEvent.press(view.getByLabelText('Close'));
    await waitFor(() => expect(view.queryByLabelText('Choose Inception')).toBeNull());
    await waitFor(() => expect(view.getByLabelText('5 of 5 movies picked')).toBeTruthy());

    await fireEvent.press(startButton(view));
    await waitFor(() => expect(view.getByText('How was it?')).toBeTruthy());
    await fireEvent.press(view.getByLabelText('I liked it'));
    await waitFor(() => expect(callsTo('rank_start')).toHaveLength(2));
    expect(callsTo('rank_start').map(([, args]) => args.p_media_item_id)).toEqual([
      'film-1',
      'film-1',
    ]);
  });

  it('reopens on the picker after a relaunch, the five still chosen and the ranked ones locked', async () => {
    mockTableRows.rankings = [rankedRow('film-1', 'Inception', 1), rankedRow('film-2', 'Starter 2', 2)];
    mockPrefs.set(
      'user-1.onboarding.taste.selection',
      FIVE.map((id, index) => ({ id, title: LABELS[index], year: 2010, posterUri: null })),
    );
    const view = await renderWithProviders(<TasteScreen />);

    await waitFor(() => expect(view.getByLabelText('2 of 5 movies ranked, 3 to go')).toBeTruthy());
    expect(view.queryByText('How was it?')).toBeNull();
    expect(view.getByLabelText('Inception, ranked')).toBeTruthy();
    expect(view.queryByLabelText('Remove Inception')).toBeNull();
    expect(view.getByLabelText('Remove Starter 3')).toBeTruthy();
    expect(view.getByRole('button', { name: 'Continue ranking' })).toBeTruthy();
  });

  it('never ranks a selected movie twice: a resumed run skips the ranked ones', async () => {
    mockTableRows.rankings = [rankedRow('film-1', 'Inception', 1), rankedRow('film-2', 'Starter 2', 2)];
    mockPrefs.set(
      'user-1.onboarding.taste.selection',
      FIVE.map((id, index) => ({ id, title: LABELS[index], year: 2010, posterUri: null })),
    );
    const view = await renderWithProviders(<TasteScreen />);
    await waitFor(() => expect(view.getByRole('button', { name: 'Continue ranking' })).toBeTruthy());
    await fireEvent.press(view.getByRole('button', { name: 'Continue ranking' }));
    for (let turn = 1; turn <= 3; turn += 1) await answerNext(view, turn);

    await waitFor(() => expect(view.getByText('Your First Five')).toBeTruthy());
    expect(callsTo('rank_start').map(([, args]) => args.p_media_item_id)).toEqual([
      'film-3',
      'film-4',
      'film-5',
    ]);
  });

  it('keeps ranked movies in the five even when the stored selection was lost', async () => {
    alreadyRanked(2);
    const view = await open();
    await waitFor(() => expect(view.getByLabelText('Ranked 1, ranked')).toBeTruthy());
    expect(view.getByLabelText('Ranked 2, ranked')).toBeTruthy();
  });

  it('skips from the ranking phase as rank, and from the selection phase as pick', async () => {
    alreadyRanked(1);
    const view = await open();
    await fireEvent.press(view.getByRole('button', { name: 'Not now' }));
    expect(events('onboarding_step_completed')).toEqual([
      { name: 'onboarding_step_completed', props: { step: 'rank', outcome: 'skipped' } },
    ]);
    await waitFor(() => expect(mockPrefs.get('user-1.onboarding.rankingOutcome')).toBe('skipped'));
    await waitFor(() => expect(mockPrefs.get('user-1.onboarding.taste.selection')).toBeNull());
  });
});

describe('the picker', () => {

  it('offers movies and never a series, because a series cannot be ranked', async () => {
    const view = await open();
    await search(view, 'inception');

    expect(view.queryByText('Inception: The Series')).toBeNull();
  });

  /**
   * The starter grid is `starter_movies`, not the Trending shelf.
   *
   * The founder ran the old twelve-row trending grid out after four picks, and half of
   * those twelve were series the screen then dropped. The replacement is asked for by
   * name here so a silent revert to `provider_list_cache` cannot pass.
   */
  it('fills the grid from the community starter list', async () => {
    starterGrid(['starter-a', 'starter-b', 'starter-c']);
    const view = await open();

    await waitFor(() => expect(view.getByLabelText('Starter 1')).toBeTruthy());
    expect(callsTo('starter_movies')).toHaveLength(1);
    expect(view.getByLabelText('Starter 3')).toBeTruthy();
  });

  /**
   * **A ready starter list is not held behind the shelf that stands in for it**
   * (independent review, P1).
   *
   * The loading branch was `starters.isPending || trending.isPending`, so a slow Trending
   * request drew skeletons over a grid that was ready — the first screen of the product,
   * with movies in hand and nothing on it.
   */
  it('draws the grid as soon as the starter list answers, without waiting for the shelf', async () => {
    starterGrid(['starter-a', 'starter-b']);
    // The fallback's read, parked. `starters` answers; `trending` does not.
    holdReadsOf('provider_list_cache');

    const view = await open();

    await waitFor(() => expect(view.getByLabelText('Starter 1')).toBeTruthy());
    expect(view.getByLabelText('Starter 2')).toBeTruthy();

    releaseReadsOf('provider_list_cache');
  });

  /**
   * **The grid is never empty on a backend that has not caught up.**
   *
   * `starter_movies` ships in `20260915000100`, and the beta lane points at the production
   * project (`config/backends.cjs`) — so a build can reach a backend where the function
   * does not exist and PostgREST answers 404. The consequence would be exactly the screen
   * this whole tranche is about: nothing to pick from on the first screen of the product.
   * The old trending shelf stays as the floor under it.
   */
  it('falls back to the trending shelf when the starter list answers with nothing', async () => {
    mockStarterIds = [];
    mockTableRows.provider_list_cache = [
      {
        list_key: 'trending.movie.day',
        payload: { ids: ['film-1'] },
        fetched_at: new Date().toISOString(),
        expires_at: new Date(Date.now() + 3_600_000).toISOString(),
      },
    ];
    mockTableRows.media_items = [
      {
        id: 'film-1',
        title: 'Inception',
        release_date: '2010-07-16',
        poster_path: null,
        popularity: 9,
        kind: 'movie',
      },
    ];

    const view = await open();

    await waitFor(() => expect(view.getByLabelText('Inception')).toBeTruthy());
  });

  /**
   * **A step that cannot advance is a dead end with extra steps.**
   *
   * `starter_movies` excludes the caller's own rankings server-side; this is the client
   * half, which matters for the search field, where the rows come from the catalogue
   * rather than from that function. Picking a movie that is already ranked would leave
   * the count where it was for as long as somebody kept picking it, on a screen whose
   * only other exit is *Not now*.
   */
  it('never offers a movie this account has already ranked', async () => {
    mockTableRows.rankings = [rankedRow('film-1', 'Inception', 1)];
    const view = await open();
    await fireEvent.changeText(view.getByLabelText('Search for a movie'), 'inception');

    await waitFor(() => expect(view.getByText('No movies match that.')).toBeTruthy());
    expect(view.queryByLabelText(/Inception, 2010/)).toBeNull();
  });
});

describe('Your First Five', () => {
  const arrive = async () => {
    /** Five placed, deliberately returned out of order, so the sorting is the screen's. */
    mockTableRows.rankings = [
      rankedRow('pick-2', 'Second', 2),
      rankedRow('pick-1', 'First', 1),
      rankedRow('pick-3', 'Third', 3),
      rankedRow('pick-4', 'Fourth', 4),
      rankedRow('pick-5', 'Fifth', 5),
    ];
    const view = await renderWithProviders(<TasteScreen />);
    await waitFor(() => expect(view.getByText('Your First Five')).toBeTruthy());
    return view;
  };

  /** **Order is the payoff**, and it belongs to the placement rather than to the response. */
  it('draws the rows in ranked order rather than in the order they arrived', async () => {
    const view = await arrive();

    await waitFor(() => expect(view.getByText('First')).toBeTruthy());
    expect(view.getByText('Second')).toBeTruthy();

    const rows = view
      .getAllByText(/^(First|Second|Third|Fourth|Fifth)$/)
      .map((n) => n.props.children);
    expect(rows).toEqual(['First', 'Second', 'Third', 'Fourth', 'Fifth']);
  });

  /**
   * **The passive Letterboxd card is gone** (founder, preview QA Round 3, 2026-09-13). The
   * founder finished onboarding without noticing it, so the question became its own
   * optional step after this one (`LetterboxdStep.test.tsx`). Nothing about Letterboxd or
   * Settings may come back onto the payoff, where it would compete with the five.
   */
  it('carries no Letterboxd card, because the question has a step of its own', async () => {
    const view = await arrive();
    await waitFor(() => expect(view.getByText('Fifth')).toBeTruthy());

    const hidden = { includeHiddenElements: true };
    expect(view.queryByText(/Letterboxd/, hidden)).toBeNull();
    expect(view.queryByText(/Settings/, hidden)).toBeNull();
    expect(view.queryByRole('button', { name: /Letterboxd|Settings/ })).toBeNull();
  });

  it('says what the five bought without explaining the algorithm again', async () => {
    const view = await arrive();

    // One line (founder QA, 2026-11-16).
    expect(view.getByText('Your scores move as your list grows.')).toBeTruthy();
    expect(view.queryByText(/better bingd knows your taste/)).toBeNull();
    expect(view.queryByText(/comes from where this lands/)).toBeNull();
  });

  /**
   * One primary action. A fork at the payoff — Explore For You beside Find people — is
   * what made the social half of onboarding optional in the first place.
   */
  it('offers one way on, and does not fork into the app', async () => {
    const view = await arrive();

    expect(view.getByRole('button', { name: 'Continue' })).toBeTruthy();
    expect(view.queryByRole('button', { name: 'Explore For You' })).toBeNull();
    expect(view.queryByRole('button', { name: 'Find people' })).toBeNull();
  });

  /**
   * The write side of the reporting fix: the outcome is recorded by the screen that
   * watched it happen, at each of the two exits past the ranking run.
   */
  it('records that the ranking run was completed', async () => {
    const view = await arrive();
    await fireEvent.press(view.getByRole('button', { name: 'Continue' }));

    await waitFor(() =>
      expect(mockPrefs.get('user-1.onboarding.rankingOutcome')).toBe('completed'),
    );
  });

  /** OB-4 (2026-11-14): what Continue leads to, after the five and inside the scroll. */
  /**
   * **The five, then one Continue** (founder QA, 2026-11-16): no Up next card, no Share and
   * no Use a different account on this screen, and no space held for any of them. Sharing
   * lives on in `FirstFiveShareSheet`; switching accounts stays on the picker.
   */
  it('ends on the five rows and a single Continue in the footer', async () => {
    const view = await arrive();
    await waitFor(() => expect(view.getByText('Fifth')).toBeTruthy());

    expect(view.queryByTestId('first-five-up-next')).toBeNull();
    expect(view.queryByText(/Bring your history, find your friends/)).toBeNull();
    const footer = view.getByTestId('onboarding-footer');
    expect(within(footer).getAllByRole('button')).toHaveLength(1);
    expect(within(footer).getByRole('button', { name: 'Continue' })).toBeTruthy();
    expect(view.queryByRole('button', { name: 'Share your First Five' })).toBeNull();
    expect(view.queryByRole('button', { name: /different account/i })).toBeNull();
  });

  it('offers Continue alone while the five load, and after', async () => {
    // Four already placed; the fifth lands while the refetch that would draw it is parked,
    // so the payoff opens on the run's count of five with four rows in hand.
    alreadyRanked(4);
    starterGrid(['film-1']);
    const view = await open();
    await pickAll(view, ['Inception']);
    await fireEvent.press(view.getByRole('button', { name: 'Continue ranking' }));
    await waitFor(() => expect(view.getByText('How was it?')).toBeTruthy());
    holdReadsOf('rankings');
    await chooseBucket(view);

    await waitFor(() => expect(view.getByText('Your First Five')).toBeTruthy());
    // Founder QA, 2026-11-16: Continue is the payoff's one action, loading or loaded.
    expect(view.queryByRole('button', { name: 'Share your First Five' })).toBeNull();
    expect(view.getByRole('button', { name: 'Continue' })).toBeTruthy();

    await act(async () => releaseReadsOf('rankings'));
    await waitFor(() => expect(view.getByRole('button', { name: 'Continue' })).toBeTruthy());
    expect(view.queryByRole('button', { name: 'Share your First Five' })).toBeNull();
  });

  it('continues into the optional Letterboxd step rather than into the app', async () => {
    const view = await arrive();
    await fireEvent.press(view.getByRole('button', { name: 'Continue' }));

    // The step after the payoff, and the stage that says so on a relaunch.
    expect(mockReplace).toHaveBeenCalledWith('/onboarding/letterboxd');
    await waitFor(() => expect(mockPrefs.get('user-1.onboarding.stage')).toBe('letterboxd'));
  });
});


/**
 * **The five-placed settle stamps where the weekly streak starts** (founder QA,
 * 2026-09-21). It is the first of the two exits that can end onboarding's ranking, and
 * `streakBoundary` reads the stamp, so a flow spread over two calendar weeks is one
 * streak week rather than a 2-week streak.
 */
describe('the weekly streak boundary', () => {
  it('is stamped when the fifth title is placed', async () => {
    mockCounts.rankings = 5;
    await renderWithProviders(<TasteScreen />);

    await waitFor(() =>
      expect(typeof mockPrefs.get('user-1.onboarding.taste.completed_at')).toBe('string'),
    );
    const at = new Date(mockPrefs.get('user-1.onboarding.taste.completed_at') as string);
    expect(Number.isNaN(at.getTime())).toBe(false);
  });

  it('is not moved by a later settle — the first completion is the completion', async () => {
    mockPrefs.set('user-1.onboarding.taste.completed_at', '2026-09-16T19:11:00.000Z');
    mockCounts.rankings = 5;
    await renderWithProviders(<TasteScreen />);

    await waitFor(() => expect(mockPrefs.get('user-1.onboarding.taste.phase')).toBe('done'));
    expect(mockPrefs.get('user-1.onboarding.taste.completed_at')).toBe(
      '2026-09-16T19:11:00.000Z',
    );
  });
});

describe('the way out', () => {
  /**
   * **The stranding this codebase has already paid for once.**
   *
   * Five rankings is a hard requirement to reach the next control, so the picker is the
   * only screen in the flow that could hold somebody indefinitely: somebody who cannot
   * think of five movies they have seen must not be held here forever.
   */
  it('lets somebody leave who cannot think of five', async () => {
    const view = await open();
    await fireEvent.press(view.getByRole('button', { name: 'Not now' }));

    // Into the rest of the flow, not out of onboarding: declining the ranking is not
    // declining the flow. The Letterboxd step comes first, because somebody who cannot
    // think of five on the spot may have years of history in another app.
    expect(mockReplace).toHaveBeenCalledWith('/onboarding/letterboxd');
  });

  it('records that the ranking run was left, so the completion says so', async () => {
    const view = await open();
    await fireEvent.press(view.getByRole('button', { name: 'Not now' }));

    await waitFor(() =>
      expect(mockPrefs.get('user-1.onboarding.rankingOutcome')).toBe('skipped'),
    );
  });

  it('offers a way out of the account itself, which routing makes unreachable otherwise', async () => {
    const view = await open();
    expect(view.getByText('Use a different account')).toBeTruthy();
  });
});

/**
 * **The clear button answers 44 × 44 here, and the field has not moved** (A11Y-44,
 * design-system v3 A.2 #11). `SearchField`'s box is now 44pt around the 40pt field it
 * draws; this call site gives the extra 4pt back from space already around the field, so
 * the drawn field is the same distance from what is above and below it as before (`space[4]` under the intro, `space[2]` above the grid).
 * Laid out from the rendered styles (`hit-rect.ts`).
 */
describe('the search field', () => {
  it('gives Clear a 44pt target and keeps the field where it was', async () => {
    const view = await open();
    await fireEvent.changeText(view.getByLabelText('Search for a movie'), 'x');
    const input = view.getByLabelText('Search for a movie') as unknown as Host;
    // input → drawn field → SearchField → styles.field → the screen's content.
    let root = input;
    for (let i = 0; i < 4; i += 1) root = parentView(root);
    const site = searchFieldSite(root, input, 360);

    expect(site.clear.height).toBeGreaterThanOrEqual(44);
    expect(site.clear.width).toBeGreaterThanOrEqual(44);
    expect(site.row.height).toBe(40);
    expect(site.spaceAbove).toBe(16);
    expect(site.spaceBelow).toBe(8);
    expect(site.insideParent).toBe(true);
  });
});
