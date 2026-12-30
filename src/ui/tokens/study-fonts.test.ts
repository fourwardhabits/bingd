import { createHash } from 'crypto';
import { readFileSync, existsSync } from 'fs';
import { join } from 'path';

import { fontFile } from '@/test-utils/font-files';

import { fontFamily, STUDY_LINES, typography } from './typography';
import { HONEY } from './wine';

/**
 * §68 (Suraj's U4 review, site v9): the study fonts in the new layout only, bundled
 * unmodified with their OFL notices, and line boxes with room on Android.
 */
const root = process.cwd();
const read = (file: string) => readFileSync(join(root, file));

// Hashes of the reference bundle (bingd-S68-Site-References.zip, fonts/), unmodified.
const REFERENCE: Record<string, string> = {
  'Block.ttf': '26ad0d77404141ff7af714353cdf23c980841829dd270fc26e6c2dfcf654bd6d',
  'Figtree500.ttf': 'f8a90c01bc4c31aa84be5cbff3e80784bfc0da37e5aaa23eb9e05108b9ba0ece',
  'Figtree700.ttf': '88aad0bfccf47bc631abd1351a0c815be98edf58c2c8706f72deb24a531639d6',
  'PlayfairDisplay_400Regular.ttf':
    '861f838d481d28cbbd4793e45dc02f01d04c81e06ed98ab2779ca152ace9f27b',
  'figtree-OFL.txt': '140d37233e7f3ce7313798befa9600893bcceaf41a55fa0fa5ad52f7f657a268',
  'lilitaone-OFL.txt': '255d5debbb80eb2ea762644311f266a279e8778f00156655a516e2b7781a63e1',
  'playfairdisplay-OFL.txt': '566be814f8e96e93dfa16101331557eb6b5467e9e03f627c0910fe93ca12300e',
};

/** The face's own line: hhea ascent plus descent, in em. */
function naturalLine(file: string): number {
  const font = read(file);
  const tables: Record<string, number> = {};
  for (let i = 0; i < font.readUInt16BE(4); i++) {
    tables[font.toString('latin1', 12 + 16 * i, 16 + 16 * i)] = font.readUInt32BE(20 + 16 * i);
  }
  const unitsPerEm = font.readUInt16BE(tables.head! + 18);
  const ascent = font.readInt16BE(tables.hhea! + 4);
  const descent = font.readInt16BE(tables.hhea! + 6);
  return (ascent - descent) / unitsPerEm;
}

describe('the study fonts', () => {
  it('are the reference files, unmodified, each with its licence', () => {
    for (const [name, sha] of Object.entries(REFERENCE)) {
      const file = `assets/fonts/study/${name}`;
      expect(existsSync(join(root, file))).toBe(true);
      expect(createHash('sha256').update(read(file)).digest('hex')).toBe(sha);
    }
    for (const notice of ['figtree-OFL.txt', 'lilitaone-OFL.txt', 'playfairdisplay-OFL.txt']) {
      expect(read(`assets/fonts/study/${notice}`).toString()).toContain(
        'SIL Open Font License, Version 1.1',
      );
    }
  });

  it('draw the new layout; the minimal layout keeps Inter and DM Serif', () => {
    if (HONEY) {
      expect(fontFamily).toMatchObject({
        serif: 'PlayfairDisplay_400Regular',
        sans: 'Figtree_500Medium',
        sansMedium: 'Figtree_500Medium',
        sansSemibold: 'Figtree_700Bold',
        block: 'LilitaOne_400Regular',
      });
      expect(typography.title2).toMatchObject({
        fontSize: 22,
        lineHeight: 25.3,
        letterSpacing: -0.44,
      });
      expect(typography.title3).toMatchObject({
        fontSize: 21,
        lineHeight: 23.1,
        letterSpacing: -0.21,
      });
      expect(typography.scoreDisplay).toMatchObject({
        fontFamily: 'LilitaOne_400Regular',
        fontSize: 30,
      });
      // P17: every badge numeral in the same face.
      expect(typography.score.fontFamily).toBe('LilitaOne_400Regular');
    } else {
      expect(fontFamily).toMatchObject({
        serif: 'DMSerifDisplay_400Regular',
        sans: 'Inter_400Regular',
        sansMedium: 'Inter_500Medium',
        sansSemibold: 'Inter_600SemiBold',
      });
      expect(typography.title2).toEqual({
        fontFamily: 'DMSerifDisplay_400Regular',
        fontSize: 22,
        lineHeight: 28,
      });
      expect(typography.scoreDisplay.fontFamily).toBe('Inter_600SemiBold');
      expect(typography.score.fontFamily).toBe('Inter_600SemiBold');
    }
  });

  it('give Android a line box at least the face’s own height', () => {
    const faces = {
      title2: { file: fontFile('PlayfairDisplay_400Regular'), size: 22 },
      title3: { file: fontFile('PlayfairDisplay_400Regular'), size: 21 },
      scoreDisplay: { file: fontFile('LilitaOne_400Regular'), size: 30 },
      cardTitle: { file: fontFile('Figtree_700Bold'), size: 14 },
      chip: { file: fontFile('Figtree_700Bold'), size: 14 },
    };
    for (const [role, { file, size }] of Object.entries(faces)) {
      const line = STUDY_LINES[role as keyof typeof STUDY_LINES];
      expect(line.android).toBeGreaterThanOrEqual(naturalLine(file) * size);
      expect(line.android).toBeGreaterThan(line.tight);
    }
  });
});
