import { readPref, writePref } from '@/lib/prefs';
import type { Kind, Option } from './quick-add';

export type Draft = {
  items: Option[];
  operation: string | null;
  added: number;
  skipped: number;
};
export const empty = (): Draft => ({ items: [], operation: null, added: 0, skipped: 0 });
const key = (user: string, kind: Kind) => user + '.quick-add.' + kind;
// Collapse rapid taps while secure storage is still writing the last snapshot.
const pending = new Map<string, Draft | null>();
let writes = Promise.resolve();
export function persist(user: string, kind: Kind, value: Draft | null) {
  const name = key(user, kind);
  pending.set(name, value);
  writes = writes
    .then(async () => {
      if (!pending.has(name)) return;
      const latest = pending.get(name);
      pending.delete(name);
      await writePref(name, latest);
    })
    .catch(() => {});
  return writes;
}
export async function restore(user: string, kind: Kind) {
  await writes;
  return (await readPref<Draft>(key(user, kind)).catch(() => null)) ?? empty();
}
export function clearPicks(user: string) {
  void persist(user, 'movie', null);
  void persist(user, 'series', null);
}
