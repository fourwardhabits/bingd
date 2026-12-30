import {
  border,
  bucket,
  bucketInk,
  inkAlpha,
  paperAlpha,
  semantic,
  surface,
  text,
  tier,
} from './color';
import { wine } from './wine';

/**
 * **One typed table of colour roles, three ways to fill it** (§65.3).
 *
 *   paper  — the minimal layout's exact colours. The recovery presentation, and what every
 *            screen is when the new layout is off. Not a user choice.
 *   light  — Paper, maroon accents and personal scores.
 *   dark   — deep neutral reds with Cream scores. Garnet remains a build option.
 * The masthead and the Trending shelf each have a local theme.
 *
 * Every palette has exactly the same keys, and the type below is what enforces it: a role
 * added to one and forgotten in another is a compile error, not a white rectangle in Dark.
 * Roles stay separate even where two share a value today (a score and a button are not the
 * same thing — `semantic.score` explains why).
 *
 * **What is deliberately the same in all three:** ratings (`bucket`, `bucketInk`), award
 * tiers and medals. A rating is a readout of the viewer's answer, not decoration, and it
 * must not change meaning with the appearance (§65.3: "Confirm ratings … stay
 * independent").
 */

type Tokens<T> = { [K in keyof T]: string };

export type Scheme = 'light' | 'dark';

export type Palette = {
  name:
    'paper' | 'light' | 'dark' | 'mastheadLight' | 'mastheadDark' | 'shelfLight' | 'shelfDark';
  scheme: Scheme;
  surface: Tokens<typeof surface>;
  border: Tokens<typeof border>;
  text: Tokens<typeof text>;
  semantic: Tokens<typeof semantic>;
  bucket: Tokens<typeof bucket>;
  bucketInk: Tokens<typeof bucketInk>;
  tier: Tokens<typeof tier>;
  /** The roles §65.3 names that Paper had no word for. */
  role: {
    /** Sheets and modal panels. */
    sheet: string;
    /** The dimmed layer behind a sheet. */
    overlay: string;
    /** A selected chip or segment, and the ink on it. */
    selected: string;
    selectedInk: string;
    /** A disabled control's fill, and its ink. */
    disabled: string;
    disabledInk: string;
    /** The title page with no artwork: the panel the fallback draws. */
    titleFallback: string;
    /** Feedback that is not an error. */
    success: string;
    warning: string;
    /** Brand assets: the wordmark, its period, the E1 symbol. */
    wordmark: string;
    wordmarkPeriod: string;
    symbol: string;
    /**
     * The large score as text beside a Feed byline (§68 A5).
     * Separate from `semantic.score`, the small solid score over artwork, and from `action`.
     */
    scoreText: string;
  };
  /** The page colour at an alpha: a hero dissolves into the page, never into black. */
  fade: (alpha: number) => string;
  /** Shadow and hairline ink at an alpha. */
  ink: (alpha: number) => string;
  /** Status bar content over the page. */
  statusBar: 'light' | 'dark';
};

const rgba = (r: number, g: number, b: number) => (alpha: number) =>
  `rgba(${r}, ${g}, ${b}, ${alpha})`;

const MAROON = semantic.action;
const GARNET = '#5B1E28';
const DEEP_FADE = '#37151B';
export const HEADER_DOT = '#DAB99A';
const CREAM = '#FDEFE6';
const HONEY = '#F5CD90';
const SCORE_INK = '#2A1610';
const WINE = wine.surface.base;

export const paper: Palette = {
  name: 'paper',
  scheme: 'light',
  surface,
  border,
  text,
  semantic,
  bucket,
  bucketInk,
  tier,
  role: {
    sheet: surface.raised,
    overlay: inkAlpha(0.4),
    selected: surface.sunken,
    selectedInk: text.primary,
    disabled: semantic.scoreEmpty,
    disabledInk: text.tertiary,
    titleFallback: surface.sunken,
    success: semantic.progress,
    warning: semantic.emphasis,
    wordmark: semantic.action,
    wordmarkPeriod: semantic.action,
    symbol: semantic.action,
    scoreText: semantic.score,
  },
  fade: paperAlpha,
  ink: inkAlpha,
  statusBar: 'dark',
};

export const light: Palette = {
  ...paper,
  name: 'light',
  // Flat personal scores carry the brand ink. Artwork badges stay neutral.
  semantic: {
    ...semantic,
    action: MAROON,
    focusRing: MAROON,
    score: MAROON,
    scoreInk: CREAM,
  },
  role: {
    ...paper.role,
    selected: MAROON,
    selectedInk: text.inverse,
    titleFallback: MAROON,
    // E1 on a light ground: the symbol and wordmark in Wine, as the E1 sheet's cream panel.
    wordmark: WINE,
    wordmarkPeriod: WINE,
    symbol: WINE,
    scoreText: semantic.score,
  },
};

const cream = rgba(253, 239, 230);

export const dark: Palette = {
  name: 'dark',
  scheme: 'dark',
  // Contrast against these is asserted in palettes.test.ts: every text tone ≥ 4.5:1 on all
  // three surfaces and on sheets (lowest measured: tertiary on sunken, 5.4:1).
  surface: { base: GARNET, raised: '#682A34', sunken: '#743440' },
  border: { hairline: cream(0.16), strong: cream(0.32) },
  text: {
    primary: CREAM,
    secondary: '#EFD3CE',
    tertiary: '#E2C0BB',
    onFill: SCORE_INK,
    inverse: SCORE_INK,
  },
  semantic: {
    action: HONEY,
    actionText: SCORE_INK,
    score: CREAM,
    scoreInk: text.primary,
    scoreEmpty: '#86545E',
    actionSubtle: '#9A6A71',
    emphasis: semantic.emphasis,
    progress: semantic.progress,
    danger: '#FFB3A3',
    focusRing: HONEY,
  },
  bucket,
  bucketInk,
  tier,
  role: {
    sheet: '#642631',
    overlay: 'rgba(20, 6, 9, 0.6)',
    selected: HONEY,
    selectedInk: SCORE_INK,
    disabled: '#86545E',
    disabledInk: '#E2C0BB',
    titleFallback: DEEP_FADE,
    success: semantic.progress,
    warning: semantic.emphasis,
    // §68 A1: one warm white for the mark, the lettering and the period, the quieter E1 the
    // owner chose over §63's Honey filmstrips. The launcher keeps its Honey E1 (assets only).
    wordmark: CREAM,
    wordmarkPeriod: CREAM,
    symbol: CREAM,
    scoreText: CREAM,
  },
  fade: rgba(91, 30, 40),
  ink: rgba(20, 6, 9),
  statusBar: 'light',
};

/** Historical Wine surface retained for the dark shelf. */
export const darkWine: Palette = {
  ...dark,
  surface: wine.surface,
  border: wine.border,
  text: wine.text,
  semantic: wine.semantic,
  role: {
    ...dark.role,
    sheet: wine.surface.raised,
    disabled: wine.semantic.scoreEmpty,
    disabledInk: wine.text.tertiary,
    titleFallback: DEEP_FADE,
  },
  fade: rgba(73, 29, 39),
};

const cinemaDark: Palette = {
  ...darkWine,
  surface: { base: '#241416', raised: '#371B1D', sunken: '#472324' },
  role: { ...darkWine.role, sheet: '#371B1D' },
  fade: rgba(36, 20, 22),
};

const GARNET_DARK = process.env.EXPO_PUBLIC_BINGD_DARK_BASE === 'garnet';

/** The same maroon under the status bar and behind the header on every tab. */
export const MASTHEAD = MAROON;
/** Wine base retained for the dark shelf. */
export const SHELF_WINE = '#491D27';
/** Cream at an alpha: the faint crest down each flute of the Wine shelf (R3). */
export const creamAlpha = rgba(253, 239, 230);

/**
 * **A dark surface inside a page of either mode**: the masthead and the dark Trending shelf.
 * Drawn from the Wine Dark palette so every text and control on it is a Dark one (cream
 * lettering, the warm-white E1), with one difference by mode: Light keeps Honey for Dark
 * and accents in Cream; Dark accents in Honey.
 */
const onWine = (name: Palette['name'], base: string, mode: Scheme): Palette => ({
  ...darkWine,
  name,
  surface: { ...darkWine.surface, base },
  semantic:
    mode === 'light'
      ? {
          ...darkWine.semantic,
          action: CREAM,
          focusRing: CREAM,
        }
      : darkWine.semantic,
  role: {
    ...darkWine.role,
    // Tan punctuation only on the maroon header. Keep text and filmstrips cream.
    wordmarkPeriod: base === MASTHEAD ? HEADER_DOT : darkWine.role.wordmarkPeriod,
    selected: mode === 'light' ? CREAM : darkWine.role.selected,
  },
  statusBar: 'light',
});

export const mastheadLight = onWine('mastheadLight', MASTHEAD, 'light');
export const mastheadDark = onWine('mastheadDark', MASTHEAD, 'dark');
export const shelfLight: Palette = { ...light, name: 'shelfLight' };
export const shelfDark = onWine('shelfDark', SHELF_WINE, 'dark');

export const PALETTES = {
  paper,
  light,
  dark: GARNET_DARK ? dark : cinemaDark,
  mastheadLight,
  mastheadDark,
  shelfLight,
  shelfDark,
} as const;
