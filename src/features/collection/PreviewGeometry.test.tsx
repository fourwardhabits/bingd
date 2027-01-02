import { fireEvent, screen, render } from '@testing-library/react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import { PixelRatio, StyleSheet } from 'react-native';
import { HONEY } from '@/ui/tokens/wine';
import { TitleRowActions } from './TitleRowActions';
import { LogPageHead } from './LogPageHead';
import { ScoreBadge } from '@/ui/components';

const check = HONEY ? it : it.skip;
afterEach(() => {
  jest.restoreAllMocks();
});

check.each([1, 1.3])(
  'keeps 10.0 inside the search and feed rectangles at %sx',
  async (scale) => {
    jest.spyOn(PixelRatio, 'getFontScale').mockReturnValue(scale);
    for (const size of ['sm', 'md'] as const) {
      const view = await render(<ScoreBadge size={size} score={10} />);
      const frame = StyleSheet.flatten(view.getByLabelText('10.0 out of 10').props.style);
      const font = StyleSheet.flatten(view.getByText('10.0').props.style).fontSize;
      expect(frame.borderRadius).toBe(10);
      expect(frame.width).toBeGreaterThan(font * 1.94 + 6);
      expect(font).toBeGreaterThanOrEqual(20);
      if (size === 'sm' && scale === 1) expect(frame.width).toBe(54);
      await view.unmount();
    }
  },
);

check('keeps both actions separate with the tighter gap', async () => {
  const log = jest.fn(),
    save = jest.fn();
  await render(
    <TitleRowActions
      name="Heat"
      kind="movie"
      score={null}
      saved={false}
      onRank={log}
      onToggleWatchlist={save}
    />,
  );
  expect(screen.getByTestId('title-row-actions-unranked')).toHaveStyle({ gap: 4 });
  await fireEvent.press(screen.getByLabelText('Log Heat'));
  expect(save).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByLabelText('Add Heat to Watchlist'));
  expect(log).toHaveBeenCalledTimes(1);
  expect(save).toHaveBeenCalledTimes(1);
});

check('keeps the poster and title anchored with and without a ranking label', async () => {
  const props = {
    heading: 'Heat',
    posterTitle: 'Heat',
    posterUri: null,
    backdropUri: 'still',
    meta: '1995',
    onClose: jest.fn(),
  };
  const page = (label?: string) => (
    <SafeAreaInsetsContext.Provider value={{ top: 47, left: 0, right: 0, bottom: 34 }}>
      <LogPageHead {...props} label={label} />
    </SafeAreaInsetsContext.Provider>
  );
  const view = await render(page());
  for (const label of [undefined, 'Ranked']) {
    await view.rerender(page(label));
    expect(screen.getByRole('header', { name: label ?? 'Heat' })).toBeTruthy();
    const head = screen.getByTestId('log-artwork-head');
    expect(head).toHaveStyle({ flexGrow: 1 });
    expect(screen.getByTestId('log-art-frame')).toHaveStyle({ flexGrow: 1, minHeight: 231, paddingTop: 47 });
    expect(
      StyleSheet.flatten(screen.getByTestId('log-art-frame').props.style).height,
    ).toBeUndefined();
    expect(screen.getByTestId('log-heading')).toHaveStyle({ fontSize: 34, lineHeight: 45 });
  }
});
