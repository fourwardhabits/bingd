import { View } from 'react-native';

import { useAccentStep } from './blend';
import type { TitleAccent } from './pair';

/**
 * **The subtle wash where the hero meets the page** (§65.4.5).
 *
 * A narrow gradient at the artwork's lower edge, clear at the top and the accent's wash at
 * the edge, filling the slot each hero gives it inside its own frame: on the
 * immersive page the title card covers its lower part (the card is opaque, so no reading
 * text is ever on it), on the classic page every word is below the frame. Never on the top
 * controls' scrim. Nothing without an accent.
 */
export function TitleAccentWash({
  accent,
  animate,
}: {
  accent: TitleAccent | null;
  animate: boolean;
}) {
  const t = useAccentStep(accent?.wash ?? null, animate);
  if (!accent || t === 0) return null;
  return (
    <View
      testID="title-accent-wash"
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        opacity: t,
        experimental_backgroundImage: `linear-gradient(to bottom, transparent, ${accent.wash})`,
      }}
    />
  );
}
