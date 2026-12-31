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
 *
 * **Writes still on their way live here too** (2026-12-31 review, GPT, follow-up). Until a
 * follow is answered there is no override yet, and the screen's own saving state and
 * `useSocialWrites`' `busy` start over on a new mount: an inbox closed and reopened while
 * the request was out offered Follow again, and a second write. A write is held from the
 * tap until its own handler finishes, by viewer and actor (`beginFollowerWrite`,
 * `endFollowerWrite`), across unmounts and sign-outs alike — a sign-out does not recall a
 * request already sent.
 *
 * **A write claims the store for its account when it starts**, and an answer only ever
 * writes into a store its own account holds (`holdFollowerOverrides` callers never create
 * one). So a late answer for a previous account cannot take an empty store and leave the
 * current account's own overrides to be discarded as another viewer's.
 */

let held: FollowerOverrides | null = null;
/** Bumped by every sign-out, so a write answered after one cannot write into the next. */
let session = 0;
/** Follow writes on their way, by `followerWriteKey`, each with its own write's token. */
let inFlight: ReadonlyMap<string, number> = new Map();
let lastWrite = 0;
const listeners = new Set<() => void>();

const notify = () => listeners.forEach((listener) => listener());

/** The overrides held for this session, if any; `useSyncExternalStore`'s snapshot. */
export const heldFollowerOverrides = (): FollowerOverrides | null => held;

/** The follow writes on their way, by `followerWriteKey`; `useSyncExternalStore`'s snapshot. */
export const followerWritesInFlight = (): ReadonlyMap<string, number> => inFlight;

/** Keyed by account as well, so one account's write never holds the same person's row for the next. */
export const followerWriteKey = (viewerId: string, actorId: string) => `${viewerId}:${actorId}`;

/**
 * Starts a follow write for this viewer and actor, and returns its token — or `null` if one
 * is already on its way, which the caller must refuse. Synchronous, so two taps in one frame
 * cannot both start. The override store becomes this viewer's, if it was not already, so
 * the write's answer has a store of its own account to land in.
 */
export function beginFollowerWrite(viewerId: string, actorId: string): number | null {
  const key = followerWriteKey(viewerId, actorId);
  if (inFlight.has(key)) return null;
  lastWrite += 1;
  inFlight = new Map(inFlight).set(key, lastWrite);
  if (held?.viewerId !== viewerId) held = { viewerId, byActor: {} };
  notify();
  return lastWrite;
}

/** Ends the write `token` started. A token that is no longer the key's own changes nothing. */
export function endFollowerWrite(viewerId: string, actorId: string, token: number) {
  const key = followerWriteKey(viewerId, actorId);
  if (inFlight.get(key) !== token) return;
  const next = new Map(inFlight);
  next.delete(key);
  inFlight = next;
  notify();
}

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

/**
 * The account session is over: forget every override, and refuse the answer of any write
 * still in flight. The write itself stays held until its handler ends (`endFollowerWrite`).
 */
export function clearFollowerOverrides() {
  session += 1;
  if (held === null) return;
  held = null;
  notify();
}
