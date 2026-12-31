import type { FollowerOverrides } from './follower-overrides';

/**
 * **Where the follower row's overrides live: the signed-in session, not the screen**
 * (2026-12-31 review, GPT §2).
 *
 * They used to be the inbox's own state, and the relationship cache outlives the inbox. A
 * follow whose outcome was not known, closed and reopened, came back over the cached read
 * from *before* the write — no edge — with nothing left to say otherwise, and offered
 * Follow again over a follow that may have landed. Held here, an override lasts until one
 * of exactly two things ends it:
 *
 * - **an authoritative read**: one for this viewer, sent after the write was answered,
 *   that asked about the actor (`retireSettled` in `follower-overrides.ts`); or
 * - **the end of the account session**: `clearFollowerOverrides`, called by sign-out in
 *   `session.tsx` beside `queryClient.clear()`, which is what empties the cache the
 *   override exists to speak over.
 *
 * An account change without a sign-out is handled by the store's own viewer scope: another
 * account's store reads as empty and is replaced (`overridesFor`, `retireSettled`).
 *
 * In memory only, deliberately. A cold start has no cached relationship read to be misled
 * by: its first read is sent after any write the previous launch made, so it settles the
 * question by itself.
 */

let held: FollowerOverrides | null = null;
/** Bumped by every sign-out, so a write answered after one cannot write into the next. */
let session = 0;
const listeners = new Set<() => void>();

const notify = () => listeners.forEach((listener) => listener());

/** The overrides held for this session, if any; `useSyncExternalStore`'s snapshot. */
export const heldFollowerOverrides = (): FollowerOverrides | null => held;

export const subscribeFollowerOverrides = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** The session a write started in, to hand back to `holdFollowerOverrides` when it is answered. */
export const followerOverrideSession = () => session;

/**
 * Applies `update` to the held overrides, if the session `startedIn` is still this one: a
 * follow answered after a sign-out describes an account that is gone, and is dropped. An
 * update that returns the same object changes nothing and notifies nobody.
 */
export function holdFollowerOverrides(
  startedIn: number,
  update: (store: FollowerOverrides | null) => FollowerOverrides | null,
) {
  if (startedIn !== session) return;
  const next = update(held);
  if (next === held) return;
  held = next;
  notify();
}

/** The account session is over: forget every override, and refuse any write still in flight. */
export function clearFollowerOverrides() {
  session += 1;
  if (held === null) return;
  held = null;
  notify();
}
