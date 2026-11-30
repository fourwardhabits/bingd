import {
  DOUBLE_TAP_MS,
  PICK_TARGET,
  acceptTap,
  loadSelection,
  mergeSelection,
  nextToRank,
  resetSelectionStore,
  saveSelection,
  toggleSelection,
  type PickedTitle,
} from './pick-five';

/**
 * The selection rules of the five-first run (founder brief, 2026-11-29), held without a
 * render: exactly five unique titles, removal and reselection, ranked titles locked, the
 * order the run takes them in, the double-tap guard, and a store that is per account and
 * coalesced in order.
 */

const mockPrefs = new Map<string, unknown>();
const mockWrites: [string, unknown][] = [];
jest.mock('@/lib/prefs', () => ({
  readPref: (name: string) => Promise.resolve(mockPrefs.get(name) ?? null),
  writePref: (name: string, value: unknown) => {
    mockWrites.push([name, value]);
    mockPrefs.set(name, value);
    return Promise.resolve();
  },
}));

const t = (id: string): PickedTitle => ({ id, title: id.toUpperCase(), year: 2020, posterUri: null });
const none = new Set<string>();

beforeEach(() => {
  mockPrefs.clear();
  mockWrites.length = 0;
  resetSelectionStore();
});

describe('toggleSelection', () => {
  it('adds up to five, uniquely, and refuses a sixth', () => {
    let s: readonly PickedTitle[] = [];
    for (const id of ['a', 'b', 'c', 'd', 'e', 'f']) s = toggleSelection(s, t(id), none);
    expect(s.map((x) => x.id)).toEqual(['a', 'b', 'c', 'd', 'e']);
    expect(s).toHaveLength(PICK_TARGET);
  });

  it('removes a chosen title and lets another take its place', () => {
    let s = ['a', 'b', 'c', 'd', 'e'].map(t) as readonly PickedTitle[];
    s = toggleSelection(s, t('c'), none);
    expect(s.map((x) => x.id)).toEqual(['a', 'b', 'd', 'e']);
    s = toggleSelection(s, t('f'), none);
    expect(s.map((x) => x.id)).toEqual(['a', 'b', 'd', 'e', 'f']);
  });

  it('never lists a title twice', () => {
    const s = toggleSelection(toggleSelection([t('a')], t('b'), none), t('b'), none);
    expect(s.map((x) => x.id)).toEqual(['a']);
  });

  it('locks a ranked title in: un-choosing would not un-rank it', () => {
    const s = [t('a'), t('b')];
    expect(toggleSelection(s, t('a'), new Set(['a']))).toBe(s);
  });
});

describe('mergeSelection', () => {
  it('puts ranked titles first and never drops them', () => {
    const merged = mergeSelection(['x', 'y', 'z', 'w', 'v'].map(t), [t('r1'), t('r2')]);
    expect(merged.map((x) => x.id)).toEqual(['r1', 'r2', 'x', 'y', 'z']);
  });

  it('deduplicates a chosen title that has since been ranked', () => {
    const merged = mergeSelection([t('a'), t('b')], [t('b')]);
    expect(merged.map((x) => x.id)).toEqual(['b', 'a']);
  });
});

describe('nextToRank', () => {
  it('takes the selection in the order chosen, skipping ranked ones and the one just placed', () => {
    const s = ['a', 'b', 'c'].map(t);
    expect(nextToRank(s, new Set(['a']))?.id).toBe('b');
    expect(nextToRank(s, new Set(['a']), 'b')?.id).toBe('c');
    expect(nextToRank(s, new Set(['a', 'b', 'c']))).toBeNull();
  });
});

describe('acceptTap', () => {
  it('is one choice for a quick double tap, and two for two deliberate ones', () => {
    const last = new Map<string, number>();
    expect(acceptTap(last, 'grid:a', 1000)).toBe(true);
    expect(acceptTap(last, 'grid:a', 1000 + DOUBLE_TAP_MS - 1)).toBe(false);
    expect(acceptTap(last, 'grid:a', 1000 + DOUBLE_TAP_MS + 1)).toBe(true);
    // Another control, or another title, is not the same tap.
    expect(acceptTap(last, 'search:a', 1001)).toBe(true);
    expect(acceptTap(last, 'grid:b', 1001)).toBe(true);
  });
});

describe('the selection store', () => {
  it('is per account: another account reads its own (empty) selection', async () => {
    await saveSelection('user-1', [t('a')]);
    expect((await loadSelection('user-1')).map((x) => x.id)).toEqual(['a']);
    expect(await loadSelection('user-2')).toEqual([]);
  });

  it('coalesces a burst into in-order writes that end on the newest value', async () => {
    void saveSelection('user-1', [t('a')]);
    void saveSelection('user-1', [t('a'), t('b')]);
    await saveSelection('user-1', [t('b')]);
    const last = mockWrites.filter(([k]) => k === 'user-1.onboarding.taste.selection').at(-1);
    expect((last?.[1] as PickedTitle[]).map((x) => x.id)).toEqual(['b']);
  });

  it('reads back only well-formed, unique entries, at most five', async () => {
    mockPrefs.set('user-1.onboarding.taste.selection', [
      t('a'),
      t('a'),
      { id: 7 },
      'junk',
      t('b'),
      t('c'),
      t('d'),
      t('e'),
      t('f'),
    ]);
    expect((await loadSelection('user-1')).map((x) => x.id)).toEqual(['a', 'b', 'c', 'd', 'e']);
  });

  it('clears on null, so a finished run does not come back', async () => {
    await saveSelection('user-1', [t('a')]);
    await saveSelection('user-1', null);
    resetSelectionStore();
    expect(await loadSelection('user-1')).toEqual([]);
  });
});
