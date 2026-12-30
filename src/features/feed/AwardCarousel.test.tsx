import { fireEvent, screen, within } from '@testing-library/react-native';
import { renderWithProviders } from '@/test-utils/render';
import { AwardCarousel } from './AwardCarousel';
import type { FeedItem } from './use-feed';
import { awardAnnouncement } from '../awards/announcement';
import { badgeFor } from '../awards/badges';
import { album } from '../awards/v2/model';
import { HONEY } from '@/ui/tokens/wine';
const check = HONEY ? it : it.skip;
check(
  'scrolls only the illustrations under one fixed feed headline and one action row',
  async () => {
    const items = ['quick-flick', 'animated-comedy', 'reels-2000'].map(
      (key) =>
        ({
          id: key,
          actorId: 'owner',
          actorName: 'Robin',
          award: { key, tierKey: 'bronze', ...awardAnnouncement({ key, tierKey: 'bronze' }) },
        }) as FeedItem,
    );
    const press = jest.fn();
    const like = jest.fn();
    const comment = jest.fn();
    await renderWithProviders(
      <AwardCarousel
        items={items}
        timeLabel="12h ago"
        onPressAward={press}
        reaction={{ count: 0, onPress: like }}
        onPressComments={comment}
      />,
    );
    const rail = screen.getByTestId('award-carousel');
    expect(rail.props.horizontal).toBe(true);
    expect(rail.props.decelerationRate).toBe('fast');
    expect(screen.getByTestId('feed-card-headline')).toHaveTextContent(
      'Robin earned the Short Break Bronze Award +\u00a02\u00a0more',
    );
    await fireEvent.press(screen.getByTestId('feed-card-tail-link'));
    const batch = screen.getByTestId('award-batch-scroll');
    expect(press).not.toHaveBeenCalled();
    expect(within(batch).getAllByText(/Bronze$/)).toHaveLength(items.length);
    for (const item of items) {
      expect(within(batch).getByText(item.award!.title)).toBeTruthy();
      expect(within(batch).getByText(item.award!.achievement!)).toBeTruthy();
    }
    await fireEvent.press(within(batch).getByText(items[1]!.award!.title));
    expect(press).toHaveBeenCalledWith(items[1]);
    expect(screen.queryByTestId('award-batch-scroll')).toBeNull();
    await fireEvent.press(screen.getByTestId('feed-card-tail-link'));
    await fireEvent.press(screen.getByTestId('sheet-done'));
    expect(screen.queryByTestId('award-batch-scroll')).toBeNull();
    expect(screen.getByText('12h ago')).toBeTruthy();
    expect(within(rail).queryByTestId('feed-card-headline')).toBeNull();
    expect(within(rail).queryByTestId('feed-card-social')).toBeNull();
    expect(within(rail).getAllByRole('button')).toHaveLength(3);
    for (const item of items) {
      await fireEvent.press(within(rail).getByLabelText(item.award!.title));
      expect(press).toHaveBeenLastCalledWith(item);
    }
    await fireEvent.press(screen.getByTestId('feed-card-like'));
    await fireEvent.press(screen.getByTestId('feed-card-comment'));
    expect(like).toHaveBeenCalledTimes(1);
    expect(comment).toHaveBeenCalledTimes(1);
  },
);
check('has specific artwork for all earned tiers', () => {
  for (const a of album)
    for (const key of a.tierKeys)
      expect([a.key, key, badgeFor(a.key, key).kind]).not.toEqual([a.key, key, 'emoji']);
});

check('uses the standard + 1 more label for two awards', async () => {
  const items = ['quick-flick', 'animated-comedy'].map(
    (key) =>
      ({
        id: key,
        actorName: 'Robin',
        award: { key, tierKey: 'bronze', ...awardAnnouncement({ key, tierKey: 'bronze' }) },
      }) as FeedItem,
  );
  await renderWithProviders(
    <AwardCarousel
      items={items}
      reaction={{ count: 0, onPress: jest.fn() }}
      timeLabel="now"
      onPressAward={jest.fn()}
    />,
  );
  expect(screen.getByTestId('feed-card-headline')).toHaveTextContent('Robin earned the Short Break Bronze Award +\u00a01\u00a0more');
});
