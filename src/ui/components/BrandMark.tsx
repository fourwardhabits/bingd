import { Image } from 'expo-image';

import { useTheme } from '../tokens';
import { dark, light, type Scheme } from '../tokens/palettes';
import { HONEY } from '../tokens/wine';

const CLASSIC = require('../../../assets/brand/bingd-icon.svg');
const E1_ON_LIGHT = require('../../../assets/brand/e1-symbol-on-light.svg');
// The dark surface's file: one warm white since §68 A1. `e1-symbol-on-dark.svg`, the Honey
// mark, stays in assets with the launcher family and is no longer drawn in the app.
const E1_ON_DARK = require('../../../assets/brand/e1-symbol-on-wine.svg');

/**
 * **Which mark, read from the live appearance** (§65 E1; measured 1.06:1 defect).
 *
 * The file used to be chosen once, at import, from the layout switch alone, so the new
 * layout drew its light-stroked mark on every surface: on Light that is #FDEFE6 on
 * #FBF8F4, 1.06:1, and the mark vanished from every header. The choice is now made in
 * render from the theme in context, so an open header changes mark when the appearance
 * changes, with nothing remounted.
 *
 *   - minimal layout: the classic mark, always (the recovery presentation is unchanged);
 *   - new layout, light surface (Light, or a fixed light surface via `onLight`): E1 in Wine;
 *   - new layout, dark surface: E1 in one warm white, with the lettering and period (§68 A1:
 *     the quieter mark the owner chose after Preview 12, replacing §63's Honey filmstrips).
 *
 * The geometry is the same file's either way (E1Geometry.test). The launcher is not drawn
 * here: its colours follow the installed variant.
 */
export type BrandMarkVariant = 'classic' | 'e1-on-light' | 'e1-on-dark';

/** The ink each E1 file is drawn in: the palettes' `role.symbol`. BrandMark.test holds the files to it. */
export const E1_INK = {
  'e1-on-light': light.role.symbol,
  'e1-on-dark': dark.role.symbol,
} as const;

export function brandMarkVariant(
  layoutOn: boolean,
  scheme: Scheme,
  onLight = false,
): BrandMarkVariant {
  if (!layoutOn) return 'classic';
  return onLight || scheme === 'light' ? 'e1-on-light' : 'e1-on-dark';
}

const SOURCE = { classic: CLASSIC, 'e1-on-light': E1_ON_LIGHT, 'e1-on-dark': E1_ON_DARK };

export type BrandMarkProps = {
  size?: 'sm' | 'md' | 'lg';
  decorative?: boolean;
  /** A fixed light surface whatever the appearance (a cream panel, a share card). */
  onLight?: boolean;
};

const SIZES = {
  sm: { width: 32, height: 19 },
  md: { width: 42, height: 25 },
  lg: { width: 64, height: 38 },
} as const;

export function BrandMark({
  size = 'md',
  decorative = false,
  onLight = false,
}: BrandMarkProps) {
  const theme = useTheme();
  const variant = brandMarkVariant(HONEY, theme.scheme, onLight);
  return (
    <Image
      source={SOURCE[variant]}
      style={SIZES[size]}
      contentFit="contain"
      testID={`brand-mark-${variant}`}
      accessibilityLabel={decorative ? undefined : 'bingd mark'}
      accessible={!decorative}
      accessibilityElementsHidden={decorative}
      importantForAccessibility={decorative ? 'no-hide-descendants' : 'auto'}
    />
  );
}
