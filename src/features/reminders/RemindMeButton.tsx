import { StyleSheet, View } from 'react-native';

import { Button, Text } from '@/ui/components';
import { theme } from '@/ui/tokens';

import type { ReleaseReminder } from './use-release-reminder';

/**
 * The one action in the upcoming-release card (`ReleaseStatusCard`'s `action` slot).
 *
 * **Remind me** before; **Reminder set** after, with a check, and pressing it again takes
 * the request back (the reader's consent, changed, is respected; there are no other
 * choices). It never claims a reminder the server has not confirmed: the label changes only
 * from the server's answer, and a failure says so under the button.
 *
 * Drawn by the caller only when `reminder.available`, so a backend without the feature
 * never shows a button that does nothing.
 */
export function RemindMeButton({ reminder }: { reminder: ReleaseReminder }) {
  return (
    <View style={styles.wrap}>
      <Button
        label={reminder.on ? 'Reminder set' : 'Remind me'}
        kind={reminder.on ? 'secondary' : 'outline'}
        size="sm"
        fit
        icon={reminder.on ? 'checkmark' : 'notifications-outline'}
        onPress={() => void reminder.toggle()}
        disabled={reminder.busy}
        disabledReason={reminder.on ? 'Turning the reminder off.' : 'Setting the reminder.'}
        accessibilityState={{ checked: reminder.on }}
        accessibilityHint={
          reminder.on
            ? 'Turns off the reminder for this movie.'
            : 'Adds it to your Watchlist and reminds you about a week before it opens.'
        }
        testID="remind-me"
      />
      {reminder.error ? (
        <Text variant="caption" tone="action" accessibilityLiveRegion="polite" style={styles.error}>
          {reminder.error}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'flex-end', gap: theme.space[1] },
  error: { textAlign: 'right', maxWidth: 160 },
});
