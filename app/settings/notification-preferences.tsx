import { Stack } from 'expo-router';
import { Alert, ScrollView, Switch, View } from 'react-native';

import { useCurrentProfile } from '@/features/auth';
import { PushPermissionCard } from '@/features/notifications/PushPermissionCard';
import {
  SECTIONS,
  useNotificationPreferenceWrites,
  useNotificationPreferences,
  type NotificationCategory,
} from '@/features/notifications/use-notification-preferences';
import { EmptyState, Screen, SectionHeader, Text } from '@/ui/components';
import { createThemedStyles, useTheme } from '@/ui/tokens';

/**
 * Which notifications you get.
 *
 * `notification_preferences` has existed since 20260813000900 and **nothing on the
 * client has ever read or written it**. Phase F declined to build this screen for a
 * good reason — at the time the table was consulted by nothing, and a switch that
 * changes nothing is worse than no switch. `20260817000800` made the table real by
 * putting a gate on `notifications`, and `20260819000300` gave it one category per
 * kind. Every switch here now changes what the database will write.
 *
 * **What a switch governs is creation, not delivery.** Turning something off means the
 * inbox row is never written — the trigger drops it before the insert. It is not
 * retroactive: rows already in the inbox stay. There is no second channel to reason
 * about, because push is dark (AD-10) and nothing on any client writes a device token.
 *
 * **One switch per category, and nothing else** (founder, 2026-10-28: five to ten visible
 * controls). The section masters were never stored state — each was derived from its
 * children and wrote them in one call — so removing them removes no preference and no
 * behaviour: every category keeps its own switch, key and default. With the ninth
 * category the screen is nine switches, plus at most one button on the permission card
 * (Turn on / Open Settings, never both, and none while push is on): ten at the most.
 */
export default function NotificationPreferencesScreen() {
  const styles = useStyles();
  const profile = useCurrentProfile();
  const preferences = useNotificationPreferences(profile.id);
  const { setPreference, setSection, busy } = useNotificationPreferenceWrites(profile.id);

  /**
   * Only ever a value that has been read.
   *
   * The same rule the privacy switch had to learn twice: while the query is in flight
   * the answer is `undefined`, which reads as false and draws every switch in the off
   * position — a settings screen asserting a state nobody has confirmed. Independent
   * review 14 found that there; it is the same defect here, and one of these
   * categories (Reactions) genuinely defaults off, so a wrong render is
   * indistinguishable from a right one.
   */
  const prefs = preferences.data;
  const unavailable = preferences.isPending || preferences.isError || prefs === undefined;

  const toggleOne = async (category: NotificationCategory, next: boolean) => {
    const social=SECTIONS.find(section=>section.key==='social')!;
    const result = category==='follows' && prefs?.follows===prefs?.follow_accepted
      ? await setSection({...social,settings:social.settings.filter(item=>item.key==='follows'||item.key==='follow_accepted')},next)
      : await setPreference(category, next);
    if (!result.ok) Alert.alert('Could not change that setting', result.message);
  };

  return (
    /**
     * **No top edge** (founder QA, 2026-11-12: a blank band under the header) — the inbox's
     * fix (`settings/notifications.tsx`), for the same reason. This screen declares
     * `headerShown: true`, and the native-stack header has already consumed the status-bar
     * inset, so `Screen`'s default top edge added it a second time below the header. The
     * horizontal insets stay; only the top one is the header's.
     */
    <Screen includeBottomInset edges={['left', 'right']}>
      {/* Not "Notifications": that is the inbox, one screen away, and two titles the
          same is how somebody ends up unable to say which one they are looking at. */}
      <Stack.Screen
        options={{ headerShown: true, title: 'Notification Settings', headerBackTitle: 'Back' }}
      />

      {preferences.isError ? (
        <EmptyState
          kind="couldNotLoad"
          title="Could not load your notification settings"
          body="Check your connection and try again."
          action={{ label: 'Try again', onPress: () => void preferences.refetch() }}
        />
      ) : (
        <ScrollView contentContainerStyle={styles.page}>
          {/* The phone's own answer first: every switch below is moot for push if the
              operating system says no, and this is the one screen that can say so. */}
          <PushPermissionCard userId={profile.id} />

          {SECTIONS.map((section) => {
            return (
              <View key={section.key} style={styles.section}>
                <SectionHeader editorial title={section.title} />

                <View style={styles.card}>
                  {section.settings.filter(item=>item.key!=='follow_accepted'||prefs?.follows!==prefs?.follow_accepted).map((setting) => (
                    <Row
                      key={setting.key}
                      label={setting.label}
                      description={setting.key==='follows' && prefs?.follows===prefs?.follow_accepted?'New followers and accepted follow requests.':setting.description}
                      pending={setting.pending}
                      value={prefs ? prefs[setting.key] : false}
                      disabled={busy || unavailable}
                      unavailable={unavailable}
                      onValueChange={(next) => void toggleOne(setting.key, next)}
                    />
                  ))}
                </View>

                {section.footnote ? (
                  <View style={styles.explain}>
                    <Text variant="caption" tone="tertiary">
                      {section.footnote}
                    </Text>
                  </View>
                ) : null}
              </View>
            );
          })}

          {/* The not-being-sent-yet explainer that stood here is gone, and its own
              history says why it had to go promptly: it said "Invite and Award
              notifications" for a day after invites had a writer, and it would have
              said "Award notifications" today with the unlock ledger
              (20260828000100) delivering them. A screen that tells readers a
              working feature is not built is worse than one that says nothing. */}
        </ScrollView>
      )}
    </Screen>
  );
}

/**
 * One switch and the sentence that says what it does.
 *
 * The description is what the event *is*, not what the switch is called — "somebody
 * reacts to something you logged" rather than "reaction notifications", which is a
 * label describing itself. Same rule the privacy copy follows.
 */
function Row({
  label,
  description,
  value,
  disabled,
  unavailable,
  emphasis = false,
  pending = false,
  onValueChange,
}: {
  label: string;
  description: string;
  value: boolean;
  disabled: boolean;
  unavailable: boolean;
  emphasis?: boolean;
  pending?: boolean;
  onValueChange: (next: boolean) => void;
}) {
  const theme = useTheme();
  const styles = useStyles();
  return (
    <View style={styles.switchRow}>
      <View style={styles.switchCopy}>
        <Text variant={emphasis ? 'callout' : 'body'}>{label}</Text>
        <Text variant="footnote" tone="secondary">
          {unavailable ? 'Checking your current setting…' : description}
        </Text>
        {pending && !unavailable ? (
          <Text variant="caption" tone="tertiary">
            Not being sent yet.
          </Text>
        ) : null}
      </View>
      <Switch
        value={value}
        onValueChange={onValueChange}
        disabled={disabled}
        accessibilityLabel={label}
        accessibilityState={{ disabled }}
        accessibilityHint={
          unavailable
            ? 'Unavailable until your current settings have been read'
            : value
              ? `Turn off to stop these reaching your inbox`
              : `Turn on to let these reach your inbox`
        }
        trackColor={{ true: theme.semantic.action, false: theme.border.strong }}
        // The thumb, set for both states. Left unset, Android paints the ON thumb in the
        // AppCompat theme's default accent (Material teal, #009688), which is not a bingd.
        // colour. ON: a Parchment thumb on the Maroon track. OFF: the neutral grey of
        // tertiary text on the grey track, so the two states differ in colour as well as
        // in which side the thumb sits.
        thumbColor={value ? theme.semantic.actionText : theme.text.tertiary}
      />
    </View>
  );
}

const useStyles = createThemedStyles((theme) => ({
  page: { paddingBottom: theme.space[10] },
  intro: { paddingHorizontal: theme.layout.gutter, paddingTop: theme.space[4] },
  section: { paddingTop: theme.space[5], gap: theme.space[1] },
  card: {
    marginHorizontal: theme.layout.gutter,
    borderRadius: theme.radius.card,
    backgroundColor: theme.surface.raised,
    paddingVertical: theme.space[2],
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.space[4],
    minHeight: theme.layout.rowMinHeight,
    paddingHorizontal: theme.space[4],
  },
  switchCopy: { flex: 1, gap: 2 },
  explain: { paddingHorizontal: theme.layout.gutter, paddingTop: theme.space[2] },
}));
