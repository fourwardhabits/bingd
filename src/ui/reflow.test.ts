import { drawnSize, longestWord, longestWordFits, WORD_EM, captionAtWords } from './reflow';

/** L3l: the arithmetic that decides when words move under a picture. */
describe('reflow', () => {
  it('measures the longest run a line cannot break inside', () => {
    expect(longestWord('Alexandria')).toBe(10);
    expect(longestWord('  Ana   Li-Okafor ')).toBe(6);
    expect(longestWord('Alexandria Montgomery-Okonkwo')).toBe(10);
    expect(longestWord('Amélie')).toBe(6);
    expect(longestWord('')).toBe(0);
  });

  it('draws a token at the text size, honouring its own cap and never below 1x', () => {
    expect(drawnSize({ fontSize: 22 }, 1.6)).toBeCloseTo(35.2);
    expect(drawnSize({ fontSize: 22 }, 0.8)).toBe(22);
    expect(drawnSize({ fontSize: 34, maxFontSizeMultiplier: 1.3 }, 1.6)).toBeCloseTo(44.2);
  });

  it('agrees with QA: the two words that broke at 320pt × 1.6 fit at 1x', () => {
    // The profile card's name column at 320pt (gutters, card, 72pt photo, gap): 168pt.
    expect(longestWordFits('Alexandria', 168, 22 * 1.6)).toBe(false);
    expect(longestWordFits('Alexandria', 168, 22)).toBe(true);
    // The lead card's text column at 320pt (gutters, padding, 112pt poster, gap): 140pt.
    expect(longestWordFits('Challengers', 140, 22 * 1.6)).toBe(false);
    expect(longestWordFits('Challengers', 140, 22)).toBe(true);
    // At 390pt both fit at 1x.
    expect(longestWordFits('Challengers', 210, 22)).toBe(true);
  });

  it('errs wide of the serif’s measured advance (about 0.45 em)', () => {
    expect(WORD_EM).toBeGreaterThan(0.45);
  });
});

describe('captionAtWords (§68 D)', () => {
  // Search's Popular caption: 88pt wide at the 12pt caption.
  it('keeps "Dexter: Resurrection" whole across two lines at ordinary text', () => {
    expect(captionAtWords('Dexter: Resurrection', 88, 12)).toBe('Dexter: Resurrection');
  });

  it('ends at a word boundary with an ellipsis when a word cannot fit its line', () => {
    // At 1.3x text "Resurrection" no longer fits 88pt: it is not split inside the word.
    expect(captionAtWords('Dexter: Resurrection', 88, 12 * 1.3)).toBe('Dexter:…');
  });

  it('ends after two lines at the last whole word', () => {
    const caption = captionAtWords('The Only Living Boy in New York', 88, 12);
    expect(caption.endsWith('…')).toBe(true);
    expect('The Only Living Boy in New York'.startsWith(caption.slice(0, -1))).toBe(true);
    expect(
      caption
        .slice(0, -1)
        .trim()
        .split(' ')
        .every((word) => word.length > 0),
    ).toBe(true);
  });

  it('cuts only a first word wider than any line, with an ellipsis', () => {
    expect(captionAtWords('Supercalifragilisticexpialidocious', 88, 12)).toMatch(
      /^Supercalifr…$/,
    );
  });

  it('leaves a short title alone', () => {
    expect(captionAtWords('Dune', 88, 12)).toBe('Dune');
  });
});
