import { useQuery } from '@tanstack/react-query';
import { Stack, useRouter } from 'expo-router';
import { Alert, ScrollView, Switch, View } from 'react-native';

import { useCurrentProfile } from '@/features/auth';
import { useMyBlocks, useSocialWrites } from '@/features/profile/use-social';
import { useAccountWrites } from '@/features/settings/use-account';
import { supabase } from '@/lib/supabase';
import { EmptyState, Screen, SectionHeader, Text, UserRow } from '@/ui/components';
import { createThemedStyles, useTheme } from '@/ui/tokens';

/**
 * Privacy.
 *
 * Three controls, each of which already had complete backend semantics and no way to
 * reach them. Nothing on this screen is a switch that does nothing, which was the
 * founder's explicit bar: `profiles.visibility` decides whether a follow is approved
 * or pending, and whether `can_view_profile` admits a stranger to the feed, the notes,
 * the rankings and the scores.
 *
 * **It no longer decides whether the account can be found.** `search_users` and
 * `profile_identity` moved to `can_discover_profile` on 2026-08-19, which reads
 * `status` and blocks and ignores `visibility` entirely — so a private account is
 * findable by handle or display name and discloses five identity columns, and nothing
 * else. This comment used to say the opposite, and so did the copy under the switch.
 *
 * Every account is public today because that is the column default rather than because
 * anybody chose it, which is why signup now says so out loud.
 *
 * The blocked list is here because blocking closes the door behind itself. Independent
 * review 12 found it: `can_view_profile` goes false in both directions, so a blocked
 * account leaves `public_profiles` and search *for the person who blocked them too*,
 * and the Unblock control lived on the profile that had just vanished. `my_blocks` is
 * definer for exactly that reason, and until this screen existed the only way to reach
 * it was to guess the handle.
 *
 * The copy under the switch says what the setting does in the terms it actually
 * operates in — who can find you, who can see what you have watched — rather than
 * "make my profile private", which is a label that describes itself.
 */
export default function PrivacyScreen() {
  const theme = useTheme();
  const styles = useStyles();
  const profile = useCurrentProfile();
  const router = useRouter();
  const { setVisibility, busy } = useAccountWrites();
  const blocks = useMyBlocks(profile.id);
  const { unblock, busy: unblocking } = useSocialWrites(profile.id, 'profile');

  /**
   * Read from `profiles` rather than from the session profile.
   *
   * The session's copy is refreshed on sign-in and by its own invalidation, and this
   * switch has to reflect the row it is about to write. A control showing the wrong
   * state for a second is the one thing a privacy switch may not do.
   */
  const visibility = useQuery({
    queryKey: ['profile', profile.id, 'visibility'],
    queryFn: async (): Promise<'public' | 'private'> => {
      const { data, error } = await supabase
        .from('profiles')
        .select('visibility')
        .eq('id', profile.id)
        .single();
      if (error) throw error;
      return data.visibility as 'public' | 'private';
    },
  });

  /**
   * Only ever a value that has been read.
   *
   * `visibility.data === 'private'` looked right and was not: while the query is in
   * flight it is `undefined`, which reads as false and draws the switch in the public
   * position — a privacy control showing a state nobody has confirmed. Worse after an
   * error, where the switch was left *enabled* and still showing public, so a tap
   * could set the account to the value it was already displaying as if that were a
   * change. Independent review 14 found both.
   *
   * Now the row says it does not know, and the switch is unavailable until it does.
   */
  const known = visibility.data;
  const isPrivate = known === 'private';
  const unavailable = visibility.isPending || visibility.isError || known === undefined;

  const toggle = async (next: boolean) => {
    const target = next ? 'private' : 'public';

    // Going public approves everybody waiting, which is a change to other people's
    // access and should not happen behind a switch without being said first.
    if (!next) {
      const confirmed = await new Promise<boolean>((resolve) => {
        Alert.alert(
          'Make your profile public?',
          'Anyone can follow you without asking, and anybody still waiting for approval will be able to see your activity straight away.',
          [
            { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
            { text: 'Make public', onPress: () => resolve(true) },
          ],
        );
      });
      if (!confirmed) return;
    }

    const result = await setVisibility(target);
    if (!result.ok) {
      Alert.alert('Could not change your privacy setting', result.message);
      return;
    }
    await visibility.refetch();
  };

  return (
    /**
     * **No top edge** (founder QA, 2026-11-12), the Settings root's fix for the same reason
     * `notifications.tsx` records: this screen shows a native-stack header, which already consumes
     * the status-bar inset, so `Screen`'s default `top` edge added the same inset a second time
     * below it. Left and right still apply; only the top edge is the header's.
     */
    <Screen includeBottomInset edges={['left', 'right']}>
      <Stack.Screen options={{ headerShown: true, title: 'Privacy', headerBackTitle: 'Back' }} />

      <ScrollView contentContainerStyle={styles.page}>
        <View style={styles.section}>
          <SectionHeader editorial title="Your profile" />
          <View style={styles.explain}>
            <Text variant="caption" tone="tertiary">
              bingd.app/u/{profile.username}
            </Text>
          </View>
          <View style={styles.explain}>
            <Text
              variant="callout"
              tone="action"
              onPress={() => router.push(`/u/${profile.username}`)}
              accessibilityRole="button"
              accessibilityLabel="Open your public profile"
            >
              View your public profile
            </Text>
          </View>
        </View>
        <View style={styles.section}>
          <SectionHeader editorial title="Who can see you" />
          <View style={styles.card}>
            <View style={styles.switchRow}>
              <View style={styles.switchCopy}>
                <Text variant="body">{unavailable?'Account visibility':isPrivate?'Private account':'Public account'}</Text>
                {unavailable && <Text variant="footnote" tone="secondary">{visibility.isError?'We could not read your setting.':'Checking your setting…'}</Text>}
              </View>
              <Switch
                value={isPrivate}
                onValueChange={(next) => void toggle(next)}
                disabled={busy || unavailable}
                accessibilityLabel="Private account"
                accessibilityState={{ disabled: busy || unavailable }}
                accessibilityHint={
                  unavailable
                    ? 'Unavailable until your current setting has been read'
                    : isPrivate
                      ? 'Turn off to let anyone follow you without asking'
                      : 'Turn on to approve followers yourself'
                }
                trackColor={{ true: theme.semantic.action, false: theme.border.strong }}
              />
            </View>

            {visibility.isError ? (
              <View style={styles.explain}>
                <Text
                  variant="callout"
                  tone="action"
                  accessibilityRole="button"
                  accessibilityLabel="Try reading your privacy setting again"
                  onPress={() => void visibility.refetch()}
                >
                  Try again
                </Text>
              </View>
            ) : null}

            <View style={styles.explain}>
              <Text variant="footnote" tone="secondary">Public · Anyone on bingd can follow you and see your scores, watchlist, reviews and activity.</Text>
              <Text variant="footnote" tone="secondary">Private · Only approved followers see that content. Current followers stay. People can still find you by name or @handle.</Text>
              <Text variant="footnote" tone="secondary">Shared lists are visible to anyone with the link.</Text>
              <Text variant="caption" tone="tertiary">Your watch dates are never shown to anybody. Private notes stay private.</Text>
            </View>
          </View>
        </View>

        <View style={styles.section}>
          <SectionHeader editorial title="Blocked accounts" />
          {blocks.isPending ? null : blocks.data?.length ? (
            <>
              {blocks.data.map((account) => (
                <UserRow
                  key={account.id}
                  name={account.name}
                  username={account.username}
                  avatarUri={account.avatarUri}
                  relationship={unblocking ? 'Unblocking…' : 'Blocked'}
                  onPress={() =>
                    Alert.alert(
                      `Unblock @${account.username}?`,
                      'You will be able to see each other again. Any follow between you was removed when you blocked them, and unblocking does not restore it.',
                      [
                        { text: 'Cancel', style: 'cancel' },
                        {
                          text: 'Unblock',
                          onPress: () =>
                            void (async () => {
                              const result = await unblock({ userId: account.id });
                              if (!result.ok) Alert.alert('Could not unblock', result.message);
                            })(),
                        },
                      ],
                    )
                  }
                />
              ))}
              <View style={styles.explain}>
                <Text variant="caption" tone="tertiary">
                  Blocked accounts cannot see you and you cannot see them. This list is
                  the only place they appear.
                </Text>
              </View>
            </>
          ) : (
            <EmptyState
              kind="nothingYet"
              compact
              title="Nobody blocked"
              body="You can block somebody from their profile."
            />
          )}
        </View>

      </ScrollView>
    </Screen>
  );
}

const useStyles = createThemedStyles((theme) => ({
  page: { paddingBottom: theme.space[10] },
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
  explain: {
    paddingHorizontal: theme.layout.gutter,
    paddingTop: theme.space[2],
    gap: theme.space[2],
  },
}));
