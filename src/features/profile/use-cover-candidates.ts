import { useMemo } from 'react';

import { bandSizes, scoreFor } from '@/features/collection/score';
import { useRankedCollection } from '@/features/collection/use-collection';

import type { CoverCandidate } from './use-profile-cover';

/**
 * **What an automatic cover may be drawn from** (§65.2 #04).
 *
 * The profile's ranked films, best first, then its ranked seasons: the same reads, under the
 * same query keys, that Top ranked draws on the same page. So an automatic cover can only
 * show a title this viewer is already shown there, `rankings_read` decides what that is, and
 * it is never watch history, logs or a private note. A screen that may not show the profile
 * passes `enabled: false` and gets nothing.
 */
export function useCoverCandidates(userId: string | null, enabled = true): CoverCandidate[] {
  const on = enabled && Boolean(userId);
  const movies = useRankedCollection(userId ?? '', 'movies', { enabled: on });
  const seasons = useRankedCollection(userId ?? '', 'tv_seasons', { enabled: on });
  return useMemo(() => {
    if (!on) return [];
    const best = <T extends { bucket: Parameters<typeof scoreFor>[0]; position: number }>(
      rows: readonly T[],
    ) => {
      const sizes = bandSizes(rows);
      return [...rows].sort(
        (a, b) => scoreFor(b.bucket, b.position, sizes) - scoreFor(a.bucket, a.position, sizes),
      );
    };
    // Landscape art first where the title has it (§68 plan: authorised landscape art, then a
    // centred poster, then the neutral surface); `resolveCover` makes that choice.
    return [...best(movies.data ?? []), ...best(seasons.data ?? [])].map((entry) => ({
      mediaItemId: entry.mediaItemId,
      backdropPath: entry.backdropPath ?? null,
      posterPath: entry.posterPath,
    }));
  }, [on, movies.data, seasons.data]);
}

/** The owner's ranked films, best first, for the cover sheet's quick choices. */
export function useRankedFilmChoices(userId: string, limit = 8) {
  const movies = useRankedCollection(userId, 'movies');
  return useMemo(() => {
    const rows = movies.data ?? [];
    const sizes = bandSizes(rows);
    return [...rows]
      .sort(
        (a, b) => scoreFor(b.bucket, b.position, sizes) - scoreFor(a.bucket, a.position, sizes),
      )
      .filter((entry) => entry.posterPath)
      .slice(0, limit);
  }, [movies.data, limit]);
}
