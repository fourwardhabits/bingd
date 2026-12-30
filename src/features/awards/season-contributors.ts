import type { WatchedTitle } from './tracks';

// Match the Season Ticket metric. Specials and repeated viewings never count.
export function seasonContributors(
  watched: readonly Pick<
    WatchedTitle,
    'kind' | 'parentId' | 'seasonNumber' | 'seriesTitle' | 'mediaItemId'
  >[],
) {
  const byShow = new Map<string, { id: string; name: string; numbers: number[] }>();
  for (const row of watched) {
    if (row.kind !== 'season' || !row.seasonNumber || row.seasonNumber < 1) continue;
    const id = row.parentId ?? row.mediaItemId;
    const show = byShow.get(id) ?? {
      id,
      name: row.seriesTitle || 'Untitled show',
      numbers: [] as number[],
    };
    if (!show.numbers.includes(row.seasonNumber)) show.numbers.push(row.seasonNumber);
    byShow.set(id, show);
  }
  return [...byShow.values()]
    .filter((show) => show.numbers.length >= 3)
    .map((show) => ({ ...show, numbers: show.numbers.sort((a, b) => a - b) }));
}
