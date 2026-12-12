import { Stack, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native';

import { useCurrentProfile, UseDifferentAccountButton } from '@/features/auth';
import { useRankedCollection } from '@/features/collection/use-collection';
import { OnboardingFooter } from '@/features/onboarding/OnboardingFooter';
import { OnboardingHeader } from '@/features/onboarding/OnboardingHeader';
import {
  PICK_TARGET,
  loadSelection,
  mergeSelection,
  nextToRank,
  saveSelection,
  setRankingOutcome,
  toggleSelection,
  acceptTap,
  type PickedTitle,
} from '@/features/onboarding/pick-five';
import { useStarterMovies } from '@/features/onboarding/use-starter-movies';
import { TasteBucketSheet, type TasteSubject } from '@/features/onboarding/TasteBucketSheet';
import { useAdvanceStage } from '@/features/onboarding/use-onboarding-stage';
import { trackStepViewed, useStepViewed } from '@/features/onboarding/step-viewed';
import {
  FIRST_FIVE,
  useBeginTasteOnboarding,
  useTasteOnboarding,
  type TasteOnboarding,
} from '@/features/onboarding/use-taste-onboarding';
import { RankingSheet, type RankingSubject } from '@/features/ranking/RankingSheet';
import { useTitleSearch, yearOf, type SearchResult } from '@/features/search/use-title-search';
import { firstFiveRows } from '@/features/share/first-five';
import { useTrending } from '@/features/trending/use-trending';
import { DiagnosticsSheet } from '@/features/diagnostics/DiagnosticsSheet';
import { diagnosticsAvailable } from '@/features/diagnostics/availability';
import { track } from '@/lib/analytics';
import { note } from '@/lib/flight-recorder';
import { posterUri } from '@/lib/images';
import { queryKeys } from '@/lib/query';
import { theme } from '@/ui/tokens';
import {
  Button,
  type BucketId,
  LoadingScreen,
  Poster,
  ScoreBadge,
  Screen,
  SearchField,
  SkeletonRow,
  Text,
  TitleRow,
} from '@/ui/components';

/**
 * The first five: choose five movies, rank them one after another, then Your First Five.
 *
 * ---------------------------------------------------------------------------
 * THE SHAPE (founder brief, 2026-11-29)
 *
 *     choose five  ->  compare them  ->  reveal your ranking
 *
 * The picker is a selection: one tap adds a movie, a second tap (or its tray chip) takes it
 * away, and the count moves toward five. Nothing interrupts a choice. At five, one button
 * starts the run, and the run then takes the five **in the order they were chosen**: the
 * bucket question for a movie, its head-to-head comparisons with that movie on the left the
 * whole way (it is the comparison sheet's `subject`, which the sheet always draws first), a
 * quiet line when it lands, and straight on to the next. There is no reveal per movie any
 * more; the five scores are revealed together on Your First Five, which is the payoff.
 *
 * The 2026-09-09 header this replaces argued for one-at-a-time and against a batch, and it
 * is kept in history because its *mechanism* is the part that still matters: an earlier
 * batch-first build dead-ended on iOS because two `<Modal>`s were asked to present at once.
 * Nothing about that changes here. The run is still the state machine below, with **one**
 * sheet in it at a time by construction, and every sheet-to-sheet move still waits for UIKit
 * to finish the dismissal before the next presentation is asked for.
 *
 * ---------------------------------------------------------------------------
 * THE STATE MACHINE, AND WHY EXACTLY ONE SHEET CAN EVER BE MOUNTED
 *
 *     picking            the selection: search, starter grid, the five-slot tray; no sheet
 *       | Rank these five (or Continue ranking)
 *     bucket             TasteBucketSheet over the next unranked selection
 *       | how was it?                          | dismissed -> back to picking
 *     handoff            the bucket sheet dismissing, nothing presented yet
 *       | iOS onDismiss, or immediately on Android
 *     ranking            RankingSheet: comparisons if the band needs them, then one line
 *       | placed (auto)                        | Close mid-comparison
 *       | once the sheet has finished arriving
 *     returning          RankingSheet dismissing; `then` says what follows
 *       | iOS onDismiss, or immediately on Android
 *     bucket (next)      when `then` holds the next selection
 *     picking            when nothing is left, or the reader closed: at five, the payoff
 *
 * `step` is one value, so the two sheets are mutually exclusive by construction. The only
 * new edge is `returning -> bucket`, and it is taken **from the dismissal's own
 * acknowledgement** (`finishReturn`), which is the exact moment the old loop let a reader tap
 * the next poster: nothing is presented over a dismissing controller. Android has no
 * presentation to serialise and goes straight on, as it always did from bucket to ranking.
 *
 * ---------------------------------------------------------------------------
 * WHAT A RELAUNCH DOES, AND WHY IT IS STILL THE PICKER
 *
 * Progress is still `rankings`. The selection is stored per account (`saveSelection`), so a
 * relaunch reopens on the picker with the five still chosen, the ranked ones marked done and
 * locked, and *Continue ranking* one tap away. It never reopens inside a sheet: restoring the
 * reader to the exact state they were in when the process ended is how a stranding survives
 * a relaunch. A movie that was mid-comparison is simply not ranked yet and is next in line;
 * `rank_start` resumes or restarts its session server-side, so nothing is placed twice.
 *
 * ---------------------------------------------------------------------------
 * WHAT DELIBERATELY DID NOT CHANGE
 *
 * The ranking engine (no comparison, band, score or placement is re-implemented here), the
 * bucket question (`TasteBucketSheet`, no watch date), the target (five), movies only, the
 * way out (*Not now*, from the picker only), and the payoff.
 */
export default function TasteOnboardingScreen() {
  const router = useRouter();
  const profile = useCurrentProfile();
  const advance = useAdvanceStage(profile.id);
  const queryClient = useQueryClient();
  const { width } = useWindowDimensions();

  const state = useTasteOnboarding(profile.id);
  const begin = useBeginTasteOnboarding(profile.id);

  const [input, setInput] = useState('');
  const [step, setStep] = useState<RunStep>({ kind: 'picking' });
  /** The current step, readable from a callback that fired after an awaited request. */
  const stepRef = useRef(step);
  useEffect(() => {
    stepRef.current = step;
  }, [step]);

  /** Enrol, or leave — the screen decides, because routing deliberately will not. */
  const settled = useRef(false);
  useEffect(() => {
    if (settled.current || !state.data) return;
    settled.current = true;

    if (!state.data.needed) {
      router.replace('/(tabs)/feed');
      return;
    }
    void begin();
  }, [state.data, begin, router]);

  const { results, idle, isPending, isError, retry, providerSearching } = useTitleSearch(input);
  const starters = useStarterMovies(profile.id);
  /** The floor under `starter_movies`: see the 2026-09-15 note in history. Read only when it has nothing. */
  const trending = useTrending();
  /** The account's ranked movies: the run's progress, and the payoff's contents. */
  const rankedMovies = useRankedCollection(profile.id, 'movies');

  /**
   * The stored selection, read once per account. `staleTime: Infinity` because this screen
   * is its only writer: after the first read the state below is the truth and the store is
   * where it is copied to.
   */
  const storedSelection = useQuery({
    queryKey: ['onboarding-selection', profile.id],
    queryFn: () => loadSelection(profile.id),
    staleTime: Infinity,
    gcTime: 0,
  });
  /**
   * What the reader has chosen in this mount, **keyed by the account it was chosen on**.
   * A different account signed in on the same screen instance reads its own store rather
   * than inheriting somebody else's five.
   */
  const [chosen, setChosen] = useState<{ owner: string; items: readonly PickedTitle[] } | null>(
    null,
  );

  /** Placements this screen watched land, unioned with the query (the sixth-ranking race). */
  const [confirmed, setConfirmed] = useState<readonly string[]>([]);
  const [coachSpent, setCoachSpent] = useState(false);
  const spendCoach = useCallback(() => setCoachSpent(true), []);
  /** Last toggle per title, so a fast double tap is one choice rather than a choice undone. */
  const lastToggle = useRef(new Map<string, number>());

  const rankedIds = new Set([
    ...(rankedMovies.data ?? []).map((entry) => entry.mediaItemId),
    ...confirmed,
  ]);
  const placed = Math.min(rankedIds.size, PICK_TARGET);
  const rankedTitles: PickedTitle[] = (rankedMovies.data ?? []).map((entry) => ({
    id: entry.mediaItemId,
    title: entry.title,
    year: entry.year,
    posterUri: posterUri(entry.posterPath, 'card'),
  }));
  const base =
    chosen && chosen.owner === profile.id ? chosen.items : (storedSelection.data ?? []);
  /**
   * The five as drawn: the chosen titles, plus any ranked title the choice does not hold,
   * ranked first. A confirmed placement whose row has not been refetched yet is still in the
   * chosen list, so it is never lost in that window.
   */
  const selection = mergeSelection(base, rankedTitles);
  const selectedIds = new Set(selection.map((item) => item.id));

  /**
   * Your First Five, once five are placed and no sheet is up. Derived, so a relaunch at five
   * lands on it directly.
   */
  const inSheet = step.kind !== 'picking';
  const payoff = placed >= PICK_TARGET && !inSheet;

  useStepViewed(
    profile.id,
    'pick',
    Boolean(state.data?.needed) && !rankedMovies.isPending && !payoff,
  );

  /** `handoff` -> `ranking`, once the bucket sheet's presentation is actually gone. */
  const handOver = useCallback(() => {
    setStep((current) => {
      if (current.kind !== 'handoff') return current;
      return current.bucket
        ? rankingStepFor({
            pick: current.pick,
            bucket: current.bucket,
            index: current.index,
            coach: current.coach,
          })
        : { kind: 'picking' };
    });
  }, []);

  /** iOS has finished presenting the comparison sheet; a close asked for already can go. */
  const sheetShown = useCallback(() => {
    setStep((current) =>
      current.kind === 'ranking' ? leaveRankingFor({ ...current, shown: true }) : current,
    );
  }, []);

  /**
   * iOS has finished dismissing the comparison sheet. The picker is live again — or, when the
   * placement said what comes next, the next movie's bucket question is asked for now, from
   * the acknowledgement itself, so it is never presented over a dismissing controller.
   */
  const finishReturn = useCallback(() => {
    setStep((current) => (current.kind === 'returning' ? afterReturn(current) : current));
  }, []);

  if (!state.data || rankedMovies.isPending || storedSelection.isPending) {
    return (
      <Screen>
        <Stack.Screen options={{ headerShown: false }} />
        <LoadingScreen />
      </Screen>
    );
  }

  /**
   * One tap on a movie: chosen if there is room, un-chosen if it was chosen.
   *
   * Only on the picker — a sheet covers the screen otherwise — and a second tap on the same
   * movie on the same surface inside `DOUBLE_TAP_MS` is ignored, so a quick double tap does not undo itself. A
   * ranked movie is locked in (`toggleSelection`).
   */
  const toggle = (pick: PickedTitle, source: 'grid' | 'search' | 'tray') => {
    if (step.kind !== 'picking') return;
    // The tray's remove is its own explicit control; the poster and the result row are
    // the surfaces a double tap lands on, so each is guarded on its own.
    if (source !== 'tray' && !acceptTap(lastToggle.current, `${source}:${pick.id}`, Date.now())) {
      return;
    }
    const next = toggleSelection(selection, pick, rankedIds);
    if (next === selection) return;
    setInput('');
    setChosen({ owner: profile.id, items: next });
    void saveSelection(profile.id, next);
    if (next.length === PICK_TARGET && selection.length < PICK_TARGET) {
      note('onboarding', 'selected', String(PICK_TARGET));
    }
  };

  /**
   * Into the run, or back into it. The next unranked selection, in the order chosen, gets
   * the bucket question. Refused unless all five are chosen and the picker is showing, so a
   * double tap is one start.
   */
  const startRanking = () => {
    if (step.kind !== 'picking' || selection.length < PICK_TARGET) return;
    const next = nextToRank(selection, rankedIds);
    if (!next) return;
    if (placed === 0) {
      // Five chosen and the run begun: the selection half is done (OB-1's vocabulary).
      track({ name: 'onboarding_step_completed', props: { step: 'pick', outcome: 'continued' } });
    }
    trackStepViewed(profile.id, 'rank');
    setStep({ kind: 'bucket', pick: next, index: placed + 1, coach: !coachSpent });
  };

  /** The bucket question was closed rather than answered: back to the picker, serialised. */
  const backToPicker = () =>
    setStep((current) =>
      current.kind === 'bucket' && Platform.OS === 'ios'
        ? { kind: 'handoff', pick: current.pick, index: current.index, coach: current.coach }
        : { kind: 'picking' },
    );

  /**
   * The reader closed the comparison sheet mid-comparison (or from an error). The run pauses
   * on the picker with its selection intact; *Continue ranking* resumes it.
   */
  const returnToPicker = () =>
    setStep((current) => {
      // A close after the placement landed (the quiet line, a swipe or Android back) keeps
      // the run's next movie: only a close mid-comparison, where nothing is set, pauses it.
      if (current.kind === 'ranking') return leaveRankingFor({ ...current, closing: true });
      // Already dismissing: a second onClose must do nothing (the freeze, via its own fix).
      if (current.kind === 'returning') return current;
      return { kind: 'picking' };
    });

  const leavePayoff = () => {
    track({
      name: 'onboarding_step_completed',
      props: { step: 'payoff', outcome: 'continued' },
    });
    void setRankingOutcome(profile.id, 'completed');
    void saveSelection(profile.id, null);
    advance('letterboxd');
    router.replace('/onboarding/letterboxd');
  };

  /** Not now, from the picker only; still offers Letterboxd before People. */
  const skip = () => {
    if (step.kind !== 'picking') return;
    track({
      name: 'onboarding_step_completed',
      props: { step: placed > 0 ? 'rank' : 'pick', outcome: 'skipped' },
    });
    void setRankingOutcome(profile.id, 'skipped');
    void saveSelection(profile.id, null);
    advance('letterboxd');
    router.replace('/onboarding/letterboxd');
  };

  const films = results.filter(
    (result) => result.kind === 'movie' && !rankedIds.has(result.id),
  );
  const community = (starters.data ?? []).filter((item) => !rankedIds.has(item.id));
  const grid: PickedTitle[] =
    community.length > 0
      ? community.map((item) => ({
          id: item.id,
          title: item.title,
          year: item.year,
          posterUri: item.posterUri,
        }))
      : (trending.data?.items ?? [])
          .filter((item) => item.kind === 'movie' && !rankedIds.has(item.mediaItemId))
          .map((item) => ({
            id: item.mediaItemId,
            title: item.title,
            year: item.year,
            posterUri: posterUri(item.posterPath, 'card'),
          }));
  const tileWidth = Math.floor(
    (width - theme.layout.gutter * 2 - theme.layout.posterGrid.gap * 2) / 3,
  );
  const full = selection.length >= PICK_TARGET;
  const resuming = placed > 0;

  return (
    <Screen>
      <Stack.Screen options={{ headerShown: false }} />
      <OnboardingHeader step={payoff ? 'payoff' : 'rank'} />

      {payoff ? (
        <FirstFive onContinue={leavePayoff} />
      ) : (
        <>
          <View style={styles.intro}>
            <Text variant="title1">
              {resuming ? 'Keep ranking your five' : "Pick five movies you've seen"}
            </Text>
            <Text variant="body" tone="secondary">
              {resuming
                ? 'Each one is compared with the ones before it.'
                : "Then pick which you liked more, and we'll build your ranking."}
            </Text>
            <Progress selected={selection.length} placed={placed} />
            <SelectionTray
              selection={selection}
              ranked={rankedIds}
              onRemove={(item) => toggle(item, 'tray')}
            />
          </View>

          <View style={styles.field}>
            <SearchField
              accessibilityLabel="Search for a movie"
              placeholder="Search movies"
              value={input}
              onChangeText={setInput}
              onClear={() => setInput('')}
              autoCorrect={false}
              autoCapitalize="none"
              returnKeyType="search"
            />
          </View>

          {idle && starters.isPending ? (
            <SkeletonRow count={6} />
          ) : idle ? (
            <ScrollView
              contentContainerStyle={styles.grid}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag"
            >
              {grid.length === 0 ? (
                <View style={styles.status}>
                  <Text variant="body" tone="tertiary">
                    {"Search for a movie you've seen."}
                  </Text>
                </View>
              ) : (
                grid.map((item) => (
                  <PickTile
                    key={item.id}
                    width={tileWidth}
                    title={item.title}
                    posterUri={item.posterUri}
                    selected={selectedIds.has(item.id)}
                    unavailable={full && !selectedIds.has(item.id)}
                    onPress={() => toggle(item, 'grid')}
                  />
                ))
              )}
            </ScrollView>
          ) : isError ? (
            <View style={styles.status}>
              <Text variant="body" tone="tertiary">
                Search needs a connection.
              </Text>
              <Button label="Try again" kind="secondary" onPress={retry} />
            </View>
          ) : isPending ? (
            <SkeletonRow count={5} />
          ) : films.length === 0 ? (
            <View style={styles.status}>
              <Text variant="body" tone="tertiary">
                {providerSearching ? 'Looking further afield…' : 'No movies match that.'}
              </Text>
            </View>
          ) : (
            <ScrollView
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag"
              contentContainerStyle={styles.results}
            >
              {films.map((film: SearchResult) => (
                <TitleRow
                  key={film.id}
                  title={film.title}
                  year={yearOf(film.release_date)}
                  posterUri={posterUri(film.poster_path)}
                  onPress={() =>
                    toggle(
                      {
                        id: film.id,
                        title: film.title,
                        year: yearOf(film.release_date),
                        posterUri: posterUri(film.poster_path, 'card'),
                      },
                      'search',
                    )
                  }
                />
              ))}
            </ScrollView>
          )}

          <OnboardingFooter>
            <Button
              label={resuming ? 'Continue ranking' : 'Rank these five'}
              onPress={startRanking}
              disabled={!full || step.kind !== 'picking'}
              disabledReason={
                full ? 'Finishing your last ranking.' : `Pick ${PICK_TARGET - selection.length} more.`
              }
              testID="start-ranking"
            />
            {/** The way out, kept: five is a hard requirement, and nobody is held here. */}
            <Button
              label="Not now"
              kind="tertiary"
              onPress={skip}
              disabled={step.kind !== 'picking'}
              disabledReason="Finishing your last ranking."
            />
            <UseDifferentAccountButton />
          </OnboardingFooter>
        </>
      )}

      {/* One sheet at a time, by construction. See the header. */}
      <TasteBucketSheet
        subject={
          step.kind === 'bucket' ? step.pick : step.kind === 'handoff' ? step.pick : null
        }
        visible={step.kind === 'bucket'}
        onClose={backToPicker}
        onChosen={(bucket) => {
          // A functional update: this closure outlives the render it came from (a Close
          // pressed while `set_bucket` was in flight must leave the run where it is).
          setStep((current) => {
            if (current.kind !== 'bucket') return current;
            const handoff = {
              kind: 'handoff',
              pick: current.pick,
              bucket,
              index: current.index,
              coach: current.coach,
            } as const;
            // iOS waits for the dismissal; Android has none to wait for.
            return Platform.OS === 'ios' ? handoff : rankingStepFor(handoff);
          });
        }}
        onDismissed={handOver}
      />

      <RankingSheet
        subject={
          step.kind === 'ranking' || step.kind === 'returning' ? step.subject : null
        }
        visible={step.kind === 'ranking'}
        onboardingContext={
          step.kind === 'ranking' || step.kind === 'returning'
            ? { index: step.index, coachShown: step.coach, onCoachShown: spendCoach }
            : undefined
        }
        // The five are revealed together on Your First Five, not one at a time.
        reveal={false}
        onShown={sheetShown}
        onDismissed={finishReturn}
        onClose={returnToPicker}
        /**
         * The placement, counted the moment it lands, and the run moved on: the sheet is
         * asked to close (honoured once it has finished arriving) with the next unranked
         * selection as what follows. Read through the ref: this fires after an awaited RPC.
         */
        onPlaced={() => {
          const current = stepRef.current;
          if (current.kind !== 'ranking' && current.kind !== 'returning') return;
          const subject = current.subject;
          note('onboarding', 'placed', String(current.index));
          setConfirmed((was) => (was.includes(subject.id) ? was : [...was, subject.id]));
          const nowRanked = new Set([...rankedIds, subject.id]);
          const then = nextToRank(selection, nowRanked);
          if (nowRanked.size >= PICK_TARGET && !then) {
            // The fifth placement: the ranking half is done (OB-1's vocabulary).
            track({
              name: 'onboarding_step_completed',
              props: { step: 'rank', outcome: 'continued' },
            });
          }
          // Keep the flow's own count current, so `onboarding_completed.titles_ranked`
          // reports what was ranked rather than the zero the signup seeded.
          queryClient.setQueryData<TasteOnboarding>(
            queryKeys.tasteOnboarding(profile.id),
            (previous) =>
              previous ? { ...previous, ranked: Math.max(previous.ranked, nowRanked.size) } : previous,
          );
          void queryClient.invalidateQueries({
            queryKey: ['onboarding-starter-movies', profile.id],
          });
          setStep((was) =>
            was.kind === 'ranking' && was.subject.id === subject.id
              ? leaveRankingFor({
                  ...was,
                  closing: true,
                  then: then ? { pick: then, index: was.index + 1, coach: !coachSpent && was.coach } : null,
                })
              : was,
          );
        }}
        surface="onboarding"
      />
    </Screen>
  );
}

/** What follows a placement: the next selection's bucket question, or nothing. */
type Then = { pick: PickedTitle; index: number; coach: boolean } | null;

/** Where the run is, as one value. `bucket` and `ranking` cannot both be true of it. */
type RunStep =
  | { kind: 'picking' }
  | { kind: 'bucket'; pick: TasteSubject; index: number; coach: boolean }
  /** The bucket sheet dismissing; the comparison sheet not yet asked for (iOS only). */
  | { kind: 'handoff'; pick: TasteSubject; bucket?: BucketId; index: number; coach: boolean }
  /**
   * The comparison sheet up. It leaves for `returning` only once it has both **appeared**
   * and **been asked to close**, whichever order they arrive in: a dismissal asked for
   * mid-entrance is refused by UIKit and never completes. `then` is set by the placement.
   */
  | {
      kind: 'ranking';
      subject: RankingSubject;
      shown: boolean;
      closing: boolean;
      then: Then;
      index: number;
      coach: boolean;
    }
  /** The comparison sheet dismissing (iOS only); `then` is what its acknowledgement opens. */
  | { kind: 'returning'; subject: RankingSubject; then: Then; index: number; coach: boolean };

const rankingStepFor = (from: {
  pick: TasteSubject;
  bucket: BucketId;
  index: number;
  coach: boolean;
}): RunStep => ({
  kind: 'ranking',
  shown: false,
  closing: false,
  then: null,
  index: from.index,
  coach: from.coach,
  subject: {
    id: from.pick.id,
    title: from.pick.title,
    bucket: from.bucket,
    posterUri: from.pick.posterUri ?? null,
    kind: 'movie',
    mode: 'start',
  },
});

/** The step a finished dismissal leads to. */
const afterReturn = (from: { then: Then }): RunStep =>
  from.then
    ? { kind: 'bucket', pick: from.then.pick, index: from.then.index, coach: from.then.coach }
    : { kind: 'picking' };

/**
 * Where a comparison step goes once something about it changes: to `returning` when it has
 * appeared and been asked to close (iOS), straight to what follows on Android.
 */
const leaveRankingFor = (step: Extract<RunStep, { kind: 'ranking' }>): RunStep => {
  if (!step.closing) return step;
  if (Platform.OS !== 'ios') return afterReturn(step);
  return step.shown
    ? {
        kind: 'returning',
        subject: step.subject,
        then: step.then,
        index: step.index,
        coach: step.coach,
      }
    : step;
};

/** Five pips: chosen before the run, ranked once it has begun. */
function progressLabel(selected: number, placed: number): { text: string; spoken: string } {
  if (placed > 0) {
    const left = PICK_TARGET - placed;
    return {
      text: `${placed} of ${PICK_TARGET} ranked · ${left} to go`,
      spoken: `${placed} of ${PICK_TARGET} movies ranked, ${left} to go`,
    };
  }
  return {
    text: `${selected} of ${PICK_TARGET} picked`,
    spoken: `${selected} of ${PICK_TARGET} movies picked`,
  };
}

function Progress({ selected, placed }: { selected: number; placed: number }) {
  const label = progressLabel(selected, placed);
  const filled = placed > 0 ? placed : selected;
  return (
    <View style={styles.progress} accessibilityRole="progressbar" accessibilityLabel={label.spoken}>
      {Array.from({ length: PICK_TARGET }, (_, index) => (
        <View
          key={index}
          style={[styles.pip, index < filled ? styles.pipDone : styles.pipTodo]}
        />
      ))}
      <Text variant="footnote" tone="secondary" style={styles.progressLabel}>
        {label.text}
      </Text>
    </View>
  );
}

/**
 * The five, as five slots: a chosen movie with a remove control, a ranked one marked done
 * and locked, and an empty slot for each still to choose.
 */
function SelectionTray({
  selection,
  ranked,
  onRemove,
}: {
  selection: readonly PickedTitle[];
  ranked: ReadonlySet<string>;
  onRemove: (item: PickedTitle) => void;
}) {
  return (
    <View style={styles.tray} testID="selection-tray">
      {Array.from({ length: PICK_TARGET }, (_, index) => {
        const item = selection[index];
        if (!item) {
          return <View key={`empty-${index}`} style={[styles.slot, styles.slotEmpty]} />;
        }
        const done = ranked.has(item.id);
        return (
          <View key={item.id} style={styles.slot}>
            <Poster uri={item.posterUri} title={item.title} size="xs" />
            {done ? (
              <View
                style={styles.slotBadge}
                accessible
                accessibilityLabel={`${item.title}, ranked`}
              >
                <Ionicons name="checkmark" size={12} color={theme.semantic.actionText} />
              </View>
            ) : (
              <Pressable
                onPress={() => onRemove(item)}
                accessibilityRole="button"
                accessibilityLabel={`Remove ${item.title}`}
                hitSlop={12}
                style={styles.slotBadge}
              >
                <Ionicons name="close" size={12} color={theme.semantic.actionText} />
              </Pressable>
            )}
          </View>
        );
      })}
    </View>
  );
}

/**
 * One poster in the grid: a checkbox now, because choosing is an accumulation somebody can
 * see and undo again. Selected movies carry a check; once five are chosen the rest are
 * quiet and say why to a screen reader.
 */
function PickTile({
  width,
  title,
  posterUri: uri,
  selected,
  unavailable,
  onPress,
}: {
  width: number;
  title: string;
  posterUri: string | null;
  selected: boolean;
  unavailable: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="checkbox"
      accessibilityLabel={title}
      accessibilityState={{ checked: selected, disabled: unavailable }}
      accessibilityHint={unavailable ? 'Five are picked. Remove one to choose this.' : undefined}
      style={[{ width }, styles.tile, unavailable ? styles.tileQuiet : null]}
    >
      <View style={[styles.tileFrame, selected ? styles.tileSelected : null]}>
        <Poster uri={uri} title={title} width={width} />
      </View>
      {selected ? (
        <View style={styles.tileCheck} pointerEvents="none">
          <Ionicons name="checkmark" size={16} color={theme.semantic.actionText} />
        </View>
      ) : null}
    </Pressable>
  );
}

/**
 * Your First Five.
 *
 * ---------------------------------------------------------------------------
 * THE ORDER IS THE PAYOFF
 *
 * The ordinal leads the row and the score follows it, one size down. Both are present and
 * there is no doubt which one the screen is about.
 *
 * **The scores are the real arithmetic**, `scoreFor` over `bandSizes`, which is the same
 * function the reveal and the collection use. Nothing is recomputed with a second model:
 * four movies in the loved band land on 10.0, 9.0, 8.0 and 7.0 because the band runs 10
 * to 7 and the score interpolates across it.
 *
 * **And it is now the first time a score is shown at all**, which is what the per-title
 * reveals were costing it. Nothing here explains the algorithm: the explanation belongs
 * under the first reveal somebody meets in the app proper, and a lesson on the payoff
 * turns a reward into homework.
 *
 * One primary action. There is no competing *Explore For You* or *Find people*: this is
 * still onboarding, and a fork at the payoff is what made the social half optional in the
 * first place. **Share is not a fork** (2026-11-02): it opens a sheet over this screen and
 * comes straight back, so outlined beside the filled Continue it offers without competing.
 * Side by side rather than stacked because the footer's height is what clipped the fifth
 * row, and all five must show on a standard phone: they are the reward, and what the card
 * is a picture of.
 */
function FirstFive({ onContinue }: { onContinue: () => void }) {
  const profile = useCurrentProfile();
  const { data } = useRankedCollection(profile.id, 'movies');
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false);
  // `onboarding_step_viewed` for the payoff (OB-1). This component is the payoff, so its
  // first commit is the view.
  useStepViewed(profile.id, 'payoff');

  // Position is 1-based and ascending within the category, and every row here is the same
  // category, so this is the ranking itself rather than a proxy for it.
  const rows = firstFiveRows(data ?? [], FIRST_FIVE);

  return (
    <>
      <ScrollView contentContainerStyle={styles.payoff}>
        <View style={styles.intro}>
          {/* The heading is the way in to Diagnostics from here, by long press: routing
              holds this account inside the flow, so a pushed route would be replaced. A
              gesture on something already on screen is the only entrance routing cannot
              take away. Beta and below only. */}
          <Text
            variant="title1"
            onLongPress={diagnosticsAvailable ? () => setDiagnosticsOpen(true) : undefined}
          >
            Your First Five
          </Text>
          {/* One line (founder QA, 2026-11-16): the five are the point. */}
          <Text variant="body" tone="secondary">
            Your scores move as your list grows.
          </Text>
        </View>

        {rows.map((row) => (
          <View key={row.mediaItemId} style={styles.rankRow}>
            <Text variant="title1" style={styles.ordinal}>
              {row.rank}
            </Text>
            <View style={styles.rankPoster}>
              <Poster uri={posterUri(row.posterPath, 'card')} title={row.title} size="xs" />
            </View>
            <View style={styles.rankTitle}>
              <Text variant="body" numberOfLines={2}>
                {row.title}
              </Text>
              {row.year ? (
                <Text variant="footnote" tone="secondary">
                  {row.year}
                </Text>
              ) : null}
            </View>
            <ScoreBadge score={row.score} bucket={row.bucket} size="sm" />
          </View>
        ))}

        {/* No Letterboxd card here any more (founder, preview QA Round 3, 2026-09-13). The
            passive pointer went unnoticed, so the question is now its own optional step,
            which Continue opens: `app/onboarding/letterboxd.tsx`. The payoff keeps its one
            action and nothing beneath the five competes with them. */}

      </ScrollView>

      {/**
       * **One action** (founder QA, 2026-11-16): Continue, full width, in the footer that
       * already sits above the system navigation. Share and Use a different account are
       * gone from this screen only: sharing the First Five lives on (`FirstFiveShareSheet`
       * is untouched), and switching accounts stays on the picker, which is where somebody
       * who signed in as the wrong person finds out.
       */}
      <OnboardingFooter>
        <Button label="Continue" onPress={onContinue} testID="first-five-continue" />
      </OnboardingFooter>

      <DiagnosticsSheet visible={diagnosticsOpen} onClose={() => setDiagnosticsOpen(false)} />
    </>
  );
}

const styles = StyleSheet.create({
  intro: {
    paddingHorizontal: theme.layout.gutter,
    paddingTop: theme.space[3],
    // `space[4]` to the drawn field, as before: the other 2pt is the top of
    // `SearchField`'s 44pt box (A11Y-44, A.2 #11).
    paddingBottom: theme.space[4] - 2,
    gap: theme.space[3],
  },
  progress: { flexDirection: 'row', alignItems: 'center', gap: theme.space[2] },
  pip: { width: 28, height: 6, borderRadius: theme.radius.control },
  pipDone: { backgroundColor: theme.semantic.score },
  pipTodo: { backgroundColor: theme.border.hairline },
  progressLabel: { marginLeft: theme.space[2] },
  // `space[2]` under the drawn field, as before: 2pt of it is the foot of `SearchField`'s
  // 44pt box, for its clear button's target (A11Y-44, A.2 #11).
  field: { paddingHorizontal: theme.layout.gutter, paddingBottom: theme.space[2] - 2 },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: theme.layout.posterGrid.gap,
    paddingHorizontal: theme.layout.gutter,
    paddingBottom: theme.space[8],
  },
  tile: { position: 'relative' },
  tileQuiet: { opacity: 0.45 },
  tileFrame: { borderRadius: theme.radius.control, borderWidth: 2, borderColor: 'transparent' },
  tileSelected: { borderColor: theme.semantic.action },
  tileCheck: {
    position: 'absolute',
    top: theme.space[2],
    right: theme.space[2],
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: theme.semantic.action,
  },
  tray: { flexDirection: 'row', gap: theme.space[2] },
  slot: { width: theme.poster.xs.width, position: 'relative' },
  slotEmpty: {
    height: theme.poster.xs.height,
    borderRadius: theme.radius.control,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: theme.border.strong,
    backgroundColor: theme.surface.sunken,
  },
  slotBadge: {
    position: 'absolute',
    top: -6,
    right: -6,
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: theme.semantic.action,
  },
  status: { padding: theme.layout.gutter, gap: theme.space[3] },
  results: { paddingBottom: theme.space[8] },
  payoff: { paddingBottom: theme.space[2] },
  rankRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.space[3],
    paddingHorizontal: theme.layout.gutter,
    paddingVertical: theme.space[2],
  },
  ordinal: { width: 28, textAlign: 'center', color: theme.semantic.score },
  rankPoster: { width: theme.poster.xs.width },
  rankTitle: { flex: 1, gap: 2 },
});
