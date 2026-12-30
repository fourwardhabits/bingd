import { contrastRatio } from '@/ui/tokens/contrast';

import type { SourceHue } from './choose-hue';
import { fitGamut, hexToRgb, oklchToHex, type RGB } from './oklch';

/**
 * **A readable accent for one appearance, from the source hue** (§65.4.4).
 *
 * Light: a deeper accent carrying the theme's cream action label. Dark: a lighter accent
 * carrying its dark ink label. Lightness moves first, then chroma gives way to fit sRGB
 * (`fitGamut`). The first lightness that passes everything is the accent, measured as
 * TitleActions draws it:
 * - **Rank**, filled: the label on the accent 4.5:1; the fill against the page 3:1.
 * - **Log rewatch**, outlined on the raised surface: the accent as its label 4.5:1 on that
 *   surface, and as its outline 3:1 against the page.
 * - **Pressed**: the whole control at `pressedOpacity` over the page, both of the above.
 * - **On the way in**: the accent arrives in `BLEND_STEPS` steps from the theme's own action
 *   colour (`blendStep`), and every step passes too, at rest and pressed.
 * No lightness passing means no accent, and the theme's own colour stays.
 */
export type TitleAccent = {
  /** The accent: Rank's fill, Log rewatch's outline and label. */
  fill: string;
  /** What goes on the fill: the theme's own action label. */
  label: string;
  /** The wash where the hero meets the page, as the gradient's strongest stop. */
  wash: string;
};

export type PairContext = {
  scheme: 'light' | 'dark';
  /** The theme's label for its action colour (cream on Light, ink on Dark). */
  label: string;
  /** The theme's own action colour: where a blend starts. */
  action: string;
  /** The page the controls sit on. */
  ground: string;
  /** Log rewatch's own fill, the raised surface. */
  outlineFill: string;
  /** TitleActions' pressed opacity. */
  pressedOpacity: number;
};

/** The context for a theme, as TitleActions draws on it. */
export function pairContext(
  theme: {
    scheme: 'light' | 'dark' | 'paper';
    semantic: { action: string; actionText: string };
    surface: { base: string; raised: string };
  },
  pressedOpacity: number,
): PairContext {
  return {
    scheme: theme.scheme === 'dark' ? 'dark' : 'light',
    label: theme.semantic.actionText,
    action: theme.semantic.action,
    ground: theme.surface.base,
    outlineFill: theme.surface.raised,
    pressedOpacity,
  };
}

const TEXT = 4.5;
const BOUNDARY = 3;
// Give muted scenery a visible colour without changing its hue.
const MIN_CHROMA = 0.06;
const MAX_CHROMA = 0.14;
/** The wash's strength at its strongest stop. */
const WASH_ALPHA = { light: 0.14, dark: 0.2 } as const;
/** How many steps a blend takes from the theme's colour to the accent. */
export const BLEND_STEPS = 8;

const over = (top: RGB, alpha: number, bottom: RGB): RGB =>
  [0, 1, 2].map((i) => top[i]! * alpha + bottom[i]! * (1 - alpha)) as unknown as RGB;
const hex = (c: RGB) =>
  `#${c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;

/** The colour drawn `t` of the way from the theme's `from` to the accent `to`. */
export function blendStep(from: string, to: string, t: number): string {
  if (t >= 1) return to;
  if (t <= 0) return from;
  return hex(over(hexToRgb(to), t, hexToRgb(from)));
}

/** One colour in the accent's place, at rest and pressed. */
function drawnPasses(colour: string, context: PairContext): boolean {
  const o = context.pressedOpacity;
  const ground = hexToRgb(context.ground);
  const pressed = (c: string) => hex(over(hexToRgb(c), o, ground));
  return (
    // Rank: the label on the fill, and the fill against the page.
    contrastRatio(context.label, colour) >= TEXT &&
    contrastRatio(pressed(context.label), pressed(colour)) >= TEXT &&
    contrastRatio(colour, context.ground) >= BOUNDARY &&
    contrastRatio(pressed(colour), context.ground) >= BOUNDARY &&
    // Log rewatch: the colour as the label on the raised fill, and as the outline.
    contrastRatio(colour, context.outlineFill) >= TEXT &&
    contrastRatio(pressed(colour), pressed(context.outlineFill)) >= TEXT &&
    contrastRatio(colour, context.ground) >= BOUNDARY
  );
}

/** Every requirement, measured as drawn. Exported so the tests read the same arithmetic. */
export function accentPasses(fill: string, context: PairContext): boolean {
  for (let step = 1; step <= BLEND_STEPS; step++) {
    if (!drawnPasses(blendStep(context.action, fill, step / BLEND_STEPS), context))
      return false;
  }
  return true;
}

export function accentFor(source: SourceHue, context: PairContext): TitleAccent | null {
  const chroma = Math.min(MAX_CHROMA, Math.max(MIN_CHROMA, source.chroma));
  const [from, to, step] = context.scheme === 'light' ? [0.56, 0.24, -0.01] : [0.7, 0.95, 0.01];
  for (let l = from; step < 0 ? l >= to : l <= to; l += step) {
    const color = fitGamut({ l, c: chroma, h: source.hue });
    const fill = oklchToHex(color);
    if (!accentPasses(fill, context)) continue;
    const [r, g, b] = hexToRgb(fill);
    return {
      fill,
      label: context.label,
      wash: `rgba(${r}, ${g}, ${b}, ${WASH_ALPHA[context.scheme]})`,
    };
  }
  return null;
}
