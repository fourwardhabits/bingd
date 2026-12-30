import { render } from '@testing-library/react-native';
import { StyleSheet, type ViewStyle } from 'react-native';

import { contrastRatio, parseHex } from '@/ui/tokens/contrast';
import { PALETTES, SHELF_WINE } from '@/ui/tokens/palettes';
import { AppearanceProvider } from '@/ui/appearance/AppearanceProvider';
import { resetAppearanceForTests } from '@/ui/appearance/preference';
import { HONEY } from '@/ui/tokens/wine';

import { GLASS_FADE, RIB_CREST, RIB_SHADE, RIB_WIDTH, TrendingGlass } from './TrendingGlass';
import { ThemeContext, themeNamed, wineSurfaceTheme } from '@/ui/tokens';

// The shelf heading's cream (site v9), the Wine theme's primary text.
const CREAM_HEADING = PALETTES.shelfDark.text.primary;

/**
 * §68 A3: the glass is the first poster's cached art, blurred, under a veil of the page's
 * colour and vertical ribs, ending in the one fade into the page. Decoration only.
 */
const flat = (node: { props: { style?: unknown } }) =>
  StyleSheet.flatten(node.props.style as ViewStyle) as ViewStyle & {
    experimental_backgroundImage?: string;
  };
const hidden = { includeHiddenElements: true };
const darkMount = (uri: string | null) =>
  render(
    <ThemeContext.Provider value={themeNamed('dark')}>
      <TrendingGlass uri={uri} />
    </ThemeContext.Provider>,
  );
const mount = (uri: string | null) =>
  render(
    <AppearanceProvider>
      <TrendingGlass uri={uri} />
    </AppearanceProvider>,
  );
// Themes are the new layout's; the minimal layout keeps Paper (and draws no glass).
const themed = HONEY ? it : it.skip;

describe('TrendingGlass', () => {
  afterEach(() =>
    resetAppearanceForTests({ hydrated: true, preference: 'system', offered: true }),
  );

  it('blurs the given art, hidden from touch and from assistive technology', async () => {
    const view = await darkMount('https://image.example/a.jpg');
    const glass = view.getByTestId('trending-glass', hidden);
    expect(glass.props.pointerEvents).toBe('none');
    expect(glass.props.accessibilityElementsHidden).toBe(true);
    expect(glass.props.importantForAccessibility).toBe('no-hide-descendants');
    const art = view.getByTestId('trending-glass-art', hidden);
    expect(art.props.blurRadius).toBeGreaterThanOrEqual(20);
    expect(view.getByTestId('trending-glass-ribs', hidden).children.length).toBeGreaterThan(10);
    // The approved curtain fade extends 10% past the base measure, as on Feed.
    expect(flat(view.getByTestId('trending-glass-fade', hidden)).height).toBeCloseTo(
      GLASS_FADE * 1.1,
    );
  });

  it('draws only the ribs on the page when there is no art', async () => {
    const view = await mount(null);
    expect(view.queryByTestId('trending-glass-art', hidden)).toBeNull();
    expect(view.getByTestId('trending-glass-ribs', hidden)).toBeTruthy();
  });

  themed.each(['light', 'dark', 'system'] as const)(
    'uses paper and visible folds without poster tint over stored %s',
    async (preference) => {
      resetAppearanceForTests({ hydrated: true, preference, offered: true });
      const view = await mount('https://image.example/green.jpg');
      const base = PALETTES.light.surface.base;
      expect(flat(view.getByTestId('trending-glass', hidden)).backgroundColor).toBe(base);
      expect(view.queryByTestId('trending-glass-art', hidden)).toBeNull();
      expect(view.queryByTestId('trending-glass-veil', hidden)).toBeNull();
      expect(flat(view.getByTestId('trending-glass-fade', hidden)).experimental_backgroundImage)
        .toContain(`, ${base})`);
      const rib = view.getByTestId('trending-glass-ribs', hidden).children[0];
      if (!rib || typeof rib === 'string') throw new Error('Expected a visible fold');
      expect(flat(rib).experimental_backgroundImage)
        .toContain(PALETTES.light.ink(0.075));
      expect(contrastRatio(PALETTES.shelfLight.text.primary, base)).toBeGreaterThan(7);
    },
  );
  it('retains the correct fade in an isolated dark surface', async () => {
    const view = await darkMount(null);
    expect(flat(view.getByTestId('trending-glass-fade', hidden)).experimental_backgroundImage)
      .toContain(`, ${PALETTES.dark.surface.base})`);
  });
});

/**
 * **The Wine shelf cannot be recoloured by its first poster** (§68, Suraj's U4 review, site
 * v9). Read from the rendered layers: the stable Wine, the art's own opacity and the Wine
 * wash over it. Composited over a green, white or black poster (and none), every pixel stays
 * within a few levels of `#491D27`, red stays its strongest channel, and the cream heading
 * keeps its contrast. The glass this replaces drew the art at full strength under a
 * page-coloured veil, which cast a white poster's shelf grey and a green one's green.
 */
describe('the Wine shelf', () => {
  const rgba = (value: string) => {
    const match = /rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/.exec(value);
    if (match) return [+match[1]!, +match[2]!, +match[3]!, match[4] ? +match[4] : 1] as const;
    const { r, g, b } = parseHex(value);
    return [r, g, b, 1] as const;
  };
  const over = (top: readonly number[], alpha: number, under: readonly number[]) =>
    under.map((channel, index) => top[index]! * alpha + channel * (1 - alpha));
  const hex = (rgb: readonly number[]) =>
    `#${rgb.map((channel) => Math.round(channel).toString(16).padStart(2, '0')).join('')}`;

  themed.each(['dark'] as const)(
    'stays Wine over any poster in %s',
    async (scheme) => {
      resetAppearanceForTests({ hydrated: true, preference: scheme, offered: true });
      const view = await darkMount('https://image.example/first.jpg');
      const base = rgba(
        String(flat(view.getByTestId('trending-glass', hidden)).backgroundColor),
      );
      expect(hex(base.slice(0, 3)).toUpperCase()).toBe(SHELF_WINE);
      const artAlpha = Number(flat(view.getByTestId('trending-glass-art', hidden)).opacity);
      const wash = rgba(
        String(flat(view.getByTestId('trending-glass-veil', hidden)).backgroundColor),
      );
      // The wash is the shelf's own Wine, never the page's colour.
      expect(hex(wash.slice(0, 3)).toUpperCase()).toBe(SHELF_WINE);

      const posters = { green: [0, 255, 0], white: [255, 255, 255], black: [0, 0, 0] };
      for (const poster of Object.values(posters)) {
        const pixel = over(wash, wash[3], over(poster, artAlpha, base.slice(0, 3)));
        for (const [index, channel] of pixel.entries()) {
          expect(Math.abs(channel - base[index]!)).toBeLessThanOrEqual(12);
        }
        expect(pixel[0]).toBeGreaterThan(pixel[1]!);
        expect(pixel[0]).toBeGreaterThan(pixel[2]!);
        expect(contrastRatio(CREAM_HEADING, hex(pixel))).toBeGreaterThanOrEqual(7);
      }

      /**
       * Checkpoint 3 review (Suraj's R1 green stress test): at 4.8% art a bright green first
       * poster took the shelf from `#461C25` to a muddy `#432523`, green past blue. At each
       * flute's darkest edge and its cream crest, over bright green, Wine (red) and blue stay
       * above green, and the art is at most 2% of any pixel.
       */
      expect(artAlpha * (1 - wash[3])).toBeLessThanOrEqual(0.02 + 1e-9);
      const ink = rgba(wineSurfaceTheme('shelf', scheme).ink(1)).slice(0, 3);
      const greenShelf = over(wash, wash[3], over(posters.green, artAlpha, base.slice(0, 3)));
      for (const pixel of [
        over(ink, RIB_SHADE, greenShelf),
        over([253, 239, 230], RIB_CREST, greenShelf),
        greenShelf,
      ]) {
        expect(pixel[0]).toBeGreaterThan(pixel[2]!);
        expect(pixel[2]).toBeGreaterThan(pixel[1]!);
      }
    },
  );

  themed('flutes every 14 units', async () => {
    const view = await mount(null);
    const ribs = view.getByTestId('trending-glass-ribs', hidden).children as unknown as {
      props: { style?: unknown };
    }[];
    expect(flat(ribs[0]!).width).toBe(RIB_WIDTH);
    expect(RIB_WIDTH).toBe(14);
  });

  /**
   * U4 review: the ribs read stronger than the study. A flute's crest-to-edge swing over the
   * Wine base, in sRGB luma, relative to that base. Calibrated with the band measurement in
   * the checkpoint (`evidence/rib-strength.txt`): the study's flutes measure 34–36% of their
   * shelf's brightness and the old 0.28 / 0.06 flutes measured 40%; this peak-to-peak sum
   * reads about 1.3 times the band measurement.
   */
  it('keeps the flutes soft: no stronger than the study for their shelf, and still there', () => {
    const luma = ([r, g, b]: readonly number[]) => 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    const over = (base: number[], top: number[], alpha: number) =>
      base.map((value, i) => value + alpha * (top[i]! - value));
    const rgb = (css: string) =>
      css
        .match(/\d+(\.\d+)?/g)!
        .slice(0, 3)
        .map(Number);
    const wine = parseHex(SHELF_WINE);
    const base = [wine.r, wine.g, wine.b];
    for (const scheme of ['dark'] as const) {
      const ink = rgb(wineSurfaceTheme('shelf', scheme).ink(1));
      const edge = luma(over(base, ink, RIB_SHADE));
      const crest = luma(over(base, [253, 239, 230], RIB_CREST));
      const swing = (crest - edge) / luma(base);
      expect(swing).toBeLessThanOrEqual(0.47);
      expect(swing).toBeGreaterThanOrEqual(0.3);
    }
  });
});
