import { watchLabel } from '@/features/feed/activity';
import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { formatScore } from '@/features/collection/score';
import { useSpoilerReveal } from '@/features/collection/spoiler-reveals';
import { ReportSheet } from '@/features/moderation/ReportSheet';
import {
  ReviewCard,
  formatReviewDate,
  type ReviewCardReview,
} from '@/features/title/ReviewCard';
import {
  REVIEW_LIMIT,
  type ReviewOrder,
  type ReviewSort,
  type TitleReview,
} from '@/features/title/use-title-reviews';
import {
  Button,
  EDIT_ICON_NAME,
  EmptyState,
  SegmentedTabs,
  SkeletonRow,
  Text,
} from '@/ui/components';
import { theme, useTheme } from '@/ui/tokens';
import { HONEY } from '@/ui/tokens/wine';

/**
 * **One invitation, for every reader** (founder, 2026-11-22). _Write a review_ is what the
 * control says whether or not the reader has ranked the title, and the title page routes it:
 * a ranked title opens the composer on the log that is there, an unranked one opens the first
 * ranking and comes back to the composer. It used to read _Rank to leave a review_ for an
 * unranked reader, with Rank's star; it is writing either way now, so it takes the shared
 * Edit glyph (design-system v3 A.2 #6).
 */
const WRITE_REVIEW = 'Write a review';
const EDIT_REVIEW = 'Edit your review';

/** "Be the first to review this show." — the empty state's line, by kind. */
export const firstReviewLine = (noun: string) => `Be the first to review this ${noun}.`;

export type TitleReviewsProps = {
  reviews: TitleReview[];
  loading: boolean;
  /** The original page only ever passes a server order; the editorial sheet may pass Rating. */
  sort: ReviewOrder;
  onChangeSort: (sort: ReviewOrder) => void;
  /** Marks one review helpful, or takes it back. */
  onToggleHelpful: (review: TitleReview) => void;
  /** True when this viewer's spoiler masking should apply to a given note. */
  maskedFor: (review: TitleReview) => boolean;
  onPressAuthor: (username: string) => void;
  /** Whether the viewer already published one, which changes Write to Edit. */
  viewerHasReview: boolean;
  /**
   * Opens the one composer, the log sheet's Note row — through the first ranking when the
   * title has none yet. The title page decides the route; this only asks.
   */
  onWrite: () => void;
  /** Movie, season or show, for the copy. Never "title". */
  noun: string;
  /**
   * The read failed and nothing is cached: say so, with Try again, rather than "No reviews
   * yet" — an empty state over a failure would tell the reader nobody has written.
   */
  failed?: boolean;
  onRetry?: () => void;
  /**
   * Who is reading, so that the reporting control is absent from their own review.
   * `report()` refuses your own content with a 22023, so offering it there would be a
   * button whose only outcome is an error.
   */
  viewerId: string;
  /**
   * Show only this many reviews, without the sort control: the immersive title page's
   * preview (2026-11-04), which expands into the full list in place. Absent, everything
   * shows, as on the original page.
   */
  limit?: number;
  /**
   * The immersive page's Reviews tab (Cinematic Editorial, founder phone QA 2026-11-04).
   *
   * Your published review leads, as a `ReviewCard` with your name, date, your score
   * circle and the Edit icon beneath it top right (FU1113-F; score added QA1114-REVIEWS
   * §2), and the full-width compose button goes. Everyone else's follow, unchanged, with
   * yours left out of the list so it is never shown twice. Without a published review, a
   * compact *Write a review*. Absent, the tab is the original page's.
   */
  variant?: 'editorial';
  /**
   * The viewer's own **published** review — their note with public visibility, from their
   * own row, never a private note. Read by the editorial variant only.
   *
   * Shown whenever it exists, ranked or not (QA1114-REVIEWS §2): the server allows a
   * review without a ranking, and everybody else can already read one, so hiding it from
   * its own author left them no way to see or edit it here.
   */
  ownReview?: {
    text: string;
    hasSpoilers: boolean;
    updatedAt: string | null;
    helpfulCount: number;
    /**
     * Your score as everybody else sees it: the `score` on your own `title_reviews_v2`
     * row (the server's live `score_for`). Null when you have not ranked it — no circle.
     */
    score: number | null;
  } | null;
  /**
   * Editorial only: whether Rating can be offered — true only when the Most Helpful list
   * it re-orders is complete. See `ReviewOrder`.
   */
  ratingAvailable?: boolean;
  /**
   * The server stopped at its ceiling, so there may be more reviews than are listed. Said
   * once at the foot rather than implied by silence.
   */
  truncated?: boolean;
  /** Whose your review is: the reader's own name and picture, from their profile. */
  viewer?: { name: string; avatarUri: string | null };
  /** The review whose Helpful vote is in flight, announced busy on its card. */
  helpfulPendingId?: string | null;
  /**
   * The order is chosen in the sheet's heading row (`ReviewsSheetHeader`), so the list
   * draws no tabs of its own (founder QA, 2026-11-16). The title page's section is unchanged.
   */
  sortInHeader?: boolean;
  /** Your own watch review's Edit: opens that watch (B403R). Absent, it offers none. */
  onEditWatch?: (review: TitleReview) => void;
};

/**
 * Reviews on a title — Bingd's, not TMDB's.
 *
 * A review is a public Note, and this tab is a view of them. Nothing here writes: the
 * control at the top opens the log sheet, which is where a note has always been
 * written, so there is one composer and one place the spoiler flag and the visibility
 * are chosen. Adding a second would be a second content model wearing a different
 * button.
 *
 * **Top is a real ordering, not a reputation.** It sorts by reactions on the activity
 * the note belongs to, with recency breaking ties — an interaction signal the app
 * already collects, on an object that already exists. The founder ruled out reviewer
 * reputation and it would have been unfalsifiable anyway: there is no way to check
 * whether a number that claims somebody is a good reviewer is right.
 *
 * The score sits beside the author because a review without it is half the opinion —
 * "I could not stop thinking about it" reads differently at 9.4 and at 4.1. It is the
 * author's *live* score rather than the one snapshotted when they ranked, so a reviewer
 * who has since re-ordered their list is quoted at what they think now.
 */
export function TitleReviews({
  reviews,
  loading,
  sort,
  onChangeSort,
  onToggleHelpful,
  maskedFor,
  onPressAuthor,
  viewerHasReview,
  onWrite,
  noun,
  failed = false,
  onRetry,
  viewerId,
  limit,
  variant,
  ownReview = null,
  ratingAvailable = false,
  truncated = false,
  viewer,
  helpfulPendingId = null,
  sortInHeader = false,
  onEditWatch,
}: TitleReviewsProps) {
  // Which review's reason sheet is open, by `user_media.id`.
  const [reporting, setReporting] = useState<string | null>(null);
  const editorial = variant === 'editorial';
  // In the editorial tab your own review is drawn above, so it is not listed again. On the
  // original page it is listed, and first: the reader's own review leads, then everyone
  // else's in the order chosen (founder, 2026-11-22).
  // Only your title review is drawn above; your watch reviews are reviews like any other
  // (B403R), so they stay in the list, yours first.
  //
  // The editorial list leaves your title review out only when it is actually drawn above
  // (`ownReview`), the preview's own guard: with nothing above, leaving it out would drop a
  // published review from both places. Your watch reviews are listed either way; private
  // notes are never in `reviews` at all.
  const others = reviews.filter((review) => !isPinnedOwn(review, viewerId));
  /**
   * P17, new layout: the full list pins the reader's *latest* public review, which may be a
   * viewing's, and leaves out exactly that review: their other reviews stay listed.
   */
  const pinned = editorial && HONEY ? latestOwnReview(reviews, viewerId, ownReview) : null;
  const pinnedRow = pinned && pinned !== 'title' ? pinned : null;
  const listed = editorial
    ? HONEY
      ? uniqueReviews(reviews).filter((review) =>
          pinnedRow
            ? reviewKey(review) !== reviewKey(pinnedRow)
            : !ownReview || !isPinnedOwn(review, viewerId),
        )
      : reviews.filter((review) => !ownReview || !isPinnedOwn(review, viewerId))
    : [...reviews.filter((review) => isPinnedOwn(review, viewerId)), ...others];
  /** The title review, when a newer viewing is pinned and the list has no row for it yet. */
  const titleUnlisted =
    pinnedRow && ownReview && !reviews.some((review) => isPinnedOwn(review, viewerId));
  // The editorial sheet's four orders; the original page keeps its three, unchanged.
  const options = editorial
    ? EDITORIAL_SORT_OPTIONS.filter((option) => option.id !== 'rating' || ratingAvailable)
    : SORT_OPTIONS;
  const choose = editorial ? nextEditorialOrder : nextSort;

  return (
    <View style={styles.tab}>
      {editorial && pinnedRow ? (
        <View style={styles.compose}>
          <Text variant="footnote" tone="secondary" testID="your-latest-review-label">
            Your latest review
          </Text>
          <ReviewCard
            testID="your-review"
            review={toCard(pinnedRow, viewerId)}
            avatar={
              viewer
                ? { uri: viewer.avatarUri, name: viewer.name }
                : { uri: pinnedRow.avatarUri, name: pinnedRow.name }
            }
            handle={pinnedRow.username}
            score={pinnedRow.score}
            noun={noun}
            collapsedLines={6}
            onEdit={editOf(pinnedRow, onWrite, onEditWatch)}
          />
          {titleUnlisted && ownReview ? (
            <ReviewCard
              testID="your-title-review"
              review={{
                id: 'own',
                username: viewer?.name ?? 'You',
                date: formatReviewDate(ownReview.updatedAt),
                text: ownReview.text,
                spoilers: ownReview.hasSpoilers,
                helpfulCount: ownReview.helpfulCount,
                viewerHelpful: false,
                isOwn: true,
              }}
              avatar={viewer ? { uri: viewer.avatarUri, name: viewer.name } : null}
              score={ownReview.score}
              onEdit={onWrite}
              collapsedLines={6}
              noun={noun}
            />
          ) : null}
          {ownReview || reviews.some((review) => isPinnedOwn(review, viewerId)) ? null : (
            <WriteReviewAction onWrite={onWrite} />
          )}
        </View>
      ) : editorial ? (
        <View style={styles.compose}>
          {ownReview ? (
            <ReviewCard
              testID="your-review"
              review={{
                id: 'own',
                username: viewer?.name ?? 'You',
                date: formatReviewDate(ownReview.updatedAt),
                text: ownReview.text,
                spoilers: ownReview.hasSpoilers,
                helpfulCount: ownReview.helpfulCount,
                viewerHelpful: false,
                isOwn: true,
              }}
              avatar={viewer ? { uri: viewer.avatarUri, name: viewer.name } : null}
              score={ownReview.score}
              onEdit={onWrite}
              collapsedLines={6}
              noun={noun}
            />
          ) : (
            <WriteReviewAction onWrite={onWrite} />
          )}
        </View>
      ) : null}
      {/* The control first, because somebody who has just ranked something is more
          likely to be here to write than to read. *Write a review* for every reader: an
          unranked one is taken through the first ranking by the title page, and lands in
          the composer at the end of it. */}
      {editorial ? null : (
        <View style={styles.compose}>
          <Button
            label={viewerHasReview ? EDIT_REVIEW : WRITE_REVIEW}
            kind="secondary"
            onPress={onWrite}
          />
        </View>
      )}

      {/* Offered once there is an order to choose. Kept while Following is active even
          when it returns nothing, so the reader can see which filter emptied the list
          rather than meeting a bare empty state with no way back. In the editorial
          sheet it also stays while a new order loads, and while any order but the
          default is chosen: a control that vanishes mid-switch is a control the reader
          cannot take back (post-QA sprint 2). */}
      {!sortInHeader &&
      limit === undefined &&
      (listed.length > 1 ||
        sort === 'following' ||
        (editorial && (loading || sort !== 'top_desc'))) ? (
        <View style={styles.sort}>
          <SegmentedTabs
            options={options.map((option) => ({
              id: option.id,
              label: option.labelFor(sort),
              accessibilityLabel: option.spokenFor(sort),
            }))}
            value={axisOf(sort)}
            onChange={(axis) => onChangeSort(choose(sort, axis))}
            accessibilityLabel="Sort reviews"
          />
        </View>
      ) : null}

      {loading ? (
        <SkeletonRow count={2} />
      ) : failed && listed.length === 0 ? (
        <View style={styles.cards}>
          <ReviewsFailed onRetry={onRetry} />
        </View>
      ) : listed.length === 0 ? (
        // Your latest watch review and your title review are both drawn above: "Yours is
        // the only review" would contradict the two cards over it, so nothing is said.
        editorial && titleUnlisted && sort !== 'following' ? null : sort === 'following' ? (
          <EmptyState
            kind="nothingYet"
            compact
            title="No reviews from people you follow yet"
            body={`Nobody you follow has written about this ${noun}.`}
          />
        ) : (
          <EmptyState
            kind="nothingYet"
            compact
            title={
              editorial && (ownReview || pinnedRow) ? 'No other reviews yet' : 'No reviews yet'
            }
            body={
              editorial && (ownReview || pinnedRow)
                ? `Yours is the only review of this ${noun} so far.`
                : firstReviewLine(noun)
            }
          />
        )
      ) : (
        <View style={styles.cards}>
          {(limit === undefined ? listed : listed.slice(0, limit)).map((review) => {
            const own = review.userId === viewerId;
            return (
              <ReviewCard
                key={(review.kind ?? 'title') + ':' + review.id}
                review={toCard(review, viewerId)}
                avatar={{ uri: review.avatarUri, name: review.name }}
                handle={review.username}
                // The author's live number: a review without it is half the opinion. Absent
                // rather than zero when they wrote without ranking.
                score={review.score}
                masked={maskedFor(review)}
                noun={noun}
                collapsedLines={6}
                onPressAuthor={() => onPressAuthor(review.username)}
                onEdit={own ? editOf(review, onWrite, onEditWatch) : undefined}
                onToggleHelpful={own ? undefined : () => onToggleHelpful(review)}
                helpfulPending={helpfulPendingId === review.id}
                onReport={own ? undefined : () => setReporting(review.id)}
              />
            );
          })}
        </View>
      )}

      {truncated && !loading && listed.length > 0 ? (
        <Text
          variant="caption"
          tone="tertiary"
          style={styles.truncated}
          testID="reviews-truncated"
        >
          {`Showing the first ${REVIEW_LIMIT} reviews in this order.`}
        </Text>
      ) : null}

      <ReportSheet
        visible={reporting !== null}
        onClose={() => setReporting(null)}
        subject="review"
        subjectId={reporting ?? ''}
        noun="review"
      />
    </View>
  );
}

export type ReviewsPreviewProps = {
  /** The Most Helpful list, as the server ordered it. */
  reviews: TitleReview[];
  loading: boolean;
  /** The read failed and nothing is cached: say so, rather than "No reviews yet". */
  failed?: boolean;
  onRetry?: () => void;
  maskedFor: (review: TitleReview) => boolean;
  viewerId: string;
  /** The reader's own published review, from their own row; never a private note. */
  ownReview: TitleReviewsProps['ownReview'];
  onWrite: () => void;
  onEditWatch?: TitleReviewsProps['onEditWatch'];
  /** Opens the full Reviews sheet, which is also where a clamped review reads in full. */
  onSeeAll: () => void;
  noun: string;
  /** The thumbs-up on somebody else's review: the same write the sheet makes. */
  onToggleHelpful?: (review: TitleReview) => void;
  /** Whose your review is: the reader's own name and picture, from their profile. */
  viewer?: { name: string; avatarUri: string | null };
  /** The review whose Helpful vote is in flight, announced busy on its card. */
  helpfulPendingId?: string | null;
};

/** How many reviews the title page shows before See all, the reader's own included. */
export const REVIEWS_PREVIEW_COUNT = 2;

/**
 * **Reviews, after Cast** (post-QA sprint 2, 2026-11-05): one or two reviews on the
 * title page itself, because what other people thought is a core part of bingd.
 *
 * Your published review first, as the same `ReviewCard` the sheet draws, with your score
 * and its Edit;
 * then the most helpful of everybody else's, three lines each, each with its thumbs-up. A
 * whole review, the order controls, Report and the rest are one tap away in the
 * sheet — this is a view of the same server list, not a second one, so it cannot show a
 * review the sheet would not, and a private note is never in it.
 */
export function ReviewsPreview({
  reviews,
  loading,
  failed = false,
  onRetry,
  maskedFor,
  viewerId,
  ownReview = null,
  onWrite,
  onEditWatch,
  onSeeAll,
  noun,
  onToggleHelpful,
  viewer,
  helpfulPendingId = null,
}: ReviewsPreviewProps) {
  /**
   * **P17, new layout: up to two, in the list's own order, nothing pinned** (owner review).
   * The reader's latest review is pinned only in the full list; here their reviews are
   * among everyone's, each viewing its own, and an identical row is drawn once.
   */
  const pool = HONEY ? uniqueReviews(reviews) : reviews;
  // Your published review shows whether or not you ranked it (QA1114-REVIEWS §2). In the
  // original layout it leads. In the new one it is never pinned: it is in the list's order
  // when the list has its row, and otherwise (a review just published, a list a beat behind)
  // it is appended after the rows there are, when a card is left, so it never vanishes and
  // never displaces anybody's review.
  const titleListed = pool.some((review) => isPinnedOwn(review, viewerId));
  const showOwn =
    Boolean(ownReview) && (!HONEY || (!titleListed && pool.length < REVIEWS_PREVIEW_COUNT));
  // Your watch reviews are listed like anyone's (B403R); only the title review is pinned.
  const others = HONEY
    ? pool.slice(0, REVIEWS_PREVIEW_COUNT)
    : pool
        .filter((review) => !showOwn || !isPinnedOwn(review, viewerId))
        .slice(0, REVIEWS_PREVIEW_COUNT - (showOwn ? 1 : 0));

  if (loading && !showOwn) {
    return (
      <View style={styles.preview} testID="reviews-preview">
        <SkeletonRow count={1} />
      </View>
    );
  }

  const ownCard =
    showOwn && ownReview ? (
      <ReviewCard
        testID="your-review"
        review={{
          id: 'own',
          username: viewer?.name ?? 'You',
          date: formatReviewDate(ownReview.updatedAt),
          text: ownReview.text,
          spoilers: ownReview.hasSpoilers,
          helpfulCount: ownReview.helpfulCount,
          viewerHelpful: false,
          isOwn: true,
        }}
        avatar={viewer ? { uri: viewer.avatarUri, name: viewer.name } : null}
        score={ownReview.score}
        onEdit={onWrite}
        onPressBody={onSeeAll}
        bodyAccessibilityLabel={ownReview.text}
        bodyAccessibilityHint="Opens all reviews"
        collapsedLines={3}
        noun={noun}
      />
    ) : null;

  return (
    <View style={styles.preview} testID="reviews-preview">
      {HONEY ? null : ownCard}

      {others.map((review) => (
        <PreviewReview
          key={(review.kind ?? 'title') + ':' + review.id}
          review={review}
          viewerId={viewerId}
          masked={maskedFor(review)}
          noun={noun}
          onEdit={review.userId === viewerId ? editOf(review, onWrite, onEditWatch) : undefined}
          onSeeAll={onSeeAll}
          onToggleHelpful={onToggleHelpful}
          helpfulPending={helpfulPendingId === review.id}
        />
      ))}

      {/* New layout: after the list's own rows, never ahead of them. */}
      {HONEY ? ownCard : null}

      {failed && others.length === 0 ? <ReviewsFailed onRetry={onRetry} /> : null}

      {/**
       * **The empty section, never a missing one** (founder, 2026-11-22): under the REVIEWS
       * heading, *No reviews yet*, the line that invites the first by kind, and *Write a
       * review* — for a ranked and an unranked reader alike.
       */}
      {!failed && !showOwn && others.length === 0 ? (
        <View style={styles.previewEmpty} testID="reviews-preview-empty">
          <Text variant="subhead">No reviews yet</Text>
          <Text variant="footnote" tone="secondary">
            {firstReviewLine(noun)}
          </Text>
          <WriteReviewAction onWrite={onWrite} />
        </View>
      ) : null}

      {!failed && showOwn && others.length === 0 ? (
        <Text variant="footnote" tone="tertiary" testID="reviews-preview-only-yours">
          {`No other reviews of this ${noun} yet.`}
        </Text>
      ) : null}
    </View>
  );
}

/** The compact *Write a review*: the shared Edit glyph and the action's words. */
function WriteReviewAction({ onWrite }: { onWrite: () => void }) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={WRITE_REVIEW}
      onPress={onWrite}
      hitSlop={{ top: 12, bottom: 12 }}
      style={({ pressed }) => [styles.inlineAction, pressed && styles.pressed]}
      testID="write-review"
    >
      <Ionicons
        name={EDIT_ICON_NAME}
        size={theme.layout.icon.sm}
        color={theme.semantic.action}
      />
      <Text variant="callout" tone="action">
        {WRITE_REVIEW}
      </Text>
    </Pressable>
  );
}

/** A read that failed with nothing cached: said, with the way to ask again. */
function ReviewsFailed({ onRetry }: { onRetry?: () => void }) {
  const theme = useTheme();
  return (
    <View style={styles.previewEmpty} testID="reviews-preview-failed">
      <Text variant="footnote" tone="secondary">
        Reviews couldn’t load.
      </Text>
      {onRetry ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Try loading reviews again"
          onPress={onRetry}
          hitSlop={{ top: 12, bottom: 12 }}
          style={({ pressed }) => [styles.inlineAction, pressed && styles.pressed]}
        >
          <Ionicons name="refresh" size={theme.layout.icon.sm} color={theme.semantic.action} />
          <Text variant="callout" tone="action">
            Try again
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/** Your title review is the one drawn above the list; a watch review never is. */
const isPinnedOwn = (review: TitleReview, viewerId: string) =>
  review.userId === viewerId && (review.kind ?? 'title') === 'title';

/** A review's identity: its kind and its row. Two entries are one review only when both match. */
export const reviewKey = (review: Pick<TitleReview, 'id' | 'kind'>) =>
  `${review.kind ?? 'title'}:${review.id}`;

/**
 * **Identical reviews once, and nothing else merged** (P17). A row the two reads both carry
 * is drawn once; one author's reviews of separate viewings are separate reviews, each its
 * own score, Helpful and count, and are never folded into one.
 */
export function uniqueReviews(reviews: TitleReview[]): TitleReview[] {
  const seen = new Set<string>();
  return reviews.filter((review) => {
    const key = reviewKey(review);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * **How many reviews the list is known to hold** (P17, new layout): distinct reviews by kind
 * and row, plus the reader's public title review when it is known and the list has no row
 * for it yet, which is a card both the preview and the full list draw. The caller still
 * takes the larger of this and the server's count.
 */
export function knownReviewCount(
  reviews: TitleReview[],
  viewerId: string,
  ownTitleReview: boolean,
): number {
  const distinct = uniqueReviews(reviews);
  const unlisted = ownTitleReview && !distinct.some((review) => isPinnedOwn(review, viewerId));
  return distinct.length + (unlisted ? 1 : 0);
}

const time = (iso: string | null | undefined) => (iso ? Date.parse(iso) || 0 : 0);

/**
 * **The reader's latest public review, pinned in the full list only** (P17, owner review).
 *
 * Among their title review (`ownReview`, from their own row, the freshest copy) and each of
 * their shared watch reviews in `reviews`, the most recently written. `'title'` pins the
 * title review's card; a row pins that viewing's review. A private note is never a
 * candidate: neither source can carry one.
 */
export function latestOwnReview(
  reviews: TitleReview[],
  viewerId: string,
  ownReview: { updatedAt: string | null } | null,
): 'title' | TitleReview | null {
  let best: 'title' | TitleReview | null = ownReview ? 'title' : null;
  let bestAt = ownReview ? time(ownReview.updatedAt) : -1;
  for (const review of reviews) {
    if (review.userId !== viewerId) continue;
    // The title review's own row is the same review as `ownReview`, its staler copy.
    if ((review.kind ?? 'title') === 'title' && ownReview) continue;
    const at = time(review.updatedAt);
    // Newest wins; on a tie the one already chosen (the title review, or the server's first).
    if (best === null || at > bestAt) {
      best = review;
      bestAt = at;
    }
  }
  return best;
}

/** Your own review's Edit: the title's composer, or that watch's editor (B403R). */
/**
 * **One review in the preview** (B1225 WX2), its own component so it can know, as the note
 * inside it does, whether this reader has opened these words. The spoken summary then reads
 * like the screen: the words once revealed (here, on another surface, before a restart),
 * "Contains spoilers" until then, and never the words before.
 */
function PreviewReview({
  review,
  viewerId,
  masked,
  noun,
  onSeeAll,
  onEdit,
  onToggleHelpful,
  helpfulPending,
}: {
  review: TitleReview;
  viewerId: string;
  masked: boolean;
  noun: string;
  onSeeAll: () => void;
  onEdit?: () => void;
  onToggleHelpful?: (review: TitleReview) => void;
  helpfulPending: boolean;
}) {
  const card = toCard(review, viewerId);
  const spoiler = useSpoilerReveal(card.identity, review.text, masked);
  const hidden = masked && !spoiler.revealed;
  return (
    <ReviewCard
      testID="review-preview"
      review={card}
      onEdit={onEdit}
      avatar={{ uri: review.avatarUri, name: review.name }}
      score={review.score}
      masked={masked}
      noun={noun}
      collapsedLines={3}
      // The text opens the sheet, where a clamped review reads in full. One spoken
      // summary for the opinion; a masked review says so and never its words.
      onPressBody={onSeeAll}
      bodyAccessibilityLabel={[
        review.name,
        review.score !== null ? `${formatScore(review.score)} out of 10` : null,
        hidden ? 'Contains spoilers' : review.text,
      ]
        .filter(Boolean)
        .join('. ')}
      bodyAccessibilityHint="Opens all reviews"
      // Its own control, outside the text's press, so a tap marks the review rather
      // than opening the sheet.
      onToggleHelpful={onToggleHelpful ? () => onToggleHelpful(review) : undefined}
      helpfulPending={helpfulPending}
    />
  );
}

const editOf = (
  review: TitleReview,
  onWrite: () => void,
  onEditWatch: ((review: TitleReview) => void) | undefined,
) =>
  review.kind === 'watch' ? (onEditWatch ? () => onEditWatch(review) : undefined) : onWrite;

/** A review row as the card reads it; a later watch's review says which watch. */
const toCard = (review: TitleReview, viewerId: string): ReviewCardReview => ({
  id: review.id,
  username: review.name,
  date: [watchLabel(review.watchNumber), formatReviewDate(review.updatedAt)]
    .filter(Boolean)
    .join(' · '),
  text: review.text,
  spoilers: review.hasSpoilers,
  helpfulCount: review.helpfulCount,
  viewerHelpful: review.viewerHelpful,
  isOwn: review.userId === viewerId,
  // `user_media.id` or `watch_events.id`: the same review wherever it is drawn (B1225).
  identity: { viewerId, kind: 'review', id: review.id },
});

/**
 * The three controls, and the two of them that carry a direction.
 *
 * This is the sort contract in `ui/sort.ts` applied to one row: a label names its axis
 * and never a direction, pressing the axis already in use flips it, pressing another
 * moves to that axis's own default, and the arrow — not the word — says which way it
 * points. The arrow is appended to the label because `SegmentedTabs` draws one string per
 * tab; `accessibilityLabel` carries the words for a reader who cannot see the glyph,
 * which is rule 5 and the reason that prop exists at all.
 *
 * **Following has no arrow, because it is a filter.** It answers "who wrote this", not
 * "in what order", so giving it a second tap would invent a meaning the server does not
 * implement. Inside it the order is Top's: most helpful, then newest.
 */
type SortAxis = 'top' | 'following' | 'recent' | 'rating';

const axisOf = (sort: ReviewOrder): SortAxis =>
  sort === 'following'
    ? 'following'
    : sort.startsWith('top')
      ? 'top'
      : sort.startsWith('rating')
        ? 'rating'
        : 'recent';

const DOWN = '\u2193';
const UP = '\u2191';

type SortOption = {
  id: SortAxis;
  labelFor: (sort: ReviewOrder) => string;
  spokenFor: (sort: ReviewOrder) => string;
};

const SORT_OPTIONS: readonly SortOption[] = [
  {
    id: 'top',
    labelFor: (sort) =>
      sort === 'top_desc' ? `Top ${DOWN}` : sort === 'top_asc' ? `Top ${UP}` : 'Top',
    spokenFor: (sort) =>
      sort === 'top_desc'
        ? 'Top, most helpful first'
        : sort === 'top_asc'
          ? 'Top, least helpful first'
          : 'Top',
  },
  { id: 'following', labelFor: () => 'Following', spokenFor: () => 'Following' },
  {
    id: 'recent',
    labelFor: (sort) =>
      sort === 'recent_desc'
        ? `Recent ${DOWN}`
        : sort === 'recent_asc'
          ? `Recent ${UP}`
          : 'Recent',
    spokenFor: (sort) =>
      sort === 'recent_desc'
        ? 'Recent, newest first'
        : sort === 'recent_asc'
          ? 'Recent, oldest first'
          : 'Recent',
  },
];

/** Rules 2 and 3: press the active axis to flip it, press another to enter its default. */
function nextSort(current: ReviewOrder, pressed: SortAxis): ReviewSort {
  if (pressed === 'following') return 'following';
  if (pressed === 'top') return current === 'top_desc' ? 'top_asc' : 'top_desc';
  return current === 'recent_desc' ? 'recent_asc' : 'recent_desc';
}

/**
 * **The editorial sheet's orders** (post-QA sprint 2, 2026-11-05), in the founder's
 * words: Most Helpful (the default), Newest, Rating — and Following kept as the filter it
 * always was. The same contract as above: pressing the active one reverses it where a
 * reversal means something. Newest reverses to *Oldest* in words, because "Newest ↑" is a
 * contradiction a reader has to decode; Helpful and Rating keep the arrow.
 */
const EDITORIAL_SORT_OPTIONS: readonly SortOption[] = [
  {
    id: 'top',
    labelFor: (sort) =>
      sort === 'top_desc'
        ? `Helpful ${DOWN}`
        : sort === 'top_asc'
          ? `Helpful ${UP}`
          : 'Helpful',
    spokenFor: (sort) =>
      sort === 'top_desc'
        ? 'Most helpful first'
        : sort === 'top_asc'
          ? 'Least helpful first'
          : 'Most helpful',
  },
  {
    id: 'recent',
    labelFor: (sort) => (sort === 'recent_asc' ? 'Oldest' : 'Newest'),
    spokenFor: (sort) =>
      sort === 'recent_desc'
        ? 'Newest first'
        : sort === 'recent_asc'
          ? 'Oldest first'
          : 'Newest',
  },
  {
    id: 'rating',
    labelFor: (sort) =>
      sort === 'rating_desc'
        ? `Rating ${DOWN}`
        : sort === 'rating_asc'
          ? `Rating ${UP}`
          : 'Rating',
    spokenFor: (sort) =>
      sort === 'rating_desc'
        ? 'Highest rated first'
        : sort === 'rating_asc'
          ? 'Lowest rated first'
          : 'Rating',
  },
  { id: 'following', labelFor: () => 'Following', spokenFor: () => 'Only people you follow' },
];

function nextEditorialOrder(current: ReviewOrder, pressed: SortAxis): ReviewOrder {
  if (pressed === 'rating') return current === 'rating_desc' ? 'rating_asc' : 'rating_desc';
  return nextSort(current, pressed);
}

/** "1 review", "2 reviews": the sheet's heading, in words (founder QA, 2026-11-16). */
export const reviewCountHeading = (total: number): string =>
  total === 1 ? '1 review' : `${total} reviews`;

/** What the compact control says it is showing, in the words of its own menu. */
export const reviewOrderLabel = (order: ReviewOrder): string =>
  ({
    top_desc: 'Most helpful',
    top_asc: 'Least helpful',
    recent_desc: 'Newest',
    recent_asc: 'Oldest',
    rating_desc: 'Highest rated',
    rating_asc: 'Lowest rated',
    following: 'People I follow',
  })[order];

type MenuChoice = { order: ReviewOrder; label: string };

/**
 * **The Reviews sheet's heading row** (founder QA, 2026-11-16): "N reviews" on the left and
 * the order it is in on the right, as a compact control that opens its choices in place.
 *
 *   Sort by   Most helpful · Newest · Oldest · Highest rated · Lowest rated
 *   Show      Everyone · People I follow
 *
 * The choices are the orders the sheet already had, regrouped by what they answer.
 * **People I follow is a filter, not a sort direction**, so it has its own group; inside it
 * the order is Most helpful's, as it always was (`following`). The two rating orders are
 * offered only when `ratingAvailable` — every review is in hand — because ranking a first
 * page by score is not ranking the reviews. The panel opens inline rather than as a sheet:
 * this is already a sheet, and a second modal over it is what both platforms handle worst.
 * With one review there is nothing to choose, so the control is drawn but quiet, and the
 * row does not change shape when a second review arrives.
 */
export function ReviewsSheetHeader({
  total,
  order,
  ratingAvailable,
  onChange,
}: {
  total: number;
  order: ReviewOrder;
  ratingAvailable: boolean;
  onChange: (next: ReviewOrder) => void;
}) {
  const theme = useTheme();
  const [open, setOpen] = useState(false);
  const following = order === 'following';
  const quiet = total <= 1 && order === 'top_desc';
  const sortBy: MenuChoice[] = [
    { order: 'top_desc', label: 'Most helpful' },
    { order: 'recent_desc', label: 'Newest' },
    { order: 'recent_asc', label: 'Oldest' },
    ...(ratingAvailable
      ? [
          { order: 'rating_desc' as const, label: 'Highest rated' },
          { order: 'rating_asc' as const, label: 'Lowest rated' },
        ]
      : []),
  ];
  const choose = (next: ReviewOrder) => {
    setOpen(false);
    if (next !== order) onChange(next);
  };
  return (
    <View testID="reviews-sheet-header">
      <View style={styles.headerRow}>
        <Text variant="title2" accessibilityRole="header" style={styles.headerTitle}>
          {total ? reviewCountHeading(total) : 'Reviews'}
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Sort reviews, ${reviewOrderLabel(order)}`}
          accessibilityState={{ expanded: open, disabled: quiet }}
          disabled={quiet}
          onPress={() => setOpen((was) => !was)}
          style={({ pressed }) => [
            styles.orderControl,
            quiet && styles.quiet,
            pressed && styles.pressed,
          ]}
          testID="reviews-sort-control"
        >
          <Text variant="callout" tone={quiet ? 'tertiary' : 'action'} numberOfLines={1}>
            {reviewOrderLabel(order)}
          </Text>
          <Ionicons
            name="swap-vertical-outline"
            size={theme.layout.icon.sm}
            color={quiet ? theme.text.tertiary : theme.semantic.action}
          />
        </Pressable>
      </View>
      {open ? (
        <View style={styles.menu} testID="reviews-sort-menu">
          <MenuGroup title="Sort by">
            {sortBy.map((choice) => (
              <MenuRow
                key={choice.order}
                label={choice.label}
                // Inside People I follow the order is Most helpful's, so that one is ticked.
                selected={following ? choice.order === 'top_desc' : order === choice.order}
                onPress={() => choose(choice.order)}
              />
            ))}
          </MenuGroup>
          <MenuGroup title="Show">
            <MenuRow
              label="Everyone"
              selected={!following}
              onPress={() => choose(following ? 'top_desc' : order)}
            />
            <MenuRow
              label="People I follow"
              selected={following}
              onPress={() => choose('following')}
            />
          </MenuGroup>
        </View>
      ) : null}
    </View>
  );
}

function MenuGroup({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={styles.menuGroup} accessibilityRole="radiogroup" accessibilityLabel={title}>
      <Text variant="caption" tone="tertiary" style={styles.menuTitle}>
        {title}
      </Text>
      {children}
    </View>
  );
}

function MenuRow({
  label,
  selected,
  onPress,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
}) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityLabel={label}
      accessibilityState={{ selected, checked: selected }}
      onPress={onPress}
      style={({ pressed }) => [styles.menuRow, pressed && styles.pressed]}
      testID={`reviews-sort-${label.toLowerCase().replace(/ /g, '-')}`}
    >
      <Text variant="body" style={styles.menuLabel}>
        {label}
      </Text>
      {selected ? (
        <Ionicons name="checkmark" size={theme.layout.icon.sm} color={theme.semantic.action} />
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  tab: { gap: theme.space[2] },
  compose: { paddingHorizontal: theme.layout.gutter, paddingBottom: theme.space[2] },
  sort: { paddingBottom: theme.space[1] },
  /** Cards in a column, inset to the page's gutter: the recommendation card's rhythm. */
  cards: { gap: theme.space[3], paddingHorizontal: theme.layout.gutter },
  inlineAction: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: theme.space[1],
    // Unchanged from before FU1113-F: a 32pt line with vertical slop to the 44pt floor.
    minHeight: theme.layout.minTapTarget - 12,
  },
  truncated: { paddingHorizontal: theme.layout.gutter, paddingTop: theme.space[2] },
  pressed: { opacity: 0.7 },
  preview: { gap: theme.space[3], paddingHorizontal: theme.layout.gutter },
  // The heading and its control on one row; a long count never pushes the control off it.
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: theme.space[3] },
  headerTitle: { flex: 1, minWidth: 0 },
  orderControl: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.space[1],
    minHeight: theme.layout.minTapTarget,
    flexShrink: 0,
  },
  quiet: { opacity: 0.6 },
  menu: { gap: theme.space[3], paddingTop: theme.space[2] },
  menuGroup: { gap: theme.space[1] },
  menuTitle: { textTransform: 'uppercase' },
  menuRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: theme.layout.minTapTarget,
    gap: theme.space[2],
  },
  menuLabel: { flex: 1 },
  previewEmpty: { gap: theme.space[1] },
});
