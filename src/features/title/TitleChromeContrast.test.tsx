import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { render } from '@testing-library/react-native';
import { Animated, StyleSheet } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { brand } from '@/ui/tokens/color';
import { contrastRatio } from '@/ui/tokens/contrast';
import { themeNamed, type Theme } from '@/ui/tokens/theme';

import { ARTWORK_CHROME, ArtworkChromeGlyph, TitleTopBar } from './TitleTopBar';

/**
 * **The title page's chrome on artwork reads at 3:1 or better** (C15, new layout): on white
 * and on black art, at every point of the scroll, pressed or not, in Light and Dark, under
 * the top scrims of both title treatments (`TitleHero` and `ImmersiveHero`).
 *
 * Contrast is measured the way the screen composites it: the artwork, the hero's top scrim
 * at the glyph, the header ground arriving at `progress`, the control's own disc, and the
 * glyph — glyph against the same stack without it.
 */

let mockHoney = true;
jest.mock('@/ui/tokens/wine', () => {
  const actual = jest.requireActual('@/ui/tokens/wine');
  return Object.defineProperty({ ...actual }, 'HONEY', { get: () => mockHoney });
});

type RGB = [number, number, number];
const hex = (h: string): RGB => {
  const c = h.replace('#', '');
  return [0, 2, 4].map((i) => parseInt(c.slice(i, i + 2), 16)) as RGB;
};
const rgba = (s: string): { rgb: RGB; a: number } => {
  const m = s.match(/rgba\((\d+), (\d+), (\d+), ([\d.]+)\)/);
  if (!m) throw new Error(`not rgba: ${s}`);
  return { rgb: [Number(m[1]), Number(m[2]), Number(m[3])], a: Number(m[4]) };
};
const over = (top: RGB, alpha: number, bottom: RGB): RGB =>
  top.map((t, i) => t * alpha + bottom[i]! * (1 - alpha)) as RGB;
const toHex = (c: RGB) =>
  `#${c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
const ratio = (glyph: RGB, ground: RGB) => contrastRatio(toHex(glyph), toHex(ground));

const INK = rgba(themeNamed('light').ink(1)).rgb;
const WHITE: RGB = [255, 255, 255];
const BLACK: RGB = [0, 0, 0];

/** Every ink-alpha stop of a hero's top scrim, read from the hero itself. */
const scrimStops = (file: string) => {
  const source = readFileSync(join(__dirname, '../../..', file), 'utf8');
  const block = source.match(/TOP_SCRIM(?:_GRADIENT)? = \[([\s\S]*?)\]\.join/);
  if (!block) throw new Error(`no top scrim in ${file}`);
  return [...block[1]!.matchAll(/inkAlpha\(([\d.]+)\)/g)].map((m) => Number(m[1]));
};
const TREATMENTS = {
  TitleHero: scrimStops('src/ui/components/TitleHero.tsx'),
  ImmersiveHero: scrimStops('src/features/title/ImmersiveHero.tsx'),
};

/** The new layout's control, composited at one point. */
const newChrome = (
  theme: Theme,
  art: RGB,
  scrim: number,
  progress: number,
  pressed: boolean,
) => {
  let ground = over(INK, scrim, art);
  ground = over(hex(theme.surface.base), progress, ground);
  const disc = rgba(theme.fade(pressed ? ARTWORK_CHROME.discPressed : ARTWORK_CHROME.disc));
  ground = over(disc.rgb, disc.a, ground);
  const glyph = over(
    hex(theme.text.primary),
    pressed ? ARTWORK_CHROME.glyphPressed : 1,
    ground,
  );
  return ratio(glyph, ground);
};

/** The minimal layout's control as it was, for the reproduction. */
const oldChrome = (art: RGB, scrim: number, pressed: boolean) => {
  const beneath = over(INK, scrim, art);
  let disc = over(INK, 0.28, beneath);
  let glyph = hex(brand.parchment);
  if (pressed) {
    disc = over(disc, 0.7, beneath);
    glyph = over(glyph, 0.7, beneath);
  }
  return ratio(glyph, disc);
};

const PROGRESS = Array.from({ length: 21 }, (_, i) => i / 20);

describe('the defect, reproduced (the original chrome)', () => {
  it('measures 1.68:1 on white art at the 0.06 stop, 2.25:1 at 0.22, and less pressed', () => {
    expect(oldChrome(WHITE, 0.06, false)).toBeCloseTo(1.68, 1);
    expect(oldChrome(WHITE, 0.22, false)).toBeCloseTo(2.25, 1);
    expect(oldChrome(WHITE, 0.06, true)).toBeLessThan(oldChrome(WHITE, 0.06, false));
  });
});

describe('the new layout’s chrome on artwork', () => {
  it.each(['light', 'dark'] as const)(
    'is 3:1 or better in %s on white and black art, both treatments, all of the scroll, pressed or not',
    (name) => {
      const theme = themeNamed(name);
      let worst = { value: Infinity, at: '' };
      for (const [treatment, stops] of Object.entries(TREATMENTS)) {
        expect(stops.length).toBeGreaterThan(0);
        for (const scrim of [0, ...stops]) {
          for (const [artName, art] of [
            ['white', WHITE],
            ['black', BLACK],
            ['grey', [128, 128, 128] as RGB],
          ] as const) {
            for (const progress of PROGRESS) {
              for (const pressed of [false, true]) {
                const value = newChrome(theme, art, scrim, progress, pressed);
                if (value < worst.value)
                  worst = {
                    value,
                    at: `${treatment} scrim ${scrim} ${artName} p=${progress} ${pressed ? 'pressed' : ''}`,
                  };
              }
            }
          }
        }
      }
      expect({ at: worst.at, passes: worst.value >= 3 }).toEqual({
        at: worst.at,
        passes: true,
      });
      // With room to spare: the disc is not tuned to the threshold.
      expect(worst.value).toBeGreaterThan(5);
    },
  );

  it('keeps the disc in the page colour, so it disappears into the header rather than fading', () => {
    for (const name of ['light', 'dark'] as const) {
      const theme = themeNamed(name);
      expect(rgba(theme.fade(ARTWORK_CHROME.disc)).rgb).toEqual(hex(theme.surface.base));
      // Over the arrived header the disc is the header.
      const header = hex(theme.surface.base);
      expect(toHex(over(rgba(theme.fade(1)).rgb, ARTWORK_CHROME.disc, header))).toBe(
        toHex(header),
      );
    }
  });
});

const METRICS = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 47, left: 0, right: 0, bottom: 34 },
};
const at = async (progress: number) => {
  const value = new Animated.Value(progress);
  return render(
    <SafeAreaProvider initialMetrics={METRICS}>
      <TitleTopBar
        progress={value.interpolate({ inputRange: [0, 1], outputRange: [0, 1] })}
        revealed={progress >= 1}
        onBack={jest.fn()}
        onMore={jest.fn()}
        title="Inception"
      />
    </SafeAreaProvider>,
  );
};
const flat = (node: { props: { style?: unknown } }) =>
  (StyleSheet.flatten(node.props.style as never) ?? {}) as Record<string, unknown>;

describe('the control as drawn', () => {
  beforeEach(() => {
    mockHoney = true;
  });

  it.each([0, 0.5, 1])(
    'is one glyph in the page text colour on a held page-colour disc at progress %s',
    async (progress) => {
      const view = await at(progress);
      const theme = themeNamed('paper');
      for (const id of ['title-back', 'title-more']) {
        const control = view.getByTestId(id);
        // 44pt wide, and no fade on the control itself.
        expect(flat(control).width).toBe(theme.layout.minTapTarget);
        expect(flat(control).opacity).toBeUndefined();
        expect(flat(view.getByTestId(`${id}-disc`)).backgroundColor).toBe(
          theme.fade(ARTWORK_CHROME.disc),
        );
        // Nothing in the control fades with the scroll: no crossfade, so nothing vanishes.
        expect(flat(view.getByTestId(`${id}-glyph`)).opacity).toBeUndefined();
        // One glyph (Ionicons draws a Text), in the page's text colour.
        const glyphs = view.getByTestId(`${id}-glyph`).children as unknown as {
          type: string;
          props: { style?: unknown };
        }[];
        expect(glyphs.filter((g) => g.type === 'Text').map((g) => flat(g).color)).toEqual([
          theme.text.primary,
        ]);
      }
    },
  );

  it('pressed: darker disc and a slightly dimmed glyph, never a faded control', async () => {
    const theme = themeNamed('paper');
    // The control itself never fades: no pressed style on the 44pt box at any point.
    const bar = await at(0);
    expect(flat(bar.getByTestId('title-back')).opacity).toBeUndefined();
    await bar.unmount();
    // What the Pressable draws while held.
    const held = await render(<ArtworkChromeGlyph icon="chevron-back" pressed testID="b" />);
    expect(flat(held.getByTestId('b-disc')).backgroundColor).toBe(
      theme.fade(ARTWORK_CHROME.discPressed),
    );
    expect(flat(held.getByTestId('b-glyph')).opacity).toBe(ARTWORK_CHROME.glyphPressed);
    await held.rerender(<ArtworkChromeGlyph icon="chevron-back" pressed={false} testID="b" />);
    expect(flat(held.getByTestId('b-disc')).backgroundColor).toBe(
      theme.fade(ARTWORK_CHROME.disc),
    );
    expect(flat(held.getByTestId('b-glyph')).opacity).toBeUndefined();
  });

  it('adds no bar: the only full-width layer is the ground, still at the scroll’s opacity', async () => {
    const view = await at(0);
    const ground = view.getByTestId('title-top-bar-ground');
    const opacity = flat(ground).opacity as { __getValue?: () => number } | number;
    expect(typeof opacity === 'number' ? opacity : opacity.__getValue?.()).toBe(0);
  });

  it('leaves the minimal layout’s chrome exactly as it was', async () => {
    mockHoney = false;
    const view = await at(0);
    expect(view.queryByTestId('title-back-disc')).toBeNull();
    expect(view.queryByTestId('title-back-glyph')).toBeNull();
    // The two stacked glyphs of the original crossfade.
    expect(view.getByTestId('title-back').children).toHaveLength(2);
  });
});
