import {
  AFTER_DARK,
  BROWSE_GENRES,
  DESERT_EPICS,
  FOOD_CLASSICS,
  ONE_LAST_JOB,
  SEARCH_CATEGORIES,
  TIME_WARP,
  categoryById,
} from './categories';

describe('Search categories (§65.2 #03)', () => {
  it('draws On Repeat, a weekend shelf, Under 100 Minutes, then the five curated shelves in that order', () => {
    expect(SEARCH_CATEGORIES.map((category) => category.title)).toEqual([
      'On Repeat',
      'Weekend Binge',
      'Under 100 Minutes',
      'Desert Epics',
      'Food Classics',
      'One Last Job',
      'Time Warp',
      'After Dark',
    ]);
  });

  it('puts The Bear in Food Classics, as the series', () => {
    expect(FOOD_CLASSICS).toContainEqual({ kind: 'series', tmdbId: 136315, title: 'The Bear' });
  });

  it('never lists a curated title twice', () => {
    for (const list of [FOOD_CLASSICS, DESERT_EPICS, ONE_LAST_JOB, TIME_WARP, AFTER_DARK]) {
      const keys = list.map((title) => `${title.kind}:${title.tmdbId}`);
      expect(new Set(keys).size).toBe(keys.length);
    }
  });

  it('gives the personal shelf an explanation and an eligible fallback', () => {
    const repeat = categoryById('on-repeat')!;
    expect(repeat.emptyText).toBeTruthy();
    const fallback = categoryById(repeat.fallbackId!);
    expect(fallback?.rule.kind).not.toBe('rewatches');
  });

  it('keeps Under 100 Minutes a real runtime rule', () => {
    expect(categoryById('under-100')!.rule).toEqual({ kind: 'runtime', minMinutes: 60, maxMinutes: 99 });
  });

  it('has no language shelf, and resolves only known genres', () => {
    const titles = [...SEARCH_CATEGORIES.map((c) => c.title), ...BROWSE_GENRES].join(' ');
    expect(titles).not.toMatch(/telugu|hindi|tamil|korean|language/i);
    expect(categoryById('genre:Science Fiction')?.title).toBe('Science Fiction');
    expect(categoryById('genre:Nonsense')).toBeNull();
    expect(categoryById('nothing')).toBeNull();
  });
});

describe('the five curated shelves (BI3 catalogue)', () => {
  const curated = SEARCH_CATEGORIES.filter((category) => category.rule.kind === 'curated');
  const films = (titles: readonly { kind: string; tmdbId: number }[]) =>
    titles.filter((title) => title.kind === 'movie').map((title) => title.tmdbId);

  it('are id lists only: twenty distinct films each, one hundred across them', () => {
    expect(curated.map((category) => category.id)).toEqual([
      'desert-epics',
      'food-classics',
      'one-last-job',
      'time-warp',
      'after-dark',
    ]);
    const all: number[] = [];
    for (const category of curated) {
      if (category.rule.kind !== 'curated') throw new Error('not curated');
      const ids = films(category.rule.titles);
      expect(ids).toHaveLength(20);
      expect(new Set(ids).size).toBe(20);
      expect(ids.every((id) => Number.isInteger(id) && id > 0)).toBe(true);
      all.push(...ids);
    }
    expect(new Set(all).size).toBe(100);
  });

  it('keeps The Bear as Food Classics\u2019 only series, first, and no series elsewhere', () => {
    expect(FOOD_CLASSICS[0]).toEqual({ kind: 'series', tmdbId: 136315, title: 'The Bear' });
    expect(FOOD_CLASSICS.filter((title) => title.kind === 'series')).toHaveLength(1);
    for (const list of [DESERT_EPICS, ONE_LAST_JOB, TIME_WARP, AFTER_DARK])
      expect(list.every((title) => title.kind === 'movie')).toBe(true);
  });

  it('holds the verified ids at the ends of each list', () => {
    expect([DESERT_EPICS[0]?.tmdbId, DESERT_EPICS[19]?.tmdbId]).toEqual([947, 2164]);
    expect([FOOD_CLASSICS[1]?.tmdbId, FOOD_CLASSICS[20]?.tmdbId]).toEqual([2062, 12101]);
    expect([ONE_LAST_JOB[0]?.tmdbId, ONE_LAST_JOB[19]?.tmdbId]).toEqual([161, 475]);
    expect([TIME_WARP[0]?.tmdbId, TIME_WARP[19]?.tmdbId]).toEqual([105, 588228]);
    expect([AFTER_DARK[0]?.tmdbId, AFTER_DARK[19]?.tmdbId]).toEqual([1538, 680]);
  });
});
