import { HONEY } from '@/ui/tokens/wine';
import { readPref, writePref } from '@/lib/prefs';

import { SEARCH_CATEGORIES, type SearchCategory } from './categories';

// The device remembers a position, never user IDs, searches or recommendation data.
const key = HONEY ? 'discovery.mix.v3' : 'discovery.rotation';
const tv = SEARCH_CATEGORIES.find((c) => c.rule.kind === 'weekend');
const other = SEARCH_CATEGORIES.filter((c) => c !== tv);
const cycle = HONEY ? 1000000 : Math.max(1, other.length * 2);

export function orderForLaunch(index: number): readonly SearchCategory[] {
  if (HONEY) return rotation(SEARCH_CATEGORIES, index);
  if (!tv || !other.length) return SEARCH_CATEGORIES;
  const shift = index % other.length;
  const ordered = [...other.slice(shift), ...other.slice(0, shift)];
  // Keep a series shelf in the first pair, switching sides at each launch.
  ordered.splice(index % 2 ? 0 : 1, 0, tv);
  return ordered;
}

let selected: readonly SearchCategory[] | undefined;
let start: Promise<void> | undefined;

// Start the read alongside the other preferences. Never block first paint or
// move cards after the reader has seen them, even on a deep link to Search.
export function prepareCategories() {
  start ??= readPref<number>(key)
    .catch(() => null)
    .then((stored) => {
      const index =
        typeof stored === 'number' && Number.isSafeInteger(stored) && stored >= 0
          ? stored % cycle
          : Math.floor(Math.random() * cycle);
      selected ??= orderForLaunch(index);
      return writePref(key, (index + 1) % cycle);
    })
    .catch(() => {});
  return start;
}

export function shuffled<T>(input: readonly T[], random = Math.random) {
  const copy = [...input];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [copy[i], copy[j]] = [copy[j]!, copy[i]!];
  }
  return copy;
}

export function launchCategories() {
  selected ??= orderForLaunch(Math.floor(Math.random() * cycle));
  return selected;
}

// Rotate each pool independently. Deep links can arrive before preferences load,
// so a session keeps the first order it has actually shown.
const blends = new Set([
  'desert-epics',
  'love-at-first-fright',
  'laugh-till-you-scream',
  'anime-after-dark',
  'holiday-hearts',
]);
function pool(c: SearchCategory) {
  if (c.rule.kind === 'activity') return 'live';
  if (c.id.startsWith('genre-pick-')) return 'genre';
  if (c.id.startsWith('crossover-') || blends.has(c.id)) return 'blend';
  return 'theme';
}
function hash(id: string) {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return h >>> 0;
}
export function rotation(cards: readonly SearchCategory[], turn: number) {
  const stride = { live: 2, genre: 2, blend: 1, theme: 3 };
  const groups = (['live', 'genre', 'blend', 'theme'] as const).map((kind) => {
    const rows = cards.filter((c) => pool(c) === kind).sort((a, b) => hash(a.id) - hash(b.id));
    if (!rows.length) return [];
    const shift = (turn * stride[kind]) % rows.length;
    return [...rows.slice(shift), ...rows.slice(0, shift)];
  });
  // Take a card from each pool before cycling back. Vary the opening pair.
  const result: SearchCategory[] = [];
  for (let i = 0; i < Math.max(...groups.map((g) => g.length)); i++) {
    for (let j = 0; j < 4; j++) {
      const card = groups[(j + turn) % 4]?.[i];
      if (card) result.push(card);
    }
  }
  return result;
}
export function discoveryMix(
  ordered: readonly SearchCategory[],
  live: (id: string) => boolean,
) {
  const chosen = new Set<string>();
  const remaining = { live: 2, genre: 2, blend: 1, theme: 3 };
  const covers = new Set<string>();
  function take(c: SearchCategory) {
    if (chosen.size === 8 || chosen.has(c.id) || (c.backdropPath && covers.has(c.backdropPath)))
      return false;
    if (c.rule.kind === 'activity' && !live(c.id)) return false;
    chosen.add(c.id);
    if (c.backdropPath) covers.add(c.backdropPath);
    return true;
  }
  for (const card of ordered) {
    const kind = pool(card);
    if (remaining[kind] > 0 && take(card)) remaining[kind]--;
  }
  // Replace unavailable activity with fully populated editorial shelves.
  if (chosen.size < 8) for (const card of ordered) if (pool(card) === 'theme') take(card);
  return ordered.filter((card) => chosen.delete(card.id));
}
