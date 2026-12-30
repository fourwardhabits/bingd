import { HONEY } from '@/ui/tokens/wine';
import { readPref, writePref } from '@/lib/prefs';
import { SEARCH_CATEGORIES } from './categories';
import { launchCategories, orderForLaunch, prepareCategories } from './category-order';

jest.mock('@/lib/prefs', () => ({ readPref: jest.fn(), writePref: jest.fn() }));

it('rotates intact shelves, with a series choice and a different lead each launch', () => {
  const ids = SEARCH_CATEGORIES.map((c) => c.id);
  if (HONEY) {
    expect(
      launchCategories()
        .map((c) => c.id)
        .sort(),
    ).toEqual([...ids].sort());
    expect(launchCategories()).toBe(launchCategories());
    return;
  }
  const seen = new Set();
  for (let i = 0; i < 30; i++) {
    const order = orderForLaunch(i);
    seen.add(order[0]!.id);
    expect(order.map((c) => c.id).sort()).toEqual([...ids].sort());
    expect(order.slice(0, 2).some((c) => c.rule.kind === 'weekend')).toBe(true);
    expect(order[0]).not.toBe(orderForLaunch(i + 1)[0]);
    for (const card of order) expect(SEARCH_CATEGORIES).toContain(card);
  }
  expect(seen.size).toBe(ids.length);
  expect(SEARCH_CATEGORIES.map((c) => c.id)).toEqual(ids);
});

it('reads once per process, writes only the next index and stays stable', async () => {
  jest.mocked(readPref).mockResolvedValue(3);
  await Promise.all([prepareCategories(), prepareCategories()]);
  if (HONEY) {
    expect(launchCategories()).toBe(launchCategories());
    expect(readPref).toHaveBeenCalledTimes(1);
    expect(writePref).toHaveBeenCalledWith('discovery.mix.v3', 4);
    return;
  }
  expect(launchCategories()).toEqual(orderForLaunch(3));
  expect(launchCategories()).toBe(launchCategories());
  expect(readPref).toHaveBeenCalledTimes(1);
  expect(writePref).toHaveBeenCalledTimes(1);
  expect(writePref).toHaveBeenCalledWith('discovery.rotation', 4);
});

import { discoveryMix, shuffled } from './category-order';
import { editorial } from './editorial';

it('rotates eight distinct cards, even if only one live shelf has data', () => {
  const order = shuffled(editorial, () => 0.41);
  for (const eligible of [0, 1, 2, 5]) {
    const available = editorial
      .filter((c) => c.rule.kind === 'activity')
      .slice(0, eligible)
      .map((c) => c.id);
    const pick = () => discoveryMix(order, (id) => available.includes(id));
    const cards = pick();
    expect(cards).toHaveLength(8);
    expect(pick()).toEqual(cards);
    expect(new Set(cards.map((c) => c.id)).size).toBe(8);
    expect(cards.filter((c) => c.rule.kind === 'activity')).toHaveLength(Math.min(2, eligible));
    expect(cards.filter((c) => c.id.startsWith('genre-pick-'))).toHaveLength(2);
    expect(
      cards.filter((c) => c.rule.kind === 'curated' && !c.id.startsWith('genre-pick-')).length,
    ).toBeGreaterThanOrEqual(4);
  }
});

import { rotation } from './category-order';
import { additions } from './additions';
it('covers every shelf with no back-to-back repeats on a full catalogue', () => {
  const seen = new Set<string>();
  let prev: string[] = [];
  for (let turn = 0; turn < 160; turn++) {
    const cards = discoveryMix(rotation(editorial, turn), () => true);
    expect(cards).toHaveLength(8);
    expect(new Set(cards.map((c) => c.backdropPath)).size).toBe(8);
    expect(cards.filter((c) => c.id.startsWith('genre-pick-'))).toHaveLength(2);
    expect(cards.filter((c) => c.rule.kind === 'activity')).toHaveLength(2);
    expect(
      cards.some(
        (c) =>
          c.id.startsWith('crossover-') ||
          [
            'desert-epics',
            'love-at-first-fright',
            'laugh-till-you-scream',
            'anime-after-dark',
            'holiday-hearts',
          ].includes(c.id),
      ),
    ).toBe(true);
    for (const c of cards) {
      expect(prev).not.toContain(c.id);
      seen.add(c.id);
    }
    prev = cards.map((c) => c.id);
  }
  expect(seen.size).toBe(150);
});
it('adds 50 real shelves with distinct names, stills, and 15 to 21 distinct titles each', () => {
  expect(additions).toHaveLength(50);
  expect(new Set(editorial.map((c) => c.title.toLowerCase())).size).toBe(150);
  expect(new Set(editorial.map((c) => c.backdropPath)).size).toBe(150);
  for (const c of editorial) {
    expect(c.description).toMatch(/[.!?]$/);
    if (c.rule.kind === 'activity') continue;
    if (c.rule.kind !== 'curated') throw Error(c.id);
    const ids = c.rule.titles.map((t) => t.kind + ':' + t.tmdbId);
    expect(ids.length).toBeGreaterThanOrEqual(15);
    expect(ids.length).toBeLessThanOrEqual(21);
    expect(new Set(c.rule.titles.map((t) => t.title)).size).toBe(ids.length);
    expect(new Set(ids).size).toBe(ids.length);
    expect(c.rule.titles.every((t) => Number.isInteger(t.tmdbId) && t.tmdbId > 0)).toBe(true);
  }
});

it('keeps Off the Map focused on expeditions and treasure hunts', () => {
  const shelf = additions.find((c) => c.id === 'genre-pick-off-the-map')!;
  expect(shelf.description).toMatch(/lost cities.+\.$/);
  if (shelf.rule.kind !== 'curated') throw Error(shelf.id);
  expect(shelf.rule.titles.slice(0, 9).map((t) => t.tmdbId)).toEqual([
    10865, 564, 293167, 85, 10501, 9340, 330, 89, 254,
  ]);
});
