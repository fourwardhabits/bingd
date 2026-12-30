import { StyleSheet, View } from 'react-native';

import { Button, Text } from '@/ui/components';
import { theme } from '@/ui/tokens';

/**
 * **The line over a wall whose refresh failed** (L1l).
 *
 * The titles below stay where they are: they are the last wall that arrived, and taking them
 * away would turn a failed refresh into a blank screen. What changes is that the screen says
 * so, and offers the read again. A pull asks the same (`app/(tabs)/recommendations.tsx`).
 *
 * Spacing only from the theme's scale, so it sits in either layout without a layout of its own.
 */
export function WallRefreshNotice({
  what,
  onRetry,
}: {
  /** What the wall holds, for the sentence and the hint: "recommendations". */
  what: string;
  onRetry: () => void;
}) {
  return (
    <View style={styles.notice} testID="wall-refresh-failed" accessibilityLiveRegion="polite">
      <Text variant="footnote" tone="secondary" style={styles.line}>
        {`Could not refresh ${what}. Showing the last ones loaded.`}
      </Text>
      <Button
        label="Try again"
        kind="secondary"
        size="sm"
        accessibilityHint={`Loads ${what} again`}
        onPress={onRetry}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  notice: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: theme.space[2],
    paddingHorizontal: theme.space[4],
    paddingVertical: theme.space[2],
  },
  // Takes the row's width when the button has to wrap under it (narrow, large text).
  line: { flexGrow: 1, flexShrink: 1, flexBasis: 160 },
});
