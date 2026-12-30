import { categoryById } from './categories';
import { readCategory, SHELF_LIMIT, WEEKEND_ID_CHUNK } from './use-search-category';

/**
 * Weekend Binge against an in-memory catalogue that **evaluates** the filters the read sends
 * and caps every response at PostgREST's 1,000 rows (L1d, §65.2 #03).
 *
 * The finding this answers: on the preview catalogue the shelf read the 96 most popular
 * series and found none of the 20 eligible ones — the first sat at #241. A stand-in that
 * answers calls in order could not show that; this one can, because a query only gets the
 * rows its filters select.
 */
type Row = {
  id: string;
  kind: 'movie' | 'series' | 'season';
  title?: string;
  release_date?: string | null;
  poster_path?: string | null;
  popularity?: number | null;
  parent_id?: string | null;
  season_number?: number | null;
  episode_count?: number | null;
};

const PAGE_CAP = 1000;
let mockCatalogue: Row[] = [];
let mockRequests: { filters: string[]; returned: number; inSize: number }[] = [];

jest.mock('@/lib/supabase', () => ({
  supabase: {
    from: () => {
      const tests: ((row: Record<string, unknown>) => boolean)[] = [];
      const filters: string[] = [];
      let order: { column: string; ascending: boolean } | null = null;
      let limit = Infinity;
      let inSize = 0;
      const chain: Record<string, unknown> = {
        select: () => chain,
        eq: (column: string, value: unknown) => {
          filters.push(`eq:${column}`);
          tests.push((row) => row[column] === value);
          return chain;
        },
        in: (column: string, values: unknown[]) => {
          filters.push(`in:${column}`);
          inSize = values.length;
          const wanted = new Set(values);
          tests.push((row) => wanted.has(row[column]));
          return chain;
        },
        gte: (column: string, value: number) => {
          tests.push((row) => typeof row[column] === 'number' && (row[column] as number) >= value);
          return chain;
        },
        lte: (column: string, value: number) => {
          tests.push((row) => typeof row[column] === 'number' && (row[column] as number) <= value);
          return chain;
        },
        gt: (column: string, value: string) => {
          filters.push(`gt:${column}`);
          tests.push((row) => String(row[column]) > value);
          return chain;
        },
        not: (column: string, operator: string, value: unknown) => {
          if (operator === 'is' && value === null) tests.push((row) => row[column] != null);
          return chain;
        },
        order: (column: string, options: { ascending: boolean }) => {
          order = { column, ascending: options.ascending };
          return chain;
        },
        limit: (n: number) => {
          limit = n;
          return chain;
        },
        then: (resolve: (value: unknown) => unknown) => {
          let rows = mockCatalogue.filter((row) => tests.every((test) => test(row as never)));
          if (order) {
            const { column, ascending } = order;
            rows = [...rows].sort((a, b) => {
              const x = (a as never)[column] as string | number;
              const y = (b as never)[column] as string | number;
              return (x < y ? -1 : x > y ? 1 : 0) * (ascending ? 1 : -1);
            });
          }
          // PostgREST: never more than one page, whatever was asked.
          rows = rows.slice(0, Math.min(limit, PAGE_CAP));
          mockRequests.push({ filters, returned: rows.length, inSize });
          return resolve({ data: rows, error: null });
        },
      };
      return chain;
    },
  },
}));

const rule = categoryById('weekend-binge')!.rule;
const pad = (n: number) => String(n).padStart(5, '0');

const series = (id: string, popularity: number, over: Partial<Row> = {}): Row => ({
  id,
  kind: 'series',
  title: id,
  release_date: '2021-01-01',
  poster_path: `/${id}.jpg`,
  popularity,
  ...over,
});
const season = (parent: string, number: number | null, episodes: number | null, suffix = ''): Row => ({
  id: `${parent}~s${number}${suffix}`,
  kind: 'season',
  parent_id: parent,
  season_number: number,
  episode_count: episodes,
  popularity: null,
});

beforeEach(() => {
  mockCatalogue = [];
  mockRequests = [];
});

it('finds eligible series ranked far below the popular window (#241 and later)', async () => {
  // 240 popular long-running shows, then 20 short single-season series.
  for (let i = 0; i < 240; i += 1) {
    const id = `long-${pad(i)}`;
    mockCatalogue.push(series(id, 10_000 - i), season(id, 1, 8), season(id, 2, 8));
  }
  for (let i = 0; i < 20; i += 1) {
    const id = `short-${pad(i)}`;
    mockCatalogue.push(series(id, 500 - i), season(id, 1, 6));
  }
  const items = await readCategory(rule, null);
  expect(items).toHaveLength(20);
  // Popularity order among the eligible.
  expect(items[0]!.id).toBe('short-00000');
  expect(items[19]!.id).toBe('short-00019');
});

it('keeps one short regular season 1, and excludes every other shape', async () => {
  mockCatalogue.push(
    series('ok', 90),
    season('ok', 1, 8),
    series('ok-with-specials', 80),
    season('ok-with-specials', 0, 3),
    season('ok-with-specials', 1, 10),
    series('multi', 99),
    season('multi', 1, 8),
    season('multi', 2, 8),
    series('season-two-alone', 98),
    season('season-two-alone', 2, 8),
    series('specials-only', 97),
    season('specials-only', 0, 6),
    series('unknown-count', 96),
    season('unknown-count', 1, null),
    series('zero-episodes', 95),
    season('zero-episodes', 1, 0),
    series('too-long', 94),
    season('too-long', 1, 12),
    series('no-poster', 93, { poster_path: null }),
    season('no-poster', 1, 8),
    series('unnumbered', 92),
    season('unnumbered', null, 8),
    series('duplicate', 70),
    season('duplicate', 1, 8),
    season('duplicate', 1, 8, 'b'),
  );
  const items = await readCategory(rule, null);
  expect(items.map((item) => item.id)).toEqual(['ok', 'ok-with-specials', 'duplicate']);
});

it('pages the season scan past 1,000 rows and chunks the follow-up reads', async () => {
  // 1,500 short first seasons. The most popular series have ids that sort last, so a read
  // that stopped at the first page of seasons would never see them.
  for (let i = 0; i < 1500; i += 1) {
    const id = `s-${pad(i)}`;
    mockCatalogue.push(series(id, i), season(id, 1, 5));
  }
  const items = await readCategory(rule, null);
  expect(items).toHaveLength(SHELF_LIMIT);
  expect(items[0]!.id).toBe('s-01499');
  expect(items[SHELF_LIMIT - 1]!.id).toBe(`s-${pad(1500 - SHELF_LIMIT)}`);

  // The season scan asked for a second page after the first, by key.
  const scans = mockRequests.filter((r) => r.filters.includes('eq:season_number'));
  expect(scans.length).toBeGreaterThanOrEqual(2);
  expect(scans[1]!.filters).toContain('gt:id');
  // No follow-up carried more ids than a chunk, and none came back truncated.
  for (const request of mockRequests.filter((r) => r.inSize > 0)) {
    expect(request.inSize).toBeLessThanOrEqual(WEEKEND_ID_CHUNK);
    expect(request.returned).toBeLessThan(PAGE_CAP);
  }
});

it('drops a series whose later season is the 1,001st row of its chunk', async () => {
  // One candidate with a short season 1, and enough later seasons that the disqualifying
  // one only appears on the second page of that chunk's read.
  mockCatalogue.push(series('saga', 50), season('saga', 1, 4));
  for (let n = 2; n <= 1002; n += 1) mockCatalogue.push({ ...season('saga', n, null), id: `saga~s${pad(n)}` });
  mockCatalogue.push(series('mini', 10), season('mini', 1, 4));
  const items = await readCategory(rule, null);
  expect(items.map((item) => item.id)).toEqual(['mini']);
});
