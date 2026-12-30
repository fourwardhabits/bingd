import { WCAG, contrastRatio } from './contrast';
import { MASTHEAD, PALETTES, dark, type Palette } from './palettes';

/**
 * Light and Dark are each a whole palette, checked as one (§65.3 "Check raised cards,
 * borders, icons and disabled states together"). Text ≥ 4.5:1 on every surface it can sit
 * on, sheets included; score ink on the score; the wordmark on the page.
 */
const surfacesOf = (p: Palette) => ({
  base: p.surface.base,
  raised: p.surface.raised,
  sunken: p.surface.sunken,
  sheet: p.role.sheet,
});

describe.each([
  ['light', PALETTES.light],
  ['dark', PALETTES.dark],
  ['dark (Garnet, reversible)', dark],
])('%s', (_, palette) => {
  it.each(['primary', 'secondary', 'tertiary'] as const)('text.%s clears 4.5:1 on every surface', (tone) => {
    for (const [name, ground] of Object.entries(surfacesOf(palette))) {
      expect([name, contrastRatio(palette.text[tone], ground) >= WCAG.AA_BODY]).toEqual([name, true]);
    }
  });

  it('action and danger read as text on the page and on sheets', () => {
    for (const ground of [palette.surface.base, palette.role.sheet]) {
      expect(contrastRatio(palette.semantic.action, ground)).toBeGreaterThanOrEqual(WCAG.AA_BODY);
      expect(contrastRatio(palette.semantic.danger, ground)).toBeGreaterThanOrEqual(WCAG.AA_BODY);
    }
  });

  it('score ink on the solid score, and selected ink on a selection', () => {
    expect(contrastRatio(palette.semantic.scoreInk, palette.semantic.score)).toBeGreaterThanOrEqual(WCAG.AA_BODY);
    expect(contrastRatio(palette.role.selectedInk, palette.role.selected)).toBeGreaterThanOrEqual(WCAG.AA_BODY);
    expect(contrastRatio(palette.semantic.actionText, palette.semantic.action)).toBeGreaterThanOrEqual(WCAG.AA_BODY);
  });

  it('the wordmark and symbol stand out from the page', () => {
    expect(contrastRatio(palette.role.wordmark, palette.surface.base)).toBeGreaterThanOrEqual(WCAG.AA_BODY);
    expect(contrastRatio(palette.role.symbol, palette.surface.base)).toBeGreaterThanOrEqual(3);
  });

  it('disabled ink is still legible where it sits', () => {
    expect(contrastRatio(palette.role.disabledInk, palette.surface.base)).toBeGreaterThanOrEqual(WCAG.AA_BODY);
  });
});

it('uses maroon on both mastheads and keeps the dark canvas independent', () => {
  expect(MASTHEAD).toBe('#773744');
  expect(PALETTES.light.semantic.action).toBe(MASTHEAD);
  expect(PALETTES.dark.surface).toEqual({ base: '#241416', raised: '#371B1D', sunken: '#472324' });
  expect(PALETTES.dark.fade(1)).toBe('rgba(36, 20, 22, 1)');
  expect(PALETTES.dark.role.titleFallback).toBe('#37151B');
  expect(PALETTES.dark.text.primary).toBe('#FDEFE6');
  expect(dark.surface.base).toBe('#5B1E28');
});

it('uses the light page behind the light shelf and retains dark wine', () => {
  expect(PALETTES.shelfLight.surface.base).toBe('#FBF8F4');
  expect(PALETTES.shelfLight.fade(1)).toBe(PALETTES.light.fade(1));
  const name = 'shelfDark';
  expect(PALETTES[name].surface.base).toBe('#491D27');
  expect(PALETTES[name].fade(1)).toBe('rgba(73, 29, 39, 1)');
});

it.each(['light', 'dark', 'mastheadLight', 'mastheadDark', 'shelfLight', 'shelfDark'] as const)(
  'keeps personal scores maroon on light surfaces and cream on dark on %s, independent of the action colour',
  (name) => {
    const p = PALETTES[name];
    const lightSurface = name === 'light' || name === 'shelfLight';
    const digits = lightSurface ? '#773744' : '#FDEFE6';
    expect(p.role.scoreText).toBe(digits);
    expect(p.semantic.score).toBe(lightSurface ? PALETTES.light.semantic.action : '#FDEFE6');
    expect(p.semantic.scoreInk).toBe(lightSurface ? '#FDEFE6' : '#242326');
    for (const ground of Object.values(surfacesOf(p))) {
      expect(contrastRatio(digits, ground)).toBeGreaterThanOrEqual(WCAG.AA_BODY);
    }
    expect(contrastRatio(p.semantic.action, p.surface.base)).toBeGreaterThanOrEqual(WCAG.AA_BODY);
  },
);

it('protects all score contrast floors and keeps the rating bands independent', () => {
  // Flat-colour contrast the plan states, held as floors.
  expect(contrastRatio(PALETTES.light.role.scoreText, PALETTES.light.surface.base)).toBeGreaterThanOrEqual(8.2);
  expect(contrastRatio(PALETTES.light.semantic.scoreInk, PALETTES.light.semantic.score)).toBeGreaterThanOrEqual(7.7);
  expect(contrastRatio(PALETTES.dark.role.scoreText, PALETTES.dark.surface.raised)).toBeGreaterThanOrEqual(7.9);
  expect(contrastRatio(PALETTES.dark.semantic.scoreInk, PALETTES.dark.semantic.score)).toBeGreaterThanOrEqual(11.4);
  // Ratings and tiers do not move with the appearance.
  expect(PALETTES.dark.bucket).toBe(PALETTES.light.bucket);
});

it('Paper is the minimal layout, unchanged', () => {
  const color = jest.requireActual('./color');
  expect(PALETTES.paper.surface).toBe(color.surface);
  expect(PALETTES.paper.text).toBe(color.text);
  expect(PALETTES.paper.semantic).toBe(color.semantic);
});

it('every palette has exactly the same roles', () => {
  const keys = (p: Palette) => JSON.stringify(Object.keys(p.role).sort());
  expect(keys(PALETTES.light)).toBe(keys(PALETTES.paper));
  expect(keys(PALETTES.dark)).toBe(keys(PALETTES.paper));
});
