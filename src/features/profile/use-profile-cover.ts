import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { backdropUri, posterUri } from '@/lib/images';
import { queryKeys } from '@/lib/query';
import { supabase } from '@/lib/supabase';

/**
 * **The profile cover** (§65.2 #04; schema 20261226000100, proposed).
 *
 * Three answers, in order:
 *
 *   1. **Chosen**: the owner set a film or series with `set_profile_cover`. Read through
 *      `public_profiles`, so a viewer who may not read the profile gets nothing.
 *   2. **Automatic**: the first title in the profile's Top ranked list that has art — data
 *      this viewer is already shown on the same page. Never watch history: an automatic
 *      cover must not say anything the profile does not already say (§65.2 #04).
 *   3. **None**: a neutral backdrop, drawn by the screen.
 *
 * **Older-backend safe.** The chosen-cover read is its own query. Against a database
 * without the column, PostgREST refuses the select (42703 or PGRST204); that is read as
 * "nothing chosen" and the page falls through to automatic, so a client ahead of its
 * backend loses the feature and nothing else.
 */

export type CoverSource = 'chosen' | 'automatic' | 'none';

export type ProfileCover = {
  source: CoverSource;
  /** The art to draw, or null for the neutral backdrop. */
  uri: string | null;
  /** The catalogue row the art belongs to, when there is one. */
  mediaItemId: string | null;
};

/** A ranked title the page already holds, enough to pick an automatic cover from. */
export type CoverCandidate = {
  mediaItemId: string;
  backdropPath?: string | null;
  posterPath?: string | null;
};

type CoverRow = {
  id: string;
  backdrop_path: string | null;
  poster_path: string | null;
};

/** PostgREST's answers for a column the database does not have. */
const MISSING_COLUMN = new Set(['42703', 'PGRST204']);
/** PostgREST's answers for a function the database does not have (`set_profile_cover`). */
const MISSING_FUNCTION = new Set(['PGRST202', '42883']);

/**
 * **Whether a cover error means this backend has no covers** (§65 review #04, L3m), as
 * opposed to a failure worth trying again. The owner is never offered a write the server
 * cannot take, nor told to check a connection that is fine.
 */
export const coverUnsupported = (error: unknown) => {
  const code = String((error as { code?: string } | null)?.code ?? '');
  return MISSING_COLUMN.has(code) || MISSING_FUNCTION.has(code);
};

/**
 * What the owner can do with the cover right now: `supported` once the read says the backend
 * has covers; `unsupported` when it has none (42703 / PGRST204), so nothing is offered;
 * `failed` when the read failed for another reason and nothing is cached, so the sheet can say
 * so and try again; `unknown` while the first read is in flight.
 */
export type CoverAvailability = 'unknown' | 'supported' | 'unsupported' | 'failed';

const artOf = (backdrop: string | null | undefined, poster: string | null | undefined) =>
  backdropUri(backdrop, 'hero') ?? posterUri(poster, 'card') ?? null;

/**
 * The chosen cover id, and whether this backend has covers at all. An older backend (no
 * column) answers `{ supported: false, id: null }`; any other failure is thrown.
 */
export async function readChosenCover(
  userId: string,
): Promise<{ supported: boolean; id: string | null }> {
  const { data, error } = await supabase
    .from('public_profiles')
    .select('cover_media_item_id')
    .eq('id', userId)
    .maybeSingle();
  if (error) {
    if (MISSING_COLUMN.has(String((error as { code?: string }).code))) {
      return { supported: false, id: null };
    }
    throw error;
  }
  const id = ((data as { cover_media_item_id?: string | null } | null)?.cover_media_item_id ??
    null) as string | null;
  return { supported: true, id };
}

/** The chosen cover id, or null for automatic (including an older backend). */
export async function readChosenCoverId(userId: string): Promise<string | null> {
  return (await readChosenCover(userId)).id;
}

/** Pure: the cover to draw from what has been read. */
export function resolveCover(
  chosen: CoverRow | null,
  candidates: readonly CoverCandidate[],
): ProfileCover {
  if (chosen) {
    const uri = artOf(chosen.backdrop_path, chosen.poster_path);
    if (uri) return { source: 'chosen', uri, mediaItemId: chosen.id };
  }
  for (const candidate of candidates) {
    const uri = artOf(candidate.backdropPath, candidate.posterPath);
    if (uri) return { source: 'automatic', uri, mediaItemId: candidate.mediaItemId };
  }
  return { source: 'none', uri: null, mediaItemId: null };
}

/**
 * The cover for a profile the viewer is looking at. `candidates` are the profile's Top
 * ranked titles as the page already read them, in order.
 */
export function useProfileCover(
  userId: string | null,
  candidates: readonly CoverCandidate[] = [],
) {
  const chosen = useQuery({
    queryKey: queryKeys.profileCover(userId ?? ''),
    enabled: Boolean(userId),
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<{ supported: boolean; row: CoverRow | null }> => {
      const { supported, id } = await readChosenCover(userId!);
      if (!id) return { supported, row: null };
      const { data, error } = await supabase
        .from('media_items')
        .select('id, backdrop_path, poster_path')
        .eq('id', id)
        .maybeSingle();
      if (error) throw error;
      return { supported, row: (data as CoverRow | null) ?? null };
    },
  });
  const availability: CoverAvailability = chosen.data
    ? chosen.data.supported
      ? 'supported'
      : 'unsupported'
    : chosen.isError
      ? 'failed'
      : 'unknown';
  return {
    ...resolveCover(chosen.data?.row ?? null, candidates),
    loading: chosen.isPending && Boolean(userId),
    /** Whether the owner has picked one (drives "Reset to automatic"). */
    hasChosen: Boolean(chosen.data?.row),
    availability,
    /** Reads the chosen cover again (the sheet's Try again; a pull refetches by key). */
    retry: () => void chosen.refetch(),
  };
}

/** Owner only: choose a film or series, or pass null to go back to automatic. */
export function useSetProfileCover(userId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (mediaItemId: string | null) => {
      const { error } = await supabase.rpc('set_profile_cover', {
        p_media_item_id: mediaItemId,
      });
      if (error) throw error;
      return mediaItemId;
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: queryKeys.profileCover(userId) }),
  });
}
