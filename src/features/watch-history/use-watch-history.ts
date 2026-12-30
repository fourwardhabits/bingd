import { useQuery } from '@tanstack/react-query';

import type { Person } from '@/features/collection/use-companions';
import { avatarUri } from '@/lib/images';
import { queryKeys } from '@/lib/query';
import { supabase } from '@/lib/supabase';

import { inWatchOrder, type WatchEvent, type WatchPost } from './watch-history';

/**
 * One title's watch history, and the placements that are not tied to a viewing.
 *
 * Two plain `select`s under owner-only RLS, not an RPC. `watch_events` and
 * `ranking_placements` both carry `using (user_id = auth.uid())` and no write policy, so
 * the policy is the authorisation — a definer read would be a second door to check, and
 * watch dates are private at every profile visibility (PRD §22).
 */

export type Placement = {
  id: string;
  kind: string;
  outcome: string;
  position: number;
  categorySize: number;
  fromPosition: number | null;
  score: number;
  bucket: string | null;
  watchEventId: string | null;
  createdAt: string;
};

/** A viewing's own details (20261014000100): private to the owner, like its date. */
export type WatchDetails = {
  memory?: string;
  note: string | null;
  companions: Person[];
  /** This watch's note is shared as its own review (B403R). Absent on an older backend. */
  shared?: boolean;
  spoilers?: boolean;
};

export type WatchHistory = {
  events: WatchEvent[];
  /**
   * The reader's own `title_ranked` posts for this title: each one's frozen
   * `payload.score` is a watch's historical score, the number the Feed shows
   * (`scoresByWatch`).
   */
  posts: WatchPost[];
  /** Keyed by viewing id. Empty against a backend that predates the details. */
  details: Map<string, WatchDetails>;
  placements: Placement[];
  /** `events.length`, named because §J.2's entry line and header both read it. */
  count: number;
  /**
   * The viewing the title's review belongs to (`user_media.note_watch_event_id`, B403R), so
   * that watch offers no second review. Null when none is known or on an older backend.
   */
  titleReviewWatchId: string | null;
  /**
   * The title's review itself (A), drawn on the watch it belongs to (B403R R22). From the
   * same owner read of `user_media`, so no request per watch. Null when it is placed on no
   * watch (never guessed), when there is none, and on an older backend.
   */
  titleReview: TitleReviewOnWatch | null;
};

/** The title's review, on the watch it was written at. */
export type TitleReviewOnWatch = {
  memory?: string;
  watchEventId: string;
  text: string;
  visibility: 'public' | 'private';
  spoilers: boolean;
};

type ReviewRow = {
  note_watch_event_id?: string | null;
  note?: string | null;
  private_memory?: string | null;
  note_visibility?: 'public' | 'private' | null;
  note_has_spoilers?: boolean | null;
};

type EventRow = {
  id: string;
  watched_on: string | null;
  basis: WatchEvent['basis'];
  import_ref: string | null;
  recorded_at: string;
  note?: string | null;
  private_memory?: string | null;
  note_visibility?: 'public' | 'private' | null;
  note_has_spoilers?: boolean | null;
  companions?: { companion: ProfileShape | ProfileShape[] | null }[] | null;
};

type ProfileShape = {
  id: string;
  username: string;
  display_name: string | null;
  avatar_path: string | null;
};

const BASE_COLUMNS = 'id, watched_on, basis, import_ref, recorded_at';
const COMPANION_COLUMNS =
  'companions:watch_event_companions(companion:companion_id(id, username, display_name, avatar_path))';
const DETAIL_COLUMNS = `${BASE_COLUMNS}, note, ${COMPANION_COLUMNS}`;
/** Plus each watch's own sharing (20261218000100); falls back a step on an older backend. */
const SHARE_COLUMNS = `${BASE_COLUMNS}, note, note_visibility, note_has_spoilers, ${COMPANION_COLUMNS}`;

/**
 * A backend without 20261014000100 answers the detailed select with an unknown column
 * (42703) or relationship (PGRST200). The history must still load there — the details
 * are an addition, not a precondition — so the read falls back to the columns it always
 * had.
 */
const missingDetails = (error: { code?: string } | null) =>
  error?.code === '42703' || error?.code === 'PGRST200';

const readEvents = (mediaItemId: string, columns: string) =>
  supabase
    .from('watch_events')
    .select(columns)
    .eq('media_item_id', mediaItemId)
    // Ordered here as well as in `inWatchOrder`, so a history longer than a page
    // is paged in the order it will be read rather than in the order the planner
    // happened to produce. The client sort remains the authority.
    .order('watched_on', { ascending: true, nullsFirst: true })
    .order('recorded_at', { ascending: true });

type PlacementRow = {
  id: string;
  kind: string;
  outcome: string;
  position: number;
  category_size: number;
  from_position: number | null;
  score: number | string;
  bucket: string | null;
  watch_event_id: string | null;
  created_at: string;
};

type PostRow = {
  payload: { score?: number | string | null; bucket?: string | null; watch_event_id?: string | null } | null;
  created_at: string;
};

export function useWatchHistory(userId: string, mediaItemId: string) {
  return useQuery({
    queryKey: queryKeys.watchHistory(userId, mediaItemId),
    enabled: Boolean(userId && mediaItemId),
    queryFn: async (): Promise<WatchHistory> => {
      const anchorColumns = 'note_watch_event_id, note, note_visibility, note_has_spoilers';
      const readAnchor = (columns: string) => supabase
        .from('user_media')
        .select(columns)
        .eq('user_id', userId)
        .eq('media_item_id', mediaItemId)
        .limit(1);
      const [full, placements, posts, current] = await Promise.all([
        readEvents(mediaItemId, `${SHARE_COLUMNS}, private_memory`),
        supabase
          .from('ranking_placements')
          .select(
            'id, kind, outcome, position, category_size, from_position, score, bucket, watch_event_id, created_at',
          )
          .eq('media_item_id', mediaItemId)
          .order('created_at', { ascending: false }),
        // Owner-readable like every feed row (`can_i_view` is true for yourself).
        supabase
          .from('feed_events')
          .select('payload, created_at')
          .eq('actor_id', userId)
          .eq('media_item_id', mediaItemId)
          .eq('type', 'title_ranked')
          .order('created_at', { ascending: true }),
        // The reader's own collection row: their title review, and which watch it belongs to.
        readAnchor(`${anchorColumns}, private_memory`),
      ]);

      const anchor = current.error?.code === '42703' ? await readAnchor(anchorColumns) : current;
      const detailed = full.error?.code === '42703' ? await readEvents(mediaItemId, SHARE_COLUMNS) : full;
      const withDetails = missingDetails(detailed.error)
        ? await readEvents(mediaItemId, DETAIL_COLUMNS)
        : detailed;
      const events = missingDetails(withDetails.error)
        ? await readEvents(mediaItemId, BASE_COLUMNS)
        : withDetails;
      if (events.error) throw events.error;
      if (placements.error) throw placements.error;

      const review = anchor.error ? null : ((anchor.data as ReviewRow[] | null)?.[0] ?? null);
      const rows = (events.data ?? []) as unknown as EventRow[];
      const details = new Map<string, WatchDetails>();
      for (const row of rows) {
        const companions = (row.companions ?? [])
          .map((c) => (Array.isArray(c.companion) ? c.companion[0] : c.companion))
          .filter((p): p is ProfileShape => Boolean(p))
          .map((p) => ({
            id: p.id,
            username: p.username,
            name: p.display_name || p.username,
            avatarUri: avatarUri(p.avatar_path),
          }));
        if (row.note || row.private_memory || companions.length) {
          details.set(row.id, {
            note: row.note ?? null,
            ...(row.private_memory ? { memory: row.private_memory } : {}),
            companions,
            shared: row.note_visibility === 'public',
            spoilers: row.note_has_spoilers === true,
          });
        }
      }

      const mapped = rows.map(
        (row): WatchEvent => ({
          id: row.id,
          watchedOn: row.watched_on,
          basis: row.basis,
          importRef: row.import_ref,
          recordedAt: row.recorded_at,
        }),
      );

      return {
        events: inWatchOrder(mapped),
        details,
        placements: ((placements.data ?? []) as PlacementRow[]).map((row) => ({
          id: row.id,
          kind: row.kind,
          outcome: row.outcome,
          position: row.position,
          categorySize: row.category_size,
          fromPosition: row.from_position,
          // `numeric(3,1)` arrives as a string through PostgREST on some paths and a
          // number on others. Coerced once, here, rather than at four call sites.
          score: Number(row.score),
          bucket: row.bucket ?? null,
          watchEventId: row.watch_event_id,
          createdAt: row.created_at,
        })),
        // A failed post read degrades to the ledger alone rather than failing the screen.
        posts: posts.error
          ? []
          : ((posts.data ?? []) as PostRow[]).map((row) => {
              const score = row.payload?.score;
              return {
                watchEventId: row.payload?.watch_event_id ?? null,
                score: score === null || score === undefined ? null : Number(score),
                bucket: row.payload?.bucket ?? null,
                createdAt: row.created_at,
              };
            }),
        count: mapped.length,
        // A missing column (an older backend) or no row is simply "none known".
        titleReviewWatchId: review?.note_watch_event_id ?? null,
        titleReview:
          review?.note_watch_event_id && review.note
            ? {
                watchEventId: review.note_watch_event_id,
                text: review.note,
                ...(review.private_memory ? { memory: review.private_memory } : {}),
                visibility: review.note_visibility === 'public' ? 'public' : 'private',
                spoilers: review.note_has_spoilers === true,
              }
            : null,
      };
    },
  });
}

/**
 * Just the count, for the title page's personal-context line.
 *
 * A separate, much cheaper query than the full history: the line renders on every title
 * page visit and needs one integer, and reading the whole history to produce it would
 * put a reader's twenty-row diary on the wire to draw four words.
 *
 * `head: true` with `count: 'exact'` sends no rows at all.
 */
export function useWatchCount(userId: string, mediaItemId: string) {
  return useQuery({
    queryKey: queryKeys.watchCount(userId, mediaItemId),
    enabled: Boolean(userId && mediaItemId),
    queryFn: async (): Promise<number> => {
      const { count, error } = await supabase
        .from('watch_events')
        .select('id', { count: 'exact', head: true })
        .eq('media_item_id', mediaItemId);

      if (error) throw error;
      return count ?? 0;
    },
  });
}
