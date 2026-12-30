import { contrastRatio } from '@/ui/tokens/contrast';
import { themeNamed } from '@/ui/tokens/theme';

import { fitGamut, oklchToHex } from './oklch';
import { BLEND_STEPS, blendStep } from './pair';
import { accentTextFill } from './rank-ink';

/**
 * **The rank line's accent** (P17): the Rank button's artwork colour as 14pt reading ink,
 * only where every step of its blend reads at 4.5:1 on the page; the theme's otherwise.
 */
describe('accentTextFill', () => {
  const light = themeNamed('light');
  const dark = themeNamed('dark');
  // Built in OKLCH, as the accent is: a deep teal, a pale tan, a soft glow, a deep wine.
  const colour = (l: number, c: number, h: number) => oklchToHex(fitGamut({ l, c, h }));
  const on = (theme: typeof light) => ({ action: theme.semantic.action, ground: theme.surface.base });
  const everyStep = (fill: string, theme: typeof light) =>
    Array.from({ length: BLEND_STEPS }, (_, i) =>
      contrastRatio(blendStep(theme.semantic.action, fill, (i + 1) / BLEND_STEPS), theme.surface.base),
    );

  it('keeps the theme colour with no accent', () => {
    expect(accentTextFill(null, on(light))).toBeNull();
    expect(accentTextFill(undefined, on(dark))).toBeNull();
  });

  it('takes a deep accent on Light, every blended step readable', () => {
    const deepTeal = colour(0.42, 0.08, 190);
    expect(accentTextFill(deepTeal, on(light))).toBe(deepTeal);
    expect(Math.min(...everyStep(deepTeal, light))).toBeGreaterThanOrEqual(4.5);
  });

  it('refuses a pale accent on Light, where it would not read as text', () => {
    const pale = colour(0.74, 0.08, 70);
    expect(contrastRatio(pale, light.surface.base)).toBeLessThan(4.5);
    expect(accentTextFill(pale, on(light))).toBeNull();
  });

  it('takes a light accent on Dark, and refuses a deep one there', () => {
    const glow = colour(0.86, 0.07, 65);
    expect(accentTextFill(glow, on(dark))).toBe(glow);
    expect(Math.min(...everyStep(glow, dark))).toBeGreaterThanOrEqual(4.5);
    expect(accentTextFill(colour(0.38, 0.1, 15), on(dark))).toBeNull();
  });
});
