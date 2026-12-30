import { useQuery } from '@tanstack/react-query';

import { after, readAllByKey } from '@/lib/read-all';
import { supabase } from '@/lib/supabase';

/**
 * Which exact media items the signed-in user has watched.
 *
 * It no longer decides spoiler masking (B1225): `shouldMask` below masks every other
 * author's spoiler whatever this set holds. For what it does still answer, the word
 * *exact* is the feature. A `user_media` row is per media item, and a season is its own
 * media item, so:
 *
 *   - having watched Season 1 says nothing about Season 2;
 *   - having watched any season says nothing about the series;
 *   - having the series on a watchlist or in a discovery surface says nothing about
 *     any of its seasons.
 *
 * None of those are rules this module enforces. They are consequences of comparing
 * ids and never walking the `parent_id` edge, which is why the check lives here as a
 * set membership rather than as a function with cases in it — the cases are where a
 * spoiler leak would come from.
 *
 * Own rows only, which `user_media_own` enforces anyway. The question is always
 * "have *I* seen this", asked about the person looking at the screen.
 */
export function useWatched(userId: string, options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: ['watched', userId],
    /**
     * Not before there is somebody to ask about.
     *
     * Every caller but one holds a resolved profile, so this is true the moment the hook
     * runs and nothing changes for them. The exception is `app/activity/[id].tsx`, which
     * is reached from a notification tap and can render while the session is still
     * loading — it passes `''`, and without this that becomes a `user_id = ''` select
     * that the database refuses as a malformed uuid, once per cold start, for an answer
     * the screen is not going to use yet.
     *
     * It fails safe either way: `data` stays undefined and `shouldMask` masks, which is
     * the direction `use-watched`'s own header argues for. This removes the request
     * rather than the protection.
     */
    //
    // `options.enabled` is optional and defaults on, so every other caller is unchanged.
    // The person page holds the read until its filmography is back; the key is the same,
    // so a set already in the cache is still returned while it waits.
    enabled: (options.enabled ?? true) && Boolean(userId),
    // The set changes only when this user logs something, and every log invalidates
    // the collection key. A minute of staleness costs a title logged this moment reading
    // as unwatched for up to that minute.
    staleTime: 60_000,
    queryFn: async (): Promise<Set<string>> => {
      // Read to exhaustion (`lib/read-all.ts`). PostgREST caps an unbounded select at
      // 1,000 rows, and a *set* silently missing its thousand-and-first member is a
      // question this module answers wrongly — the film you watched last night would
      // read as unwatched because the read stopped before reaching it. It fails quietly,
      // which is exactly why nobody would ever report it.
      const { data, error } = await readAllByKey<{ media_item_id: string }>(
        (cursor, limit) =>
          after(
            supabase.from('user_media').select('media_item_id').eq('user_id', userId),
            'media_item_id',
            cursor,
          )
            .order('media_item_id', { ascending: true })
            .limit(limit),
        (row) => [row.media_item_id],
      );
      if (error) throw error;
      return new Set((data ?? []).map((row) => row.media_item_id));
    },
  });
}

/**
 * Whether somebody's writing is behind a tap for this viewer (B1225).
 *
 *   1. A note not marked as spoiling anything is not masked.
 *   2. The author sees their own writing, always — and only when this screen actually
 *      knows who both of them are. An unknown viewer is nobody's author, however the
 *      two empty ids compare.
 *   3. Everything else marked as a spoiler is masked, for every reader, whatever they
 *      have watched or ranked: the film, that season, the whole show around it. Having
 *      seen something is not having asked to read somebody else's spoilers about it.
 *
 * The tap is the reader's own, and `SpoilerNote` remembers it for that reader and those
 * exact words (`spoiler-reveals.ts`). `mediaItemId` and `watched` are still accepted, so
 * every call site reads as it did, and neither is consulted.
 */
export function shouldMask({
  hasSpoilers,
  viewerId,
  authorId,
}: {
  hasSpoilers: boolean;
  /** Not consulted (B1225). */
  mediaItemId?: string | null;
  viewerId: string | null | undefined;
  authorId: string | null | undefined;
  /** Not consulted (B1225): watching is not consent to somebody else's spoilers. */
  watched?: Set<string> | undefined;
}): boolean {
  if (!hasSpoilers) return false;
  return !(viewerId && authorId && viewerId === authorId);
}
