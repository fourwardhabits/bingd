import { relationshipAnswerMeta, type Relationship } from '@/features/profile/use-social';

import type { OutgoingEdge } from './use-notifications';

/**
 * **What the inbox's follower row knows about a follow that the relationship read may not
 * yet show** (2026-12-31 review).
 *
 * Two cases, and both are temporary by construction:
 *
 * - `landed`: the server answered `{status: 'ok', state}`. The edge exists and its state is
 *   known; the row draws it even if every read afterwards fails, so it never reverts to a
 *   stale Follow.
 * - `unconfirmed`: the outcome is not known — the reply was lost (a failure that can hide a
 *   commit), or a replay answered `already_applied` with no state. The row shows neither
 *   Follow nor Following, offers a read-only Retry, and refuses another follow write.
 *
 * `after` is the relationship read mark at the moment the write was answered
 * (`relationshipReadMark`). **An override is settled only by a successful read, for this
 * viewer, that was sent after that moment and that asked about this actor** — and once
 * settled it is retired for good. Nothing else counts: not cached data, not a placeholder
 * kept from a previous actor batch, not data a failed refetch left behind. Each of those
 * either predates the write or has already been seen and used to retire it.
 *
 * **Scoped to one viewer.** Overrides and answers carry the account they belong to, and a
 * store that belongs to another account reads as empty and is replaced on the next write.
 *
 * **Held for the signed-in session**, not by the inbox, so closing and reopening it is not
 * mistaken for an answer (`follower-override-session.ts`).
 */
export type FollowerOverride =
  | { kind: 'landed'; state: 'approved' | 'pending'; after: number }
  | { kind: 'unconfirmed'; after: number };

export type FollowerOverrides = {
  viewerId: string;
  byActor: Readonly<Record<string, FollowerOverride>>;
};

export const noOverrides = (viewerId: string): FollowerOverrides => ({ viewerId, byActor: {} });

type Answer = ReadonlyMap<string, Relationship> | undefined;

/** The store as it applies to this viewer: another account's overrides are never read. */
export const overridesFor = (store: FollowerOverrides, viewerId: string) =>
  store.viewerId === viewerId ? store : noOverrides(viewerId);

/**
 * Records an override for one actor. A write answered after the account changed is
 * discarded: it describes the previous account's edge, and the store is the new one's.
 */
export function withOverride(
  store: FollowerOverrides,
  viewerId: string,
  actorId: string,
  override: FollowerOverride,
): FollowerOverrides {
  if (store.viewerId !== viewerId) return store;
  return { viewerId, byActor: { ...store.byActor, [actorId]: override } };
}

/** The answer if it is this viewer's own, and nothing otherwise. */
export function answerFor(answer: Answer, viewerId: string): Answer {
  const meta = relationshipAnswerMeta(answer);
  return meta && meta.viewerId === viewerId ? answer : undefined;
}

/** Whether `answer` is a read that settles `override` for this actor. */
export function settles(
  answer: Answer,
  viewerId: string,
  actorId: string,
  override: FollowerOverride,
): boolean {
  const meta = relationshipAnswerMeta(answer);
  return Boolean(
    answer && meta && meta.viewerId === viewerId && meta.mark > override.after && answer.has(actorId),
  );
}

/**
 * The store with every override this answer settles removed — the same object when there is
 * nothing to remove, so it can run on every new answer without causing a render of its own.
 * A store for another viewer is replaced by an empty one for this viewer.
 */
export function retireSettled(
  store: FollowerOverrides,
  viewerId: string,
  answer: Answer,
): FollowerOverrides {
  if (store.viewerId !== viewerId) return noOverrides(viewerId);
  let next: Record<string, FollowerOverride> | null = null;
  for (const [actorId, override] of Object.entries(store.byActor)) {
    if (!settles(answer, viewerId, actorId, override)) continue;
    next ??= { ...store.byActor };
    delete next[actorId];
  }
  return next ? { viewerId, byActor: next } : store;
}

/**
 * Where the reader stands with one follower, for `followerActionFor`.
 *
 * An unsettled override speaks over the read, which is older than it; a settled one is
 * ignored even before the store has caught up, so no frame draws it after the read that
 * retired it. A block in the read always wins, since the row is about to disappear.
 */
export function followerStanding(
  store: FollowerOverrides,
  viewerId: string,
  actorId: string,
  answer: Answer,
): { edge: OutgoingEdge | undefined; unconfirmed: boolean } {
  const own = answerFor(answer, viewerId);
  const edge = own?.get(actorId);
  const override = overridesFor(store, viewerId).byActor[actorId];
  if (!override || edge?.blocked || settles(own, viewerId, actorId, override)) {
    return { edge, unconfirmed: false };
  }
  if (override.kind === 'landed') {
    return { edge: { ...edge, following: override.state }, unconfirmed: false };
  }
  return { edge, unconfirmed: true };
}
