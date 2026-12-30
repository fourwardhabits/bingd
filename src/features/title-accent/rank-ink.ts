import { contrastRatio, WCAG } from '@/ui/tokens/contrast';

import { BLEND_STEPS, blendStep } from './pair';

/**
 * **The title accent as reading ink** (P17): the `#3 in Movies` line over the Playfair
 * title takes the same artwork colour as Rank / Log rewatch, where it reads as text.
 *
 * The button's fill is chosen for a filled control (its label on it at 4.5:1, its edge
 * on the page at 3:1), so as 14pt text on the page it is not automatically legible. The
 * line takes the fill only when every step of the same blend the button runs, from the
 * theme's action colour to the fill, holds 4.5:1 against the live page colour; otherwise
 * it keeps the theme's action colour. Null means "the theme's colour".
 */
export function accentTextFill(
  fill: string | null | undefined,
  { action, ground }: { action: string; ground: string },
): string | null {
  if (!fill) return null;
  for (let step = 1; step <= BLEND_STEPS; step++) {
    if (contrastRatio(blendStep(action, fill, step / BLEND_STEPS), ground) < WCAG.AA_BODY) {
      return null;
    }
  }
  return fill;
}
