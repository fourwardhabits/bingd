import type { ReactNode } from 'react';
import { View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets, type Edge } from 'react-native-safe-area-context';

import { theme, createThemedStyles } from '../tokens';
import { HONEY } from '../tokens/wine';
import { MastheadCap } from './MastheadCap';
import { useStableBottomInset } from './use-stable-bottom-inset';

const DEFAULT_EDGES: readonly Edge[] = ['top', 'left', 'right'];

export type ScreenProps = {
  children: ReactNode;
  /** Airy surfaces (onboarding, comparison, reveal, share) centre their content. */
  airy?: boolean;
  /**
   * Keep the content clear of the bottom of the display.
   *
   * For screens with nothing under them. A screen inside the tab navigator
   * leaves this off, because the tab bar is already sized to `insets.bottom`
   * and paints its surface behind the system navigation bar — adding padding
   * here on top of that leaves a strip of Paper above the tab bar that content
   * is clipped at instead of scrolling under, which is the band the Android
   * navigation bar appeared to be sitting on.
   */
  includeBottomInset?: boolean;
  /**
   * Which edges get safe-area padding. Pass `[]` on a screen whose first
   * element is full-bleed artwork — the title page's hero has to reach the top
   * of the display, and a top inset would leave a Paper band above it.
   */
  edges?: readonly Edge[];
  /**
   * **A screen under the deep masthead** (§68, new layout): the top safe area takes the
   * masthead's colour and light status bar content, so the app header below it reaches the
   * top of the display. Ignored by the minimal layout and by a screen with no top edge.
   */
  masthead?: boolean;
};

export function Screen({
  children,
  airy = false,
  includeBottomInset = false,
  edges = DEFAULT_EDGES,
  masthead = false,
}: ScreenProps) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const cap = HONEY && masthead && edges.includes('top');
  return (
    <SafeAreaView
      style={styles.safe}
      edges={cap ? edges.filter((edge) => edge !== 'top') : edges}
    >
      {cap ? <MastheadCap height={insets.top} /> : null}
      {/**
       * **The keyboard subscription belongs to the screens that spend it, and no others.**
       *
       * `useStableBottomInset` listens to the keyboard, so calling it here would put two
       * listeners and a re-render per keyboard transition on *every* mounted `Screen` —
       * which is five tab roots, four of which pass `includeBottomInset={false}` and
       * discard the answer. Independent review's nit, and it is worth taking on the device
       * this pass is about: focusing Search should not re-render Collection.
       *
       * A branch rather than a conditional hook. Both arms render the same single view, so
       * the tree's shape does not depend on the prop.
       */}
      {includeBottomInset ? (
        <ClearedBottom airy={airy}>{children}</ClearedBottom>
      ) : (
        // Zero, not a token, when there is something below: whatever is below owns that
        // space. Scroll views set their own generous `contentContainerStyle` bottom
        // padding, which is the right place for it, because it scrolls.
        <View style={[styles.content, airy && styles.airy, styles.flush]}>{children}</View>
      )}
    </SafeAreaView>
  );
}

/**
 * The content of a screen with nothing beneath it, held clear of the bottom of the
 * display.
 *
 * **Stable across a keyboard, which is the founder's "the page behind the review sheet
 * jumps" fix** (physical iOS 1.0.1 build 8). The live inset moves when a keyboard opens —
 * iOS drops the home indicator from it, Android under edge-to-edge puts the IME in it —
 * so this padding changed while a sheet in front of the page was being typed into, the
 * page's scroll view was resized underneath a reader who was not touching it, and the
 * content slid. See `use-stable-bottom-inset.ts` for the whole trace; this is its only
 * caller.
 */
function ClearedBottom({ airy, children }: { airy: boolean; children: ReactNode }) {
  const styles = useStyles();
  const bottomInset = useStableBottomInset();

  return (
    <View
      style={[
        styles.content,
        airy && styles.airy,
        { paddingBottom: Math.max(bottomInset, theme.space[4]) },
      ]}
    >
      {children}
    </View>
  );
}

const useStyles = createThemedStyles((theme) => ({
  safe: { flex: 1, backgroundColor: theme.surface.base },
  content: { flex: 1 },
  flush: { paddingBottom: 0 },
  airy: {
    justifyContent: 'center',
    gap: theme.space[8],
    paddingHorizontal: theme.layout.gutter,
  },
}));
