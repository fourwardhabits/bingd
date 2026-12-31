import { useQuery } from '@tanstack/react-query';

import { queryKeys } from '@/lib/query';
import { supabase } from '@/lib/supabase';
import type { BucketId } from '@/ui/components';

import type { NoteVisibility } from './writes';

/**
 * The database's bucket names, back into the UI's. `not_for_me` is `notForMe`.
 *
 * Exported since the Ranked menu gained Rank again: that row has to hand the ranking
 * sheet the band a title is already in, and `rankings.bucket` is the database's
 * spelling. One shared table rather than a fourth inline ternary — the two vocabularies
 * differ in exactly one of three values, which is precisely the shape of mapping that
 * gets written correctly four times and then wrongly the fifth.
 */
export const BUCKET_IDS: Record<string, BucketId> = {
  loved: 'loved',
  fine: 'fine',
  not_for_me: 'notForMe',
};

export type LogState = {
  bucket: BucketId | null;
  watchedOn: string | null;
  note: string;
  memory?: string;
  /**
   * Who may read the note, as stored.
   *
   * Read rather than assumed, and this is the mechanism that keeps the 2026-08-16
   * amendment from breaking its own promise: a note written when notes were
   * private-only comes back `private`, the editor shows that, and the user has to
   * choose to publish it.
   *
   * **A note that has never existed now reports `private` too** (2026-08-23). It
   * used to report `public`, on the reasoning that a new note is the forward-facing
   * social case — but the field a reader types into is called *Notes*, it saves on
   * blur with no Done button, and publishing free text because somebody did not
   * notice a chip is not a thing this app should do. Writing a review is still one
   * tap; it is now a tap the reader takes rather than one they have to undo.
   *
   * The server's own forward default is still `public` when a caller passes null
   * (`log_watched` / `save_note`, 20260816000000). Nothing in the app relies on it —
   * the sheet always sends an explicit value — but the two disagree, and closing
   * that is a migration and a founder decision rather than part of this change.
   */
  noteVisibility: NoteVisibility;
  /** The author's own claim that the note spoils this exact title. */
  noteSpoilers: boolean;
  /**
   * Whether a `user_media` row exists at all.
   *
   * It decides which RPC a note edit uses. `save_note` updates in place and refuses a
   * title with no row (P0002); `log_watched` upserts but *coalesces*, so it can create
   * a note and can never clear one.
   */
  exists: boolean;
  /**
   * `note_updated_at`, the server's version for the stored note.
   *
   * Passed back on a save so a second device's edit is refused rather than silently
   * overwritten (offline-sync.md §5). It must always be a value the server issued —
   * a locally invented timestamp reads as a conflict with itself.
   */
  noteVersion: string | null;
  /** Present once the title has a position. Ranking owns the bucket from then on. */
  ranked: boolean;
};

export const emptyLogState: LogState = {
  bucket: null,
  watchedOn: null,
  note: '',
  // A note nobody has written yet opens private, and is published only by an
  // explicit act. See the type's own comment above for why.
  noteVisibility: 'private',
  noteSpoilers: false,
  exists: false,
  noteVersion: null,
  ranked: false,
};

/**
 * What the user has already recorded about a title, for the log sheet to open onto.
 *
 * Without this the sheet opened blank every time, which had two consequences worth
 * separating. The visible one: a note the user had written was invisible when they
 * came back, so the field looked empty and the sheet offered no way to edit it. The
 * quiet one: because the field was empty and saving happened on blur, re-opening and
 * touching the field was a plausible route to writing over a note with nothing.
 *
 * `ranked` comes back with it because the two facts are read together and always
 * used together: once a title has a position, `set_bucket` refuses it with 55000 and
 * the only legitimate route is `rank_rebucket`.
 *
 * Its own key rather than `queryKeys.title`. That key holds a different shape for a
 * different screen, and query.ts already records what sharing one costs: whichever
 * query runs first serves the other something it did not ask for.
 */
export function useLogState(userId: string, mediaItemId: string | null) {
  return useQuery({
    queryKey: queryKeys.logState(userId, mediaItemId ?? ''),
    enabled: Boolean(mediaItemId),
    // The sheet is the only writer of most of this, and it invalidates on save. A
    // stale read here would show the user their own edit undone.
    staleTime: 0,
    queryFn: async (): Promise<LogState> => {
      const id = mediaItemId as string;

      const columns = 'bucket, watched_on, note, note_updated_at, note_visibility, note_has_spoilers';
      const read = (select: string) => supabase
        .from('user_media')
        .select(select)
        .eq('user_id', userId)
        .eq('media_item_id', id)
        .maybeSingle();
      const [current, ranked] = await Promise.all([
        read(`${columns}, private_memory`),
        supabase
          .from('rankings')
          .select('bucket')
          .eq('user_id', userId)
          .eq('media_item_id', id)
          .maybeSingle(),
      ]);

      const logged = current.error?.code === '42703' ? await read(columns) : current;
      if (logged.error) throw logged.error;
      if (ranked.error) throw ranked.error;

      const row = logged.data as {
        bucket: string | null;
        watched_on: string | null;
        note: string | null;
        note_updated_at: string | null;
        private_memory?: string | null;
        note_visibility: NoteVisibility | null;
        note_has_spoilers: boolean | null;
      } | null;

      return {
        bucket: row?.bucket ? (BUCKET_IDS[row.bucket] ?? null) : null,
        watchedOn: row?.watched_on ?? null,
        note: row?.note ?? '',
        ...(row?.private_memory ? { memory: row.private_memory } : {}),
        // The stored value only speaks for a note that exists. A row with no note
        // reports `private`, which is both the column default and the state a new
        // note now opens in; where the reader arrived meaning to write a *review*,
        // the sheet overrides this from its own intent rather than the row's.
        noteVisibility: row?.note ? (row.note_visibility ?? 'private') : 'private',
        noteSpoilers: Boolean(row?.note && row.note_has_spoilers),
        exists: Boolean(row),
        noteVersion: row?.note_updated_at ?? null,
        ranked: Boolean(ranked.data),
      };
    },
  });
}
