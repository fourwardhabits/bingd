import { movieRuns } from '../movie-runs';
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

describe('Quick Add movie runs', () => {
  const movie = (tmdb_id: number) => ({ ...titles[0]!, id: 'm' + tmdb_id, tmdb_id });
  const shrek = movie(808);
  const siblings = [movie(809), movie(810), movie(10192)];
  const pool = [...titles, ...siblings.slice().reverse()];
  const run = {
    kind: 'movie' as const,
    catalog: [shrek, ...pool],
    seen: new Set<string>(),
    picks: [shrek],
    drawn: [shrek],
  };
  it('uses one tap, keeps the first row and groups two sequels in release order', () => {
    const page = nextBatch(pool, [], true, run);
    expect(page.slice(0, 3)).toEqual(titles.slice(0, 3));
    expect(page.slice(3, 5)).toEqual(siblings.slice(0, 2));
    expect(page).toHaveLength(24);
    expect(new Set(page).size).toBe(24);
    expect(nextBatch(pool, [], true, { ...run, picks: [] })).toEqual(titles.slice(0, 24));
  });
  it('supports history, search picks without TMDB IDs and previously offered sequels', () => {
    const history = { ...run, seen: new Set([shrek.id]), picks: [], drawn: [] };
    expect(nextBatch(pool, [], false, history).slice(3, 5)).toEqual(siblings.slice(0, 2));
    const search = { ...titles[0]!, id: shrek.id };
    expect(nextBatch(pool, [], true, { ...run, picks: [search] }).slice(3, 5)).toEqual(siblings.slice(0, 2));
    const drawn = [shrek, siblings[0]!];
    const remaining = pool.filter((x) => !drawn.some((item) => item.id === x.id));
    expect(nextBatch(remaining, [], true, { ...run, drawn })).toEqual(titles.slice(0, 24));
  });
  it('never guesses from titles, series IDs, selected siblings or remakes', () => {
    const base = titles.slice(0, 24);
    expect(nextBatch(pool, [], true, { ...run, kind: 'series' })).toEqual(base);
    expect(nextBatch(pool, [], true, { ...run, picks: [{ ...movie(99999), title: 'Shrek' }] })).toEqual(base);
    const picks = [shrek, siblings[0]!];
    expect(nextBatch(pool, [], true, { ...run, picks }).slice(3, 5)).toEqual(siblings.slice(1));
    expect(nextBatch([...titles, movie(841)], [], true, { ...run, picks: [movie(438631)] })).toEqual(base);
  });
});

test('movie groups are disjoint, positive and never exceed the six promotions budget', () => {
  const ids = movieRuns.flat();
  expect(new Set(ids).size).toBe(ids.length);
  for (const run of movieRuns) {
    expect(run.length).toBeGreaterThan(1);
    expect(run.every((id) => Number.isSafeInteger(id) && id > 0)).toBe(true);
    const [first, ...others] = run.map((tmdb_id) => ({ ...titles[0]!, id: 'm' + tmdb_id, tmdb_id }));
    const pool = [...titles, ...others.slice().reverse()];
    const page = nextBatch(pool, titles.slice(-3).map(signal), true, {
      kind: 'movie', catalog: pool, seen: new Set(), picks: [first!], drawn: [],
    });
    expect(page.slice(3, 3 + Math.min(others.length, 2))).toEqual(others.slice(0, 2));
    expect(page.filter((t) => !titles.slice(0, 24).some((item) => item.id === t.id))).toHaveLength(6);
    expect(new Set(page).size).toBe(24);
  }
});
