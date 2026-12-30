import { Ionicons } from '@expo/vector-icons';
import { act } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { renderWithProviders } from '@/test-utils/render';
import { ThemeContext, themeNamed } from '@/ui/tokens';
import { contrastRatio, parseHex } from '@/ui/tokens/contrast';

import { TITLE_ACTION_PRESSED_OPACITY, TitleActions } from './TitleActions';
import { dark as garnetPalette } from '@/ui/tokens/palettes';

/**
 * **A pressed title action stays readable, with no artwork accent** (C17 evidence).
 *
 * The press dims the whole control, so label and fill blend toward the page together. At
 * 0.7 that took Light Rank to 3.60:1, Light Log rewatch to 4.04 and Dark Log rewatch to
 * 4.42. These are the fallback colours a title page draws on first render, with no hero,
 * with accents off, or over grey art. Both title layouts mount this one cluster (one
 * `actions` element in app/title/[id].tsx), so its press is theirs. Each control is held
 * down through its real responder events, and the colours are read from what it draws.
 */

// Exercise the dormant Dark tokens separately from the fixed Light app.
let palette = themeNamed('light');
let mockHoney = true;
jest.mock('@/ui/tokens/wine', () => {
  const actual = jest.requireActual('@/ui/tokens/wine');
  return Object.defineProperty({ ...actual }, 'HONEY', { get: () => mockHoney });
});
jest.mock('@/lib/prefs', () => ({
  readPref: jest.fn(async () => null),
  writePref: jest.fn(async () => {}),
}));

type Host = { props: Record<string, unknown> & { style?: unknown } };
const flat = (node: Host) =>
  (StyleSheet.flatten(node.props.style as never) ?? {}) as Record<string, unknown>;

const TOUCH = {
  nativeEvent: {
    timestamp: 0,
    pageX: 0,
    pageY: 0,
    locationX: 0,
    locationY: 0,
    identifier: 1,
    touches: [],
    changedTouches: [],
  },
  persist() {},
  currentTarget: { measure() {} },
};
/** Holds the control down: the same responder events a finger sends. */
const hold = async (node: Host) => {
  await act(async () => {
    (node.props.onResponderGrant as (event: unknown) => void)(TOUCH);
  });
};

const channel = (n: number) => Math.round(n).toString(16).padStart(2, '0');
/** A colour drawn at `alpha` over `ground`: what a whole-group opacity does to it. */
const over = (colour: string, ground: string, alpha: number) => {
  const top = parseHex(colour);
  const under = parseHex(ground);
  const mix = (a: number, b: number) => channel(a * alpha + b * (1 - alpha));
  return `#${mix(top.r, under.r)}${mix(top.g, under.g)}${mix(top.b, under.b)}`;
};
const glyph = (name: keyof typeof Ionicons.glyphMap) =>
  String.fromCodePoint(Ionicons.glyphMap[name] as number);

const cluster = (
  rank: { ranked: boolean; compact?: boolean; label?: string },
  saved = false,
) => (
  <ThemeContext.Provider value={palette}>
    <TitleActions
      rank={{ ...rank, accessibilityLabel: rank.label ?? 'Rank Inception', onPress: jest.fn() }}
      save={{ selected: saved, accessibilityLabel: 'Save', onPress: jest.fn() }}
      recommend={{ accessibilityLabel: 'Recommend', onPress: jest.fn() }}
      more={{ accessibilityLabel: 'More options', onPress: jest.fn() }}
    />
  </ThemeContext.Provider>
);

const LABELLED = [
  ['Rank', { ranked: false }, 'title-action-rank', 'star-outline'],
  [
    'Log rewatch',
    { ranked: true, label: 'Log rewatch' },
    'title-action-ranked',
    'checkmark-circle',
  ],
  [
    'compact Log rewatch',
    { ranked: true, compact: true, label: 'Log rewatch' },
    'title-action-ranked',
    'checkmark-circle',
  ],
] as const;

beforeEach(() => {
  mockHoney = true;
});

describe.each(['light', 'dark'] as const)('%s, no artwork accent', (scheme) => {
  const theme = themeNamed(scheme);
  const ground = theme.surface.base;
  beforeEach(() => { palette = theme; });

  it.each(LABELLED)(
    '%s held down: label on fill stays at 4.5:1 or more',
    async (_n, rank, id, icon) => {
      const view = await renderWithProviders(cluster(rank));
      await hold(view.getByTestId(id) as never);
      const control = view.getByTestId(id) as unknown as Host;
      expect(flat(control).opacity).toBe(TITLE_ACTION_PRESSED_OPACITY);
      const fill = flat(control).backgroundColor as string;
      const label = flat(view.getByTestId('title-action-rank-label') as never).color as string;
      // The palette's own pair, drawn in this appearance.
      expect([label, fill]).toEqual(
        rank.ranked
          ? [theme.semantic.action, theme.surface.raised]
          : [theme.semantic.actionText, theme.semantic.action],
      );
      const mark = flat(view.getByText(glyph(icon)) as never).color as string;
      const pressed = (colour: string) => over(colour, ground, TITLE_ACTION_PRESSED_OPACITY);
      expect(contrastRatio(pressed(label), pressed(fill))).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(pressed(mark), pressed(fill))).toBeGreaterThanOrEqual(3);
      // Not tuned to the threshold.
      expect(contrastRatio(pressed(label), pressed(fill))).toBeGreaterThan(5.5);
    },
  );

  it.each([
    ['the bookmark', false, 'bookmark-outline'],
    ['the held bookmark', true, 'bookmark'],
    ['the ⋯', false, 'ellipsis-horizontal'],
  ] as const)(
    '%s held down: the glyph stays at 3:1 or more on the page',
    async (_n, saved, icon) => {
      const view = await renderWithProviders(cluster({ ranked: false }, saved));
      const id = icon === 'ellipsis-horizontal' ? 'title-action-more' : 'title-action-save';
      await hold(view.getByTestId(id) as never);
      expect(flat(view.getByTestId(id) as never).opacity).toBe(TITLE_ACTION_PRESSED_OPACITY);
      const mark = flat(view.getByText(glyph(icon)) as never).color as string;
      expect(
        contrastRatio(over(mark, ground, TITLE_ACTION_PRESSED_OPACITY), ground),
      ).toBeGreaterThanOrEqual(3);
    },
  );
});

describe('the reported failures at 0.7', () => {
  it('reproduces Light Rank 3.60, Light Log rewatch 4.04 and Dark Log rewatch 4.42', () => {
    const light = themeNamed('light');
    // The Dark measured in C17 was Garnet; §68 makes Wine the Dark again, and Garnet stays
    // the reversible palette this reproduction names.
    const dark = garnetPalette;
    const at = (fg: string, fill: string, ground: string, alpha: number) =>
      contrastRatio(over(fg, ground, alpha), over(fill, ground, alpha));
    const L = light.surface.base;
    const D = dark.surface.base;
    const cases = [
      [light.semantic.actionText, light.semantic.action, L],
      [light.semantic.action, light.surface.raised, L],
      [dark.semantic.action, dark.surface.raised, D],
    ] as const;
    expect(cases.map(([fg, fill, g]) => Number(at(fg, fill, g, 0.7).toFixed(2)))).toEqual([
      3.6, 4.04, 4.42,
    ]);
    for (const [fg, fill, g] of cases)
      expect(at(fg, fill, g, TITLE_ACTION_PRESSED_OPACITY)).toBeGreaterThan(5.5);
  });
});

describe('the minimal layout', () => {
  it('keeps its own press, unchanged', async () => {
    mockHoney = false;
    palette = themeNamed('paper');
    const view = await renderWithProviders(cluster({ ranked: false }));
    await hold(view.getByTestId('title-action-rank') as never);
    expect(flat(view.getByTestId('title-action-rank') as never).opacity).toBe(0.7);
    await hold(view.getByTestId('title-action-save') as never);
    expect(flat(view.getByTestId('title-action-save') as never).opacity).toBe(0.7);
  });
});
