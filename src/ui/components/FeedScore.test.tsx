import { render } from '@testing-library/react-native';

import { theme } from '../tokens';
import { HONEY } from '../tokens/wine';
import { FeedScore } from './FeedScore';
import { displayScore } from './Text';

it.each([8.6, 9.2, 10])('keeps %s readable with one round decimal and one spoken number', async (score) => {
  const value = score.toFixed(1);
  const view = await render(<FeedScore score={score} />);
  const label = view.getByLabelText(value + ' out of 10');
  expect(label).toHaveTextContent(value);
  expect(view.getByText(value, { includeHiddenElements: true })).toHaveStyle({
    fontFamily: theme.typography.scoreDisplay.fontFamily,
    color: theme.role.scoreText,
  });
  expect(displayScore(value)).toBe(value);
  // P17: Lilita One in the new layout, Inter in the minimal one.
  expect(theme.typography.scoreDisplay.fontFamily).toBe(HONEY ? 'LilitaOne_400Regular' : 'Inter_600SemiBold');
});

it('adds no decimal to an empty readout', () => {
  expect(displayScore('—')).toBe('—');
});
