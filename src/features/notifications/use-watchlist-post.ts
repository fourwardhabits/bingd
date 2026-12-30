import { useCallback, useEffect, useRef } from 'react';

import { supabase } from '@/lib/supabase';

import type { NotificationTarget } from './routing';

const uuid = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;

// Never trust a post ID from a lock-screen payload. Resolve the notification
// under the current viewer and reuse the ordinary title fallback if it is stale.
export function useWatchlistPost(viewer: string | null) {
  const sequence = useRef(0);
  useEffect(
    () => () => {
      sequence.current += 1;
    },
    [viewer],
  );
  return useCallback(
    async (notificationId: unknown): Promise<NotificationTarget | null | 'cancelled'> => {
      const request = ++sequence.current;
      if (!viewer || typeof notificationId !== 'string' || !uuid.test(notificationId))
        return null;
      try {
        const { data, error } = await supabase.rpc('watchlist_social_post', {
          p_notification_id: notificationId,
        });
        if (request !== sequence.current) return 'cancelled';
        if (!error && typeof data === 'string' && uuid.test(data)) {
          return { kind: 'activity', eventId: data };
        }
      } catch {
        // A network failure can still open the cached title.
      }
      return request === sequence.current ? null : 'cancelled';
    },
    [viewer],
  );
}
