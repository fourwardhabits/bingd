import { useQuery } from '@tanstack/react-query';

import { supabase } from '@/lib/supabase';

import {
  localToday,
  releaseStatus,
  type ReleaseEvent,
  type ReleaseStatus,
} from './release-status';

/**
 * The release-awareness read for one movie (`title_release_status`, 20261203000100), mapped
 * to the classifier's input.
 *
 * **A backend without the function is an answer, not an error.** Migrations deploy on their
 * own schedule, so a build can reach a database where PostgREST answers 404 for it. That is
 * read as "no event", and the classifier falls back to the catalogue's own date; the page
 * never waits on it or shows an error for it.
 */
export async function readReleaseEvent(mediaItemId: string): Promise<ReleaseEvent | null> {
  const { data, error } = await supabase.rpc('title_release_status', {
    p_media_item_id: mediaItemId,
  });
  if (error || !data || typeof data !== 'object') return null;
  // Answered: from here on `null` means "no regional event", not "not known".
  const row = data as Record<string, unknown>;
  const state = row.state;
  return {
    state:
      state === 'announced' || state === 'scheduled' || state === 'released' || state === 'withdrawn'
        ? state
        : null,
    scheduledDate: typeof row.scheduled_date === 'string' ? row.scheduled_date : null,
    region: typeof row.region === 'string' ? row.region : 'US',
    viewerRegion: typeof row.viewer_region === 'string' ? row.viewer_region : null,
    observedAt: typeof row.observed_at === 'string' ? row.observed_at : null,
    tmdbStatus: typeof row.tmdb_status === 'string' ? row.tmdb_status : null,
  };
}

/**
 * How long after its first (often festival) premiere a film can still be waiting for its
 * reader's wide release. Past it, the read is skipped and the back catalogue makes no
 * extra request; inside it, the regional event decides (see `releaseStatus`).
 */
export const PREMIERE_TO_RELEASE_DAYS = 548;

function longOut(releaseDate: string | null, today: string): boolean {
  if (!releaseDate) return false;
  const first = Date.parse(`${releaseDate.slice(0, 10)}T00:00:00Z`);
  const now = Date.parse(`${today}T00:00:00Z`);
  if (Number.isNaN(first) || Number.isNaN(now)) return false;
  return (now - first) / 86_400_000 > PREMIERE_TO_RELEASE_DAYS;
}

/** The title page's release status for a movie, or null. */
export function useReleaseStatus(title: {
  id: string;
  kind: string;
  release_date: string | null;
  fetched_at?: string | null;
} | null): ReleaseStatus | null {
  const today = localToday();
  const candidate =
    Boolean(title) && title!.kind === 'movie' && !longOut(title!.release_date, today);
  const event = useQuery({
    queryKey: ['title-release-status', title?.id ?? 'none'],
    enabled: candidate,
    queryFn: () => readReleaseEvent(title!.id),
    staleTime: 10 * 60_000,
    retry: false,
  });
  if (!title || !candidate) return null;
  // Until the read answers, the catalogue alone decides, and says a year at most.
  return releaseStatus(
    {
      kind: title.kind,
      releaseDate: title.release_date,
      fetchedAt: title.fetched_at ?? null,
      event: event.data ?? null,
    },
    today,
  );
}
