import { Image } from 'expo-image';
import { StyleSheet, View, useWindowDimensions } from 'react-native';

import {
  createThemedStyles,
  creamAlpha,
  useTheme,
  wineSurfaceTheme,
} from '@/ui/tokens';

/**
 * The shelf matches the light canvas. Keep the tilted posters and the same fluted
 * rhythm, with a shallow shadow on paper. No sampled poster tint on light surfaces.
 * This layer never intercepts the heading, poster touches or accessibility.
 */
export const RIB_WIDTH = 14;
/** A short fade entirely below the poster rail. */
export const GLASS_FADE = 30;
// Start the fade after the tilted poster rail, keeping the next heading close.
export const TRENDING_BAND_FOOT = GLASS_FADE + 2.5;
export const ART_OPACITY = 0.05;
/** The Wine wash over the art. */
export const WASH = 0.6;
/** The most of any pixel the art can be: 2%, a lift, never a cast. */
export const ART_SHARE = ART_OPACITY * (1 - WASH);
/**
 * **How hard a flute is** (U4 review: the ribs read stronger than the study). The shade at a
 * flute's two edges and the cream of its crest. Measured across a poster-free band, the
 * direction image's Light Wine shelf (and site v9's Dark) modulate about 34–36% of their
 * own brightness; this shelf is darker, because no poster may lift it, so its flutes are
 * set by that ratio rather than by the study's absolute levels: 0.24 and 0.05, where 0.28
 * and 0.06 measured 40%.
 */
export const RIB_SHADE = 0.24;
export const RIB_CREST = 0.05;
export const PAPER_SHADE = 0.075;

export function TrendingGlass({ uri }: { uri: string | null }) {
  const page = useTheme();
  const styles = useStyles();
  const { width } = useWindowDimensions();
  const ribs = Math.ceil(width / RIB_WIDTH);
  return (
    <View
      style={[StyleSheet.absoluteFill, styles.base]}
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      testID="trending-glass"
    >
      {uri && page.scheme === 'dark' ? (
        <Image
          source={{ uri }}
          recyclingKey={`${uri}#glass`}
          contentFit="cover"
          blurRadius={30}
          style={[StyleSheet.absoluteFill, styles.art]}
          accessibilityIgnoresInvertColors
          testID="trending-glass-art"
        />
      ) : null}
      {page.scheme === 'dark' ? (
        <View style={[StyleSheet.absoluteFill, styles.wash]} testID="trending-glass-veil" />
      ) : null}
      <View style={[StyleSheet.absoluteFill, styles.ribs]} testID="trending-glass-ribs">
        {Array.from({ length: ribs }, (_, index) => (
          <View key={index} style={styles.rib} />
        ))}
      </View>
      {page.scheme === 'light' ? (
        <View testID="trending-heading-fade" style={{
          position: 'absolute', top: 0, left: 0, right: 0, height: 72,
          experimental_backgroundImage: `linear-gradient(to bottom, ${page.surface.base} 0%, ${page.fade(0.85)} 45%, ${page.fade(0)} 100%)`,
        }} />
      ) : null}
      <View
        style={[
          styles.fade,
          { experimental_backgroundImage: fadeTo(page.surface.base, page.fade) },
        ]}
        testID="trending-glass-fade"
      />
    </View>
  );
}

const fadeTo = (base: string, fade: (alpha: number) => string) =>
  `linear-gradient(to bottom, ${fade(0)}, ${fade(0.08)} 20%, ${fade(0.46)} 50%, ${fade(0.9)} 80%, ${base})`;

const useStyles = createThemedStyles((theme) => {
  const shelf = wineSurfaceTheme('shelf', theme.scheme === 'dark' ? 'dark' : 'light');
  const edge = shelf.ink(theme.scheme === 'dark' ? RIB_SHADE : PAPER_SHADE);
  const crest = theme.scheme === 'dark' ? creamAlpha(RIB_CREST) : shelf.ink(0);
  return {
    base: { backgroundColor: shelf.surface.base },
    art: { opacity: ART_OPACITY },
    wash: { backgroundColor: shelf.fade(WASH) },
    ribs: { flexDirection: 'row', overflow: 'hidden' },
    rib: {
      width: RIB_WIDTH,
      experimental_backgroundImage: `linear-gradient(to right, ${edge}, ${shelf.ink(0)} 30%, ${crest} 50%, ${shelf.ink(0)} 70%, ${edge})`,
    },
    fade: { position: 'absolute', left: 0, right: 0, bottom: 0, height: GLASS_FADE * 1.1 },
  };
});
