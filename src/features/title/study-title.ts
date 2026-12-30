import { longestWordFits } from '@/ui/reflow';
import { lineBox } from '@/ui/tokens/typography';

// Two sizes per viewport. Aim for two lines, then let the full name wrap.
// Playfair Display Bold has 1082 ascent and 251 descent per 1000 units.
export const STUDY_TITLE_SIZE = 44;
export const STUDY_TITLE_LINE = 52;
export const STUDY_TITLE_FLOOR = 28;
export const STUDY_TITLE_LINES = 2;
/** The site's tracking at ordinary text sizes, in ems. */
export const STUDY_TITLE_TRACKING = -0.05;
/** The tracking at an enlarged text size, in ems. */
export const STUDY_TITLE_TRACKING_LARGE = -0.02;
/**
 * Playfair's average glyph, untracked, as a share of the size: measured 0.495 across *Blade
 * Runner 2049*, 0.508 across the lower-case alphabet.
 */
const AVERAGE_EM = 0.5;

/** A name's estimated width on one line at `size` with `tracking` (ems). */
export function estimatedLineWidth(name: string, size: number, tracking: number): number {
  return [...name].length * (AVERAGE_EM + tracking) * size;
}

export function studyTitleType({
  name,
  width,
  fontScale,
  maxScale,
  inset = 19,
}: {
  name: string;
  width: number;
  fontScale: number;
  /** The name's own text-size cap (`maxFontSizeMultiplier`). */
  maxScale: number;
  inset?: number;
}) {
  const column = width - inset * 2;
  const scale = Math.min(Math.max(fontScale, 1), maxScale);
  const large = fontScale > 1;
  const tracking = large ? STUDY_TITLE_TRACKING_LARGE : STUDY_TITLE_TRACKING;
  const standard = Math.min(48, Math.max(34, Math.round((STUDY_TITLE_SIZE * width) / 390)));
  const compact = Math.max(STUDY_TITLE_FLOOR, Math.round(standard * 36 / 44));
  // Estimate whole words once. No hidden measurement view or resize after first paint.
  const drawn = standard * scale;
  let lines = 1;
  let lineWidth = 0;
  const space = estimatedLineWidth(' ', drawn, tracking);
  for (const word of name.trim().split(/\s+/)) {
    const wordWidth = estimatedLineWidth(word, drawn, tracking);
    if (lineWidth && lineWidth + space + wordWidth > column) {
      lines++;
      lineWidth = 0;
    }
    lineWidth += (lineWidth ? space : 0) + wordWidth;
  }
  const size = lines > STUDY_TITLE_LINES || !longestWordFits(name, column, drawn)
    ? compact
    : standard;
  const tight = Math.round((size * STUDY_TITLE_LINE) / STUDY_TITLE_SIZE);
  return {
    fontSize: size,
    lineHeight: lineBox({ tight, android: Math.ceil(size * 1.333) }),
    letterSpacing: Math.round(size * tracking * 100) / 100,
  };
}

/**
 * **The open title head's visual gaps** (P17, owner review). Measured from the faces' own
 * metrics rather than from line boxes, which is where the doubled allowances came from:
 * Figtree's caps start 5.5pt into a 14/20 line and stop 4.7pt above its foot; Playfair's
 * start `0.086·size + 6` into the study's title line (its tight line plus Android's 6).
 *
 * - art → the rank line (`#3 in Movies`): 15pt to its cap tops;
 * - rank line → the Playfair title: 13pt from its baseline to the title's caps;
 * - no rank line: the title takes the rank's 15pt itself, so no empty slot is left.
 *
 * Every allowance scales with the reader's text size, so the gaps only grow at large text
 * and two lines never collide.
 */
export const STUDY_HEAD_GAP = 15;
export const STUDY_RANK_TO_TITLE = 13;
/** `ImmersiveHero`'s open module already starts this far under the art. */
const OPEN_MODULE_TOP = 4;
const RANK_CAP_TOP = 5.5;
const RANK_FOOT = 4.7;

export const studyTitleCapTop = (size: number) => 0.086 * size + 6;

export function studyHeadSpacing({
  hasRank,
  titleSize,
  fontScale,
  titleMaxScale,
  identityGap,
}: {
  hasRank: boolean;
  /** `studyTitleType`'s size, before the reader's text scale. */
  titleSize: number;
  fontScale: number;
  titleMaxScale: number;
  /** The gap the identity column already puts between its lines. */
  identityGap: number;
}) {
  const textScale = Math.max(fontScale, 1);
  const titleScale = Math.min(textScale, titleMaxScale);
  const titleCap = studyTitleCapTop(titleSize * titleScale);
  const lead = hasRank
    ? STUDY_HEAD_GAP - OPEN_MODULE_TOP - RANK_CAP_TOP * textScale
    : STUDY_HEAD_GAP - OPEN_MODULE_TOP - titleCap;
  return {
    /** Above the identity column's first line. */
    paddingTop: Math.round(Math.max(0, lead)),
    /** Under the rank line: negative, taking back the two lines' own leading. */
    rankMarginBottom: hasRank
      ? Math.round(STUDY_RANK_TO_TITLE - RANK_FOOT * textScale - identityGap - titleCap)
      : 0,
  };
}
