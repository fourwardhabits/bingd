import { Image } from 'expo-image';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { isProduction } from '@/lib/env';

import { RouteStatusBar } from '../appearance/RouteStatusBar';
import { MASTHEAD, PALETTES } from '../tokens/palettes';
import { HONEY } from '../tokens/wine';

import { createThemedStyles, useTheme } from '../tokens';
import { BrandMark } from './BrandMark';
import { Text } from './Text';
import { Wordmark } from './Wordmark';

export type LoadingScreenProps = {
  /** Shown under the wordmark. Only worth setting when the wait has a reason
   *  the user would recognise — "Signing you in", not "Loading". */
  message?: string;
  /**
   * Whether this wait asks for its status bar. Off for a route that is not on top (P17): the
   * title page loading under another screen must not restyle that screen's status bar.
   */
  statusBar?: boolean;
};

/**
 * The full-screen wait (design-system.md §8).
 *
 * For the cases where the app genuinely has nothing to show yet and does not
 * know the shape of what is coming: startup, session resolution, sign-in. A
 * list that *is* about to arrive gets `SkeletonRow` instead, because a skeleton
 * keeps the page still and this does not.
 *
 * This is the only *full-screen* indeterminate spinner, and it earns it by being the
 * wait whose length is genuinely unknown. Small inline `ActivityIndicator`s also appear
 * where only a footer or a step is pending — the Feed's and Activity's next-page footers
 * (`app/(tabs)/feed.tsx`, `ActivityPageFooter`), `RankedSummary` and `ImportScreen`.
 * Where the app knows the shape of what is coming it should draw that instead.
 *
 * It doubles as the visual handover from the native splash: same mark, same
 * background, so hiding one and showing the other is not a cut to a blank page.
 */
export function LoadingScreen({ message, statusBar = true }: LoadingScreenProps) {
  const theme = useTheme();
  const styles = useStyles();
  if (HONEY) {
    const ink = isProduction ? PALETTES.mastheadLight.role.symbol : MASTHEAD;
    const backgroundColor = isProduction ? MASTHEAD : PALETTES.mastheadLight.role.symbol;
    return (
      <View
        style={[styles.fill, { backgroundColor }]}
        accessible
        accessibilityRole="progressbar"
        accessibilityLabel={message ?? 'Loading'}
      >
        {statusBar ? <RouteStatusBar style={isProduction ? 'light' : 'dark'} /> : null}
        <Image
          testID="launch-symbol"
          source={isProduction
            ? require('../../../assets/brand/e1/launch/production-mark.png')
            : require('../../../assets/brand/e1/launch/preview-mark.png')}
          style={launch.mark}
          contentFit="contain"
          accessible={false}
        />
        <View style={launch.feedback}>
          <ActivityIndicator color={ink} />
          {message ? <Text variant="footnote" style={{ color: ink, textAlign: 'center' }}>{message}</Text> : null}
        </View>
      </View>
    );
  }
  return (
    <View
      style={styles.fill}
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={message ?? 'Loading'}
    >
      <View style={styles.tile}>
        <BrandMark size="lg" decorative />
      </View>

      <Wordmark size="sm" />

      <ActivityIndicator color={theme.semantic.action} />

      {message ? (
        <Text variant="footnote" tone="tertiary">
          {message}
        </Text>
      ) : null}
    </View>
  );
}

// Keep the same 240pt canvas and optical centre as expo-splash-screen.
const launch = StyleSheet.create({
  mark: { width: 240, height: 240, maxWidth: '100%', maxHeight: '100%' },
  feedback: { position: 'absolute', top: '50%', marginTop: 64, gap: 8, left: 16, right: 16 },
});

const TILE = 96;

const useStyles = createThemedStyles((theme) => ({
  fill: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: theme.surface.base,
    alignItems: 'center',
    justifyContent: 'center',
    gap: theme.space[4],
  },
  tile: {
    width: TILE,
    height: TILE,
    borderRadius: 20,
    backgroundColor: theme.surface.raised,
    alignItems: 'center',
    justifyContent: 'center',
    ...theme.elevation.e1,
  },
}));
