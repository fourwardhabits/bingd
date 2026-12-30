/**
 * **The drawn fallback for a Search category card** (§68, site v9: a deliberate graphic
 * where there is no representative still). Fixed colours, the same in Light and Dark, as
 * artwork is: a sky, a low sun and two hills, then the category's own glyph. Chosen by the
 * category alone, so the fallback is the same on every launch and for every reader.
 */
export type CategoryGraphic = {
  sky: readonly [string, string];
  sun: string;
  hills: readonly [string, string];
  glyph: string;
  glyphInk: string;
  /** The sun's centre across the card, 0–1. */
  sunAt: number;
};

const WINE = '#491D27';
const GARNET = '#773744';
const DEEP = '#35151E';
const HONEY = '#F5CD90';
const AMBER = '#E9A679';
const RUST = '#A4482F';
const SAND = '#D9A86C';
const CREAM = '#FDEFE6';
const PLUM = '#5A2A45';

export const CATEGORY_GRAPHICS: Record<string, CategoryGraphic> = {
  'on-repeat': {
    sky: [GARNET, WINE],
    sun: HONEY,
    hills: [DEEP, WINE],
    glyph: 'repeat',
    glyphInk: CREAM,
    sunAt: 0.7,
  },
  'weekend-binge': {
    sky: [PLUM, DEEP],
    sun: AMBER,
    hills: [WINE, DEEP],
    glyph: 'tv-outline',
    glyphInk: CREAM,
    sunAt: 0.3,
  },
  'under-100': {
    sky: [HONEY, AMBER],
    sun: CREAM,
    hills: [RUST, GARNET],
    glyph: 'timer-outline',
    glyphInk: WINE,
    sunAt: 0.62,
  },
  'desert-epics': {
    sky: [AMBER, RUST],
    sun: HONEY,
    hills: [SAND, RUST],
    glyph: 'sunny-outline',
    glyphInk: DEEP,
    sunAt: 0.5,
  },
  'food-classics': {
    sky: [RUST, GARNET],
    sun: HONEY,
    hills: [WINE, DEEP],
    glyph: 'restaurant-outline',
    glyphInk: CREAM,
    sunAt: 0.58,
  },
};

/** Any category without its own drawing (a genre, a future category). */
export const DEFAULT_CATEGORY_GRAPHIC: CategoryGraphic = {
  sky: [GARNET, DEEP],
  sun: HONEY,
  hills: [WINE, DEEP],
  glyph: 'film-outline',
  glyphInk: CREAM,
  sunAt: 0.5,
};

export const categoryGraphic = (id: string): CategoryGraphic =>
  CATEGORY_GRAPHICS[id] ?? DEFAULT_CATEGORY_GRAPHIC;
