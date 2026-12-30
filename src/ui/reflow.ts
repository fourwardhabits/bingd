import type { TextStyle } from 'react-native';

/**
 * **Whether a word would have to break to fit a column** (§65 L3l: 320pt at 1.6x text).
 *
 * A name or a title set beside a picture gets the column the picture leaves. At a narrow
 * width with large text, one word can be wider than that column, and React Native then
 * breaks it mid-word: QA saw "Alexandri / a" beside a profile photo and "Challeng / ers"
 * beside the lead poster, in both themes. The cure is to move the words under the
 * picture, but only then. At regular widths and sizes the row is exactly as it was.
 *
 * An estimate, deliberately on the wide side. The serif's measured mixed-case advance is
 * about 0.45 em a character, so 0.56 errs toward stacking a little early. Both layouts
 * are correct; only the broken word is wrong.
 */
export const WORD_EM = 0.56;

/**
 * The longest unbreakable run, in characters (code points). A space or a hyphen is where a
 * line may already break ("Montgomery-" / "Okonkwo"), so neither is part of a word here.
 */
export function longestWord(text: string): number {
  return text
    .trim()
    .split(/[\s\-\u2010\u2013]+/)
    .reduce((longest, word) => Math.max(longest, [...word].length), 0);
}

/** The size a type token is drawn at under `fontScale`, honouring its own cap. */
export function drawnSize(
  token: TextStyle & { maxFontSizeMultiplier?: number },
  fontScale: number,
) {
  const cap = token.maxFontSizeMultiplier ?? Infinity;
  return (token.fontSize ?? 17) * Math.min(Math.max(fontScale, 1), cap);
}

/** Whether every word of `text` fits a `column` points wide at `fontSize` points. */
export function longestWordFits(text: string, column: number, fontSize: number): boolean {
  return longestWord(text) * fontSize * WORD_EM <= column;
}

/**
 * **A caption that breaks only between words** (§68 D, Search's Popular captions).
 *
 * Android breaks a word that is wider than its line inside the word: "Dexter: Res / urrection"
 * under an 88pt poster. Laid out here first, a word at a time, against a deliberately wide
 * estimate (`em`): the caption keeps whole words on at most `lines` lines and ends at the
 * last word that fits with an ellipsis. A first word too wide for any line is the one case
 * that has to be cut, and it ends in an ellipsis too. The full title stays the spoken label.
 */
export function captionAtWords(
  text: string,
  column: number,
  fontSize: number,
  lines = 2,
  em = 0.58,
): string {
  const capacity = Math.max(1, Math.floor(column / (fontSize * em)));
  const words = text.trim().split(/\s+/).filter(Boolean);
  const drawn: string[] = [];
  let line = '';
  for (const [index, word] of words.entries()) {
    const next = line ? `${line} ${word}` : word;
    if ([...next].length <= capacity) {
      line = next;
      continue;
    }
    // The word does not fit beside what is on this line: it starts the next one.
    if (line) drawn.push(line);
    line = word;
    const out = drawn.length >= lines || [...word].length > capacity;
    if (out) {
      if (drawn.length === 0) return `${[...word].slice(0, capacity - 1).join('')}…`;
      const kept = drawn.slice(0, lines);
      return `${kept.join(' ')}…`;
    }
    if (index === words.length - 1) break;
  }
  if (line) drawn.push(line);
  if (drawn.length <= lines) return drawn.join(' ');
  return `${drawn.slice(0, lines).join(' ')}…`;
}
