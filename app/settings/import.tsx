import { useQueryClient } from '@tanstack/react-query';
import { Stack, useLocalSearchParams } from 'expo-router';

import { useCurrentProfile } from '@/features/auth';
import { clearVisit } from '@/features/import/quick-visit';
import { DirectQuickAdd } from '@/features/import/DirectQuickAdd';
import { ImportScreen } from '@/features/import/ImportScreen';

/**
 * Import from — Letterboxd or IMDb (founder spec 2026-11-10, §7).
 *
 * The permanent home of the importer. Contract V3 §9 makes it optional and available at
 * any time, so Settings is where it lives. Onboarding offers it once, as an optional step
 * that draws this same screen in place (`app/onboarding/letterboxd.tsx`, 2026-09-13).
 *
 * It opens on the choice of service (*Bring your watch history*), which is the importer's
 * idle state rather than a route of its own, so an import already running is shown as
 * running the moment this opens, whichever service it is from.
 *
 * `ImportScreen` renders its own `Screen`; this route exists to own the header and the
 * surface name the analytics funnel is split by.
 *
 * `job` is the import a notification is about (20260917001500): the push and the inbox
 * row open `/settings/import?job=<id>`, and the screen reconstructs that job from the
 * server, so it works from a cold start as well as from inside the app. An id that is not
 * a string, or names no job this account can read, opens the choice.
 */
export default function ImportRoute() {
  const client = useQueryClient();
  const profile = useCurrentProfile();
  const { job, quick } = useLocalSearchParams<{ job?: string; quick?: string }>();
  // A notification always wins. Quick Add has no reason to mount the file importer.
  if (!job && (quick === 'movie' || quick === 'series')) {
    return (
      <>
        <Stack.Screen options={{ headerShown: false }} />
        <DirectQuickAdd key={profile.id + quick} user={profile.id} kind={quick} />
      </>
    );
  }
  return (
    <>
      <Stack.Screen
        options={{
          headerShown: true,
          title: 'Import history',
          headerBackTitle: 'Back',
        }}
      />
      <ImportScreen
        surface="settings"
        chooser
        onBeforeRank={() => clearVisit(client, profile.id)}
        jobId={typeof job === 'string' && job ? job : null}
      />
    </>
  );
}
