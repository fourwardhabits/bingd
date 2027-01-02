import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import {
  relationshipReadMark,
  useRelationships,
  type Relationship,
} from '@/features/profile/use-social';

import {
  answerFor,
  followerStanding,
  noOverrides,
  overridesFor,
  retireSettled,
  settles,
  withOverride,
  type FollowerOverride,
} from './follower-overrides';

/**
 * The follower row's overrides as data, against answers made by the real
 * `useRelationships` — so the read marks and the viewer on each answer are the ones the app
 * produces, not hand-built ones (a hand-built map proves nothing, by design). The rendered
 * paths are in `NotificationsInbox.test.tsx`.
 */

/** What the server answers for each viewer: actor → outgoing edge. */
const mockEdges: Record<string, Record<string, Partial<Relationship>>> = {};
let mockViewer = 'me';

jest.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: (_name: string, args: { p_user_ids: string[] }) =>
      Promise.resolve({
        data: args.p_user_ids.map((id) => ({
          user_id: id,
          following: mockEdges[mockViewer]?.[id]?.following ?? null,
          followed_by: null,
          blocked: mockEdges[mockViewer]?.[id]?.blocked ?? false,
        })),
        error: null,
      }),
  },
}));

beforeEach(() => {
  for (const key of Object.keys(mockEdges)) delete mockEdges[key];
  mockViewer = 'me';
});

/** One real, successful `follow_state_with` answer for this viewer and these ids. */
async function answer(viewerId: string, ids: string[]) {
  mockViewer = viewerId;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const { result } = await renderHook(() => useRelationships(ids, viewerId), { wrapper });
  await waitFor(() => expect(result.current.data).toBeDefined());
  return result.current.data!;
}

describe('an unconfirmed follow', () => {
  it('is not settled by any answer from before the write, whatever it says', async () => {
    const before = await answer('me', ['ada']);
    const override: FollowerOverride = { kind: 'unconfirmed', after: relationshipReadMark() };
    const store = withOverride(noOverrides('me'), 'me', 'ada', override);

    // The reply was lost and the read after it failed: only the old answer is on hand.
    expect(settles(before, 'me', 'ada', override)).toBe(false);
    expect(followerStanding(store, 'me', 'ada', before)).toEqual({
      edge: expect.objectContaining({ following: null }),
      unconfirmed: true,
    });
    expect(retireSettled(store, 'me', before)).toBe(store);
  });

  it('is settled, and retired, by a read sent after the write that asked about the actor', async () => {
    const override: FollowerOverride = { kind: 'unconfirmed', after: relationshipReadMark() };
    const store = withOverride(noOverrides('me'), 'me', 'ada', override);
    mockEdges.me = { ada: { following: 'approved' } };

    const fresh = await answer('me', ['ada']);

    expect(settles(fresh, 'me', 'ada', override)).toBe(true);
    expect(followerStanding(store, 'me', 'ada', fresh)).toEqual({
      edge: expect.objectContaining({ following: 'approved' }),
      unconfirmed: false,
    });
    expect(retireSettled(store, 'me', fresh).byActor).toEqual({});
  });

  it('is not settled by a fresh read that did not ask about the actor', async () => {
    const override: FollowerOverride = { kind: 'unconfirmed', after: relationshipReadMark() };
    const fresh = await answer('me', ['grace']);
    expect(settles(fresh, 'me', 'ada', override)).toBe(false);
  });

  it('is never settled by a map the relationship read did not produce', () => {
    const override: FollowerOverride = { kind: 'unconfirmed', after: -1 };
    const handMade = new Map<string, Relationship>([
      ['ada', { following: 'approved', followedBy: null, blocked: false }],
    ]);
    expect(settles(handMade, 'me', 'ada', override)).toBe(false);
  });
});

describe('a landed follow', () => {
  it('is drawn over an older answer when every read after it fails', async () => {
    const before = await answer('me', ['ada']);
    const store = withOverride(noOverrides('me'), 'me', 'ada', {
      kind: 'landed',
      state: 'approved',
      after: relationshipReadMark(),
    });

    expect(followerStanding(store, 'me', 'ada', before)).toEqual({
      edge: expect.objectContaining({ following: 'approved' }),
      unconfirmed: false,
    });
  });

  /**
   * The review's sequence: follow lands, a later read confirms an unfollow, the actor batch
   * changes and the previous answer comes back as the placeholder. Retired once, the
   * override stays retired, and no older batch can bring it back.
   */
  it('is retired for good by a later read, so an older batch cannot bring it back', async () => {
    const older = await answer('me', ['ada']);
    let store = withOverride(noOverrides('me'), 'me', 'ada', {
      kind: 'landed',
      state: 'approved',
      after: relationshipReadMark(),
    });
    // Unfollowed on the profile; the read after that says so.
    const later = await answer('me', ['ada']);
    store = retireSettled(store, 'me', later);
    expect(store.byActor).toEqual({});

    // The batch changes: whichever earlier answer is on screen now, nothing is overridden.
    for (const onScreen of [later, older]) {
      expect(followerStanding(store, 'me', 'ada', onScreen)).toEqual({
        edge: expect.objectContaining({ following: null }),
        unconfirmed: false,
      });
    }
  });

  it('gives way to a block in the answer on screen', async () => {
    mockEdges.me = { ada: { blocked: true } };
    const blocked = await answer('me', ['ada']);
    const store = withOverride(noOverrides('me'), 'me', 'ada', {
      kind: 'landed',
      state: 'approved',
      after: relationshipReadMark() + 100,
    });
    expect(followerStanding(store, 'me', 'ada', blocked).edge?.blocked).toBe(true);
  });
});

describe('another account', () => {
  it('never sees the previous account’s overrides or answers for the same people', async () => {
    mockEdges.me = { ada: { following: 'approved' } };
    const mine = await answer('me', ['ada']);
    const store = withOverride(noOverrides('me'), 'me', 'ada', {
      kind: 'landed',
      state: 'approved',
      after: relationshipReadMark(),
    });

    expect(answerFor(mine, 'other')).toBeUndefined();
    expect(overridesFor(store, 'other').byActor).toEqual({});
    expect(followerStanding(store, 'other', 'ada', mine)).toEqual({
      edge: undefined,
      unconfirmed: false,
    });
    // The store is replaced, not merged, when the next answer arrives for the new account.
    const theirs = await answer('other', ['ada']);
    expect(retireSettled(store, 'other', theirs)).toEqual(noOverrides('other'));
    // And a write answered after the switch, for the old account, is discarded.
    const fresh = noOverrides('other');
    expect(
      withOverride(fresh, 'me', 'ada', { kind: 'unconfirmed', after: relationshipReadMark() }),
    ).toBe(fresh);
  });
});
