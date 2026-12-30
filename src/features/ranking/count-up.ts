import { useEffect, useState } from 'react';

import { useReducedMotionState } from '@/ui/motion';
import { theme } from '@/ui/tokens';
import { HONEY } from '@/ui/tokens/wine';

/**
 * Counts a newly earned score up from `floor` to `target`: the ranking reveal's count,
 * shared with the completion summary since §65.2 #05 (moved out of `RankingSheet`
 * unchanged).
 *
 * The reveal passes the floor: 0.0 in the new layout, and the low end of the title's own
 * band in the minimal one (design-system.md §9, `revealFloor` in score.ts), where a *I
 * didn't like it* title sprinting through the whole scale read as the app correcting
 * itself.
 *
 * In the new layout it counts **once**: not until the reduced-motion preference is known,
 * straight to the score when motion is reduced (and for good if it is turned on part way),
 * and never again once it has landed, whatever re-renders it.
 *
 * Plain state on a timer rather than Reanimated: the value is *text*, and a worklet
 * cannot drive a string through the JS bridge without re-rendering anyway.
 */
export function useCountUp(
  target: number,
  floor: number,
  duration: number = theme.duration.revealCount,
) {
  return useCount(target, floor, duration).value;
}

/**
 * The count and whether it may be drawn yet: in the new layout a count that has not heard
 * the reduced-motion answer is hidden rather than drawn at 0.0, so a reader who reduces
 * motion never sees anything but the score. The reveal needs no `ready`: its entrance
 * already waits for the same answer.
 */
export function useCount(
  target: number,
  floor: number,
  duration: number = theme.duration.revealCount,
) {
  const motion = useReducedMotionState();
  const reduced = motion.reduced;

  // Progress rather than the value itself, so the reduced-motion case is a plain
  // branch on the way out instead of a state write. Nothing is set during the
  // effect body — only from the timer — which keeps the render pass clean.
  const [progress, setProgress] = useState(0);

  // Honey: no count until the preference is known. Reduced motion, once known, settles the
  // count on the score in this same render, so turning it off again shows the score, not a replay.
  if (HONEY && motion.known && motion.reduced && progress < 1) setProgress(1);
  const waiting = HONEY && !motion.known;
  const done = HONEY && progress >= 1;

  useEffect(() => {
    if (reduced || waiting || done) return;

    const started = Date.now();
    const id = setInterval(() => {
      const elapsed = Date.now() - started;
      const next = Math.min(1, elapsed / duration);
      setProgress(next);
      if (next >= 1) clearInterval(id);
    }, 16);

    return () => clearInterval(id);
  }, [reduced, waiting, done, duration]);

  const ready = !waiting;
  if (reduced) return { value: target, ready };

  // Ease out, so it decelerates into the number rather than stopping dead.
  const eased = 1 - (1 - progress) ** 3;
  return { value: floor + (target - floor) * eased, ready };
}

/**
 * **Which titles have already counted in this sitting**, so a score counts once (§65.2 #05).
 *
 * A sitting can reach its summary more than once — Keep ranking, a Refine checkpoint —
 * and each time the summary is drawn afresh with every title placed so far. A title that
 * counted on the first summary shows its score on the next, even if a later move changed
 * the number. Held by the screen that runs the sitting, for the life of that screen.
 */
export type CountUpLedger = { has: (id: string) => boolean; add: (id: string) => void };

export function createCountUpLedger(): CountUpLedger {
  const counted = new Set<string>();
  return { has: (id) => counted.has(id), add: (id) => void counted.add(id) };
}

export function useCountUpLedger(): CountUpLedger {
  const [ledger] = useState(createCountUpLedger);
  return ledger;
}
