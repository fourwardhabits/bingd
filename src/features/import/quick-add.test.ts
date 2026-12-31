import { anchors, broad, nextBatch, signal } from './quick-add';
import { parseBacklog } from '../ranking/backlog';
const titles = Array.from({ length: 55 }, (_, i) => ({
  id: String(i),
  title: String(i),
  genres: [i < 40 ? 'Drama' : 'Family'],
  poster_path: null,
  release_date: '2003-04-05',
}));
test('broad opening, bounded promotions, undo, and no repeats', () => {
  const signals = titles.slice(-3).map(signal);
  expect(nextBatch(titles, signals, false)).toEqual(titles.slice(0, 24));
  expect(nextBatch(titles, signals.slice(1))).toEqual(titles.slice(0, 24));
  const page = nextBatch(titles, signals);
  expect(page.filter((x) => x.genres?.includes('Family'))).toHaveLength(6);
  expect(new Set(page).size).toBe(24);
  expect(broad('movie', [...titles, ...titles])).toHaveLength(55);
});
test('preserves series rather than treating every non-season as a movie', () => {
  expect(
    parseBacklog({
      status: 'ready',
      targets: [{ media_item_id: 'id', kind: 'series', title: 'Fargo' }],
    }).targets[0]?.kind,
  ).toBe('series');
});

test.each([
  ['movie', 'Parasite', 496243, 48311, 155],
  ['series', 'The Office', 2316, 2996, 1668],
] as const)('only exact %s identities get a starter slot', (kind, title, wanted, other, first) => {
  const ids = anchors[kind];
  expect(ids).toHaveLength(60);
  expect(new Set(ids).size).toBe(60);
  expect(ids.every(Number.isSafeInteger)).toBe(true);
  const ordinary = titles[0]!;
  const namesake = { ...ordinary, id: 'other', title, tmdb_id: other };
  const starter = { ...ordinary, id: 'wanted', title: 'Localized title', tmdb_id: wanted };
  const opener = { ...ordinary, id: 'first', title: 'Renamed opener', tmdb_id: first };
  // Popular rows can include a legitimate remake, and overlap the ID query.
  expect(broad(kind, [ordinary, namesake, starter, opener, starter])).toEqual([
    opener, starter, ordinary, namesake,
  ]);
  // A missing starter never promotes a namesake pulled from the popularity page.
  expect(broad(kind, [ordinary, namesake])).toEqual([ordinary, namesake]);
});
