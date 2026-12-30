import { readPref, writePref } from '@/lib/prefs';

import type { SourceHue } from './choose-hue';
import { ACCENT_POLICY } from './policy';

/**
 * **The source hue, remembered** (§65.4.6).
 *
 * Keyed by the artwork's identity (its URL, which changes when the artwork does), the
 * visible crop and the policy version. Holds the *source hue*, not a colour: the Light and
 * Dark pairs are made from it at render, so an appearance change never samples the picture
 * again. A weak signal is remembered too (`null`), so grey art is not sampled on every open.
 * Bounded (`cacheEntries`, least recently used out first) and kept on the device, so an
 * offline reopen still has it. Artwork colour is nobody's personal data: one cache per
 * device, not per account.
 */
export type CachedHue = SourceHue | null;

const PREF = `titleAccent.v${ACCENT_POLICY.version}`;
const memory = new Map<string, CachedHue>();
let hydration: Promise<void> | null = null;

export function accentKey(uri: string, crop: string): string {
  return `${uri}|${crop}|v${ACCENT_POLICY.version}`;
}

/** What is known now, without waiting: `undefined` when nothing is. */
export function peekAccent(key: string): CachedHue | undefined {
  if (!memory.has(key)) return undefined;
  const value = memory.get(key)!;
  // Touched: most recently used last.
  memory.delete(key);
  memory.set(key, value);
  return value;
}

/** Reads the device's copy once; later calls share the same read. */
export function hydrateAccentCache(): Promise<void> {
  hydration ??= readPref<[string, CachedHue][]>(PREF)
    .then((stored) => {
      if (!Array.isArray(stored)) return;
      // Anything already learned this session is newer than the device's copy.
      for (const [key, value] of stored) if (!memory.has(key)) memory.set(key, value);
      trim();
    })
    .catch(() => {});
  return hydration;
}

export function rememberAccent(key: string, value: CachedHue): void {
  memory.delete(key);
  memory.set(key, value);
  trim();
  void writePref(PREF, [...memory.entries()]).catch(() => {});
}

function trim() {
  while (memory.size > ACCENT_POLICY.cacheEntries) memory.delete(memory.keys().next().value!);
}

export function resetAccentCacheForTests() {
  memory.clear();
  hydration = null;
}
