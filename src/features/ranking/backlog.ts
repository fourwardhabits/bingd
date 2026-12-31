import { useQuery } from '@tanstack/react-query';
import * as Crypto from 'expo-crypto';

import type { RankingCategory } from '@/features/collection/use-collection';
import { queryKeys } from '@/lib/query';
import { supabase } from '@/lib/supabase';

import type { BucketId } from '@/ui/components';

export { rankBacklogStart } from './session';

/**
 * The unranked backlog (unified Backlog + Refine, `20261019000100` §9).
 *
 * The server owns what is in it and in what order (`ranking_backlog`): incomplete native
 * placements first, then seen-but-unranked titles by watch date. This module reads it,
 * opens one placement (`rank_backlog_start`), and holds the few rules that belong to one
 * sitting — the soft checkpoint and the progress line. Pure where it can be.
 */

/** `skipped`: everything left was skipped in this sitting. `empty`: nothing to rank. */
export type BacklogStatus = 'ready' | 'empty' | 'skipped' | 'disabled';

export type BacklogTarget = {
  mediaItemId: string;
  title: string;
  posterPath: string | null;
  kind: 'movie' | 'season' | 'series';
  /** The bucket the reader already chose in bingd. Null: ask "How was it?" first. */
  bucket: BucketId | null;
  /** An open first-ranking session that will come back with its answers. */
  resume: boolean;
};

export type Backlog = {
  status: BacklogStatus;
  /** Every rankable, unranked title in the medium — the exact count for Unranked. */
  total: number;
  /** Those not skipped in this sitting. */
  remaining: number;
  targets: BacklogTarget[];
  /** Titles per soft checkpoint (`ranking.backlog_checkpoint`). */
  checkpointEvery: number;
};

const DISABLED: Backlog = {
  status: 'disabled',
  total: 0,
  remaining: 0,
  targets: [],
  checkpointEvery: 10,
};

const BUCKETS: Record<string, BucketId> = {
  loved: 'loved',
  fine: 'fine',
  not_for_me: 'notForMe',
};
const STATUSES = new Set<BacklogStatus>(['ready', 'empty', 'skipped', 'disabled']);

type Row = {
  media_item_id?: unknown;
  title?: unknown;
  poster_path?: string | null;
  kind?: string | null;
  bucket?: string | null;
  resume?: boolean;
};

export function parseBacklog(data: unknown): Backlog {
  const body = (data ?? {}) as {
    status?: string;
    total?: number;
    remaining?: number;
    targets?: Row[];
    checkpoint_every?: number;
  };
  const status = STATUSES.has(body.status as BacklogStatus)
    ? (body.status as BacklogStatus)
    : 'disabled';
  const count = (value: unknown, fallback = 0) =>
    typeof value === 'number' && Number.isFinite(value) ? value : fallback;
  const targets = (Array.isArray(body.targets) ? body.targets : [])
    .filter((row) => typeof row?.media_item_id === 'string' && typeof row.title === 'string')
    .map((row): BacklogTarget => ({
      mediaItemId: row.media_item_id as string,
      title: row.title as string,
      posterPath: row.poster_path ?? null,
      kind: row.kind === 'series' ? 'series' : row.kind === 'season' ? 'season' : 'movie',
      bucket: (row.bucket && BUCKETS[row.bucket]) || null,
      resume: Boolean(row.resume),
    }));
  return {
    status: status === 'ready' && targets.length === 0 ? 'empty' : status,
    total: count(body.total),
    remaining: count(body.remaining),
    targets,
    checkpointEvery: Math.max(1, count(body.checkpoint_every, 10)),
  };
}

/**
 * The next titles to rank in one medium, or why there are none. A backend without the
 * function reads as `disabled`, so the client can ship ahead of the migration.
 */
export async function rankingBacklog(
  category: RankingCategory,
  options: { limit?: number; skip?: readonly string[] } = {},
): Promise<Backlog> {
  const { data, error } = await supabase.rpc('ranking_backlog', {
    p_category: category,
    p_limit: options.limit ?? 1,
    p_skip: [...(options.skip ?? [])],
  });
  if (error) {
    if (error.code === 'PGRST202' || error.code === '42883') return DISABLED;
    throw error;
  }
  return parseBacklog(data);
}

/**
 * The backlog's standing in one medium, for Collection: whether it is on, and the exact
 * count the Unranked tab names. One title is read, not the queue.
 */
export function useRankingBacklog(userId: string, category: RankingCategory, enabled = true) {
  return useQuery({
    queryKey: queryKeys.rankingBacklog(userId, category),
    enabled: enabled && Boolean(userId),
    staleTime: 60_000,
    retry: false,
    queryFn: () => rankingBacklog(category, { limit: 1 }),
  });
}

// ---------------------------------------------------------------------------
// The sitting
// ---------------------------------------------------------------------------

/**
 * **A soft checkpoint, not a limit** (founder decision 4, 2026-09-21). After every
 * `every` titles placed the sitting pauses on "10 titles ranked." with Keep going and Done.
 * Keep going carries on through the same backlog; nothing stops a reader ranking all of
 * it, and nothing is lost by stopping — the queue is the server's and resumes.
 */
export const atBacklogCheckpoint = (placed: number, every: number) =>
  placed > 0 && placed % Math.max(1, every) === 0;

/**
 * "7 of 18 ranked" — the total fixed when the sitting began, so the line counts up toward
 * a number that does not move under the reader. Only on Unranked-launched sittings, which
 * is the only way in: the Watched card never names a count (founder decision 3).
 */
export const backlogProgress = (placed: number, total: number) =>
  `${Math.min(placed, total)} of ${total} ranked`;

/**
 * **This sitting's grouped feed post** (founder, 2026-09-24; `20261020000100`).
 *
 * Called once per *completed* placement. The server creates the sitting's post on the
 * first title and appends to that same row on every later one, so a reader working
 * through an imported library produces one story rather than forty.
 *
 * **Fire and forget, deliberately.** The placement is already committed by the time this
 * runs; the post is a social echo of it, and a feed row that failed to write is not a
 * reason to tell somebody their ranking did not save. A failure is swallowed and the next
 * title simply creates or extends the post instead.
 *
 * It is never called for Refine, for a rerank or for the ordinary single-title flow —
 * those keep the feed semantics they have always had (founder scope note).
 */
export async function noteBatchRanking(sitting: string, mediaItemId: string): Promise<void> {
  try {
    await supabase.rpc('rank_batch_note', {
      p_operation_id: Crypto.randomUUID(),
      p_sitting: sitting,
      p_media_item_id: mediaItemId,
    });
  } catch {
    // See above: the ranking is saved either way.
  }
}

/**
 * **A first ranking joins its half hour** (Feed PR 2, `20261128000100`; the founder's
 * half-hour rule, `20261130000200`).
 *
 * Called once after a first-time ranking from any surface but Unranked, whose sitting has
 * its own draft. The server decides everything — whether the post is a first ranking and
 * untouched, and whether a group is open or an earlier first ranking is still on its own
 * inside the same 30 minutes. The watch date plays no part, and since `20261130000800`
 * neither does a published review: the review stays the title's, read inside the group. A ranking with
 * nothing to join simply keeps its own card until a second one arrives. Fire and forget:
 * the ranking is already saved, and a grouping that did not happen is not an error anybody
 * should see.
 */
export async function groupFirstRanking(mediaItemId: string): Promise<void> {
  try {
    await supabase.rpc('rank_group_note', {
      p_operation_id: Crypto.randomUUID(),
      p_media_item_id: mediaItemId,
    });
  } catch {
    // The ranking is saved either way; the post stays a single card.
  }
}

/**
 * **Ends the sitting and publishes its post** (founder, 2026-09-25; `20261023000100`).
 *
 * Until this runs the sitting is a draft that no activity read asks for, so nobody
 * watches the poster and the count change while somebody works through their library.
 * Called on every path that ends a sitting deliberately — Done, the queue emptying, and
 * leaving the flow — and on none that do not: a force-kill publishes nothing, which the
 * founder accepted rather than have the app guess at process death.
 *
 * Fire and forget for the same reason `noteBatchRanking` is: every placement is already
 * committed, and a social post that failed to publish is not a reason to tell somebody
 * their ranking did not save. A sitting that completed nothing answers `empty` and leaves
 * no row.
 */
export async function finalizeBatchRanking(sitting: string): Promise<void> {
  try {
    await supabase.rpc('rank_batch_finalize', {
      p_operation_id: Crypto.randomUUID(),
      p_sitting: sitting,
    });
  } catch {
    // See above: the rankings are saved either way.
  }
}
