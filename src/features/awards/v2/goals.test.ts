jest.mock('@/ui/tokens/wine', () => ({
  ...jest.requireActual('@/ui/tokens/wine'),
  HONEY: true,
}));
import { awardAnnouncement } from '../announcement';
import { album, goalFor, bookMilestone, milestone, progress, lookup } from './model';

it('keeps genre, double bill, language and runtime goals consistent', () => {
  for (const a of album) {
    const g = goalFor(a);
    if (a.group === 'Genres' || (a.position >= 81 && a.position <= 86))
      expect(g.targets).toEqual([10, 75, 200]);
    if (a.group === 'Double bills') expect(g.targets).toEqual([5, 40, 100]);
    if (a.group === 'World cinema') expect(g.targets).toEqual([5, 30, 100]);
    if (['quick-flick', 'long-features', 'feature-length'].includes(a.key))
      expect(g.targets).toEqual([10, 40, 100]);
    if (a.key === 'settle-in') expect(g.targets).toEqual([5, 20, 60]);
    for (let i = 0; i < 3; i++) {
      expect(milestone(a, i, 3)).not.toMatch(/undefined|NaN|#/);
      if (!i) continue;
      const depth = g.depth ?? [1, 1, 1];
      expect(g.targets[i]!).toBeGreaterThanOrEqual(g.targets[i - 1]!);
      expect(depth[i]!).toBeGreaterThanOrEqual(depth[i - 1]!);
      expect(g.targets[i]! * depth[i]!).toBeGreaterThan(g.targets[i - 1]! * depth[i - 1]!);
    }
  }
});
it('keeps earned copy while tracking the next level with new goals', () => {
  const comedy = lookup('lol-mode')!;
  const book = {
    goalVersion: 3,
    legacy: { 'lol-mode': 1 },
    earned: { 'lol-mode': 1 },
    counts: { 'lol-mode': 8 },
    pins: [],
  };
  expect(bookMilestone(comedy, 0, book)).toContain('5 ');
  expect(bookMilestone(comedy, 1, book)).toContain('75 ');
  expect(progress(comedy, book)).toBe('8 / 75 to Silver');
  expect(progress(comedy, { ...book, goalVersion: 2 })).toBe('8 / 25 to Silver');
  const ref = { key: 'critics-corner', tierKey: lookup('critics-corner')!.tierKeys[1]! };
  expect(awardAnnouncement({ ...ref, goalVersion: 2 }).achievement).toContain('25 titles');
  expect(awardAnnouncement({ ...ref, goalVersion: 3 }).achievement).toContain('50 titles');
  expect(milestone(lookup('genre-gremlin')!, 2, 3)).toContain('10 titles in each of 15 genres');
  expect(
    progress(lookup('two-screen-life')!, {
      ...book,
      counts: { 'movie-muncher': 5, 'two-screen-life': 10 },
    }),
  ).toBe('5 / 10 movies  ·  10 / 10 seasons');
});
