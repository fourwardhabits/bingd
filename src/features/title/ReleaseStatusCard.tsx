import { Ionicons } from '@expo/vector-icons';
import { View } from 'react-native';

import { Text } from '@/ui/components';
import { createThemedStyles, useTheme } from '@/ui/tokens';

import type { ReleaseStatus } from './release-status';

/**
 * **The one upcoming-release notice on a movie's title page** (founder brief, 2026-11-29).
 *
 * A compact Parchment well with the release sentence in it — "Coming December 19, 2026",
 * "Coming in 2027" or "Release date to be announced" — and nothing else.
 *
 * It has no action and never a Watchlist control: the page's own Watchlist button is the
 * one place that lives. `status` comes from `useReleaseStatus`; a null status means the
 * caller does not render the card at all.
 *
 * Nothing here explains a missing runtime or any other blank: the sentence is the
 * explanation, and the founder asked for no second one.
 */
export function ReleaseStatusCard({ status }: { status: ReleaseStatus }) {
  const theme = useTheme();
  const styles = useStyles();
  return (
    <View
      style={styles.card}
      testID="release-status"
      accessibilityRole="summary"
    >
      <Ionicons
        name="calendar-outline"
        size={theme.layout.icon.sm}
        color={theme.text.secondary}
        accessibilityElementsHidden
        importantForAccessibility="no"
      />
      <Text variant="callout" style={styles.label} testID="release-status-label">
        {status.label}
      </Text>
    </View>
  );
}

const useStyles = createThemedStyles((theme) => ({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.space[3],
    minHeight: 44,
    paddingHorizontal: theme.space[4],
    paddingVertical: theme.space[2],
    borderRadius: theme.radius.card,
    backgroundColor: theme.surface.sunken,
  },
  label: { flex: 1 },
}));
