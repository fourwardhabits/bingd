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
const pending = new Map<string, { value: Draft | null }>();
let writes = Promise.resolve(true);
export function persist(user: string, kind: Kind, value: Draft | null) {
  const name = key(user, kind);
  const snapshot = { value };
  pending.set(name, snapshot);
  writes = writes.then(async () => {
    if (pending.get(name) !== snapshot) return false;
    try {
      await writePref(name, value);
      if (pending.get(name) === snapshot) pending.delete(name);
      return true;
    } catch {
      // Keep a memory copy. A save must not start without a durable retry ID.
      return false;
    }
  });
  return writes;
}
export async function restore(user: string, kind: Kind) {
  await writes;
  const name = key(user, kind);
  const snapshot = pending.get(name);
  if (snapshot) return snapshot.value ?? empty();
  return (await readPref<Draft>(name).catch(() => null)) ?? empty();
}
export function clearPicks(user: string) {
  void persist(user, 'movie', null);
  void persist(user, 'series', null);
}
