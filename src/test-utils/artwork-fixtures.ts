/**
 * Artwork colours for the title-accent tests. They are pictures, not interface colours, so
 * they live here, outside the colour-literal rule's reach (src/features, src/ui, app).
 */
export const ART = {
  copper: '#B5703A',
  deepBlue: '#1E3A5C',
  steel: '#4A78A8',
  /** QA's neutral grey (C16 heads-up). */
  neutral: '#C6C2C5',
  /** QA's pure logo pink (C16 heads-up). */
  logo: '#FF005D',
  warmWindow: '#E8B04A',
  black: '#000000',
  nearBlack: '#141012',
  nearWhite: '#FCFCFA',
  midGrey: '#808080',
} as const;

/** Colours that must round-trip through OKLCH unchanged: art, and two of the palettes'. */
export const ROUND_TRIP = ['#B5703A', '#4A78A8', '#5B1E28', '#F5CD90', '#242326'] as const;

/** A grey ramp's step as a hex colour. */
export const grey = (v: number) => {
  const c = Math.round(v).toString(16).padStart(2, '0');
  return `#${c}${c}${c}`;
};
