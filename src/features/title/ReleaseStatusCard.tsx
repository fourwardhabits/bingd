import { Ionicons } from '@expo/vector-icons';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { Text } from '@/ui/components';
import { theme } from '@/ui/tokens';

import type { ReleaseStatus } from './release-status';

/**
 * **The one upcoming-release notice on a movie's title page** (founder brief, 2026-11-29).
 *
 * A compact Parchment well with the release sentence in it — "Coming December 19, 2026",
 * "Coming in 2027" or "Release date to be announced" — and room on its trailing edge for one
 * action.
 *
 * ---------------------------------------------------------------------------
 * THE CONTRACT WITH THE NOTIFICATIONS WORKSTREAM
 *
 * `action` is the slot for **Remind me**, which that workstream owns. This component draws
 * whatever it is given there and nothing when it is given nothing, so it ships before the
 * reminder exists without a button that does nothing. It never draws a Watchlist control:
 * the page's own Watchlist button is the one place that lives.
 *
 *     <ReleaseStatusCard status={status} action={<RemindMe … />} />
 *
 * `status` comes from `useReleaseStatus` (or `releaseStatus` directly); a null status means
 * the caller does not render the card at all.
 *
 * Nothing here explains a missing runtime or any other blank: the sentence is the
 * explanation, and the founder asked for no second one.
 */
export function ReleaseStatusCard({
  status,
  action,
}: {
  status: ReleaseStatus;
  action?: ReactNode;
}) {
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
      {action ? <View style={styles.action}>{action}</View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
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
  action: { flexShrink: 0 },
});
