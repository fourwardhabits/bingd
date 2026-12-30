import * as Router from 'expo-router';
import { RouteStatusBar } from '@/ui/appearance/RouteStatusBar';
import { View } from 'react-native';

import { MASTHEAD } from '../tokens';

/**
 * Whether this screen is the one showing. Resolved once: where the router offers no focus
 * hook (a test's partial mock), the screen counts as showing.
 */
const useShowing: () => boolean =
  typeof Router.useIsFocused === 'function' ? Router.useIsFocused : () => true;

/**
 * **The masthead under the status bar** (§68, new layout): the top safe area in the deep
 * masthead's colour, so the app header's cinema red reaches the top of the display with no
 * Paper strip above it, and light status bar content while this screen is the one showing.
 * A pushed page with a Paper header unmounts nothing here; its own focus decides, so it
 * keeps the page's status bar.
 */
export function MastheadCap({ height }: { height: number }) {
  const showing = useShowing();
  return (
    <>
      {showing ? <RouteStatusBar style="light" /> : null}
      <View style={{ height, backgroundColor: MASTHEAD }} testID="masthead-cap" />
    </>
  );
}
