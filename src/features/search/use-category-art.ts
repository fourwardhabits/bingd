import { HONEY } from '@/ui/tokens/wine';
import { useQuery } from '@tanstack/react-query';

import { backdropUri } from '@/lib/images';
import { supabase } from '@/lib/supabase';

import { SEARCH_CATEGORIES, type CuratedTitle } from './categories';

/**
 * **A landscape still for each Search category that has a representative one** (§68, site
 * v9; new layout only).
 *
 * A curated category's still is its first listed title with a backdrop in the public
 * catalogue. Weekend Binge and Under 100 Minutes, whose shelves are rules, take a still from
 * a short editorial list of public titles that meet their rule (checked against a staging
 * catalogue, read only): it is a picture for the card and changes nothing on the shelf,
 * which keeps its own membership and order. A film's runtime is checked against the rule
 * where the catalogue has one.
 *
 * All of it comes from **one** read, so the cards never wait on each other. On Repeat keeps
 * its drawn graphic: its titles would be the reader's own rewatches, and nothing here reads
 * anybody's history. A category with no still yet (loading, failed, or no backdrop on any
 * of its titles) draws its graphic: never an empty box, and never an unrelated still.
 */
export type CategoryArt = Readonly<Record<string, string>>;

/** Representative public titles for the two rule shelves, preferred first. */
export const REPRESENTATIVE_TITLES: Readonly<Record<string, readonly CuratedTitle[]>> = {
  'weekend-binge': [
    { kind: 'series', tmdbId: 92749, title: 'Moon Knight' },
    { kind: 'series', tmdbId: 16997, title: 'The Pacific' },
    { kind: 'series', tmdbId: 17627, title: 'The Take' },
  ],
  'under-100': [
    { kind: 'movie', tmdbId: 389, title: '12 Angry Men' },
    { kind: 'movie', tmdbId: 862, title: 'Toy Story' },
    { kind: 'movie', tmdbId: 8392, title: 'My Neighbor Totoro' },
  ],
};

type Source = {
  id: string;
  titles: readonly CuratedTitle[];
  runtime?: { minMinutes: number; maxMinutes: number };
};

const SOURCES: readonly Source[] = SEARCH_CATEGORIES.flatMap((category): Source[] => {
  if (category.rule.kind === 'curated')
    return [{ id: category.id, titles: category.rule.titles }];
  const titles = REPRESENTATIVE_TITLES[category.id];
  if (!titles) return [];
  return [
    {
      id: category.id,
      titles,
      ...(category.rule.kind === 'runtime'
        ? {
            runtime: {
              minMinutes: category.rule.minMinutes,
              maxMinutes: category.rule.maxMinutes,
            },
          }
        : null),
    },
  ];
});

export const CATEGORY_ART_KEY = ['search-category-art', 2] as const;

type Row = {
  kind: CuratedTitle['kind'];
  tmdb_id: number;
  backdrop_path: string | null;
  runtime_minutes: number | null;
};

const withinRuntime = (row: Row, runtime: Source['runtime']) =>
  !runtime ||
  row.runtime_minutes == null ||
  (row.runtime_minutes >= runtime.minMinutes && row.runtime_minutes <= runtime.maxMinutes);

export async function readCategoryArt(): Promise<CategoryArt> {
  const ids = [
    ...new Set(SOURCES.flatMap(({ titles }) => titles.map((title) => title.tmdbId))),
  ];
  if (ids.length === 0) return {};
  const { data, error } = await supabase
    .from('media_items')
    .select('kind, tmdb_id, backdrop_path, runtime_minutes')
    .in('kind', ['movie', 'series'])
    .in('tmdb_id', ids);
  if (error) throw error;
  // Keyed by kind as well: a film and a series can share a TMDB number.
  const found = new Map(
    ((data ?? []) as Row[]).map((row) => [`${row.kind}:${row.tmdb_id}`, row]),
  );
  const art: Record<string, string> = {};
  for (const { id, titles, runtime } of SOURCES) {
    for (const title of titles) {
      const row = found.get(`${title.kind}:${title.tmdbId}`);
      const uri = row && withinRuntime(row, runtime) ? backdropUri(row.backdrop_path) : null;
      if (uri) {
        art[id] = uri;
        break;
      }
    }
  }
  return art;
}

export function useCategoryArt(): CategoryArt {
  const query = useQuery({
    queryKey: CATEGORY_ART_KEY,
    queryFn: readCategoryArt,
    enabled: !HONEY,
    // Catalogue art changes rarely; a failure only leaves the graphics up.
    staleTime: 24 * 60 * 60 * 1000,
    retry: 1,
  });
  return query.data ?? {};
}
