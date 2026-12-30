import { HONEY } from '@/ui/tokens/wine';
import { editorial } from './editorial';
import { readCategory } from './use-search-category';
import { categoryById } from './categories';

/**
 * The shelf reads, against a stand-in PostgREST chain that records every filter. What this
 * owns is the shape of each rule's read and the client-side guards behind it.
 */
type Call = { method: string; args: unknown[] };
let mockCalls: Call[][] = [];
let mockAnswers: unknown[][] = [];

jest.mock('@/lib/supabase', () => ({
  supabase: {
    from: (table: string) => {
      const calls: Call[] = [{ method: 'from', args: [table] }];
      mockCalls.push(calls);
      const answer = mockAnswers.shift() ?? [];
      const chain: Record<string, unknown> = {};
      for (const method of [
        'select',
        'eq',
        'in',
        'gte',
        'lte',
        'not',
        'order',
        'limit',
        'overlaps',
        'gt',
      ]) {
        chain[method] = (...args: unknown[]) => {
          calls.push({ method, args });
          return chain;
        };
      }
      chain.then = (resolve: (value: unknown) => unknown) =>
        resolve({ data: answer, error: null });
      return chain;
    },
  },
}));

const row = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  kind: 'movie',
  title: id,
  release_date: '2020-01-01',
  poster_path: `/${id}.jpg`,
  ...over,
});

beforeEach(() => {
  mockCalls = [];
  mockAnswers = [];
});

it('resolves curated ids through the catalogue in the list order, The Bear included', async () => {
  mockAnswers = [
    [row('ratatouille', { tmdb_id: 2062 }), row('chef', { tmdb_id: 212778 })],
    [row('the-bear', { kind: 'series', tmdb_id: 136315 })],
  ];
  const items = await readCategory(categoryById('food-classics')!.rule, null);
  const expected = HONEY
    ? ['ratatouille', 'the-bear', 'chef']
    : ['the-bear', 'ratatouille', 'chef'];
  expect(items.map((item) => item.id)).toEqual(expected);
  expect(items[expected.indexOf('the-bear')]).toMatchObject({
    kind: 'series',
    title: 'the-bear',
    year: 2020,
  });
  const kinds = mockCalls.map((calls) => calls.find((call) => call.method === 'eq')?.args);
  expect(kinds).toEqual([
    ['kind', 'movie'],
    ['kind', 'series'],
  ]);
});

it('reads Under 100 Minutes as a runtime rule and drops a row outside it', async () => {
  mockAnswers = [[row('a', { runtime_minutes: 95 }), row('b', { runtime_minutes: 140 })]];
  const items = await readCategory(
    HONEY
      ? { kind: 'runtime', minMinutes: 60, maxMinutes: 99 }
      : categoryById('under-100')!.rule,
    null,
  );
  expect(items.map((item) => item.id)).toEqual(['a']);
  const calls = mockCalls[0]!;
  expect(calls).toContainEqual({ method: 'gte', args: ['runtime_minutes', 60] });
  expect(calls).toContainEqual({ method: 'lte', args: ['runtime_minutes', 99] });
});

// Weekend Binge has its own file against an evaluating catalogue: weekend-shelf.test.ts.

it('reads a genre by its stored labels and keeps only rows the vocabulary agrees with', async () => {
  mockAnswers = [
    [
      row('arrival', { genres: ['Science Fiction', 'Drama'] }),
      row('andor', { kind: 'series', genres: ['Sci-Fi & Fantasy'] }),
      row('stray', { genres: ['Drama'] }),
    ],
  ];
  const items = await readCategory({ kind: 'genre', genre: 'Science Fiction' }, null);
  expect(items.map((item) => item.id)).toEqual(['arrival', 'andor']);
  const overlap = mockCalls[0]!.find((call) => call.method === 'overlaps');
  expect(overlap?.args[1]).toEqual(
    expect.arrayContaining(['Science Fiction', 'Sci-Fi & Fantasy']),
  );
});

it('reads On Repeat from the viewer’s own watches, twice or more, most watched first', async () => {
  mockAnswers = [
    [
      { id: 'w1', media_item_id: 'once' },
      { id: 'w2', media_item_id: 'twice' },
      { id: 'w3', media_item_id: 'thrice' },
      { id: 'w4', media_item_id: 'twice' },
      { id: 'w5', media_item_id: 'thrice' },
      { id: 'w6', media_item_id: 'thrice' },
    ],
    [row('twice'), row('thrice')],
  ];
  const items = await readCategory({ kind: 'rewatches' }, 'viewer-1');
  expect(items.map((item) => item.id)).toEqual(['thrice', 'twice']);
  expect(mockCalls[0]).toContainEqual({ method: 'eq', args: ['user_id', 'viewer-1'] });
});

it('reads nothing personal without a viewer, and says empty', async () => {
  expect(await readCategory({ kind: 'rewatches' }, null)).toEqual([]);
  expect(mockCalls).toHaveLength(0);
});

it('reads every page of watches, not just the first thousand (L1c)', async () => {
  // A full first page of single watches, with one watch of "late"; its second and third
  // watches are only on page two. A one-page read would count it once and leave it out.
  const firstPage = Array.from({ length: 1000 }, (_, index) => ({
    id: `w${String(index).padStart(5, '0')}`,
    media_item_id: index === 0 ? 'late' : `single-${index}`,
  }));
  mockAnswers = [
    firstPage,
    [
      { id: 'w01000', media_item_id: 'late' },
      { id: 'w01001', media_item_id: 'late' },
    ],
    [row('late')],
  ];
  const items = await readCategory({ kind: 'rewatches' }, 'viewer-1');
  expect(items.map((item) => item.id)).toEqual(['late']);
  // The second page asked for rows strictly after the first page's last key.
  expect(mockCalls[1]).toContainEqual({ method: 'gt', args: ['id', 'w00999'] });
});

it.each(
  HONEY
    ? ['desert-epics', 'genre-pick-off-the-map', 'after-dark', 'genre-pick-saddle-up']
    : ['desert-epics', 'one-last-job', 'time-warp', 'after-dark'],
)(
  'reads %s with one batched film query by TMDB id, in list order, leaving out what is missing',
  async (id) => {
    const rule = categoryById(id)!.rule;
    if (rule.kind !== 'curated') throw new Error('not curated');
    const [first, second, third] = rule.titles;
    // Out of order, one missing and a same-id series row that must not stand in for a film.
    mockAnswers = [
      [
        row('third', { tmdb_id: third!.tmdbId }),
        row('first', { tmdb_id: first!.tmdbId }),
        row('tv', { kind: 'series', tmdb_id: second!.tmdbId }),
      ],
    ];
    const items = await readCategory(rule, null);
    expect(items.map((item) => item.id)).toEqual(['first', 'third']);
    expect(mockCalls).toHaveLength(1);
    expect(mockCalls[0]).toContainEqual({ method: 'eq', args: ['kind', 'movie'] });
    const ids = mockCalls[0]?.find((call) => call.method === 'in')?.args;
    expect(ids?.[0]).toBe('tmdb_id');
    expect(ids?.[1]).toEqual(rule.titles.map((title) => title.tmdbId));
    // No name or year lookup is left.
    expect(mockCalls[0]?.some((call) => call.args[0] === 'title')).toBe(false);
  },
);

it.each(editorial.filter((c) => c.rule.kind === 'curated'))(
  'resolves $title in order in at most two reads',
  async (card) => {
    if (card.rule.kind !== 'curated') throw Error(card.id);
    const picks = card.rule.titles;
    if (HONEY) expect(categoryById(card.id)).toBe(card);
    mockAnswers = ['movie', 'series']
      .map((kind) =>
        picks
          .filter((p) => p.kind === kind)
          .map((p) => row(p.title, { kind: p.kind, tmdb_id: p.tmdbId }))
          .reverse(),
      )
      .filter((rows) => rows.length > 0);
    const list = await readCategory(card.rule, null);
    expect(list.map((t) => [t.kind, t.title])).toEqual(picks.map((p) => [p.kind, p.title]));
    expect(mockCalls.length).toBeLessThanOrEqual(2);
  },
);

import { eligibleDiscovery } from './use-search-category';
it('shows complete live shelves, independent of repeats or missing artwork', () => {
  const rows = Array.from({ length: 24 }, (_, i) => ({
    id: String(i),
    kind: 'movie' as const,
    title: String(i),
    year: 2025,
    posterPath: '/p.jpg',
  }));
  const result = eligibleDiscovery({
    popular: rows,
    personal: rows.slice(0, 15),
    sparse: [...rows.slice(0, 14), rows[0]!, { ...rows[14]!, posterPath: null }],
  });
  expect(result).toEqual({ popular: rows.slice(0, 21), personal: rows.slice(0, 15) });
});
