import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, View } from 'react-native';

import { CATEGORY_NAME, type RankingCategory } from '@/features/collection/use-collection';
import { posterUri } from '@/lib/images';
import { Poster, ScoreBadge, Text } from '@/ui/components';
import { theme, createThemedStyles, useTheme } from '@/ui/tokens';
import { HONEY } from '@/ui/tokens/wine';

import { useCount, type CountUpLedger } from './count-up';

/**
 * **What you just ranked** — the payoff both ranking sources end on (founder,
 * 2026-09-23 and the Done addendum, 2026-09-24).
 *
 * Refine had this and the backlog did not, which meant somebody could place forty titles
 * from Unranked and be shown a number. One component now, used by both, so the two
 * cannot drift apart again the way the skip link and the card framing did.
 *
 * ---------------------------------------------------------------------------
 * WHAT A ROW SAYS, AND WHAT IT REFUSES TO
 *
 * Poster, title, where it now sits, and the score — in the app's own row grammar and the
 * app's own maroon `ScoreBadge`. The position uses the title page's words, `#7 in Movies`,
 * because a reader who sees that label on a title page and a different one here has to
 * work out whether they mean the same thing.
 *
 * There is deliberately **no old position, no movement arrow, no previous score, no watch
 * date and nothing social**. A summary is a statement of standing, not a diff: five rows
 * of `#9 → #7` is a page about the last two minutes rather than about the list, and a
 * watch date here would imply ranking had something to do with when a title was seen,
 * which is the one thing it must never imply.
 *
 * The position is omitted outright when the server named no valid ordinal. A blank where
 * a number belongs is worse than a row that does not claim one.
 *
 * **The numbers are the ranking as it stands when the summary opens** (QA corrections,
 * 2026-11-06), never what each placement returned at the time: a later placement shifts
 * and re-scores the titles placed before it. See `settled-standing.ts`.
 */
export type RankedSummaryTitle = {
  mediaItemId: string;
  title: string;
  /** The canonical position this title now holds. Omitted when absent or nonsensical. */
  position?: number | null;
  posterPath?: string | null;
  score?: number | null;
  bucket?: string | null;
};

/** The title page's words for a standing, so the two surfaces cannot word it differently. */
export function placeLabel(position: number | null | undefined, medium: RankingCategory) {
  if (typeof position !== 'number' || !Number.isInteger(position) || position <= 0) return null;
  return `#${position} in ${CATEGORY_NAME[medium]}`;
}

/**
 * The ranking a grouped sitting's "N more" sheet reads, from the kind of title it shows:
 * a film, a season, or (20261114000100) a whole show, each in its own pool.
 */
export const batchMedium = (
  kind: 'movie' | 'season' | 'series' | null | undefined,
): RankingCategory =>
  kind === 'season' ? 'tv_seasons' : kind === 'series' ? 'tv_shows' : 'movies';

/** The server's band name, only when it is one the badge can speak aloud. */
function bucketOf(bucket: string | null | undefined) {
  return bucket === 'loved' || bucket === 'fine' || bucket === 'not_for_me' ? bucket : null;
}

export function RankedSummaryRow({
  title,
  medium,
  countUp,
}: {
  title: RankedSummaryTitle;
  medium: RankingCategory;
  /**
   * The sitting's record of what has counted, from the screen that ran it. Only a
   * completion summary passes one: a row in the Feed's batch sheet is somebody's
   * standing, not a score just earned, and never counts.
   */
  countUp?: CountUpLedger;
}) {
  const styles = useStyles();
  const place = placeLabel(title.position, medium);

  return (
    <View style={styles.row} accessible accessibilityRole="text" testID="ranked-summary-row">
      <Poster
        uri={posterUri(title.posterPath ?? null, 'card')}
        title={title.title}
        size="row"
      />
      <View style={styles.rowText}>
        <Text variant="headline">
          {title.title}
        </Text>
        {place ? (
          <Text variant="footnote" tone="tertiary" numberOfLines={1}>
            {place}
          </Text>
        ) : null}
      </View>
      {typeof title.score === 'number' ? (
        HONEY && countUp ? (
          <EarnedScore
            id={title.mediaItemId}
            score={title.score}
            bucket={bucketOf(title.bucket)}
            ledger={countUp}
          />
        ) : (
          <ScoreBadge score={title.score} bucket={bucketOf(title.bucket)} size="sm" />
        )
      ) : null}
    </View>
  );
}

/**
 * **A newly earned score counts up from 0.0, once** (§65.2 #05; new layout only).
 *
 * Once per title per sitting: whether it counts is settled when its badge first appears
 * and written to the sitting's ledger, so a second summary (Keep ranking, the next
 * checkpoint) or a later move shows the score as it stands. Reduced motion shows the
 * score and nothing else (count-up.ts).
 */
function EarnedScore({
  id,
  score,
  bucket,
  ledger,
}: {
  id: string;
  score: number;
  bucket: ReturnType<typeof bucketOf>;
  ledger: CountUpLedger;
}) {
  const [counts] = useState(() => !ledger.has(id));
  useEffect(() => {
    ledger.add(id);
  }, [ledger, id]);
  if (!counts) return <ScoreBadge score={score} bucket={bucket} size="sm" />;
  return <CountingScore score={score} bucket={bucket} />;
}

function CountingScore({
  score,
  bucket,
}: {
  score: number;
  bucket: ReturnType<typeof bucketOf>;
}) {
  const styles = useStyles();
  const { value, ready } = useCount(score, 0);
  return (
    <View style={!ready && styles.countWaiting} testID="ranked-summary-count">
      <ScoreBadge score={score} shown={value} bucket={bucket} size="sm" />
    </View>
  );
}

/**
 * The whole completion screen: a heading, the rows, whatever the flow wants to say under
 * them, and its actions.
 *
 * **It scrolls and its actions stay reachable**, which is the requirement that shapes it.
 * A sitting has no practical ceiling — somebody working through an imported library can
 * place fifty titles before they tap Done — so the rows are the scrolling part and the
 * actions sit outside the scroll view, pinned at the foot. Putting the buttons inside the
 * list is what makes a long session end with a reader flicking to find Done.
 *
 * **No helper sentence under the rows** (founder, 2026-09-25). It carried "You're caught
 * up." here and "Nothing else needs a look right now." on Refine; both restated what the
 * heading and the rows had already said, and the instruction was to remove rather than
 * reword. What is left is the count, the titles and the actions — and the actions are
 * where "there is more" is expressed, by Keep ranking being offered or not.
 */
export function RankedSummary({
  heading,
  titles,
  medium,
  actions,
  standing = 'settled',
  onRetry,
  countUp,
}: {
  heading: string;
  titles: readonly RankedSummaryTitle[];
  medium: RankingCategory;
  /** The buttons, pinned below the scroll so a long list cannot bury them. */
  actions: React.ReactNode;
  /**
   * Whether `titles` carry the ranking as it stands now. **`settling`** holds the rows
   * back behind a small indicator, usually for well under a second, rather than drawing
   * them bare and then growing every row as its numbers arrive. **`failed`** draws the
   * titles without numbers and offers another read: no number is better than an earlier
   * one.
   */
  standing?: 'settling' | 'settled' | 'failed';
  onRetry?: () => void;
  /** Newly earned scores count up from 0.0 in the new layout (`EarnedScore`). */
  countUp?: CountUpLedger;
}) {
  const theme = useTheme();
  const styles = useStyles();
  return (
    <View style={styles.screen}>
      <ScrollView
        contentContainerStyle={styles.scroll}
        testID="ranked-summary-scroll"
        // A long sitting is the case this exists for, so the indicator is worth having.
        showsVerticalScrollIndicator
      >
        <Text variant="title2" heading="page" accessibilityRole="header">
          {heading}
        </Text>
        {standing === 'settling' ? (
          <View
            style={styles.settling}
            accessible
            accessibilityLabel="Loading where these titles now stand"
            accessibilityState={{ busy: true }}
            testID="ranked-summary-settling"
          >
            <ActivityIndicator color={theme.semantic.action} />
          </View>
        ) : (
          <View style={styles.rows}>
            {[...titles]
              .sort((a, b) => (a.position ?? Infinity) - (b.position ?? Infinity))
              .map((title) => (
                <RankedSummaryRow
                  key={title.mediaItemId}
                  title={title}
                  medium={medium}
                  countUp={countUp}
                />
              ))}
          </View>
        )}
        {standing === 'failed' ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Couldn't load where these now stand. Try again"
            onPress={onRetry}
            hitSlop={theme.space[2]}
            style={({ pressed }) => [styles.retry, pressed && styles.pressed]}
            testID="ranked-summary-retry"
          >
            <Text variant="footnote" tone="secondary">
              Couldn’t load where these now stand.{' '}
              <Text variant="footnote" style={styles.done}>
                Try again
              </Text>
            </Text>
          </Pressable>
        ) : null}
      </ScrollView>
      <View style={styles.actions}>{actions}</View>
    </View>
  );
}

/** How a sitting's count is said. Exported so both flows word it identically. */
export const rankedHeading = (count: number, verb: 'ranked' | 'checked') =>
  count === 1 ? `1 title ${verb}` : `${count} titles ${verb}`;

const useStyles = createThemedStyles((theme) => ({
  screen: { flex: 1 },
  // Laid out but not drawn until the reduced-motion answer is in, so nothing flashes 0.0.
  countWaiting: { opacity: 0 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.space[3],
    paddingHorizontal: theme.layout.gutter,
    minHeight: theme.layout.minTapTarget,
  },
  headerTitle: { flex: 1 },
  done: { color: theme.semantic.action },
  pressed: { opacity: 0.7 },
  scroll: { padding: theme.layout.gutter, gap: theme.space[3] },
  rows: { gap: theme.space[1] },
  settling: { minHeight: 96, alignItems: 'center', justifyContent: 'center' },
  retry: { minHeight: theme.layout.minTapTarget, justifyContent: 'center' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.space[3],
    // A little more air than a list row: these are the whole screen, not a dense index.
    paddingVertical: theme.space[2],
  },
  rowText: { flex: 1, gap: 2 },
  // Outside the ScrollView, so fifty rows cannot push Done off the bottom.
  actions: {
    gap: theme.space[2],
    paddingHorizontal: theme.layout.gutter,
    paddingTop: theme.space[2],
    paddingBottom: theme.space[3],
  },
}));

/**
 * **The session header, with Done where the close button was** (founder addendum,
 * 2026-09-24).
 *
 * A reader with four hundred unranked titles should not have to empty the queue to be
 * shown what they just did. Done ends the sitting *and* pays it off: it routes to the
 * same summary the natural ending uses, listing only what this sitting actually placed.
 *
 * It replaces the `×` rather than joining it. Two exits in one corner is two things to
 * reason about — one of them discarding the payoff — and the founder's instruction is
 * that Done is the way out. A reader who force-quits or uses the system back gesture
 * still leaves silently, because neither of those is a decision to finish.
 *
 * The word is a text action rather than a glyph because it is the primary way out of a
 * screen somebody may be on for ten minutes, and `×` reads as *discard* next to a list
 * of work.
 */
export function SessionHeader({
  title,
  progress,
  onDone,
}: {
  title: string;
  /** The right-hand count, when the flow has an honest one to show. */
  progress?: React.ReactNode;
  /**
   * Omitted on every phase that draws its own terminal action — the summary, the
   * checkpoint, the caught-up screen, an empty pool, a failure. Two Dones in one frame
   * is two things to reason about, and on those screens the one in the body is the one
   * that carries the meaning.
   */
  onDone?: () => void;
}) {
  const styles = useStyles();
  return (
    <View style={styles.header}>
      <Text variant="headline" accessibilityRole="header" style={styles.headerTitle}>
        {title}
      </Text>
      {progress}
      {onDone ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Done"
          accessibilityHint="Ends this sitting and shows what you ranked"
          hitSlop={theme.space[3]}
          onPress={onDone}
          style={({ pressed }) => (pressed ? styles.pressed : undefined)}
        >
          <Text variant="callout" style={styles.done}>
            Done
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}
