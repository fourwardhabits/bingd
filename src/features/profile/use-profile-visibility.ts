import { useQuery, type UseQueryResult } from '@tanstack/react-query';

import { supabase } from '@/lib/supabase';

/**
 * The signed-in account's own visibility, read from `profiles` rather than from the session.
 *
 * **Moved here from Settings › Privacy, unchanged** (2026-12-31), so the review editor can
 * say who will be able to read a review from the same read the privacy switch draws. One
 * key, `['profile', id, 'visibility']`, so the two can never disagree: `setVisibility`
 * (`use-account.ts`) invalidates `['profile']`, which covers it, and the next screen that
 * asks reads the row again — reopening the editor after changing the switch shows the new
 * audience without signing out.
 *
 * The session's copy is refreshed on sign-in and by its own invalidation, and the switch has
 * to reflect the row it is about to write. A control showing the wrong state for a second is
 * the one thing a privacy switch may not do — and an audience line saying "Anyone on bingd"
 * for a private account would be the same mistake in words.
 *
 * `profileId` may be absent outside a ready session; nothing is read then.
 */
export function useProfileVisibility(profileId: string | null | undefined) {
  return useQuery({
    queryKey: ['profile', profileId ?? '', 'visibility'],
    enabled: Boolean(profileId),
    queryFn: async (): Promise<'public' | 'private'> => {
      const { data, error } = await supabase
        .from('profiles')
        .select('visibility')
        .eq('id', profileId ?? '')
        .single();
      if (error) throw error;
      return data.visibility as 'public' | 'private';
    },
  });
}

/**
 * The visibility only when it can be relied on as the account's current setting, and `null`
 * otherwise (2026-12-31 review).
 *
 * Unreliable means: not read yet, the last read failed, or the value on hand is stale and a
 * refresh of it is waiting — **whether that refresh is running or paused**. A refresh is
 * paused, not fetching, when the device is offline (`networkMode: 'online'`, the default), so
 * `isFetching` alone missed exactly the case where a Settings change was invalidated and the
 * new value cannot arrive: the old audience would have been shown as if it were current.
 *
 * A value inside its `staleTime` that nothing has invalidated is current, offline or not.
 */
export function establishedVisibility(
  result: Pick<UseQueryResult<'public' | 'private'>, 'isSuccess' | 'isStale' | 'fetchStatus' | 'data'>,
): 'public' | 'private' | null {
  if (!result.isSuccess) return null;
  if (result.isStale && result.fetchStatus !== 'idle') return null;
  return result.data ?? null;
}
