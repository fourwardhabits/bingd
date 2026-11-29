import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useRef, useState } from 'react';

import { invalidateAfterWatchlistChange } from '@/features/collection/invalidate';
import { newOperationId } from '@/features/collection/writes';
import { track } from '@/lib/analytics';
import { queryKeys } from '@/lib/query';
import { supabase } from '@/lib/supabase';

/**
 * **Remind me**: one theatrical-release reminder for an upcoming movie (founder brief,
 * 2026-11-29; `set_release_reminder`, 20261203000300).
 *
 * `available` is false until the reader's own reminder row has been read **successfully**.
 * A backend without the table (a build reaching a database the migration has not reached)
 * answers that read with an error, and then the button is not drawn at all: the brief's
 * rule is no button that does nothing.
 *
 * `toggle` is single-flight: a second tap while a request is out is ignored, and the server
 * is idempotent anyway (one Watchlist entry, one reminder). Success is reported only from the
 * server's answer; a failure leaves the state where it was and says so.
 */
export type ReleaseReminder = {
  available: boolean;
  on: boolean;
  busy: boolean;
  error: string | null;
  toggle: () => Promise<void>;
};

export const reminderKey = (userId: string, mediaItemId: string) =>
  ['release-reminder', userId, mediaItemId] as const;

async function readReminder(userId: string, mediaItemId: string): Promise<boolean> {
  const { data, error } = await supabase
    .from('release_reminders')
    .select('cancelled_at')
    .eq('user_id', userId)
    .eq('media_item_id', mediaItemId)
    .maybeSingle();
  if (error) throw error;
  return Boolean(data) && (data as { cancelled_at: string | null }).cancelled_at == null;
}

export function useReleaseReminder(
  userId: string | null,
  mediaItemId: string | null,
  enabled: boolean,
): ReleaseReminder {
  const queryClient = useQueryClient();
  const live = Boolean(userId && mediaItemId && enabled);
  const state = useQuery({
    queryKey: reminderKey(userId ?? 'none', mediaItemId ?? 'none'),
    enabled: live,
    queryFn: () => readReminder(userId!, mediaItemId!),
    retry: false,
    staleTime: 60_000,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);

  const on = state.data === true;
  const toggle = useCallback(async () => {
    if (!live || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    const want = !on;
    try {
      const { data, error: rpcError } = await supabase.rpc('set_release_reminder', {
        p_operation_id: newOperationId(),
        p_media_item_id: mediaItemId,
        p_on: want,
      });
      const reply = (data ?? {}) as { status?: string; on?: boolean; watchlisted?: boolean };
      if (rpcError || (reply.status !== 'ok' && reply.status !== 'already_applied')) {
        setError(
          reply.status === 'released'
            ? 'This movie is already out.'
            : reply.status === 'region_unsupported'
              ? 'Reminders are for US release dates for now.'
              : want
              ? 'Couldn’t set the reminder. Try again.'
              : 'Couldn’t turn the reminder off. Try again.',
        );
        // Whatever the server did, read it back rather than guess.
        void queryClient.invalidateQueries({ queryKey: reminderKey(userId!, mediaItemId!) });
        return;
      }
      queryClient.setQueryData(reminderKey(userId!, mediaItemId!), reply.on === true);
      if (reply.watchlisted) {
        track({ name: 'watchlist_added', props: { surface: 'title' } });
      }
      // The Watchlist may have gained the film: the page's own Watchlist control and the
      // collection read it.
      invalidateAfterWatchlistChange(queryClient, userId!);
      void queryClient.invalidateQueries({ queryKey: queryKeys.title(mediaItemId!) });
    } catch {
      setError(want ? 'Couldn’t set the reminder. Try again.' : 'Couldn’t turn the reminder off. Try again.');
      void queryClient.invalidateQueries({ queryKey: reminderKey(userId!, mediaItemId!) });
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }, [live, on, mediaItemId, queryClient, userId]);

  return { available: live && state.isSuccess, on, busy, error, toggle };
}
