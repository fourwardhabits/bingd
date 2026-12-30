import type { QueryClient } from '@tanstack/react-query';

import { Image } from 'expo-image';

import { heroArtwork, type HeroSources } from '@/lib/hero';
import { backdropUri } from '@/lib/images';
import { queryKeys } from '@/lib/query';
import { supabase } from '@/lib/supabase';

import { hydrateAccentCache } from '../title-accent/cache';
import { titleAccentEnabled } from '../title-accent/enabled';
import { warmBackdrop } from '../title-accent/use-title-accent';

// Match the full-bleed immersive backdrop. Poster-only artwork depends on the
// actual device inset and is sampled by the page once layout has measured it.
const BACKDROP_ASPECT = 390 / 289;

export async function fetchTitle(id: string) {
  const { data, error: titleError } = await supabase
    .from('media_items')
    .select(
      // The parent's artwork comes with it: a season has no backdrop of its own
      // (TMDB publishes none) and borrows the series' — see `lib/hero.ts`.
      //
      // `episode_count` and the parent's `certification` are the two columns the
      // identity line needs and did not have (2026-09-07). A season's length is its
      // episode count rather than a runtime (`20260820000400`), and TMDB publishes a
      // rating on the *series* and never on a season — so `effectiveCertification`
      // could not inherit one, and every season page read as having no rating at
      // all. Two more columns on a read that was already being made: no new request,
      // no new dependency.
      'id, kind, title, season_number, release_date, runtime_minutes, episode_count, overview, poster_path, backdrop_path, genres, provenance, tmdb_id, original_language, certification, fetched_at, parent:parent_id(id, title, poster_path, backdrop_path, genres, original_language, certification)',
    )
    .eq('id', id)
    .single();
  if (titleError) throw titleError;
  return data;
}

/** Start on a confirmed title tap. The page joins the same in-flight request. */
export function warmTitle(client: QueryClient, id: string, source?: HeroSources) {
  if (!id) return;
  if (titleAccentEnabled()) void hydrateAccentCache();
  // Feed cards already know the exact public artwork path. Begin the same
  // image the destination will display while the catalogue read is in flight.
  const art = source && heroArtwork(source);
  if (art?.uri && typeof Image.prefetch === 'function') {
    const uri = art.uri;
    void Promise.resolve(Image.prefetch(uri, 'memory-disk'))
      .then((cached) => {
        if (cached && art.treatment === 'backdrop') warmBackdrop(uri, BACKDROP_ASPECT);
      })
      .catch(() => {});
  }
  void client
    .fetchQuery({
      queryKey: queryKeys.title(id),
      queryFn: () => fetchTitle(id),
    })
    .then((row) => {
      const parent = Array.isArray(row?.parent) ? row.parent[0] : row?.parent;
      const uri = backdropUri(row?.backdrop_path ?? parent?.backdrop_path, 'hero');
      if (uri) warmBackdrop(uri, BACKDROP_ASPECT);
    })
    .catch(() => {
      // Navigation continues. The page owns its retry and error presentation.
    });
}
