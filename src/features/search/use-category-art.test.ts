import { DESERT_EPICS, FOOD_CLASSICS, SEARCH_CATEGORIES } from './categories';
import { REPRESENTATIVE_TITLES, readCategoryArt } from './use-category-art';

/**
 * §68 (Suraj's U4 review, site v9): Search's category stills come from one catalogue read,
 * never one per card: the curated categories' own titles and the two rule shelves'
 * representatives. Each is the first listed title with a backdrop, matched by kind as well
 * as TMDB number. No history is read, so On Repeat keeps its graphic.
 */
type Call = { method: string; args: unknown[] };
let mockCalls: Call[][] = [];
let mockAnswer: { data: unknown[] | null; error: unknown } = { data: [], error: null };

jest.mock('@/lib/supabase', () => ({
  supabase: {
    from: (table: string) => {
      const calls: Call[] = [{ method: 'from', args: [table] }];
      mockCalls.push(calls);
      const chain: Record<string, unknown> = {};
      for (const method of ['select', 'eq', 'in']) {
        chain[method] = (...args: unknown[]) => {
          calls.push({ method, args });
          return chain;
        };
      }
      chain.then = (resolve: (value: unknown) => unknown) => resolve(mockAnswer);
      return chain;
    },
  },
}));

const row = (
  kind: 'movie' | 'series',
  tmdbId: number,
  backdrop: string | null,
  runtime: number | null = null,
) => ({
  kind,
  tmdb_id: tmdbId,
  backdrop_path: backdrop,
  runtime_minutes: runtime,
});

beforeEach(() => {
  mockCalls = [];
  mockAnswer = { data: [], error: null };
});

it('reads every curated id in one request, from the public catalogue only', async () => {
  await readCategoryArt();
  expect(mockCalls).toHaveLength(1);
  const [call] = mockCalls;
  expect(call![0]).toEqual({ method: 'from', args: ['media_items'] });
  expect(call).toContainEqual({
    method: 'select',
    args: ['kind, tmdb_id, backdrop_path, runtime_minutes'],
  });
  const ids = call!.find((step) => step.method === 'in' && step.args[0] === 'tmdb_id')!
    .args[1] as number[];
  for (const title of [
    ...DESERT_EPICS,
    ...FOOD_CLASSICS,
    ...REPRESENTATIVE_TITLES['weekend-binge']!,
    ...REPRESENTATIVE_TITLES['under-100']!,
  ])
    expect(ids).toContain(title.tmdbId);
  expect(new Set(ids).size).toBe(ids.length);
});

it('takes the first listed title that has a backdrop, in each category', async () => {
  mockAnswer = {
    data: [
      // Lawrence of Arabia has none; Dune is next in the list.
      row('movie', 947, null),
      row('movie', 438631, '/dune.jpg'),
      row('movie', 693134, '/dune2.jpg'),
      // The Bear, the first Food Classic, is a series.
      row('series', 136315, '/bear.jpg'),
      row('movie', 2062, '/ratatouille.jpg'),
    ],
    error: null,
  };
  const art = await readCategoryArt();
  expect(art['desert-epics']).toMatch(/\/dune\.jpg$/);
  expect(art['food-classics']).toMatch(/\/bear\.jpg$/);
  // On Repeat never has a still; nor does a rule shelf none of whose titles came back.
  expect(Object.keys(art).sort()).toEqual(['desert-epics', 'food-classics']);
});

it('never borrows a still across kinds or from another title', async () => {
  mockAnswer = {
    data: [
      // A film that shares The Bear's TMDB number is not The Bear.
      row('movie', 136315, '/not-the-bear.jpg'),
      row('movie', 999999, '/unrelated.jpg'),
    ],
    error: null,
  };
  const art = await readCategoryArt();
  expect(art['food-classics']).toBeUndefined();
  expect(art['desert-epics']).toBeUndefined();
});

it('fails as a whole on a read error, so the cards keep their graphics', async () => {
  mockAnswer = { data: null, error: new Error('offline') };
  await expect(readCategoryArt()).rejects.toThrow('offline');
});

/**
 * Suraj's staging check (read only): Weekend Binge and Under 100 Minutes take a still from
 * public titles that meet their rule, so the first three cards are not all graphics.
 * Matched by kind and TMDB number, 12 Angry Men preferred, a film's runtime held to the
 * rule where the catalogue has one, and On Repeat left to its graphic.
 */
describe('the rule shelves', () => {
  it('lists representatives by kind and number, 12 Angry Men first', () => {
    expect(REPRESENTATIVE_TITLES['weekend-binge']).toEqual([
      { kind: 'series', tmdbId: 92749, title: 'Moon Knight' },
      { kind: 'series', tmdbId: 16997, title: 'The Pacific' },
      { kind: 'series', tmdbId: 17627, title: 'The Take' },
    ]);
    expect(REPRESENTATIVE_TITLES['under-100']!.map((title) => title.tmdbId)).toEqual([
      389, 862, 8392,
    ]);
    expect(REPRESENTATIVE_TITLES['under-100']!.every((title) => title.kind === 'movie')).toBe(
      true,
    );
    expect(REPRESENTATIVE_TITLES['on-repeat']).toBeUndefined();
  });

  it('takes the first eligible representative with a backdrop', async () => {
    mockAnswer = {
      data: [
        row('series', 92749, '/moon-knight.jpg'),
        row('series', 16997, '/pacific.jpg'),
        row('movie', 389, '/twelve.jpg', 96),
        row('movie', 862, '/toy-story.jpg', 81),
      ],
      error: null,
    };
    const art = await readCategoryArt();
    expect(art['weekend-binge']).toMatch(/\/moon-knight\.jpg$/);
    expect(art['under-100']).toMatch(/\/twelve\.jpg$/);
    expect(art['on-repeat']).toBeUndefined();
  });

  it('skips a film outside the runtime rule, and a series row for a film number', async () => {
    mockAnswer = {
      data: [
        // 12 Angry Men read back longer than the rule allows: skipped for Toy Story.
        row('movie', 389, '/twelve.jpg', 140),
        row('movie', 862, '/toy-story.jpg', 81),
        // A film row under Moon Knight's number is not Moon Knight.
        row('movie', 92749, '/wrong-kind.jpg'),
        row('series', 16997, null),
        row('series', 17627, '/the-take.jpg'),
      ],
      error: null,
    };
    const art = await readCategoryArt();
    expect(art['under-100']).toMatch(/\/toy-story\.jpg$/);
    expect(art['weekend-binge']).toMatch(/\/the-take\.jpg$/);
  });

  it('is a picture only: the shelves keep their members, rules and order', async () => {
    const before = JSON.stringify(SEARCH_CATEGORIES);
    mockAnswer = {
      data: [row('series', 92749, '/moon-knight.jpg'), row('movie', 389, '/twelve.jpg', 96)],
      error: null,
    };
    await readCategoryArt();
    expect(JSON.stringify(SEARCH_CATEGORIES)).toBe(before);
    // One read of the public catalogue: no rankings, watches or anybody's history.
    expect(mockCalls).toHaveLength(1);
    expect(mockCalls[0]![0]).toEqual({ method: 'from', args: ['media_items'] });
  });

  it('accepts a representative whose runtime the catalogue does not have', async () => {
    mockAnswer = { data: [row('movie', 389, '/twelve.jpg', null)], error: null };
    expect((await readCategoryArt())['under-100']).toMatch(/\/twelve\.jpg$/);
  });
});
