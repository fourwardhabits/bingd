import { act, render, screen } from '@testing-library/react-native';
import { useEffect, useState } from 'react';
import { Appearance, StyleSheet, TextInput, View } from 'react-native';

import { Sheet } from '../components/Sheet';
import { Text } from '../components/Text';
import { PALETTES } from '../tokens/palettes';
import {
  createThemedStyles,
  INITIAL_THEME,
  theme as moduleTheme,
  ThemeContext,
  themeNamed,
} from '../tokens/theme';

import { AppearanceProvider } from './AppearanceProvider';
import { resetAppearanceForTests, setAppearance } from './preference';

// A refreshed launch always starts Light, independent of stored or device choices.
jest.mock('../tokens/wine', () => ({ ...jest.requireActual('../tokens/wine'), HONEY: true }));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 47, bottom: 34, left: 0, right: 0 }),
  initialWindowMetrics: undefined,
}));

/**
 * "Change a single test colour": the Dark sheet role is replaced by a sentinel nobody else
 * uses, so a surface that shows it is reading the role live, and one still showing the old
 * value is reading a copy taken at import.
 */
const SENTINEL = 'rgb(10, 11, 12)';
jest.mock('../tokens/palettes', () => {
  const actual = jest.requireActual('../tokens/palettes');
  const dark = { ...actual.PALETTES.dark, role: { ...actual.PALETTES.dark.role, sheet: 'rgb(10, 11, 12)' } };
  return { ...actual, dark, PALETTES: { ...actual.PALETTES, dark } };
});

const useStyles = createThemedStyles((theme) => ({
  page: { flex: 1, backgroundColor: theme.surface.base },
}));

let mounts = 0;

function Page() {
  const styles = useStyles();
  const [draft, setDraft] = useState('');
  useEffect(() => {
    mounts += 1;
  }, []);
  return (
    <View testID="page" style={styles.page}>
      <Text testID="title">Title</Text>
      <TextInput testID="draft" value={draft} onChangeText={setDraft} />
      <Sheet visible onClose={() => {}} label="Ranking">
        <Text testID="in-sheet">Which do you prefer?</Text>
      </Sheet>
    </View>
  );
}

// The open modal hides the page from accessibility queries, which is correct; the page is
// still drawn behind it, and that is what is being checked.
const byId = (id: string) => screen.getByTestId(id, { includeHiddenElements: true });
const colourOf = (id: string, key: 'color' | 'backgroundColor') =>
  StyleSheet.flatten(byId(id).props.style)[key];

afterEach(() => {
  jest.restoreAllMocks();
});

beforeEach(() => {
  mounts = 0;
  resetAppearanceForTests({ preference: 'light' });
});

it('keeps the page, text, open sheet and draft stable if the legacy preference changes', async () => {
  await render(
    <AppearanceProvider>
      <Page />
    </AppearanceProvider>,
  );
  await act(async () => {
    byId('draft').props.onChangeText('half a review');
  });

  expect(colourOf('page', 'backgroundColor')).toBe(PALETTES.light.surface.base);
  expect(colourOf('title', 'color')).toBe(PALETTES.light.text.primary);
  expect(colourOf('sheet-body', 'backgroundColor')).toBe(PALETTES.light.role.sheet);

  await act(async () => {
    await setAppearance('dark');
  });

  expect(colourOf('page', 'backgroundColor')).toBe(PALETTES.light.surface.base);
  expect(colourOf('title', 'color')).toBe(PALETTES.light.text.primary);
  expect(colourOf('in-sheet', 'color')).toBe(PALETTES.light.text.primary);
  expect(colourOf('sheet-body', 'backgroundColor')).toBe(PALETTES.light.role.sheet);
  expect(moduleTheme.name).toBe('light');
  expect(byId('draft').props.value).toBe('half a review');
  expect(mounts).toBe(1);
});

it('honours local surface tokens inside a fixed light page without changing the app', async () => {
  const local = (name: 'light' | 'dark') => (
    <AppearanceProvider>
      <ThemeContext.Provider value={themeNamed(name)}>
        <Page />
      </ThemeContext.Provider>
    </AppearanceProvider>
  );
  const view = await render(local('light'));
  await act(async () => {
    byId('draft').props.onChangeText('half a review');
  });
  await view.rerender(local('dark'));
  expect(colourOf('page', 'backgroundColor')).toBe(PALETTES.dark.surface.base);
  expect(colourOf('title', 'color')).toBe(PALETTES.dark.text.primary);
  expect(colourOf('in-sheet', 'color')).toBe(PALETTES.dark.text.primary);
  // The sentinel: the open sheet reads its role live.
  expect(colourOf('sheet-body', 'backgroundColor')).toBe(SENTINEL);
  // Nothing remounted: the same draft, one mount.
  expect(byId('draft').props.value).toBe('half a review');
  expect(mounts).toBe(1);
  expect(moduleTheme.surface.base).toBe(PALETTES.light.surface.base);
});

it('keeps ratings and warnings out of the appearance', () => {
  expect(PALETTES.dark.bucket).toEqual(PALETTES.light.bucket);
  expect(PALETTES.dark.bucketInk).toEqual(PALETTES.light.bucketInk);
  expect(PALETTES.dark.tier).toEqual(PALETTES.light.tier);
  expect(PALETTES.dark.semantic.emphasis).toBe(PALETTES.light.semantic.emphasis);
});

it('keeps native chrome light through legacy preference changes', async () => {
  const set = jest.spyOn(Appearance, 'setColorScheme');
  await render(
    <AppearanceProvider>
      <View />
    </AppearanceProvider>,
  );
  expect(set).toHaveBeenLastCalledWith('light');
  await act(async () => {
    await setAppearance('dark');
  });
  expect(set).toHaveBeenLastCalledWith('light');
  await act(async () => {
    await setAppearance('system');
  });
  expect(set).toHaveBeenCalledTimes(1);
  set.mockRestore();
});

it.each([null, 'light', 'dark', 'system'] as const)(
  'uses the standard light layout at startup with a stored %s preference',
  async (preference) => {
    expect(INITIAL_THEME.name).toBe('light');
    resetAppearanceForTests({ preference });
    const native = jest.spyOn(Appearance, 'setColorScheme');
    await render(<AppearanceProvider><Page /></AppearanceProvider>);
    expect(colourOf('page', 'backgroundColor')).toBe(PALETTES.light.surface.base);
    expect(moduleTheme.name).toBe('light');
    expect(native).toHaveBeenLastCalledWith('light');
    native.mockRestore();
  },
);
