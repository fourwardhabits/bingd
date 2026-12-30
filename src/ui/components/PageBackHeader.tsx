import { Ionicons } from '@expo/vector-icons';
import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';

import { createThemedStyles, useTheme } from '../tokens';
import { Text } from './Text';

export type PageBackHeaderProps = {
  /** The page's name, read as its header. */
  title: string;
  /** Closes the page; Android Back does the same through the page's own handler. */
  onBack: () => void;
  /** What the back control says, when "Back" alone would not (`Back to the feed`). */
  backLabel?: string;
  /** One control at the right of the bar: a menu, a Done. Never a second way back. */
  accessory?: ReactNode;
  testID?: string;
};

/**
 * **The full-page sheets' compact bar** (P17, owner review): a 44pt back chevron, the
 * page's name beside it in the headline face, and at most one control at the right. It
 * replaces a sheet's drag handle, large title and ✕ where the sheet became a page
 * (comments, logging a watch, the comparison, all reviews), so every such page is left the
 * same way and none has a redundant Close.
 */
export function PageBackHeader({
  title,
  onBack,
  backLabel = 'Back',
  accessory,
  testID = 'page-back-header',
}: PageBackHeaderProps) {
  const styles = useStyles();
  const theme = useTheme();
  return (
    <View style={styles.bar} testID={testID}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={backLabel}
        onPress={onBack}
        style={({ pressed }) => [styles.back, pressed && styles.pressed]}
        testID={`${testID}-back`}
      >
        <Ionicons name="chevron-back" size={theme.layout.icon.md} color={theme.text.primary} />
      </Pressable>
      <Text
        variant="headline"
        accessibilityRole="header"
        numberOfLines={1}
        maxFontSizeMultiplier={1.5}
        style={styles.title}
      >
        {title}
      </Text>
      {accessory ? <View style={styles.accessory}>{accessory}</View> : null}
    </View>
  );
}

const useStyles = createThemedStyles((theme) => ({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: theme.layout.minTapTarget,
    paddingLeft: theme.layout.gutter - theme.space[2],
    paddingRight: theme.layout.gutter,
    gap: theme.space[1],
  },
  // The whole 44pt square answers; the chevron sits 8pt in, on the page's text line.
  back: {
    width: theme.layout.minTapTarget,
    height: theme.layout.minTapTarget,
    alignItems: 'flex-start',
    justifyContent: 'center',
    paddingLeft: theme.space[1],
  },
  title: { flex: 1, minWidth: 0 },
  accessory: { flexShrink: 0 },
  pressed: { opacity: 0.6 },
}));
