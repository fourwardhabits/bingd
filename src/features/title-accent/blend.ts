import { useEffect, useState } from 'react';

import { useReducedMotion } from '@/ui/motion';

import { BLEND_STEPS, blendStep } from './pair';
import { ACCENT_POLICY } from './policy';

/**
 * **How far an accent has arrived, 0 to 1** (§65.4.6: blend once, respect reduced motion).
 *
 * Kept inside the component that draws the colour, so a blend repaints the control and
 * the wash and not the title page. `animate` false (a remembered colour, there on the
 * first frame) or reduced motion: there at once. Otherwise `BLEND_STEPS` steps over
 * `blendMs`, every one of them a pair `accentPasses` has measured.
 *
 * Reduced motion that turns on mid-blend (the platform's answer arriving late, or the
 * setting changing) finishes the blend there and then, for good: turning it back off never
 * steps the colour back to an in-between shade, and nothing moves again.
 *
 * **Once, from nothing, wherever it is mounted** (L5c, QA on the real title page):
 *   - A component first drawn *with* an accent that is still to blend (the wash, mounted only
 *     once there is one) starts at the first step, as Rank does, rather than at the end of
 *     its blend: both walk the same steps together.
 *   - Only an arrival (no colour → a colour) blends. One colour giving way to another, which
 *     is the same artwork's pair in the other appearance, is drawn at once: a theme change
 *     recolours and never plays the blend again.
 */
export function useAccentStep(target: string | null, animate: boolean): number {
  const reduced = useReducedMotion();
  const [state, setState] = useState(() => ({
    target,
    step: target ? (animate && !reduced ? 0 : BLEND_STEPS) : 0,
  }));
  if (state.target !== target) {
    const arriving = state.target === null;
    setState({
      target,
      step: target ? (arriving && animate && !reduced ? 0 : BLEND_STEPS) : 0,
    });
  } else if (reduced && state.target !== null && state.step < BLEND_STEPS) {
    setState({ target: state.target, step: BLEND_STEPS });
  }
  const step = reduced && state.target !== null ? BLEND_STEPS : state.step;
  const moving = state.target !== null && step < BLEND_STEPS;
  useEffect(() => {
    if (!moving) return;
    const id = setTimeout(
      () =>
        setState((now) => (now.target === state.target ? { ...now, step: now.step + 1 } : now)),
      ACCENT_POLICY.blendMs / BLEND_STEPS,
    );
    return () => clearTimeout(id);
  }, [moving, step, state.target]);
  return step / BLEND_STEPS;
}

/** The colour drawn now: the theme's own until an accent arrives, then the step between. */
export function useAccentColour(
  themeColour: string,
  accent: string | null,
  animate: boolean,
): string | null {
  const t = useAccentStep(accent, animate);
  return accent && t > 0 ? blendStep(themeColour, accent, t) : null;
}
