import { Stack, useLocalSearchParams, useRouter } from 'expo-router';

import { useCurrentProfile } from '@/features/auth';
import { GroupPicksSheet } from '@/features/recommendations/GroupPicksSheet';
import type { Medium } from '@/features/recommendations/use-for-you';
import { ROOT_SCREEN_TITLES } from '@/ui/navigation';

/**
 * **Group Picks as its own page** (§65.2 #06, G; opened from For You in the new layout).
 *
 * The temporary group is this screen's state: who is chosen, the answer they were given, the
 * filters and the scroll. A stack route keeps all of it mounted while a result's title page
 * sits on top, so Title → Back lands on the same people, results and position without any
 * hand-over. Leaving this page — Close, the header's Back, or the system Back — unmounts it,
 * which is the explicit exit that clears the group, as closing the sheet always has. Back
 * from here returns to For You, which was never unmounted, at the scroll it was left at.
 *
 * The medium comes from the wall it was opened on: Movies answers films, TV answers series.
 */
export default function GroupPicksScreen() {
  const router = useRouter();
  const profile = useCurrentProfile();
  const { medium: param } = useLocalSearchParams<{ medium?: string }>();
  const medium: Medium = param === 'tv' ? 'tv' : 'movies';
  return (
    <>
      <Stack.Screen options={{ title: ROOT_SCREEN_TITLES['group-picks'] }} />
      <GroupPicksSheet
        viewerId={profile.id}
        medium={medium}
        presentation="page"
        onClose={() => router.back()}
      />
    </>
  );
}
