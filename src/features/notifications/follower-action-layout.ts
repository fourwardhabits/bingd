import { theme } from '@/ui/tokens';

/**
 * **Where the control on a "started following you" row sits** (founder, 2026-12-31).
 *
 * Beside the sentence, at the right, vertically centred on the text block — or, where
 * the sentence would be left too narrow to read, underneath it at the text's leading
 * edge. The decision is made from the window width and the system text scale alone, so
 * it cannot oscillate with what the row happens to contain, and a row does not change
 * shape when its button changes state.
 */

/**
 * The widest label the control ever draws, in em, measured from the font files.
 *
 * `Requested` is the widest of Follow, Following, Requested and Retry: 5.127em in Inter
 * Medium (the minimal layout) and 4.855em in Figtree 500 (the new one). Rounded up, so the
 * slot is never narrower than either face draws it. `follower-action-layout.test.ts`
 * re-measures both faces, so this cannot drift from the fonts.
 */
export const FOLLOWER_LABEL_EM = 5.2;

/** 4% over the measured advance, for hinting and rounding (as `ActionPair`). */
const ADVANCE_MARGIN = 1.04;

/** `Button`'s `sm` side padding, both sides, plus the 2pt outline border either side. */
const BUTTON_CHROME = theme.space[4] * 2 + 4;

/**
 * The control's fixed width at a text scale. Follow, Following and Requested all take
 * this footprint, so pressing Follow never reflows the sentence beside it.
 */
export function followerActionWidth(fontScale: number) {
  return Math.ceil(
    FOLLOWER_LABEL_EM * theme.typography.callout.fontSize * fontScale * ADVANCE_MARGIN +
      BUTTON_CHROME,
  );
}

/**
 * Everything on the row that is not the sentence when the control sits beside it: the
 * leading gutter, the avatar and its gap, the unread dot and its gap (budgeted whether or
 * not the row is unread, so marking it read does not move the button), the gap before the
 * control, and the trailing gutter.
 */
const ROW_CHROME =
  theme.layout.gutter +
  theme.layout.avatar.sm +
  theme.space[3] +
  8 +
  theme.space[3] +
  theme.space[3] +
  theme.layout.gutter;

/**
 * The narrowest the sentence may become before the control moves underneath it: eight
 * em of the row's own type, which keeps "Ada started" on a line and the rest wrapping in
 * words rather than syllables. Scales with the text, so large type falls back sooner.
 */
export const MIN_SENTENCE_EM = 8;

/** Whether the control fits beside the sentence at this window width and text scale. */
export function followerActionFitsInline(windowWidth: number, fontScale: number) {
  const sentence = windowWidth - ROW_CHROME - followerActionWidth(fontScale);
  return sentence >= MIN_SENTENCE_EM * theme.typography.callout.fontSize * fontScale;
}
