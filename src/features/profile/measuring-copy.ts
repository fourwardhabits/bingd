import { createContext, useContext } from 'react';

/**
 * **Inside an invisible copy drawn only to be measured** (2026-12-31 review).
 *
 * The visitor header lays out its handle and Match line off-screen to read their natural
 * widths. Hiding that copy from screen readers (`aria-hidden`, `no-hide-descendants`) does
 * not stop a keyboard: a `Pressable` inside it is still a tab stop on the web and a focus
 * target for a hardware keyboard, which lands focus on something nobody can see. A control
 * that can appear in such a copy reads this and draws its content without the control —
 * same text, same box — so the copy measures the same and offers nothing to press or focus.
 */
export const MeasuringCopy = createContext(false);

export const useIsMeasuringCopy = () => useContext(MeasuringCopy);
