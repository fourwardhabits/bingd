import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { Button, Text } from '@/ui/components';
import { theme } from '@/ui/tokens';

/**
 * The bottom of a paged wall when its next page is in trouble (L1e, §65.2 #06).
 *
 * The titles above stay where they are; this is the one explicit way to ask for the page
 * that failed. Nothing else retries it — not scrolling, not a filter's auto-advance — so a
 * dead connection costs one request per press rather than one per scroll event.
 *
 * Spacing only; colour comes from `Text` and `Button`, so the same file draws in the
 * minimal layout and in both appearances of the new one.
 */
export function NextPageFooter({
  what,
  failed,
  retrying,
  onRetry,
}: {
  /** What the wall holds, for the sentence and the hint: "Top Rated titles". */
  what: string;
  failed: boolean;
  retrying: boolean;
  onRetry: () => void;
}) {
  if (retrying) {
    return (
      <View
        style={styles.footer}
        testID="wall-next-page-retrying"
        accessible
        accessibilityLabel={`Loading more ${what}`}
      >
        <ActivityIndicator />
      </View>
    );
  }
  if (!failed) return null;
  return (
    <View style={styles.footer} testID="wall-next-page-failed" accessibilityLiveRegion="polite">
      <Text variant="footnote" tone="secondary" style={styles.line}>
        {`Could not load more ${what}.`}
      </Text>
      <Button
        label="Try again"
        kind="secondary"
        size="sm"
        accessibilityHint={`Loads the next ${what}`}
        onPress={onRetry}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  footer: { alignItems: 'center', gap: theme.space[2], paddingVertical: theme.space[4] },
  line: { textAlign: 'center' },
});
