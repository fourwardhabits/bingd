import { brand } from '@/ui/tokens/color';
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { StyleSheet, Text as RNText, type ViewStyle } from 'react-native';

import { PADDED_INSETS, SAFE_AREA_TEST_ID } from '@/test-utils/padded-safe-area';

import { AppearanceProvider } from '../appearance/AppearanceProvider';
import { resetAppearanceForTests, setAppearance } from '../appearance/preference';
import { contrastRatio } from '../tokens/contrast';
import { MASTHEAD, PALETTES } from '../tokens/palettes';
import { AppHeader } from './AppHeader';
import { HeaderBoundary } from './HeaderBoundary';
import { Screen } from './Screen';

/**
 * **The deep masthead** (§68, Suraj's U4 review, site v9; new layout only).
 *
 * The app header draws on cinema red in Light and in Dark, with the quiet warm-white E1 and
 * the existing controls in their on-dark colours; the top safe area takes the same colour
 * with light status-bar content; and nothing is drawn at the join (no hairline, no shade),
 * so the Feed's Wine shelf follows it flush. The minimal layout keeps its Paper header,
 * its padded safe area and its boundary.
 *
 * Fails on the header this replaces: it drew on the page's own surface (Paper in Light),
 * with Maroon accents, under a hairline and three bands of shade.
 */

let mockHoney = true;
jest.mock('../tokens/wine', () => {
  const actual = jest.requireActual('../tokens/wine');
  return Object.defineProperty({ ...actual }, 'HONEY', { get: () => mockHoney });
});
jest.mock('react-native-safe-area-context', () =>
  jest.requireActual('@/test-utils/padded-safe-area').paddedSafeAreaModule(),
);
let mockFocused = true;
jest.mock('expo-router', () => ({ useIsFocused: () => mockFocused }));
jest.mock('expo-status-bar', () => {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    StatusBar: ({ style }: { style: string }) => (
      <View testID={`status-bar-${style}`} accessibilityElementsHidden />
    ),
  };
});

const HIDDEN = { includeHiddenElements: true } as const;
const flat = (node: { props: { style?: unknown } }) =>
  StyleSheet.flatten(node.props.style as ViewStyle) as ViewStyle;

const siblingsOf = (id: string) =>
  screen
    .getByTestId(id)
    .parent!.children.map((child) =>
      typeof child === 'string' ? child : (child.props as { testID?: string }).testID,
    );

const tab = (count = 3) => (
  <AppearanceProvider>
    <Screen masthead>
      <AppHeader notifications={{ count, onPress: jest.fn() }} />
      <HeaderBoundary />
      <RNText testID="first-content">Trending now</RNText>
    </Screen>
  </AppearanceProvider>
);

beforeEach(() => {
  mockHoney = true;
  mockFocused = true;
  resetAppearanceForTests({ hydrated: true, preference: 'light', offered: true });
});

describe.each(['light', 'dark'] as const)('the masthead in %s', (scheme) => {
  beforeEach(() =>
    resetAppearanceForTests({ hydrated: true, preference: scheme, offered: true }),
  );

  it('centres the reduced E1 artwork on maroon with legible actions', async () => {
    await render(tab());
    expect(flat(screen.getByTestId('app-header')).backgroundColor).toBe(MASTHEAD);
    expect(MASTHEAD).toBe(brand.maroon);
    const logo = screen.getByTestId('app-header-lockup');
    expect(flat(logo)).toMatchObject({ width: 103, height: 24.6 });
    expect(screen.getByLabelText('bingd.')).toBeTruthy();
    expect(screen.queryByText(/^bingd/)).toBeNull();
    const accent = PALETTES.mastheadLight;
    // A stored dark preference must not change the active design.
    expect(accent.semantic.action).toBe(
      PALETTES.mastheadLight.text.primary,
    );
    expect(contrastRatio(accent.semantic.action, MASTHEAD)).toBeGreaterThanOrEqual(4.5);
    const count = screen.getByText('3');
    expect((flat(count) as { color?: string }).color).toBe(accent.semantic.action);
    expect(contrastRatio(accent.text.secondary, MASTHEAD)).toBeGreaterThanOrEqual(4.5);
  });

  it('carries the masthead under the status bar, with light content, and joins flush', async () => {
    await render(tab());
    const cap = screen.getByTestId('masthead-cap');
    expect(flat(cap).height).toBe(PADDED_INSETS.top);
    expect(flat(cap).backgroundColor).toBe(MASTHEAD);
    // The cap's own status bar, beside it (the provider draws the page's, behind it).
    expect(siblingsOf('masthead-cap')).toEqual(['status-bar-light', 'masthead-cap']);
    // The cap takes the top inset; the safe area pads only the other edges.
    const safe = flat(screen.getByTestId(SAFE_AREA_TEST_ID));
    expect(safe.paddingTop ?? 0).toBe(0);
    expect(safe.paddingLeft).toBe(PADDED_INSETS.left);
    // Nothing between the header and what follows it: no hairline, no shade.
    expect(screen.queryByTestId('header-boundary', HIDDEN)).toBeNull();
    expect(siblingsOf('app-header')).toEqual(['app-header', 'first-content']);
  });
});

describe('the masthead', () => {
  it('keeps the bell, its count and its press, and stays one header across a mode change', async () => {
    const onPress = jest.fn();
    await render(
      <AppearanceProvider>
        <Screen masthead>
          <AppHeader notifications={{ count: 12, onPress }} />
        </Screen>
      </AppearanceProvider>,
    );
    const header = screen.getByTestId('app-header');
    await fireEvent.press(within(header).getByRole('button', { name: /notifications/i }));
    expect(onPress).toHaveBeenCalledTimes(1);
    expect(screen.getByText('9+')).toBeTruthy();
    await act(async () => {
      await setAppearance('dark');
    });
    expect(screen.getByTestId('app-header')).toBe(header);
    expect(flat(header).backgroundColor).toBe(MASTHEAD);
  });

  it('leaves the status bar to a screen on top once this one is not showing', async () => {
    mockFocused = false;
    await render(tab());
    expect(siblingsOf('masthead-cap')).toEqual(['masthead-cap']);
  });

  it('is not drawn by the minimal layout, which keeps Paper, its padded top and its boundary', async () => {
    mockHoney = false;
    await render(tab());
    expect(flat(screen.getByTestId('app-header')).backgroundColor).toBeUndefined();
    expect(screen.queryByTestId('masthead-cap')).toBeNull();
    expect(flat(screen.getByTestId(SAFE_AREA_TEST_ID)).paddingTop).toBe(PADDED_INSETS.top);
    expect(screen.getByTestId('brand-mark-classic', HIDDEN)).toBeTruthy();
    expect(siblingsOf('app-header')).toEqual([
      'app-header',
      'header-boundary',
      'first-content',
    ]);
  });

  it('pads the top as before on a screen that is not under the masthead', async () => {
    await render(
      <AppearanceProvider>
        <Screen>
          <AppHeader />
        </Screen>
      </AppearanceProvider>,
    );
    expect(screen.queryByTestId('masthead-cap')).toBeNull();
    expect(flat(screen.getByTestId(SAFE_AREA_TEST_ID)).paddingTop).toBe(PADDED_INSETS.top);
  });
});
