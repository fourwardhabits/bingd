import {watchLabel as viewingLabel} from '../feed/activity';
import {RankReceipt} from '../collection/RankReceipt';
import {LogPageHead} from '../collection/LogPageHead';
import {WatchEditor} from '../watch-history/WatchRow';
import {saveWatchEdit} from '../watch-history/save-edit';
import {useWatchHistory} from '../watch-history/use-watch-history';
import {useTaggablePeople} from '../collection/use-companions';
import { Ionicons } from '@expo/vector-icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';

import { useCurrentProfile } from '@/features/auth';
import {
  trackCelebrations,
  useCelebrationHandoff,
} from '@/features/awards/celebration-queue';
import { awardAnnouncement } from '@/features/awards/announcement';
import { AwardBadge } from '@/features/awards/AwardBadge';
import { badgeFor } from '@/features/awards/badges';
import { useNewUnlocks } from '@/features/awards/use-new-unlocks';
import { useStreakAdvance } from '@/features/streaks/use-streak-advance';
import {
  formatGenreRank,
  shownGenreRanksFor,
  TOP_RANK_SHOWN,
} from '@/features/collection/genre-rank';
import { neighboursFor } from '@/features/collection/rank-neighbours';
import { formatScore, revealFloor, type Bucket } from '@/features/collection/score';
import { useMyScores } from '@/features/collection/use-score';
import { KEEP_SHOW_RANKING, UPDATE_SHOW_RANKING } from './show-decision-labels';
import {
  asRankingCategory,
  CATEGORY_NAME,
  useRankedCollection,
} from '@/features/collection/use-collection';
import { mediaKindFor, track, type Surface } from '@/lib/analytics';
import { posterUri } from '@/lib/images';
import { invalidateAfterCollectionChange } from '@/features/collection/invalidate';
import { queryKeys } from '@/lib/query';
import { supabase } from '@/lib/supabase';
import { compactName } from '@/lib/titles';
import { movementSentence } from '@/features/watch-history/watch-history';
import { hapticDecision, hapticSuccess } from '@/ui/haptics';
import { useReducedMotionState } from '@/ui/motion';
import { usePressScale } from '@/ui/press';
import { brand, fontFamily, inkAlpha, paperAlpha, theme, createThemedStyles, useTheme } from '@/ui/tokens';
import { HONEY } from '@/ui/tokens/wine';
import { Button, Poster, Sheet, Text, type BucketId } from '@/ui/components';

import { useOperationIntent } from '@/lib/operation-intent';

import {
  outcomeUnknown,
  rankAgain,
  rankAnswer,
  rankBack,
  rankCancel,
  rankRebucket,
  rankSkip,
  rankStart,
  keepShow,
  type Placed,
  type PlacedMovement,
  type SessionStep,
} from './session';
import {
  keepRankingHoldThroughSession,
  releaseRankingHold,
  supersedeRankingHold,
  type HoldSession,
} from './open-first';
import { seedPivotCard } from './pivot-card';
import { groupFirstRanking } from './backlog';
import { TitleRecallSheet } from './TitleRecallSheet';
import { useCountUp } from './count-up';

export type RankingSubject = {
  id: string;
  title: string;
  bucket: BucketId;
  receiptTitle?:string; receiptMeta?:string; backdropUri?:string|null;
  posterUri?: string | null;
  /**
   * A film or one season, in `LoggableTitle`'s own words — every caller builds this
   * from one. It is here for `ranking_started` (2026-09-07), which fires before the
   * server has said what category it opened, so the kind cannot come from the answer
   * the way `ranking_completed`'s does.
   */
  kind: 'movie' | 'season' | 'series';
  /**
   * How this session begins, which is four different acts over three calls.
   *
   * `start` — the default — is a first ranking: the title had no position and gets one.
   *
   * `rebucket` is a title that had a position and is changing band. `rank_rebucket`.
   *
   * `rerank` is *Rerank* re-choosing the band it already has. `rankAgain`
   * with `newWatch: false`, because `rank_rebucket` refuses a bucket that is not moving.
   * (The row was called *Change your rating* until 2026-09-08, and a second row —
   * *Rank it again* — reached this mode directly until the same pass consolidated the two
   * doors into one.)
   *
   * `again` is *Log another watch* from the Ranked menu, which means the reader watched it
   * a second time. `rankAgain` with `newWatch: true`. Identical to `rerank` in every
   * respect a person can see, and different in the one they cannot: it earns a feed
   * activity and `rerank` does not.
   *
   * **None of them destroys anything to begin.** That was true of the last three until
   * `20260826000500` and it was the founder's disappearing score: the position was gone
   * the instant the sheet opened, and closing it left it gone. The server now runs the
   * session over the ranking that is already there.
   */
  mode?: 'start' | 'rebucket' | 'rerank' | 'again';
  /**
   * The viewing this session is a re-check of (20261005000100, §K).
   *
   * Set only by *Log another watch*, which since T3b records the watch FIRST and offers
   * the re-check second. Passing the event's id is what makes the two halves reach one
   * feed activity: `_rank_finalize` finds the post `log_rewatch` already made and
   * updates its score, rather than posting a second "watched again" for one viewing.
   *
   * Absent everywhere else, including on an installed client — which has never heard of
   * a watch event, and whose `mode: 'again'` the server answers with an **undated** one
   * rather than a fabricated date (§D.6 path 15).
   */
  watchEventId?: string | null;
  /**
   * **This first ranking began with a new watch log** (`LogSheet`'s `RankContext`): the
   * tap that chose the band also created the title's seen row and its first watch. With
   * `mode: 'again'` (a rewatch's re-check) it is one of the two ways a season's placement
   * is "tied to a new watch", which is the first condition for offering **Update Show**.
   * Absent everywhere else, including a resumed placement and a re-rating, which therefore
   * never offer it. No timestamp is consulted: a ranking time is not a watch.
   */
  freshLog?: boolean;
  /**
   * Set only on the show correction **Update Show** opens (20261114000300): the season
   * placement whose completion offered it. Sent with `rank_again` / `rank_rebucket`, so the
   * server records the link and posts nothing for the show. A session that carries one is
   * itself never offered Update Show again.
   */
  linkedPlacementId?: string | null;
};

/** What **Update Show** hands the caller: which show, its band, and the link. */
export type UpdateShowLink = {
  showId: string;
  /** The show's band as the server read it at the season's placement. */
  bucket: string | null;
  /** The season placement that offered it. */
  linkedPlacementId: string;
};

/**
 * **The parent-show decision a season's ranking left open** (WS-TVC, founder spec t168u
 * §3). Carried out of the reveal by *Add details*, so the post-rank details sheet can offer
 * Update Show and Keep Show in place of Done: the show, its band, the season placement that
 * offered the choice, and the reader's current whole-show score — null when it is not known
 * yet. No label draws the score (FU1113-D: "Update Show Ranking" / "Keep Show Ranking").
 */
export type ShowDecision = UpdateShowLink & { showScore: number | null };

export type RankingSheetProps = {
  /** The title being placed, with the bucket the user already chose for it. */
  subject: RankingSubject | null;
  onClose: () => void;
  /**
   * "Add more details" — closes this and hands the reader back to `LogSheet` in its
   * post-rank state, carrying the score the session just produced.
   *
   * The label used to be "Finish your log", and the founder's correction is about
   * what that word promised: the ranking is already complete by the time this button
   * exists, so "finish" framed the optional half — the note, the date, the people —
   * as an unfinished obligation. Everything behind this button is enrichment, and
   * the label now says so.
   *
   * **This is the seam the founder's central complaint was about.** Ranking used to end
   * here: a number, Rank another, Done, and the review you might have written or the
   * people you watched it with were behind a second, unprompted visit to a sheet you
   * had just been thrown out of. Ranking is a subflow of logging, so it returns to the
   * log — and it returns to the *same* `LogSheet`, not a Finish screen of its own, so
   * there is exactly one implementation of "the rest of your log" in the app.
   *
   * The placement travels with the call. The session already had all three from the
   * server's reply, and making the log sheet re-query for a number this screen is
   * holding would put a spinner in the middle of a finished act.
   *
   * Optional because the caller has to have a log sheet to return to. Every screen that
   * mounts this one does; the prop is optional so that adding a fourth cannot silently
   * break, and the reveal falls back to the two controls it has always had.
   */
  onFinishLog?: (placement: {
    score: number;
    position: number;
    category: string;
    /**
     * Present when the reveal offered Update Show (WS-TVC): the decision is still the
     * reader's, so the details sheet carries it on. Absent everywhere else.
     */
    movementLabel?: string;
    showDecision?: ShowDecision;
  }) => void;
  /**
   * What the reveal's *Add details* says, when the caller knows what the reader came to
   * add. The title page passes *Write a review* for a first ranking its "Write a review"
   * began (title/reviews-everywhere, 2026-11-22): the same exit, the same `onFinishLog`,
   * named for the composer it now lands in. Absent, it is *Add details*.
   */
  finishLogLabel?: string;
  /**
   * **The placement, told to the caller the moment it lands** — for a caller that has to
   * count placements itself rather than wait for a refetch to do it.
   *
   * The reveal is still drawn. This prop changes what Done means and nothing about what
   * the reader sees: they get the same score, ordinal and genre ranks as a ranking from
   * the Log tab or a title page, because that payoff *is* the product.
   *
   * ---------------------------------------------------------------------------
   * WHY IT NO LONGER SUPPRESSES THE REVEAL (founder, physical preview QA, Round 3,
   * 2026-09-13)
   *
   * From build 9 until Round 3 this prop meant "hand the placement back and draw no
   * reveal", so onboarding could go straight from a placement to the next picker. Round 2
   * put a line on the picker — *The Odyssey landed at 10.0* — where the reveal had been.
   * It worked mechanically, and on a device it was an anticlimax: onboarding is where
   * somebody learns what ranking gives back, and it was the one place that gave back a
   * sentence. The founder's decision is that onboarding teaches the same loop as the rest
   * of the app — bucket, comparisons, the full reveal, then the next title — at the cost
   * of one Done per title.
   *
   * What went with the old contract: holding the sheet back until the first answer was
   * known, the frozen last comparison it slid out showing, and the empty hand-off strip.
   * All three existed only because the sheet used to leave the instant a placement
   * landed. It now leaves when the reader presses Done, from a reveal that is already on
   * screen, so there is no collapse to hide and no early exit to serialise.
   *
   * ---------------------------------------------------------------------------
   * WHAT DONE DOES UNDER IT
   *
   * Closes, through `onClose`, **without draining the celebration queue.** An award
   * earned on the third of five films belongs after the flow, not across it. That is the
   * rule *Add details* already follows and the reason `onFinishLog` is ignored here: the
   * log sheet is a second Modal, and onboarding has exactly one sheet at a time by
   * construction.
   *
   * Handed over once per placement, from an effect, after `apply` has finished its own
   * work. See `handedOver`.
   */
  onPlaced?: (placement: { score: number; position: number; category: string }) => void;
  /**
   * **Update Show** (founder brief §5), offered on a season's reveal beside Add details,
   * with Done centred underneath. The caller opens the parent show's ordinary correction
   * (the band chooser, then comparisons from where it stands) carrying the link.
   *
   * Offered only when every one of these holds, and otherwise the reveal is exactly the
   * Add details + Done it has always been:
   *   - the caller mounts it (an individual title flow: never the backlog, Refine or
   *     onboarding, which do not pass it);
   *   - the subject is a season, and this placement was tied to a new watch log
   *     (`freshLog`) or a rewatch (`mode: 'again'`);
   *   - the server said the parent show is ranked (`placed.parent.ranked`), and named the
   *     placement to link to;
   *   - the session is not itself a linked show update.
   */
  onUpdateShow?: (link: UpdateShowLink) => void;
  /**
   * Which screen opened this, for `ranking_completed` alone.
   *
   * Passed in rather than inferred from the route: the sheet is mounted by three
   * different screens and the route it happens to be over is not the same question as
   * where the person decided to rank something.
   */
  surface: Surface;
  /**
   * Whether the sheet is presented, as distinct from whether it is mounted.
   *
   * Defaults to `true`, so the three screens that mount this only while they want it are
   * unchanged. Onboarding sets it `false` once the reader closes the sheet, and keeps the
   * component mounted so iOS can finish dismissing before anything else is presented —
   * the return half of the same serialisation `handoff` does on the way in. See `Sheet`'s
   * `onDismissed`.
   */
  visible?: boolean;
  /** iOS has finished dismissing this sheet. The next presentation is safe now. */
  onDismissed?: () => void;
  /** iOS has finished presenting. A dismissal asked for now will complete. See Sheet. */
  onShown?: () => void;
  /**
   * The First Five run's facts about this placement, for `ranking_completed` alone
   * (Onboarding 2.0, OB-1, 2026-11-14).
   *
   * `index` is which of the five this is, 1 to 5, counted by titles rather than by
   * comparisons, so an empty-band placement that shows none still takes its number.
   *
   * `coachShown` asks for the first-comparison coach line (OB-3) on this session's first
   * comparison. The caller sets it until one has actually been seen, and `onCoachShown`
   * tells it when that happened — an empty-band session asks nothing and so shows nothing,
   * and the offer passes to the next title. `ranking_completed.coach_shown` reports what
   * was **on screen**, not what was asked for.
   *
   * Read only when `surface` is `onboarding`; every other surface ignores it, draws no
   * coach, and omits both properties.
   */
  onboardingContext?: { index: number; coachShown: boolean; onCoachShown?: () => void };
};

/**
 * Comparison and reveal (screens.md §4).
 *
 * Two posters, one question, three controls. Deliberately bare: no year, no runtime, no
 * genre, because everything else is something the user reads instead of deciding.
 *
 * **The opponent's position is never shown.** Beli displays the incumbent's score and
 * Bingd does not display the equivalent ordinal — "this is my #2" is an anchor that
 * invites agreement rather than a judgement, and unanchored preference is the whole value
 * of the mechanic. Decided by the founder, 2026-08-13. The position is visible everywhere
 * else in the app, which is why this component fetches only titles.
 */
export function RankingSheet({
  subject,
  onClose,
  onFinishLog,
  finishLogLabel,
  onPlaced,
  onUpdateShow,
  surface,
  visible = true,
  onDismissed,
  onShown,
  onboardingContext,
}: RankingSheetProps) {
  if (!subject) return null;

  // Keyed by the title, so moving to a different one starts a genuinely new component
  // rather than leaving one session's answers counted against the next.
  return (
    <Session
      key={subject.id}
      subject={subject}
      onClose={onClose}
      onFinishLog={onFinishLog}
      finishLogLabel={finishLogLabel}
      onPlaced={onPlaced}
      onUpdateShow={onUpdateShow}
      surface={surface}
      visible={visible}
      onDismissed={onDismissed}
      onShown={onShown}
      onboardingContext={onboardingContext}
    />
  );
}

/**
 * **A first placement left before the end is kept, so Rank can resume it** (founder, final
 * UI simplification 2026-09-21).
 *
 * Closing a first placement (`mode` absent or `start`) leaves its `ranking_sessions` row:
 * the title is then an unfinished native placement, and its Rank / `+` goes back into this
 * session — `rank_start` resumes the same-bucket session with the comparison on screen and
 * every answer, and never opens a second one. A different bucket restarts it server-side.
 *
 * A re-rank, a rebucket or a re-check is still cancelled on close: those sit over a
 * placement that already exists, and leaving one means *keep what I had*, not *remember
 * where I was*.
 */
function keepsSession(subject: Pick<RankingSubject, 'mode'>): boolean {
  return subject.mode === undefined || subject.mode === 'start';
}

/** A dismissing sheet answers nothing. */
const noopClose = () => {};

/**
 * The ranking's two kinds, in the analytics vocabulary's two words.
 *
 * `MediaKind` says `tv_season` where every other part of this app says `season`, so the
 * translation has to happen somewhere. It happens here, once, because three events now
 * need it and three copies of one conditional is three places for it to drift.
 */
const mediaKindOf = mediaKindFor;

/**
 * Whether this placement may offer **Update Show** (founder brief §5). Every condition is
 * a fact about the act, and none is a timestamp:
 *
 *   - a season, placed in a session that is not itself a linked show update;
 *   - tied to a new watch: the first ranking began with a new log (`freshLog`), or this is
 *     a rewatch's re-check (`mode: 'again'`). A correction (`rerank`, `rebucket`) never is;
 *   - the server said its show is ranked, and named the placement to link to.
 */
export function offersUpdateShow(
  subject: Pick<RankingSubject, 'kind' | 'mode' | 'freshLog' | 'linkedPlacementId'>,
  placed: Pick<Placed, 'parent' | 'placementId'>,
): boolean {
  if (subject.kind !== 'season' || subject.linkedPlacementId) return false;
  const mode = subject.mode ?? 'start';
  const newWatch = mode === 'again' || (mode === 'start' && subject.freshLog === true);
  return newWatch && Boolean(placed.parent?.ranked) && Boolean(placed.placementId);
}

function Session({
  subject,
  onClose,
  onFinishLog,
  finishLogLabel,
  onPlaced,
  onUpdateShow,
  surface,
  visible = true,
  onDismissed,
  onShown,
  onboardingContext,
}: RankingSheetProps & { subject: NonNullable<RankingSheetProps['subject']> }) {
  const styles = useStyles();
  const queryClient = useQueryClient();
  /**
   * The run's context, readable from `apply` without joining its dependency list —
   * which is deliberately the subject, so a parent re-render cannot re-open the session.
   * Kept current in an effect, as every ref here is.
   */
  const onboardingContextRef = useRef(onboardingContext);
  useEffect(() => {
    onboardingContextRef.current = onboardingContext;
  }, [onboardingContext]);

  const profile = useCurrentProfile();
  const [step, setStep] = useState<SessionStep | null>(null);

  /**
   * **The first-comparison coach line** (Onboarding 2.0, OB-3, 2026-11-14).
   *
   * On onboarding alone, when the caller asks for it, on this session's first comparison
   * and only until the reader answers it — a pick, Can't decide or Undo spends it, so the
   * pair after it is the ordinary pair. `coachSeen` is what `ranking_completed` reports and
   * what the caller is told, once, so no later title in the run is offered it again.
   *
   * Exposure is reported by `Comparison` itself, from the branch that draws the line beside
   * an answerable pair (OB2-FIX2) — not from the session being in `comparing`, which is
   * also true while that component shows its connection error instead. A reader who met
   * "Could not load the other title" never saw the coach, so it is not spent and the next
   * comparison that does load still offers it.
   */
  const [coachSpent, setCoachSpent] = useState(false);
  const coachSeen = useRef(false);
  const coaching =
    surface === 'onboarding' &&
    Boolean(onboardingContext?.coachShown) &&
    !coachSpent &&
    step?.state === 'comparing';
  const reportCoachShown = useCallback(() => {
    if (coachSeen.current) return;
    coachSeen.current = true;
    onboardingContextRef.current?.onCoachShown?.();
  }, []);
  const spendCoach = () => {
    if (coaching) setCoachSpent(true);
  };
  /**
   * The reader's current scores, for the whole-show score a season's `ShowDecision`
   * carries (WS-TVC, founder spec t168u §3A): never the season's. Read only for a season,
   * from the cache the Collection already fills. Since FU1113-D no label draws it.
   */
  const myScores = useMyScores(profile.id, subject.kind === 'season');
  /**
   * **Keep Show, once** (WS-TVC §3D): one call at a time — the ref answers synchronously,
   * so a double tap is one request — and no optimistic "kept". A failure keeps the sheet
   * open with the reason and both choices still live; retrying is safe because the server
   * records one reaffirmation per season placement.
   */
  const keepInFlight = useRef(false);
  /**
   * Whether this session is still on screen when a Keep Show reply lands. A reply that
   * arrives after the reader dismissed must not close whatever they opened next (the
   * reaffirmation itself is recorded either way; the server is idempotent).
   */
  const keepAlive = useRef(true);
  useEffect(() => {
    keepAlive.current = true;
    return () => {
      keepAlive.current = false;
    };
  }, []);
  const [keeping, setKeeping] = useState(false);
  const [keepError, setKeepError] = useState<string | null>(null);
  /**
   * What the placement on screen earned, for the reveal to name (post-QA sprint 2,
   * 2026-11-05). A copy of what the detection already hands the celebration queue — the
   * queue is unchanged and still plays after the sheet closes; this only lets the reveal
   * say it too. Empty until the detection answers, and empty for good if it fails.
   *
   * `placedToken` ties an answer to the placement that asked for it, so a slow ledger
   * read can never attach one placement's award to another's reveal.
   */
  const [earned, setEarned] = useState<{ awardKey: string; tierKey: string; goalVersion?: number }[]>([]);
  const placedToken = useRef(0);
  // Starts true: the session is already being opened by the time anything renders.
  const [busy, setBusy] = useState(true);

  /**
   * The attempt to run again if the reader asks, and **the reason the operation id is
   * worth threading through this component at all.**
   *
   * Every one of these thunks closes over a `withIntent` call with a fixed key, so
   * running one a second time reuses the id the first attempt carried — which, since
   * `20260825000200`, is what makes the server answer the retry with the stored result
   * instead of doing the work twice. Without it a retry of an opening would be a second
   * genuine `rank_again`, unranking the title the lost attempt had just re-ranked, and a
   * retry of an answer would record a second comparison.
   *
   * State rather than a ref, unlike `answeredCount` and `openSession` below, because
   * this one is *rendered from*: whether there is a Try again button on screen is
   * exactly the question of whether there is an attempt to repeat. Wrapped in an object
   * because `useState` calls a bare function argument as an initialiser rather than
   * storing it.
   */
  /**
   * **`skip` travels with the attempt** (Codex review of #122, 2026-09-07).
   *
   * A `rank_skip` can commit and lose its reply. The first attempt then counts nothing
   * — the outcome was unknown — and the retry re-runs the *same* operation id, which
   * the server answers from its stored result. Without the flag the retry was an
   * anonymous `run`, so the one accepted Too tough of that session was never counted
   * and `ranking_completed.skips` undercounted the very control it exists to measure.
   * Carrying the intent's meaning beside its thunk is what lets the retry apply the
   * skip's contribution exactly once: the ambiguous attempt adds nothing, the resolving
   * one adds one, and a second ambiguous retry still adds nothing until one resolves.
   */
  const [lastAttempt, setLastAttempt] = useState<{
    run: () => Promise<SessionStep>;
    skip: boolean;
  } | null>(null);

  /**
   * One operation id per intent, for the ranking RPCs that gained one in
   * `20260825000200`.
   *
   * **What an intent is here, and why each key is shaped the way it is.** The rule
   * `lib/operation-intent.ts` states is that the id belongs to the intent and not to
   * the attempt — so the key has to name the thing the reader meant, and has to change
   * when they mean something else.
   *
   *   opening   `open:<mode>:<title>:<bucket>` — one intent per opening of this sheet.
   *             The mode is in the key because a rebucket and a rerank of the same
   *             title at the same bucket are different acts, and both destroy a
   *             position. Retrying an open under the id it already used is what stops
   *             a `rank_again` whose reply was lost from unranking a second time.
   *
   *   answering `answer:<session>:<winner>` — one intent per comparison answered.
   *             Picking the *other* title after a failure is a different judgement and
   *             gets a different key, which is correct: it is a new answer, not a
   *             retry of the old one.
   *
   *   skipping  `skip:<session>:<pivot>` and `back:<session>:<pivot>` — one intent per
   *             comparison declined or stepped back from. The pivot is in the key
   *             because it is what identifies the comparison on screen; the session id
   *             alone would make every skip in a session the same intent, and the
   *             second one would be answered with the first one's pivot.
   *
   * The hook holds an id only while the outcome is unknown, so an ordinary sequence of
   * answers mints a fresh id each time and nothing accumulates.
   */
  const withIntent = useOperationIntent();

  /**
   * How many comparisons the reader actually answered, for `ranking_completed`.
   *
   * A ref and not state, because the event needs it *now*: `act` calls `apply` in the
   * same tick it updates this, and a queued `setState` would leave `apply` closing over
   * the value from before the comparison that finished the session — so the placing
   * answer would be missing from every event. A ref is updated synchronously.
   *
   * Nothing renders from it. It was mirrored into state to feed a "Getting closer"
   * line under the posters, and that line is gone (see `Comparison`), so the mirror
   * went with it rather than being left as a re-render nobody reads.
   */
  const answeredCount = useRef(0);

  /**
   * How many Too tough presses the server accepted, for `ranking_completed.skips`.
   *
   * A ref for the same reason as `answeredCount`. Counted from the answered `rank_skip`
   * calls rather than read back, because `_rank_finalize` returns no skip count — and an
   * Undo after a skip does not subtract, so this is how often the control was *used*,
   * which is the question the event exists to answer (2026-09-07).
   */
  const skipCount = useRef(0);

  /**
   * Whether `ranking_started` has been sent for this session.
   *
   * Once per mount, on whichever attempt first opens: a refused opening emits nothing,
   * and a retry that then succeeds is the same start. Everything after it — a pivot, a
   * skip, an undo — is inside the session and is not one.
   */
  const started = useRef(false);

  // The session the server is still holding, if any — what closing owes a rank_cancel to.
  // A ref because it has to be right in the same tick as the press, and because it has to
  // outlive the states that render nothing from it.
  const openSession = useRef<string | null>(null);

  /** Whether a step is on its way to the server. See `act`. */
  const inFlight = useRef(false);

  /**
   * **The award payoff, and it is downstream of everything above it.**
   *
   * `useNewUnlocks` takes a snapshot of the reader's award ledger when this session
   * mounts and diffs it after the placement lands. The unlock itself is not this
   * component's work at all — `_maybe_award_unlocks` records it from a trigger inside
   * the ranking's own transaction — so by the time `placed` arrives the rows exist and
   * this only has to notice which of them are new.
   *
   * Three properties are deliberate and are what keep a decoration from becoming a
   * dependency:
   *
   *   - **Nothing here is awaited by the ranking.** The detection runs from `apply`'s
   *     `placed` branch as a fire-and-forget, after the invalidation and the analytics
   *     that a finished ranking actually owes.
   *   - **Every failure resolves to no celebration.** A snapshot that never landed, a
   *     read that errored, an award key from a future migration: all of them leave the
   *     queue empty and the sheet closes exactly as it always did.
   *   - **No exit is ever blocked.** The hand-off happens after the sheet has closed.
   *
   * ---------------------------------------------------------------------------
   * **IT ENQUEUES RATHER THAN NAVIGATING, AND THAT IS THE 2026-09-06 FIX.**
   *
   * The celebration was attached to one exit — the Reveal's Done — and the founder
   * physically earned an award and never saw it. Ranking has three exits, and *Add
   * details* is the one that continues into the log sheet: a reader who takes it
   * finishes somewhere this component no longer exists to notice, so the payoff was
   * being held by something that had already unmounted.
   *
   * So detection puts its result in a module-level queue (`celebration-queue.ts`) and
   * whichever surface the reader actually finishes on drains it. The streak is detected
   * here too and rides the same queue, which is what makes an award and a week's streak
   * one flow rather than two modals fighting over the screen.
   * ---------------------------------------------------------------------------
   */
  const detectNewUnlocks = useNewUnlocks(profile.id);
  const detectStreak = useStreakAdvance(profile.id);
  const celebrate = useCelebrationHandoff();

  /**
   * This session, as far as the Log sheet's held refresh is concerned (`open-first.ts`): it
   * lets go only of what it took or what nobody has, never of what a newer session is
   * keeping.
   */
  const [holdSession] = useState<HoldSession>(() => ({}));

  const apply = useCallback(
    (next: SessionStep) => {
      /**
       * **The opponent's card, from the answer that named it** (20260922000100).
       *
       * Written before `setStep`, so the comparison renders with its card already in the
       * cache and its posters pressable in the same commit — rather than rendering, reading
       * `media_items`, and only then letting the reader answer. That read was a second
       * round trip in series with the RPC, on every comparison.
       *
       * It is display data keyed by title, never search state: the server still decides
       * every pivot, and a card that is absent simply leaves the query to read it.
       */
      // `rank_start` sends no card, so the first comparison of a session fell back to the
      // query and a `media_items` read. `seedPivotCard` takes that one from the reader's
      // own band, which is already cached — see its header.
      seedPivotCard(queryClient, profile.id, next);

      if (next.state === 'comparing') openSession.current = next.sessionId;
      // placed and ended mean the server deleted the session itself; a failure asking for
      // a restart means it was already gone. A failure that does not — a dropped
      // connection, a suspension mid-session — leaves it standing, so the id is kept.
      else if (next.state !== 'failed' || next.restart) openSession.current = null;

      /**
       * `ranking_started`, on the first answer that is a session.
       *
       * `comparing` is the ordinary opening; `placed` is an empty band, where the server
       * finishes without asking anything and the session still genuinely started. A
       * failure is not a start, whatever the reader tapped. `subject.kind` rather than a
       * category off the answer, because a comparison carries none.
       */
      if (!started.current && (next.state === 'comparing' || next.state === 'placed')) {
        started.current = true;
        track({
          name: 'ranking_started',
          props: {
            media_kind: mediaKindOf(subject.kind),
            surface,
            mode: subject.mode ?? 'start',
          },
        });
      }

      setStep(next);
      if (next.state === 'placed') {
        // Everything a finished ranking changes, named in one place so the two
        // writers cannot drift. This used to be three keys inline, and the feed was
        // not among them — which is why a just-ranked film did not appear in it.
        invalidateAfterCollectionChange(queryClient, profile.id, subject.id, {
          category: next.category,
        });
        // That was the Log sheet's held post-log refresh too, but for the other ranked
        // pools, so the held one is not run on top of it (perf P4, `open-first.ts`).
        supersedeRankingHold(subject.id, next.category);
        /**
         * `ranking_completed`, and **only here**.
         *
         * `placed` is the server saying the title has a position — the one answer that
         * proves the ranking finished. The `failed && changed` branch below is the
         * lost-reply case, where the ranking *may* have landed, and it deliberately
         * emits nothing: an event on a maybe is how a retry becomes two rankings. The
         * cost is a small undercount in a known direction, which is the trade this
         * app has taken everywhere else (`lib/write-outcome.ts`).
         *
         * `next.category` is the server's own vocabulary, so the media kind comes from
         * what was actually written rather than from what the client thought it sent.
         */
        track({
          name: 'ranking_completed',
          props: {
            media_kind:
              next.category === 'tv_seasons'
                ? 'tv_season'
                : next.category === 'tv_shows'
                  ? 'tv_series'
                  : 'movie',
            surface,
            comparisons: answeredCount.current,
            rebucket: subject.mode === 'rebucket',
            // The act, in the same four words this component opens the session with.
            // `rerank` and `again` reach the identical `placed` answer as a first
            // placement and used to be counted as one; the menu tells them apart and
            // so, now, does the event (`RankingMode`).
            mode: subject.mode ?? 'start',
            // How often Too tough was pressed and accepted on the way here. See
            // `skipCount`.
            skips: skipCount.current,
            // The First Five's position and coach flag (OB-1), on onboarding alone: absent
            // rather than null or 0 everywhere else, so no other surface's chart moves.
            ...(surface === 'onboarding' && onboardingContextRef.current
              ? {
                  first_five_index: onboardingContextRef.current.index,
                  // What was on screen, not what was asked for: see `coachSeen`.
                  coach_shown: coachSeen.current,
                }
              : {}),
          },
        });
        /**
         * `invite_activated`, from the same answer and under the same rule.
         *
         * The flag is the server's: `_maybe_activate_invite` returns true only for the
         * transaction whose guarded UPDATE flipped `activated_at`, so this fires at most
         * once for an account, never for one that was not invited, and never on the
         * `failed && changed` branch below — where the ranking may have landed and the
         * client cannot tell. Emitting there would put a growth number on a maybe.
         *
         * No properties. The inviter is another person and is not this event's subject;
         * who was activated by whom is a join on `invite_attributions`.
         */
        if (next.activated) track({ name: 'invite_activated' });

        /**
         * What this ranking earned, asked for last and awaited by nothing.
         *
         * `void` rather than `await`: `apply` is what a finished ranking runs, and a
         * ranking must not be able to stall behind a read about badges. Both detections
         * are independent — one failing must not cost the other its celebration — so
         * they settle separately and each enqueues on its own.
         */
        const token = ++placedToken.current;
        setEarned([]);
        trackCelebrations(detectNewUnlocks().then(unlocked=>{
          const awards=unlocked.map(({awardKey,tierKey,goalVersion})=>({kind:'award' as const,awardKey,tierKey,goalVersion}));
          if(token===placedToken.current) setEarned(awards);
          return awards;
        }));

        /**
         * A correction is not a ranking act, so it is not asked about the streak.
         *
         * `rerank` and `rebucket` — both reached from *Rerank* — replace a
         * position and post no activity. Before `20261001000100` they also
         * re-inserted the `rankings` row with `created_at = now()`, which is the column
         * the streak is derived from — so a correction in an otherwise empty week
         * read as "ranked this week" and this detector celebrated it. The migration
         * keeps the date; this guard keeps the celebration honest on every build,
         * including the ones running against a backend the migration has not
         * reached. `start` and `again` are the two acts that place a title today.
         */
        if (subject.mode !== 'rerank' && subject.mode !== 'rebucket') {
          trackCelebrations(detectStreak().then(weeks=>weeks==null?[]:[{kind:'streak' as const,weeks}]));
        }
      } else if (next.state === 'failed' && next.changed) {
        /**
         * **A failed answer can still have placed the title.**
         *
         * `rank_answer` finalises inside its own transaction, so one that commits and
         * loses its reply reaches here as a failure over a collection that has already
         * moved. No category, because a failure carries none and a rebucket can move a
         * title between them — `invalidate.ts` refreshes both when it is not told.
         */
        invalidateAfterCollectionChange(queryClient, profile.id, subject.id);
        // The identical call the Log sheet holds, so it is not repeated at the end.
        supersedeRankingHold(subject.id, undefined);
      }
    },
    [profile.id, queryClient, subject.id, subject.kind, subject.mode, surface],
  );

  /**
   * **There is no longer such a thing as opening destructively**, and the constant that
   * used to say there was has gone with the behaviour.
   *
   * It was `mode === 'rebucket' || mode === 'rerank'`, and it was true: both calls
   * unranked the title before they opened a session, so merely *arriving* on this
   * screen had already changed the collection and the two invalidations below existed
   * to stop the rest of the app describing a ranking that no longer existed.
   *
   * `20260826000500` removed the cause. `rank_again` and `rank_rebucket` now open a
   * session over the position the title already holds and replace it only at the
   * placement, so opening this sheet writes a `ranking_sessions` row and nothing else.
   * There is no collection change to reconcile until `apply` sees `placed`, which it
   * already handles — and *not* invalidating here is what keeps the reader's score on
   * screen behind the comparison they are being asked for.
   */
  useEffect(() => {
    let live = true;
    const newWatch = subject.mode === 'again';
    // Update Show's link (20261114000300), on the two correction calls only.
    const linked = subject.linkedPlacementId ?? null;
    const open =
      subject.mode === 'rebucket'
        ? (id: string, bucket: BucketId, operationId: string) =>
            rankRebucket(id, bucket, operationId, linked)
        : subject.mode === 'rerank' || subject.mode === 'again'
          ? (id: string, bucket: BucketId, operationId: string) =>
              // 20261005000100: the viewing this re-check is about, when the caller has
              // already logged one. It is what makes the rewatch and its re-check reach
              // ONE feed activity instead of two (§K) — `_rank_finalize` finds the post
              // `log_rewatch` made and updates its score rather than writing a second.
              // Null on every other path, and on an installed client, where the server
              // supplies an undated event instead of inventing a date.
              rankAgain(id, bucket, operationId, newWatch, subject.watchEventId ?? null, linked)
          : (id: string, bucket: BucketId, operationId: string) =>
              rankStart(id, bucket, operationId);
    const attempt = () =>
      withIntent(
        // The mode is in the intent key, so Log another watch and Rerank cannot
        // share an operation id: they are different acts and one of them writes an
        // activity the other must not.
        `open:${subject.mode ?? 'start'}:${subject.id}:${subject.bucket}${linked ? `:${linked}` : ''}`,
        (operationId) => open(subject.id, subject.bucket, operationId),
        outcomeUnknown,
      );
    // Whether this session took the Log sheet's held refresh with it (`open-first.ts`).
    let kept = false;
    void attempt().then((next) => {
      /**
       * **Nothing is reconciled here any more, and that is a deletion rather than an
       * omission.**
       *
       * This used to call `invalidateAfterCollectionChange` on every resolution of a
       * rebucket or a rerank, and it was correct for the server it was written against:
       * `rank_rebucket` unranked the title and moved `user_media.bucket` *before* it
       * opened a session, both committed, so a reader who arrived here and closed the
       * sheet had already changed their collection while the ranked list, the score
       * denominators and Rating Rascal still described the ranking that no longer
       * existed. Independent reviews 21c and 21d put it here and made it fire on
       * `failed` too, because a commit whose reply is lost is indistinguishable from a
       * refusal.
       *
       * `20260826000500` removed what it was reconciling. Opening a session writes one
       * `ranking_sessions` row and touches nothing the collection reads, whichever mode
       * this is. Invalidating anyway would be worse than pointless: it would refetch the
       * collection behind the comparison the reader is looking at, and the score this
       * tranche exists to keep on screen is one of the things it would redraw.
       *
       * The placement still reconciles, in `apply` — that is where a ranking actually
       * changes now, and it always did.
       */
      if (live) {
        // Recorded here rather than before the call, so that the effect body stays free
        // of a synchronous setState. It lands in the same batch as `apply` below, which
        // is what the Try again button reads — see `lastAttempt`.
        setLastAttempt({ run: attempt, skip: false });
        setBusy(false);
        apply(next);
        /**
         * **The held post-log refresh stays held while the comparisons run** (perf P4).
         *
         * Let go here, it went out with the first comparison and queued ahead of its
         * `rank_answer` on Android's five slots — and then the placement refreshed the
         * same keys again. So a session that is now asking keeps it: the placement
         * supersedes it (`apply`), and any other end — Close, back, a failure, the sheet
         * unmounting — runs it (`close`, the cleanup below). An opening that is not a
         * comparison lets it go now: a failure must still reconcile what `log_title`
         * wrote, and an empty-band placement has already superseded it in `apply`.
         */
        if (next.state === 'comparing') {
          keepRankingHoldThroughSession(subject.id, holdSession);
          kept = true;
        }
        return;
      }

      // Dismissed while the session was still opening, so nothing on screen ever learned
      // its id. A first placement keeps it — it may be a resumed session carrying answers
      // (`keepsSession`); a re-rank's is cancelled, or the next open would resume it.
      if (next.state === 'comparing' && !keepsSession(subject)) void rankCancel(next.sessionId);
    })
      // The Log sheet's post-log refresh waits for this first answer (`open-first.ts`),
      // so the comparison is not queued behind it. Released however the open ends, unless
      // the session it opened has taken it — or the sheet has already gone, in which case
      // its cleanup let go of everything it could, and an answer landing now must not let
      // go of a hold some newer session has taken (Codex review, PR 387).
      .finally(() => {
        if (live && !kept) releaseRankingHold(holdSession);
      });

    return () => {
      live = false;
      // A sheet that goes away without placing — before its first answer, mid-session, on
      // a failure — runs what it was holding. After a placement nothing is left to run.
      releaseRankingHold(holdSession);
    };
  }, [subject, apply, withIntent, holdSession]);

  const act = async (run: () => Promise<SessionStep>, progress = 0, skip = false) => {
    /**
     * **One step in flight, decided synchronously** (2026-09-16).
     *
     * `busy` is state, so it disables the controls from the *next* render. Two presses
     * inside one frame — a poster and then Undo, say — both read `busy` as false and
     * both went to the server, where they serialise on the media lock in an order nobody
     * chose. If the answer's reply then arrived after the Undo's, the screen showed the
     * comparison the answer produced over a session the Undo had already put back, and
     * the next press judged a pair the server was not holding. The ref closes that window
     * in the same tick as the press; `busy` still draws the disabled state.
     */
    if (busy || inFlight.current) return;
    inFlight.current = true;
    setLastAttempt({ run, skip });
    setBusy(true);
    let next: SessionStep;
    try {
      next = await run();
    } finally {
      inFlight.current = false;
    }
    setBusy(false);
    if (progress) {
      answeredCount.current = Math.max(0, answeredCount.current + progress);
    }
    // A skip the server answered — with another pair, or with the placement the
    // three-skip cap produces. A refused one was not a skip the session had, and a
    // lost reply is not yet one: the retry under the same operation id, carrying the
    // same `skip`, is what counts it when the stored answer comes back.
    if (skip && next.state !== 'failed') skipCount.current += 1;
    apply(next);
  };

  const close = async () => {
    const sessionId = openSession.current;
    openSession.current = null;
    // Already gone reads as success, so this is safe when the server finalised the session
    // under a request that was still in flight.
    if (sessionId && !keepsSession(subject)) await rankCancel(sessionId);
    // Leaving without a placement reconciles the log now, not when a caller that keeps this
    // mounted (onboarding's `visible`) gets round to unmounting it. A no-op after `placed`.
    releaseRankingHold(holdSession);
    onClose();
  };

  /**
   * Close, and then celebrate what the ranking earned.
   *
   * **Only the plain Done exit.** Rank another goes straight into another comparison and
   * Add more details opens the log sheet on the title underneath — both are exits that
   * continue into a task, and putting a full-screen modal across one of them would
   * interrupt the thing the reader just chose to do. Nothing is lost by waiting: the
   * unlock also wrote a congratulations notification, and tapping that opens this same
   * screen for the same award.
   *
   * The hand-off happens *after* `close`, so the ranking sheet is already gone and the
   * celebration is presented over whatever opened it rather than over a dismissing
   * sheet. The queue is emptied by the drain, so a second Done cannot show it twice —
   * and *Add details* leaves the queue standing, because the flow has not ended: the
   * log sheet drains it when the reader is finished there.
   */
  const closeAndCelebrate = async () => {
    await close();
    celebrate();
  };

  /**
   * **Keep Show from the reveal** (WS-TVC §3D): record that the reader's whole-show ranking
   * stands, then leave exactly as Done does. Nothing is shown as kept until the server says
   * so; a failure stays on the reveal with its reason and every exit still live.
   */
  const keepFromReveal = async (placementId: string) => {
    if (keepInFlight.current) return;
    keepInFlight.current = true;
    setKeeping(true);
    setKeepError(null);
    const result = await keepShow(placementId);
    keepInFlight.current = false;
    if (!keepAlive.current) return;
    setKeeping(false);
    if (result.outcome === 'kept') {
      await closeAndCelebrate();
      return;
    }
    setKeepError(result.message);
  };

  /**
   * The `onPlaced` contract: tell the caller about the placement, once.
   *
   * An effect rather than a branch inside `apply`, for two reasons. `apply` is a
   * `useCallback` whose dependency list is deliberately the *subject*, so folding a
   * caller's own closure into it would re-open the session every time the parent
   * re-rendered. And the placement is handed over **after** `apply` has finished its own
   * work — the invalidation, `ranking_completed`, the award and streak detections — so the
   * caller never learns of a placement this component has not finished recording.
   *
   * The ref is what makes it once. `onPlaced` is an inline closure at the call site, so
   * its identity changes on every render of the parent, and without the guard a parent
   * that re-rendered while the reveal was up would be told twice about one ranking.
   */
  const handedOver = useRef(false);
  useEffect(() => {
    if (!onPlaced || step?.state !== 'placed' || handedOver.current) return;
    handedOver.current = true;
    onPlaced({ score: step.score, position: step.position, category: step.category });
  }, [onPlaced, step]);

  /**
   * **A first ranking may join its half hour** (Feed PR 2, `20261130000200`). Once per
   * placement, and only for a first ranking (no movement): the server re-checks that it is
   * a first ranking, untouched and unreviewed, whatever its watch date, and otherwise leaves
   * the post exactly as it was. Never from Unranked, which does not use this sheet and has
   * its own sitting.
   */
  // First watches use the existing log editor as the result itself. Rewatches
  // stay on their event so no edit can target the original title review.
  const sent = useRef(false);
  const eventBack = useRef<(() => void) | null>(null);
  const inlineLog = HONEY && !!onFinishLog && !onPlaced && !subject.watchEventId;
  useEffect(()=>{
    if (!inlineLog || !onFinishLog || step?.state!=='placed' || sent.current) return;
    sent.current=true;
    const decision=onUpdateShow && offersUpdateShow(subject,step) ? {
      showId:step.parent!.mediaItemId,bucket:step.parent!.bucket,linkedPlacementId:step.placementId!,
      showScore:myScores.data?.get(step.parent!.mediaItemId)?.score??null
    } : undefined;
    onFinishLog({score:step.score, position:step.position, category:step.category,
      movementLabel:step.movement?movementSentence(step.movement,step.position)??undefined:undefined,
      ...(decision?{showDecision:decision}:{})});
  },[inlineLog,onFinishLog,step,subject,onUpdateShow,myScores.data]);

  const grouped = useRef(false);
  useEffect(() => {
    if (step?.state !== 'placed' || step.movement != null || grouped.current) return;
    grouped.current = true;
    void groupFirstRanking(subject.id);
  }, [step, subject.id]);

  return (
    <Sheet
      visible={visible}
      /**
       * Inert while dismissing, for the reason `TasteBucketSheet` states: iOS keeps a
       * dismissing modal's children mounted, so closing it again would unmount this
       * `<Modal>` mid-dismissal — the operation the serialisation exists to avoid.
       *
       * Only reachable when a caller passes `visible`, which today is onboarding alone.
       */
      onClose={visible ? () => {
        if (eventBack.current) return eventBack.current();
        if (step?.state === 'placed' && !onPlaced) void closeAndCelebrate();
        else void close();
      } : noopClose}
      onDismissed={onDismissed}
      onShown={onShown}
      label={`Rank ${subject.title}`}
      // P17 (owner review): the comparison is a page in the new layout; its back chevron
      // and Android Back are the way out, with nothing else drawn to close it.
      fullPage={HONEY}
    >
      <View style={[styles.sheet, HONEY && (step?.state === 'comparing' || step?.state === 'placed') && styles.pageBody]}>
        {step?.state === 'placed' ? inlineLog ? null : (
          <Reveal
            art={subject} eventBack={eventBack}
            eventId={HONEY ? subject.watchEventId : undefined}
            score={step.score}
            position={step.position}
            movement={step.movement}
            category={step.category}
            bucket={step.bucket}
            subjectId={subject.id}
            title={subject.title}
            surface={surface}
            earned={earned}
            // Under `onPlaced` the flow is not over, so what the ranking earned waits for the
            // surface the reader finishes on. See `onPlaced`.
            onDone={() => void (onPlaced ? close() : closeAndCelebrate())}
            finishLogLabel={finishLogLabel}
            keeping={keeping}
            keepError={keepError}
            onKeepShow={
              onUpdateShow && !onPlaced && offersUpdateShow(subject, step)
                ? () => keepFromReveal(step.placementId!)
                : undefined
            }
            onUpdateShow={
              onUpdateShow && !onPlaced && offersUpdateShow(subject, step)
                ? () => {
                    // The same way out Add details takes, and for the same reason: the
                    // flow is not over, so what the ranking earned waits for its end.
                    void close();
                    onUpdateShow({
                      showId: step.parent!.mediaItemId,
                      bucket: step.parent!.bucket,
                      linkedPlacementId: step.placementId!,
                    });
                  }
                : undefined
            }
            onFinishLog={
              // Keep both show choices on the reveal for a season rewatch. The regular
              // details sheet edits the original title. Viewing notes live in History.
              !HONEY && onFinishLog &&
              !onPlaced &&
              !(onUpdateShow && subject.watchEventId && offersUpdateShow(subject, step))
                ? () => {
                    // `close` is a no-op against the server at this point — `apply` cleared
                    // `openSession` the moment the placement landed, because the server
                    // deletes a session it has finished. It is still the way out, so the
                    // sheet unmounts through the same path every other exit uses.
                    //
                    // **This becomes wrong the moment a caller serialises its handover**,
                    // which `app/(tabs)/log.tsx` and `app/title/[id].tsx` will: `close`
                    // runs `onClose`, the caller clears this sheet, and the unmount lands
                    // in the same commit as the dismissal request — React Native drops a
                    // modal's listener on unmount, so `onDismiss` never fires and the
                    // handoff never settles. Deferred with that work, deliberately: the
                    // onboarding path here uses `onPlaced` and never reaches this line.
                    void close();
                    // WS-TVC §3B: Add details does not resolve the show. When Update Show was
                    // offered, the decision rides along to the details sheet.
                    const decided =
                      onUpdateShow && offersUpdateShow(subject, step)
                        ? {
                            showId: step.parent!.mediaItemId,
                            bucket: step.parent!.bucket,
                            linkedPlacementId: step.placementId!,
                            showScore:
                              myScores.data?.get(step.parent!.mediaItemId)?.score ?? null,
                          }
                        : undefined;
                    onFinishLog({
                      score: step.score,
                      position: step.position,
                      category: step.category,
                      ...(decided ? { showDecision: decided } : {}),
                    });
                  }
                : undefined
            }
          />
        ) : step?.state === 'comparing' ? (
          <Comparison
            subject={subject}
            pivotId={step.pivotId}
            skipped={step.skipped}
            surface={surface}
            coach={coaching}
            onCoachShown={reportCoachShown}
            busy={busy}
            onPick={(winnerId) => {
              spendCoach();
              void act(
                () =>
                  withIntent(
                    `answer:${step.sessionId}:${winnerId}`,
                    (op) => rankAnswer(step.sessionId, winnerId, subject.id, op),
                    outcomeUnknown,
                  ),
                1,
              );
            }}
            onBack={() => {
              spendCoach();
              void act(
                () =>
                  withIntent(
                    `back:${step.sessionId}:${step.pivotId}`,
                    (op) => rankBack(step.sessionId, subject.id, op),
                    outcomeUnknown,
                  ),
                -1,
              );
            }}
            onSkip={() => {
              spendCoach();
              void act(
                () =>
                  withIntent(
                    `skip:${step.sessionId}:${step.pivotId}`,
                    (op) => rankSkip(step.sessionId, subject.id, op),
                    outcomeUnknown,
                  ),
                0,
                true,
              );
            }}
            onClose={() => void close()}
          />
        ) : step?.state === 'failed' ? (
          /**
           * Three failures, and the third one is not a failure.
           *
           * `changed` is `session.ts` saying it cannot prove this was a refusal — the
           * request may have committed and lost its reply, in which case the title is
           * ranked, the score is written and the feed event exists. Saying “Could not
           * rank” over that is not a small inaccuracy: it is the app telling somebody
           * nothing happened and inviting them to do it again, and doing it again is
           * what turns one intent into two `title_ranked` events on the same title.
           *
           * Independent review 30 found the route that made this matter. Re-ranking
           * inside the same bucket has no server-side refusal standing in front of it
           * — a first ranking is stopped by 23505 and a rebucket by 22023, and both of
           * those were doing retry protection by accident. This path has neither, so
           * the protection has to be the sentence: a reader who is told the outcome is
           * unknown checks before they repeat it.
           *
           * **It is idempotency now, and the offer of a retry is what changed.** The
           * ranking RPCs took no operation id until `20260825000200`, so nothing on the
           * server could recognise a replay and the only safe thing this screen could
           * say was "go and look". They take one now, `lastAttempt` re-runs under the
           * same one, and the server answers the retry with what the lost reply said —
           * so the button below cannot rank the title a second time, record a second
           * comparison, or write a second `title_ranked` event.
           *
           * The sentence stays honest about the uncertainty even so, because the
           * uncertainty is real: this reader genuinely does not know yet whether their
           * ranking landed. What has changed is that finding out no longer costs them a
           * trip to their collection.
           */
          <Centred>
            <Text variant="title2" style={styles.centre}>
              {step.changed
                ? 'Not sure that landed'
                : step.restart
                  ? 'That session ended'
                  : 'Could not rank'}
            </Text>
            <Text variant="body" tone="secondary" style={styles.centre}>
              {step.changed
                ? `We lost the connection before hearing back, so ${subject.title} may already be ranked. Try again — we will pick up where this left off rather than ranking it twice.`
                : step.message}
            </Text>
            {step.changed && lastAttempt ? (
              <Button
                label="Try again"
                disabled={busy}
                disabledReason="Still trying."
                onPress={() => {
                  // No progress: a retry is the same comparison, not another one, and
                  // counting it would inflate `ranking_completed`'s `comparisons`. The
                  // skip flag does travel, because the ambiguous attempt counted
                  // nothing and this is the attempt that learns whether it landed.
                  void act(lastAttempt.run, 0, lastAttempt.skip);
                }}
              />
            ) : null}
            <Button label="Close" kind="secondary" onPress={() => void close()} />
          </Centred>
        ) : step?.state === 'ended' ? (
          /**
           * Undo at the first comparison: the server ended the session, and the title
           * is exactly where the bucket tap left it — Logged, in the Collection, with no
           * position and therefore no score. That last half is the part the old copy
           * ("stays logged, rank it whenever you like") left the reader to infer, and
           * the pre-GTM audit found a stranger cannot: a title that is "in your
           * collection" reads as finished. So the outcome is stated in full, including
           * where the ranking can be picked up again (2026-09-07). Copy only — nothing
           * about the session, the bucket or the unranked contract moved.
           */
          <Centred>
            <Text variant="title2" style={styles.centre}>
              Logged, not ranked yet
            </Text>
            <Text variant="body" tone="secondary" style={styles.centre}>
              {subject.title} is saved in your Collection without a bingd score. Rank it from
              your Collection or its title page whenever you like.
            </Text>
            <Button label="Done" onPress={() => void close()} />
          </Centred>
        ) : (
          <Centred>
            <Text variant="body" tone="tertiary">
              Working out what to ask…
            </Text>
            {/* A way out while the first request is in flight. Without it the only exit is
                the hardware back button, which is not an exit a person can see. */}
            <Button label="Close" kind="secondary" onPress={() => void close()} />
          </Centred>
        )}
      </View>
    </Sheet>
  );
}

/**
 * **How wide each comparison card may be, on this device** (founder polish, 2026-09-22).
 *
 * It was pinned to `poster.md` (88pt), which on a modern phone left the two posters small
 * in the middle of a lot of nothing. This clamps rather than picking a second fixed size:
 * half the width the row actually has, capped so the pair never dominates, and capped
 * again against height so a short screen does not push the controls off the bottom. The
 * floor is the old 88, so the smallest phones are no worse off than they were.
 */
/** The text scale from which the comparison takes its large-text layout (BI3). */
const LARGE_TEXT = 1.3;

export function useCardWidth() {
  const { width, height, fontScale } = useWindowDimensions();
  // Two gutters, the gap either side of the divider, and the divider itself.
  const room = width - theme.layout.gutter * 2 - (HONEY ? theme.space[2] : theme.space[4]) * 2 - 2;
  // A poster is 2:3, so its height is width / aspect. Keep the pair under ~38% of the
  // screen so the question, the names and the controls all keep their places.
  // At a large text size the names take a third line and the controls may wrap (BI3), so
  // the posters give that height back rather than pushing Undo or Can't decide off a short
  // phone. Both cards still share one width.
  const share = HONEY && fontScale >= LARGE_TEXT ? 0.3 : 0.38;
  const byHeight = height * share * theme.layout.aspect.poster;
  return Math.max(
    theme.poster.md.width,
    Math.min(Math.floor(room / 2), Math.floor(byHeight), HONEY ? 180 : 156),
  );
}

/**
 * Exported for Refine (T5), which asks the same question with the same two cards and the
 * same Undo / Too tough row. It draws its own header — the target, its position and the
 * round's progress — so it passes `topBar={false}` rather than stacking a second Close.
 */
export function Comparison({
  subject,
  pivotId,
  skipped,
  busy,
  surface,
  onPick,
  onBack,
  onSkip,
  onClose,
  topBar = true,
  coach = false,
  onCoachShown,
}: {
  /**
   * `kind` is here for the Details affordance under the card, which says a different
   * true sentence for a film and for a season, and for the event that fires when it is
   * pressed. It is on `RankingSubject` already; this only stops the type dropping it on
   * the way through.
   */
  subject: {
    id: string;
    title: string;
    posterUri?: string | null;
    kind: 'movie' | 'season' | 'series';
  };
  pivotId: string;
  skipped: boolean;
  busy: boolean;
  /**
   * Where this comparison is being made, which changes exactly one word — the skip
   * control's label. See the note on that Button. It is the same `surface` the session
   * already carries for analytics, threaded one level further rather than re-derived.
   */
  surface: Surface;
  onPick: (winnerId: string) => void;
  onBack: () => void;
  onSkip: () => void;
  onClose: () => void;
  /** Whether to draw the Close row. Off only when the host screen has its own. */
  topBar?: boolean;
  /**
   * The First Five's one-time coach line under the question (OB-3). Off everywhere except
   * the comparison the onboarding session decides to coach; Refine never passes it.
   */
  coach?: boolean;
  /**
   * Called when the coach line is on screen beside a pair the reader can answer (OB2-FIX2):
   * the exposure `ranking_completed.coach_shown` reports. Not called while the opponent is
   * still loading, nor on the connection-error branch, which draws no coach at all.
   */
  onCoachShown?: () => void;
}) {
  const styles = useStyles();
  /**
   * Which title the reader asked to be reminded about, if any.
   *
   * Local to the comparison and deliberately not lifted: it is not session state, the
   * server knows nothing about it, and a comparison that ends while the reminder is
   * open takes the reminder with it — which is correct, because the title it was about
   * is no longer on screen.
   */
  const [recalling, setRecalling] = useState<string | null>(null);
  const cardWidth = useCardWidth();

  const {
    data: pivot,
    isError,
    isFetching,
    refetch,
  } = useQuery({
    // Its own key, not queryKeys.title: this is three columns, and a title screen caching a
    // whole row under the same key would hand whichever ran first to the other.
    queryKey: queryKeys.comparisonCard(pivotId),
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('media_items')
        // `kind` joins the three columns this card has always read. The Details
        // affordance under it describes a different sheet for a film and for a season,
        // and this is one more column on a request that was being made anyway.
        .select('id, kind, title, poster_path')
        .eq('id', pivotId)
        .single();
      if (error) throw error;
      return data as {
        id: string;
        kind: 'movie' | 'season' | 'series' | null;
        title: string;
        poster_path: string | null;
      };
    },
  });

  /**
   * The coach was seen: drawn, with the opponent loaded and no error in its place. Kept
   * above the error branch's early return so the hook order never changes; the latest
   * callback is read through a ref so a re-render cannot report twice.
   */
  const coachVisible = coach && !isError && Boolean(pivot);
  const onCoachShownRef = useRef(onCoachShown);
  useEffect(() => {
    onCoachShownRef.current = onCoachShown;
  }, [onCoachShown]);
  useEffect(() => {
    if (coachVisible) onCoachShownRef.current?.();
  }, [coachVisible]);

  if (isError) {
    // The alternative is a card reading "…" that the user can still tap, which records a
    // preference over something they were never shown.
    return (
      <View style={styles.comparison}>
        {topBar ? <TopBar onClose={onClose} /> : null}
        <Centred>
          <Text variant="title2" style={styles.centre}>
            Could not load the other title
          </Text>
          <Text variant="body" tone="secondary" style={styles.centre}>
            Comparing needs a connection. The answers you have given are saved.
          </Text>
          <Button label="Try again" onPress={() => void refetch()} disabled={isFetching} />
          <Button label="Close" kind="secondary" onPress={onClose} />
        </Centred>
      </View>
    );
  }

  // Both cards wait for it, not just the pivot's. Leaving the subject tappable meant a user
  // could answer a comparison whose other side was still an ellipsis.
  const waiting = busy || !pivot;
  /**
   * The opponent's kind, narrowed to the two a ranking can hold.
   *
   * `media_items.kind` also carries `series`, which is a grouping rather than a rankable
   * unit (PRD §10) and can never be a pivot — and while the row is still in flight there
   * is no kind at all. Both collapse to `movie`, which is what the card said for every
   * title before this and is only ever read while it is unpressable.
   */
  const pivotKind =
    pivot?.kind === 'season' ? 'season' : pivot?.kind === 'series' ? 'series' : 'movie';

  return (
    <ComparisonFrame topBar={topBar} onClose={onClose}>
      {/**
       * The question and, on the First Five's first comparison, the coach line under it
       * (OB-3), held as one block so the line sits with the question it explains — a line
       * gap, `space[2]`, rather than the section gap between the question and the pair.
       * Without the coach this is the question alone and nothing about the pair, its
       * controls or the reveal moves.
       */}
      <View style={styles.question}>
        <Text variant={HONEY ? 'title2' : 'headline'} style={styles.centre} accessibilityRole="header">
          Which did you like more?
        </Text>
        {coach ? (
          <View style={styles.coach} testID="comparison-coach">
            <Text variant="footnote" style={styles.centre} accessibilityRole="text">
              New to this? Tap the one you liked more. Too close to call? Tap{' '}
              <Text variant="footnote" style={styles.coachEmphasis}>
                {"Can't decide"}
              </Text>
              .
            </Text>
          </View>
        ) : null}
      </View>

      <View style={styles.cards}>
        {/* `cardWidth` is the one measurement both cards take; see `useCardWidth`. */}
        <Card
          title={subject.title}
          width={cardWidth}
          kind={subject.kind}
          posterUri={subject.posterUri ?? null}
          disabled={waiting}
          onPress={() => onPick(subject.id)}
          onRecall={() => {
            track({
              name: 'comparison_info_opened',
              props: { media_kind: mediaKindOf(subject.kind), surface },
            });
            setRecalling(subject.id);
          }}
        />
        {/**
         * **A hairline, not a badge** (founder QA, 2026-09-22).
         *
         * It was a 32pt circle reading OR — Beli's device (beli-252). On the device it
         * was clutter between the only two things the screen is asking about, and the
         * question above already says the two posters are alternatives. A one-pixel rule
         * keeps them apart without adding a third object to look at.
         */}
        <View style={styles.or} accessibilityElementsHidden importantForAccessibility="no" />
        <Card
          width={cardWidth}
          title={pivot?.title ?? '…'}
          /**
           * Null until the row lands, and that is the point rather than an oversight.
           * `pivotKind` has to collapse an unresolved row to *something*, and whichever
           * it collapsed to would be a hint asserting a film's contents over a season
           * for as long as the read takes. A control with no hint reads its label and
           * stops, which is honest; the hint arrives with the row.
           */
          kind={pivot ? pivotKind : null}
          posterUri={posterUri(pivot?.poster_path, 'card')}
          disabled={waiting}
          onPress={() => pivot && onPick(pivot.id)}
          /**
           * The event fires inside the same guard the navigation does, and not beside
           * it. Details is not `disabled` while the opponent loads — it is a quiet
           * caption under a poster and dimming it would say the sheet was unavailable
           * rather than unready — so the press is real and does nothing, and an event
           * for a sheet that did not open would be a lie about a sheet nobody saw.
           */
          onRecall={() => {
            if (!pivot) return;
            track({
              name: 'comparison_info_opened',
              props: { media_kind: mediaKindOf(pivotKind), surface },
            });
            setRecalling(pivot.id);
          }}
        />
      </View>

      {/**
       * One line, and only when it is saying something.
       *
       * It used to say "Getting closer" on every comparison after the first, and "A few
       * comparisons to go" on the first. Founder feedback, and it is right: neither is
       * information. "Getting closer" is encouragement with nothing behind it — the
       * binary search's remaining range is the server's and this screen has never known
       * it — and the count it *could* honestly give is one the algorithm cannot promise
       * either. A line that changes on every comparison while telling the reader nothing
       * is a moving object next to the two posters they are trying to compare.
       *
       * What survives is the one message that is not encouragement: after a skip the
       * pair changes, and without a word for it a poster silently becoming a different
       * poster looks like a bug. Only the compact sheet reserves space for that message.
       */}
      {(!HONEY || skipped) && <View style={styles.note}>
        {skipped ? (
          <Text variant="footnote" tone="tertiary" style={styles.centre}>
            Try this one instead
          </Text>
        ) : null}
      </View>}

      {/**
       * One row, and subordinate — but a row of *controls*.
       *
       * `sm` and a secondary tone, which is the founder's first note: at `md` these were
       * 48pt tall, `headline` weight and full ink — the same physical control the app
       * uses for the primary act of a screen, sitting directly under the two posters
       * that *are* the act. They read as the question. Compact and quieter puts them
       * back where they belong without making them hard to hit: 36pt plus `hitSlop`
       * clears the 44pt target, which is the rule `Button`'s own `sm` note states.
       *
       * **`secondary` rather than `tertiary`, which is the founder's second note.**
       * Quiet went one step too far: `tertiary` is a transparent box with no border, so
       * on the device these two words sat under the posters as loose text with nothing
       * to say they could be pressed. The reference the founder gave is the compact
       * Follow back in the notification inbox — `secondary`, `sm`, with `hitSlop` for
       * the target — and this is that control, so it is drawn as that control: a raised
       * fill and a hairline border, which is exactly what makes a button look like one.
       *
       * The tone stays `secondary`, so the pair gains a container without gaining the
       * ink weight that made them compete with the posters in the first place. Equal
       * halves of the row rather than hugging their labels, so "Undo" and "Skip" are
       * the same physical size — two controls of the same rank should not differ in
       * width because one word is longer than the other.
       */}
      <View style={styles.controls} testID="ranking-controls">
        {/**
         * `Undo`, not `Back`.
         *
         * Checked against `rank_back` rather than assumed: it restores `lo`, `hi` and
         * `pivot` from the last history entry, pops that entry, and decrements the skip
         * count (20260813001600). It genuinely reverses the previous answer — the
         * search range returns to what it was before it — so `Back` was the weaker of
         * the two words, and on a screen with no navigation stack it also invited the
         * reading "leave this sheet", which is the X above.
         *
         * At the first comparison there is no answer to reverse and the server ends the
         * session instead. That is still the same promise kept: the last thing the
         * reader did was start ranking, and this undoes it. The title keeps its bucket
         * and stays Logged.
         */}
        <View style={styles.control}>
          <Button
            label="Undo"
            accessibilityLabel="Undo the last comparison"
            accessibilityHint="Puts the previous pair back."
            kind="secondary"
            size="sm"
            tone="secondary"
            stretch={HONEY}
            // 36pt plus 4 either side is the 44 design-system.md §8 requires. `sm` is
            // deliberately shorter than that on its own and says so — slop is the right
            // tool for a compact control, and a taller box is not — but the slop has to
            // be passed, which is the half review 36 found missing.
            hitSlop={theme.space[1]}
            onPress={onBack}
            disabled={busy}
            disabledReason="Waiting for the last answer to save."
          />
        </View>
        {/**
         * `Too tough`, on **every** comparison surface (founder, 2026-08-30).
         *
         * ---------------------------------------------------------------------
         * THE HISTORY, BECAUSE THIS LABEL HAS NOW MOVED TWICE
         *
         * It was "Too tough to call", which names only half of what `rank_skip` is
         * for: the founder's other case is a familiar poster and an unreliable memory,
         * and "too tough to call" is the wrong sentence for "I do not remember this one
         * well enough to say". Both want a different opponent and both have always got
         * one, because this button has always called `rank_skip`. So on 2026-08-24
         * the word became `Skip` -- shorter, broader, and the shortest thing that fits
         * under two posters on a 375pt screen.
         *
         * Then a beta tester ranked two films, met a comparison they could not call, and
         * left. "Skip" reads as *skip ahead*, and in the middle of a five-film
         * onboarding that sounds like abandoning the flow rather than asking for a
         * different opponent -- so the one control that would have kept them went unused.
         * On 2026-08-28 onboarding alone took "Too tough" back, on the reasoning that
         * the two readers are different people.
         *
         * ---------------------------------------------------------------------
         * WHY THE DIVERGENCE IS GONE
         *
         * The founder met it on the device: onboarding said Too tough, the Log tab said
         * Skip, and the same control under the same two posters had two names. The
         * per-surface argument assumed the reader who has ranked two hundred titles
         * *learnt* the button from the shorter word -- but they learnt it in onboarding,
         * under the other one, and every Rank again and every re-bucketing puts them back
         * in front of it. A control the app cannot name consistently is one whose meaning
         * the reader has to re-derive, and "Too tough" is the half that survives on its
         * own: it says why you are pressing it, which "Skip" never did.
         *
         * So it is one word on every surface -- onboarding, a first ranking, the Log tab,
         * Rank again, and every re-bucketing path that shows a comparison, all of which
         * are this component. Two words fit: `styles.control` divides the row into equal
         * halves rather than hugging its labels, so "Undo" and "Too tough" are the same
         * physical size and nothing about the layout depended on the shorter word.
         *
         * Still one control and not two. Beli offers "Too tough" and "Skip" separately
         * and both call the same thing; two buttons with one effect is a decision the
         * reader has to make for no reason.
         *
         * **The mechanism is untouched.** `rank_skip` keeps its name in the schema, it
         * writes no win, no loss and no tie, and the session's `seen_items` guarantee --
         * a pair the app has offered is never offered again (20260901000100) -- is the
         * server's, so it is the same from both surfaces.
         */}
        <View style={styles.control}>
          <Button
            /**
             * **`Can't decide`, since 2026-09-22** (founder QA of the backlog session).
             *
             * It was "Too tough". Beside the session's own *Skip title*, that read as two
             * words for one act: a reader met "Too tough" and "Skip this one" together and
             * could not tell which one left the title alone. They are genuinely different
             * — this declines THIS COMPARISON and keeps placing the same title, while Skip
             * title drops the title for the sitting — so the fix is the two names, not one
             * control (founder: do not collapse them).
             *
             * Still one word on every surface (2026-08-30): onboarding, a first ranking,
             * the Log tab, every rerank and both session sources are this component.
             */
            label="Can't decide"
            /**
             * **The word the button uses, and no other** (independent review 76).
             *
             * It read "Too tough to call. Skip this comparison", which is the older
             * label with the newer one prefixed -- so the control still said Skip to
             * anybody using VoiceOver or TalkBack, on the one surface where the founder
             * asked for the word to be gone. A screen reader is a surface.
             *
             * The effect has not been dropped with it: it moves to the hint, which is
             * where an effect belongs and where it already was. Label says what the
             * control is, hint says what pressing it does -- and "Compares against a
             * different title instead" answers the ambiguity the old spelled-out label
             * existed for, which was that "Skip" alone could be heard as skipping the
             * whole ranking.
             */
            accessibilityLabel="Can't decide between these"
            accessibilityHint="Compares against a different title instead."
            testID="ranking-too-tough"
            kind="secondary"
            size="sm"
            tone="secondary"
            stretch={HONEY}
            hitSlop={theme.space[1]}
            onPress={onSkip}
            disabled={busy}
            disabledReason="Waiting for the last answer to save."
          />
        </View>
      </View>

      {/**
       * Presented only while open, like every other sheet in the app, and *inside* the
       * comparison rather than beside it — so the session, the pivot and the answers
       * already given are all still standing behind it. Dismissing returns to the exact
       * same pair because nothing about the pair was ever unmounted.
       *
       * ---------------------------------------------------------------------------
       * **Keyed, so every open is a new sheet.**
       *
       * Presented is not the same as mounted: the component sits here unconditionally
       * and draws nothing while `recalling` is null, so there is a `<Modal>` only when
       * there is a title. Returning null unmounts its *children*, so everything they
       * hold — an expanded synopsis, an opened episode synopsis — resets on its own and
       * always did. What does not reset is the sheet component's **own** state, because
       * React keeps the instance: `showAllEpisodes`.
       *
       * So without this, a reader who opened a twenty-one episode season, pressed *Show
       * all 21 episodes*, closed it and pressed Details on the other card would get that
       * card's season already expanded to its full length — a decision they made about a
       * different show, applied to this one.
       *
       * A `key` rather than an effect that resets the flag, for the reason `Session`
       * above is keyed: it is one line, it cannot be forgotten when the next piece of
       * state is added here, and "a different title is a different sheet" is the actual
       * rule rather than a consequence of one.
       *
       * **Not a second presentation.** `recalling` only ever goes id to null to id —
       * one card's sheet covers the screen, so the other card cannot be pressed while it
       * is open — so the key never changes with a `<Modal>` mounted, and no commit both
       * unmounts one and mounts another. The `<Modal>` operation is the same one that
       * happened before this: an unmount, on close.
       */}
      <TitleRecallSheet
        key={recalling ?? 'closed'}
        mediaItemId={recalling}
        onClose={() => setRecalling(null)}
      />
    </ComparisonFrame>
  );
}

function ComparisonFrame({ topBar, onClose, children }: {
  topBar: boolean;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const styles = useStyles();
  const back = topBar ? <TopBar onClose={onClose} /> : null;
  if (!HONEY) return <View style={styles.comparison}>{back}{children}</View>;
  return (
    <View style={styles.pageBody}>
      {back && <View style={styles.backRow}>{back}</View>}
      <ScrollView
        contentContainerStyle={[styles.comparison, styles.pageComparison]}
        testID="comparison-scroll"
      >
        {children}
      </ScrollView>
    </View>
  );
}

function TopBar({ onClose }: { onClose: () => void }) {
  const styles = useStyles();
  const theme = useTheme();
  if (HONEY) {
    // P17: the page's exit, a compact 44pt back chevron at the left; no worded Close.
    return (
      <View style={styles.topBarPage}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close"
          onPress={onClose}
          style={({ pressed }) => [styles.pageBack, pressed && styles.pressed]}
          testID="ranking-page-back"
        >
          <Ionicons name="chevron-back" size={theme.layout.icon.md} color={theme.text.primary} />
        </Pressable>
      </View>
    );
  }
  return (
    <View style={styles.topBar}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Close"
        onPress={onClose}
        hitSlop={theme.space[3]}
      >
        <Text variant="headline" tone="secondary">
          Close
        </Text>
      </Pressable>
    </View>
  );
}

function Card({
  title,
  kind,
  posterUri,
  width,
  disabled,
  onPress,
  onRecall,
}: {
  title: string;
  /** What `useCardWidth` measured for this device. Both cards get the same number. */
  width: number;
  /**
   * What the Details sheet under this card will actually contain, or null while the
   * card does not know yet. Null buys silence rather than a guess — see the hint below.
   */
  kind: 'movie' | 'season' | 'series' | null;
  posterUri?: string | null;
  disabled: boolean;
  onPress: () => void;
  onRecall: () => void;
}) {
  const theme = useTheme();
  const styles = useStyles();
  const press = usePressScale({ enabled: !disabled });
  const { fontScale } = useWindowDimensions();
  // A longer name gets a third line at a large text size rather than an ellipsis after two
  // (BI3). Both cards read the same scale, so each name's box is one height and the two
  // Details controls stay level.
  const titleLines = HONEY && fontScale >= LARGE_TEXT ? 3 : 2;
  const labelHeight = titleLines * theme.typography.callout.lineHeight * Math.max(1, fontScale);

  return (
    <View style={[styles.card, { maxWidth: width }]}>
      {/**
       * Tap chooses, press-and-hold remembers.
       *
       * `Pressable` does not fire both: a press that runs long enough to call
       * `onLongPress` has its `onPress` suppressed on release, so holding a poster to
       * read about it cannot also register as picking it. That is the whole safety
       * property this gesture needed — a long press that also answered the comparison
       * would put a judgement on the server for a title the reader was still trying to
       * place.
       *
       * `delayLongPress` is React Native's default 500ms, left alone: shorter starts
       * catching deliberate taps, and this gesture is not one anybody is in a hurry to
       * complete.
       */}
      {/**
       * **The wrapper has to stretch, and forgetting that was independent review 78's
       * first P1.** `styles.card` is `alignItems: 'center'` and `styles.cardPress`
       * answers it with `alignSelf: 'stretch'` — so inserting a styleless view between
       * them moved the stretch inside the wrapper and let the wrapper itself shrink to
       * its content. With a `width="fill"` poster inside, that narrows the primary
       * target of the whole comparison screen.
       *
       * The transform composes with the stretch rather than replacing it. Every other
       * wrapper in this pass sits around a control that is already content-sized or
       * explicitly sized, which is why this is the only one that needs a style.
       */}
      <Animated.View style={[styles.cardStretch, press.pressStyle]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Choose ${title}`}
          disabled={disabled}
          /**
           * **The one tap in this app that is an opinion** (founder premium pass,
           * 2026-09-08).
           *
           * `decision`, not `selection`: answering a comparison is a judgement that goes to
           * the server and moves the reader's whole list, and it should land with more
           * weight than saving a film for later. It is also the ritual the product is
           * built around, so it is the one place a medium impact is earned.
           *
           * Fired here rather than inside `onPick` so it answers the *touch*: `onPick`
           * runs an RPC, and feedback that waits for a network round trip is feedback
           * about the network. `disabled` covers the busy case, so a tap that will not be
           * acted on cannot buzz.
           */
          onPress={() => {
            hapticDecision();
            onPress();
          }}
          onLongPress={onRecall}
          onPressIn={press.onPressIn}
          onPressOut={press.onPressOut}
          style={({ pressed }) => [styles.cardPress, pressed && styles.pressed]}
        >
          {HONEY ? (
            // P17: subtle depth, the shared lift under both posters, equal and 2:3.
            <View style={[styles.posterLift, { width }]} testID="ranking-card-poster">
              <Poster uri={posterUri} title={title} width={width} size="md" />
            </View>
          ) : (
            <Poster uri={posterUri} title={title} width={width} size="md" />
          )}
          <View
            style={HONEY ? [styles.cardTitleBox, { minHeight: labelHeight }] : styles.cardTitleBox}
            testID="ranking-card-title"
          >
            <Text variant="callout" numberOfLines={titleLines} style={[styles.centre, HONEY && { fontFamily: fontFamily.sansSemibold }]}>
              {title}
            </Text>
          </View>
        </Pressable>
      </Animated.View>

      {/**
       * The same thing again, as something you can reach.
       *
       * A long press is invisible and unreachable: VoiceOver and TalkBack have no
       * general gesture for it, and a reader who cannot hold steady has no way to
       * perform one at all. design-system.md §8's rule is that a hidden gesture may be
       * the *fast* path and never the only one, so the affordance is a real button with
       * its own label — small, under the poster it belongs to, and out of the way of
       * the two cards that are the actual question.
       */}
      {/**
       * **The word is `Details`, and it used to be "What is this?".**
       *
       * Founder feedback from physical testing. A question under both posters reads as
       * the screen being unsure rather than as an offer, and at 375pt three words wrap
       * to two lines under one title and one line under the other — so the pair stops
       * being symmetrical at the exact moment symmetry *is* the question. `Details` is
       * one word, cannot wrap, and names what is behind it.
       *
       * The glyph is what keeps it reading as a control at caption size; a bare word in
       * tertiary ink under a poster is the same "loose text" the founder objected to in
       * the row below. It is hidden from screen readers because the label on the
       * Pressable already says the whole sentence.
       */}
      {HONEY ? (
        /**
         * **P17: a compact info button on the poster's bottom right** (owner review), in place of
         * the Details caption under it. Ink round Parchment, legible on any poster; the whole
         * 44pt square answers, and it is the poster's sibling rather than inside its choose
         * control, so a tap on it opens the title's details and can never vote.
         */
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Details about ${title}`}
        accessibilityHint={
          kind === null
            ? undefined
            : kind === 'season'
              ? 'Shows the year, the episodes in it, and what it is about.'
              : kind === 'series'
                ? 'Shows the year, who created it, and what it is about.'
                : 'Shows the year, the runtime, the cast, and what it is about.'
        }
          onPress={onRecall}
          style={({ pressed }) => [styles.info, pressed && styles.pressed]}
          testID="ranking-card-info"
        >
          <View style={styles.infoDisc}>
            <Ionicons
              name="information"
              size={theme.layout.icon.sm}
              color={brand.parchment}
              accessibilityElementsHidden
              importantForAccessibility="no"
            />
          </View>
        </Pressable>
      ) : (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Details about ${title}`}
        /**
         * **The hint describes the sheet that opens, and there are two of them.**
         *
         * One sentence served both kinds and named the film's contents: the year, the
         * runtime, the cast. A season's sheet has no runtime, and since the memory-aid
         * pass it has no cast line either — what it has is the episodes, which are the
         * whole reason somebody opens it on a season. A hint promising three things that
         * are not there, and omitting the one that is, is worse than no hint, and it is
         * the only description of this control a screen reader ever gets.
         */
        accessibilityHint={
          kind === null
            ? undefined
            : kind === 'season'
              ? 'Shows the year, the episodes in it, and what it is about.'
              : kind === 'series'
                ? 'Shows the year, who created it, and what it is about.'
                : 'Shows the year, the runtime, the cast, and what it is about.'
        }
        hitSlop={theme.layout.minTapTarget / 2}
        onPress={onRecall}
        style={({ pressed }) => [styles.recall, pressed && styles.pressed]}
      >
        <Ionicons
          name="information-circle-outline"
          size={theme.layout.icon.sm}
          color={HONEY ? theme.semantic.action : theme.text.tertiary}
          accessibilityElementsHidden
          importantForAccessibility="no"
        />
        <Text variant="caption" tone={HONEY ? "action" : "tertiary"}>
          Details
        </Text>
      </Pressable>
      )}
    </View>
  );
}

/**
 * The reveal (design-system.md §9): a deep Maroon panel with the **score** in Parchment
 * at display size, then the title, then rank context.
 *
 * Maroon since 2026-08-16, on the founder's device report. It was Amber, which is the
 * milestone colour — so the one moment the app states a score at its largest was the
 * one place that did not use the score system. `ScoreBadge` has been Maroon in every
 * list and on every title page for weeks; a reveal in a different colour reads as a
 * different kind of number, and then the badge the user meets a second later looks
 * like a demotion. Both are now `semantic.score`, and the pair is asserted at 7.4:1.
 *
 * The number keeps carrying the meaning. There is deliberately still no red/yellow/green
 * grading here — that reasoning is in `color.ts` and survives the colour change intact.
 *
 * The score is the hero, not the ordinal — founder decision, 2026-08-15. This screen
 * had not caught up: it rendered `#{position}` at `reveal` size while `score.ts` sat
 * unused. The reasoning for the swap is worth keeping: `#4` counting up from zero
 * passes through three numbers that are each a lie about a different film, and `#118`
 * is an anticlimax where `9.1` is not — and the reveal fires most often for the
 * people who have ranked the most.
 *
 * Share is absent because share cards are not built. An action that does nothing would be
 * worse than one that is not offered yet.
 */
function ViewingDetails({item,id,user,finishRef}:{item:string;id:string;user:string;finishRef:{current:(()=>Promise<boolean>)|null}}){
 const history=useWatchHistory(user,item);
 const people=useTaggablePeople(user);
 const client=useQueryClient();
 const event=history.data?.events.find(row=>row.id===id);
 const details=history.data?.details.get(id);
 if(!event) return history.isFetching ? <Text tone="secondary">Loading this watch…</Text> :
 <Button label="Reload watch details" kind="secondary" onPress={()=>void history.refetch()}/>;
 return <View style={{alignSelf:'stretch'}}><WatchEditor key={id} event={event}
   context={viewingLabel((history.data?.events.indexOf(event)??-1)+1)??'First watch'} finishRef={finishRef}
   note={details?.note??null} memory={details?.memory} companions={details?.companions??[]} shared={details?.shared??false}
   sharedSpoilers={details?.spoilers??false} startSharing={false} holdsTitleReview={history.data?.titleReviewWatchId===id}
   people={people.data??[]} peopleLoading={people.isPending} onlyWatch={false} busy={false}
   onCancel={()=>{}} onRemove={()=>{}}
   onSave={edit=>saveWatchEdit(id,edit,()=>invalidateAfterCollectionChange(client,user,item,{}))}/>
 </View>
}
function Reveal({
  art,
  eventBack,
  eventId,
  score,
  position,
  movement,
  category,
  bucket,
  subjectId,
  title,
  surface,
  earned = [],
  onDone,
  onFinishLog,
  finishLogLabel = 'Add details',
  onUpdateShow,
  onKeepShow,
  keeping = false,
  keepError = null,
}: {
  art:RankingSubject;
  eventBack: { current: (() => void) | null };
  eventId?: string | null;
  /** What *Add details* says (`RankingSheetProps.finishLogLabel`). */
  finishLogLabel?: string;
  /** Keep Show (WS-TVC): present exactly when Update Show is. */
  onKeepShow?: () => void;
  keeping?: boolean;
  keepError?: string | null;
  /**
   * **Update Show**, when this season's placement may lead into its show's correction.
   * Present only when the session decided every condition holds (`onUpdateShow` on the
   * sheet); absent, the reveal ends exactly as it always has.
   */
  onUpdateShow?: () => void;
  /** Awards this placement unlocked, from the ledger diff. Empty is the ordinary case. */
  earned?: { awardKey: string; tierKey: string; goalVersion?: number }[];
  score: number;
  position: number;
  /** Where it was before, on a re-ranking; null on a first one. */
  movement?: PlacedMovement | null;
  category: string;
  bucket: string;
  subjectId: string;
  title: string;
  /** Where this reveal is happening; onboarding's reveals carry one extra line. */
  surface: Surface;
  onDone: () => void;
  onFinishLog?: () => void;
}) {
  const styles = useStyles();
  const profile = useCurrentProfile();
  const readableCategory = CATEGORY_NAME[asRankingCategory(category)];
  // Honey counts from 0.0; Paper from the band's own floor (count-up.ts).
  const shown = useCountUp(score, HONEY ? 0 : revealFloor((bucket as Bucket) ?? 'loved'), HONEY ? 1000 : undefined);

  // The ranked list for this category, which the collection already caches under the
  // key `apply` invalidated when the title was placed — so this resolves to the list
  // *including* it, and no new query or endpoint is needed to derive a genre rank.
  const { data: ranked } = useRankedCollection(profile.id, asRankingCategory(category));

  /**
   * **The reveal never names a placement worse than tenth** (founder, 2026-09-05, off a
   * physical Android pass).
   *
   * What it showed was every placement it could compute, stacked:
   *
   *     #19 in Movies
   *     Below Spirited Away
   *     Above Harold & Kumar Go to White Castle
   *     #6 Science Fiction · #7 Action
   *
   * Four lines of ordinal under a score, and the largest number on the screen is the one
   * saying least. `#19 in Movies` is not a fact about the film; it is a fact about how
   * much the reader has ranked, and it was leading the block and pushing the two that
   * *are* about the film to the bottom.
   *
   * The rule is `hero-rank.ts`'s, which has drawn at most one top-ten label on the title
   * page since 2026-08-28, applied here with the reveal's own allowance of two lines:
   *
   *   1. **Top ten overall** — `#7 in Movies`, and the genres are suppressed. The broad
   *      claim is the stronger one, so the narrower ones would only dilute it.
   *   2. **Otherwise the top-ten genres**, at most two, and never one worse than tenth.
   *   3. **Otherwise nothing.** The block simply ends after the anchors, and no gap is
   *      reserved — the same rule `PersonalState` follows for a null ordinal.
   *
   * Nothing about the arithmetic moved. `position` is still `rankings.position`, the
   * genre ranks still come off the same cached list by the same proportional ordering,
   * and the anchors are still the two names either side. This is a filter on what is
   * printed, and `genre-rank.ts` holds it so both surfaces read one number.
   */
  const genres = ranked ? shownGenreRanksFor(subjectId, ranked) : [];
  const showsOverall = position <= TOP_RANK_SHOWN;

  /**
   * **What the reveal calls the thing it just ranked** (founder, physical Android,
   * 2026-09-06).
   *
   * It printed `subject.title`, which for a season is `media_items.title` — and TMDB
   * writes that as "Season 1". So a reader who had just ranked Vincenzo's first season
   * saw a score, the words **Season 1**, and then `Below Fullmetal Alchemist:
   * Brotherhood, S1` underneath: the two names either side of it identified themselves
   * and the one it was about did not.
   *
   * `compactName` is the app's one answer to that and has been since 2026-08-16 — the
   * anchors below already go through it, via `rank-neighbours`. Reading the subject's
   * own row out of the same list and passing it through the same function is what makes
   * the three lines agree by construction rather than by two call sites being kept in
   * step. A movie's row returns its own title untouched, so nothing about a film moves.
   *
   * Falls back to the prop while the list is still refetching, which is the same render
   * on which the anchors are absent — so the reveal degrades to exactly what it said
   * before this change rather than to nothing.
   */
  const subjectRow = ranked?.find((row) => row.mediaItemId === subjectId);
  const displayTitle = (subjectRow ? compactName(subjectRow) : null) ?? title;

  /**
   * ---------------------------------------------------------------------------
   * **THE PAYOFF** (founder premium pass, 2026-09-08)
   *
   * Ranking is the ritual this product is built on, and until now its ending had no
   * moment in it: the last comparison was answered and the reveal was simply *there* on
   * the next frame, at full size, in full colour. The score is the thing a reader worked
   * three or four comparisons to earn and it arrived like a re-render, because that is
   * what it was.
   *
   * One entrance, on the panel and the copy together, saying **your ranking has been
   * established**:
   *
   *   opacity 0 → 1        so it arrives rather than replaces
   *   scale    0.94 → 1    so it settles into place instead of appearing at it
   *   translateY 10 → 0    a hand's-breadth of rise, which is what stops the scale
   *                        reading as a zoom
   *
   * 280ms on `Easing.out(cubic)` — most of the distance is covered in the first third,
   * so it is *quick* and only the settle is visible. The brief's ceiling is "a few
   * hundred milliseconds at most" and this is inside it.
   *
   * **What it deliberately is not.** No confetti, no bounce, no spring overshoot, no
   * staggered lines, and nothing blocking: the panel is interactive from frame one, so a
   * reader who presses Done immediately is not waiting on an animation to finish. Nothing
   * about the placement, the score, the RPC or the telemetry is inside this — it is a
   * transform and an opacity on content that was already computed and already correct.
   *
   * The success haptic fires from the same effect, once, on mount. `Reveal` is mounted by
   * `step?.state === 'placed'`, which happens exactly once per completed placement, so a
   * re-render cannot repeat it and a second ranking gets its own mount.
   *
   * Reduce Motion: the entrance is skipped outright — the value is set to 1 and nothing
   * moves — and **the haptic still fires**, because it is not motion. That is the whole
   * point of keeping the two settings separate.
   *
   * ---------------------------------------------------------------------------
   * **WAITING TO BE TOLD, WHICH IS INDEPENDENT REVIEW 78'S SECOND P1**
   *
   * The first version read `useReducedMotion()` and animated on mount. That hook resolves
   * *asynchronously* and returns `false` until it has an answer — so a reader with Reduce
   * Motion switched on got the entrance anyway, every time, because the mount-only effect
   * had already started it before anybody was asked and would not run again.
   *
   * `useReducedMotionState` reports whether the answer has arrived. The entrance waits for
   * it, which costs one frame nobody can see; the panel is already at opacity 0 in that
   * frame, and it is one frame. And because the effect now re-runs when the preference
   * changes, turning it on *during* the 280ms stops the animation and snaps to rest rather
   * than politely finishing the movement somebody just asked not to see.
   *
   * `started` is what keeps it a one-shot across those re-runs: an entrance that replayed
   * every time the preference flipped would be a panel that re-arrives while it is being
   * read. The haptic is in its own mount-only effect for the same reason, and because it
   * is governed by a different switch entirely.
   */
  /**
   * **The exits are always on screen** (independent review, post-QA sprint 2). The reveal
   * grew an award block, and two awards at a large text size on a small phone made the
   * column taller than the sheet's 90% cap, with Done and Add details below the edge and
   * nothing to scroll. So everything above the exits scrolls inside a bounded body, the
   * same explicit-height pattern the title page's cast sheet uses, and the exits sit under
   * it. On an ordinary phone the body is shorter than its bound and nothing scrolls.
   */
  const { width: windowWidth, height: windowHeight, fontScale } = useWindowDimensions();

  /**
   * The reveal's exits, secondary first and the accent last — left to right in a row,
   * top to bottom when stacked, and in that order for a screen reader either way. Each
   * keeps exactly the handler it had: Done is `onDone`, Add details `onFinishLog`, Update
   * Show Ranking `onUpdateShow`. Done joins the pair unless Update Show Ranking is offered.
   */
  /**
   * **When the show is the open question** (FU1113-D, founder spec 2026-11-13; behaviour
   * WS-TVC t168u §3A): Add details (outlined secondary) on the left, Update Show Ranking
   * (filled primary) on the right, both at the standard button height and type, each
   * filling a share of the row in proportion to its label. Keep Show Ranking is the quiet
   * grey text action centred under the pair across the full width. No score in any label.
   * Done is not drawn: the sheet's close and system Back are the dismissal, and they
   * record nothing. Stacked, the primary leads. Everywhere else the exits are as they were.
   */
  const editRef=useRef<(()=>Promise<boolean>)|null>(null);
  const leaving=useRef(false);
  async function complete(action:()=>void){
    if(leaving.current || keeping) return;
    leaving.current=true;
    try{
      if(eventId && editRef.current && !(await editRef.current())) {
        leaving.current=false;
        return;
      }
      await action();
      if(action===onKeepShow) leaving.current=false;
    }catch(error){leaving.current=false; throw error;}
  }
  // Keep Back on the same save-before-exit path as Done. React clears it on unmount.
  useImperativeHandle(eventId ? eventBack : null, () => () => void complete(onDone));
  const deciding = Boolean(onUpdateShow);
  const exitPair: RevealExit[] = deciding
    ? [
        ...(onFinishLog
          ? [
              {
                label: finishLogLabel,
                kind: 'secondary',
                onPress: onFinishLog,
                testID: 'reveal-add-details',
              } as RevealExit,
            ]
          : []),
        {
          label: UPDATE_SHOW_RANKING,
          kind: 'primary',
          onPress: onUpdateShow!,
          hint: 'Re-ranks the show this season belongs to',
          testID: 'reveal-update-show',
        },
      ]
    : [
        { label: 'Done', kind: onFinishLog ? 'secondary' : 'primary', onPress: onDone },
        ...(onFinishLog
          ? [
              {
                label: finishLogLabel,
                kind: 'primary',
                onPress: onFinishLog,
                testID: 'reveal-add-details',
              } as RevealExit,
            ]
          : []),
      ];
  const exitsStacked = deciding
    ? !decisionExitsFitRow(
        exitPair.map((exit) => exit.label),
        windowWidth,
        fontScale,
      )
    : !revealExitsFitRow(
        exitPair.map((exit) => exit.label),
        windowWidth,
        fontScale,
      );
  // Stacked, the primary comes first.
  const shownExits = deciding && exitsStacked ? [...exitPair].reverse() : exitPair;
  const exitRows = (exitsStacked ? exitPair.length : 1) + (onUpdateShow ? 1 : 0);

  const revealBodyMax = Math.max(
    REVEAL_BODY_MIN,
    Math.round(windowHeight * 0.9) -
      REVEAL_CHROME -
      Math.round(REVEAL_EXIT_ROW * exitRows * fontScale),
  );

  const { reduced: reducedMotion, known: motionKnown } = useReducedMotionState();
  const [entrance] = useState(() => new Animated.Value(0));
  const started = useRef(false);

  useEffect(() => {
    // One placement, one success. `Reveal` is mounted by `step?.state === 'placed'`,
    // which happens exactly once per completed ranking.
    hapticSuccess();
  }, []);

  useEffect(() => {
    if (!motionKnown) return;

    if (reducedMotion) {
      // Covers both "on before the reveal opened" and "switched on halfway through it".
      entrance.stopAnimation();
      entrance.setValue(1);
      return;
    }

    if (started.current) return;
    started.current = true;

    Animated.timing(entrance, {
      toValue: 1,
      // BI3: a little longer and on a steeper ease, so the score lands rather than fades.
      // Still one native-driven value under 400ms, and the exits below never move.
      duration: HONEY ? 360 : 280,
      easing: HONEY ? Easing.out(Easing.exp) : Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [motionKnown, reducedMotion, entrance]);

  /**
   * **The cinematic reveal** (BI3): the same one value, read two ways. The score panel
   * blooms first, up from a deeper scale; the title and its placement follow a beat later,
   * rising into place. No second animation and no timer, so Reduce Motion (value set to 1)
   * still shows everything at once, and nothing waits on it.
   */
  const panelEntrance = HONEY
    ? {
        opacity: entrance.interpolate({ inputRange: [0, 0.45, 1], outputRange: [0, 1, 1] }),
        transform: [
          { scale: entrance.interpolate({ inputRange: [0, 1], outputRange: [0.86, 1] }) },
          { translateY: entrance.interpolate({ inputRange: [0, 1], outputRange: [6, 0] }) },
        ],
      }
    : null;
  const identityEntrance = HONEY
    ? {
        opacity: entrance.interpolate({ inputRange: [0, 0.3, 1], outputRange: [0, 0, 1] }),
        transform: [
          { translateY: entrance.interpolate({ inputRange: [0, 0.3, 1], outputRange: [16, 16, 0] }) },
        ],
      }
    : null;

  const entranceStyle = {
    opacity: entrance,
    transform: [
      {
        scale: entrance.interpolate({ inputRange: [0, 1], outputRange: [0.94, 1] }),
      },
      {
        translateY: entrance.interpolate({ inputRange: [0, 1], outputRange: [10, 0] }),
      },
    ],
  };

  /**
   * The two names either side of it, off the same list, so this costs no second read.
   * Empty until that list has refetched, which is why the block below renders nothing
   * rather than a placeholder: an absent neighbour line is invisible, and a skeleton
   * where a film's name is about to appear is not.
   */
  const { higher, lower } = ranked
    ? neighboursFor(subjectId, ranked)
    : { higher: null, lower: null };

  /**
   * The placement, in the reader's words rather than the schema's.
   *
   * `in` is doing work: "#7 Movies" is a label and "#7 in Movies" is a sentence about
   * where something sits. The category is `TV` for seasons, which is the only claim
   * this line is allowed to make about them -- a season is ranked against other seasons
   * and never against its own series, so nothing here says "#7 show".
   */
  /**
   * **A re-ranking says where it went** (founder QA, 2026-09-21): *Moved from #8 → #2*,
   * or *Still #2*, in the placement's own line. Private and exact at any depth (§E.2), so
   * the top-ten rule does not apply to it — the reader asked where this title now sits
   * relative to where it was, and the answer is the same kind of fact at #40 as at #4.
   */
  const moved = movement ? movementSentence(movement, position) : null;
  const placement = HONEY
    ? `${moved ?? '#' + position} in ${readableCategory}`
    : moved ?? (showsOverall ? `#${position} in ${readableCategory}` : null);

  /**
   * `#6 Science Fiction · #7 Action`, and only when the overall placement is not being
   * shown — see the rule above. Two at most, none worse than tenth, and still no
   * denominator: that is on the title page.
   */
  const genreContext = HONEY || showsOverall || moved ? '' : genres.map(formatGenreRank).join('  ·  ');

  /**
   * The whole placement, said once, for the summary the panel carries.
   *
   * Every line below is hidden from the accessibility tree, which is what the context
   * line already did: the panel speaks all of it, and a screen reader that reads the
   * ordinal twice is worse than one that reads it once. Genres are joined with a stop
   * rather than the interpunct they are drawn with, because a screen reader says the
   * character.
   */
  /**
   * What each new award is called, by the one function every award surface names them
   * with. Two at most: a ranking that crossed more tiers than that still celebrates each
   * one after the sheet closes, and the reveal is not the place for a list.
   */
  const awards = earned.slice(0, REVEAL_AWARDS_SHOWN).map((award) => ({
    ...award,
    ...awardAnnouncement({ key: award.awardKey, tierKey: award.tierKey, goalVersion: award.goalVersion }),
  }));

  const spokenPlacement = [
    `${displayTitle} scored ${formatScore(score)} out of 10.`,
    // Whichever of the two the screen is drawing, in the order it draws them — which
    // moved on 2026-09-06 and moves here with it. A summary that read out a placement
    // the screen decided not to show would be the founder's complaint again, with a
    // screen reader as the surface.
    placement ? `${placement}.` : null,
    genreContext ? `${genres.map(formatGenreRank).join('. ')}.` : null,
    higher ? `Below ${higher.name}.` : null,
    lower ? `Above ${lower.name}.` : null,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <View style={[styles.reveal,HONEY && styles.pageBody]}>
      <ScrollView
        style={[styles.revealScroll, HONEY ? styles.pageBody : { maxHeight: revealBodyMax }]}
        contentContainerStyle={styles.revealBody}
        bounces={false}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        testID="reveal-body"
      >
      {HONEY ? <View style={{alignSelf:'stretch',gap:8,flexGrow:1}}>
        <LogPageHead heading={art.receiptTitle??displayTitle} posterTitle={title} posterUri={art.posterUri??null}
          backdropUri={art.backdropUri} label="Ranked" onClose={()=>void complete(onDone)}
          meta={art.receiptMeta??readableCategory}/>
        <RankReceipt moved={!!moved} summary={spokenPlacement} score={score} shown={shown} placement={placement??'#'+position}
/>
      </View> : <>
      {/* The entrance is on the panel and the identity block together rather than on the
          whole reveal, so the buttons at the bottom of the sheet do not move — a control
          that slides while a thumb is travelling toward it is the one kind of motion that
          costs something. See `entranceStyle`. */}
      <Animated.View
        style={[styles.panel, panelEntrance ?? entranceStyle]}
        testID="reveal-panel"
        accessibilityRole="summary"
        accessibilityLabel={spokenPlacement}
      >
        <Text variant="reveal" style={styles.revealScore} numberOfLines={1} adjustsFontSizeToFit accessibilityElementsHidden>
          {formatScore(shown)}
        </Text>
      </Animated.View>

      {/**
       * **The title and its placement are one block** (founder, physical Android,
       * 2026-09-07).
       *
       * The order was already score, title, placement, anchors — and on a device it
       * still did not read that way, because the *spacing* said something else. The
       * reveal's own `space[6]` sat between the title and the placement while only
       * `space[2]` sat between the placement and the two names beneath it, so `#6 Drama`
       * looked like the first line of the anchor block rather than the subtitle of the
       * title above it. Structure was right and grouping was wrong, which is a thing a
       * tree-order test cannot see and a physical pass can.
       *
       * So the subtitle now lives *inside* the title's own block at `space[1]`, and the
       * anchors are a sibling of that block, taking the reveal's full `space[6]`. The
       * gap that used to be above the placement is now below it, which is the whole
       * correction: what a reader sees is a title with a placement attached, then some
       * air, then where it landed.
       */}
      <Animated.View style={[styles.identity, identityEntrance ?? entranceStyle]}>
        <Text variant="title2" style={styles.centre}>
          {displayTitle}
        </Text>

        {/**
         * **The accomplishment, directly under the title, and now the loud line**
         * (post-QA sprint 2, 2026-11-05 — the founder reversed the 2026-09-06 hierarchy).
         *
         * The reveal had the two neighbours' names in a larger face than `#9 Thriller`,
         * so what a reader took away was "below Double Indemnity" rather than "my ninth
         * best thriller". It is now: score, title, **placement**, the neighbours small,
         * then anything earned. Which lines are printed is unchanged — the top-ten rule,
         * the overall-suppresses-genres rule and the movement sentence are exactly as
         * they were; only their weight moved. Maroon, the accent of the score above it,
         * in the headline face: a subtitle that is plainly the result.
         */}
        {placement || genreContext ? (
          <View style={styles.accomplishment} testID="reveal-accomplishment">
            {placement ? (
              <Text
                variant="headline"
                style={[styles.centre, styles.accomplishmentText]}
                accessibilityElementsHidden
                testID={moved ? 'reveal-movement' : undefined}
              >
                {placement}
              </Text>
            ) : null}
            {genreContext
              ? genres.map((entry, index) => (
                  <View key={entry.genre} style={styles.accomplishmentItem}>
                    {index > 0 ? (
                      <Text variant="headline" tone="tertiary" accessibilityElementsHidden>
                        ·
                      </Text>
                    ) : null}
                    <Text
                      variant="headline"
                      style={[styles.centre, styles.accomplishmentText]}
                      accessibilityElementsHidden
                      testID="reveal-genre-rank"
                    >
                      {formatGenreRank(entry)}
                    </Text>
                  </View>
                ))
              : null}
          </View>
        ) : null}
      </Animated.View>

      {/**
       * The two names either side, last and quietest — and now a block of their own.
       *
       * "#7" is abstract and "below Dune, above The Batman" is an opinion, which is why
       * they are here at all. But they are context for the placement above them rather
       * than part of it, and while they shared a container with the placement at
       * `space[2]` the four lines read as one undifferentiated column of small type.
       * Out here they take the reveal's `space[6]`, which is the breathing room the
       * founder asked for and the thing that makes the placement read as a subtitle.
       *
       * Nothing is invented to sit above a #1 or below a last place. The line that
       * would name it is simply absent.
       *
       * **`Below:` and `Above:` lead in Ink; the names stay secondary** (UI refinement
       * B2, 2026-11-15). The words were tertiary and the names secondary, so the line's
       * structure was the quietest thing on it. Now the label is the primary ink at
       * Inter Medium with a colon, the same footnote size, and the name after it keeps
       * the secondary tone — the reader sees what the line is, then whose name it is.
       *
       * **A long name wraps; it is never cut.** Each line was clamped to one, which hid
       * the end of a name like "The Assassination of Jesse James by the Coward Robert
       * Ford". The label and the name are one centred paragraph, so the name wraps under
       * the label with the paragraph's own width (the anchors block stretches to the
       * reveal), and the reveal body above Done already scrolls when it runs long.
       */}
      {HONEY && (higher || lower) ? (
        <Text variant="footnote" tone="secondary" style={styles.centre} accessibilityElementsHidden>
          {higher && lower ? `Between ${higher.name} and ${lower.name}` :
            higher ? `Below ${higher.name}` : `Above ${lower!.name}`}
        </Text>
      ) : higher || lower ? (
        <View style={styles.anchors}>
          {higher ? (
            <Text
              testID="reveal-anchor-below"
              variant="footnote"
              tone="secondary"
              style={styles.anchor}
              accessibilityElementsHidden
            >
              <Text variant="footnote" tone="primary" style={styles.anchorLabel}>
                Below:
              </Text>{' '}
              <Text variant="footnote" tone="secondary" testID="reveal-anchor-name">
                {higher.name}
              </Text>
            </Text>
          ) : null}

          {lower ? (
            <Text
              testID="reveal-anchor-above"
              variant="footnote"
              tone="secondary"
              style={styles.anchor}
              accessibilityElementsHidden
            >
              <Text variant="footnote" tone="primary" style={styles.anchorLabel}>
                Above:
              </Text>{' '}
              <Text variant="footnote" tone="secondary" testID="reveal-anchor-name">
                {lower.name}
              </Text>
            </Text>
          ) : null}
        </View>
      ) : null}

      </>}
      {/**
       * **What this ranking earned, if anything** (post-QA sprint 2, 2026-11-05).
       *
       * Only real unlocks: the rows the ranking's own transaction wrote to the ledger,
       * found by the same before-and-after diff that feeds the celebration. Nothing is
       * reserved while that read is out and nothing is drawn when it finds nothing, so a
       * ranking that earned nothing ends exactly as it did. Last, so an award that lands
       * a moment after the reveal pushes nothing above it out of place.
       */}
      {awards.length ? (
        // Each award speaks for itself rather than joining the panel's summary: it can
        // land after that summary was read, and a label that changes under a screen
        // reader is re-read or missed.
        <View style={styles.awards} testID="reveal-awards">
          {awards.map((award) => (
            <View
              key={`${award.awardKey}:${award.tierKey}`}
              style={styles.award}
              testID="reveal-award"
              accessible
              accessibilityLabel={[`New award: ${award.title}`, award.achievement]
                .filter(Boolean)
                .join('. ')}
            >
              <AwardBadge
                badge={badgeFor(award.awardKey, award.tierKey)}
                earned
                size={REVEAL_AWARD_BADGE}
              />
              <View style={styles.awardCopy}>
                <Text variant="caption" tone="action">
                  New award
                </Text>
                <Text variant="subhead" numberOfLines={1}>
                  {award.title}
                </Text>
                {award.achievement ? (
                  <Text variant="caption" tone="secondary" numberOfLines={1}>
                    {award.achievement}
                  </Text>
                ) : null}
              </View>
            </View>
          ))}
        </View>
      ) : null}


      {/**
       * **Nothing is said here about Too tough** (founder, 2026-08-30).
       *
       * This slot held "You skipped a few, so this is an estimate. You can move it from
       * Rankings.", drawn whenever the server came back `adjustable` -- which it does
       * when a title lands at the middle of its surviving range because the walk ran
       * out of eligible opponents rather than because a comparison decided it.
       *
       * It is removed, and the reasoning is the founder's: pressing Too tough is a
       * legitimate answer, not a confession. A paragraph that appears only for the
       * people who used the affordance turns the one control that keeps a ranking
       * honest into something the reveal apologises for, on the screen that is supposed
       * to be the reward -- and it appeared at the moment somebody had just finished
       * their first ranking.
       *
       * **The placement itself is unchanged, and so is the flag.** `_rank_finalize`
       * still returns `adjustable` and `session.ts` still carries it; the
       * uncertainty-safe midpoint still produces it, the three-skip cap still fires
       * first, and nothing invents a comparison, a tie or a winner to fill the gap
       * (20260901000100). What went is the sentence, not the honesty behind it: the
       * reveal claims no more precision than it did before -- it states the score and
       * the placement, exactly as it does for a ranking that met no Too tough at all,
       * and the title stays as movable from Rankings as every other one.
       */}

      {eventId ? <ViewingDetails item={subjectId} id={eventId} user={profile.id} finishRef={editRef}/>:null}

      </ScrollView>

      {/**
       * **Where the reveal stopped being the end.**
       *
       * It offered Rank another and Done, which are both ways out — so a reader who had
       * just formed an opinion strong enough to place a film had nowhere to put it. The
       * founder's report is that the writing and the watch date were effectively
       * unreachable at the one moment somebody wants them, and that later tapping Ranked
       * gave no obvious way back either.
       *
       * So the primary control continues the log rather than leaving it.
       *
       * ---------------------------------------------------------------------------
       * **RANK ANOTHER IS GONE** (founder, physical Android, 2026-09-06).
       *
       * Three reasons, and the third is the one that settled it: it did not earn its
       * place, it appeared not to work on the device, and it made a three-control ending
       * out of a moment that has exactly two sensible next steps — write more about this,
       * or stop. Ranking something else starts from Search or the Collection, which is
       * where a reader is already going.
       *
       * What is left is one row of two: **Add details filled, Done outlined.** The
       * emphasis is deliberate and it is not "the app wants you to do more work" — the
       * note, the people you watched it with and the watch date are the half of a log
       * that is worth anything later, and this is the one moment somebody has them in
       * mind. Done is still one tap, still writes nothing, and nothing here is required.
       * ---------------------------------------------------------------------------
       */}
      {/**
       * **Done on the left, Add details on the right** (founder, 2026-09-08).
       *
       * The emphasis is unchanged and so is the copy: Add details is still the filled
       * maroon control and Done is still outlined. What moved is which side each sits on,
       * and the reason is conventional rather than aesthetic — the forward action belongs
       * in the trailing position, where a thumb reaching past a dismissal expects to find
       * it. Leading it with the filled button asked the reader to step over the thing they
       * were being encouraged to do in order to reach the way out.
       *
       * Both sit in equal-flex wrappers, so the pair keeps its symmetry and neither label
       * decides the row's proportions (no longer `fit`: see the exits below, P0-3). The
       * accessibility order follows the visual order because it is the same JSX order —
       * nothing here reorders at paint.
       */}
      {/**
       * **Update Show Ranking** (FU1113-D, founder spec 2026-11-13): a season that was just
       * watched, of a show the reader has ranked. No new modal, card or confirmation:
       *
       *   [ Add details ] [ Update Show Ranking ]     standard height, filled right
       *          Keep Show Ranking                    quiet grey, centred, 44pt target
       *
       * Too narrow for both labels at the reader's width and text size, it stacks with the
       * primary first: Update Show Ranking, Add details, then Keep Show Ranking.
       */}
      {/**
       * **One row, one set of rules, on every reveal** (founder QA P0-3, Android, 2026-11-12).
       *
       *   movie / show / season, Rerank:         [ Done ]        [ Add details ]
       *   season with Update Show Ranking:      (above)
       *   no log sheet to return to (onboarding): [            Done            ]
       *
       * Secondary on the left, the accent on the right; Done is the quiet exit, and the
       * accent only when it is the one action there is. Every control is a `md` Button of
       * an established kind, at its natural label size: nothing here uses `fit`, because
       * `fit`'s shrink is floored by `minimumFontScale`, which React Native's Android text
       * layout ignores (it reads `minimumFontSize` alone), so on Android a label that did
       * not fit its half shrank without limit. At 330pt "Update Show" needed 134pt of a
       * 129pt half — that was the tiny, unreadable button.
       *
       * Instead the pair keeps equal halves while both labels fit them at the reader's
       * width and text size (`revealExitsFitRow`), and stacks full width, in the same
       * order, when they would not. A label is never shrunk, clipped or truncated.
       */}
      <View
        style={[styles.revealControls, deciding && styles.revealControlsWide,HONEY && {paddingHorizontal:16}]}
        testID="reveal-controls"
      >
        <View
          style={exitsStacked ? styles.revealExitsStacked : styles.revealExits}
          testID="reveal-exits"
        >
          {shownExits.map((exit) => (
            <View
              key={exit.label}
              style={
                exitsStacked
                  ? undefined
                  : deciding
                    ? // A share of the row in proportion to the label's natural width, so
                      // both fill the row and each is at least its natural width.
                      { flex: decisionLabelWidth(exit.label, fontScale) }
                    : styles.revealExit
              }
              testID={`reveal-exit-${exit.kind}`}
            >
              <Button
                label={exit.label}
                kind={exit.kind}
                // The standard size (48pt, `headline`) on every reveal; the decision pair
                // keeps a snug minimum inset so it shares a 360pt row (FU1113-D).
                inset={deciding ? 'snug' : 'standard'}
                onPress={()=>void complete(exit.onPress)}
                disabled={deciding && keeping}
                disabledReason={deciding && keeping ? 'Keeping your show score' : undefined}
                accessibilityHint={exit.hint}
                testID={exit.testID}
              />
            </View>
          ))}
        </View>
        {deciding && onKeepShow ? (
          <View style={styles.revealKeep} testID="reveal-keep">
            <Button
              label={keeping ? 'Keeping…' : KEEP_SHOW_RANKING}
              kind="tertiary"
              tone="secondary"
              size="sm"
              hitSlop={COMPACT_EXIT_SLOP}
              disabled={keeping}
              disabledReason={keeping ? 'Keeping your show score' : undefined}
              accessibilityHint="Keeps your show's ranking as it is"
              onPress={()=>void complete(onKeepShow)}
              testID="reveal-keep-show"
            />
            {keepError ? (
              <Text
                variant="footnote"
                tone="action"
                style={styles.centre}
                accessibilityRole="alert"
                testID="reveal-keep-error"
              >
                {keepError}
              </Text>
            ) : null}
          </View>
        ) : null}
      </View>
    </View>
  );
}

function Centred({ children }: { children: React.ReactNode }) {
  const styles = useStyles();
  return <View style={styles.centredBox}>{children}</View>;
}

/**
 * **Leave this title for now** — the link under the comparison, shared by both ranking
 * sources (founder QA, 2026-09-22).
 *
 * It lived twice, once per screen, and the copies had drifted: Refine's said something
 * else, sat at a different height and named a different act. One component here, beside
 * the comparison it belongs to, is what keeps the two surfaces the same screen with a
 * different queue behind it.
 *
 * It is NOT the comparison's own `Can't decide`, which declines the pair on screen and
 * carries on placing this title. This sets the title itself aside.
 */
export function SkipTitleLink({
  title,
  disabled,
  onPress,
  /**
   * `(left)` beside two posters, where "Skip title" could be heard as skipping either
   * one — the title being placed is always the left card. A screen showing one poster
   * needs no side.
   */
  side = false,
  hint,
}: {
  title: string;
  disabled: boolean;
  onPress: () => void;
  side?: boolean;
  hint: string;
}) {
  const styles = useStyles();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Skip ${title}`}
      accessibilityHint={hint}
      disabled={disabled}
      hitSlop={theme.space[2]}
      style={styles.skipTitle}
      onPress={onPress}
    >
      <Text variant="footnote" tone="secondary" style={styles.skipTitleLabel}>
        {side ? 'Skip title (left)' : 'Skip title'}
      </Text>
    </Pressable>
  );
}

/** The reveal names at most two new awards; the celebration after it plays every one. */
const REVEAL_AWARDS_SHOWN = 2;
/**
 * What the sheet spends outside the reveal's scrolling body: the handle, the reveal's
 * own padding and gap, and a bottom inset — and the exit row, which grows with text.
 */
const REVEAL_CHROME = 120;
/** One row of reveal exits: a `md` Button (48pt) and the gap above it, at default text. */
const REVEAL_EXIT_ROW = 60;

/** One of the reveal's exits: always a `md` Button of an established kind. */
type RevealExit = {
  label: string;
  kind: 'primary' | 'secondary';
  onPress: () => void;
  hint?: string;
  testID?: string;
};

/**
 * Whether the reveal's exits fit side by side in equal halves at their natural size.
 *
 * The row is the window less the sheet's gutter and the reveal's padding (both
 * `theme.layout.gutter`, each side), split by `space[2]`. Below that, or at a text size
 * that makes a label wider than its half, the exits stack (see the exits in `Reveal`).
 *
 * Exported for the layout tests: jest has no layout engine, so the arithmetic is what
 * can be pinned there, against the font itself.
 */
export function revealExitsFitRow(labels: string[], windowWidth: number, fontScale: number) {
  if (labels.length < 2) return true;
  const row = windowWidth - 4 * theme.layout.gutter;
  const half = (row - theme.space[2] * (labels.length - 1)) / labels.length;
  return labels.every((label) => revealLabelWidth(label, fontScale) <= half);
}

/**
 * Each exit label's advance width in Inter SemiBold, in em, measured from the font file
 * (`RankingSheet.test.tsx` re-measures them, so this cannot drift from the font).
 */
export const REVEAL_LABEL_EM: Record<string, number> = {
  Done: 2.534,
  'Add details': 5.443,
  'Update Show Ranking': 10.624,
};

/**
 * One reveal exit's width: its label at `headline`'s 17pt and the reader's text size,
 * 4% over the measured advance, plus `md`'s 20pt of padding and the border either side.
 * A label not in the table is counted at 0.62em a character, above any of the three.
 */
export function revealLabelWidth(label: string, fontScale: number) {
  const em = REVEAL_LABEL_EM[label] ?? label.length * 0.62;
  return em * 17 * fontScale * 1.04 + 2 * theme.space[5] + 4;
}

/**
 * The compact exits' slop: `Button`'s small size is drawn at the slimmer Rank height and
 * this returns it to the 44pt target.
 */
const COMPACT_EXIT_SLOP = {
  top: (theme.layout.minTapTarget - theme.layout.control.compactAction.visibleHeight) / 2,
  bottom: (theme.layout.minTapTarget - theme.layout.control.compactAction.visibleHeight) / 2,
} as const;

/**
 * One decision exit's natural width: its label in `headline` (Inter SemiBold 17pt) at the
 * reader's text size, plus `Button`'s snug inset either side and 1pt of border allowance
 * either side (the outline is `hairlineWidth * 2`, at most 1pt on any device).
 *
 * 1.03 over the measured advance, not the 1.04 the equal-halves rule uses: the advance is
 * already an upper bound (it ignores Inter's negative kerning), and 1.04 would stack
 * this pair at 360pt by 0.06pt, which the founder spec rules out for standard phones.
 */
export function decisionLabelWidth(label: string, fontScale: number) {
  const em = REVEAL_LABEL_EM[label] ?? label.length * 0.62;
  return em * theme.typography.headline.fontSize * fontScale * 1.03 + 2 * theme.space[2] + 2;
}

/**
 * **Whether Add details | Update Show Ranking sit side by side** (FU1113-D): both natural
 * widths and the gap within the sheet's own gutter — the controls block steps out of the
 * reveal's padding for this (`revealControlsWide`). Side by side from 360pt at default
 * text; stacked only when the width or the reader's text size genuinely forbids it.
 */
export function decisionExitsFitRow(labels: string[], windowWidth: number, fontScale: number) {
  if (labels.length < 2) return true;
  const row = windowWidth - 2 * theme.layout.gutter;
  const total = labels.reduce((sum, label) => sum + decisionLabelWidth(label, fontScale), 0);
  return total + theme.space[2] * (labels.length - 1) <= row;
}

/** However small the phone, the body keeps room for the score and the title. */
const REVEAL_BODY_MIN = 220;
const REVEAL_AWARD_BADGE = 40;

const useStyles = createThemedStyles((theme) => ({
  skipTitle: { paddingVertical: theme.space[3], paddingHorizontal: theme.layout.gutter },
  skipTitleLabel: { textAlign: 'center' },
  // The compact sheet hugs its content. Only a full-page comparison fills the viewport.
  sheet: { paddingBottom: theme.space[2] },
  pageBody: { flex: 1 },
  backRow: { paddingHorizontal: theme.layout.gutter, paddingTop: theme.space[4], paddingBottom: theme.space[2] },
  pageComparison: { flexGrow: 1, justifyContent: 'center', gap: theme.space[4] },
  comparison: {
    padding: theme.layout.gutter,
    gap: theme.space[5],
  },
  question: { gap: theme.space[2] },
  // The coach line's Parchment strip (OB-3): sunken surface, control radius, a compact pad.
  coach: {
    backgroundColor: theme.surface.sunken,
    borderRadius: theme.radius.control,
    paddingVertical: theme.space[2],
    paddingHorizontal: theme.space[3],
  },
  coachEmphasis: { fontFamily: fontFamily.sansSemibold },
  // In flow, not absolute. Absolute put it over the question once the sheet stopped
  // being full height and the content moved up to meet it.
  topBar: { alignItems: 'flex-end' },
  topBarPage: { alignItems: 'flex-start', marginLeft: -theme.space[2], marginVertical: -theme.space[2] },
  pageBack: {
    width: theme.layout.minTapTarget,
    height: theme.layout.minTapTarget,
    alignItems: 'flex-start',
    justifyContent: 'center',
    paddingLeft: theme.space[1],
  },
  posterLift: {
    ...theme.elevation.e2,
    shadowOpacity: 0.12,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 4,
    borderRadius: theme.radius.control,
    backgroundColor: theme.surface.raised,
  },
  // The poster's corner: a 44pt square, its 28pt disc 4pt in from the poster's edges.
  info: {
    position: 'absolute',
    bottom: 0,
    right: 0,
    width: theme.layout.minTapTarget,
    height: theme.layout.minTapTarget,
    alignItems: 'flex-end',
    justifyContent: 'flex-end',
    padding: theme.space[1],
  },
  infoDisc: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: inkAlpha(0.78),
    borderWidth: StyleSheet.hairlineWidth * 2,
    borderColor: paperAlpha(0.5),
  },
  cards: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: HONEY ? 'flex-start' : 'center',
    // Wider than it was: at 8pt the posters crowded the divider between them.
    gap: HONEY ? theme.space[2] : theme.space[4],
  },
  card: {
    flex: 1,
    alignItems: 'center',
    // The ceiling is `useCardWidth`'s and arrives as a prop: a clamp against the device
    // rather than one number for every phone. 180×270 still overflows a 375pt screen,
    // which is why that clamp has a ceiling of its own.
    gap: theme.space[2],
  },
  // The poster and its name, which is the part that answers the comparison. Split out
  // from `card` so the recall affordance below can be its own control rather than a
  // second gesture on the same one.
  cardPress: { alignSelf: 'stretch', alignItems: 'center', gap: theme.space[2] },
  // The press-feedback wrapper, which must be transparent to layout — see the note at
  // the wrapper itself. `card` centres its children, so without this the wrapper hugs
  // its content and takes `cardPress`'s stretch away from the poster.
  cardStretch: { alignSelf: 'stretch' },
  // Caption, tertiary, no border, no background. It has to be reachable and it must
  // not compete: the two things that look like buttons on this screen are the posters.
  // A row, so the glyph and the word read as one control rather than as an icon that
  // happens to sit above a caption.
  recall: {
    ...(HONEY ? {
      minHeight: theme.layout.minTapTarget, paddingHorizontal: theme.space[3],
      backgroundColor: theme.surface.raised, borderRadius: theme.radius.control,
      borderWidth: StyleSheet.hairlineWidth, borderColor: theme.border.hairline,
    } : null),
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: theme.space[1],
    paddingVertical: theme.space[1],
  },
  // The divider between the two cards: a hairline the height of the poster, and nothing
  // else. See the note at its use.
  or: {
    width: StyleSheet.hairlineWidth * 2,
    alignSelf: 'stretch',
    marginVertical: theme.space[4],
    backgroundColor: theme.border.hairline,
  },
  // Two lines of `callout` before an ellipsis, and the box keeps that height whether the
  // name needs one line or two, so the controls under it never move.
  cardTitleBox: {
    minHeight: theme.typography.callout.lineHeight * 2,
    justifyContent: 'flex-start',
  },
  pressed: { opacity: 0.85 },
  // The skip explanation's slot. Fixed at one `footnote` line so the controls below do
  // not move when the sentence appears and disappears — a row of buttons that shifts
  // under the reader's thumb between comparisons is worse than the copy it saved.
  note: { minHeight: theme.typography.footnote.lineHeight, justifyContent: 'center' },
  // A row, not a stack. Two full-width buttons under the posters read as the primary
  // action on a screen whose primary action is tapping a poster.
  controls: {
    flexDirection: 'row',
    justifyContent: 'center',
    // BI3: stretched, so a wrapped "Can't decide" and a one-line "Undo" share one height.
    alignItems: HONEY ? 'stretch' : 'center',
    gap: HONEY ? theme.space[2] : theme.space[3],
    paddingHorizontal: HONEY ? 0 : theme.layout.gutter,
  },
  // Equal halves. Two controls of the same rank should be the same size, and letting
  // each hug its own label makes "Skip" visibly smaller than "Undo" for no reason.
  control: { flex: 1 },
  // Every reveal's exits: the pair, then (under Update Show Ranking) the quiet Keep Show
  // Ranking, each across the reveal's full width.
  revealControls: { gap: theme.space[3], alignSelf: 'stretch' },
  // The two ways out, side by side under the one way on. Equal halves, so neither
  // reads as the recommended exit.
  revealExits: { flexDirection: 'row', gap: theme.space[2] },
  revealExit: { flex: 1 },
  // Across the sheet's own gutter rather than inside the reveal's padding as well.
  revealControlsWide: { marginHorizontal: -theme.layout.gutter, paddingHorizontal: theme.layout.gutter },
  // Keep Show Ranking: quiet, centred across the whole width, under the pair.
  revealKeep: { alignItems: 'center', gap: theme.space[1] },
  /** The same exits, full width and in the same order, when the halves are too narrow. */
  revealExitsStacked: { gap: theme.space[2] },
  centre: { textAlign: 'center' },
  /**
   * The title and the placement beneath it: one block, tight (founder, 2026-09-07).
   *
   * `space[1]` is a *line* gap rather than a section gap, which is the whole point — a
   * subtitle is set close enough to what it describes that the eye never asks which of
   * the two things above it the line belongs to. It replaces `placement`, which held the
   * ordinal, the genre line and the anchors together at `space[2]` and sat a full
   * `space[6]` below the title, so the placement grouped downward with the anchors
   * instead of upward with the title it names.
   */
  identity: { alignSelf: 'stretch', gap: theme.space[1] },
  // The two names, now a sibling of the block above and separated from it by the
  // reveal's own space[6]. Tight inside, so they read as a pair rather than as two
  // more facts.
  anchors: { alignSelf: 'stretch', gap: 2 },
  /** One anchor line: centred, and free to wrap within the reveal's width. */
  anchor: { textAlign: 'center', flexShrink: 1 },
  /** `Below:` / `Above:` — the footnote in Inter Medium, so the label leads its name. */
  anchorLabel: { fontFamily: fontFamily.sansMedium },
  /** The placement or genre ranks: one centred, wrapping row a line under the title. */
  accomplishment: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    alignItems: 'center',
    columnGap: theme.space[2],
    rowGap: theme.space[1],
    marginTop: theme.space[1],
  },
  accomplishmentItem: { flexDirection: 'row', alignItems: 'center', gap: theme.space[2] },
  accomplishmentText: { color: theme.semantic.action, fontVariant: ['tabular-nums'] },
  awards: { alignSelf: 'stretch', alignItems: 'center', gap: theme.space[2] },
  /** One earned award: the badge and its name on a quiet sunken pill, not a card. */
  award: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.space[3],
    maxWidth: '100%',
    paddingVertical: theme.space[2],
    paddingLeft: theme.space[2],
    paddingRight: theme.space[4],
    borderRadius: theme.radius.card,
    backgroundColor: theme.surface.sunken,
  },
  awardCopy: { flexShrink: 1, gap: 1 },
  centredBox: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: theme.space[4],
    padding: theme.space[8],
  },
  reveal: {
    ...(HONEY ? {flex:1} : {}),
    alignItems: 'center',
    gap: theme.space[6],
    padding: HONEY?0:theme.layout.gutter,
  },
  revealScroll: { alignSelf: 'stretch', flexGrow: HONEY ? 1 : 0 },
  revealBody: { alignItems: 'center', flexGrow: HONEY ? 1 : 0, gap: HONEY?12:theme.space[6] },
  revealScore: HONEY ? {fontFamily:theme.typography.score.fontFamily,fontSize:88,lineHeight:104,color:theme.semantic.action} : { color: theme.semantic.scoreInk },
  panel: HONEY ? {alignItems:'center',paddingTop:12} : {
    backgroundColor: theme.semantic.score,
    borderRadius: theme.radius.card,
    paddingVertical: theme.space[8],
    paddingHorizontal: theme.space[12],
    alignItems: 'center',
    gap: theme.space[2],
  },
}));
