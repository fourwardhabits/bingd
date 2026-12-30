import { act, render, screen } from '@testing-library/react-native';
import { Appearance, StyleSheet, View } from 'react-native';

import { PALETTES } from '../tokens/palettes';
import { createThemedStyles } from '../tokens/theme';

import { AppearanceProvider } from './AppearanceProvider';
import { resetAppearanceForTests, setAppearance } from './preference';

/**
 * The minimal layout (`EXPO_PUBLIC_BINGD_HONEY` unset) is the recovery presentation: Paper,
 * native chrome locked to Light, and no preference moves it (§65.3, Preserve.md Recovery).
 */
// Pinned, so the check holds whichever layout the run's environment selects.
jest.mock('../tokens/wine', () => ({ ...jest.requireActual('../tokens/wine'), HONEY: false }));

const useStyles = createThemedStyles((theme) => ({ page: { backgroundColor: theme.surface.base } }));

function Page() {
  const styles = useStyles();
  return <View testID="page" style={styles.page} />;
}

beforeEach(() => resetAppearanceForTests({ preference: 'dark' }));

it('stays Paper, and Light natively, whatever was chosen', async () => {
  const set = jest.spyOn(Appearance, 'setColorScheme');
  await render(
    <AppearanceProvider>
      <Page />
    </AppearanceProvider>,
  );
  expect(StyleSheet.flatten(screen.getByTestId('page').props.style).backgroundColor).toBe(
    PALETTES.paper.surface.base,
  );
  await act(async () => {
    await setAppearance('system');
  });
  expect(StyleSheet.flatten(screen.getByTestId('page').props.style).backgroundColor).toBe(
    PALETTES.paper.surface.base,
  );
  expect(set).toHaveBeenLastCalledWith('light');
  set.mockRestore();
});
