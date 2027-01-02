import { Ionicons } from '@expo/vector-icons';
import { fireEvent, waitFor, within } from '@testing-library/react-native';

import {
  forgetSpoilerReveals,
  setSpoilerRevealStorageForTests,
} from '@/features/collection/spoiler-reveals';
import { renderWithProviders } from '@/test-utils/render';
import { EDIT_ICON_NAME } from '@/ui/components';

import {
  knownReviewCount,
  latestOwnReview,
  REVIEWS_PREVIEW_COUNT,
  ReviewsPreview,
  TitleReviews,
  type TitleReviewsProps,
  uniqueReviews,
} from './TitleReviews';
import type { ReviewOrder, TitleReview } from './use-title-reviews';

/**
 * The Reviews tab's controls — 20260911000100.
 *
 * Two things are being pinned here and they pull in opposite directions. The sort row has
 * to obey the sort contract (`ui/sort.ts`): a label names its axis, the arrow says the
 * direction, and pressing the active axis flips it. And **Following has to stay a
 * filter** — the same row, the same shape, and no second tap that means anything, because
 * the server implements no ascending sense for it.
 *
 * The Helpful control is the other half: it must be absent on the reader's own review,
 * because `set_review_helpful` refuses a self-vote and a control whose only outcome is an
 * error is not a control.
 */

const VIEWER = 'viewer-1';
const HONEY_REVIEWS = process.env.EXPO_PUBLIC_BINGD_HONEY === '1';

const review = (over: Partial<TitleReview> & { id: string }): TitleReview => ({
  userId: `author-${over.id}`,
  username: `author_${over.id}`,
  name: `Author ${over.id}`,
  avatarUri: null,
  score: 8.4,
  text: 'The last twenty minutes are the whole film.',
  hasSpoilers: false,
  updatedAt: '2026-09-01T10:00:00.000Z',
  reactionCount: 0,
  helpfulCount: 0,
  viewerHelpful: false,
  ...over,
});

const open = (
  over: {
    reviews?: TitleReview[];
    sort?: ReviewOrder;
    onChangeSort?: (sort: ReviewOrder) => void;
    onToggleHelpful?: (review: TitleReview) => void;
    failed?: boolean;
    onRetry?: () => void;
    onWrite?: () => void;
    viewerHasReview?: boolean;
    noun?: string;
    onEditWatch?: (review: TitleReview) => void;
  } = {},
) =>
  renderWithProviders(
    <TitleReviews
      reviews={over.reviews ?? [review({ id: 'a' }), review({ id: 'b' })]}
      loading={false}
      sort={over.sort ?? 'top_desc'}
      onChangeSort={over.onChangeSort ?? (() => {})}
      onToggleHelpful={over.onToggleHelpful ?? (() => {})}
      maskedFor={() => false}
      onPressAuthor={() => {}}
      viewerHasReview={over.viewerHasReview ?? false}
      onWrite={over.onWrite ?? (() => {})}
      noun={over.noun ?? 'film'}
      viewerId={VIEWER}
      failed={over.failed}
      onRetry={over.onRetry}
      onEditWatch={over.onEditWatch}
    />,
  );

describe('the sort row', () => {
  it('opens on Top, descending, and says so where the arrow cannot be seen', async () => {
    const view = await open();

    const top = view.getByRole('tab', { name: 'Top, most helpful first' });
    expect(top.props.accessibilityState.selected).toBe(true);
    // The arrow is the visible half of rule 5; the spoken label above is the other half.
    expect(view.getByText('Top ↓')).toBeTruthy();
  });

  it('flips Top when the active axis is pressed again', async () => {
    const onChangeSort = jest.fn();
    const view = await open({ sort: 'top_desc', onChangeSort });

    fireEvent.press(view.getByRole('tab', { name: 'Top, most helpful first' }));
    expect(onChangeSort).toHaveBeenCalledWith('top_asc');
  });

  it('draws the reversed arrow once it has flipped', async () => {
    const view = await open({ sort: 'top_asc' });

    expect(view.getByText('Top ↑')).toBeTruthy();
    expect(view.getByRole('tab', { name: 'Top, least helpful first' })).toBeTruthy();
  });

  it('enters Recent descending from Top rather than inheriting a direction', async () => {
    const onChangeSort = jest.fn();
    const view = await open({ sort: 'top_asc', onChangeSort });

    fireEvent.press(view.getByRole('tab', { name: 'Recent' }));
    expect(onChangeSort).toHaveBeenCalledWith('recent_desc');
  });

  it('flips Recent when the active axis is pressed again', async () => {
    const onChangeSort = jest.fn();
    const view = await open({ sort: 'recent_desc', onChangeSort });

    fireEvent.press(view.getByRole('tab', { name: 'Recent, newest first' }));
    expect(onChangeSort).toHaveBeenCalledWith('recent_asc');
  });

  /**
   * The rule that separates a filter from a sort, asserted as two entries rather than one.
   *
   * The natural way to write it is one test that presses Following twice and checks the
   * answer never changes. **Do not.** Pressing the same element twice inside one test
   * leaves this file's renderer in a state where every subsequent `render` returns an
   * empty tree, so the nine tests after it fail with "unable to find" rather than with
   * anything that points at the cause. Two tests, one press each, assert exactly the same
   * thing: entering Following, and pressing it while it is already the active control.
   */
  it('enters Following as a filter, from another axis', async () => {
    const onChangeSort = jest.fn();
    const view = await open({ sort: 'top_desc', onChangeSort });

    fireEvent.press(view.getByRole('tab', { name: 'Following' }));
    expect(onChangeSort).toHaveBeenCalledWith('following');
  });

  it('stays Following when the active control is pressed again, with no direction', async () => {
    const onChangeSort = jest.fn();
    const view = await open({ sort: 'following', onChangeSort });

    fireEvent.press(view.getByRole('tab', { name: 'Following' }));

    expect(onChangeSort).toHaveBeenCalledWith('following');
    // And no arrow, in either direction — the visible half of the same rule.
    expect(view.queryByText('Following ↓')).toBeNull();
    expect(view.queryByText('Following ↑')).toBeNull();
  });

  it('stays available under Following even when the filter emptied the list', async () => {
    // Otherwise the only way back from an empty Following is to leave the tab.
    const view = await open({ reviews: [], sort: 'following' });
    expect(view.getByRole('tab', { name: 'Following' })).toBeTruthy();
  });

  it('is absent when there is nothing to order', async () => {
    const view = await open({ reviews: [review({ id: 'only' })] });
    expect(view.queryByRole('tab', { name: 'Top, most helpful first' })).toBeNull();
  });
});

describe('the Helpful control', () => {
  it('offers the mark as a thumbs-up, with the count in words beneath (FU1113-F)', async () => {
    const view = await open({
      reviews: [review({ id: 'a', helpfulCount: 4, viewerHelpful: false })],
    });

    const control = view.getByRole('button', { name: 'Mark review helpful' });
    expect(control.props.accessibilityState).toMatchObject({ selected: false });
    expect(view.getByHintText("Tells Author a their review helped")).toBeTruthy();
    expect(view.getByText('4 people found this helpful')).toBeTruthy();
  });

  it('reads as unmarked, with no count at all, before anybody has said so', async () => {
    const view = await open({ reviews: [review({ id: 'a' })] });

    expect(view.getByRole('button', { name: 'Mark review helpful' })).toBeTruthy();
    expect(view.queryByText(/found this helpful/)).toBeNull();
  });

  it('shows the viewer’s own mark as selected, offering to take it back', async () => {
    const view = await open({
      reviews: [review({ id: 'a', helpfulCount: 1, viewerHelpful: true })],
    });

    const control = view.getByRole('button', { name: 'Remove helpful' });
    expect(control.props.accessibilityState.selected).toBe(true);
    expect(view.getByText('1 person found this helpful')).toBeTruthy();
  });

  it('asks to toggle, carrying the review it belongs to', async () => {
    const onToggleHelpful = jest.fn();
    const one = review({ id: 'a', helpfulCount: 2, viewerHelpful: false });
    const view = await open({ reviews: [one], onToggleHelpful });

    fireEvent.press(view.getByRole('button', { name: 'Mark review helpful' }));
    expect(onToggleHelpful).toHaveBeenCalledWith(one);
  });

  it('is absent on the viewer’s own review, which the server refuses anyway', async () => {
    const mine = review({ id: 'mine', userId: VIEWER, helpfulCount: 3 });
    const view = await open({ reviews: [mine, review({ id: 'theirs' })] });

    const mineCard = within(view.getAllByTestId('review-card')[0]!);
    expect(mineCard.queryByTestId('review-helpful')).toBeNull();
    // Edit instead, top right: the one composer.
    expect(within(mineCard.getByTestId('review-card-head')).getByTestId('edit-review')).toBeTruthy();
    // The count is still shown to them: an author may see that their writing landed.
    expect(view.getByText('3 people found this helpful')).toBeTruthy();
  });

  it('says nothing at all on the viewer’s own unmarked review', async () => {
    const mine = review({ id: 'mine', userId: VIEWER, helpfulCount: 0 });
    const view = await open({ reviews: [mine] });

    expect(view.queryByText(/found this helpful/)).toBeNull();
    expect(view.queryByTestId('review-helpful')).toBeNull();
  });
});

describe('the empty states', () => {
  it('invites the first review when there are none', async () => {
    const view = await open({ reviews: [], sort: 'top_desc' });

    await waitFor(() => expect(view.getByText('No reviews yet')).toBeTruthy());
    expect(view.getByText('Be the first to review this film.')).toBeTruthy();
    expect(view.getByRole('button', { name: 'Write a review' })).toBeTruthy();
  });

  it.each(['movie', 'season', 'show'])('names the %s in the invitation', async (noun) => {
    const view = await open({ reviews: [], noun });
    expect(view.getByText(`Be the first to review this ${noun}.`)).toBeTruthy();
  });

  /**
   * A failed read is not an empty title (founder, 2026-11-22): the original page's tab and
   * the editorial sheet say so with Try again, as the Cinematic preview always has.
   */
  it('says the reviews could not load, with Try again, never "No reviews yet"', async () => {
    const onRetry = jest.fn();
    const view = await open({ reviews: [], failed: true, onRetry });
    expect(view.getByText('Reviews couldn’t load.')).toBeTruthy();
    expect(view.queryByText('No reviews yet')).toBeNull();
    // Still the way to write one, which does not depend on the list.
    expect(view.getByRole('button', { name: 'Write a review' })).toBeTruthy();
    await fireEvent.press(view.getByRole('button', { name: 'Try loading reviews again' }));
    expect(onRetry).toHaveBeenCalled();
  });

  it('says Edit your review once the reader has published one', async () => {
    const onWrite = jest.fn();
    const view = await open({
      reviews: [review({ id: 'mine', userId: VIEWER })],
      viewerHasReview: true,
      onWrite,
    });
    // The compose control first; the card's own Edit names the same act.
    await fireEvent.press(view.getAllByRole('button', { name: 'Edit your review' })[0]!);
    expect(onWrite).toHaveBeenCalled();
    expect(view.queryByRole('button', { name: 'Write a review' })).toBeNull();
  });

  it('says which filter emptied it under Following', async () => {
    const view = await open({ reviews: [], sort: 'following' });

    await waitFor(() =>
      expect(view.getByText('No reviews from people you follow yet')).toBeTruthy(),
    );
    // Not the generic one: a reader who filtered to Following and met "Be the first"
    // would think nobody had written anything at all.
    expect(view.queryByText('No reviews yet')).toBeNull();
  });
});

/**
 * **Your own review leads** (founder, 2026-11-22), on the original page as on the Cinematic
 * one: then everybody else's, in the server's order.
 */
describe('the reader’s own review', () => {
  it('is listed first whatever the order put it at', async () => {
    const view = await open({
      reviews: [
        review({ id: 'a', userId: 'other-1', name: 'Ada', username: 'ada', text: 'Ada’s.' }),
        review({ id: 'mine', userId: VIEWER, name: 'Sai', username: 'sai', text: 'Mine.' }),
        review({ id: 'b', userId: 'other-2', name: 'Bo', username: 'bo', text: 'Bo’s.' }),
      ],
      viewerHasReview: true,
    });
    const order = ['Mine.', 'Ada’s.', 'Bo’s.'].map((text) => {
      const json = JSON.stringify(view.toJSON());
      return json.indexOf(text);
    });
    expect(order.every((at) => at > -1)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });
});

/**
 * The Cinematic Editorial sheet's controls (post-QA sprint 2, 2026-11-05): Most Helpful,
 * Newest, Rating and the Following filter, each reversing on a second tap where that
 * means something — and the original page's three, untouched.
 */
describe('the editorial sheet', () => {
  const sheet = (sort: ReviewOrder, onChangeSort = jest.fn(), ratingAvailable = true) =>
    renderWithProviders(
      <TitleReviews
        reviews={[review({ id: 'a' }), review({ id: 'b', userId: 'other-2' })]}
        loading={false}
        sort={sort}
        onChangeSort={onChangeSort}
        onToggleHelpful={() => {}}
        maskedFor={() => false}
        onPressAuthor={() => {}}
        viewerHasReview={false}
        onWrite={() => {}}
        noun="movie"
        viewerId={VIEWER}
        variant="editorial"
        ratingAvailable={ratingAvailable}
      />,
    );

  it('offers Helpful, Newest, Rating and Following, Most Helpful selected by default', async () => {
    const view = await sheet('top_desc');
    expect(view.getByRole('tab', { name: 'Most helpful first' })).toBeSelected();
    expect(view.getByRole('tab', { name: 'Newest' })).toBeTruthy();
    expect(view.getByRole('tab', { name: 'Rating' })).toBeTruthy();
    expect(view.getByRole('tab', { name: 'Only people you follow' })).toBeTruthy();
  });

  it('reverses the active order on a second tap, and enters another at its default', async () => {
    const onChangeSort = jest.fn();
    const helpful = await sheet('top_desc', onChangeSort);
    await fireEvent.press(helpful.getByRole('tab', { name: 'Most helpful first' }));
    await fireEvent.press(helpful.getByRole('tab', { name: 'Newest' }));
    await fireEvent.press(helpful.getByRole('tab', { name: 'Rating' }));
    expect(onChangeSort.mock.calls.map(([next]) => next)).toEqual([
      'top_asc',
      'recent_desc',
      'rating_desc',
    ]);

    const newest = jest.fn();
    const recent = await sheet('recent_desc', newest);
    await fireEvent.press(recent.getByRole('tab', { name: 'Newest first' }));
    expect(newest).toHaveBeenCalledWith('recent_asc');

    const oldest = await sheet('recent_asc');
    expect(oldest.getByRole('tab', { name: 'Oldest first' })).toBeSelected();
    expect(oldest.getByText('Oldest')).toBeTruthy();

    const rating = jest.fn();
    const rated = await sheet('rating_desc', rating);
    await fireEvent.press(rated.getByRole('tab', { name: 'Highest rated first' }));
    expect(rating).toHaveBeenCalledWith('rating_asc');
  });

  it('leaves Rating out when the list it would re-order is not complete', async () => {
    const view = await sheet('top_desc', jest.fn(), false);
    expect(view.queryByRole('tab', { name: 'Rating' })).toBeNull();
  });

  it('shows the thumbs-up Helpful as the one reaction, no heart beside it', async () => {
    const view = await renderWithProviders(
      <TitleReviews
        reviews={[review({ id: 'a', userId: 'other-1', reactionCount: 4 })]}
        loading={false}
        sort="top_desc"
        onChangeSort={() => {}}
        onToggleHelpful={() => {}}
        maskedFor={() => false}
        onPressAuthor={() => {}}
        viewerHasReview={false}
        onWrite={() => {}}
        noun="movie"
        viewerId={VIEWER}
        variant="editorial"
      />,
    );
    expect(view.getByRole('button', { name: 'Mark review helpful' })).toBeTruthy();
    expect(view.queryByText('4')).toBeNull();
  });

  it('keeps the original page on Top, Following and Recent', async () => {
    const view = await open();
    expect(view.getByRole('tab', { name: 'Top, most helpful first' })).toBeTruthy();
    expect(view.getByRole('tab', { name: 'Following' })).toBeTruthy();
    expect(view.getByRole('tab', { name: 'Recent' })).toBeTruthy();
    expect(view.queryByRole('tab', { name: 'Rating' })).toBeNull();
  });
});

describe('the reviews preview', () => {
  const base = {
    loading: false,
    maskedFor: () => false,
    viewerId: VIEWER,
    ownReview: null,
    onWrite: () => {},
    onSeeAll: () => {},
    noun: 'movie',
  };
  const others = [
    review({ id: 'a', userId: 'other-1', text: 'First.' }),
    review({ id: 'b', userId: 'other-2', text: 'Second.' }),
    review({ id: 'c', userId: 'other-3', text: 'Third.' }),
  ];

  it.each([VIEWER, 'other'])('retains both visible watches by %s when the separate title copy is absent', async userId => {
    const rows = [
      review({id: 'one', kind: 'title', userId, text: 'First screening.'}),
      review({id: 'two', kind: 'watch', userId, watchNumber: 2, text: 'On rewatch.'}),
    ];
    const view = await renderWithProviders(<ReviewsPreview {...base} reviews={rows} />);
    expect(view.getAllByTestId('review-preview')).toHaveLength(2);
    expect(view.getByText('First screening.')).toBeTruthy();
    expect(view.getByText('On rewatch.')).toBeTruthy();
  });

  it('shows at most two, three lines each, and opens the sheet from a review', async () => {
    const onSeeAll = jest.fn();
    const view = await renderWithProviders(
      <ReviewsPreview {...base} reviews={others} onSeeAll={onSeeAll} />,
    );
    expect(REVIEWS_PREVIEW_COUNT).toBe(2);
    expect(view.getAllByTestId('review-preview')).toHaveLength(2);
    expect(view.queryByText('Third.')).toBeNull();
    const [first] = view.getAllByTestId('review-preview-body');
    if (!first) throw new Error('no preview row');
    await fireEvent.press(first);
    expect(onSeeAll).toHaveBeenCalled();
  });

  it('puts your review first and leaves yours out of the others', async () => {
    const view = await renderWithProviders(
      <ReviewsPreview
        {...base}
        reviews={[review({ id: 'mine', userId: VIEWER, text: 'Mine, from the list.' }), ...others]}
        ownReview={{
          text: 'Mine.',
          hasSpoilers: false,
          updatedAt: null,
          helpfulCount: 2,
          score: null,
        }}
      />,
    );
    if (HONEY_REVIEWS) {
      // P17: nothing is pinned in the preview; yours is a row in the list's own order.
      expect(view.queryByTestId('your-review')).toBeNull();
      expect(view.getByText('Mine, from the list.')).toBeTruthy();
      expect(view.getAllByTestId('review-preview')).toHaveLength(REVIEWS_PREVIEW_COUNT);
      return;
    }
    expect(view.getByTestId('your-review')).toBeTruthy();
    expect(view.getByText('2 people found this helpful')).toBeTruthy();
    expect(view.queryByText('Mine, from the list.')).toBeNull();
    expect(view.getAllByTestId('review-preview')).toHaveLength(1);
  });

  /**
   * **A person's opinion, not a block of text** (UI cohesion pass, 2026-11-06): who wrote
   * it, when, their score, and the thumbs-up as its own control.
   */
  it('names the author with a face, the date and their score', async () => {
    const view = await renderWithProviders(<ReviewsPreview {...base} reviews={others.slice(0, 1)} />);
    const head = within(view.getByTestId('review-preview')).getByTestId('review-card-head');
    expect(within(head).getByText('Author a')).toBeTruthy();
    expect(within(head).getByText(/2026/)).toBeTruthy();
    expect(within(head).getByLabelText('8.4 out of 10')).toBeTruthy();
  });

  it('marks a review helpful from the preview, without opening the sheet', async () => {
    const onSeeAll = jest.fn();
    const onToggleHelpful = jest.fn();
    const view = await renderWithProviders(
      <ReviewsPreview
        {...base}
        reviews={[review({ id: 'a', userId: 'other-1', helpfulCount: 3 })]}
        onSeeAll={onSeeAll}
        onToggleHelpful={onToggleHelpful}
      />,
    );
    const helpful = view.getByRole('button', { name: 'Mark review helpful' });
    expect(view.getByText('3 people found this helpful')).toBeTruthy();
    // Its own control, top right, not inside the press that opens the sheet.
    expect(
      within(view.getByTestId('review-preview-body')).queryByTestId('review-helpful'),
    ).toBeNull();
    expect(
      within(view.getByTestId('review-card-head')).getByTestId('review-helpful'),
    ).toBeTruthy();
    await fireEvent.press(helpful);
    expect(onToggleHelpful).toHaveBeenCalledWith(expect.objectContaining({ id: 'a' }));
    expect(onSeeAll).not.toHaveBeenCalled();
  });

  it('shows the marked state on a review the reader already found helpful', async () => {
    const view = await renderWithProviders(
      <ReviewsPreview
        {...base}
        reviews={[review({ id: 'a', userId: 'other-1', helpfulCount: 1, viewerHelpful: true })]}
        onToggleHelpful={() => {}}
      />,
    );
    const helpful = view.getByTestId('review-helpful');
    expect(helpful.props.accessibilityState).toMatchObject({ selected: true });
  });

  // QA1114-REVIEWS §2: your score is now drawn on your own review; this pins the
  // unranked case (score null → no circle, D-R2). The ranked case is the next test.
  it('says whose your review is by name and date alone, with Edit, no Helpful, and no circle unranked', async () => {
    const view = await renderWithProviders(
      <ReviewsPreview
        {...base}
        reviews={[]}
        onToggleHelpful={() => {}}
        viewer={{ name: 'Sai', avatarUri: null }}
        ownReview={{
          text: 'Mine.',
          hasSpoilers: true,
          updatedAt: '2026-10-02T10:00:00.000Z',
          helpfulCount: 0,
          score: null,
        }}
      />,
    );
    const mine = within(view.getByTestId('your-review'));
    // No "Your review" heading on top of the name and date (FU1113-F).
    expect(mine.queryByText(/Your review/)).toBeNull();
    expect(mine.getByText('Sai')).toBeTruthy();
    expect(mine.getByText(/2026/)).toBeTruthy();
    expect(mine.queryAllByLabelText(/out of 10/)).toHaveLength(0);
    expect(mine.queryByTestId('review-helpful')).toBeNull();
    expect(mine.getByTestId('edit-review')).toBeTruthy();
  });

  it('draws your own score on your review, with Edit directly beneath it', async () => {
    const view = await renderWithProviders(
      <ReviewsPreview
        {...base}
        reviews={[]}
        viewer={{ name: 'Sai', avatarUri: null }}
        ownReview={{
          text: 'Mine.',
          hasSpoilers: false,
          updatedAt: '2026-10-02T10:00:00.000Z',
          helpfulCount: 0,
          score: 7.9,
        }}
      />,
    );
    const stack = within(
      within(view.getByTestId('your-review')).getByTestId('review-card-stack'),
    );
    expect(stack.getByLabelText('7.9 out of 10')).toBeTruthy();
    expect(stack.getByTestId('edit-review')).toBeTruthy();
  });

  /**
   * QA1114-REVIEWS §2: a public review on a title you have not ranked is visible to
   * everybody else, so it is shown to you too — score-less, with Edit — rather than
   * hidden behind *Rank to leave a review*.
   */
  it('shows your published review on a title you have not ranked, with no circle and Edit', async () => {
    const onWrite = jest.fn();
    const view = await renderWithProviders(
      <ReviewsPreview
        {...base}
        reviews={[]}
        onWrite={onWrite}
        ownReview={{
          text: 'Unranked but public.',
          hasSpoilers: false,
          updatedAt: null,
          helpfulCount: 0,
          score: null,
        }}
      />,
    );
    const mine = within(view.getByTestId('your-review'));
    expect(mine.getByText('Unranked but public.')).toBeTruthy();
    expect(mine.queryByTestId('review-card-score')).toBeNull();
    await fireEvent.press(mine.getByTestId('edit-review'));
    expect(onWrite).toHaveBeenCalled();
    expect(view.queryByRole('button', { name: 'Write a review' })).toBeNull();
  });

  it('says only yours exists when nobody else has written one', async () => {
    const view = await renderWithProviders(
      <ReviewsPreview
        {...base}
        reviews={[]}
        ownReview={{
          text: 'Mine.',
          hasSpoilers: false,
          updatedAt: null,
          helpfulCount: 0,
          score: null,
        }}
      />,
    );
    expect(view.getByTestId('reviews-preview-only-yours')).toBeTruthy();
    expect(view.queryByTestId('reviews-preview-empty')).toBeNull();
  });

  it('says the reviews could not load, with Try again, rather than "No reviews yet"', async () => {
    const onRetry = jest.fn();
    const view = await renderWithProviders(
      <ReviewsPreview {...base} reviews={[]} failed onRetry={onRetry} />,
    );
    expect(view.getByText('Reviews couldn’t load.')).toBeTruthy();
    expect(view.queryByTestId('reviews-preview-empty')).toBeNull();
    expect(view.queryByText('No reviews yet')).toBeNull();
    await fireEvent.press(view.getByRole('button', { name: 'Try loading reviews again' }));
    expect(onRetry).toHaveBeenCalled();
  });

  it('masks a spoiler, and says so to a screen reader without the words', async () => {
    const view = await renderWithProviders(
      <ReviewsPreview
        {...base}
        reviews={[
          review({ id: 'a', userId: 'other-1', text: 'He was dead all along.', hasSpoilers: true }),
        ]}
        maskedFor={() => true}
      />,
    );
    expect(view.queryByText(/dead all along/)).toBeNull();
    expect(view.getByTestId('review-preview-body').props.accessibilityLabel).toMatch(
      /Contains spoilers$/,
    );
  });
});

/**
 * **What a screen reader hears is what the screen shows** (B1225 WX2). Before the reader
 * opens a masked review its spoken summary says "Contains spoilers" and never the words;
 * once opened — here, or anywhere this reader opened those words — it reads the words.
 */
describe('the preview’s spoken summary of a masked review', () => {
  beforeEach(() => {
    setSpoilerRevealStorageForTests(null);
    forgetSpoilerReveals();
  });
  afterEach(() => {
    forgetSpoilerReveals();
    setSpoilerRevealStorageForTests(undefined);
  });

  it('never carries the words before the reveal, and reads them after it', async () => {
    const view = await renderWithProviders(
      <ReviewsPreview
        loading={false}
        maskedFor={() => true}
        viewerId={VIEWER}
        ownReview={null}
        onWrite={() => {}}
        onSeeAll={() => {}}
        noun="movie"
        reviews={[
          review({ id: 'a', userId: 'other-1', text: 'He was dead all along.', hasSpoilers: true }),
        ]}
      />,
    );
    const spoken = () => String(view.getByTestId('review-preview-body').props.accessibilityLabel);
    expect(spoken()).toMatch(/Contains spoilers$/);
    expect(spoken()).not.toMatch(/dead all along/);
    expect(view.queryByText(/dead all along/)).toBeNull();

    await fireEvent.press(view.getByLabelText('Contains spoilers for movie. Show the review.'));

    await waitFor(() => expect(view.getByText(/dead all along/)).toBeTruthy());
    expect(spoken()).toMatch(/He was dead all along[.]$/);
    expect(spoken()).not.toMatch(/Contains spoilers/);
  });
});

/**
 * **One invitation for every reader** (founder, 2026-11-22). _Write a review_ is what the
 * action says whether or not the reader has ranked the title — the title page routes an
 * unranked reader through the first ranking — and it takes the shared Edit glyph, never
 * Rank's star (design-system v3 A.2 #6). Both places it is drawn: the editorial sheet's
 * compose slot and the preview's empty state.
 */
describe('the write-review action', () => {
  const glyph = (name: keyof typeof Ionicons.glyphMap) =>
    String.fromCodePoint(Ionicons.glyphMap[name] as number);

  const editorial = () =>
    renderWithProviders(
      <TitleReviews
        reviews={[]}
        loading={false}
        sort="top_desc"
        onChangeSort={() => {}}
        onToggleHelpful={() => {}}
        maskedFor={() => false}
        onPressAuthor={() => {}}
        viewerHasReview={false}
        onWrite={() => {}}
        noun="film"
        viewerId={VIEWER}
        variant="editorial"
      />,
    );

  const preview = () =>
    renderWithProviders(
      <ReviewsPreview
        reviews={[]}
        loading={false}
        maskedFor={() => false}
        viewerId={VIEWER}
        ownReview={null}
        onWrite={() => {}}
        onSeeAll={() => {}}
        noun="movie"
      />,
    );

  it.each([
    ['the editorial sheet', editorial],
    ['the preview', preview],
  ])('is Write a review with the Edit glyph in %s, never Rank to leave a review', async (_, render) => {
    const view = await render();
    const action = view.getByTestId('write-review');

    expect(within(action).getByText('Write a review')).toBeTruthy();
    expect(within(action).getByText(glyph(EDIT_ICON_NAME))).toBeTruthy();
    expect(within(action).queryByText(glyph('star-outline'))).toBeNull();
    expect(view.queryByText('Rank to leave a review')).toBeNull();
  });

  it('draws the preview’s empty state in the founder’s words', async () => {
    const view = await preview();
    const empty = within(view.getByTestId('reviews-preview-empty'));
    expect(empty.getByText('No reviews yet')).toBeTruthy();
    expect(empty.getByText('Be the first to review this movie.')).toBeTruthy();
    expect(empty.getByRole('button', { name: 'Write a review' })).toBeTruthy();
  });
});

describe('a review for each watch (B403R)', () => {
  const marty = [
    review({ id: 'review-a', userId: 'author-m', name: 'Marty', score: 10, kind: 'title', watchNumber: 1, text: 'A: the ending', hasSpoilers: true }),
    review({ id: 'w2', userId: 'author-m', name: 'Marty', score: 9.1, kind: 'watch', watchNumber: 2, text: 'B: kinder second time' }),
  ];

  it('draws one author’s two reviews as two cards, each with its own score, and names the later watch', async () => {
    const view = await open({ reviews: marty });
    const cards = view.getAllByTestId('review-card');
    expect(cards).toHaveLength(2);
    const scores = view.getAllByTestId('review-card-score');
    expect(scores).toHaveLength(2);
    expect(view.getByText(/2nd watch/)).toBeTruthy();
    expect(view.queryAllByText(/1st watch/)).toHaveLength(0);
  });

  it('votes on each through its own kind', async () => {
    const onToggleHelpful = jest.fn();
    const view = await open({ reviews: marty, onToggleHelpful });
    const second = view.getAllByTestId('review-card').find((card) => within(card).queryByText('B: kinder second time'));
    await fireEvent.press(within(second!).getByRole('button', { name: /helpful/i }));
    expect(onToggleHelpful.mock.calls[0]![0]).toMatchObject({ id: 'w2', kind: 'watch' });
  });

  /**
   * **The editorial sheet with nothing drawn above** (BI3 review): the reader's published
   * title review and their own watch review are two public rows by one person, and both are
   * listed, in the order the server gave, with no "your review" card. Only a title review
   * drawn above (`ownReview`) is left out of the list, as in the preview.
   */
  const editorialSheet = (reviews: TitleReview[], ownReview: TitleReviewsProps['ownReview'] = null) =>
    renderWithProviders(
      <TitleReviews
        reviews={reviews}
        loading={false}
        sort="recent_desc"
        onChangeSort={() => {}}
        onToggleHelpful={() => {}}
        maskedFor={() => false}
        onPressAuthor={() => {}}
        viewerHasReview={false}
        onWrite={() => {}}
        noun="movie"
        viewerId={VIEWER}
        variant="editorial"
        ownReview={ownReview}
      />,
    );
  const mine = [
    review({ id: 'other-1', userId: 'author-x', text: 'Someone else first' }),
    review({ id: 't1', userId: VIEWER, name: 'Me', kind: 'title', watchNumber: 1, text: 'My title review' }),
    review({ id: 'w2', userId: VIEWER, name: 'Me', kind: 'watch', watchNumber: 2, text: 'My second watch' }),
  ];

  it('lists both of the reader’s public reviews in the editorial sheet when none is drawn above', async () => {
    const view = await editorialSheet(mine);
    if (HONEY_REVIEWS) {
      // P17: the latest of the two (a tie here, so the server's first) is pinned, and only it
      // leaves the list; the other viewing stays a review of its own.
      expect(within(view.getByTestId('your-review')).getByText('My title review')).toBeTruthy();
      const listed = view
        .getAllByTestId('review-card')
        .map((card) =>
          ['Someone else first', 'My title review', 'My second watch'].find((text) => within(card).queryByText(text)),
        );
      expect(listed).toEqual(['Someone else first', 'My second watch']);
      return;
    }
    expect(view.queryByTestId('your-review')).toBeNull();
    const texts = view
      .getAllByTestId('review-card')
      .map((card) =>
        ['Someone else first', 'My title review', 'My second watch'].find((text) => within(card).queryByText(text)),
      );
    // The server's order, unchanged: nothing is lifted or re-sorted here.
    expect(texts).toEqual(['Someone else first', 'My title review', 'My second watch']);
  });

  it('leaves the title review out of the editorial list only when it is drawn above', async () => {
    const view = await editorialSheet(mine, {
      text: 'My title review',
      hasSpoilers: false,
      score: 8.4,
      updatedAt: '2026-09-01T10:00:00.000Z',
      helpfulCount: 0,
    } as NonNullable<TitleReviewsProps['ownReview']>);
    expect(view.getByTestId('your-review')).toBeTruthy();
    expect(view.getAllByText('My title review')).toHaveLength(1);
    expect(view.getByText('My second watch')).toBeTruthy();
    expect(view.getByText('Someone else first')).toBeTruthy();
  });

  it('lists the reader’s own watch review with Edit, which opens that watch, not the title’s review', async () => {
    const onEditWatch = jest.fn();
    const onWrite = jest.fn();
    const own = review({ id: 'w9', userId: VIEWER, kind: 'watch', watchNumber: 2, text: 'Mine, second time' });
    const view = await open({ reviews: [own, review({ id: 'b' })], onEditWatch, onWrite });
    await fireEvent.press(view.getByLabelText('Edit your review'));
    expect(onEditWatch).toHaveBeenCalledWith(expect.objectContaining({ id: 'w9' }));
    expect(onWrite).not.toHaveBeenCalled();
  });
});

/**
 * **P17: the reviews preview and the full page, by who wrote what and who may read it**
 * (owner review). Up to two in the preview, nothing pinned there; the reader's latest public
 * review pinned in the full list only, and only that one left out of it; an identical row
 * once; one author's separate viewings separate; and a private note nowhere, because neither
 * read can carry one.
 */
(HONEY_REVIEWS ? describe : describe.skip)('reviews by viewing (P17, new layout)', () => {
  const at = (day: number) => `2026-09-${String(day).padStart(2, '0')}T10:00:00.000Z`;
  const full = (reviews: TitleReview[], ownReview: TitleReviewsProps['ownReview'] = null) =>
    renderWithProviders(
      <TitleReviews
        reviews={reviews}
        loading={false}
        sort="recent_desc"
        onChangeSort={() => {}}
        onToggleHelpful={() => {}}
        maskedFor={() => false}
        onPressAuthor={() => {}}
        viewerHasReview={Boolean(ownReview)}
        onWrite={() => {}}
        onEditWatch={() => {}}
        noun="movie"
        viewerId={VIEWER}
        variant="editorial"
        ownReview={ownReview}
      />,
    );
  const preview = (reviews: TitleReview[], ownReview: TitleReviewsProps['ownReview'] = null) =>
    renderWithProviders(
      <ReviewsPreview
        reviews={reviews}
        loading={false}
        maskedFor={() => false}
        viewerId={VIEWER}
        ownReview={ownReview}
        onWrite={() => {}}
        onSeeAll={() => {}}
        noun="movie"
      />,
    );
  const texts = (view: Awaited<ReturnType<typeof full>>, testID = 'review-card') =>
    view
      .queryAllByTestId(testID)
      .map((card) => {
        const node = within(card).queryAllByText(/^(Mine|Theirs|Old)/)[0];
        const children = ([] as unknown[]).concat(node?.props.children ?? []);
        return children.filter((child) => typeof child === 'string').join('') || undefined;
      });
  const mineTitle = review({ id: 't1', userId: VIEWER, name: 'Me', kind: 'title', watchNumber: 1, text: 'Mine, first watch', updatedAt: at(1) });
  const mineWatch = review({ id: 'w2', userId: VIEWER, name: 'Me', kind: 'watch', watchNumber: 2, text: 'Mine, second watch', updatedAt: at(5) });
  const theirs = (id: string, day: number, n: number) =>
    review({ id, userId: 'author-x', name: 'X', kind: 'watch', watchNumber: n, text: `Theirs, watch ${n}`, updatedAt: at(day) });

  it('two public of mine: the newer is pinned in full, the other listed; the preview pins neither', async () => {
    const rows = [theirs('x1', 3, 1), mineTitle, mineWatch];
    const page = await full(rows, { text: 'Mine, first watch', hasSpoilers: false, updatedAt: at(1), helpfulCount: 0, score: 8 });
    expect(page.getByTestId('your-latest-review-label')).toHaveTextContent('Your latest review');
    expect(within(page.getByTestId('your-review')).getByText('Mine, second watch')).toBeTruthy();
    expect(page.queryByTestId('your-title-review')).toBeNull();
    expect(texts(page)).toEqual(['Theirs, watch 1', 'Mine, first watch']);
    const top = await preview(rows, { text: 'Mine, first watch', hasSpoilers: false, updatedAt: at(1), helpfulCount: 0, score: 8 });
    expect(top.queryByTestId('your-review')).toBeNull();
    expect(texts(top, 'review-preview')).toEqual(['Theirs, watch 1', 'Mine, first watch']);
    expect(latestOwnReview(rows, VIEWER, null)).toBe(mineWatch);
  });

  it('one private and one public: only the public viewing is drawn, pinned, and the composer stays', async () => {
    // The private title note is not in either read: `ownReview` is null and no row carries it.
    const rows = [theirs('x1', 3, 1), mineWatch];
    const page = await full(rows);
    expect(within(page.getByTestId('your-review')).getByText('Mine, second watch')).toBeTruthy();
    expect(page.queryByText(/first watch/)).toBeNull();
    expect(page.getByLabelText(/Write a review/)).toBeTruthy();
    expect(texts(page)).toEqual(['Theirs, watch 1']);
  });

  it('two private: nothing of mine anywhere, nothing pinned, the copy is about everyone else', async () => {
    const rows = [theirs('x1', 3, 1)];
    const page = await full(rows);
    expect(page.queryByTestId('your-review')).toBeNull();
    expect(page.queryByTestId('your-latest-review-label')).toBeNull();
    expect(page.queryByText(/Mine/)).toBeNull();
    const top = await preview([]);
    expect(top.getByText('No reviews yet')).toBeTruthy();
  });

  it('an extra author with two viewings: two reviews, counted and listed separately', async () => {
    const rows = [theirs('x1', 2, 1), theirs('x2', 4, 2), mineWatch];
    expect(uniqueReviews(rows)).toHaveLength(3);
    const page = await full(rows);
    expect(texts(page)).toEqual(['Theirs, watch 1', 'Theirs, watch 2']);
    const top = await preview(rows);
    expect(texts(top, 'review-preview')).toEqual(['Theirs, watch 1', 'Theirs, watch 2']);
  });

  it('an identical row once: the same review twice in a read is drawn and counted once', async () => {
    const rows = [theirs('x1', 2, 1), theirs('x1', 2, 1), mineWatch];
    expect(uniqueReviews(rows)).toHaveLength(2);
    const page = await full(rows);
    expect(texts(page)).toEqual(['Theirs, watch 1']);
    const top = await preview(rows);
    expect(texts(top, 'review-preview')).toEqual(['Theirs, watch 1', 'Mine, second watch']);
  });

  it('an edit: the fresher title review wins the pin, and its stale row is not drawn again', async () => {
    const stale = { ...mineTitle, text: 'Old words', updatedAt: at(1) };
    const edited = { text: 'Mine, edited today', hasSpoilers: false, updatedAt: at(9), helpfulCount: 1, score: 9 };
    const page = await full([stale, mineWatch], edited);
    expect(within(page.getByTestId('your-review')).getByText('Mine, edited today')).toBeTruthy();
    expect(page.queryByText('Old words')).toBeNull();
    // The other viewing is still its own review, listed.
    expect(texts(page)).toEqual(['Mine, second watch']);
    expect(latestOwnReview([stale, mineWatch], VIEWER, edited)).toBe('title');
  });

  /**
   * **A list a beat behind** (P17 review): the helpful read has one distinct review and no row
   * for the reader's public title review, which is known from their own row. The preview
   * appends it after what is listed, never ahead, and the count includes it once.
   */
  describe('my public title review, unlisted', () => {
    const own = { text: 'Mine, title words', hasSpoilers: false, updatedAt: at(1), helpfulCount: 0, score: 8 };
    /** The preview's cards in the order drawn: listed rows and my own card alike. */
    const cards = (view: Awaited<ReturnType<typeof preview>>) =>
      view.queryAllByTestId(/^(review-preview|your-review)$/).map((card) => card.props.testID as string);

    it('follows a lone listed watch review (drawn once), never ahead of it', async () => {
      const rows = [mineWatch, { ...mineWatch }];
      const top = await preview(rows, own);
      expect(cards(top)).toEqual(['review-preview', 'your-review']);
      expect(texts(top, 'review-preview')).toEqual(['Mine, second watch']);
      expect(within(top.getByTestId('your-review')).getByText('Mine, title words')).toBeTruthy();
      expect(top.queryByTestId('reviews-preview-only-yours')).toBeNull();
      expect(knownReviewCount(rows, VIEWER, true)).toBe(2);
    });

    it('follows another author’s lone review the same way', async () => {
      const rows = [theirs('x1', 3, 1)];
      const top = await preview(rows, own);
      expect(cards(top)).toEqual(['review-preview', 'your-review']);
      expect(texts(top, 'review-preview')).toEqual(['Theirs, watch 1']);
      expect(knownReviewCount(rows, VIEWER, true)).toBe(2);
    });

    it('takes no card from two listed reviews: it waits for See all', async () => {
      const rows = [theirs('x1', 3, 1), theirs('x2', 4, 2)];
      const top = await preview(rows, own);
      expect(cards(top)).toEqual(['review-preview', 'review-preview']);
      expect(top.queryByText('Mine, title words')).toBeNull();
      // The full list draws it, so it is counted.
      expect(knownReviewCount(rows, VIEWER, true)).toBe(3);
    });

    it('is not drawn twice once the list carries its row', async () => {
      const rows = [mineTitle];
      const top = await preview(rows, { ...own, text: 'Mine, first watch' });
      expect(cards(top)).toEqual(['review-preview']);
      expect(top.getAllByText('Mine, first watch')).toHaveLength(1);
      expect(knownReviewCount(rows, VIEWER, true)).toBe(1);
    });

    it('stays alone with its quiet line when nothing is listed', async () => {
      const top = await preview([], own);
      expect(cards(top)).toEqual(['your-review']);
      expect(top.getByTestId('reviews-preview-only-yours')).toBeTruthy();
      expect(knownReviewCount([], VIEWER, true)).toBe(1);
    });

    it('a private title note adds nothing: no card, no count', async () => {
      // A private note is never `ownReview` and never a row.
      const rows = [theirs('x1', 3, 1)];
      const top = await preview(rows, null);
      expect(cards(top)).toEqual(['review-preview']);
      expect(top.queryByText(/Mine/)).toBeNull();
      expect(knownReviewCount(rows, VIEWER, false)).toBe(1);
    });

    it('in full, beside a pinned newer watch: both mine, and never “Yours is the only review”', async () => {
      const page = await full([mineWatch], own);
      expect(within(page.getByTestId('your-review')).getByText('Mine, second watch')).toBeTruthy();
      expect(within(page.getByTestId('your-title-review')).getByText('Mine, title words')).toBeTruthy();
      expect(page.queryByText(/Yours is the only review/)).toBeNull();
      expect(page.queryByText('No other reviews yet')).toBeNull();
      expect(texts(page)).toEqual([]);
    });

    it('in full, a single review of mine still says it is the only one', async () => {
      const page = await full([mineWatch]);
      expect(page.queryByTestId('your-title-review')).toBeNull();
      expect(page.getByText('No other reviews yet')).toBeTruthy();
      expect(page.getByText('Yours is the only review of this movie so far.')).toBeTruthy();
    });
  });
});

describe('direct editing from the title preview', () => {
  it.each(['title', 'watch'] as const)('edits only my %s and keeps body taps separate', async (kind) => {
    const mine = review({ id: 'mine', kind, userId: VIEWER, score: 8, text: 'My review' });
    const other = review({ id: 'other', kind, userId: 'another', score: 9 });
    const onWrite = jest.fn();
    const onEditWatch = jest.fn();
    const onSeeAll = jest.fn();
    const page = await renderWithProviders(
      <ReviewsPreview
        reviews={[mine, other]}
        loading={false}
        maskedFor={() => false}
        viewerId={VIEWER}
        ownReview={null}
        onWrite={onWrite}
        onEditWatch={onEditWatch}
        onSeeAll={onSeeAll}
        noun="movie"
      />,
    );
    const [ownCard, otherCard] = page.getAllByTestId('review-preview');
    expect(within(otherCard!).queryByLabelText('Edit your review')).toBeNull();
    const head = within(ownCard!).getByTestId('review-card-head');
    await fireEvent.press(within(head).getByLabelText('Edit your review'));
    expect(onSeeAll).not.toHaveBeenCalled();
    await fireEvent.press(within(ownCard!).getByTestId('review-preview-body'));
    expect(onSeeAll).toHaveBeenCalledTimes(1);
    expect(onWrite).toHaveBeenCalledTimes(kind === 'title' ? 1 : 0);
    expect(onEditWatch).toHaveBeenCalledTimes(kind === 'watch' ? 1 : 0);
    if (kind === 'watch') expect(onEditWatch).toHaveBeenCalledWith(mine);
  });
});
