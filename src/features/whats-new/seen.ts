import { useEffect, useSyncExternalStore } from 'react';

import { withGrace } from '@/lib/grace';
import { readPref, writePref } from '@/lib/prefs';

import { WHATS_NEW_RELEASE } from './release';

/**
 * **Once per account, per release** (§25), on this device.
 *
 * The record is the release an account last saw notes for, under the account's own key —
 * the way `note-visibility-pref.ts` keeps a device habit per account — so a second account
 * on the same phone is asked about separately. A local record and no server column: §65
 * adds no schema for this, and a reader who sees the notes again on a second phone has
 * lost nothing.
 *
 * - `unknown` until the record is read (or the read gives up), so nothing is shown on a
 *   guess;
 * - `due` when this release has not been seen;
 * - `seen` once it has, or once this account set itself up in this release (`markSeen`
 *   from first-run setup), because a new account has just been shown the new app.
 */
export type WhatsNewState = 'unknown' | 'due' | 'seen';

const KEY = 'whatsNew.seen';
const READ_GRACE_MS = 1500;

const states = new Map<string, WhatsNewState>();
const reading = new Map<string, Promise<void>>();
const listeners = new Set<() => void>();
const publish = () => {
  for (const listener of listeners) listener();
};
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export function hydrateWhatsNew(userId: string): Promise<void> {
  const existing = reading.get(userId);
  if (existing) return existing;
  const read = withGrace(readPref<unknown>(`${userId}.${KEY}`), READ_GRACE_MS, null)
    .catch(() => null)
    .then((stored) => {
      // A record written while the read was in flight (markSeen) wins.
      if (states.get(userId) === 'seen') return;
      states.set(userId, stored === WHATS_NEW_RELEASE ? 'seen' : 'due');
      publish();
    });
  reading.set(userId, read);
  return read;
}

/** Records this release as seen for the account, at once and then on disk. */
export async function markWhatsNewSeen(userId: string): Promise<void> {
  states.set(userId, 'seen');
  publish();
  await writePref(`${userId}.${KEY}`, WHATS_NEW_RELEASE).catch(() => {
    // Not written: shown again on a later open at worst, never lost mid-session.
  });
}

export function useWhatsNewState(userId: string | null): WhatsNewState {
  useEffect(() => {
    if (userId) void hydrateWhatsNew(userId);
  }, [userId]);
  return useSyncExternalStore(
    subscribe,
    () => (userId ? (states.get(userId) ?? 'unknown') : 'unknown'),
    () => 'unknown',
  );
}

export function resetWhatsNewForTests() {
  states.clear();
  reading.clear();
  publish();
}
