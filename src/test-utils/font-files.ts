import { fontFamily } from '@/ui/tokens/typography';

/**
 * **The file behind a font family**, for tests that measure a label against the face that
 * is actually drawn (§68): Inter and DM Serif in the minimal layout, the study fonts in
 * the new one. Paths are relative to the project root.
 */
const FILES: Record<string, string> = {
  Inter_400Regular: 'node_modules/@expo-google-fonts/inter/400Regular/Inter_400Regular.ttf',
  Inter_500Medium: 'node_modules/@expo-google-fonts/inter/500Medium/Inter_500Medium.ttf',
  Inter_600SemiBold: 'node_modules/@expo-google-fonts/inter/600SemiBold/Inter_600SemiBold.ttf',
  DMSerifDisplay_400Regular:
    'node_modules/@expo-google-fonts/dm-serif-display/400Regular/DMSerifDisplay_400Regular.ttf',
  PlayfairDisplay_400Regular: 'assets/fonts/study/PlayfairDisplay_400Regular.ttf',
  Figtree_500Medium: 'assets/fonts/study/Figtree500.ttf',
  Figtree_700Bold: 'assets/fonts/study/Figtree700.ttf',
  LilitaOne_400Regular: 'assets/fonts/study/Block.ttf',
};

export function fontFile(family: string): string {
  const file = FILES[family];
  if (!file) throw new Error(`No font file is known for ${family}`);
  return file;
}

/** The face drawn for a role in the layout under test. */
export const drawnFile = (role: keyof typeof fontFamily) => fontFile(fontFamily[role]);
