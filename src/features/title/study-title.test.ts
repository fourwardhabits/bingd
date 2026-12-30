import {
  estimatedLineWidth,
  STUDY_TITLE_FLOOR,
  STUDY_TITLE_LINE,
  STUDY_TITLE_SIZE,
  STUDY_TITLE_TRACKING,
  STUDY_TITLE_TRACKING_LARGE,
  studyHeadSpacing,
  studyTitleCapTop,
  studyTitleType,
} from './study-title';

/**
 * The new layout's title name (§68 D3, site v9 Title): Playfair at about 44 on 52 at 390,
 * tightly tracked, scaled with the width, stepped down for a long name, never below 28.
 */
describe('the study title size', () => {
  const at = (name: string, width: number, fontScale = 1) =>
    studyTitleType({ name, width, fontScale, maxScale: 1.3 });

  it('is 44 on 52 at 390, tracked at -0.05 em as the site tracks it', () => {
    const type = at('Inception', 390);
    expect(type.fontSize).toBe(STUDY_TITLE_SIZE);
    expect(STUDY_TITLE_SIZE).toBe(44);
    expect([STUDY_TITLE_LINE, 59]).toContain(type.lineHeight);
    expect(STUDY_TITLE_TRACKING).toBe(-0.05);
    expect(type.letterSpacing).toBe(-2.2);
    // Responsive: the tracking follows the size.
    expect(at('Inception', 320).letterSpacing).toBe(-1.8);
  });

  it('puts Blade Runner 2049 on one line between 19pt insets at 390, which -0.02 em did not', () => {
    const name = 'Blade Runner 2049';
    const type = at(name, 390);
    const column = 390 - 2 * 19;
    expect(type.fontSize).toBe(44);
    expect(
      estimatedLineWidth(name, type.fontSize, type.letterSpacing / type.fontSize),
    ).toBeLessThanOrEqual(column);
    // The D3 tracking: 2049 went to a line of its own (355.4 measured, 352 to fit).
    expect(estimatedLineWidth(name, 44, -0.02)).toBeGreaterThan(column);
  });

  it('gives enlarged text back its room: -0.02 em, the whole name wrapping', () => {
    const name = 'Blade Runner 2049';
    const large = at(name, 390, 1.3);
    expect(STUDY_TITLE_TRACKING_LARGE).toBe(-0.02);
    expect(large.letterSpacing).toBe(Math.round(large.fontSize * -0.02 * 100) / 100);
    expect(large.fontSize).toBeGreaterThanOrEqual(STUDY_TITLE_FLOOR);
  });

  it('follows the width, within 34 and 48', () => {
    expect(at('Inception', 320).fontSize).toBe(36);
    expect(at('Inception', 430).fontSize).toBe(48);
    expect(at('Up', 280).fontSize).toBe(34);
    expect(at('Up', 1024).fontSize).toBe(48);
  });

  it('uses one smaller size for long titles and preserves larger text settings', () => {
    for (const name of [
      'Spider-Man: Across the Spider-Verse',
      'Dr. Strangelove or: How I Learned to Stop Worrying and Love the Bomb',
      'Supercalifragilisticexpialidocious',
    ]) {
      expect(at(name, 390).fontSize).toBe(36);
      expect(at(name, 320).fontSize).toBe(29);
    }
    expect(at('Marty Supreme', 390).fontSize).toBe(44);
    expect(at('Marty Supreme', 390).lineHeight).toBeGreaterThanOrEqual(52);
    expect(at('A very very very very very very very long title', 280).fontSize).toBe(STUDY_TITLE_FLOOR);
  });

  it('uses the same compact size past the text scale cap', () => {
    const name = 'Eternal Sunshine of the Spotless Mind';
    expect(at(name, 390, 1.3).fontSize).toBe(36);
    expect(at(name, 390, 2)).toEqual(at(name, 390, 1.3));
  });
});

/**
 * **The open title head's measured gaps** (P17). Art → `#3 in Movies` 14–16pt to its caps;
 * that line → the Playfair title 4–6pt; no rank line, the title itself 14–16pt from the art.
 * Restated from the faces (Figtree 14/20: caps 5.5pt in, foot 4.7pt under the baseline;
 * Playfair caps `0.086·size + 6` into the study line), so a changed allowance shows here.
 */
describe('studyHeadSpacing', () => {
  const MODULE_TOP = 4;
  const GAP = 4;
  const visual = (size: number, fontScale: number, maxScale = 1.3) => {
    const s = Math.max(fontScale, 1);
    const titleCap = studyTitleCapTop(size * Math.min(s, maxScale));
    const ranked = studyHeadSpacing({ hasRank: true, titleSize: size, fontScale, titleMaxScale: maxScale, identityGap: GAP });
    const bare = studyHeadSpacing({ hasRank: false, titleSize: size, fontScale, titleMaxScale: maxScale, identityGap: GAP });
    return {
      artToRank: MODULE_TOP + ranked.paddingTop + 5.5 * s,
      rankToTitle: 4.7 * s + GAP + ranked.rankMarginBottom + titleCap,
      artToTitle: MODULE_TOP + bare.paddingTop + titleCap,
      bareRankMargin: bare.rankMarginBottom,
    };
  };

  it.each([34, 40, 44, 48])('puts 14–16pt above the rank line and 12–14pt under it at %ipt', (size) => {
    const gaps = visual(size, 1);
    expect(gaps.artToRank).toBeGreaterThanOrEqual(14);
    expect(gaps.artToRank).toBeLessThanOrEqual(16);
    expect(gaps.rankToTitle).toBeGreaterThanOrEqual(12);
    expect(gaps.rankToTitle).toBeLessThanOrEqual(14);
  });

  it('keeps no empty slot when there is no rank line', () => {
    const gaps = visual(44, 1);
    expect(gaps.artToTitle).toBeGreaterThanOrEqual(14);
    expect(gaps.artToTitle).toBeLessThanOrEqual(16);
    expect(gaps.bareRankMargin).toBe(0);
  });

  it.each([1.3, 1.6, 2])('only opens the gaps at %sx text, never closing them', (scale) => {
    const gaps = visual(34, scale);
    expect(gaps.artToRank).toBeGreaterThanOrEqual(14);
    expect(gaps.rankToTitle).toBeGreaterThanOrEqual(4);
    expect(gaps.artToTitle).toBeGreaterThanOrEqual(14);
  });
});
