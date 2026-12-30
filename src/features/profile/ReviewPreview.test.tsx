import { fireEvent, within } from '@testing-library/react-native';
import { Text } from 'react-native';
import { renderWithProviders } from '@/test-utils/render';
import { ReviewPreview } from './ReviewPreview';
import type { ProfileNote } from './use-public-profile';

it.each([0, 5, 6, 51])(
  'shows five or fewer reviews from %i and keeps different watches of a title distinct',
  async (count) => {
    const entries: ProfileNote[] = Array.from({ length: count }, (_, i) => ({
      id: String(i),
      mediaItemId: 'same-film',
      title: 'Film',
      seriesTitle: null,
      kind: 'movie',
      posterPath: null,
      note: 'Review ' + (i + 1),
      watchNumber: count - i,
      updatedAt: null,
      hasSpoilers: false,
    }));
    const view = await renderWithProviders(
      <ReviewPreview entries={entries}>
        {(item) => <Text key={item.id}>{item.note}</Text>}
      </ReviewPreview>,
    );
    expect(view.queryAllByText(/^Review [0-9]+/)).toHaveLength(Math.min(count, 5));
    if (count <= 5) {
      expect(view.queryByText('See all')).toBeNull();
      return;
    }
    await fireEvent.press(view.getByText('See all'));
    const list = view.getByTestId('all-reviews');
    expect(view.getByLabelText(count + ' reviews')).toBeTruthy();
    expect(within(list).getByText('Review 6')).toBeTruthy();
    await fireEvent.press(view.getByLabelText('Back to profile'));
    expect(view.queryByText('Review 6')).toBeNull();
  },
);
