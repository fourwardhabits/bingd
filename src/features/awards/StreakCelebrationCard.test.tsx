import { StyleSheet } from 'react-native';
import { renderWithProviders } from '@/test-utils/render';
import { StreakCelebrationCard } from './StreakCelebrationCard';

it('leaves space for the native emoji and preserves the spoken streak', async () => {
  const view = await renderWithProviders(<StreakCelebrationCard weeks={11} />);
  const flame = view.getByTestId('streak-flame', { includeHiddenElements: true });
  const style = StyleSheet.flatten(flame.props.style);
  expect(style.lineHeight).toBeUndefined();
  expect(style.height).toBeUndefined();
  expect(style.includeFontPadding).toBe(true);
  expect(style.paddingVertical).toBeGreaterThan(0);
  expect(view.getByLabelText('A 11 week streak. You ranked something this week.')).toBeTruthy();
});
