/**
 * **§65.4: every threshold of the title accent, in one place.**
 *
 * The accent is one recognisable hue from the visible artwork, made readable. These are
 * the numbers that decide what counts as a hue, how much of the picture it must cover,
 * and which candidate wins. They are starting values to tune against real artwork on
 * devices: change them here and bump `version`, which is part of every cache key, so no
 * colour chosen under the old policy is reused.
 */
export const ACCENT_POLICY = {
  /** Part of the cache key: a change to the policy or the algorithm is a new answer. */
  version: 2,
  /** The local sample's longest edge, in pixels (§65.4.2: no larger than 64). */
  sampleMaxEdge: 64,
  /** Hue groups around the OKLCH circle, the 0°/360° (red) seam inside one of them. */
  hueGroups: 12,
  /** A neighbouring group joins a peak when it has at least this share of the peak's weight. */
  mergeShare: 0.35,
  /** A candidate's pixels cover at least this share of the visible sample. */
  minShare: 0.08,
  /**
   * And its colour is enough to fill at least this share at the most chroma sRGB can show
   * at its hue (`chooseHue`'s least area): what survives a ThumbHash's smearing of a small
   * vivid patch over a broad faint one, so a 5.5% logo stays a weak signal.
   */
  minMass: 0.12,
  /** Below this alpha a pixel is transparent and not part of the sample. */
  alphaMin: 0.5,
  /** OKLab lightness under which a pixel is black: letterbox bars and deep shadow. */
  blackL: 0.2,
  /** Near-white lettering: lighter than this and less chromatic than `whiteChroma`. */
  whiteL: 0.92,
  whiteChroma: 0.07,
  /** Below this OKLCH chroma a pixel is grey. */
  grayChroma: 0.045,
  // Muted lighting is useful only when it extends across much of the frame.
  mutedPixel: 0.016,
  mutedMean: 0.024,
  mutedShare: 0.25,
  // Below half-frame coverage, reject halos from small logos. Require at
  // least four subdued pixels per vivid one within the same hue group.
  maxVividRatio: 0.25,
  mutedMass: 0.035,
  /**
   * Colour intensity counts up to here and no further, so a small, vivid logo cannot win
   * against a larger, quieter field: area decides once both are clearly coloured.
   */
  chromaCap: 0.1,
  /**
   * The winning group's mean chroma. A tiny vivid patch smeared across a grey picture by the
   * ThumbHash (an approximation) gives a broad, faint tint, which stays under this.
   */
  minGroupChroma: 0.06,
  /** Two candidates within this ratio of each other's score are close in area. */
  closeScore: 0.85,
  /** The lower edge where the art meets the controls: this share of the crop's height. */
  lowerEdge: 0.25,
  /** Source hues kept, most recently used first. */
  cacheEntries: 64,
  /** Deadline from opening the title. A later answer is saved for the next visit. */
  blendWindowMs: 220,
  /** The blend itself. Reduced motion: none, the colour is simply there. */
  blendMs: 240,
} as const;

export type AccentPolicy = { readonly [K in keyof typeof ACCENT_POLICY]: number };
