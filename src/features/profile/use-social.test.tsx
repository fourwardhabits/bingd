import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import {
  relationshipAnswerMeta,
  relationshipReadMark,
  useRelationships,
  useSocialWrites,
} from './use-social';

/**
 * What a follow makes stale, asserted as a set rather than one key at a time.
 *
 * **The founder's silkyy report is the reason this file exists.** They followed a public
 * account on the device, opened Recommend on a title, and the person was not in the
 * list — no refusal, no message, just an absent row, which reads as the feature not
 * working. `20260826000400` had already made following somebody sufficient to send to
 * them, on the server and in the picker's own query. What nothing had done was tell the
 * picker to stop believing an answer it had assembled before the follow existed: it
 * holds a five-minute `staleTime`, and the only cures were waiting or restarting the
 * app.
 *
 * That is a bug with no visible symptom in any single unit — the query is right, the RPC
 * is right, the button is right — so it is asserted here, at the one place that knows
 * which surfaces a follow moves.
 */

const mockRpcCalls: { name: string; args: Record<string, unknown> }[] = [];
/** What the next `follow` reports the edge became. */
let mockFollowState: 'approved' | 'pending' = 'approved';
/** An error for the next `follow` instead, by SQLSTATE: `''` is a dropped connection. */
let mockFollowError: string | null = null;
/** When set, `follow_state_with` is held open until the test releases it. */
let mockHoldReads = false;
const mockHeldReads: (() => void)[] = [];

jest.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: (name: string, args: Record<string, unknown>) => {
      mockRpcCalls.push({ name, args });
      if (name === 'follow_state_with') {
        // One row per id asked about, which is the function's own contract.
        const answer = {
          data: (args.p_user_ids as string[]).map((id) => ({
            user_id: id,
            following: id === 'anna-id' ? 'approved' : null,
            followed_by: null,
            blocked: false,
          })),
          error: null,
        };
        if (mockHoldReads) return new Promise((resolve) => mockHeldReads.push(() => resolve(answer)));
        return Promise.resolve(answer);
      }
      if (name === 'follow' && mockFollowError !== null) {
        return Promise.resolve({ data: null, error: { code: mockFollowError, message: 'No' } });
      }
      return Promise.resolve({ data: { status: 'ok', state: mockFollowState }, error: null });
    },
    auth: { getSession: () => Promise.resolve({ data: { session: null } }) },
  },
}));

jest.mock('expo-crypto', () => ({ randomUUID: () => 'operation-id' }));
// The permission primer and the push nudge both fire from a successful follow and
// neither is what this file is about.
jest.mock('@/features/notifications/push', () => ({ nudgePushDelivery: jest.fn() }));
jest.mock('@/features/notifications/push-permission', () => ({
  offerPushPermission: jest.fn(() => Promise.resolve()),
}));

beforeEach(() => {
  mockRpcCalls.length = 0;
  mockFollowState = 'approved';
  mockFollowError = null;
  mockHoldReads = false;
  mockHeldReads.length = 0;
});

/**
 * The People suggestion lists, seeded alongside the rest and asserted **not** to move.
 *
 * Separate from `KEYS` only because the assertion about them is the opposite one — they
 * are seeded at the same moment and by the same line, which is what makes the absence
 * test mean something. Seeding them *after* the follow would create fresh entries that
 * nothing had had the chance to invalidate, and the test would pass with the keys
 * re-added. Independent review 42b.
 */
const PEOPLE_KEYS = [
  ['people-mutuals', 'viewer'],
  ['people-taste-matches', 'viewer'],
];

/** Seeds one entry per key so `isInvalidated` has something to report on. */
const KEYS = [
  ['relationships', 'viewer'],
  ['recommend-recipients', 'viewer'],
  // Who I watched with (founder QA, 2026-11-19, P1): a follow-back is a new mutual, and
  // the picker held its five-minute answer until the app restarted.
  ['taggable', 'viewer'],
  ['recommendation-requests', 'viewer'],
  ['sent-to-you', 'viewer'],
  ['feed', 'viewer'],
  // The Feed's latest-comment preview and the counts beside it (cinematic Feed): a block
  // or unfollow changes which comments this reader may see.
  ['comments', 'viewer', 'event-1'],
  ['comment-counts', 'viewer'],
  // The own Profile tab's Followers and Following counts (`useProfileStats`). The tab stays
  // mounted and does not refetch on focus, so without this a follow made from the Feed or
  // People left the Following count where it was (reliability review, 2026-11-20).
  ['profile-stats', 'viewer'],
];

describe('a follow', () => {
  const followAnna = async () => {
    /**
     * A client of this test's own rather than the shared `renderHookWithProviders`,
     * which sets `gcTime: 0` — under that, a key seeded with no observer is collected
     * before anything can ask whether it was invalidated, and the assertion measures
     * garbage collection instead of the thing it is about.
     */
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    // Awaited: everything in this library is async as of v14, `renderHook` included.
    const { result } = await renderHook(() => useSocialWrites('viewer', 'profile'), {
      wrapper,
    });
    for (const key of [...KEYS, ...PEOPLE_KEYS]) client.setQueryData(key, 'seeded');

    // Inside act: the hook flips its own busy flag either side of the RPC, and a state
    // update outside act is a warning that would eventually become a flake.
    await act(async () => {
      await result.current.follow({ userId: 'anna-id', priorState: 'none' });
    });

    return {
      client,
      invalidated: (key: unknown[]) => client.getQueryState(key)?.isInvalidated ?? false,
    };
  };

  it('goes through the follow RPC with an operation id', async () => {
    await followAnna();

    const call = mockRpcCalls.find((c) => c.name === 'follow');
    expect(call?.args).toMatchObject({
      p_followee_id: 'anna-id',
      p_operation_id: 'operation-id',
    });
  });

  /**
   * The picker. Without this key the founder's silkyy case is exactly reproducible: the
   * follow lands, the server would accept the recommendation, and the sheet keeps
   * offering the list it had before.
   */
  it('makes the recommendation picker stale, so a new follow is sendable at once', async () => {
    const { invalidated } = await followAnna();

    await waitFor(() => expect(invalidated(['recommend-recipients', 'viewer'])).toBe(true));
  });

  /**
   * The held recommendations a follow releases server-side, in the same transaction
   * (`20260826000400`), along with the relationship itself and the feed's population.
   */
  it('makes every surface a follow moves stale', async () => {
    const { invalidated } = await followAnna();

    await waitFor(() => expect(invalidated(['relationships', 'viewer'])).toBe(true));
    for (const key of KEYS) {
      expect(invalidated(key)).toBe(true);
    }
  });

  /**
   * **And leaves the People suggestion lists alone, deliberately.**
   *
   * Following somebody does make the row they came from stale — both lists exclude
   * accounts the caller already follows — so invalidating would be defensible on
   * correctness and is wrong on use: the row would vanish from under the thumb that
   * pressed it and the mutual counts would reshuffle the rest, while the reader is
   * partway down the list.
   *
   * The founder reported that exact failure once already, on the For You wall, where a
   * bookmark invalidated the slate and saving one title discarded the whole thing. The
   * rule that settled it — the list is not a function of the relationship — is the one
   * asserted here, and the control still answers immediately because `relationships` is
   * a different query and *is* invalidated.
   */
  it('leaves the People suggestion lists where they were', async () => {
    const { invalidated } = await followAnna();

    // The follow has landed and everything it *does* move has moved, so this is a
    // statement about the same instant rather than about ordering.
    await waitFor(() => expect(invalidated(['relationships', 'viewer'])).toBe(true));
    for (const key of PEOPLE_KEYS) {
      expect(invalidated(key)).toBe(false);
    }
  });
});

/**
 * The companion picker's list after the other two writers that move a mutual: an unfollow
 * and a block each take somebody out of "Who I watched with" (founder QA, 2026-11-19).
 */
describe('an unfollow or a block', () => {
  it.each([
    ['unfollow', (w: ReturnType<typeof useSocialWrites>) => w.unfollow({ userId: 'anna-id' })],
    ['block', (w: ReturnType<typeof useSocialWrites>) => w.block({ userId: 'anna-id' })],
  ])('%s makes the taggable list stale', async (_name, act_) => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    const { result } = await renderHook(() => useSocialWrites('viewer', 'profile'), {
      wrapper,
    });
    client.setQueryData(['taggable', 'viewer'], 'seeded');
    await act(async () => {
      await act_(result.current);
    });
    await waitFor(() =>
      expect(client.getQueryState(['taggable', 'viewer'])?.isInvalidated).toBe(true),
    );
  });
});

/**
 * **What the follow reports back** (2026-12-31). The inbox's follower row keeps drawing
 * the edge the server said it created if the refetch after the write fails, so the result
 * carries the server's own state — and nothing the server did not say.
 */
describe('what a follow reports', () => {
  const followOnce = async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    const { result } = await renderHook(() => useSocialWrites('viewer', 'notifications'), {
      wrapper,
    });
    let outcome: Awaited<ReturnType<ReturnType<typeof useSocialWrites>['follow']>> | undefined;
    await act(async () => {
      outcome = await result.current.follow({ userId: 'anna-id', priorState: 'none' });
    });
    return outcome;
  };

  it('says the edge landed approved on a public account', async () => {
    expect(await followOnce()).toEqual({ ok: true, state: 'approved' });
  });

  it('says the edge landed pending on a private one', async () => {
    mockFollowState = 'pending';
    expect(await followOnce()).toEqual({ ok: true, state: 'pending' });
  });

  /**
   * **Whether anything can have been written** (2026-12-31 review). A refusal the server
   * raised proves nothing changed; a dropped connection proves nothing either way, and the
   * inbox must not read it as "did not follow".
   */
  it('calls a refusal refused, and a dropped connection unknown', async () => {
    mockFollowError = '53400';
    expect(await followOnce()).toMatchObject({ ok: false, outcome: 'refused' });
    mockFollowError = '';
    expect(await followOnce()).toMatchObject({ ok: false, outcome: 'unknown' });
    mockFollowError = '08006';
    expect(await followOnce()).toMatchObject({ ok: false, outcome: 'unknown' });
  });
});

/**
 * **One read for a whole screen's worth of accounts**, and what `keepPrevious` hands back
 * while that set changes: the previous answer, which has no entry for the new account —
 * never an invented "no relationship" for it.
 */
describe('the relationship read', () => {
  const read = async (keepPrevious: boolean) => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    return renderHook(
      ({ ids }: { ids: string[] }) => useRelationships(ids, 'viewer', { keepPrevious }),
      { wrapper, initialProps: { ids: ['anna-id', 'ben-id'] } },
    );
  };

  it('asks once for every account, and answers each one', async () => {
    const { result } = await read(false);

    await waitFor(() => expect(result.current.data).toBeDefined());
    const reads = mockRpcCalls.filter((call) => call.name === 'follow_state_with');
    expect(reads).toHaveLength(1);
    expect(reads[0]?.args.p_user_ids).toEqual(['anna-id', 'ben-id']);
    expect(result.current.data?.get('anna-id')?.following).toBe('approved');
    // Asked about and not followed is an entry with no edge, not an absent one.
    expect(result.current.data?.has('ben-id')).toBe(true);
    expect(result.current.data?.get('ben-id')?.following).toBeNull();
  });

  it('keeps the previous answer while a new account is read, with no entry for it', async () => {
    const { result, rerender } = await read(true);
    await waitFor(() => expect(result.current.data?.has('anna-id')).toBe(true));

    // The new set's read is held, so the window before it answers can be looked at.
    mockHoldReads = true;
    await rerender({ ids: ['anna-id', 'ben-id', 'cara-id'] });

    // Straight after the key changes: the old map, still saying Anna is followed, and
    // saying nothing at all about Cara.
    expect(mockHeldReads).toHaveLength(1);
    expect(result.current.data?.get('anna-id')?.following).toBe('approved');
    expect(result.current.data?.has('cara-id')).toBe(false);
    await act(async () => mockHeldReads.shift()?.());
    await waitFor(() => expect(result.current.data?.has('cara-id')).toBe(true));
  });

  it('marks each answer with its viewer, in the order the reads were sent', async () => {
    const before = relationshipReadMark();
    const { result, rerender } = await read(true);
    await waitFor(() => expect(result.current.data?.has('anna-id')).toBe(true));
    const first = relationshipAnswerMeta(result.current.data);
    expect(first).toEqual({ viewerId: 'viewer', mark: before + 1 });

    await rerender({ ids: ['anna-id', 'cara-id'] });
    await waitFor(() => expect(result.current.data?.has('cara-id')).toBe(true));
    expect(relationshipAnswerMeta(result.current.data)?.mark).toBeGreaterThan(first!.mark);
    expect(relationshipReadMark()).toBe(relationshipAnswerMeta(result.current.data)?.mark);
    // A map this module did not produce carries nothing, and so proves nothing.
    expect(relationshipAnswerMeta(new Map())).toBeUndefined();
  });

  /**
   * **Never one account's answer for another** (2026-12-31 review). The key changes with
   * the viewer, and `keepPrevious` would otherwise hand the first account's edges to the
   * second as a placeholder — Following on the wrong account's rows for the same people.
   */
  it('keeps nothing across an account change, even when asked to keep the previous answer', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    const { result, rerender } = await renderHook(
      ({ viewer }: { viewer: string }) =>
        useRelationships(['anna-id', 'ben-id'], viewer, { keepPrevious: true }),
      { wrapper, initialProps: { viewer: 'viewer' } },
    );
    await waitFor(() => expect(result.current.data?.get('anna-id')?.following).toBe('approved'));

    // The second account's read is held, so this is the window a placeholder would fill.
    mockHoldReads = true;
    await rerender({ viewer: 'someone-else' });

    expect(mockHeldReads).toHaveLength(1);
    expect(result.current.data).toBeUndefined();
    expect(result.current.isPlaceholderData).toBe(false);
    await act(async () => mockHeldReads.shift()?.());
    await waitFor(() =>
      expect(relationshipAnswerMeta(result.current.data)?.viewerId).toBe('someone-else'),
    );
  });

  it('keeps nothing across a key change unless asked to', async () => {
    const { result, rerender } = await read(false);
    await waitFor(() => expect(result.current.data?.has('anna-id')).toBe(true));

    mockHoldReads = true;
    await rerender({ ids: ['anna-id', 'ben-id', 'cara-id'] });

    expect(mockHeldReads).toHaveLength(1);
    expect(result.current.data).toBeUndefined();
  });
});
