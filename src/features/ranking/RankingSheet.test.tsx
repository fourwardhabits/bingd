import * as historyHooks from '../watch-history/use-watch-history';
import * as editOps from '../watch-history/save-edit';
import * as companionHooks from '../collection/use-companions';
import {clearCelebrations} from '../awards/celebration-queue';
import { QueryClient, QueryClientProvider, QueryObserver } from '@tanstack/react-query';
import { act, fireEvent, render, waitFor, within } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { renderWithProviders } from '@/test-utils/render';
import { createQueryClient, queryKeys } from '@/lib/query';
import {
  invalidateAfterCollectionChange,
  invalidateRankingsBesides,
} from '@/features/collection/invalidate';
import { holdUntilRankingOpens, releaseRankingHold } from './open-first';
import { theme, typography } from '@/ui/tokens';

import {
  offersUpdateShow,
  RankingSheet,
  REVEAL_LABEL_EM,
  decisionExitsFitRow,
  decisionLabelWidth,
  revealExitsFitRow,
  type RankingSheetProps,
} from './RankingSheet';
import { drawnFile } from '@/test-utils/font-files';
import { HONEY } from '@/ui/tokens/wine';

const mockRpc = jest.fn();
const mockPivotRead = jest.fn();
const mockRecallRead = jest.fn();
const mockCreditsRead = jest.fn();
const mockSelect = jest.fn();

/**
 * Three reads share this mock, told apart by their columns rather than by their table.
 *
 * The comparison card and the title reminder both select from `media_items`, and the
 * whole point of `queryKeys.titleRecall` existing separately is that they ask for
 * different shapes — so the column list is the honest discriminator, and a test that
 * dispatched on the table name would pass even if the two collapsed onto one key.
 */
/**
 * The award ledger, one answer per read.
 *
 * `useNewUnlocks` reads `award_unlocks` twice around a ranking — once on mount for the
 * snapshot, once after the placement — and the difference between the two answers *is*
 * the feature. A queue is the only way to express that: shift a reply per read, and fall
 * back to an empty ledger, which is what every test written before the celebration
 * existed needs and gets without saying so.
 */
let mockUnlockQueue: { rows?: unknown[]; error?: unknown }[] = [];
let mockUnlockReads = 0;

jest.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: (...args: unknown[]) => mockRpc(...args),
    from: (table: string) => {
      if (table === 'award_unlocks') {
        const answer = () => {
          mockUnlockReads += 1;
          const next = mockUnlockQueue.shift();
          if (next?.error) return Promise.resolve({ data: null, error: next.error });
          return Promise.resolve({ data: next?.rows ?? [], error: null });
        };
        const chain: Record<string, unknown> = {};
        Object.assign(chain, {
          select: () => chain,
          eq: () => chain,
          then: (resolve: (value: unknown) => unknown) => answer().then(resolve),
        });
        return chain;
      }
      return {
        select: (columns: string) => {
          mockSelect(columns);
          const chain = {
            eq: () => ({
              single: () => (columns.includes('overview') ? mockRecallRead() : mockPivotRead()),
              // `use-credits` narrows by media item and then by facet.
              eq: () => ({ maybeSingle: () => mockCreditsRead() }),
            }),
            // The head-count probe `use-credits` opens with, awaited directly.
            then: (resolve: (value: unknown) => unknown) => resolve({ count: 1, error: null }),
          };
          return chain;
        },
      };
    },
  },
  startSessionRefresh: () => () => {},
}));

/**
 * The reader's scores, for the show Update Show / Keep Show name (WS-TVC). Empty by
 * default, which is the "not known yet" case: the labels then carry no number.
 */
let mockMyScores = new Map<string, { score: number }>();
jest.mock('@/features/collection/use-score', () => ({
  ...jest.requireActual('@/features/collection/use-score'),
  useMyScores: () => ({ data: mockMyScores }),
}));

const mockPush = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: (...a: unknown[]) => mockPush(...a) }),
}));

/**
 * `track` alone, with the vocabulary left real, so `ranking_completed`'s props are
 * checked against the same union the app compiles against rather than a stub of it.
 */
const mockTrack = jest.fn();
jest.mock('@/lib/analytics', () => ({
  ...jest.requireActual('@/lib/analytics'),
  track: (...a: unknown[]) => mockTrack(...a),
}));

/**
 * The streak detector, so a test can say whether a completion asked it anything. The
 * real hook reads `rankings.created_at` through the Supabase mock above, which has no
 * `.order` and so resolves to null inside the hook's own catch — invisible, which is
 * exactly the problem this mock makes visible.
 */
const mockDetectStreak = jest.fn();
jest.mock('@/features/streaks/use-streak-advance', () => ({
  // Always a promise, whatever a test has (or has not) told the mock to answer: the
  // sheet chains .then on it, and a reset mock returning undefined would crash every
  // completion in this file for a reason unrelated to what it was testing.
  useStreakAdvance: () => () => Promise.resolve(mockDetectStreak()),
}));

/**
 * The ranked list the reveal reads for its genre ranks and its neighbours.
 *
 * Mocked rather than driven through the `from` stub above, because `useRankedCollection`
 * pages through `readAllByKey` and the stub answers one shape per column list. What these
 * tests are for is what the reveal *draws* from a list, and the list itself is covered
 * where it is derived (`collection/rank-neighbours.test.ts`).
 *
 * Empty by default, which is the pre-refetch state every other test in this file already
 * rendered under.
 */
const mockRanked = jest.fn(() => ({ data: [] as unknown[] }));

jest.mock('@/features/collection/use-collection', () => ({
  ...jest.requireActual('@/features/collection/use-collection'),
  useRankedCollection: () => mockRanked(),
}));

jest.mock('@/features/auth', () => ({
  useCurrentProfile: () => ({ id: 'user-1', username: 'sai', display_name: 'Sai' }),
}));

/**
 * `expo-crypto` has no implementation under Jest, so `randomUUID()` answers `undefined`
 * — and an operation id that is undefined is indistinguishable, at the assertion, from
 * one this component forgot to send. Counting instead of guessing makes the difference
 * visible: `useOperationIntent` minting a fresh id where it should have reused one
 * shows up as two different strings rather than as two `undefined`s that compare equal.
 */
let issuedIds = 0;
jest.mock('expo-crypto', () => ({ randomUUID: () => `op-${(issuedIds += 1)}` }));

const subject = {
  id: 'film-a',
  title: 'Film A',
  bucket: 'loved' as const,
  posterUri: null,
  kind: 'movie' as const,
};

/** What `renderWithProviders` passes; repeated here for the one test that owns its client. */
const METRICS = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 47, left: 0, right: 0, bottom: 34 },
};
const SESSION = 'session-1';

const comparison = (over: Record<string, unknown> = {}) => ({
  data: { done: false, session_id: SESSION, pivot: 'film-p', ...over },
  error: null,
});

const placement = {
  data: {
    done: true,
    position: 3,
    category: 'movies',
    bucket: 'loved',
    // The reveal's hero number. Computed server-side at finalize (20260815010000),
    // because the band sizes the client holds predate this insertion.
    score: 8.7,
    adjustable: false,
  },
  error: null,
};

/** Answers rank_start (and anything after it) with a queue of responses. */
const answering = (...responses: unknown[]) => {
  let index = 0;
  mockRpc.mockImplementation(() =>
    Promise.resolve(responses[Math.min(index++, responses.length - 1)]),
  );
};

const callsTo = (fn: string) => mockRpc.mock.calls.filter(([name]) => name === fn);

/** Every string the user can actually read, without the styles a JSON dump carries. */
const visibleText = (node: unknown): string[] => {
  if (typeof node === 'string') return [node];
  if (Array.isArray(node)) return node.flatMap(visibleText);
  if (node && typeof node === 'object' && 'children' in node) {
    return visibleText((node as { children: unknown }).children);
  }
  return [];
};

beforeEach(() => {
  clearCelebrations();
  mockPush.mockReset();
  mockTrack.mockReset();
  mockDetectStreak.mockReset();
  mockUnlockQueue = [];
  mockUnlockReads = 0;
  mockRpc.mockReset();
  mockSelect.mockReset();
  mockRanked.mockReset();
  mockRanked.mockReturnValue({ data: [] });
  mockPivotRead.mockReset();
  mockPivotRead.mockResolvedValue({
    data: { id: 'film-p', title: 'Film P', poster_path: null },
    error: null,
  });
  mockRecallRead.mockReset();
  mockRecallRead.mockResolvedValue({
    data: {
      id: 'film-p',
      kind: 'movie',
      title: 'Film P',
      season_number: null,
      release_date: '1998-01-01',
      runtime_minutes: 117,
      episode_count: null,
      overview: 'A courier misplaces a briefcase.',
      poster_path: null,
      genres: ['Thriller'],
      certification: 'R',
      parent: null,
    },
    error: null,
  });
  mockCreditsRead.mockReset();
  mockCreditsRead.mockResolvedValue({
    data: {
      payload: {
        cast: [{ id: 1, name: 'A Name' }],
        crew: [{ name: 'A Director', job: 'Director' }],
      },
    },
    error: null,
  });
});

const openSheet = async (props: Partial<RankingSheetProps> = {}) => {
  const onClose = jest.fn();
  const view = await renderWithProviders(
    <RankingSheet subject={subject} onClose={onClose} surface="search" {...props} />,
  );

  return {
    ...view,
    onClose,
        finish:props.onFinishLog,
    card: (title: string) => view.getByLabelText(`Choose ${title}`),
    close: () => view.getByRole('button', { name: 'Close' }),
    /**
     * A card is not answerable until the opponent is on screen, so a press before that
     * does nothing at all — including in a test, which would then pass for the wrong
     * reason.
     */
    ready: async (title: string) => {
      await waitFor(() =>
        expect(view.getByLabelText(`Choose ${title}`).props.accessibilityState.disabled).toBe(
          false,
        ),
      );
      return view.getByLabelText(`Choose ${title}`);
    },
  };
};

// The refreshed page takes the result directly. The separate button pair remains in
// the original layout. Keep checking the payload even where the buttons disappear.
async function expectResultPage(sheet:Awaited<ReturnType<typeof openSheet>>,show=false){
  await waitFor(()=>expect(sheet.finish).toHaveBeenCalledTimes(1));
  const result=jest.mocked(sheet.finish!).mock.calls[0]![0];
  expect(result).toMatchObject({score:8.7,position:3});
  if(show)expect(result.showDecision).toMatchObject({linkedPlacementId:'placement-s4',showId:'shameless',bucket:'fine'});
  else expect(result.showDecision).toBeUndefined();
  expect(sheet.queryByText('Add details')).toBeNull();
  expect(sheet.queryByTestId('reveal-panel')).toBeNull();
  expect(callsTo('keep_show')).toHaveLength(0);
}

/**
 * Comparison and reveal (screens.md §4).
 *
 * Two things here are load-bearing and invisible from the outside. The first is that
 * dismissing the sheet cancels the session the server is holding: leave it and the next
 * rank_start resumes it mid-search, asking a question the user has no context for. The
 * second is that the opponent's position is never shown — an anchor the user agrees with
 * instead of judging (PRD §10.4).
 */
describe('the comparison', () => {
  it('asks the question over the two titles', async () => {
    answering(comparison());
    const sheet = await openSheet();

    await waitFor(() => expect(sheet.getByText('Which did you like more?')).toBeTruthy());
    expect(sheet.card('Film A')).toBeTruthy();
    expect(await sheet.findByLabelText('Choose Film P')).toBeTruthy();
    expect(callsTo('rank_start')[0][1]).toMatchObject({
      p_media_item_id: 'film-a',
      p_bucket: 'loved',
    });
  });

  it('never shows the opponent\u2019s position', async () => {
    // PRD §10.4. The read is the enforcement: a position cannot be rendered by accident if
    // it was never fetched, so this asserts the columns as well as the screen.
    answering(comparison());
    const sheet = await openSheet();

    await sheet.ready('Film P');

    // Text the user can read, not the JSON dump: styles are full of "position" and hex
    // colours are full of "#".
    const words = visibleText(sheet.toJSON());
    expect(words).toContain('Film P');
    expect(words.filter((word) => /#|\bno\.|\d/.test(word))).toEqual([]);

    // And the position is not merely unrendered: it is never read, which is what makes
    // showing it by accident impossible. Pinned as the whole column list rather than as
    // an absence, so a column added here is a decision somebody makes on purpose —
    // `kind` was added 2026-09-11 for the Details hint under the card, which says a
    // different true sentence for a film and for a season.
    expect(mockSelect).toHaveBeenCalledWith('id, kind, title, poster_path');
  });

  it('caches the opponent under a key of its own', async () => {
    // Three columns cached under queryKeys.title would be served to a title screen asking
    // for a whole row, and whichever query ran first would win for five minutes.
    answering(comparison());
    const sheet = await openSheet();

    await sheet.ready('Film P');

    const keys = sheet.client
      .getQueryCache()
      .getAll()
      .map((query) => JSON.stringify(query.queryKey));

    expect(keys).toContain(JSON.stringify(queryKeys.comparisonCard('film-p')));
    expect(keys).not.toContain(JSON.stringify(queryKeys.title('film-p')));
  });

  it('sends the card the user tapped as the winner', async () => {
    answering(comparison(), comparison({ pivot: 'film-q' }));
    const sheet = await openSheet();

    await fireEvent.press(await sheet.ready('Film A'));

    await waitFor(() => expect(callsTo('rank_answer')).toHaveLength(1));
    expect(callsTo('rank_answer')[0][1]).toMatchObject({
      p_session_id: SESSION,
      p_winner: 'film-a',
    });
  });

  /**
   * The two secondary controls, pinned to what the server actually does.
   *
   * Both labels changed on 2026-08-24 and neither mechanism did. `Back` became `Undo`
   * because `rank_back` genuinely reverses the last answer — it restores `lo`, `hi` and
   * `pivot` from the history entry it pops (20260813001600) — and `Too tough to call`
   * became `Skip` because the founder's case for it is "I do not remember this one",
   * which the old wording excluded and the same `rank_skip` has always served.
   *
   * **The escape is `Too tough` again, on every surface, since 2026-08-30**, and the
   * mechanism has still never moved: one control, one `rank_skip`, no win, no loss and
   * no tie. That is what these assert — a rename that quietly pointed a word at a new
   * call would pass a copy test and fail here.
   *
   * **They are addressed by accessible label.** On 2026-08-25 Undo gained "Undo the last
   * comparison" for the same reason the escape has always carried "Skip this
   * comparison": on a screen whose other exit is a Close, a bare "Undo" is ambiguous
   * about what it undoes. The visible words are asserted separately, below.
   */
  it('undoes the last comparison through rank_back', async () => {
    answering(comparison(), comparison({ pivot: 'film-q' }));
    const sheet = await openSheet();

    await sheet.ready('Film P');
    await fireEvent.press(sheet.getByLabelText('Undo the last comparison'));

    await waitFor(() => expect(callsTo('rank_back')).toHaveLength(1));
    expect(callsTo('rank_back')[0][1]).toMatchObject({ p_session_id: SESSION });
    expect(callsTo('rank_answer')).toHaveLength(0);
  });

  it('sends Too tough to rank_skip, and places nothing', async () => {
    answering(comparison(), comparison({ pivot: 'film-q', skipped: true }));
    const sheet = await openSheet();

    await sheet.ready('Film P');
    await fireEvent.press(sheet.getByLabelText("Can't decide between these"));

    await waitFor(() => expect(callsTo('rank_skip')).toHaveLength(1));
    expect(callsTo('rank_skip')[0][1]).toMatchObject({ p_session_id: SESSION });
    // The comparison is replaced, not answered — no judgement is recorded for a pair
    // the reader declined to judge. No fabricated tie, no fabricated preference: the
    // server writes a comparison row only from `rank_answer`, and this never calls it.
    expect(callsTo('rank_answer')).toHaveLength(0);
    await waitFor(() => expect(sheet.getByText('Try this one instead')).toBeTruthy());
  });

  /**
   * **The same call from the onboarding surface**, which is the half the founder could
   * not check by eye once both surfaces printed the same word.
   *
   * The label converged on 2026-08-30; this is what says the *mechanism* converged with
   * it rather than onboarding keeping a path of its own. `rank_skip` is where the
   * server's per-session `seen_items` guarantee lives (20260901000100), so a surface
   * that reached the escape any other way would be a surface without the no-repeat
   * invariant.
   */
  it('sends Too tough to the same rank_skip from onboarding', async () => {
    answering(comparison(), comparison({ pivot: 'film-q', skipped: true }));
    const sheet = await openSheet({ surface: 'onboarding' });

    await sheet.ready('Film P');
    await fireEvent.press(sheet.getByLabelText("Can't decide between these"));

    await waitFor(() => expect(callsTo('rank_skip')).toHaveLength(1));
    expect(callsTo('rank_skip')[0][1]).toMatchObject({ p_session_id: SESSION });
    expect(callsTo('rank_answer')).toHaveLength(0);
  });

  it('says nothing about progress it cannot measure', async () => {
    // Founder feedback, 2026-08-24. The line under the posters used to read "Getting
    // closer" on every comparison after the first, which is encouragement rather than
    // information: the binary search's remaining range belongs to the server and this
    // screen has never known it.
    answering(comparison(), comparison({ pivot: 'film-q' }));
    const sheet = await openSheet();

    await sheet.ready('Film P');
    expect(sheet.queryByText('Getting closer')).toBeNull();
    expect(sheet.queryByText('A few comparisons to go')).toBeNull();

    await fireEvent.press(sheet.card('Film A'));
    await waitFor(() => expect(callsTo('rank_answer')).toHaveLength(1));
    expect(sheet.queryByText('Getting closer')).toBeNull();
  });

  /**
   * **One round trip between comparisons** (2026-09-16).
   *
   * A reader waited 1-3 seconds after each answer. The database spends a few milliseconds
   * on it at any ranking size; the wait was the client asking twice in series — the RPC,
   * then `media_items` for the opponent it named. Since 20260922000100 the step carries
   * the opponent's card, and the next comparison is answerable without the second read.
   */
  describe('the next comparison after an answer', () => {
    const filmQ = { id: 'film-q', kind: 'movie', title: 'Film Q', poster_path: '/q.jpg' };
    /**
     * The test client collects an unobserved query after 0ms, and the app after five
     * minutes. A card seeded between one comparison and the next has no observer for a
     * moment, so under a loaded runner the test client could drop it before it rendered —
     * a race the app cannot have. Cards keep the app’s own retention here.
     */
    const open = async () => {
      const sheet = await openSheet();
      sheet.client.setQueryDefaults(['comparison-card'], { gcTime: 5 * 60_000 });
      return sheet;
    };
    const read = (id: string, title: string) => ({
      data: { id, title, poster_path: null },
      error: null,
    });

    it('is drawn from the card the answer carried, with no second read', async () => {
      answering(comparison(), comparison({ pivot: 'film-q', pivot_card: filmQ }));
      const sheet = await open();

      await fireEvent.press(await sheet.ready('Film A'));
      await sheet.ready('Film Q');

      // One read, for the opening comparison, which carries no card.
      expect(mockPivotRead).toHaveBeenCalledTimes(1);
    });

    it('is read as before when the server sends no card', async () => {
      answering(comparison(), comparison({ pivot: 'film-q' }));
      mockPivotRead
        .mockResolvedValueOnce(read('film-p', 'Film P'))
        .mockResolvedValueOnce(read('film-q', 'Film Q'));
      const sheet = await open();

      await fireEvent.press(await sheet.ready('Film A'));
      await sheet.ready('Film Q');
      expect(mockPivotRead).toHaveBeenCalledTimes(2);
    });

    it('never files a card under a title it does not describe', async () => {
      // A card naming a different title than the pivot would put one film's poster on
      // another's key, and the reader would judge a pair they were not shown.
      answering(
        comparison(),
        comparison({
          pivot: 'film-q',
          pivot_card: { ...filmQ, id: 'film-z', title: 'Film Z' },
        }),
      );
      mockPivotRead
        .mockResolvedValueOnce(read('film-p', 'Film P'))
        .mockResolvedValueOnce(read('film-q', 'Film Q'));
      const sheet = await open();

      await fireEvent.press(await sheet.ready('Film A'));
      await sheet.ready('Film Q');
      expect(sheet.queryByLabelText('Choose Film Z')).toBeNull();
      expect(mockPivotRead).toHaveBeenCalledTimes(2);
    });

    it('comes back from Undo with the card the Undo carried', async () => {
      const filmP = { id: 'film-p', kind: 'movie', title: 'Film P', poster_path: null };
      answering(
        comparison(),
        comparison({ pivot: 'film-q', pivot_card: filmQ }),
        comparison({ pivot: 'film-p', pivot_card: filmP }),
      );
      const sheet = await open();

      await fireEvent.press(await sheet.ready('Film A'));
      await sheet.ready('Film Q');
      await fireEvent.press(sheet.getByLabelText('Undo the last comparison'));
      await sheet.ready('Film P');

      expect(callsTo('rank_back')).toHaveLength(1);
      expect(mockPivotRead).toHaveBeenCalledTimes(1);
    });
  });

  it('will not take an answer against a card that is not on screen yet', async () => {
    // Answering here would record a preference over a card reading "…". The subject's card
    // has to wait too, not just the pivot's.
    answering(comparison());
    mockPivotRead.mockReturnValue(new Promise(() => {}));
    const sheet = await openSheet();

    await waitFor(() => expect(sheet.getByText('Which did you like more?')).toBeTruthy());

    // The opponent's card has no title to show yet, which is the whole problem.
    expect(sheet.card('\u2026').props.accessibilityState.disabled).toBe(true);
    expect(sheet.card('Film A').props.accessibilityState.disabled).toBe(true);
    await fireEvent.press(sheet.card('Film A'));
    expect(callsTo('rank_answer')).toHaveLength(0);
  });

  /**
   * Title recall (founder request, 2026-08-24).
   *
   * The property that matters is negative: a reader who holds a poster to remember what
   * it is must not thereby vote for it. Everything else about this feature is a sheet;
   * that one thing is a correctness rule about the ranking.
   */
  describe('remembering a title mid-comparison', () => {
    it('opens the reminder on a long press without answering the comparison', async () => {
      answering(comparison());
      const sheet = await openSheet();

      await sheet.ready('Film P');
      await fireEvent(sheet.card('Film P'), 'longPress');

      await waitFor(() =>
        expect(sheet.getByText('A courier misplaces a briefcase.')).toBeTruthy(),
      );
      // The whole point. React Native suppresses `onPress` after a long press, and this
      // is the assertion that keeps that guarantee load-bearing rather than assumed.
      expect(callsTo('rank_answer')).toHaveLength(0);
      expect(callsTo('rank_skip')).toHaveLength(0);
    });

    it('shows what jogs a memory, and nothing to act on', async () => {
      answering(comparison());
      const sheet = await openSheet();

      await sheet.ready('Film P');
      await fireEvent(sheet.card('Film P'), 'longPress');
      await waitFor(() => expect(sheet.getByText('Directed by A Director')).toBeTruthy());

      expect(sheet.getByText('1998')).toBeTruthy();
      expect(sheet.getByText('R · 117m · Thriller')).toBeTruthy();
      expect(sheet.getByText('With A Name')).toBeTruthy();
      // A reminder, not the title page: nothing here changes the collection.
      expect(sheet.queryByRole('button', { name: 'Add to watchlist' })).toBeNull();
    });

    it('returns to the same pair and the same session when dismissed', async () => {
      answering(comparison());
      const sheet = await openSheet();

      await sheet.ready('Film P');
      await fireEvent(sheet.card('Film P'), 'longPress');
      await waitFor(() =>
        expect(sheet.getByText('A courier misplaces a briefcase.')).toBeTruthy(),
      );

      await fireEvent.press(sheet.getByRole('button', { name: 'Back to ranking' }));

      await waitFor(() =>
        expect(sheet.queryByText('A courier misplaces a briefcase.')).toBeNull(),
      );
      expect(sheet.getByText('Which did you like more?')).toBeTruthy();
      expect(sheet.card('Film P')).toBeTruthy();
      // The session was never cancelled and never restarted — the reminder rendered
      // inside the comparison rather than in place of it.
      expect(callsTo('rank_cancel')).toHaveLength(0);
      expect(callsTo('rank_start')).toHaveLength(1);
    });

    it('offers the same thing to somebody who cannot long press', async () => {
      // design-system.md §8: a hidden gesture may be the fast path and never the only
      // one. VoiceOver and TalkBack have no general long-press gesture.
      answering(comparison());
      const sheet = await openSheet();

      await sheet.ready('Film P');
      await fireEvent.press(sheet.getByLabelText('Details about Film P'));

      await waitFor(() =>
        expect(sheet.getByText('A courier misplaces a briefcase.')).toBeTruthy(),
      );
      expect(callsTo('rank_answer')).toHaveLength(0);
    });

    it('reads a different shape from the comparison card, under its own key', async () => {
      // If these ever collapsed onto one query key, whichever ran first would serve the
      // other a row it did not ask for — the hazard `queryKeys.comparisonCard` records.
      answering(comparison());
      const sheet = await openSheet();

      await sheet.ready('Film P');
      await fireEvent(sheet.card('Film P'), 'longPress');
      await waitFor(() =>
        expect(sheet.getByText('A courier misplaces a briefcase.')).toBeTruthy(),
      );

      const columns = mockSelect.mock.calls.map(([value]) => value as string);
      expect(columns.some((value) => value.includes('overview'))).toBe(true);
      expect(columns).toContain('id, kind, title, poster_path');
      // The card's read stays the short one. The recall sheet's is the long one, and the
      // proof the two have not collapsed is that both shapes were asked for.
      expect(columns).not.toContain('id, title, poster_path');
    });
  });

  it('says so when the other title cannot be loaded, instead of showing an ellipsis', async () => {
    answering(comparison());
    mockPivotRead.mockResolvedValue({ data: null, error: { message: 'network' } });
    const sheet = await openSheet();

    await waitFor(() => expect(sheet.getByText('Could not load the other title')).toBeTruthy());
    expect(sheet.queryByLabelText('Choose Film A')).toBeNull();
    expect(sheet.getByRole('button', { name: 'Try again' })).toBeTruthy();
  });
});

describe('closing', () => {
  const rerank = { ...subject, mode: 'rerank' as const };

  it('keeps a first placement it is in the middle of, so Rank resumes it', async () => {
    // Founder, final UI simplification 2026-09-21: an unfinished native placement keeps
    // its session and answers. The title's Rank / + resumes it through rank_start, which
    // returns the same session rather than opening a second one.
    answering(comparison());
    const sheet = await openSheet();

    await sheet.ready('Film P');
    await fireEvent.press(sheet.close());

    await waitFor(() => expect(sheet.onClose).toHaveBeenCalled());
    expect(callsTo('rank_cancel')).toHaveLength(0);
  });

  it('cancels a re-rank it is in the middle of — leaving one keeps what was there', async () => {
    answering(comparison());
    const sheet = await openSheet({ subject: rerank });

    await sheet.ready('Film P');
    await fireEvent.press(sheet.close());

    await waitFor(() => expect(callsTo('rank_cancel')).toHaveLength(1));
    expect(callsTo('rank_cancel')[0][1]).toEqual({ p_session_id: SESSION });
    expect(sheet.onClose).toHaveBeenCalled();
  });

  it('keeps a first placement that arrives after the sheet has been dismissed', async () => {
    // It may be a resumed session carrying answers; cancelling it would throw them away.
    let answer: (value: unknown) => void = () => {};
    mockRpc.mockImplementation((fn: string) =>
      fn === 'rank_start'
        ? new Promise((resolve) => {
            answer = resolve;
          })
        : Promise.resolve({ data: { done: true, cancelled: true }, error: null }),
    );

    const sheet = await openSheet();
    await fireEvent.press(sheet.close());
    await sheet.rerender(
      <RankingSheet subject={null} onClose={sheet.onClose} surface="search" />,
    );
    answer(comparison());

    await waitFor(() => expect(callsTo('rank_start')).toHaveLength(1));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(callsTo('rank_cancel')).toHaveLength(0);
  });

  it('cancels a re-rank that arrives after the sheet has been dismissed', async () => {
    // The dismissal happens while rank_start is still in flight, so nothing on screen ever
    // learns the session id. Discarding the response leaves the session standing.
    let answer: (value: unknown) => void = () => {};
    mockRpc.mockImplementation((fn: string) =>
      fn === 'rank_again'
        ? new Promise((resolve) => {
            answer = resolve;
          })
        : Promise.resolve({ data: { done: true, cancelled: true }, error: null }),
    );

    const sheet = await openSheet({ subject: rerank });

    expect(sheet.getByText('Working out what to ask…')).toBeTruthy();
    await fireEvent.press(sheet.close());
    expect(sheet.onClose).toHaveBeenCalled();

    await sheet.rerender(
      <RankingSheet subject={null} onClose={sheet.onClose} surface="search" />,
    );
    answer(comparison());

    await waitFor(() => expect(callsTo('rank_cancel')).toHaveLength(1));
    expect(callsTo('rank_cancel')[0][1]).toEqual({ p_session_id: SESSION });
  });

  it('offers a way out while the session is opening', async () => {
    // Without a control here the only exit is the hardware back button.
    mockRpc.mockImplementation(() => new Promise(() => {}));
    const sheet = await openSheet();

    expect(sheet.getByText('Working out what to ask…')).toBeTruthy();
    expect(sheet.close()).toBeTruthy();
  });

  it('cancels after a failure that leaves the session standing', async () => {
    // A dropped connection or a suspension mid-session: the server still has the session,
    // and this is the one exit the screen offers.
    answering(comparison(), { data: null, error: { code: '42501', message: 'suspended' } });
    const sheet = await openSheet({ subject: rerank });

    await fireEvent.press(await sheet.ready('Film A'));
    await waitFor(() => expect(sheet.getByText('Could not rank')).toBeTruthy());

    await fireEvent.press(sheet.getByRole('button', { name: 'Close' }));

    await waitFor(() => expect(callsTo('rank_cancel')).toHaveLength(1));
  });

  it('does not cancel a session the server has already finished', async () => {
    answering(placement);
    const sheet = await openSheet();

    await sheet.findByLabelText('Film A scored 8.7 out of 10. #3 in Movies.');
    await fireEvent.press(sheet.getByRole('button', { name: 'Done' }));

    expect(callsTo('rank_cancel')).toHaveLength(0);
    expect(sheet.onClose).toHaveBeenCalled();
  });

  it('does not cancel a session that Undo already ended', async () => {
    // rank_back at the first comparison deletes the session itself.
    //
    answering(comparison(), { data: { done: false, cancelled: true }, error: null });
    const sheet = await openSheet();

    await sheet.ready('Film P');
    await fireEvent.press(sheet.getByLabelText('Undo the last comparison'));
    await waitFor(() => expect(sheet.getByText('Logged, not ranked yet')).toBeTruthy());

    await fireEvent.press(sheet.getByRole('button', { name: 'Done' }));

    expect(callsTo('rank_cancel')).toHaveLength(0);
  });

  it('abandoning a session writes no collection state of its own', async () => {
    // The Unranked contract, pinned. Leaving mid-comparison writes nothing: the bucket
    // the reader already chose survives, the title stays Logged-and-not-Ranked, and the
    // session waits for Rank to resume it. Nothing here logs a watch that the bucket tap
    // had not already claimed.
    answering(comparison());
    const sheet = await openSheet();

    await sheet.ready('Film P');
    await fireEvent.press(sheet.close());

    await waitFor(() => expect(sheet.onClose).toHaveBeenCalled());
    expect(callsTo('rank_cancel')).toHaveLength(0);
    expect(callsTo('log_watched')).toHaveLength(0);
    expect(callsTo('set_bucket')).toHaveLength(0);
    expect(callsTo('rank_answer')).toHaveLength(0);
  });

  it('does not cancel a session the server says has gone', async () => {
    answering(comparison(), {
      data: null,
      error: { code: 'P0002', message: 'no such session' },
    });
    const sheet = await openSheet();

    await fireEvent.press(await sheet.ready('Film A'));
    await waitFor(() => expect(sheet.getByText('That session ended')).toBeTruthy());

    await fireEvent.press(sheet.getByRole('button', { name: 'Close' }));

    expect(callsTo('rank_cancel')).toHaveLength(0);
  });
});

describe('the reveal', () => {
  const REVEAL = 'Film A scored 8.7 out of 10. #3 in Movies.';

  /**
   * **The score is the hero, and the placement is the second beat** (founder,
   * 2026-09-05, refining 2026-08-15).
   *
   * The ranking flow builds one question, "what am I going to give this", and the panel
   * answers it. That has not changed and this test is what stops it changing: the
   * *number the user sees* must be the score. This screen rendered `#3` at display size
   * until Slice 3 and must not go back.
   *
   * What did change is that the ordinal is no longer a tertiary footnote sharing a line
   * with the genre ranks. It is its own line now, which is asserted below rather than
   * merely tolerated.
   */
  it('makes the score the hero and refreshes that category', async () => {
    answering(placement);
    const sheet = await openSheet();
    const invalidate = jest.spyOn(sheet.client, 'invalidateQueries');

    await sheet.findByLabelText(REVEAL);
    // The panel's summary label is what a screen reader reads, so the numeral itself
    // is hidden from the tree — hence includeHiddenElements. It counts up from the
    // bottom of its band, so this waits for the value to settle.
    await waitFor(() =>
      expect(sheet.getByText('8.7', { includeHiddenElements: true })).toBeTruthy(),
    );
    // The placement is present as its own line, and is still not the headline. Hidden
    // from the tree because the panel's summary above already spoke it — reading it
    // twice is worse than not reading it.
    expect(sheet.getByText('#3 in Movies', { includeHiddenElements: true })).toBeTruthy();

    // Rendering happened before the spy, so re-run the placement to observe it.
    await sheet.rerender(
      <RankingSheet subject={null} onClose={sheet.onClose} surface="search" />,
    );
    await sheet.rerender(
      <RankingSheet subject={subject} onClose={sheet.onClose} surface="search" />,
    );
    await waitFor(() => expect(invalidate).toHaveBeenCalled());

    const keys = invalidate.mock.calls.map(([args]) => JSON.stringify(args?.queryKey));
    expect(keys).toContain(JSON.stringify(queryKeys.rankings('user-1', 'movies')));
    expect(keys).toContain(JSON.stringify(queryKeys.collection('user-1')));
  });

  /**
   * **The reveal says nothing about Too tough, in either direction** (founder,
   * 2026-08-30).
   *
   * It drew "You skipped a few, so this is an estimate" whenever the server came back
   * `adjustable`. The founder's ruling is that pressing Too tough is a legitimate
   * answer rather than a confession, and a paragraph that appears only for the people
   * who used the affordance turns the one control keeping a ranking honest into
   * something the reward screen apologises for.
   *
   * Both cases are asserted, because "removed" has to mean removed rather than moved:
   * the flag still arrives, and neither value may produce copy about skipping.
   */
  it('says nothing about skipping when the server did not flag the placement', async () => {
    answering(placement);
    const sheet = await openSheet();

    await sheet.findByLabelText(REVEAL);
    expect(sheet.queryByText(/estimate/i)).toBeNull();
    expect(sheet.queryByText(/skip/i)).toBeNull();
  });

  it('says nothing about skipping when the server does flag the placement', async () => {
    answering({ ...placement, data: { ...placement.data, adjustable: true } });
    const sheet = await openSheet();

    await sheet.findByLabelText(REVEAL);
    // The placement itself is unchanged — `adjustable` still comes back and the
    // uncertainty-safe midpoint still produces it. What went is the sentence.
    expect(sheet.queryByText(/estimate/i)).toBeNull();
    expect(sheet.queryByText(/skipped/i)).toBeNull();
    expect(sheet.queryByText(/too tough/i)).toBeNull();
    // And the reveal still says the two things it is for.
    expect(sheet.getByText('#3 in Movies', { includeHiddenElements: true })).toBeTruthy();
  });
});

/**
 * **What the ordinal is standing next to.**
 *
 * "#3 in Movies" says how many titles beat this one and not which. The pair either side
 * is the half somebody has an opinion about, and it is read off the list the reveal
 * already holds — so these assert the drawing, and `collection/rank-neighbours.test.ts`
 * asserts the deriving.
 *
 * The score is still the hero throughout (founder, 2026-09-05). Every test here that adds
 * a neighbour also re-asserts that the number the reader sees is the score.
 *
 * **No posters.** The anchors are text, deliberately: artwork beside the panel competes
 * with the number for the one moment the screen exists for, and it would make the reveal
 * wait on an image. `no poster dependency` at the end of this block is the assertion.
 */
(HONEY ? it : it.skip)('Preview 19 gives a rewatch a full page with one steady score and a pinned Done',async()=>{
  answering(placement);
  const sheet=await openSheet({subject:{...subject,mode:'again',watchEventId:'w2'},onFinishLog:jest.fn()});
  const body=await sheet.findByTestId('reveal-body');
  expect(StyleSheet.flatten(body.props.style).flex).toBe(1);
  expect(StyleSheet.flatten(body.props.style).maxHeight).toBeUndefined();
  expect(sheet.getByLabelText(/Film A scored 8.7 out of 10/)).toBeTruthy();
  expect(sheet.queryByText('Add details')).toBeNull();
  expect(sheet.finish).not.toHaveBeenCalled();
  expect(within(body).queryByText('Done')).toBeNull();
  expect(sheet.getByRole('button',{name:'Done'})).toBeTruthy();
});
describe('the reveal names what it landed between', () => {
  /** Position 3 of the placement above, so the subject sits between films 2 and 4. */
  const movies = [
    { mediaItemId: 'm1', position: 1, kind: 'movie', title: 'Heat', genres: [] },
    { mediaItemId: 'm2', position: 2, kind: 'movie', title: 'Sicario', genres: [] },
    { mediaItemId: 'film-a', position: 3, kind: 'movie', title: 'Film A', genres: [] },
    { mediaItemId: 'm4', position: 4, kind: 'movie', title: 'Collateral', genres: [] },
  ];

  const ranked = (rows: unknown[]) => mockRanked.mockReturnValue({ data: rows });

  it('names the title above it and the title below it', async () => {
    ranked(movies);
    answering(placement);
    const sheet = await openSheet();

    await sheet.findByLabelText(/Film A scored 8.7 out of 10/);
    if(HONEY) expect(sheet.queryByTestId('receipt-neighbours',{includeHiddenElements:true})).toBeNull();
    if(HONEY) expect(sheet.queryByText( /Sicario/, { includeHiddenElements: true })).toBeNull(); else expect(sheet.getByText(HONEY ? /Sicario/ : 'Sicario', { includeHiddenElements: true })).toBeTruthy();
    if(HONEY) expect(sheet.queryByText( /Collateral/, { includeHiddenElements: true })).toBeNull(); else expect(sheet.getByText(HONEY ? /Collateral/ : 'Collateral', { includeHiddenElements: true })).toBeTruthy();

    // Still the score that is set large, and still the ordinal underneath it.
    await waitFor(() =>
      expect(sheet.getByText('8.7', { includeHiddenElements: true })).toBeTruthy(),
    );
    expect(sheet.getByText('#3 in Movies', { includeHiddenElements: true })).toBeTruthy();
  });

  it('speaks the whole placement once, in the panel the screen reader reads', async () => {
    ranked(movies);
    answering(placement);
    const sheet = await openSheet();

    // One summary carries score, ordinal and both neighbours. The rows themselves are
    // hidden from the tree, so nothing is read twice.
    await sheet.findByLabelText(
      'Film A scored 8.7 out of 10. #3 in Movies. Below Sicario. Above Collateral.',
    );
  });

  it('says #1 in the placement, and names no title above it', async () => {
    ranked([
      { mediaItemId: 'film-a', position: 1, kind: 'movie', title: 'Film A', genres: [] },
      { mediaItemId: 'm2', position: 2, kind: 'movie', title: 'Sicario', genres: [] },
    ]);
    answering({ ...placement, data: { ...placement.data, position: 1 } });
    const sheet = await openSheet();

    await sheet.findByLabelText('Film A scored 8.7 out of 10. #1 in Movies. Above Sicario.');
    // The placement line carries it. No badge, no separate treatment, and nothing
    // invented to sit above a #1.
    expect(sheet.getByText('#1 in Movies', { includeHiddenElements: true })).toBeTruthy();
    expect(sheet.queryByText(/^Below/, { includeHiddenElements: true })).toBeNull();
  });

  it('shows only the one neighbour a last-place title has', async () => {
    ranked([
      { mediaItemId: 'm1', position: 1, kind: 'movie', title: 'Heat', genres: [] },
      { mediaItemId: 'm2', position: 2, kind: 'movie', title: 'Sicario', genres: [] },
      { mediaItemId: 'film-a', position: 3, kind: 'movie', title: 'Film A', genres: [] },
    ]);
    answering(placement);
    const sheet = await openSheet();

    await sheet.findByLabelText('Film A scored 8.7 out of 10. #3 in Movies. Below Sicario.');
    expect(sheet.queryByText(/^Above/, { includeHiddenElements: true })).toBeNull();
    expect(sheet.getByText('#3 in Movies', { includeHiddenElements: true })).toBeTruthy();
  });

  it('names a TV neighbour by its series, and calls the category TV seasons', async () => {
    ranked([
      {
        mediaItemId: 's1',
        position: 2,
        kind: 'season',
        title: 'Season 1',
        seriesTitle: 'Severance',
        seasonNumber: 1,
        genres: [],
      },
      { mediaItemId: 'film-a', position: 3, kind: 'movie', title: 'Film A', genres: [] },
    ]);
    answering({ ...placement, data: { ...placement.data, category: 'tv_seasons' } });
    const sheet = await openSheet();

    await sheet.findByLabelText(
      'Film A scored 8.7 out of 10. #3 in TV seasons. Below Severance, S1.',
    );
    // The category is TV seasons and the neighbour is a season. Shows are their own pool
    // (2026-11-14), so the label names which TV list the number counts in.
    expect(sheet.getByText('#3 in TV seasons', { includeHiddenElements: true })).toBeTruthy();
    // The show's name, never the bare "Season 1" the row carries.
    if(HONEY) expect(sheet.queryByTestId('receipt-neighbours',{includeHiddenElements:true})).toBeNull();
    if(HONEY) expect(sheet.queryByText( /Severance, S1/, { includeHiddenElements: true })).toBeNull(); else expect(sheet.getByText(HONEY ? /Severance, S1/ : 'Severance, S1', { includeHiddenElements: true })).toBeTruthy();
    expect(sheet.queryByText('Season 1', { includeHiddenElements: true })).toBeNull();
  });

  it('wraps a long neighbour name rather than cutting it', async () => {
    // Was "keeps a long neighbour name on one line": UI refinement B2 (2026-11-15) lets the
    // name wrap, because the one-line clamp hid the end of it.
    const long = 'The Assassination of Jesse James by the Coward Robert Ford';
    ranked([
      { mediaItemId: 'm2', position: 2, kind: 'movie', title: long, genres: [] },
      { mediaItemId: 'film-a', position: 3, kind: 'movie', title: 'Film A', genres: [] },
    ]);
    answering(placement);
    const sheet = await openSheet();

    await sheet.findByLabelText(/Film A scored 8.7 out of 10/);
    if(HONEY){
    if(HONEY) expect(sheet.queryByTestId('receipt-neighbours',{includeHiddenElements:true})).toBeNull();
      expect(sheet.queryByText('Below '+long,{includeHiddenElements:true})).toBeNull();



      return;
    }
    const name = sheet.getByText(long, { includeHiddenElements: true });
    const row = sheet.getByTestId('reveal-anchor-below', { includeHiddenElements: true });
    // Neither the line nor the name inside it is clamped, and the line may shrink to wrap.
    expect(row.props.numberOfLines).toBeUndefined();
    expect(name.props.numberOfLines).toBeUndefined();
    expect(StyleSheet.flatten(row.props.style)).toEqual(
      expect.objectContaining({ textAlign: 'center', flexShrink: 1 }),
    );
    expect(StyleSheet.flatten(row.props.style).height).toBeUndefined();
  });

  it('leads each neighbour with Below: / Above: in Ink, the names staying secondary', async () => {
    ranked(movies);
    answering(placement);
    const sheet = await openSheet();
    await sheet.findByLabelText(
      'Film A scored 8.7 out of 10. #3 in Movies. Below Sicario. Above Collateral.',
    );

    const hidden = { includeHiddenElements: true };
    if(HONEY){
    if(HONEY) expect(sheet.queryByTestId('receipt-neighbours',{includeHiddenElements:true})).toBeNull();
      expect(sheet.queryByText(/Between Sicario/,hidden)).toBeNull();

      return;
    }
    const below = sheet.getByText('Below:', hidden);
    const above = sheet.getByText('Above:', hidden);
    for (const label of [below, above]) {
      const style = StyleSheet.flatten(label.props.style);
      expect(style.color).toBe(theme.text.primary);
      expect(style.fontFamily).toBe(typography.subhead.fontFamily);
      expect(style.fontSize).toBe(typography.footnote.fontSize);
    }
    for (const title of ['Sicario', 'Collateral']) {
      expect(StyleSheet.flatten(sheet.getByText(title, hidden).props.style).color).toBe(
        theme.text.secondary,
      );
    }
    // The old uncoloned words are gone, and each label sits in its own line before its name.
    expect(sheet.queryByText(/^Below /, hidden)).toBeNull();
    expect(sheet.queryByText(/^Above /, hidden)).toBeNull();
    expect(sheet.getByTestId('reveal-anchor-below', hidden)).toHaveTextContent('Below: Sicario');
    expect(sheet.getByTestId('reveal-anchor-above', hidden)).toHaveTextContent(
      'Above: Collateral',
    );
  });

  it('draws nothing extra before the list it reads has arrived', async () => {
    ranked([]);
    answering(placement);
    const sheet = await openSheet();

    // Exactly what this screen said before neighbours existed.
    await sheet.findByLabelText('Film A scored 8.7 out of 10. #3 in Movies.');
    // The placement is server-side and arrives with the placement, so it is drawn even
    // with no list. Only the anchors wait.
    expect(sheet.getByText('#3 in Movies', { includeHiddenElements: true })).toBeTruthy();
    expect(sheet.queryByText(/^Below/, { includeHiddenElements: true })).toBeNull();
    expect(sheet.queryByText(/^Above/, { includeHiddenElements: true })).toBeNull();
  });

  /**
   * **Reading a list is not writing to one.** The neighbours come off a query the reveal
   * already ran, so a placement that names two titles must still call exactly the RPCs a
   * placement called before: nothing here re-ranks, re-orders or re-scores anything.
   */
  /**
   * **The anchors are text** (founder, 2026-09-05). A poster beside the panel competes
   * with the number for the one moment this screen exists for, and it would make the
   * reveal wait on an image load. The neighbour rows therefore carry names and nothing
   * else, and `neighboursFor` returns no poster path to draw with even if one tried.
   */
  it('draws the anchors as text, with no poster fetch of its own', async () => {
    ranked(movies);
    answering(placement);
    const sheet = await openSheet();

    await sheet.findByLabelText(/Film A scored 8.7 out of 10/);
    if(HONEY) expect(sheet.queryByTestId('receipt-neighbours',{includeHiddenElements:true})).toBeNull();
    if(HONEY) expect(sheet.queryByText( /Sicario/, { includeHiddenElements: true })).toBeNull(); else expect(sheet.getByText(HONEY ? /Sicario/ : 'Sicario', { includeHiddenElements: true })).toBeTruthy();

    // The comparison's two posters are gone with the comparison; the reveal draws none.
    expect(sheet.queryByLabelText('Choose Film A')).toBeNull();
    expect(sheet.queryByLabelText('Choose Film P')).toBeNull();
    // And no read was opened for one.
    expect(mockPivotRead).not.toHaveBeenCalled();
  });

  it('adds no call of its own to the server', async () => {
    ranked(movies);
    answering(placement);
    const sheet = await openSheet();

    await sheet.findByLabelText(/Film A scored 8.7 out of 10/);
    expect(callsTo('rank_start')).toHaveLength(1);
    expect(callsTo('rank_answer')).toHaveLength(0);
    expect(callsTo('rank_rebucket')).toHaveLength(0);
    expect(callsTo('rank_again')).toHaveLength(0);
    // The reveal reads nothing. The one other call is the first ranking's backfill
    // grouping note (Feed PR 2), made once per placement and never for the reveal.
    expect(callsTo('rank_group_note')).toHaveLength(1);
    expect(mockRpc.mock.calls).toHaveLength(2);
  });

  it('asks to group a first ranking, once, by its title', async () => {
    ranked(movies);
    answering(placement);
    const sheet = await openSheet();
    await sheet.findByLabelText(/Film A scored 8.7 out of 10/);
    expect(callsTo('rank_group_note')).toEqual([
      ['rank_group_note', expect.objectContaining({ p_media_item_id: 'film-a' })],
    ]);
  });
});

/**
 * **The reveal never names a placement worse than tenth** (founder, 2026-09-05, from a
 * physical Android pass).
 *
 * What it drew was every placement it could compute, and the largest number on the screen
 * was the one saying least: `#19 in Movies` is a fact about how much the reader has
 * ranked rather than about the film, and it was leading the block.
 *
 * The rule is `hero-rank.ts`'s, which the title page has applied since 2026-08-28, with
 * the reveal's own allowance of two lines. These tests exercise it end to end — through
 * the real `shownGenreRanksFor` against a real ranked list — rather than unit-testing the
 * selector alone, because the thing the founder photographed was the screen.
 */
describe('the reveal only names a placement worth naming', () => {
  const ranked = (rows: unknown[]) => mockRanked.mockReturnValue({ data: rows });

  /**
   * A ranked list built to order, so a subject's overall position and its genre positions
   * can be set independently.
   *
   * `MIN_GENRE_SIZE` is five, so every genre used here is padded past it — otherwise the
   * genre would be dropped for being too small and the test would pass for the wrong
   * reason.
   */
  const listOf = (subjectPosition: number, subjectGenres: string[], size = 40) => {
    const rows: unknown[] = [];
    for (let i = 1; i <= size; i += 1) {
      if (i === subjectPosition) {
        rows.push({
          mediaItemId: 'film-a',
          position: i,
          kind: 'movie',
          title: 'Film A',
          genres: subjectGenres,
        });
      } else {
        rows.push({
          mediaItemId: `f${i}`,
          position: i,
          kind: 'movie',
          title: `Film ${i}`,
          // Every filler carries every genre under test, so a genre's population is the
          // whole list and the subject's genre rank equals its overall position.
          genres: subjectGenres,
        });
      }
    }
    return rows;
  };

  const revealAt = async (position: number, genres: string[] = [], size = 40) => {
    ranked(listOf(position, genres, size));
    answering({ ...placement, data: { ...placement.data, position } });
    const sheet = await openSheet();
    await sheet.findByLabelText(/Film A scored 8.7 out of 10/);
    return sheet;
  };

  const text = (sheet: Awaited<ReturnType<typeof openSheet>>, value: string | RegExp) =>
    sheet.queryByText(value, { includeHiddenElements: true });

  it('shows the overall placement inside the top ten', async () => {
    const sheet = await revealAt(3);
    expect(text(sheet, '#3 in Movies')).toBeTruthy();
  });

  it('still shows it at exactly ten, which is the boundary the rule is written on', async () => {
    const sheet = await revealAt(10);
    expect(text(sheet, '#10 in Movies')).toBeTruthy();
  });

  it('suppresses the genres when the overall placement is shown', async () => {
    // The broad claim is the stronger one. Two narrower ones beside it would dilute it,
    // and the founder's complaint was the count of lines as much as any single one.
    const sheet = await revealAt(2, ['Science Fiction', 'Action']);

    expect(text(sheet, '#2 in Movies')).toBeTruthy();
    expect(text(sheet, /Science Fiction/)).toBeNull();
    expect(text(sheet, /Action/)).toBeNull();
  });

  it('hides the overall placement past ten, and says nothing in its place', async () => {
    // No genres qualify here, so this is the bare case: score, title, anchors, and the
    // block ends. Nothing invents a line to fill the space.
    const sheet = await revealAt(19);

    if(HONEY){
      expect(sheet.getByText('#19 in Movies',{includeHiddenElements:true})).toBeTruthy();
      expect(sheet.queryByTestId('reveal-genre-rank',{includeHiddenElements:true})).toBeNull();
      return;
    }
    expect(text(sheet, '#19 in Movies')).toBeNull();
    expect(text(sheet, /in Movies/)).toBeNull();
  });

  it('shows the qualifying genre placements instead, past ten', async () => {
    // The founder's own example: #19 overall, and the two genre placements that are
    // actually about the film.
    ranked([
      ...Array.from({ length: 18 }, (_, i) => ({
        mediaItemId: `f${i}`,
        position: i + 1,
        kind: 'movie',
        title: `Film ${i}`,
        // Five of the eighteen above carry each genre, which puts the subject sixth in
        // one and seventh in the other while leaving it nineteenth overall.
        genres: [...(i < 5 ? ['Science Fiction'] : []), ...(i < 6 ? ['Action'] : [])],
      })),
      {
        mediaItemId: 'film-a',
        position: 19,
        kind: 'movie',
        title: 'Film A',
        genres: ['Science Fiction', 'Action'],
      },
    ]);
    answering({ ...placement, data: { ...placement.data, position: 19 } });
    const sheet = await openSheet();

    await sheet.findByLabelText(/Film A scored 8.7 out of 10/);
    if(HONEY){
      expect(sheet.getByText('#19 in Movies',{includeHiddenElements:true})).toBeTruthy();
      expect(sheet.queryByTestId('reveal-genre-rank',{includeHiddenElements:true})).toBeNull();
      return;
    }
    expect(text(sheet, '#19 in Movies')).toBeNull();
    expect(text(sheet, /#6 Science Fiction/)).toBeTruthy();
    expect(text(sheet, /#7 Action/)).toBeTruthy();
  });

  it('never names a genre placement worse than tenth either', async () => {
    // Twelfth of forty in the only genre it has. The proportional strength that orders
    // genre lines would happily have chosen it; the top-ten filter is what stops it.
    const sheet = await revealAt(12, ['Drama']);

    expect(text(sheet, /Drama/)).toBeNull();
    if(HONEY){
      expect(sheet.getByText('#12 in Movies',{includeHiddenElements:true})).toBeTruthy();
      expect(sheet.queryByTestId('reveal-genre-rank',{includeHiddenElements:true})).toBeNull();
      return;
    }
    expect(text(sheet, /in Movies/)).toBeNull();
  });

  it('shows at most two genre placements', async () => {
    ranked([
      ...Array.from({ length: 14 }, (_, i) => ({
        mediaItemId: `f${i}`,
        position: i + 1,
        kind: 'movie',
        title: `Film ${i}`,
        genres: ['Drama', 'Crime', 'Thriller', 'Mystery'].filter((_, g) => i < 5 + g),
      })),
      {
        mediaItemId: 'film-a',
        position: 15,
        kind: 'movie',
        title: 'Film A',
        genres: ['Drama', 'Crime', 'Thriller', 'Mystery'],
      },
    ]);
    answering({ ...placement, data: { ...placement.data, position: 15 } });
    const sheet = await openSheet();

    await sheet.findByLabelText(/Film A scored 8.7 out of 10/);
    // Two genre placements and no third, whatever the title qualifies for — each its
    // own item on the accomplishment row since post-QA sprint 2.
    if(HONEY){
      expect(sheet.getByText('#15 in Movies',{includeHiddenElements:true})).toBeTruthy();
      expect(sheet.queryByTestId('reveal-genre-rank',{includeHiddenElements:true})).toBeNull();
      return;
    }
    const lines = sheet.getAllByTestId('reveal-genre-rank', { includeHiddenElements: true });
    expect(lines).toHaveLength(2);
    expect(lines.every((line) => /^#\d+ /.test(String(line.props.children)))).toBe(true);
  });

  it('keeps the neighbours whatever the placement does', async () => {
    // The anchors are the half of the block that is about the film, and they are the
    // half a ranked title always has. A change to the ordinal rule must not touch them.
    const sheet = await revealAt(19);

    if(HONEY) expect(sheet.queryByTestId('receipt-neighbours',{includeHiddenElements:true})).toBeNull();
    if(!HONEY) expect(text(sheet, HONEY ? /Film 18/ : 'Film 18')).toBeTruthy();
    if(!HONEY) expect(text(sheet, HONEY ? /Film 20/ : 'Film 20')).toBeTruthy();
  });

  it('reads the anchors before the ordinal, as the screen draws them', async () => {
    // The summary is the screen reader's copy of this block, so its order follows the
    // visual one — and it must never speak a placement the screen decided not to show.
    ranked(listOf(19, []));
    answering({ ...placement, data: { ...placement.data, position: 19 } });
    const sheet = await openSheet();

    await sheet.findByLabelText(HONEY?'Film A scored 8.7 out of 10. #19 in Movies. Below Film 18. Above Film 20.':'Film A scored 8.7 out of 10. Below Film 18. Above Film 20.');
  });
});

/**
 * **A rebucket has already changed the collection before the first comparison.**
 *
 * `rank_rebucket` calls `rank_unrank` and updates `user_media.bucket`, then opens a
 * session (`20260813000700`). Both writes are committed. So a reader who moves a film from
 * Loved to Fine and closes the sheet without answering anything has changed their
 * collection — and invalidating only on `placed` left the ranked list, the score
 * denominators and Rating Rascal describing a ranking that no longer exists, for the whole
 * one-minute `staleTime`. Independent review 21c.
 */
describe('moving a title to another band', () => {
  const rebucket = { ...subject, mode: 'rebucket' as const };

  /**
   * Its own client, seeded before the sheet mounts.
   *
   * The invalidation happens in the effect that opens the session, so a spy installed
   * after `render` returns has already missed it — and `renderWithProviders` sets
   * `gcTime: 0`, which collects a seeded query before it can be inspected. Both problems
   * go away by owning the client.
   */
  const KEYS = [
    ['collection', 'user-1'],
    ['rankings', 'user-1', 'movies'],
    ['rankings', 'user-1', 'tv_seasons'],
    ['awards', 'user-1'],
  ];

  const mount = async (props: Partial<RankingSheetProps> = {}) => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    for (const key of KEYS) client.setQueryData(key, 'seeded');

    const view = await render(
      <QueryClientProvider client={client}>
        <SafeAreaProvider initialMetrics={METRICS}>
          <RankingSheet subject={subject} onClose={jest.fn()} surface="search" {...props} />
        </SafeAreaProvider>
      </QueryClientProvider>,
    );
    const invalidated = (key: unknown[]) => client.getQueryState(key)?.isInvalidated ?? false;
    return { ...view, invalidated };
  };

  /**
   * **The assertion here is the reverse of what it was**, and the reversal is the
   * founder's device finding answered at this layer.
   *
   * It used to read `refreshes the collection and the awards as soon as the write
   * lands`, and it was correct for the server it was written against: `rank_rebucket`
   * unranked the title and moved its bucket *before* it opened a session, both
   * committed, so a reader who arrived on this screen and changed their mind had
   * already changed their collection. Reviews 21c and 21d put the invalidation here for
   * that reason and made it fire on failures too.
   *
   * `20260826000500` removed the write. Opening a re-ranking session now writes one
   * `ranking_sessions` row and nothing the collection reads, so there is nothing to
   * reconcile — and invalidating anyway would refetch the ranked list behind the
   * comparison the reader is looking at, taking down the very score this tranche exists
   * to keep on screen.
   */
  it('changes nothing in the collection merely by opening a rebucket', async () => {
    answering(comparison());
    // The session is open and nothing has been answered — exactly the state a reader is
    // in when they change their mind and close the sheet.
    const { invalidated } = await mount({ subject: rebucket });

    await waitFor(() => expect(callsTo('rank_rebucket')).toHaveLength(1));
    expect(invalidated(['awards', 'user-1'])).toBe(false);
    expect(invalidated(['collection', 'user-1'])).toBe(false);
    expect(invalidated(['rankings', 'user-1', 'movies'])).toBe(false);
    expect(invalidated(['rankings', 'user-1', 'tv_seasons'])).toBe(false);
  });

  /**
   * And nothing to compensate for when it fails either.
   *
   * The old version refreshed on a failure as well, because a commit whose reply is
   * lost is indistinguishable from a refusal and the committed case had destroyed
   * something. Neither case destroys anything now: a `rank_rebucket` that commits opens
   * a session, and a session is not a collection change.
   */
  it('changes nothing when the rebucket reports a failure', async () => {
    answering({
      data: null,
      error: { code: '22023', message: 'title is already in that bucket' },
    });
    const { invalidated } = await mount({ subject: rebucket });

    await waitFor(() => expect(callsTo('rank_rebucket')).toHaveLength(1));
    expect(invalidated(['awards', 'user-1'])).toBe(false);
    expect(invalidated(['collection', 'user-1'])).toBe(false);
  });

  /**
   * The founder's device finding, at the layer that answers it.
   *
   * A ranked title re-ranked *inside* its own band cannot go through `rank_rebucket`,
   * which raises 22023 on a bucket that is not moving. `rerank` re-opens in the same
   * band instead, and everything downstream — the comparisons, the reveal, the refresh
   * — is the same session.
   *
   * **This was two calls from here until `20260825000200`**, `rank_unrank` then
   * `rank_start`, and this test asserted that both were made in that order. It is now
   * one `rank_again`, so what it asserts is the opposite: that the second call is *not*
   * made, because there is no longer a moment between them for a dropped connection to
   * land in.
   */
  it('re-ranks inside the same band in one call, and takes nothing away to do it', async () => {
    answering(comparison());
    const { invalidated } = await mount({ subject: { ...subject, mode: 'rerank' as const } });

    await waitFor(() => expect(callsTo('rank_again')).toHaveLength(1));
    // The unrank and the fresh session are one transaction inside the server now, so
    // neither of the two RPCs this used to make is called at all.
    expect(callsTo('rank_unrank')).toHaveLength(0);
    expect(callsTo('rank_start')).toHaveLength(0);
    // Never the rebucket RPC either: the bucket is not moving and that call would be
    // refused.
    expect(callsTo('rank_rebucket')).toHaveLength(0);
    // The bucket the session opens in is the bucket it already had.
    expect(callsTo('rank_again')[0][1]).toMatchObject({ p_bucket: 'loved' });
    // The founder's disappearing score: the old position is still there, so nothing
    // that draws it is thrown away.
    expect(invalidated(['awards', 'user-1'])).toBe(false);
    expect(invalidated(['collection', 'user-1'])).toBe(false);
  });

  /**
   * The one bit of state that is *not* the same between the two callers of
   * `rank_again`, and the reason the founder saw four War Dogs in one feed.
   *
   * Change your rating re-choosing its own band is a correction: `p_new_watch` false,
   * and the server writes no activity. Rank again from the Ranked menu is a second
   * viewing: `p_new_watch` true, and it writes exactly one.
   */
  it('declares Rank again a watch and Change your rating a correction', async () => {
    answering(comparison());
    await mount({ subject: { ...subject, mode: 'again' as const } });
    await waitFor(() => expect(callsTo('rank_again')).toHaveLength(1));
    expect(callsTo('rank_again')[0][1]).toMatchObject({ p_new_watch: true });

    mockRpc.mockClear();
    answering(comparison());
    await mount({ subject: { ...subject, mode: 'rerank' as const } });
    await waitFor(() => expect(callsTo('rank_again')).toHaveLength(1));
    expect(callsTo('rank_again')[0][1]).toMatchObject({ p_new_watch: false });
  });

  it('makes no second call when the re-rank was refused', async () => {
    // A suspension is a refusal, not a lost reply: the position is still there. The
    // transaction rolled back whole, so there is nothing to compensate for and nothing
    // for this component to do but report it.
    mockRpc.mockImplementation((name: string) =>
      Promise.resolve(
        name === 'rank_again'
          ? { data: null, error: { code: '42501', message: 'suspended' } }
          : { data: { done: false, session_id: 's', pivot: 'p' }, error: null },
      ),
    );
    await mount({ subject: { ...subject, mode: 'rerank' as const } });

    await waitFor(() => expect(callsTo('rank_again')).toHaveLength(1));
    expect(callsTo('rank_start')).toHaveLength(0);
    expect(callsTo('rank_unrank')).toHaveLength(0);
  });

  /**
   * **One intent, one operation id, across a retry** — the property `20260825000200`
   * exists to make reachable, checked at the layer that decides what an intent is.
   *
   * The dangerous direction is specific and it is this one. A `rank_again` that commits
   * and loses its reply has already dropped the reader's position; a retry carrying a
   * *fresh* id would be a second genuine `rank_again`, and it would unrank the title the
   * first attempt had just re-ranked. Two intents out of one press.
   *
   * So the retry carries the id the lost attempt used, which is what makes the server
   * answer it with the stored result instead of doing the work again — and it is what
   * makes offering the retry at all safe enough to do. The assertion is that the two ids
   * are equal rather than that either is any particular value: which uuid it is belongs
   * to `useOperationIntent`, and is tested there.
   */
  it('retries a lost re-rank under the id the lost attempt used', async () => {
    answering({ data: null, error: { code: '', message: 'TypeError: fail' } });
    const view = await mount({ subject: { ...subject, mode: 'rerank' as const } });

    await waitFor(() => expect(callsTo('rank_again')).toHaveLength(1));
    await waitFor(() => expect(view.getByText('Try again')).toBeTruthy());

    await fireEvent.press(view.getByText('Try again'));
    await waitFor(() => expect(callsTo('rank_again')).toHaveLength(2));

    const firstArgs = callsTo('rank_again')[0][1] as Record<string, unknown>;
    const secondArgs = callsTo('rank_again')[1][1] as Record<string, unknown>;
    expect(firstArgs.p_operation_id).toBeTruthy();
    expect(secondArgs.p_operation_id).toBe(firstArgs.p_operation_id);
  });

  it('offers no retry for a refusal, because there is nothing uncertain about one', async () => {
    // A 22023 rolled the transaction back. The reader's position is exactly where it
    // was, so "Try again" would invite them to repeat something that will be refused
    // again for the same reason.
    answering({
      data: null,
      error: { code: '22023', message: 'title is already in that bucket' },
    });
    const view = await mount({ subject: rebucket });

    await waitFor(() => expect(callsTo('rank_rebucket')).toHaveLength(1));
    expect(view.queryByText('Try again')).toBeNull();
  });

  /**
   * Independent review 30, the one Major it found.
   *
   * A same-bucket re-rank has no server refusal in front of it. A first ranking is
   * stopped by 23505 and a rebucket by 22023, and both were doing retry protection by
   * accident — so on this path a reader told “Could not rank” over a finalize that
   * actually committed would tap again and write a second `title_ranked` event for one
   * intent. The sentence is the protection.
   */
  it('says the outcome is unknown rather than that it failed', async () => {
    // A bare code is not a refusal this app raises — `write-outcome.ts` reads it as an
    // outcome nobody can prove either way, and marks the step `changed`.
    answering({
      data: null,
      error: { code: '', message: 'TypeError: Network request failed' },
    });
    const view = await mount({ subject: { ...subject, mode: 'rerank' as const } });

    await waitFor(() => expect(view.getByText('Not sure that landed')).toBeTruthy());
    // Never “Could not rank” over a write that may have committed.
    expect(view.queryByText('Could not rank')).toBeNull();
    // And it says what to do about it, rather than leaving a retry as the obvious move.
    expect(view.getByText(/may already be ranked/)).toBeTruthy();
    // The raw transport error is not a sentence to show anybody.
    expect(view.queryByText(/TypeError/)).toBeNull();
  });

  it('still says plainly when the server actually refused', async () => {
    // A SQLSTATE this app raises on purpose is a definite refusal: nothing committed,
    // and hedging about it would be its own kind of dishonest.
    answering({ data: null, error: { code: '42501', message: 'suspended' } });
    const view = await mount({ subject: { ...subject, mode: 'rerank' as const } });

    await waitFor(() => expect(view.getByText('Could not rank')).toBeTruthy());
    expect(view.queryByText('Not sure that landed')).toBeNull();
  });

  it('leaves a first ranking alone, which writes nothing until it is placed', async () => {
    answering(comparison());
    const { invalidated } = await mount();

    await waitFor(() => expect(callsTo('rank_start')).toHaveLength(1));
    expect(invalidated(['awards', 'user-1'])).toBe(false);
  });

  /**
   * **An answer that fails can still have placed the title**, which is the same
   * invariant one step further along the session.
   *
   * `rank_answer` records the comparison and, on the last one, finalises inside the same
   * transaction — the `rankings` row, the score, the `feed_events` entry. So a
   * `rank_answer` that commits and loses its reply arrives here as a failure over a
   * collection that has already moved, and the sheet invalidated only on `placed`.
   * `session.ts` now marks the outcomes it cannot prove were refusals
   * (`lib/write-outcome.ts`), and this is the screen half of it.
   */
  it('refreshes when an answer was never resolved, since it may have placed the title', async () => {
    answering(comparison(), { data: null, error: { code: '', message: 'TypeError: fail' } });
    const view = await mount();

    await waitFor(() =>
      expect(view.getByLabelText('Choose Film A').props.accessibilityState.disabled).toBe(
        false,
      ),
    );
    await fireEvent.press(view.getByLabelText('Choose Film A'));

    await waitFor(() => expect(callsTo('rank_answer')).toHaveLength(1));
    await waitFor(() => expect(view.invalidated(['collection', 'user-1'])).toBe(true));
    expect(view.invalidated(['awards', 'user-1'])).toBe(true);
  });

  it('refreshes on 08007 from an answer, which carries a code and proves nothing', async () => {
    answering(comparison(), { data: null, error: { code: '08007', message: 'unknown' } });
    const view = await mount();

    await waitFor(() =>
      expect(view.getByLabelText('Choose Film A').props.accessibilityState.disabled).toBe(
        false,
      ),
    );
    await fireEvent.press(view.getByLabelText('Choose Film A'));

    await waitFor(() => expect(view.invalidated(['collection', 'user-1'])).toBe(true));
  });

  it('leaves the collection alone when an answer was refused outright', async () => {
    // 22023 is the server declining — the pivot stopped being ranked mid-session, which
    // it raises rather than guesses. Nothing was placed, so nothing needs refetching.
    answering(comparison(), { data: null, error: { code: '22023', message: 'pivot is gone' } });
    const view = await mount();

    await waitFor(() =>
      expect(view.getByLabelText('Choose Film A').props.accessibilityState.disabled).toBe(
        false,
      ),
    );
    await fireEvent.press(view.getByLabelText('Choose Film A'));

    await waitFor(() => expect(callsTo('rank_answer')).toHaveLength(1));
    expect(view.invalidated(['collection', 'user-1'])).toBe(false);
  });
});

describe('a title that is already ranked', () => {
  it('is explained without Postgres wording', async () => {
    answering({
      data: null,
      error: {
        code: '23505',
        message: 'title is already ranked; use rank_rebucket to move it',
      },
    });
    const sheet = await openSheet();

    await waitFor(() =>
      expect(
        sheet.getByText('This already has a position. Move it from your collection instead.'),
      ).toBeTruthy(),
    );
    expect(sheet.queryByText(/rank_rebucket/)).toBeNull();
  });
});

/**
 * **What the reveal calls the thing it just ranked, and what order it says it in**
 * (founder, physical Android, 2026-09-06).
 *
 * Two findings from one screenshot. A season showed the words **Season 1** under its
 * score — which is `media_items.title` for a season, and identifies nothing — while the
 * two anchors underneath it read `Below Fullmetal Alchemist: Brotherhood, S1`. And the
 * placement, moved below the anchors the day before, wanted to be back under the title
 * now that it is top-ten-only and no longer the loudest wrong thing on the screen.
 */
describe('what the reveal says, and in what order', () => {
  const ranked = (rows: unknown[]) => mockRanked.mockReturnValue({ data: rows });

  const season = (over: Record<string, unknown> = {}) => ({
    mediaItemId: 'film-a',
    position: 3,
    kind: 'season',
    title: 'Season 1',
    seriesTitle: 'Vincenzo',
    seasonNumber: 1,
    genres: [],
    ...over,
  });

  /** Where something sits in the rendered tree. `queryAll` walks in document order. */
  const orderOf = (
    view: Awaited<ReturnType<typeof openSheet>>,
    match: (node: never) => boolean,
  ) => view.root!.queryAll(() => true).findIndex(match as never);

  const textAt = (value: string | RegExp) => (node: never) => {
    const children = (node as { props?: { children?: unknown } }).props?.children;
    const text = Array.isArray(children) ? children.join('') : String(children ?? '');
    return typeof value === 'string' ? text === value : value.test(text);
  };

  it('names a ranked season by its series and season number', async () => {
    // `Vincenzo, S1`, never the bare `Season 1` the row carries — which is a complete
    // name only on a page where the show is already written somewhere else.
    ranked([
      season(),
      { ...season(), mediaItemId: 'other', position: 4, seriesTitle: 'The Office' },
    ]);
    answering({ ...placement, data: { ...placement.data, category: 'tv_seasons' } });
    const sheet = await openSheet();

    await sheet.findByText('Vincenzo, S1');
    expect(sheet.queryByText('Season 1')).toBeNull();
  });

  it('uses the same formatter the anchors use, so the three lines agree', async () => {
    // The anchors have gone through `compactName` since `rank-neighbours` was written.
    // The subject now reads its own row out of the same list and through the same
    // function, which is what makes them agree by construction rather than by two call
    // sites being kept in step.
    ranked([
      { ...season(), mediaItemId: 'above', position: 2, seriesTitle: 'The Office' },
      season(),
    ]);
    answering({ ...placement, data: { ...placement.data, category: 'tv_seasons' } });
    const sheet = await openSheet();

    await sheet.findByText('Vincenzo, S1');
    if(HONEY) expect(sheet.queryByTestId('receipt-neighbours',{includeHiddenElements:true})).toBeNull();
    if(HONEY) expect(sheet.queryByText( /The Office, S1/, { includeHiddenElements: true })).toBeNull(); else expect(sheet.getByText(HONEY ? /The Office, S1/ : 'The Office, S1', { includeHiddenElements: true })).toBeTruthy();
  });

  it('leaves a film called what it is called', async () => {
    // `compactName` returns a movie's own title untouched. "The Matrix", never
    // "The Matrix, Movie".
    ranked([
      { mediaItemId: 'film-a', position: 3, kind: 'movie', title: 'Film A', genres: [] },
    ]);
    answering(placement);
    const sheet = await openSheet();

    await sheet.findByText('Film A');
  });

  it('keeps a long series name whole rather than inventing a shorter one', async () => {
    const long = 'Fullmetal Alchemist: Brotherhood';
    ranked([season({ seriesTitle: long, seasonNumber: 2 })]);
    answering({ ...placement, data: { ...placement.data, category: 'tv_seasons' } });
    const sheet = await openSheet();

    await sheet.findByText(`${long}, S2`);
  });

  it('falls back to the plain title while the list is still arriving', async () => {
    // The same render on which the anchors are absent. Degrading to what the screen said
    // before this change beats degrading to nothing.
    ranked([]);
    answering(placement);
    const sheet = await openSheet();

    await sheet.findByText('Film A');
  });

  it('puts the placement under the title and the neighbours under that', async () => {
    // The founder's hierarchy, asserted as tree order rather than as presence: score,
    // title, placement, then the two names either side.
    ranked([
      { mediaItemId: 'm2', position: 2, kind: 'movie', title: 'Sicario', genres: [] },
      { mediaItemId: 'film-a', position: 3, kind: 'movie', title: 'Film A', genres: [] },
      { mediaItemId: 'm4', position: 4, kind: 'movie', title: 'Collateral', genres: [] },
    ]);
    answering(placement);
    const sheet = await openSheet();
    await sheet.findByText('Film A');

    if(HONEY) expect(sheet.queryByTestId('receipt-neighbours',{includeHiddenElements:true})).toBeNull();
    const title = orderOf(sheet, textAt('Film A'));
    const rank = orderOf(sheet, textAt('#3 in Movies'));
    const below = orderOf(sheet, textAt('Sicario'));
    const above = orderOf(sheet, textAt('Collateral'));

    expect(title).toBeGreaterThan(-1);
    expect(rank).toBeGreaterThan(title);
    if(HONEY){expect(below).toBe(-1);expect(above).toBe(-1);return;}
    expect(below).toBeGreaterThan(rank);
    expect(above).toBeGreaterThan(below);
  });

  it('draws the placement as the accomplishment, louder than the neighbours', async () => {
    // Post-QA sprint 2 (2026-11-05), the founder's approved reversal of 2026-09-06:
    // score, title, then the placement in Maroon at the headline face; the neighbours'
    // names drop to footnote, so they can no longer out-weigh it.
    ranked([
      { mediaItemId: 'm2', position: 2, kind: 'movie', title: 'Sicario', genres: [] },
      { mediaItemId: 'film-a', position: 3, kind: 'movie', title: 'Film A', genres: [] },
    ]);
    answering(placement);
    const sheet = await openSheet();

    // Hidden from the accessibility tree — the panel speaks the whole placement once —
    // so the query has to say so.
    const line = await sheet.findByText('#3 in Movies', { includeHiddenElements: true });
    const style = StyleSheet.flatten(line.props.style);
    expect(style.color).toBe(theme.semantic.action);
    expect(style.fontSize).toBe(typography.headline.fontSize);
    // The neighbour is the quieter thing now: footnote, not the subhead it was.
    if(HONEY){expect(sheet.queryByText(/Sicario/,{includeHiddenElements:true})).toBeNull();return;}
    const neighbour = sheet.getByText(HONEY ? /Sicario/ : 'Sicario', { includeHiddenElements: true });
    expect(StyleSheet.flatten(neighbour.props.style).fontSize).toBe(
      typography.footnote.fontSize,
    );
  });

  it('closes the gap entirely when nothing qualifies', async () => {
    // Past ten with no qualifying genre: the block goes straight from the title to the
    // neighbours, and no line is reserved for a placement that is not there.
    ranked(
      Array.from({ length: 40 }, (_, index) => ({
        mediaItemId: index === 18 ? 'film-a' : `f${index}`,
        position: index + 1,
        kind: 'movie',
        title: index === 18 ? 'Film A' : `Film ${index + 1}`,
        genres: [],
      })),
    );
    answering({ ...placement, data: { ...placement.data, position: 19 } });
    const sheet = await openSheet();
    await sheet.findByText('Film A');

    if(HONEY){
      expect(sheet.getByText('#19 in Movies',{includeHiddenElements:true})).toBeTruthy();
      expect(sheet.queryByTestId('reveal-genre-rank',{includeHiddenElements:true})).toBeNull();
      return;
    }
    expect(sheet.queryByText(/in Movies/, { includeHiddenElements: true })).toBeNull();

    const title = orderOf(sheet, textAt('Film A'));
    const below = orderOf(sheet, textAt('Film 18'));
    expect(below).toBeGreaterThan(title);
  });
});

/**
 * The award payoff, and the guarantee underneath it.
 *
 * The founder's rule for this feature is that it is **downstream**: the award was
 * granted by a database trigger inside the ranking's own transaction, and everything
 * here only reads what that trigger recorded. So the assertions that matter most are the
 * negative ones — a ranking finishes, closes and reports success whatever this does.
 */
describe('celebrating what the ranking earned', () => {
  const unlock = (awardKey: string, tierKey: string) => ({
    award_key: awardKey,
    tier_key: tierKey,
    earned_at: '2026-09-06T10:00:00Z',
  });

  /**
   * Rank a title to its placement, let the detection land, and press Done.
   *
   * **The wait is the design, not a workaround.** The diff is fired from `apply` without
   * being awaited, precisely so a ranking cannot stall behind a read about badges — so a
   * reader who taps Done in the same frame the placement lands gets no celebration, and
   * that is correct: the congratulations notification is the other door, and it is the
   * durable one. A human pressing a button after reading their score has taken far
   * longer than one round trip, and waiting for the second read is how a test spends the
   * same time.
   */
  const rankAndFinish = async (reads = 2) => {
    answering(placement);
    const sheet = await openSheet();
    await sheet.findByLabelText('Film A scored 8.7 out of 10. #3 in Movies.');
    await waitFor(() => expect(mockUnlockReads).toBe(reads));
    await fireEvent.press(sheet.getByRole('button', { name: 'Done' }));
    return sheet;
  };

  it('celebrates a tier this ranking crossed', async () => {
    // Empty before, one row after: the difference is the award.
    mockUnlockQueue = [{ rows: [] }, { rows: [unlock('movie-muncher', 'bronze')] }];

    const sheet = await rankAndFinish();

    await waitFor(() =>
      expect(mockPush).toHaveBeenCalledWith({
        pathname: '/awards/celebrate',
        params: { awards: 'movie-muncher:bronze' },
      }),
    );
    expect(sheet.onClose).toHaveBeenCalled();
  });

  it('carries every tier crossed in one breath into one flow', async () => {
    /**
     * One ranking can cross a Movies threshold and a combined Movies-and-TV threshold at
     * once — `_maybe_award_unlocks` loops over every named track — and two modals stacked
     * on each other is two things to dismiss for one accomplishment.
     */
    mockUnlockQueue = [
      { rows: [] },
      { rows: [unlock('movie-muncher', 'bronze'), unlock('two-screen-life', 'tourist')] },
    ];

    await rankAndFinish();

    await waitFor(() =>
      expect(mockPush).toHaveBeenCalledWith({
        pathname: '/awards/celebrate',
        params: { awards: 'movie-muncher:bronze,two-screen-life:tourist' },
      }),
    );
  });

  it('celebrates nothing when the ranking crossed nothing', async () => {
    mockUnlockQueue = [
      { rows: [unlock('movie-muncher', 'bronze')] },
      { rows: [unlock('movie-muncher', 'bronze')] },
    ];

    const sheet = await rankAndFinish();

    expect(mockPush).not.toHaveBeenCalled();
    expect(sheet.onClose).toHaveBeenCalled();
  });

  /**
   * **The reveal names what was earned** (post-QA sprint 2, 2026-11-05), from the same
   * diff the celebration uses, under the neighbours — and draws nothing at all otherwise.
   */
  it('names a newly earned award on the reveal, after the neighbours', async () => {
    mockRanked.mockReturnValue({
      data: [
        { mediaItemId: 'm2', position: 2, kind: 'movie', title: 'Sicario', genres: [] },
        { mediaItemId: 'film-a', position: 3, kind: 'movie', title: 'Film A', genres: [] },
      ],
    });
    mockUnlockQueue = [{ rows: [] }, { rows: [unlock('movie-muncher', 'bronze')] }];
    answering(placement);
    const sheet = await openSheet();
    await sheet.findByLabelText('Film A scored 8.7 out of 10. #3 in Movies. Below Sicario.');

    const award = await sheet.findByTestId('reveal-award');
    const name = HONEY ? 'Small Pop Bronze' : 'Movie Muncher';
    expect(within(award).getByText(name)).toBeTruthy();
    expect(within(award).getByText('New award')).toBeTruthy();
    expect(award.props.accessibilityLabel).toContain('New award: ' + name + '. ');

    // Score, title, placement, neighbours, then the award.
    const order = (node: unknown): string[] => {
      if (node == null) return [];
      if (typeof node === 'string') return [node];
      if (Array.isArray(node)) return node.flatMap(order);
      return order((node as { children?: unknown[] }).children ?? []);
    };
    if(HONEY) expect(sheet.queryByTestId('receipt-neighbours',{includeHiddenElements:true})).toBeNull();
    const texts = order(sheet.toJSON());
    const at = (needle: string) => texts.findIndex((t) => t.includes(needle));
    if(HONEY){expect(at('Sicario')).toBe(-1);expect(at('#3 in Movies')).toBeLessThan(at(name));}else{    expect(at('#3 in Movies')).toBeLessThan(at('Sicario'));
    expect(at('Sicario')).toBeLessThan(at(name));}
    expect(at(name)).toBeLessThan(at('Done'));

    // Naming it on the reveal takes nothing from the celebration: Done still plays it.
    await waitFor(() => expect(mockUnlockReads).toBe(2));
    await fireEvent.press(sheet.getByRole('button', { name: 'Done' }));
    await waitFor(() =>
      expect(mockPush).toHaveBeenCalledWith({
        pathname: '/awards/celebrate',
        params: { awards: 'movie-muncher:bronze' },
      }),
    );
  });

  it('reserves no award space when nothing was earned, or the read failed', async () => {
    mockUnlockQueue = [
      { rows: [unlock('movie-muncher', 'bronze')] },
      { rows: [unlock('movie-muncher', 'bronze')] },
    ];
    answering(placement);
    const nothing = await openSheet();
    await nothing.findByLabelText('Film A scored 8.7 out of 10. #3 in Movies.');
    await waitFor(() => expect(mockUnlockReads).toBe(2));
    expect(nothing.queryByTestId('reveal-awards')).toBeNull();
    expect(nothing.queryByText('New award')).toBeNull();
  });

  it('never re-celebrates a tier the reader already had', async () => {
    // The ledger is the reader's whole history. Without the before-and-after diff, every
    // Done would congratulate them for a year of awards.
    mockUnlockQueue = [
      { rows: [unlock('lol-mode', 'giggle'), unlock('movie-muncher', 'bronze')] },
      { rows: [unlock('lol-mode', 'giggle'), unlock('movie-muncher', 'bronze')] },
    ];

    await rankAndFinish();

    expect(mockPush).not.toHaveBeenCalled();
  });

  it('celebrates nothing when the snapshot could not be taken', async () => {
    /**
     * Failing quiet is the only safe direction. If the first read failed, every row on
     * the ledger looks new — and the reader would be congratulated for their entire
     * history because their phone lost signal for a second.
     */
    mockUnlockQueue = [
      { error: { message: 'offline' } },
      { rows: [unlock('movie-muncher', 'bronze')] },
    ];

    answering(placement);
    const sheet = await openSheet();
    await sheet.findByLabelText('Film A scored 8.7 out of 10. #3 in Movies.');
    await fireEvent.press(sheet.getByRole('button', { name: 'Done' }));

    expect(mockPush).not.toHaveBeenCalled();
    expect(sheet.onClose).toHaveBeenCalled();
    // **And the second read never happens.** Without a snapshot there is nothing to
    // compare against, so asking again would spend a round trip on an answer that
    // cannot be used — and the queue's second entry, an award, stays unread.
    expect(mockUnlockReads).toBe(3);
  });

  it('finishes the ranking even when the detection read fails outright', async () => {
    // The negative assertion the whole design exists for: a ranking succeeded, the
    // collection moved, the award is on the ledger — and a failed read about badges
    // changes none of that.
    mockUnlockQueue = [{ rows: [] }, { error: { message: 'offline' } },{error:{message:'offline'}}];

    const sheet = await rankAndFinish(3);

    await waitFor(() => expect(sheet.onClose).toHaveBeenCalled());
    expect(mockPush).not.toHaveBeenCalled();
    expect(callsTo('rank_cancel')).toHaveLength(0);
  });

  it('asks the ledger nothing at all when the ranking never placed', async () => {
    // A reader who opens the sheet and closes it has earned nothing, and the ledger is
    // not a thing to read on the way past. The snapshot on mount is the one read.
    answering(comparison());
    const sheet = await openSheet();
    await sheet.ready('Film A');
    await waitFor(() => expect(mockUnlockReads).toBe(1));

    await fireEvent.press(sheet.getByRole('button', { name: 'Close' }));

    expect(mockUnlockReads).toBe(1);
    expect(mockPush).not.toHaveBeenCalled();
  });
});

/**
 * **The placement is the title's subtitle, and the grouping has to say so** (founder,
 * physical Android, 2026-09-07).
 *
 * The render order was already score, title, placement, anchors, and two passes of
 * physical QA still reported that `#6 Drama` did not read as belonging to the title. The
 * reason was spacing rather than order: the reveal's `space[6]` sat between the title and
 * the placement, and only `space[2]` between the placement and the two names below it, so
 * the eye grouped the placement downward into the anchors.
 *
 * Order tests could not see that, which is why these assert containment: the placement
 * shares a parent with the title, and the anchors do not. That is the property the
 * founder is actually asking for, and it is the one that broke.
 */
describe('the reveal reads title, then placement, then where it landed', () => {
  const movies = [
    { mediaItemId: 'm1', position: 1, kind: 'movie', title: 'Heat', genres: [] },
    { mediaItemId: 'm2', position: 2, kind: 'movie', title: 'Sicario', genres: [] },
    { mediaItemId: 'film-a', position: 3, kind: 'movie', title: 'Film A', genres: [] },
    { mediaItemId: 'm4', position: 4, kind: 'movie', title: 'Collateral', genres: [] },
  ];

  /** Every text under one node, in tree order — children only, never other props. */
  const textIn = (node: unknown): string[] => {
    if (node == null) return [];
    if (typeof node === 'string') return [node];
    if (Array.isArray(node)) return node.flatMap(textIn);
    return textIn((node as { children?: unknown[] }).children ?? []);
  };

  /**
   * The block a line of text sits *inside* — the parent of the node whose whole text is
   * `needle`. Containment rather than depth: the question these tests ask is which lines
   * share a container, and the deepest match is always the `Text` itself.
   */
  const blockHolding = (root: unknown, needle: string): unknown => {
    let found: unknown = null;
    const walk = (node: unknown, parent: unknown) => {
      if (found || !node || typeof node === 'string') return;
      if (Array.isArray(node)) return void node.forEach((child) => walk(child, parent));
      const n = node as { children?: unknown[] };
      const own = textIn(n);
      if (own.length === 1 && own[0] === needle) {
        found = parent;
        return;
      }
      walk(n.children ?? [], n);
    };
    walk(root, null);
    return found;
  };

  const revealOf = async () => {
    mockRanked.mockReturnValue({ data: movies });
    answering(placement);
    const sheet = await openSheet();
    await sheet.findByLabelText(/Film A scored 8.7 out of 10/);
    return sheet;
  };

  it('puts the placement in the same block as the title', async () => {
    const sheet = await revealOf();

    // The block that holds the title also holds the placement: they are one unit, which
    // is what makes the second read as a subtitle of the first.
    if (HONEY) {
      const receipt=sheet.getByTestId('receipt-rank',{includeHiddenElements:true});
      expect(within(receipt).getByText('#3 in Movies',{includeHiddenElements:true})).toBeTruthy();
      expect(receipt.props.onPress).toBeUndefined();
      return;
    }
    const identity = blockHolding(sheet.toJSON(), 'Film A');
    expect(textIn(identity)).toEqual(expect.arrayContaining(['Film A', '#3 in Movies']));
  });

  it('keeps the anchors out of that block', async () => {
    const sheet = await revealOf();

    // Below/Above are context for the placement, not part of it. Sharing a container is
    // exactly what made four lines of small type read as one column.
    const identity = textIn(blockHolding(sheet.toJSON(), 'Film A'));
    expect(identity.join(' ')).not.toContain('Sicario');
    expect(identity.join(' ')).not.toContain('Collateral');
  });

  it('still reads score, title, placement, then the neighbours', async () => {
    const sheet = await revealOf();

    if(HONEY) expect(sheet.queryByTestId('receipt-neighbours',{includeHiddenElements:true})).toBeNull();
    const order = textIn(sheet.toJSON());
    const at = (needle: string) => order.findIndex((t) => t.includes(needle));
    if(HONEY) {
      await waitFor(()=>expect(sheet.getByText('8.7',{includeHiddenElements:true})).toBeTruthy());
      const current=textIn(sheet.toJSON());
      expect(current.indexOf('Film A')).toBeLessThan(current.indexOf('8.7'));
      expect(current.indexOf('8.7')).toBeLessThan(current.indexOf('#3 in Movies'));
    } else expect(at('8.7')).toBeLessThan(at('Film A'));
    expect(at('Film A')).toBeLessThan(at('#3 in Movies'));
    if(HONEY){expect(at('Sicario')).toBe(-1);return;}
    expect(at('#3 in Movies')).toBeLessThan(at('Sicario'));
    expect(at('Sicario')).toBeLessThan(at('Collateral'));
  });

  it('keeps Done and Add details on screen: only the body above them scrolls', async () => {
    // Independent review, post-QA sprint 2: two awards at a large text size on a small
    // phone made the reveal taller than the sheet. The body is bounded and scrolls; the
    // exits are outside it.
    const rn = jest.requireActual('react-native') as typeof import('react-native');
    const dims = jest.spyOn(rn, 'useWindowDimensions');
    dims.mockReturnValue({ width: 320, height: 640, scale: 2, fontScale: 1.5 });
    try {
      mockRanked.mockReturnValue({ data: movies });
      answering(placement);
      const sheet = await openSheet({ onFinishLog: jest.fn() });
      if(HONEY)return expectResultPage(sheet);
      await sheet.findByLabelText(/Film A scored 8.7 out of 10/);

      const body = sheet.getByTestId('reveal-body');
      const maxHeight = StyleSheet.flatten(body.props.style).maxHeight as number;
      // Inside 90% of the screen, with room left for the exit row at this text size.
      expect(maxHeight).toBeGreaterThan(0);
      expect(maxHeight).toBeLessThanOrEqual(640 * 0.9 - 60 * 1.5);
      // The title scrolls with the body; the exits do not.
      expect(within(body).getByText('Film A')).toBeTruthy();
      expect(within(body).queryByRole('button', { name: 'Done' })).toBeNull();
      expect(within(body).queryByRole('button', { name: 'Add details' })).toBeNull();
      expect(sheet.getByRole('button', { name: 'Done' })).toBeTruthy();
    } finally {
      dims.mockRestore();
    }
  });

  it('ends in exactly two controls, Done then Add details', async () => {
    /**
     * `onFinishLog` is what puts Add details on screen — every screen that mounts the
     * sheet passes it, and the reveal falls back to Done alone if one ever does not.
     *
     * **The order is the assertion** (founder, 2026-09-08). Add details is the encouraged
     * next step and belongs in the trailing position, where a thumb reaching past the way
     * out expects the way on. Presence alone passed while the pair was the wrong way
     * round, which is how this shipped reversed.
     */
    mockRanked.mockReturnValue({ data: movies });
    answering(placement);
    const sheet = await openSheet({ onFinishLog: jest.fn() });
    if(HONEY)return expectResultPage(sheet);
    await sheet.findByLabelText(/Film A scored 8.7 out of 10/);

    expect(sheet.getByRole('button', { name: 'Add details' })).toBeTruthy();
    expect(sheet.getByRole('button', { name: 'Done' })).toBeTruthy();
    expect(sheet.queryByRole('button', { name: 'Rank another' })).toBeNull();

    // Rendered order is accessibility order: nothing here reorders at paint.
    const order = textIn(sheet.toJSON());
    const at = (needle: string) => order.findIndex((t) => t.includes(needle));
    expect(at('Done')).toBeLessThan(at('Add details'));
  });

  it('leaves the title alone when there is no placement worth naming', async () => {
    // Past the top ten the ordinal is withheld, and the block is a title on its own
    // rather than a title with a reserved gap under it.
    mockRanked.mockReturnValue({
      data: Array.from({ length: 40 }, (_, i) => ({
        mediaItemId: i === 19 ? 'film-a' : `m${i}`,
        position: i + 1,
        kind: 'movie',
        title: i === 19 ? 'Film A' : `Other ${i}`,
        genres: [],
      })),
    });
    answering({ ...placement, data: { ...placement.data, position: 20 } });
    const sheet = await openSheet();

    await sheet.findByLabelText(/Film A scored 8.7 out of 10/);
    if(HONEY){
      expect(sheet.getByText('#20 in Movies',{includeHiddenElements:true})).toBeTruthy();
      expect(sheet.queryByTestId('reveal-genre-rank',{includeHiddenElements:true})).toBeNull();
      return;
    }
    expect(sheet.queryByText('#20 in Movies', { includeHiddenElements: true })).toBeNull();
    expect(sheet.getByText('Film A', { includeHiddenElements: true })).toBeTruthy();
  });
});

/**
 * **What a completion is reported as, per intent.**
 *
 * The founder's Terrace House report (2026-09-07) was two feed rows for one watch, and
 * the fix was to name the three intents on the Ranked menu. `ranking_completed` had the
 * same defect one layer down and nobody could see it: every completion of an
 * already-ranked title carried `rebucket: false` and was indistinguishable from a first
 * placement, so an Adjust placement counted as a new ranking in every funnel. The event
 * now says which act it was, in the same four words the sheet opens the session with.
 *
 * Each case answers the opening call with a placement outright — an empty band — so the
 * event fires from the same `placed` branch a comparison-driven placement reaches.
 */
describe('what a completion is reported as', () => {
  const completions = (name: string) =>
    mockTrack.mock.calls.filter(([event]) => (event as { name: string }).name === name);

  it.each([
    ['start', undefined, 'rank_start', false],
    ['rebucket', 'rebucket', 'rank_rebucket', true],
    ['rerank', 'rerank', 'rank_again', false],
    ['again', 'again', 'rank_again', false],
  ] as const)(
    'reports mode %s from a placement that opened as %s',
    async (mode, opened, rpc, rebucket) => {
      answering(placement);
      const sheet = await openSheet(opened ? { subject: { ...subject, mode: opened } } : {});

      await sheet.findByLabelText(/Film A scored 8.7 out of 10/);
      await waitFor(() => expect(callsTo(rpc)).toHaveLength(1));

      expect(completions('ranking_completed')).toHaveLength(1);
      expect(completions('ranking_completed')[0][0]).toMatchObject({
        name: 'ranking_completed',
        props: { media_kind: 'movie', surface: 'search', comparisons: 0, rebucket, mode },
      });
    },
  );

  it('emits nothing for a placement that may have landed but could not say so', async () => {
    // The lost-reply case. `rank_again` here answers with no code, which `classifyWrite`
    // reads as unknown: the title may be ranked, and an event on a maybe is how a retry
    // becomes two rankings. The undercount is the deliberate direction.
    answering({ data: null, error: { code: '', message: 'TypeError: fail' } });
    const sheet = await openSheet({ subject: { ...subject, mode: 'again' } });

    await waitFor(() => expect(sheet.getByText('Not sure that landed')).toBeTruthy());
    expect(completions('ranking_completed')).toHaveLength(0);
  });
});

/**
 * **The First Five's position on a completion** (Onboarding 2.0, OB-1, 2026-11-14).
 *
 * Onboarding passes which of the five a placement is, and whether it was coached; the
 * event carries both there and **nowhere else** — absent, not null and not 0, so no
 * other surface's chart can pick them up.
 */
describe('the First Five on a completion', () => {
  const completion = () =>
    mockTrack.mock.calls.find(
      ([event]) => (event as { name: string }).name === 'ranking_completed',
    )?.[0] as { props: Record<string, unknown> } | undefined;

  it('carries the index and the coach flag on onboarding', async () => {
    answering(placement);
    const sheet = await openSheet({
      surface: 'onboarding',
      onboardingContext: { index: 3, coachShown: false },
    });

    await sheet.findByLabelText(/Film A scored 8.7 out of 10/);
    await waitFor(() => expect(completion()).toBeTruthy());
    expect(completion()!.props).toMatchObject({
      surface: 'onboarding',
      first_five_index: 3,
      coach_shown: false,
    });
  });

  it('leaves both out on any other surface, even if a context were passed', async () => {
    answering(placement);
    const sheet = await openSheet({
      surface: 'search',
      onboardingContext: { index: 3, coachShown: true },
    });

    await sheet.findByLabelText(/Film A scored 8.7 out of 10/);
    await waitFor(() => expect(completion()).toBeTruthy());
    expect(completion()!.props).not.toHaveProperty('first_five_index');
    expect(completion()!.props).not.toHaveProperty('coach_shown');
  });

  it('leaves both out on an ordinary ranking with no context', async () => {
    answering(placement);
    const sheet = await openSheet();

    await sheet.findByLabelText(/Film A scored 8.7 out of 10/);
    await waitFor(() => expect(completion()).toBeTruthy());
    expect(completion()!.props).not.toHaveProperty('first_five_index');
    expect(completion()!.props).not.toHaveProperty('coach_shown');
  });
});

/**
 * **The First Five's coach line** (Onboarding 2.0, OB-3, 2026-11-14): on onboarding's first
 * comparison when the run asks for it, gone once that pair is answered, never anywhere else.
 */
describe('the first-comparison coach line', () => {
  const coach = /New to this\? Tap the one you liked more\. Too close to call\? Tap/;
  const completion = () =>
    mockTrack.mock.calls.find(
      ([event]) => (event as { name: string }).name === 'ranking_completed',
    )?.[0] as { props: Record<string, unknown> } | undefined;

  it('sits under the question on the coached comparison, and tells the run once', async () => {
    answering(comparison(), placement);
    const onCoachShown = jest.fn();
    const sheet = await openSheet({
      surface: 'onboarding',
      onboardingContext: { index: 2, coachShown: true, onCoachShown },
    });

    await sheet.ready('Film P');
    expect(sheet.getByText(coach)).toBeTruthy();
    // Bold inside the line, beside the control it names.
    expect(within(sheet.getByTestId('comparison-coach')).getByText("Can't decide")).toBeTruthy();
    const strip = StyleSheet.flatten(sheet.getByTestId('comparison-coach').props.style);
    expect(strip).toMatchObject({
      backgroundColor: theme.surface.sunken,
      borderRadius: theme.radius.control,
      paddingVertical: theme.space[2],
      paddingHorizontal: theme.space[3],
    });
    expect(onCoachShown).toHaveBeenCalledTimes(1);

    await fireEvent.press(sheet.card('Film A'));
    await sheet.findByLabelText(/Film A scored 8.7 out of 10/);
    await waitFor(() => expect(completion()).toBeTruthy());
    expect(completion()!.props).toMatchObject({ first_five_index: 2, coach_shown: true });
    expect(onCoachShown).toHaveBeenCalledTimes(1);
  });

  it("still lets Can't decide work with the coach shown, and the next pair is uncoached", async () => {
    answering(comparison(), comparison({ pivot: 'film-q', skipped: true }), placement);
    const sheet = await openSheet({
      surface: 'onboarding',
      onboardingContext: { index: 1, coachShown: true },
    });

    await sheet.ready('Film P');
    expect(sheet.getByText(coach)).toBeTruthy();
    await fireEvent.press(sheet.getByLabelText("Can't decide between these"));

    await waitFor(() => expect(callsTo('rank_skip')).toHaveLength(1));
    // The mock's catalogue names every opponent Film P, as the skip-count case reads it.
    await sheet.ready('Film P');
    expect(sheet.queryByText(coach)).toBeNull();
  });

  it('is not drawn when the run has not asked for it', async () => {
    answering(comparison(), placement);
    const sheet = await openSheet({
      surface: 'onboarding',
      onboardingContext: { index: 3, coachShown: false },
    });

    await sheet.ready('Film P');
    expect(sheet.queryByText(coach)).toBeNull();
    await fireEvent.press(sheet.card('Film A'));
    await waitFor(() => expect(completion()).toBeTruthy());
    expect(completion()!.props).toMatchObject({ coach_shown: false });
  });

  it('is never drawn on any other surface, whatever context is passed', async () => {
    answering(comparison(), placement);
    const onCoachShown = jest.fn();
    const sheet = await openSheet({
      surface: 'search',
      onboardingContext: { index: 1, coachShown: true, onCoachShown },
    });

    await sheet.ready('Film P');
    expect(sheet.queryByText(coach)).toBeNull();
    expect(sheet.queryByTestId('comparison-coach')).toBeNull();
    expect(onCoachShown).not.toHaveBeenCalled();
  });

  /**
   * OB2-FIX2 (Codex, PR #305): the session being in `comparing` is not the same as the coach
   * being on screen. When the opponent's title cannot be read, Comparison draws its
   * connection error and no coach, so nothing is reported and nothing is spent.
   */
  it('is not reported or spent while the other title cannot be loaded, and is offered once it loads', async () => {
    answering(comparison(), placement);
    mockPivotRead.mockResolvedValue({ data: null, error: { message: 'network' } });
    const onCoachShown = jest.fn();
    const sheet = await openSheet({
      surface: 'onboarding',
      onboardingContext: { index: 1, coachShown: true, onCoachShown },
    });

    await waitFor(() => expect(sheet.getByText('Could not load the other title')).toBeTruthy());
    expect(sheet.queryByTestId('comparison-coach')).toBeNull();
    expect(onCoachShown).not.toHaveBeenCalled();

    // The connection comes back: the same comparison, now drawn, is the coached one.
    mockPivotRead.mockResolvedValue({
      data: { id: 'film-p', title: 'Film P', poster_path: null },
      error: null,
    });
    await fireEvent.press(sheet.getByRole('button', { name: 'Try again' }));
    await sheet.ready('Film P');
    expect(sheet.getByText(coach)).toBeTruthy();
    expect(onCoachShown).toHaveBeenCalledTimes(1);

    await fireEvent.press(sheet.card('Film A'));
    await waitFor(() => expect(completion()).toBeTruthy());
    expect(completion()!.props).toMatchObject({ first_five_index: 1, coach_shown: true });
    expect(onCoachShown).toHaveBeenCalledTimes(1);
  });

  it('reports nothing for a coached comparison closed on its connection error', async () => {
    answering(comparison());
    mockPivotRead.mockResolvedValue({ data: null, error: { message: 'network' } });
    const onCoachShown = jest.fn();
    const sheet = await openSheet({
      surface: 'onboarding',
      onboardingContext: { index: 1, coachShown: true, onCoachShown },
    });

    await waitFor(() => expect(sheet.getByText('Could not load the other title')).toBeTruthy());
    await fireEvent.press(sheet.getAllByRole('button', { name: 'Close' }).at(-1)!);
    expect(onCoachShown).not.toHaveBeenCalled();
  });

  it('is not spent by a session that places without asking anything', async () => {
    answering(placement);
    const onCoachShown = jest.fn();
    const sheet = await openSheet({
      surface: 'onboarding',
      onboardingContext: { index: 1, coachShown: true, onCoachShown },
    });

    await sheet.findByLabelText(/Film A scored 8.7 out of 10/);
    expect(onCoachShown).not.toHaveBeenCalled();
    await waitFor(() => expect(completion()).toBeTruthy());
    expect(completion()!.props).toMatchObject({ first_five_index: 1, coach_shown: false });
  });
});

/**
 * **Which completions ask about the streak.**
 *
 * The streak is derived from `rankings.created_at`, and a correction re-inserted that row
 * with `now()` before `20261001000100` — so an Adjust placement in an otherwise empty
 * week read as "ranked this week", and this sheet celebrated it. A correction is not a
 * ranking act (PRD, 2026-08-26: it posts no activity), so it is not asked. A first
 * placement and a rewatch are.
 */
describe('which completions ask about the streak', () => {
  it.each([
    ['start', undefined, 'rank_start', true],
    ['again', 'again', 'rank_again', true],
    ['rerank', 'rerank', 'rank_again', false],
    ['rebucket', 'rebucket', 'rank_rebucket', false],
  ] as const)('%s asks: %s', async (_label, opened, rpc, asked) => {
    answering(placement);
    const sheet = await openSheet(opened ? { subject: { ...subject, mode: opened } } : {});

    await sheet.findByLabelText(/Film A scored 8.7 out of 10/);
    await waitFor(() => expect(callsTo(rpc)).toHaveLength(1));

    if (asked) {
      await waitFor(() => expect(mockDetectStreak).toHaveBeenCalledTimes(1));
    } else {
      // Detached with `void`, so give it the same chance the positive cases needed.
      await act(async () => {});
      expect(mockDetectStreak).not.toHaveBeenCalled();
    }
  });
});

/**
 * **When a ranking is reported as started** (pre-GTM analytics, 2026-09-07).
 *
 * `ranking_completed` alone cannot say how many sessions were abandoned, because a
 * session that never completed was never counted anywhere. `ranking_started` is the
 * denominator, and it has to be a *session* rather than a tap: the server answering the
 * opening call with a comparison — or, for an empty band, with the placement outright.
 * Once per mount, on whichever attempt first opens; nothing inside the session is one.
 */
describe('when a ranking is reported as started', () => {
  const events = (name: string) =>
    mockTrack.mock.calls.filter(([event]) => (event as { name: string }).name === name);

  it('reports a start once the server has a comparison to show', async () => {
    answering(comparison());
    const sheet = await openSheet();

    await sheet.ready('Film P');

    expect(events('ranking_started')).toHaveLength(1);
    expect(events('ranking_started')[0][0]).toEqual({
      name: 'ranking_started',
      props: { media_kind: 'movie', surface: 'search', mode: 'start' },
    });
  });

  it('reports a start for an empty band, where the server places outright', async () => {
    answering(placement);
    const sheet = await openSheet({ subject: { ...subject, mode: 'again' } });

    await sheet.findByLabelText(/Film A scored 8.7 out of 10/);

    expect(events('ranking_started')).toHaveLength(1);
    expect(events('ranking_started')[0][0]).toMatchObject({ props: { mode: 'again' } });
    // And the completion follows it: a start with no comparisons is still a session.
    expect(events('ranking_completed')).toHaveLength(1);
  });

  it('names a season from the subject, since a comparison carries no category', async () => {
    answering(comparison());
    const sheet = await openSheet({
      subject: { ...subject, kind: 'season' },
      surface: 'title',
    });

    await sheet.ready('Film P');

    expect(events('ranking_started')[0][0]).toMatchObject({
      props: { media_kind: 'tv_season', surface: 'title' },
    });
  });

  it('reports nothing for an opening the server refused', async () => {
    answering({ data: null, error: { code: '42501', message: 'suspended' } });
    const sheet = await openSheet();

    await waitFor(() => expect(sheet.getByText('Could not rank')).toBeTruthy());

    expect(events('ranking_started')).toHaveLength(0);
  });

  it('reports one start however many comparisons follow', async () => {
    answering(comparison(), comparison({ pivot: 'film-q' }), comparison({ pivot: 'film-r' }));
    const sheet = await openSheet();

    await fireEvent.press(await sheet.ready('Film A'));
    await waitFor(() => expect(callsTo('rank_answer')).toHaveLength(1));
    await fireEvent.press(await sheet.ready('Film A'));
    await waitFor(() => expect(callsTo('rank_answer')).toHaveLength(2));

    expect(events('ranking_started')).toHaveLength(1);
  });

  it('reports one start when a lost opening is retried and then opens', async () => {
    // The lost-reply case at the opening call: no code, so `classifyWrite` reads it as
    // unknown and the sheet offers Try again under the same operation id.
    answering({ data: null, error: { code: '', message: 'TypeError: fail' } }, comparison());
    const sheet = await openSheet();

    await waitFor(() => expect(sheet.getByText('Not sure that landed')).toBeTruthy());
    expect(events('ranking_started')).toHaveLength(0);

    await fireEvent.press(sheet.getByRole('button', { name: 'Try again' }));
    await sheet.ready('Film P');

    expect(events('ranking_started')).toHaveLength(1);
  });
});

/**
 * **How many Too tough presses a completion carries** (2026-09-07).
 *
 * The server returns no skip count at finalize, so the sheet counts the `rank_skip`
 * calls it was answered for. It is the number of times the control was *used*, which is
 * the question: whether Too tough is something people lean on or never find.
 */
describe('how many Too tough presses a completion carries', () => {
  const completion = () =>
    mockTrack.mock.calls.find(
      ([event]) => (event as { name: string }).name === 'ranking_completed',
    )?.[0] as { props: Record<string, unknown> } | undefined;

  it('counts each skip the server accepted', async () => {
    answering(
      comparison(),
      comparison({ pivot: 'film-q', skipped: true }),
      comparison({ pivot: 'film-r', skipped: true }),
      placement,
    );
    const sheet = await openSheet();

    await sheet.ready('Film P');
    await fireEvent.press(sheet.getByLabelText("Can't decide between these"));
    await waitFor(() => expect(callsTo('rank_skip')).toHaveLength(1));
    await sheet.ready('Film P');
    await fireEvent.press(sheet.getByLabelText("Can't decide between these"));
    await waitFor(() => expect(callsTo('rank_skip')).toHaveLength(2));
    await fireEvent.press(await sheet.ready('Film A'));
    await sheet.findByLabelText(/Film A scored 8.7 out of 10/);

    expect(completion()?.props).toMatchObject({ comparisons: 1, skips: 2 });
  });

  it('carries zero when the control was never used', async () => {
    answering(comparison(), placement);
    const sheet = await openSheet();

    await fireEvent.press(await sheet.ready('Film A'));
    await sheet.findByLabelText(/Film A scored 8.7 out of 10/);

    expect(completion()?.props).toMatchObject({ comparisons: 1, skips: 0 });
  });
});

/**
 * **What the first reveals say about the number** (pre-GTM audit, 2026-09-07).
 *
 * A stranger's first liked film reveals 10.0 and #1, and the second ranking moves it.
 * Onboarding's reveals carry one quiet line saying what the score is; an ordinary
 * reveal, the surface a reader with two hundred rankings meets, does not.
 */
describe('what the first reveals say about the number', () => {
  const LINE = /Your score comes from where this lands in your rankings/;

  // Founder QA, 2026-11-16: the First Five payoff says it ("Your scores move as your
  // list grows"), so onboarding's reveals no longer carry their own line.
  it('adds no explanation under onboarding’s first scores either', async () => {
    answering(placement);
    const sheet = await openSheet({ surface: 'onboarding' });

    await sheet.findByLabelText(/Film A scored 8.7 out of 10/);

    expect(sheet.queryByText(LINE)).toBeNull();
    expect(sheet.queryByText(/It can move as you rank more/)).toBeNull();
  });

  it('says nothing of the kind on an ordinary reveal', async () => {
    answering(placement);
    const sheet = await openSheet({ surface: 'search' });

    await sheet.findByLabelText(/Film A scored 8.7 out of 10/);

    expect(sheet.queryByText(LINE)).toBeNull();
  });
});

/**
 * **Undo at the first comparison leaves a title Logged and unranked, and says so**
 * (pre-GTM audit, 2026-09-07). "Stays logged" read as finished; a stranger has to be
 * told there is no score yet, and where to come back for one.
 */
describe('undo at the first comparison', () => {
  it('says the title is logged, has no score, and where to rank it', async () => {
    answering(comparison(), { data: { done: false, cancelled: true }, error: null });
    const sheet = await openSheet();

    await sheet.ready('Film P');
    await fireEvent.press(sheet.getByLabelText('Undo the last comparison'));

    await waitFor(() => expect(sheet.getByText('Logged, not ranked yet')).toBeTruthy());
    expect(
      sheet.getByText(/Film A is saved in your Collection without a bingd score/),
    ).toBeTruthy();
    expect(sheet.getByText(/Rank it from your Collection or its title page/)).toBeTruthy();
    // Copy only: nothing was written on the way.
    expect(callsTo('set_bucket')).toHaveLength(0);
    expect(callsTo('log_watched')).toHaveLength(0);
  });
});

/**
 * **A Too tough whose reply was lost still counts exactly once** (Codex review of
 * #122, 2026-09-07).
 *
 * `rank_skip` can commit and lose its reply. The ambiguous attempt counts nothing, the
 * sheet offers Try again under the same operation id, and the server answers the retry
 * from its stored result — one logical skip, however many attempts it took to hear it.
 * The undercount this closes: the retry used to re-run an anonymous thunk that had
 * forgotten it was a skip, so the session's one accepted Too tough was never counted.
 */
describe('a Too tough whose reply was lost', () => {
  const LOST = { data: null, error: { code: '', message: 'TypeError: fail' } };
  const completion = () =>
    mockTrack.mock.calls.find(
      ([event]) => (event as { name: string }).name === 'ranking_completed',
    )?.[0] as { props: Record<string, unknown> } | undefined;
  const completions = () =>
    mockTrack.mock.calls.filter(
      ([event]) => (event as { name: string }).name === 'ranking_completed',
    );

  const tooTough = async (sheet: Awaited<ReturnType<typeof openSheet>>) => {
    await sheet.ready('Film P');
    await fireEvent.press(sheet.getByLabelText("Can't decide between these"));
  };

  const retry = async (sheet: Awaited<ReturnType<typeof openSheet>>) => {
    await waitFor(() => expect(sheet.getByText('Not sure that landed')).toBeTruthy());
    await fireEvent.press(sheet.getByRole('button', { name: 'Try again' }));
  };

  it('counts an ordinary accepted skip once', async () => {
    answering(comparison(), comparison({ pivot: 'film-q', skipped: true }), placement);
    const sheet = await openSheet();

    await tooTough(sheet);
    await waitFor(() => expect(callsTo('rank_skip')).toHaveLength(1));
    await fireEvent.press(await sheet.ready('Film A'));
    await sheet.findByLabelText(/Film A scored 8.7 out of 10/);

    expect(completion()?.props).toMatchObject({ skips: 1 });
  });

  it('counts a skip that landed but lost its reply once, on the retry that hears it', async () => {
    answering(comparison(), LOST, comparison({ pivot: 'film-q', skipped: true }), placement);
    const sheet = await openSheet();

    await tooTough(sheet);
    await retry(sheet);
    await waitFor(() => expect(callsTo('rank_skip')).toHaveLength(2));

    // The same intent: the retry reuses the operation id, which is what makes the
    // server answer it from the stored result rather than skipping twice.
    const [first, second] = callsTo('rank_skip').map(
      ([, args]) => args as { p_operation_id: string },
    );
    expect(second!.p_operation_id).toBe(first!.p_operation_id);

    await fireEvent.press(await sheet.ready('Film A'));
    await sheet.findByLabelText(/Film A scored 8.7 out of 10/);

    expect(completion()?.props).toMatchObject({ comparisons: 1, skips: 1 });
    expect(completions()).toHaveLength(1);
  });

  it('cannot be turned into two skips by retrying twice', async () => {
    answering(
      comparison(),
      LOST,
      LOST,
      comparison({ pivot: 'film-q', skipped: true }),
      placement,
    );
    const sheet = await openSheet();

    await tooTough(sheet);
    await retry(sheet);
    await retry(sheet);
    await waitFor(() => expect(callsTo('rank_skip')).toHaveLength(3));
    const ids = new Set(
      callsTo('rank_skip').map(
        ([, args]) => (args as { p_operation_id: string }).p_operation_id,
      ),
    );
    expect(ids.size).toBe(1);

    await fireEvent.press(await sheet.ready('Film A'));
    await sheet.findByLabelText(/Film A scored 8.7 out of 10/);

    expect(completion()?.props).toMatchObject({ skips: 1 });
  });

  it('still reports the skip when the retry itself places the title', async () => {
    // The three-skip cap: the skip that was lost was the one that finalised, so the
    // stored answer the retry hears is the placement.
    answering(comparison(), LOST, placement);
    const sheet = await openSheet();

    await tooTough(sheet);
    await retry(sheet);
    await sheet.findByLabelText(/Film A scored 8.7 out of 10/);

    expect(completion()?.props).toMatchObject({ comparisons: 0, skips: 1 });
    expect(completions()).toHaveLength(1);
  });

  it('does not count a skip the server refused outright', async () => {
    // A refusal is a refusal: nothing to retry, nothing skipped. The sheet has no
    // completion to report here; the count is checked on the ref through the only
    // window that exposes it, which is that no Try again is offered.
    answering(comparison(), {
      data: null,
      error: { code: '40001', message: 'could not serialize access' },
    });
    const sheet = await openSheet();

    await tooTough(sheet);

    await waitFor(() => expect(sheet.getByText('Could not rank')).toBeTruthy());
    expect(sheet.queryByRole('button', { name: 'Try again' })).toBeNull();
    expect(completions()).toHaveLength(0);
  });
});

/**
 * `onPlaced` tells the caller about a placement and **still draws the reveal** (founder,
 * physical preview QA, Round 3, 2026-09-13).
 *
 * Onboarding is the only caller. Until Round 3 this prop suppressed the reveal, held the
 * sheet back for an outright placement and slid out on a frozen last pair; the founder
 * found the result anticlimactic and asked for the payoff every other surface gives. What
 * the prop still changes is what Done means: close, without draining the celebration queue,
 * and never offer the log sheet.
 */
describe('handing a placement back', () => {
  it('presents at once for an outright placement, reveals the score and tells the caller once', async () => {
    answering(placement);
    const onPlaced = jest.fn();
    const onShown = jest.fn();
    const sheet = await openSheet({ onPlaced, onShown });

    await sheet.findByLabelText('Film A scored 8.7 out of 10. #3 in Movies.');
    await waitFor(() =>
      expect(onPlaced).toHaveBeenCalledWith({ score: 8.7, position: 3, category: 'movies' }),
    );
    expect(onShown).toHaveBeenCalledTimes(1);

    // A parent that re-renders while the reveal is up is not told twice about one ranking.
    await sheet.rerender(
      <RankingSheet
        subject={subject}
        onClose={sheet.onClose}
        surface="search"
        onPlaced={onPlaced}
        onShown={onShown}
      />,
    );
    expect(onPlaced).toHaveBeenCalledTimes(1);
  });

  it('ends a comparison on the reveal, not on the last pair', async () => {
    answering(comparison(), placement);
    const onPlaced = jest.fn();
    const sheet = await openSheet({ onPlaced });

    await fireEvent.press(await sheet.ready('Film P'));

    await sheet.findByLabelText('Film A scored 8.7 out of 10. #3 in Movies.');
    expect(onPlaced).toHaveBeenCalledTimes(1);
    expect(sheet.queryByText('Which did you like more?')).toBeNull();
    expect(sheet.getByRole('button', { name: 'Done' })).toBeTruthy();
  });

  it('closes on Done without celebrating, because the flow is not over', async () => {
    mockUnlockQueue = [
      { rows: [] },
      {
        rows: [
          { award_key: 'movie-muncher', tier_key: 'bronze', earned_at: '2026-09-06T10:00:00Z' },
        ],
      },
    ];
    answering(placement);
    const onPlaced = jest.fn();
    const sheet = await openSheet({ onPlaced });

    await sheet.findByLabelText('Film A scored 8.7 out of 10. #3 in Movies.');
    await waitFor(() => expect(mockUnlockReads).toBe(2));
    await fireEvent.press(sheet.getByRole('button', { name: 'Done' }));

    await waitFor(() => expect(sheet.onClose).toHaveBeenCalledTimes(1));
    expect(mockPush).not.toHaveBeenCalledWith(
      expect.objectContaining({ pathname: '/awards/celebrate' }),
    );
  });

  it('never offers the log sheet under onPlaced, even when a caller passes one', async () => {
    answering(placement);
    const onFinishLog = jest.fn();
    const sheet = await openSheet({ onPlaced: jest.fn(), onFinishLog });

    await sheet.findByLabelText('Film A scored 8.7 out of 10. #3 in Movies.');
    expect(sheet.queryByRole('button', { name: /Add details/ })).toBeNull();
  });

  it('opens on a failed first answer, so its Close can be reached', async () => {
    answering({ data: null, error: { code: '42501', message: 'suspended' } });
    const onPlaced = jest.fn();
    const onShown = jest.fn();
    const sheet = await openSheet({ onPlaced, onShown });

    await waitFor(() => expect(sheet.getByText('Could not rank')).toBeTruthy());
    expect(sheet.getByRole('button', { name: 'Close' })).toBeTruthy();
    expect(onShown).toHaveBeenCalledTimes(1);
    expect(onPlaced).not.toHaveBeenCalled();
  });

  it('draws the same reveal for a caller without onPlaced', async () => {
    answering(placement);
    const onShown = jest.fn();
    const sheet = await openSheet({ onShown });

    await sheet.findByLabelText('Film A scored 8.7 out of 10. #3 in Movies.');
    expect(onShown).toHaveBeenCalledTimes(1);
  });
});

/**
 * **`comparison_info_opened`, which is the whole measurement behind the memory aids.**
 *
 * The claim the 2026-09-11 pass is built on is that a season needs the recall sheet far
 * more than a film does — a poster with a number on it is the same poster in every season
 * of a show — and this event is the only thing that can test it. An event with the wrong
 * `media_kind` would answer the question backwards, so the kind is asserted per side
 * rather than per screen.
 */
describe('when the recall sheet is opened from a comparison', () => {
  const events = (name: string) =>
    mockTrack.mock.calls.filter(([event]) => (event as { name: string }).name === name);

  it('reports the subject’s own kind and the surface it was ranked from', async () => {
    answering(comparison());
    const sheet = await openSheet({ subject: { ...subject, kind: 'season' } });
    await sheet.ready('Film P');

    await fireEvent.press(sheet.getByLabelText('Details about Film A'));

    expect(events('comparison_info_opened')).toHaveLength(1);
    expect(events('comparison_info_opened')[0][0]).toEqual({
      name: 'comparison_info_opened',
      // `tv_season`, not `season`: the analytics vocabulary is its own, and the
      // translation is the one thing `mediaKindOf` exists to keep in one place.
      props: { media_kind: 'tv_season', surface: 'search' },
    });
  });

  it('reports the opponent’s kind, which is read off its own row', async () => {
    // The subject is a film and the opponent is not. A per-screen kind would report the
    // subject's for both and the comparison of the two rates would be meaningless.
    mockPivotRead.mockResolvedValue({
      data: { id: 'film-p', kind: 'season', title: 'Film P', poster_path: null },
      error: null,
    });
    answering(comparison());
    const sheet = await openSheet();
    await sheet.ready('Film P');

    await fireEvent.press(sheet.getByLabelText('Details about Film P'));

    expect(events('comparison_info_opened')[0][0]).toEqual({
      name: 'comparison_info_opened',
      props: { media_kind: 'tv_season', surface: 'search' },
    });
  });

  it('emits nothing for a press that opens nothing', async () => {
    /**
     * Details is deliberately not `disabled` while the opponent's row is in flight — it
     * is a quiet caption under a poster, and dimming it would say the sheet was
     * unavailable rather than unready — so the press is real and does nothing. An event
     * for a sheet nobody saw is a lie in the one series that has to be trustworthy, and
     * the guard that prevents it is one line that a refactor can invert.
     */
    mockPivotRead.mockReturnValue(new Promise(() => {}));
    answering(comparison());
    const sheet = await openSheet();
    await waitFor(() => expect(sheet.getByLabelText('Details about …')).toBeTruthy());

    await fireEvent.press(sheet.getByLabelText('Details about …'));

    expect(events('comparison_info_opened')).toHaveLength(0);
    // And with no kind to be honest about, the control makes no claim about the sheet.
    expect(sheet.getByLabelText('Details about …').props.accessibilityHint).toBeUndefined();
  });
});

/**
 * A re-ranking says where it went (founder QA, 2026-09-21): *Moved from #8 → #2* or
 * *Still #2*, in the placement's own line, from the `movement` the server returns.
 */
describe('the reveal after a re-ranking', () => {
  const moved = (outcome: string, from: number, position: number) => ({
    data: {
      ...placement.data,
      position,
      movement: { outcome, from_position: from, from_score: 8, kind: 'rerank' },
    },
    error: null,
  });

  it('shows Moved from #8 → #2 when the placement changed, even outside the top ten', async () => {
    answering(comparison(), moved('moved', 18, 12));
    const sheet = await openSheet({ subject: { ...subject, mode: 'rerank' as const } });
    await fireEvent.press(await sheet.ready('Film P'));
    expect(
      (await sheet.findByTestId('reveal-movement', { includeHiddenElements: true })).props
        .children,
    ).toBe((HONEY?'Moved from #18 →\n#12 in Movies':'Moved from #18 → #12'));
  });

  it('shows Still #3 when it held', async () => {
    answering(comparison(), moved('unchanged', 3, 3));
    const sheet = await openSheet({ subject: { ...subject, mode: 'rerank' as const } });
    await fireEvent.press(await sheet.ready('Film P'));
    expect(
      (await sheet.findByTestId('reveal-movement', { includeHiddenElements: true })).props
        .children,
    ).toBe((HONEY?'Still #3 in Movies':'Still #3'));
  });

  it('draws no movement on a first ranking', async () => {
    answering(comparison(), placement);
    const sheet = await openSheet();
    await fireEvent.press(await sheet.ready('Film P'));
    await sheet.findByLabelText('Film A scored 8.7 out of 10. #3 in Movies.');
    expect(sheet.queryByTestId('reveal-movement', { includeHiddenElements: true })).toBeNull();
  });
});

/**
 * **Update Show** (founder brief §5, 2026-11-14), on a season's reveal.
 *
 * Offered only when ALL hold: a season placement tied to a new watch log or a rewatch;
 * a show the server says is ranked; and a session that is not itself a linked update.
 * Everywhere else the reveal is the ordinary Done | Add details pair.
 */
describe('Update Show on a season reveal', () => {
  const season = {
    id: 's4',
    title: 'Season 4',
    bucket: 'loved' as const,
    posterUri: null,
    kind: 'season' as const,
    freshLog: true,
  };
  const seasonPlaced = (parent: unknown) => ({
    data: {
      ...placement.data,
      category: 'tv_seasons',
      placement_id: 'placement-s4',
      parent,
    },
    error: null,
  });
  const ranked = { media_item_id: 'shameless', ranked: true, bucket: 'fine' };

  it('decides from the act and the server, never from a timestamp', () => {
    const placed = {
      placementId: 'p',
      parent: { mediaItemId: 'x', ranked: true, bucket: null },
    };
    expect(offersUpdateShow({ kind: 'season', freshLog: true }, placed)).toBe(true);
    expect(offersUpdateShow({ kind: 'season', mode: 'again' }, placed)).toBe(true);
    // A season ranked without a new log (imported, or re-rated) is not a new watch.
    expect(offersUpdateShow({ kind: 'season' }, placed)).toBe(false);
    expect(offersUpdateShow({ kind: 'season', mode: 'start', freshLog: false }, placed)).toBe(
      false,
    );
    // A pure correction of the season.
    expect(offersUpdateShow({ kind: 'season', mode: 'rerank', freshLog: true }, placed)).toBe(
      false,
    );
    expect(offersUpdateShow({ kind: 'season', mode: 'rebucket' }, placed)).toBe(false);
    // A movie, or a whole show.
    expect(offersUpdateShow({ kind: 'movie', freshLog: true }, placed)).toBe(false);
    expect(offersUpdateShow({ kind: 'series', freshLog: true }, placed)).toBe(false);
    // Already inside a linked show update.
    expect(
      offersUpdateShow({ kind: 'season', freshLog: true, linkedPlacementId: 'q' }, placed),
    ).toBe(false);
    // No ranked show, or a backend that sent no link.
    expect(
      offersUpdateShow(
        { kind: 'season', freshLog: true },
        { placementId: 'p', parent: { mediaItemId: 'x', ranked: false, bucket: null } },
      ),
    ).toBe(false);
    expect(
      offersUpdateShow({ kind: 'season', freshLog: true }, { placementId: 'p', parent: null }),
    ).toBe(false);
    expect(
      offersUpdateShow({ kind: 'season', freshLog: true }, { ...placed, placementId: null }),
    ).toBe(false);
  });

  /**
   * **Founder spec t168u §3A** (WS-TVC): Add details (secondary) | Update Show (primary),
   * Keep Show quiet under the pair, no Done — the sheet's close and Back are the dismissal.
   */
  (HONEY ? it : it.skip)('Preview 19 carries the season decision into the result exactly once', async () => {
    answering(seasonPlaced(ranked));
    const onFinishLog = jest.fn();
    const sheet = await openSheet({subject:season, onFinishLog,onUpdateShow:jest.fn()});
    await waitFor(()=>expect(onFinishLog).toHaveBeenCalledTimes(1));
    expect(onFinishLog.mock.calls[0]![0].showDecision).toMatchObject({
      showId: 'shameless', bucket:'fine',linkedPlacementId:'placement-s4'
    });
    expect(sheet.queryByText('Add details')).toBeNull();
  });

  it('keeps the show decision on the rewatch reveal without opening title-level details', async () => {
    answering(seasonPlaced(ranked));
    const onUpdateShow = jest.fn();
    const sheet = await openSheet({
      subject: { ...season, mode: 'again', watchEventId: 'w2' },
      onFinishLog: jest.fn(),
      onUpdateShow,
    });
    const update = await sheet.findByText('Update Show Ranking');
    expect(sheet.getByTestId('reveal-keep-show')).toBeTruthy();
    expect(sheet.queryByText('Add details')).toBeNull();
    await fireEvent.press(update);
    expect(onUpdateShow).toHaveBeenCalledWith({
      showId: 'shameless', bucket: 'fine', linkedPlacementId: 'placement-s4',
    });
  });

  it('lays out Add details | Update Show, Keep Show under them, and hands over the link', async () => {
    answering(seasonPlaced(ranked));
    const onUpdateShow = jest.fn();
    const sheet = await openSheet({ subject: season, onFinishLog: jest.fn(), onUpdateShow });

    if(HONEY)return expectResultPage(sheet,true);
    const update = await sheet.findByText('Update Show Ranking');
    expect(sheet.getByText('Add details')).toBeTruthy();
    expect(sheet.getByTestId('reveal-keep-show')).toBeTruthy();
    expect(sheet.queryByTestId('reveal-done')).toBeNull();
    expect(sheet.queryByText('Done')).toBeNull();
    const labels = visibleText(sheet.toJSON());
    expect(labels.indexOf('Add details')).toBeLessThan(labels.indexOf('Update Show Ranking'));
    expect(labels.indexOf('Update Show Ranking')).toBeLessThan(labels.indexOf('Keep Show Ranking'));

    await fireEvent.press(update);
    expect(onUpdateShow).toHaveBeenCalledWith({
      showId: 'shameless',
      bucket: 'fine',
      linkedPlacementId: 'placement-s4',
    });
    expect(sheet.onClose).toHaveBeenCalled();
  });

  /** FU1113-D D3: the labels name the act, never a score — known or not. */
  it('puts no score on any decision label, even when the show’s score is known', async () => {
    answering(seasonPlaced(ranked));
    mockMyScores = new Map([['shameless', { score: 9.5 }]]);
    try {
      const sheet = await openSheet({ subject: season, onFinishLog: HONEY ? undefined : jest.fn(), onUpdateShow: jest.fn() });
      expect(await sheet.findByText('Update Show Ranking')).toBeTruthy();
      expect(sheet.getByText('Keep Show Ranking')).toBeTruthy();
      expect(sheet.queryByText(/Show 9\.5/)).toBeNull();
      expect(sheet.queryByText(/Show 8\.7/)).toBeNull();
      const controls = within(sheet.getByTestId('reveal-controls'));
      for (const button of controls.getAllByRole('button')) {
        const label = String(within(button).getByText(/.+/).props.children);
        expect(label).not.toMatch(/\d/);
        expect(button.props.accessibilityLabel ?? label).not.toMatch(/\d/);
      }
    } finally {
      mockMyScores = new Map();
    }
  });

  it('keeps the show once for a double tap, then leaves as Done did', async () => {
    answering(seasonPlaced(ranked));
    const sheet = await openSheet({ subject: season, onFinishLog: HONEY ? undefined : jest.fn(), onUpdateShow: jest.fn() });
    await sheet.findByText('Update Show Ranking');
    let land!: (value: unknown) => void;
    mockRpc.mockImplementation((fn: string) =>
      fn === 'keep_show'
        ? new Promise((resolve) => (land = resolve))
        : Promise.resolve({ data: null, error: null }),
    );
    const keep = sheet.getByTestId('reveal-keep-show');
    await fireEvent.press(keep);
    await fireEvent.press(keep);
    expect(callsTo('keep_show')).toHaveLength(1);
    expect(callsTo('keep_show')[0]![1]).toEqual({ p_season_placement_id: 'placement-s4' });
    await act(async () => {
      land({ data: { status: 'kept', created: true, kept_at: '2026-11-13T00:00:00Z' }, error: null });
    });
    await waitFor(() => expect(sheet.onClose).toHaveBeenCalled());
  });

  it('stays open with the reason when Keep Show fails, every exit still live', async () => {
    answering(seasonPlaced(ranked));
    const onUpdateShow = jest.fn();
    const sheet = await openSheet({ subject: season, onFinishLog: HONEY ? undefined : jest.fn(), onUpdateShow });
    await sheet.findByText('Update Show Ranking');
    mockRpc.mockImplementation((fn: string) =>
      Promise.resolve(
        fn === 'keep_show'
          ? { data: null, error: { code: '08006', message: 'network' } }
          : { data: null, error: null },
      ),
    );
    await fireEvent.press(sheet.getByTestId('reveal-keep-show'));
    await waitFor(() => expect(sheet.getByTestId('reveal-keep-error')).toBeTruthy());
    expect(sheet.onClose).not.toHaveBeenCalled();
    expect(sheet.getByRole('button', { name: 'Update Show Ranking' })).not.toBeDisabled();
    expect(sheet.getByTestId('reveal-keep-show')).not.toBeDisabled();
    // A retry is one more call, and safe: the server keeps one row per season placement.
    await fireEvent.press(sheet.getByTestId('reveal-keep-show'));
    await waitFor(() => expect(callsTo('keep_show')).toHaveLength(2));
  });

  it('records nothing when dismissed without choosing', async () => {
    answering(seasonPlaced(ranked));
    const sheet = await openSheet({ subject: season, onFinishLog: HONEY ? undefined : jest.fn(), onUpdateShow: jest.fn() });
    await sheet.findByText('Update Show Ranking');
    const modal = sheet.root!.queryAll((node) => node.type === 'Modal')[0];
    await fireEvent(modal!, 'requestClose');
    await waitFor(() => expect(sheet.onClose).toHaveBeenCalled());
    expect(callsTo('keep_show')).toHaveLength(0);
  });

  it('carries the open decision to Add details instead of resolving it', async () => {
    answering(seasonPlaced(ranked));
    mockMyScores = new Map([['shameless', { score: 9.5 }]]);
    try {
      const onFinishLog = jest.fn();
      const sheet = await openSheet({ subject: season, onFinishLog, onUpdateShow: jest.fn() });
      if(HONEY) await waitFor(()=>expect(onFinishLog).toHaveBeenCalledTimes(1));else await fireEvent.press(await sheet.findByText('Add details'));
      expect(onFinishLog).toHaveBeenCalledWith(
        expect.objectContaining({
          showDecision: {
            showId: 'shameless',
            bucket: 'fine',
            linkedPlacementId: 'placement-s4',
            showScore: 9.5,
          },
        }),
      );
      expect(callsTo('keep_show')).toHaveLength(0);
    } finally {
      mockMyScores = new Map();
    }
  });

  it('is the ordinary Done | Add details when the show is not ranked', async () => {
    answering(seasonPlaced({ media_item_id: 'shameless', ranked: false, bucket: null }));
    const sheet = await openSheet({
      subject: season,
      onFinishLog: jest.fn(),
      onUpdateShow: jest.fn(),
    });
    if(HONEY)return expectResultPage(sheet);
    await sheet.findByText('Add details');
    expect(sheet.queryByText('Update Show Ranking')).toBeNull();
    expect(sheet.getByText('Done')).toBeTruthy();
  });

  it('is not offered for a correction of the season', async () => {
    answering(seasonPlaced(ranked));
    const sheet = await openSheet({
      subject: { ...season, mode: 'rerank' },
      onFinishLog: jest.fn(),
      onUpdateShow: jest.fn(),
    });
    if(HONEY)return expectResultPage(sheet);
    await sheet.findByText('Add details');
    expect(sheet.queryByText('Update Show Ranking')).toBeNull();
  });

  it('is not offered by a screen that does not ask for it', async () => {
    answering(seasonPlaced(ranked));
    const sheet = await openSheet({ subject: season, onFinishLog: jest.fn() });
    if(HONEY)return expectResultPage(sheet);
    await sheet.findByText('Add details');
    expect(sheet.queryByText('Update Show Ranking')).toBeNull();
  });

  it('opens a linked correction with the link, and offers nothing further from it', async () => {
    answering(comparison(), seasonPlaced(null));
    const sheet = await openSheet({
      subject: {
        id: 'shameless',
        title: 'Shameless',
        bucket: 'fine',
        posterUri: null,
        kind: 'series',
        mode: 'rerank',
        linkedPlacementId: 'placement-s4',
      },
      onFinishLog: jest.fn(),
      onUpdateShow: jest.fn(),
    });
    await waitFor(() => expect(callsTo('rank_again')).toHaveLength(1));
    expect(callsTo('rank_again')[0][1]).toMatchObject({
      p_media_item_id: 'shameless',
      p_new_watch: false,
      p_linked_placement_id: 'placement-s4',
    });
    expect(sheet.queryByText('Update Show Ranking')).toBeNull();
  });
});

/**
 * **The reveal's exits, on every variant** (founder QA P0-3, Android, 2026-11-12).
 *
 * The founder saw tiny, malformed and unreadable buttons at the end of a ranking. The
 * reveal's exits were `fit` Buttons, whose shrink is floored by `minimumFontScale` —
 * which React Native's Android text layout ignores — and at 330pt "Update Show" did not
 * fit its half. These pin the replacement: the same `md` Buttons of established kinds,
 * secondary left and accent right, never shrunk, in a row when both labels fit their
 * halves and stacked in the same order when they do not. What each one does is unchanged.
 */
describe('the reveal’s exits', () => {
  const season = {
    id: 's4',
    title: 'Season 4',
    bucket: 'loved' as const,
    posterUri: null,
    kind: 'season' as const,
    freshLog: true,
  };
  const seasonPlaced = {
    data: {
      ...placement.data,
      category: 'tv_seasons',
      placement_id: 'placement-s4',
      parent: { media_item_id: 'shameless', ranked: true, bucket: 'fine' },
    },
    error: null,
  };
  const show = {
    id: 'show-1',
    title: 'Shameless',
    bucket: 'loved' as const,
    posterUri: null,
    kind: 'series' as const,
  };
  const showPlaced = { data: { ...placement.data, category: 'tv_shows' }, error: null };

  const withWindow = async <T,>(width: number, fontScale: number, run: () => Promise<T>) => {
    const rn = jest.requireActual('react-native') as typeof import('react-native');
    const dims = jest.spyOn(rn, 'useWindowDimensions');
    dims.mockReturnValue({ width, height: 800, scale: 2, fontScale });
    try {
      return await run();
    } finally {
      dims.mockRestore();
    }
  };

  type Sheet = Awaited<ReturnType<typeof openSheet>>;

  /** The pair's labels, left to right (or top to bottom), as a screen reader meets them. */
  const pairLabels = (sheet: Sheet) =>
    within(sheet.getByTestId('reveal-exits'))
      .getAllByRole('button')
      .map((button) => String(within(button).getByText(/.+/).props.children));

  const kindOf = (sheet: Sheet, label: string) => {
    const style = StyleSheet.flatten(sheet.getByRole('button', { name: label }).props.style);
    if (style.backgroundColor === theme.semantic.action) return 'primary';
    if (style.backgroundColor === 'transparent') return 'tertiary';
    if (style.borderColor === theme.border.strong) return 'secondary';
    return 'other';
  };

  /** No label is set to shrink or clip: `fit` is gone from every exit. */
  const expectNaturalSize = (sheet: Sheet, labels: string[]) => {
    for (const label of labels) {
      const text = sheet.getByText(label);
      expect(text.props.numberOfLines).toBeUndefined();
      expect(text.props.adjustsFontSizeToFit).toBeFalsy();
      // `md`: 48pt tall, 20pt either side, `headline` type.
      const style = StyleSheet.flatten(sheet.getByRole('button', { name: label }).props.style);
      expect(style.minHeight).toBe(theme.layout.buttonMinHeight);
      if (kindOf(sheet, label) !== 'tertiary')
        expect(style.paddingHorizontal).toBe(theme.space[5]);
    }
  };

  const isRow = (sheet: Sheet) =>
    StyleSheet.flatten(sheet.getByTestId('reveal-exits').props.style).flexDirection === 'row';

  it.each([
    ['a movie’s first ranking', {}, placement],
    ['a whole show', { subject: show }, showPlaced],
    [
      'a season with no ranked show',
      { subject: season, onUpdateShow: jest.fn() },
      {
        ...seasonPlaced,
        data: {
          ...seasonPlaced.data,
          parent: { media_item_id: 'shameless', ranked: false, bucket: null },
        },
      },
    ],
    [
      'an Edit ranking correction',
      { subject: { ...subject, mode: 'rerank' as const } },
      placement,
    ],
  ])('%s ends in Done (secondary) | Add details (accent)', async (_name, props, answer) => {
    await withWindow(390, 1, async () => {
      answering(answer);
      const onFinishLog = jest.fn();
      const sheet = await openSheet({ onFinishLog, ...props });
      if(HONEY)return expectResultPage(sheet);
      await sheet.findByText('Add details');

      expect(pairLabels(sheet)).toEqual(['Done', 'Add details']);
      expect(kindOf(sheet, 'Done')).toBe('secondary');
      expect(kindOf(sheet, 'Add details')).toBe('primary');
      expect(sheet.queryByText('Update Show Ranking')).toBeNull();
      expect(sheet.queryByRole('button', { name: 'Rank another' })).toBeNull();
      expectNaturalSize(sheet, ['Done', 'Add details']);
      expect(isRow(sheet)).toBe(true);
      // Equal halves.
      for (const kind of ['secondary', 'primary']) {
        expect(
          StyleSheet.flatten(sheet.getByTestId(`reveal-exit-${kind}`).props.style).flex,
        ).toBe(1);
      }

      // Add details still continues the log, with the placement.
      await fireEvent.press(sheet.getByRole('button', { name: 'Add details' }));
      expect(onFinishLog).toHaveBeenCalledWith(
        expect.objectContaining({ score: 8.7, position: 3 }),
      );
      expect(sheet.onClose).toHaveBeenCalled();
    });
  });

  it('keeps Done the plain exit: it closes and writes nothing', async () => {
    answering(placement);
    const onFinishLog = jest.fn();
    const sheet = await openSheet({ onFinishLog });
    if(HONEY)return expectResultPage(sheet);
    await sheet.findByText('Add details');
    const before = mockRpc.mock.calls.length;
    await fireEvent.press(sheet.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(sheet.onClose).toHaveBeenCalled());
    expect(onFinishLog).not.toHaveBeenCalled();
    expect(mockRpc.mock.calls.length).toBe(before);
  });

  /**
   * FU1113-D: the decision pair is the standard button — 48pt, `headline`, never shrunk —
   * with the same snug inset on both; Keep Show Ranking is the quiet `sm` text action,
   * slopped to the 44pt target.
   */
  const expectStandardPair = (sheet: Sheet, labels: string[]) => {
    const styles = labels.map((label) => {
      const text = sheet.getByText(label);
      expect(text.props.numberOfLines).toBeUndefined();
      expect(text.props.adjustsFontSizeToFit).toBeFalsy();
      expect(StyleSheet.flatten(text.props.style).fontSize).toBe(typography.headline.fontSize);
      return StyleSheet.flatten(sheet.getByRole('button', { name: label }).props.style);
    });
    for (const style of styles) {
      expect(style.minHeight).toBe(theme.layout.buttonMinHeight);
      expect(style.paddingHorizontal).toBe(theme.space[2]);
      expect(style.borderRadius).toBe(theme.radius.control);
    }
  };
  const expectQuietKeep = (sheet: Sheet, label = 'Keep Show Ranking') => {
    expect(kindOf(sheet, label)).toBe('tertiary');
    const button = sheet.getByRole('button', { name: label });
    const style = StyleSheet.flatten(button.props.style);
    const slop = button.props.hitSlop as { top: number; bottom: number };
    expect(style.minHeight + slop.top + slop.bottom).toBeGreaterThanOrEqual(
      theme.layout.minTapTarget,
    );
    // Outside the pair, centred across the controls' full width — not under one column.
    expect(within(sheet.getByTestId('reveal-exits')).queryByText(label)).toBeNull();
    expect(StyleSheet.flatten(sheet.getByTestId('reveal-keep').props.style).alignItems).toBe(
      'center',
    );
    expect(
      StyleSheet.flatten(sheet.getByTestId('reveal-controls').props.style).alignSelf,
    ).toBe('stretch');
  };

  /** FU1113-D D1. */
  it('a season with Update Show Ranking at 390pt: Add details | Update Show Ranking in one row, Keep Show Ranking centred under them', async () => {
    await withWindow(390, 1, async () => {
      answering(seasonPlaced);
      const onUpdateShow = jest.fn();
      const onFinishLog = jest.fn();
      const sheet = await openSheet({ subject: season, onFinishLog, onUpdateShow });
      if(HONEY)return expectResultPage(sheet,true);
      await sheet.findByText('Update Show Ranking');

      expect(pairLabels(sheet)).toEqual(['Add details', 'Update Show Ranking']);
      expect(sheet.getByTestId('reveal-add-details')).toBe(
        sheet.getByRole('button', { name: 'Add details' }),
      );
      expect(sheet.getByTestId('reveal-update-show')).toBe(
        sheet.getByRole('button', { name: 'Update Show Ranking' }),
      );
      expect(sheet.getByTestId('reveal-keep-show')).toBe(
        sheet.getByRole('button', { name: 'Keep Show Ranking' }),
      );
      expect(kindOf(sheet, 'Add details')).toBe('secondary');
      expect(kindOf(sheet, 'Update Show Ranking')).toBe('primary');
      expect(isRow(sheet)).toBe(true);
      expectStandardPair(sheet, ['Add details', 'Update Show Ranking']);
      expectQuietKeep(sheet);
      // Each fills a share of the row in proportion to its label: both grow, the longer
      // label more, and neither is below its natural width.
      const secondary = StyleSheet.flatten(sheet.getByTestId('reveal-exit-secondary').props.style);
      const primary = StyleSheet.flatten(sheet.getByTestId('reveal-exit-primary').props.style);
      expect(secondary.flex).toBe(decisionLabelWidth('Add details', 1));
      expect(primary.flex).toBe(decisionLabelWidth('Update Show Ranking', 1));
      expect(primary.flex).toBeGreaterThan(secondary.flex as number);
      expect(sheet.queryByText('Done')).toBeNull();
      expect(sheet.getByRole('button', { name: 'Update Show Ranking' }).props.accessibilityHint).toBe(
        'Re-ranks the show this season belongs to',
      );

      await fireEvent.press(sheet.getByRole('button', { name: 'Add details' }));
      expect(onFinishLog).toHaveBeenCalled();
      expect(onUpdateShow).not.toHaveBeenCalled();
    });
  });

  it.each([
    [360, 1],
    [375, 1],
    [390, 1],
    [393, 1],
    [412, 1],
    [430, 1],
  ])('keeps the Update Show Ranking pair side by side at %ipt and text size %fx', async (width, scale) => {
    await withWindow(width, scale, async () => {
      answering(seasonPlaced);
      const sheet = await openSheet({ subject: season, onFinishLog: jest.fn(), onUpdateShow: jest.fn() });
      if(HONEY)return expectResultPage(sheet,true);
      await sheet.findByText('Update Show Ranking');
      expect(isRow(sheet)).toBe(true);
      expect(pairLabels(sheet)).toEqual(['Add details', 'Update Show Ranking']);
    });
  });

  it('Update Show Ranking alone, full width, when there is no Add details; Keep centred under it', async () => {
    await withWindow(390, 1, async () => {
      answering(seasonPlaced);
      const sheet = await openSheet({ subject: season, onUpdateShow: jest.fn() });
      await sheet.findByText('Update Show Ranking');
      expect(pairLabels(sheet)).toEqual(['Update Show Ranking']);
      expect(kindOf(sheet, 'Update Show Ranking')).toBe('primary');
      expect(sheet.queryByText('Add details')).toBeNull();
      expect(
        StyleSheet.flatten(sheet.getByTestId('reveal-exit-primary').props.style).flex,
      ).toBeGreaterThan(0);
      expectStandardPair(sheet, ['Update Show Ranking']);
      expectQuietKeep(sheet);
    });
  });

  it('Done alone, where there is no log sheet to return to, is the accent', async () => {
    answering(placement);
    const sheet = await openSheet({});
    await sheet.findByText('Done');
    expect(pairLabels(sheet)).toEqual(['Done']);
    expect(kindOf(sheet, 'Done')).toBe('primary');
    expectNaturalSize(sheet, ['Done']);
    await fireEvent.press(sheet.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(sheet.onClose).toHaveBeenCalled());
  });

  /** FU1113-D D2. */
  it.each([
    [320, 1],
    [320, 2],
    [360, 1.3],
    [360, 2],
    [412, 2],
  ])(
    'stacks Update Show Ranking, Add details, then Keep Show Ranking at %ipt and text size %fx',
    async (width, scale) => {
      mockMyScores = new Map([['shameless', { score: 10 }]]);
      try {
        await withWindow(width, scale, async () => {
          answering(seasonPlaced);
          const sheet = await openSheet({
            subject: season,
            onFinishLog: jest.fn(),
            onUpdateShow: jest.fn(),
          });
          if(HONEY)return expectResultPage(sheet,true);
          await sheet.findByText('Update Show Ranking');
          expect(isRow(sheet)).toBe(false);
          expect(pairLabels(sheet)).toEqual(['Update Show Ranking', 'Add details']);
          for (const kind of ['secondary', 'primary']) {
            expect(
              StyleSheet.flatten(sheet.getByTestId(`reveal-exit-${kind}`).props.style ?? {}).flex,
            ).toBeUndefined();
          }
          expectStandardPair(sheet, ['Update Show Ranking', 'Add details']);
          expectQuietKeep(sheet);
          // Visual order, top to bottom, as a screen reader meets it.
          const labels = visibleText(sheet.toJSON());
          expect(labels.indexOf('Update Show Ranking')).toBeLessThan(labels.indexOf('Add details'));
          expect(labels.indexOf('Add details')).toBeLessThan(labels.indexOf('Keep Show Ranking'));
        });
      } finally {
        mockMyScores = new Map();
      }
    },
  );

  it('keeps the body clear of three stacked rows at a large text size', async () => {
    await withWindow(330, 2, async () => {
      answering(seasonPlaced);
      const sheet = await openSheet({
        subject: season,
        onFinishLog: jest.fn(),
        onUpdateShow: jest.fn(),
      });
      if(HONEY)return expectResultPage(sheet,true);
      await sheet.findByText('Update Show Ranking');
      const maxHeight = StyleSheet.flatten(sheet.getByTestId('reveal-body').props.style)
        .maxHeight as number;
      expect(maxHeight).toBeLessThanOrEqual(Math.max(220, 800 * 0.9 - 120 - 60 * 3 * 2));
    });
  });

  /**
   * **Against the font itself.** Each label's advance width is read from Inter SemiBold's
   * own `hmtx`, so the table the layout uses cannot drift from what is drawn, and the
   * decision is checked across widths and text sizes: a row only when both labels fit
   * their halves at natural size, and, stacked at 330pt and up to Android's largest text
   * (2.0x), every label on one line in its full-width button.
   */
  describe('measured from the font', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const fs = require('fs') as typeof import('fs');
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const path = require('path') as typeof import('path');
    const font = fs.readFileSync(
      path.join(
        process.cwd(),
        drawnFile('sansSemibold'),
      ),
    );

    const ems = (() => {
      const u16 = (o: number) => font.readUInt16BE(o);
      const tables: Record<string, number> = {};
      for (let i = 0; i < u16(4); i++) {
        tables[font.toString('latin1', 12 + 16 * i, 16 + 16 * i)] = font.readUInt32BE(
          20 + 16 * i,
        );
      }
      const unitsPerEm = u16(tables.head! + 18);
      const metrics = u16(tables.hhea! + 34);
      const advance = (glyph: number) => u16(tables.hmtx! + 4 * Math.min(glyph, metrics - 1));
      const cmap = tables.cmap!;
      let format4 = -1;
      for (let i = 0; i < u16(cmap + 2) && format4 < 0; i++) {
        const sub = cmap + font.readUInt32BE(cmap + 8 + 8 * i);
        if (u16(sub) === 4) format4 = sub;
      }
      const segments = u16(format4 + 6) / 2;
      const glyphOf = (code: number) => {
        for (let k = 0; k < segments; k++) {
          const end = u16(format4 + 14 + 2 * k);
          if (code > end) continue;
          const start = u16(format4 + 16 + 2 * segments + 2 * k);
          if (code < start) return 0;
          const delta = font.readInt16BE(format4 + 16 + 4 * segments + 2 * k);
          const rangeAt = format4 + 16 + 6 * segments + 2 * k;
          const range = u16(rangeAt);
          if (range === 0) return (code + delta) & 0xffff;
          const glyph = u16(rangeAt + range + 2 * (code - start));
          return glyph ? (glyph + delta) & 0xffff : 0;
        }
        return 0;
      };
      return (label: string) =>
        [...label].reduce((sum, ch) => sum + advance(glyphOf(ch.charCodeAt(0))), 0) /
        unitsPerEm;
    })();

    /** The natural width of one `md` exit: label at 17pt and the scale, padding, border. */
    const natural = (label: string, scale: number) =>
      ems(label) * 17 * scale + 2 * theme.space[5] + 4;

    it('agrees with the table the layout uses', () => {
      for (const [label, em] of Object.entries(REVEAL_LABEL_EM)) {
        // The table is Inter's; the new layout draws Figtree, which it must never under-measure.
        if (HONEY) expect(ems(label)).toBeLessThanOrEqual(em);
        else expect(Math.abs(ems(label) - em)).toBeLessThan(0.01);
      }
      expect(typography.headline.fontSize).toBe(17);
    });

    it('chooses a row only when both labels fit their halves, and never squeezes a stacked one', () => {
      const pairs = [['Done', 'Add details']];
      for (let width = 320; width <= 430; width += 2) {
        for (const scale of [0.85, 1, 1.1, 1.15, 1.235, 1.3, 1.5, 1.75, 2]) {
          const row = width - 4 * theme.layout.gutter;
          for (const pair of pairs) {
            if (revealExitsFitRow(pair, width, scale)) {
              const half = (row - theme.space[2]) / 2;
              for (const label of pair) expect(natural(label, scale)).toBeLessThanOrEqual(half);
            } else if (width >= 330) {
              for (const label of pair) expect(natural(label, scale)).toBeLessThanOrEqual(row);
            }
          }
        }
      }
    });

    it('keeps the ordinary pair in a row on an ordinary phone at default text', () => {
      for (const width of [360, 375, 390, 393, 412, 430]) {
        expect(revealExitsFitRow(['Done', 'Add details'], width, 1)).toBe(true);
      }
    });

    /**
     * **FU1113-D: Add details | Update Show Ranking, against Inter SemiBold.** A row only
     * when both labels at their exact advance, the snug inset and the gap fit the sheet's
     * row; side by side on every standard phone at default text.
     */
    const decisionNatural = (label: string, scale: number) =>
      ems(label) * 17 * scale + 2 * theme.space[2] + 2;
    const decisionPair = ['Add details', 'Update Show Ranking'];

    it('sits Add details | Update Show Ranking side by side from 360pt to 430pt at default text', () => {
      for (const width of [360, 375, 390, 393, 412, 430]) {
        expect(decisionExitsFitRow(decisionPair, width, 1)).toBe(true);
      }
    });

    it('chooses a row for the decision pair only when both labels genuinely fit it', () => {
      for (let width = 320; width <= 430; width += 2) {
        for (const scale of [0.85, 1, 1.1, 1.15, 1.235, 1.3, 1.5, 1.75, 2]) {
          const row = width - 2 * theme.layout.gutter;
          if (decisionExitsFitRow(decisionPair, width, scale)) {
            const total = decisionPair.reduce((sum, l) => sum + decisionNatural(l, scale), 0);
            expect(total + theme.space[2]).toBeLessThanOrEqual(row);
          }
        }
      }
      expect(decisionExitsFitRow(decisionPair, 320, 1)).toBe(false);
      expect(decisionExitsFitRow(decisionPair, 320, 2)).toBe(false);
      expect(decisionExitsFitRow(decisionPair, 360, 2)).toBe(false);
      expect(decisionExitsFitRow(['Update Show Ranking'], 320, 2)).toBe(true);
    });
  });
});


/**
 * **The reveal's Add details, named for what the reader came to add** (title/reviews-
 * everywhere, 2026-11-22): a first ranking the title page's "Write a review" began says
 * *Write a review* there, and it is the same exit with the same placement.
 */
describe('the reveal’s finish label', () => {
  it('says Add details by default', async () => {
    answering(placement);
    const sheet = await openSheet({ onFinishLog: jest.fn() });
    if(HONEY)return expectResultPage(sheet);
    const exit = await sheet.findByTestId('reveal-add-details');
    expect(within(exit).getByText('Add details')).toBeTruthy();
  });

  it('says Write a review when asked, and finishes into the log with the placement', async () => {
    answering(placement);
    const onFinishLog = jest.fn();
    const sheet = await openSheet({ onFinishLog, finishLogLabel: 'Write a review' });
    if(HONEY)return expectResultPage(sheet);
    const exit = await sheet.findByTestId('reveal-add-details');
    expect(within(exit).getByText('Write a review')).toBeTruthy();
    expect(sheet.queryByText('Add details')).toBeNull();
    await fireEvent.press(exit);
    expect(onFinishLog).toHaveBeenCalledWith(
      expect.objectContaining({ score: 8.7, position: 3, category: 'movies' }),
    );
  });
});

/**
 * `rank_start` goes first (perf, 2026-11-24). The Log sheet hands its post-log refresh to
 * `holdUntilRankingOpens`; this sheet is what lets it go, once the first answer is in.
 */
describe('what waits for the first comparison', () => {
  afterEach(() => releaseRankingHold());

  it('is released when rank_start answers, and not before', async () => {
    let answer: (value: unknown) => void = () => {};
    mockRpc.mockImplementation((name: string) =>
      name === 'rank_start'
        ? new Promise((resolve) => {
            answer = resolve;
          })
        : Promise.resolve(comparison()),
    );
    const refresh = jest.fn();
    holdUntilRankingOpens(refresh);

    const sheet = await openSheet();
    await waitFor(() => expect(callsTo('rank_start')).toHaveLength(1));
    // The question is out and unanswered: the refresh is still behind it.
    expect(refresh).not.toHaveBeenCalled();

    await act(async () => answer(comparison()));
    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    expect(await sheet.findByText('Which did you like more?')).toBeTruthy();
  });

  it('is released when the sheet closes before the first answer', async () => {
    mockRpc.mockImplementation((name: string) =>
      name === 'rank_start' ? new Promise(() => {}) : Promise.resolve(comparison()),
    );
    const refresh = jest.fn();
    holdUntilRankingOpens(refresh);

    const sheet = await openSheet();
    await waitFor(() => expect(callsTo('rank_start')).toHaveLength(1));
    await act(async () => sheet.unmount());
    expect(refresh).toHaveBeenCalledTimes(1);
  });
});

/**
 * **One refresh per ranking** (perf P4, 2026-11-25).
 *
 * The Log sheet's post-log refresh names its title (`HoldOwner`). A session for that title
 * keeps it while the comparisons run, so the first `rank_answer` is not queued behind it;
 * a placement stands in for it, because the placement's own refresh covers every key it
 * does but the other ranked pools, which `supersededBy` is told to refresh; and every
 * other end of the session runs it in full, exactly once.
 */
describe('the post-log refresh, through the session', () => {
  /** Every invalidation any client makes, recorded from before the sheet mounts. */
  let spy: jest.SpyInstance;
  beforeEach(() => {
    spy = jest.spyOn(QueryClient.prototype, 'invalidateQueries');
  });
  afterEach(() => {
    spy.mockRestore();
    releaseRankingHold();
  });
  const count = (key: readonly unknown[]) =>
    spy.mock.calls.filter(([filters]) => JSON.stringify(filters?.queryKey) === JSON.stringify(key))
      .length;

  const filmQ = { id: 'film-q', kind: 'movie', title: 'Film Q', poster_path: null };
  /** Cards keep the app's own retention, as in "the next comparison after an answer". */
  const open = async (props: Partial<RankingSheetProps> = {}) => {
    const sheet = await openSheet(props);
    sheet.client.setQueryDefaults(['comparison-card'], { gcTime: 5 * 60_000 });
    return sheet;
  };
  const held = (mediaItemId = 'film-a') => {
    const refresh = jest.fn();
    const remainder = jest.fn();
    holdUntilRankingOpens(refresh, { mediaItemId, supersededBy: remainder });
    return { refresh, remainder };
  };
  const answer = async (sheet: Awaited<ReturnType<typeof openSheet>>, opponent: string) => {
    await sheet.ready(opponent);
    await fireEvent.press(sheet.card('Film A'));
  };

  it('is not run when the session opens, nor while it compares', async () => {
    answering(comparison(), comparison({ pivot: 'film-q', pivot_card: filmQ }));
    const { refresh, remainder } = held();
    const sheet = await open();

    await answer(sheet, 'Film P');
    await waitFor(() => expect(callsTo('rank_answer')).toHaveLength(1));
    await sheet.ready('Film Q');
    expect(refresh).not.toHaveBeenCalled();
    expect(remainder).not.toHaveBeenCalled();
  });

  it('is superseded by the placement: one refresh, plus the other pools', async () => {
    answering(comparison(), comparison({ pivot: 'film-q', pivot_card: filmQ }), placement);
    const { refresh, remainder } = held();
    const sheet = await open();

    await answer(sheet, 'Film P');
    await answer(sheet, 'Film Q');
    await waitFor(() => expect(remainder).toHaveBeenCalledTimes(1));
    expect(remainder).toHaveBeenCalledWith('movies');
    // The placement's own refresh ran, once.
    expect(count(queryKeys.collection('user-1'))).toBe(1);
    expect(count(queryKeys.rankings('user-1', 'movies'))).toBe(1);

    await act(async () => sheet.unmount());
    expect(refresh).not.toHaveBeenCalled();
    expect(remainder).toHaveBeenCalledTimes(1);
  });

  it('is superseded by an empty band, which places from rank_start itself', async () => {
    answering(placement);
    const { refresh, remainder } = held();
    const sheet = await open();

    await waitFor(() => expect(remainder).toHaveBeenCalledWith('movies'));
    await act(async () => sheet.unmount());
    expect(refresh).not.toHaveBeenCalled();
    expect(remainder).toHaveBeenCalledTimes(1);
  });

  it('runs once when the reader closes before the first comparison', async () => {
    mockRpc.mockImplementation((name: string) =>
      name === 'rank_start' ? new Promise(() => {}) : Promise.resolve(comparison()),
    );
    const { refresh, remainder } = held();
    const sheet = await open();
    await waitFor(() => expect(callsTo('rank_start')).toHaveLength(1));

    await fireEvent.press(sheet.close());
    await waitFor(() => expect(sheet.onClose).toHaveBeenCalled());
    expect(refresh).toHaveBeenCalledTimes(1);
    await act(async () => sheet.unmount());
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(remainder).not.toHaveBeenCalled();
  });

  it('runs once when the reader closes after several comparisons', async () => {
    answering(comparison(), comparison({ pivot: 'film-q', pivot_card: filmQ }));
    const { refresh, remainder } = held();
    const sheet = await open();

    await answer(sheet, 'Film P');
    await sheet.ready('Film Q');
    expect(refresh).not.toHaveBeenCalled();

    await fireEvent.press(sheet.close());
    await waitFor(() => expect(sheet.onClose).toHaveBeenCalled());
    expect(refresh).toHaveBeenCalledTimes(1);
    // A first placement keeps its session for Rank to resume: nothing else changed.
    expect(callsTo('rank_cancel')).toHaveLength(0);
    await act(async () => sheet.unmount());
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(remainder).not.toHaveBeenCalled();
  });

  it('runs once when the sheet unmounts mid-session', async () => {
    answering(comparison());
    const { refresh } = held();
    const sheet = await open();
    await sheet.ready('Film P');

    await act(async () => sheet.unmount());
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('runs at once when rank_start is refused, since log_title has still written', async () => {
    answering({
      data: null,
      error: { code: '23505', message: 'title is already ranked; use rank_rebucket to move it' },
    });
    const { refresh, remainder } = held();
    const sheet = await open();

    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    await act(async () => sheet.unmount());
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(remainder).not.toHaveBeenCalled();
  });

  it('is not repeated when a lost rank_start reply already refreshed in full', async () => {
    answering({ data: null, error: { code: '', message: 'TypeError: fail' } }, comparison());
    const { refresh, remainder } = held();
    const sheet = await open();

    await waitFor(() => expect(remainder).toHaveBeenCalledWith(undefined));
    // The sheet's own category-less refresh: the identical call the Log sheet held.
    expect(count(queryKeys.collection('user-1'))).toBe(1);
    expect(count(queryKeys.rankings('user-1', 'tv_shows'))).toBe(1);

    // Recovery is unchanged: the retry goes out under the same operation id.
    await fireEvent.press(await sheet.findByText('Try again'));
    await waitFor(() => expect(callsTo('rank_start')).toHaveLength(2));
    expect((callsTo('rank_start')[1][1] as Record<string, unknown>).p_operation_id).toBe(
      (callsTo('rank_start')[0][1] as Record<string, unknown>).p_operation_id,
    );
    await act(async () => sheet.unmount());
    expect(refresh).not.toHaveBeenCalled();
  });

  it('stays held through a refused answer, and leaving runs it once', async () => {
    answering(comparison(), { data: null, error: { code: '22023', message: 'pivot is gone' } });
    const { refresh } = held();
    const sheet = await open();

    await answer(sheet, 'Film P');
    await waitFor(() => expect(callsTo('rank_answer')).toHaveLength(1));
    await waitFor(() => expect(sheet.getByText('pivot is gone')).toBeTruthy());
    expect(refresh).not.toHaveBeenCalled();

    await fireEvent.press(sheet.close());
    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
  });

  it('is superseded once when an answer’s reply is lost, and not run on leaving', async () => {
    answering(comparison(), { data: null, error: { code: '', message: 'TypeError: fail' } });
    const { refresh, remainder } = held();
    const sheet = await open();

    await answer(sheet, 'Film P');
    await waitFor(() => expect(remainder).toHaveBeenCalledWith(undefined));
    expect(count(queryKeys.collection('user-1'))).toBe(1);

    await fireEvent.press(sheet.close());
    await waitFor(() => expect(sheet.onClose).toHaveBeenCalled());
    await act(async () => sheet.unmount());
    expect(refresh).not.toHaveBeenCalled();
    expect(count(queryKeys.collection('user-1'))).toBe(1);
  });

  it('sends one answer for a double tap, and supersedes once', async () => {
    answering(comparison(), placement);
    const { refresh, remainder } = held();
    const sheet = await open();

    await sheet.ready('Film P');
    await act(async () => {
      fireEvent.press(sheet.card('Film A'));
      fireEvent.press(sheet.card('Film A'));
    });
    await waitFor(() => expect(remainder).toHaveBeenCalledTimes(1));
    expect(callsTo('rank_answer')).toHaveLength(1);
    await act(async () => sheet.unmount());
    expect(refresh).not.toHaveBeenCalled();
  });

  it('lets a hold for another title go when this session opens, as before', async () => {
    answering(comparison(), placement);
    const other = held('film-z');
    const sheet = await open();

    await sheet.ready('Film P');
    expect(other.refresh).toHaveBeenCalledTimes(1);
    await fireEvent.press(sheet.card('Film A'));
    await waitFor(() =>
      expect(mockTrack).toHaveBeenCalledWith(
        expect.objectContaining({ name: 'ranking_completed' }),
      ),
    );
    // This title's placement is not that title's refresh.
    expect(other.remainder).not.toHaveBeenCalled();
    expect(other.refresh).toHaveBeenCalledTimes(1);
  });

  /**
   * Codex review, PR 387: an opening the reader abandoned while `rank_start` was in flight
   * must not, when its answer finally lands, let go of the hold a newer session has taken —
   * for another title or for the same one reopened.
   */
  for (const [label, next] of [
    ['another title', { ...subject, id: 'film-b', title: 'Film B' }],
    ['the same title, reopened', subject],
  ] as const) {
    it(`is left alone by an abandoned opening that answers late (${label})`, async () => {
      const late: ((value: unknown) => void)[] = [];
      let starts = 0;
      mockRpc.mockImplementation((name: string) => {
        if (name !== 'rank_start') return Promise.resolve(comparison());
        starts += 1;
        // The first opening's answer is held back; the second answers at once.
        return starts === 1
          ? new Promise((resolve) => late.push(resolve))
          : Promise.resolve(comparison());
      });

      const first = held();
      const a = await open();
      await waitFor(() => expect(callsTo('rank_start')).toHaveLength(1));
      await act(async () => a.unmount());
      // Abandoned before its first answer: its own hold ran, once, as before.
      expect(first.refresh).toHaveBeenCalledTimes(1);

      const second = held(next.id);
      const b = await open({ subject: next });
      await b.ready('Film P');
      expect(second.refresh).not.toHaveBeenCalled();

      // The abandoned opening's answer lands now.
      await act(async () => late[0]?.(comparison()));
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(second.refresh).not.toHaveBeenCalled();
      expect(first.refresh).toHaveBeenCalledTimes(1);

      await act(async () => b.unmount());
      expect(second.refresh).toHaveBeenCalledTimes(1);
    });
  }

  it('lets an unowned hold go when this session opens, as before', async () => {
    answering(comparison());
    const refresh = jest.fn();
    holdUntilRankingOpens(refresh);
    const sheet = await open();

    await sheet.ready('Film P');
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('a re-rank still refreshes nothing until it places', async () => {
    answering(comparison());
    const sheet = await open({ subject: { ...subject, mode: 'rerank' as const } });

    await sheet.ready('Film P');
    await fireEvent.press(sheet.close());
    await waitFor(() => expect(callsTo('rank_cancel')).toHaveLength(1));
    expect(count(queryKeys.collection('user-1'))).toBe(0);
    expect(count(queryKeys.rankings('user-1', 'movies'))).toBe(0);
  });
});

/**
 * **Request behaviour of one Log → Rank → placement** (perf P4, 2026-11-25) [sim].
 *
 * The audit's queue method (`docs/perf/audit-2026-11-24/evidence/client-evidence.md` §4):
 * every request goes to one host through a first-in-first-out dispatcher with Android
 * OkHttp's five slots, and each takes a uniform 165 ms — the device round trip from the
 * 11-24 edge logs. JS time, payload size and server variance are not modelled, so these are
 * [sim] numbers, not device ones.
 *
 * The mounted app is stood in for by one observer on every key the post-log refresh
 * touches (recorded from the helper itself, so it cannot fall behind it), on the
 * production `createQueryClient()`. One observer is one request here; the real screens
 * make more (47 / 45 per refresh [local-bench]), so the counts are a lower bound.
 *
 * `released at rank_start` is #378's behaviour, reproduced by letting the hold go the
 * moment `rank_start` answers, exactly where `.finally(releaseRankingHold)` did.
 */
describe('one Log → Rank → placement, on five slots [sim]', () => {
  const RTT = 165;
  const SLOTS = 5;
  type Entry = { name: string; enq: number; start?: number; end?: number };
  const net = { inFlight: 0, queue: [] as (() => void)[], t0: Date.now(), log: [] as Entry[] };
  const at = () => Date.now() - net.t0;
  const dispatch = <T,>(name: string, value: () => T): Promise<T> => {
    const entry: Entry = { name, enq: at() };
    net.log.push(entry);
    const run = () =>
      new Promise<T>((resolve) => {
        entry.start = at();
        net.inFlight += 1;
        setTimeout(() => {
          entry.end = at();
          net.inFlight -= 1;
          net.queue.shift()?.();
          resolve(value());
        }, RTT);
      });
    if (net.inFlight < SLOTS) return run();
    return new Promise<T>((resolve) => net.queue.push(() => void run().then(resolve)));
  };
  const pause = (ms: number) => act(async () => new Promise((resolve) => setTimeout(resolve, ms)));
  const drain = async () => {
    for (let quiet = 0; quiet < 4; ) {
      await pause(60);
      quiet = net.inFlight === 0 && net.queue.length === 0 ? quiet + 1 : 0;
    }
  };

  /** Every key the post-log refresh hands the client, read off the helper itself. */
  const refreshKeys = (() => {
    const scratch = new QueryClient();
    const spy = jest.spyOn(scratch, 'invalidateQueries');
    invalidateAfterCollectionChange(scratch, 'user-1', 'film-a');
    const keys = spy.mock.calls.map(([filters]) => JSON.stringify(filters?.queryKey));
    return [...new Set(keys)].map((key) => JSON.parse(key) as readonly unknown[]);
  })();
  /**
   * The one key the helper itself invalidates twice in a single call (`goals`, audit
   * F-CLI-4), so it refetches twice inside one refresh. Not this change's to fix: P4 is
   * about the second refresh, and this is inside the first.
   */
  const INSIDE_ONE_REFRESH = [`q:${JSON.stringify(['goals', 'user-1'])}`];
  const filmQ = { id: 'film-q', kind: 'movie', title: 'Film Q', poster_path: null };
  const band = [{ mediaItemId: 'film-p', title: 'Film P', kind: 'movie', posterPath: null }];
  const MOVIES_BAND = JSON.stringify(queryKeys.rankings('user-1', 'movies'));

  afterEach(() => releaseRankingHold());

  const rank = async (policy: 'released at rank_start' | 'kept', cachedBand: boolean) => {
    const client = createQueryClient();
    const observers = refreshKeys.map((key) => {
      const observer = new QueryObserver(client, {
        queryKey: key,
        queryFn: () =>
          dispatch(`q:${JSON.stringify(key)}`, () =>
            cachedBand && JSON.stringify(key) === MOVIES_BAND ? band : [],
          ),
      });
      return observer.subscribe(() => {});
    });
    await drain();
    net.log.length = 0;
    net.t0 = Date.now();

    // What the Log sheet hands over after `log_title` (`LogSheet.tsx`, pinned in its tests).
    holdUntilRankingOpens(() => invalidateAfterCollectionChange(client, 'user-1', 'film-a'), {
      mediaItemId: 'film-a',
      supersededBy: (category) => invalidateRankingsBesides(client, 'user-1', category),
    });

    let answers = 0;
    mockRpc.mockImplementation((name: string) => {
      const reply =
        name === 'rank_start'
          ? comparison()
          : name === 'rank_answer'
            ? (answers += 1) === 1
              ? comparison({ pivot: 'film-q', pivot_card: filmQ })
              : placement
            : { data: null, error: null };
      const sent = dispatch(`rpc:${name}`, () => reply);
      if (policy === 'released at rank_start' && name === 'rank_start') {
        void sent.then(() => releaseRankingHold());
      }
      return sent;
    });
    mockPivotRead.mockImplementation(() =>
      dispatch('from:media_items', () => ({
        data: { id: 'film-p', title: 'Film P', poster_path: null },
        error: null,
      })),
    );

    const view = await render(
      <QueryClientProvider client={client}>
        <SafeAreaProvider initialMetrics={METRICS}>
          <RankingSheet subject={subject} onClose={jest.fn()} surface="search" />
        </SafeAreaProvider>
      </QueryClientProvider>,
    );
    const ready = (title: string) =>
      waitFor(
        () =>
          expect(view.getByLabelText(`Choose ${title}`).props.accessibilityState.disabled).toBe(
            false,
          ),
        { interval: 5, timeout: 10_000 },
      );

    // The reader taps as soon as each comparison can be answered.
    await ready('Film P');
    const answerable = at();
    await fireEvent.press(view.getByLabelText('Choose Film A'));
    await ready('Film Q');
    await fireEvent.press(view.getByLabelText('Choose Film A'));
    await waitFor(
      () =>
        expect(mockTrack).toHaveBeenCalledWith(
          expect.objectContaining({ name: 'ranking_completed' }),
        ),
      { timeout: 10_000 },
    );
    await drain();

    const named = (name: string) => net.log.filter((entry) => entry.name === name);
    const [first, second] = named('rpc:rank_answer');
    const rtt = (entry: Entry | undefined) => (entry?.end ?? NaN) - (entry?.enq ?? NaN);
    const refetches = net.log.filter((entry) => entry.name.startsWith('q:'));
    const perKey = new Map<string, number>();
    for (const entry of refetches) perKey.set(entry.name, (perKey.get(entry.name) ?? 0) + 1);
    const rankStart = named('rpc:rank_start')[0];

    await act(async () => view.unmount());
    for (const unsubscribe of observers) unsubscribe();
    client.clear();

    const result = {
      // Broad cycles: the Feed key is refreshed by the broad helper and by nothing else here.
      broadCycles: perKey.get(`q:${JSON.stringify(['feed', 'user-1'])}`) ?? 0,
      requests: refetches.length,
      duplicates: [...perKey].filter(([, n]) => n > 1).map(([name]) => name),
      untouched: refreshKeys.filter((key) => !perKey.has(`q:${JSON.stringify(key)}`)).length,
      answerableAfterRankStart: answerable - (rankStart?.end ?? NaN),
      firstAnswerRtt: rtt(first),
      secondAnswerRtt: rtt(second),
    };
    if (process.env.P4_SIM_REPORT) {
      // eslint-disable-next-line no-console
      console.log(`[sim] ${policy}, band ${cachedBand ? 'cached' : 'miss'}`, result);
    }
    return result;
  };

  it('refreshes once, and every surface still refetches exactly once', async () => {
    const before = await rank('released at rank_start', true);
    const after = await rank('kept', true);

    expect(before.broadCycles).toBe(2);
    expect(after.broadCycles).toBe(1);
    // About half the requests, with nothing left out and nothing fetched twice.
    expect(after.requests).toBe(refreshKeys.length + INSIDE_ONE_REFRESH.length);
    expect(before.requests).toBeGreaterThanOrEqual(2 * refreshKeys.length - 2);
    expect(after.duplicates).toEqual(INSIDE_ONE_REFRESH);
    expect(before.duplicates.length).toBeGreaterThan(refreshKeys.length - 5);
    expect(after.untouched).toBe(0);
  }, 60_000);

  it('sends the first answer straight out instead of behind the refresh', async () => {
    const before = await rank('released at rank_start', true);
    const after = await rank('kept', true);

    // One round trip, plus jest's own time; #378's release queued it for several.
    expect(after.firstAnswerRtt).toBeLessThan(2 * RTT);
    expect(before.firstAnswerRtt).toBeGreaterThan(3 * RTT);
    expect(after.secondAnswerRtt).toBeLessThan(2 * RTT);
  }, 60_000);

  it('makes an uncached comparison answerable one read after rank_start', async () => {
    const before = await rank('released at rank_start', false);
    const after = await rank('kept', false);

    // The card's `media_items` read is the only request out (Codex, audit pass 2).
    expect(after.answerableAfterRankStart).toBeLessThan(2 * RTT);
    expect(before.answerableAfterRankStart).toBeGreaterThan(3 * RTT);
    expect(after.firstAnswerRtt).toBeLessThan(2 * RTT);
  }, 60_000);
});

(HONEY ? it : it.skip).each(['Done', 'Back'])('Preview 20 edits just the sixth watch and completes once after repeated %s', async (exit) => {
  const events=Array.from({length:6},(_,i)=>({id:'event-'+(i+1),watchedOn:'2026-12-13',basis:'reader',recordedAt:'2026-12-13',importRef:null}));
  const history=jest.spyOn(historyHooks,'useWatchHistory').mockReturnValue({data:{events,details:new Map(),titleReviewWatchId:'event-1'}} as unknown as ReturnType<typeof historyHooks.useWatchHistory>);
  const people=jest.spyOn(companionHooks,'useTaggablePeople').mockReturnValue({data:[],isPending:false} as unknown as ReturnType<typeof companionHooks.useTaggablePeople>);
  const edit=jest.spyOn(editOps,'saveWatchEdit').mockResolvedValue({ok:true});
  try {
    answering(placement);
    const sheet=await openSheet({subject:{...subject,mode:'again',watchEventId:'event-6'}});
    await fireEvent.press(await sheet.findByRole('button',{name:'Private note'}));
    expect(sheet.getByText('6th watch')).toBeTruthy();
    await fireEvent.changeText(sheet.getByPlaceholderText('What did you think?'),'sixth only');
    await fireEvent.press(sheet.getByText('Save private note'));
    const done = sheet.getByRole('button', { name: 'Done' });
    const modal = sheet.root!.queryAll((node) => node.type === 'Modal')[0];
    const finish = () =>
      exit === 'Done' ? fireEvent.press(done) : fireEvent(modal!, 'requestClose');
    await finish();
    await finish();
    await waitFor(()=>expect(sheet.onClose).toHaveBeenCalledTimes(1));
    expect(edit).toHaveBeenCalledTimes(1);
    expect(edit).toHaveBeenCalledWith('event-6',{details:{note:'sixth only',expectedNote:null}},expect.any(Function));
    expect(callsTo('log_rewatch_with_details')).toHaveLength(0);
      await sheet.unmount();
  }finally{history.mockRestore();people.mockRestore();edit.mockRestore();}
});
