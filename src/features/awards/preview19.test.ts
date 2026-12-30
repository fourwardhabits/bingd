import {
  afterAwardChecks,
  trackCelebrations,
  takeCelebrations,
  clearCelebrations,
  celebrationParams,
  type Celebration,
} from './celebration-queue';
import { seasonContributors } from './season-contributors';
import { album, milestone, orderedAwards } from './v2/model';
import { awardAnnouncement } from './announcement';
import { awardGroups } from '../feed/award-groups';

// This suite verifies the refreshed catalogue even in a default-lane test run.
jest.mock('@/ui/tokens/wine', () => ({
  ...jest.requireActual('@/ui/tokens/wine'),
  HONEY: true,
}));
const wins: Celebration[] = ['season-ticket', 'softie-hours', 'space-brain'].map((key) => ({
  kind: 'award',
  awardKey: key,
  tierKey: album.find((t) => t.key === key)!.tierKeys[1]!,
}));
afterEach(clearCelebrations);
it('lets Done drain delayed grants exactly once even if the post-log check overlaps ranking', async () => {
  let finish!: (rows: Celebration[]) => void;
  trackCelebrations(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  trackCelebrations(Promise.resolve(wins));
  trackCelebrations(Promise.reject(new Error('offline')));
  const show = jest.fn();
  const done = afterAwardChecks(() => show(celebrationParams(takeCelebrations())));
  expect(show).not.toHaveBeenCalled();
  finish(wins);
  await done;
  expect(show).toHaveBeenCalledWith({
    awards: wins.map((w) => (w.kind === 'award' ? w.awardKey + ':' + w.tierKey : '')).join(','),
  });
  expect(takeCelebrations()).toEqual([]);
});
it('drops pending reads and callbacks at account changes', async () => {
  trackCelebrations(Promise.resolve(wins));
  const show = jest.fn();
  const done = afterAwardChecks(show);
  clearCelebrations();
  await done;
  expect(show).not.toHaveBeenCalled();
  expect(takeCelebrations()).toEqual([]);
});
it('groups actual contributing seasons by show id excluding specials, duplicates and short series', () => {
  const rows = [3, 0, 1, 2, 2].map((n) => ({
    kind: 'season' as const,
    seriesTitle: 'Test',
    parentId: 'id',
    seasonNumber: n,
    mediaItemId: String(n),
  }));
  expect(
    seasonContributors([
      ...rows,
      ...rows.slice(1, 4).map((r) => ({ ...r, parentId: 'other' })),
    ]),
  ).toEqual([{ name: 'Test', id: 'id', numbers: [1, 2, 3] }]);
});
it('keeps 100 awards, stable ties and personal progress private', () => {
  const b = {
    earned: { 'season-ticket': 3, 'movie-muncher': 1, 'season-snacker': 1 },
    pins: [],
    counts: {},
  };
  const def = orderedAwards(b, true, 'Default');
  expect(def.slice(0, 3).map((x) => x.key)).toEqual([
    'movie-muncher',
    'season-snacker',
    'invite-instigator',
  ]);
  const ordered = orderedAwards(b, true, 'Earned first');
  expect(ordered).toHaveLength(100);
  expect(ordered.slice(0, 3).map((x) => x.key)).toEqual([
    'season-ticket',
    'movie-muncher',
    'season-snacker',
  ]);
  expect(orderedAwards(b, true, 'Unearned first')[99]?.key).toBe('season-ticket');
  expect(orderedAwards(b, false, 'Default')).toHaveLength(3);
});
it('includes a criterion and a metal for all 300 tiers', () => {
  for (const t of album)
    for (const [i, tierKey] of t.tierKeys.entries()) {
      expect(milestone(t, i)).not.toMatch(/undefined|null|NaN/);
      expect(awardAnnouncement({ key: t.key, tierKey }).title).toContain(
        ['Bronze', 'Silver', 'Gold'][i],
      );
    }
});
it('groups awards within an action without losing individual comment targets', () => {
  const a = { id: 'a', actorId: 'me', award: {}, awardMoment: 'now' };
  const groups = awardGroups([
    a,
    { ...a, id: 'b' },
    { ...a, id: 'c', actorId: 'someone' },
    { ...a, id: 'd', awardMoment: 'then' },
  ]);
  expect(groups.get('a')?.map((item) => item.id)).toEqual(['a', 'b']);
  expect(groups.get('b')).toHaveLength(0);
  expect(groups.get('c')).toHaveLength(1);
  expect(groups.get('d')).toHaveLength(1);
});
