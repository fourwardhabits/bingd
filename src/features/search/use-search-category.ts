import { HONEY } from '@/ui/tokens/wine';
import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';

import { canonicalGenres } from '@/features/awards/genres';
import { queryKeys } from '@/lib/query';
import { after, readAllByKey } from '@/lib/read-all';
import { supabase } from '@/lib/supabase';

import { isFiltered, type CollectionFilters } from '@/features/collection/filters';
import type { ForYouScoring } from '@/features/recommendations/use-for-you';
import type { CategoryRule, CuratedTitle, SearchCategory } from './categories';
import { storedLabelsFor } from './genre-aliases';

/** One title on a discovery shelf: enough to draw a poster and open the title page. */
export type CategoryTitle = {
  id: string;
  kind: 'movie' | 'series' | 'season';
  title: string;
  year: number | null;
  posterPath: string | null;
};

export type CategoryShelf = {
  items: CategoryTitle[];
  /** A personal shelf with nothing in it: the screen explains it or offers `fallbackId`. */
  empty: boolean;
};

/** How many titles a shelf asks for. A shelf is a browse row, not a full catalogue page. */
export const SHELF_LIMIT = 24;

type MediaRow = {
  id: string;
  kind: CategoryTitle['kind'];
  title: string;
  release_date: string | null;
  poster_path: string | null;
  tmdb_id?: number | null;
  genres?: string[] | null;
  runtime_minutes?: number | null;
  parent_id?: string | null;
  episode_count?: number | null;
};

const COLUMNS = 'id, kind, title, release_date, poster_path';

const toTitle = (row: MediaRow): CategoryTitle => ({
  id: row.id,
  kind: row.kind,
  title: row.title,
  year: row.release_date ? Number(row.release_date.slice(0, 4)) : null,
  posterPath: row.poster_path,
});

/** Curated ids, resolved through the catalogue and kept in the list's own order. */
export async function readCurated(titles: readonly CuratedTitle[]): Promise<CategoryTitle[]> {
  const byKind = (kind: CuratedTitle['kind']) =>
    titles.filter((title) => title.kind === kind).map((title) => title.tmdbId);
  const reads = (['movie', 'series'] as const)
    .filter((kind) => byKind(kind).length > 0)
    .map(async (kind) => {
      const { data, error } = await supabase
        .from('media_items')
        .select(`${COLUMNS}, tmdb_id`)
        .eq('kind', kind)
        .in('tmdb_id', byKind(kind));
      if (error) throw error;
      return (data ?? []) as MediaRow[];
    });
  const rows = (await Promise.all(reads)).flat();
  const found = new Map(rows.map((row) => [`${row.kind}:${row.tmdb_id}`, row]));
  return titles
    .map((title) => found.get(`${title.kind}:${title.tmdbId}`))
    .filter((row): row is MediaRow => Boolean(row))
    .map(toTitle);
}

/** Films inside the runtime bounds, most popular first. */
async function readRuntime(minMinutes: number, maxMinutes: number): Promise<CategoryTitle[]> {
  const { data, error } = await supabase
    .from('media_items')
    .select(`${COLUMNS}, runtime_minutes`)
    .eq('kind', 'movie')
    .gte('runtime_minutes', minMinutes)
    .lte('runtime_minutes', maxMinutes)
    .not('poster_path', 'is', null)
    .order('popularity', { ascending: false, nullsFirst: false })
    .limit(SHELF_LIMIT);
  if (error) throw error;
  return ((data ?? []) as MediaRow[])
    .filter(
      (row) =>
        row.runtime_minutes != null &&
        row.runtime_minutes >= minMinutes &&
        row.runtime_minutes <= maxMinutes,
    )
    .map(toTitle);
}

/** Ids per request in the Weekend reads: well inside a URL, and fewer than a page of rows. */
export const WEEKEND_ID_CHUNK = 80;

const chunk = <T,>(items: readonly T[], size: number): T[][] => {
  const parts: T[][] = [];
  for (let at = 0; at < items.length; at += size) parts.push(items.slice(at, at + size));
  return parts;
};

type SeasonRow = { id: string; parent_id: string | null; season_number: number | null; episode_count: number | null };

/**
 * **Series you can finish in a weekend: one regular season, season 1, with a known and short
 * episode count** — selected season-first (L1d, §65.2 #03).
 *
 * It used to read the 96 most popular series and look for short seasons among them. On the
 * preview catalogue that window held none of the 20 eligible series (the first was #241), so
 * the shelf was empty however the catalogue grew. Now the short first seasons are found
 * first, and their series are ranked after:
 *
 *   1. **Every** season 1 with 1…max episodes, paged by keyset (`readAllByKey`): no 1,000-row
 *      cap, and a ceiling that errors rather than returning part of the list.
 *   2. Any of those series with another regular season (2 or later) is out: a long-running
 *      show is not a weekend. Read per chunk of ids, each chunk paged to exhaustion.
 *   3. The surviving series themselves (with a poster), per chunk — a chunk of N ids is at
 *      most N rows, so no page can truncate it — then ranked by popularity, id to break ties.
 *
 * Excluded by construction: several regular seasons; a series whose only catalogue season is
 * season 2 (step 1 asks for season 1); specials only (season 0 is never season 1); unknown or
 * zero episode counts (step 1 asks for a count in range). Specials beside a short season 1 do
 * not disqualify it — season 0 is not a season you binge.
 */
async function readWeekend(maxEpisodes: number): Promise<CategoryTitle[]> {
  const firsts = await readAllByKey<SeasonRow>(
    (cursor, limit) =>
      after(
        supabase
          .from('media_items')
          .select('id, parent_id, season_number, episode_count')
          .eq('kind', 'season')
          .eq('season_number', 1)
          .gte('episode_count', 1)
          .lte('episode_count', maxEpisodes)
          .not('parent_id', 'is', null),
        'id',
        cursor,
      )
        .order('id', { ascending: true })
        .limit(limit),
    (row) => [row.id],
  );
  if (firsts.error) throw firsts.error;

  // One candidate per series, whatever the catalogue holds twice.
  const candidates = [
    ...new Set(
      (firsts.data ?? [])
        .filter((row) => row.parent_id && row.episode_count != null && row.episode_count >= 1 && row.episode_count <= maxEpisodes)
        .map((row) => row.parent_id as string),
    ),
  ].sort();
  if (candidates.length === 0) return [];

  const parts = chunk(candidates, WEEKEND_ID_CHUNK);

  const later = await Promise.all(
    parts.map((ids) =>
      readAllByKey<SeasonRow>(
        (cursor, limit) =>
          after(
            supabase
              .from('media_items')
              .select('id, parent_id, season_number, episode_count')
              .eq('kind', 'season')
              .in('parent_id', ids)
              .gte('season_number', 2),
            'id',
            cursor,
          )
            .order('id', { ascending: true })
            .limit(limit),
        (row) => [row.id],
      ),
    ),
  );
  const multiSeason = new Set<string>();
  for (const result of later) {
    if (result.error) throw result.error;
    for (const row of result.data ?? []) if (row.parent_id) multiSeason.add(row.parent_id);
  }
  const eligible = candidates.filter((id) => !multiSeason.has(id));
  if (eligible.length === 0) return [];

  const parents = await Promise.all(
    chunk(eligible, WEEKEND_ID_CHUNK).map((ids) =>
      supabase
        .from('media_items')
        .select(`${COLUMNS}, popularity`)
        .eq('kind', 'series')
        .in('id', ids)
        .not('poster_path', 'is', null)
        // A chunk of N ids is at most N rows, far below a page; the limit says so.
        .limit(ids.length),
    ),
  );
  const series: (MediaRow & { popularity?: number | null })[] = [];
  const seen = new Set<string>();
  for (const result of parents) {
    if (result.error) throw result.error;
    for (const row of (result.data ?? []) as (MediaRow & { popularity?: number | null })[]) {
      if (seen.has(row.id)) continue;
      seen.add(row.id);
      series.push(row);
    }
  }
  return series
    .sort((a, b) => (b.popularity ?? -1) - (a.popularity ?? -1) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .slice(0, SHELF_LIMIT)
    .map(toTitle);
}

/** A genre across both media, filtered again by the shared vocabulary. */
async function readGenre(rule: Extract<CategoryRule, { kind: 'genre' }>): Promise<CategoryTitle[]> {
  const { data, error } = await supabase
    .from('media_items')
    .select(`${COLUMNS}, genres`)
    .in('kind', ['movie', 'series'])
    .overlaps('genres', storedLabelsFor(rule.genre))
    .not('poster_path', 'is', null)
    .order('popularity', { ascending: false, nullsFirst: false })
    .limit(SHELF_LIMIT);
  if (error) throw error;
  return ((data ?? []) as MediaRow[])
    .filter((row) => canonicalGenres(row.genres).has(rule.genre))
    .map(toTitle);
}

/**
 * The viewer's titles watched at least twice, most watched first. Own rows only: the read is
 * the viewer's watch events, which RLS limits to the viewer, and nothing about anybody else
 * is asked for or shown.
 */
async function readRewatches(viewerId: string): Promise<CategoryTitle[]> {
  // Every watch, paged by keyset: an unbounded select stops silently at one PostgREST page
  // (1,000 rows), and a heavy logger's rewatch counts would then be quietly wrong
  // (`read-all.ts`). The ceiling there is an error, not a partial shelf.
  const { data, error } = await readAllByKey<{ id: string; media_item_id: string }>(
    (cursor, limit) =>
      after(
        supabase.from('watch_events').select('id, media_item_id').eq('user_id', viewerId),
        'id',
        cursor,
      )
        .order('id', { ascending: true })
        .limit(limit),
    (row) => [row.id],
  );
  if (error) throw error;
  const counts = new Map<string, number>();
  for (const row of data ?? []) {
    counts.set(row.media_item_id, (counts.get(row.media_item_id) ?? 0) + 1);
  }
  const repeated = [...counts.entries()]
    .filter(([, count]) => count >= 2)
    .sort((a, b) => b[1] - a[1])
    .map(([id]) => id)
    .slice(0, SHELF_LIMIT);
  if (repeated.length === 0) return [];
  const { data: rows, error: rowError } = await supabase
    .from('media_items')
    .select(COLUMNS)
    .in('id', repeated);
  if (rowError) throw rowError;
  const byId = new Map(((rows ?? []) as MediaRow[]).map((row) => [row.id, row]));
  return repeated
    .map((id) => byId.get(id))
    .filter((row): row is MediaRow => Boolean(row))
    .map(toTitle);
}

/**
 * **A curated shelf in this viewer's order** (BI3), read from what is already cached.
 *
 * The freshest successful, unfiltered Movies slate of *this* viewer (the For You key leads
 * with the viewer, so another account's slate on the device is never read) ranks the films it
 * scored, highest first. Everything it did not score (seen, vetoed, a series, or no slate
 * yet) keeps the editorial order after them. No request, no stored order, nothing shown as a
 * score: the weights only order, and the public shelf cache itself is never rewritten.
 */
export function orderedShelf(client: QueryClient, viewer: string, items: CategoryTitle[]) {
  const latest = client.getQueryCache().findAll({ queryKey: ['for-you', viewer, 'movies'] })
    .filter(q => {
      const filters = q.queryKey[4] as CollectionFilters | undefined;
      return filters && !isFiltered(filters) && q.state.status === 'success' &&
        !q.state.isInvalidated && Date.now() - q.state.dataUpdatedAt < 30 * 60_000;
    }).sort((a,b) => b.state.dataUpdatedAt - a.state.dataUpdatedAt)[0];
  const data = latest?.state.data as ForYouScoring | undefined;
  if (!data?.scored?.length) return items;
  const weights = new Map(data.scored.filter(row => Number.isFinite(row.explanation.total))
    .map(row => [row.mediaItemId, row.explanation.total]));
  return [...items].sort((a,b) => {
    const x = weights.get(a.id), y = weights.get(b.id);
    return x == null ? (y == null ? 0 : 1) : y == null ? -1 : y - x;
  });
}

async function readDiscovery(): Promise<Record<string, CategoryTitle[]>> {
  const { data, error } = await supabase.rpc('discovery_v2');
  if (error) throw error;
  // Never fill activity rows with unrelated titles or expose a partial shelf.
  return eligibleDiscovery(data ?? {});
}

export function eligibleDiscovery(raw: Record<string, CategoryTitle[]>) {
  const shelves: Record<string, CategoryTitle[]> = {};
  for (const [id, rows] of Object.entries(raw)) {
    const seen = new Set<string>();
    const items = rows.filter((row) => {
      if (!row?.posterPath || !row.id || seen.has(row.id)) return false;
      seen.add(row.id);
      return true;
    }).slice(0, 21);
    if (items.length >= 15) shelves[id] = items;
  }
  return shelves;
}
export function useDiscovery(viewerId?: string) {
  return useQuery({
    queryKey: ['search-discovery-v2', viewerId, '15-21'],
    queryFn: readDiscovery,
    staleTime: Infinity,
    enabled: HONEY && !!viewerId,
    retry: 1,
  });
}

export async function readCategory(
  rule: CategoryRule,
  viewerId: string | null,
): Promise<CategoryTitle[]> {
  switch (rule.kind) {
    case 'activity':
      return viewerId ? (await readDiscovery())[rule.id] ?? [] : [];
    case 'curated':
      return readCurated(rule.titles);
    case 'runtime':
      return readRuntime(rule.minMinutes, rule.maxMinutes);
    case 'weekend':
      return readWeekend(rule.maxEpisodes);
    case 'genre':
      return readGenre(rule);
    case 'rewatches':
      return viewerId ? readRewatches(viewerId) : [];
  }
}

/**
 * One shelf. Long-lived and kept through same-key refetches, so a shelf holds still while
 * the reader types and when they come back from a title (§65.2 #03).
 *
 * **No placeholder data, on purpose.** A different key is a different shelf or a different
 * viewer: keeping the previous answer on screen while the new one loads would show one
 * account's On Repeat to the next account on the device, or Food Classics under the On
 * Repeat heading. A same-key refetch needs no placeholder — the query keeps its own data
 * while it refetches.
 */
export function useSearchCategory(
  category: SearchCategory | null,
  viewerId: string | null,
  { enabled = true }: { enabled?: boolean } = {},
) {
  const client = useQueryClient();
  const personal = category?.rule.kind === 'rewatches' || category?.rule.kind === 'activity';
  const curated = category?.rule.kind === 'curated';
  // Stable per viewer, so the order is worked out once per shelf answer, not on every render.
  const select = useCallback(
    (shelf: CategoryShelf): CategoryShelf =>
      !HONEY && viewerId && curated ? { ...shelf, items: orderedShelf(client, viewerId, shelf.items) } : shelf,
    [client, viewerId, curated],
  );
  return useQuery({
    // A revised editorial lineup must not reuse the previous six-hour shelf.
    queryKey: [
      ...queryKeys.searchCategory(category?.id ?? 'none', personal ? viewerId : null),
      ...(category?.rule.kind === 'curated'
        ? [category.rule.titles.map((t) => [t.kind, t.tmdbId])]
        : []),
    ],
    enabled: enabled && category !== null,
    select,
    staleTime: personal ? 5 * 60_000 : 6 * 60 * 60_000,
    queryFn: async (): Promise<CategoryShelf> => {
      const rule = category!.rule;
      const items = rule.kind === 'activity' && viewerId
        ? (await client.fetchQuery({ queryKey: ['search-discovery-v2', viewerId, '15-21'], queryFn: readDiscovery, staleTime: Infinity }))[rule.id] ?? []
        : await readCategory(rule, viewerId);
      if (HONEY && rule.kind === 'curated') {
        // The 15-title editorial goal must not turn missing titles into network failures.
        const available = items.filter((item) => item.posterPath).slice(0, 21);
        return { items: available, empty: available.length === 0 };
      }
      return { items, empty: items.length === 0 };
    },
  });
}
