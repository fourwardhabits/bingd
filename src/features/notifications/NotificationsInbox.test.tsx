import { act, fireEvent, waitFor, within } from '@testing-library/react-native';
import { Alert, StyleSheet, useWindowDimensions, View, type ViewStyle } from 'react-native';

import {
  clearFollowerOverrides,
  followerWritesInFlight,
} from '@/features/notifications/follower-override-session';
import { FollowControl } from '@/features/profile/FollowControl';
import { useRelationships } from '@/features/profile/use-social';

import { renderWithProviders } from '@/test-utils/render';
import { theme } from '@/ui/tokens';
import { HONEY } from '@/ui/tokens/wine';

// Not colocated with the screen: everything under app/ is pulled into the bundle by
// expo-router's require.context, which has no exclusion for test files. See
// app-directory.test.ts.
import NotificationsScreen, { NOTIFICATIONS_HEADER } from '../../../app/settings/notifications';

/**
 * **The inbox the founder saw on Android, and the three things wrong with it.**
 *
 * All three were spacing rather than behaviour, and all three came from the same
 * habit: a control sized for a screen used inside a list row.
 *
 *   - "Mark all read" was a `Button`, whose 48pt minimum set the height of a strip
 *     holding one line of footnote type.
 *   - "Follow back" was a full-size `secondary` Button in a container with **no**
 *     horizontal padding, so it sat flush against the screen edge under an avatar
 *     indented by a gutter — the misalignment is what read as "detached".
 *   - The timestamp was an absolute date, which makes the reader do the subtraction.
 */

/**
 * The window, so the follower control's placement can be asserted at a phone width and a
 * text scale. 390pt at the default scale unless a test says otherwise.
 */
jest.mock('react-native/Libraries/Utilities/useWindowDimensions');
const mockWindow = (width: number, fontScale: number) =>
  (useWindowDimensions as unknown as jest.Mock).mockReturnValue({
    width,
    height: 844,
    scale: 3,
    fontScale,
  });

/** Every RPC the screen called, by name, so a test can say one was never sent. */
const mockRpcNames: string[] = [];

const mockNotifications: Record<string, unknown>[] = [];
/**
 * The `comments` rows the inbox reads to tell a reply from a remark (`useCommentShapes`):
 * `id`, `parent_id` and `author_id`, as `comments_read` lets this reader see them. A
 * comment absent here is one the reader can no longer see.
 */
const mockCommentTable: { id: string; parent_id: string | null; author_id: string }[] = [];

jest.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: (name: string, args: Record<string, unknown> = {}) => {
      mockRpcNames.push(name);
      const social = mockSocialRpc(name, args);
      if (social) return social;
      if (name === 'watchlist_social_post') return Promise.resolve({ data: '11111111-1111-4111-8111-111111111111', error: null });
      if (name === 'my_notifications') {
        return Promise.resolve({ data: mockNotifications, error: null });
      }
      return Promise.resolve({ data: null, error: null });
    },
    from: (table: string) => ({
      select: () => ({
        in: (_column: string, ids: string[]) =>
          Promise.resolve(
            table === 'comments'
              ? { data: mockCommentTable.filter((row) => ids.includes(row.id)), error: null }
              : { data: [], error: null },
          ),
      }),
    }),
  },
  startSessionRefresh: () => () => {},
}));

const mockPush = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush }),
  Stack: { Screen: () => null },
  useFocusEffect: () => {},
}));

/**
 * **The safe area, resolved in JS so the top inset is a number this test can read.**
 *
 * The real `SafeAreaView` is a native view that applies its edges on the other side of
 * the bridge, so under Jest it produces no padding at all and a gap made of padding
 * would be invisible to any assertion. This stand-in does in JavaScript exactly what
 * the native view does — pad each declared edge by that inset — and nothing else.
 *
 * 47 is the `top` the shared render helper already reports, which is roughly a modern
 * iPhone's status bar and about the size of the band the founder photographed.
 */
const mockInsets = { top: 47, bottom: 24, left: 0, right: 0 };

jest.mock('react-native-safe-area-context', () => {
  const { View: RNView } = jest.requireActual('react-native');
  return {
    SafeAreaProvider: ({ children }: { children: unknown }) => children,
    useSafeAreaInsets: () => mockInsets,
    SafeAreaView: ({
      children,
      edges = ['top', 'bottom', 'left', 'right'],
      style,
      ...rest
    }: {
      children: unknown;
      edges?: readonly string[];
      style?: unknown;
    }) => (
      <RNView
        {...rest}
        testID="screen-safe-area"
        style={[
          style,
          {
            paddingTop: edges.includes('top') ? mockInsets.top : 0,
            paddingBottom: edges.includes('bottom') ? mockInsets.bottom : 0,
            paddingLeft: edges.includes('left') ? mockInsets.left : 0,
            paddingRight: edges.includes('right') ? mockInsets.right : 0,
          },
        ]}
      >
        {children}
      </RNView>
    ),
  };
});

/** Who is signed in. A test may switch it to check nothing crosses from one account to the next. */
let mockViewerId = 'me';

jest.mock('@/features/auth', () => ({
  useCurrentProfile: () => ({
    id: mockViewerId,
    username: 'sai',
    display_name: 'Sai',
    avatar_path: null,
    avatarUri: null,
  }),
}));

/**
 * The reader's outgoing edges, as the server holds them: actor id → edge. Empty by default,
 * which is "no edge to anybody" — the state that offers Follow on a follower row.
 */
const mockRelationships = new Map<string, { following: string | null; blocked?: boolean }>();
/** The ids the screen actually asked about, most recent call last. */
const mockAskedAbout: string[][] = [];

/**
 * How the next `follow_state_with` call answers. A queue so a test can make exactly the
 * second read fail, or hold one open, and the default is the server's real answer.
 */
type ReadOutcome = 'answer' | 'fail' | 'hang';
const mockReadOutcomes: ReadOutcome[] = [];
/** Reads held open by `hang`, released by the test with the server's answer at that time. */
const mockHeldReads: (() => void)[] = [];
/** How the next `follow` call answers; the default commits an approved edge. */
type FollowOutcome =
  | { kind: 'ok'; state: 'approved' | 'pending' }
  | { kind: 'refused' }
  /** Committed on the server, and the reply never arrived. */
  | { kind: 'lost' }
  /** Never reached the server, and the client cannot tell this from `lost`. */
  | { kind: 'dropped' }
  /** Committed, and answered as a replay of an earlier attempt: no state in the body. */
  | { kind: 'replayed' }
  /** Held open until the test releases it; committed unless `reply` says it ends otherwise. */
  | { kind: 'hang'; reply?: 'dropped' | 'refused' };
const mockFollowOutcomes: FollowOutcome[] = [];
const mockHeldFollows: (() => void)[] = [];
/** Every social write the screen sent, in order: the double-tap and no-write assertions. */
const mockWrites: { name: string; args: Record<string, unknown> }[] = [];

/**
 * **`follow_state_with` answers for exactly the ids it was asked about**, one row each,
 * with `following: null` where there is no edge — which is the function's own contract
 * (`unnest(p_user_ids)` in 20260817000200).
 *
 * A mock that returned the map wholesale would satisfy a screen that never asked, and that
 * is precisely the defect independent review found: `invite_welcome` reached the follow
 * gate without reaching the list of actors whose state gets fetched, so the real screen
 * saw `undefined` and offered Follow to somebody already followed. A test has to be able
 * to fail that way or it is not testing it — and since an absent entry now reads as "not
 * asked yet" rather than "no edge", a screen that forgot to ask draws no offer at all.
 */
const mockAnswerRead = (ids: string[]) => ({
  data: ids.map((id) => ({
    user_id: id,
    following: mockRelationships.get(id)?.following ?? null,
    followed_by: null,
    blocked: mockRelationships.get(id)?.blocked ?? false,
  })),
  error: null,
});

const mockSocialRpc = (name: string, args: Record<string, unknown>) => {
  if (name === 'follow_state_with') {
    const ids = args.p_user_ids as string[];
    mockAskedAbout.push(ids);
    const outcome = mockReadOutcomes.shift() ?? 'answer';
    if (outcome === 'fail') {
      // No SQLSTATE at all: what `postgrest-js` reports for a dropped connection.
      return Promise.resolve({ data: null, error: { code: '', message: 'Network request failed' } });
    }
    if (outcome === 'hang') {
      return new Promise((resolve) => mockHeldReads.push(() => resolve(mockAnswerRead(ids))));
    }
    return Promise.resolve(mockAnswerRead(ids));
  }
  if (name === 'follow') {
    mockWrites.push({ name, args });
    const id = args.p_followee_id as string;
    const outcome = mockFollowOutcomes.shift() ?? { kind: 'ok', state: 'approved' };
    const commit = (state: 'approved' | 'pending') => {
      mockRelationships.set(id, { following: state });
      return { data: { status: 'ok', state }, error: null };
    };
    if (outcome.kind === 'refused') {
      return Promise.resolve({ data: null, error: { code: '53400', message: 'Too many follows' } });
    }
    if (outcome.kind === 'lost') {
      // Committed on the server, and the reply never arrived.
      commit('approved');
      return Promise.resolve({ data: null, error: { code: '', message: 'Network request failed' } });
    }
    if (outcome.kind === 'dropped') {
      return Promise.resolve({ data: null, error: { code: '', message: 'Network request failed' } });
    }
    if (outcome.kind === 'replayed') {
      commit('approved');
      return Promise.resolve({ data: { status: 'already_applied' }, error: null });
    }
    if (outcome.kind === 'hang') {
      return new Promise((resolve) =>
        mockHeldFollows.push(() =>
          resolve(
            outcome.reply === 'dropped'
              ? { data: null, error: { code: '', message: 'Network request failed' } }
              : outcome.reply === 'refused'
                ? { data: null, error: { code: '53400', message: 'Too many follows' } }
                : commit('approved'),
          ),
        ),
      );
    }
    return Promise.resolve(commit(outcome.state));
  }
  if (name === 'unfollow') {
    mockWrites.push({ name, args });
    mockRelationships.delete(args.p_followee_id as string);
    return Promise.resolve({ data: { status: 'ok' }, error: null });
  }
  if (name === 'respond_follow_request') {
    mockWrites.push({ name, args });
    return Promise.resolve({ data: { status: 'ok' }, error: null });
  }
  return null;
};

// The real `useSocialWrites` mints an operation id per intent and, after a follow, nudges
// push delivery and may offer the permission primer. None of that is what this file is
// about, and none of it has a native module under Jest.
jest.mock('expo-crypto', () => ({ randomUUID: () => 'operation-id' }));
jest.mock('@/features/notifications/push', () => ({ nudgePushDelivery: jest.fn() }));
jest.mock('@/features/notifications/push-permission', () => ({
  offerPushPermission: jest.fn(() => Promise.resolve()),
}));

const follow = (overrides: Record<string, unknown> = {}) => ({
  id: 'n1',
  kind: 'follow',
  type: 'follow',
  created_at: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString(),
  read_at: null,
  actor_id: 'them',
  actor_username: 'ada',
  actor_display_name: 'Ada',
  actor_avatar_path: null,
  media_item_id: null,
  media_title: null,
  media_kind: null,
  series_title: null,
  subject_type: 'profile',
  subject_id: 'them',
  ...overrides,
});

beforeEach(() => {
  mockNotifications.length = 0;
  mockCommentTable.length = 0;
  mockPush.mockClear();
  mockNotifications.push(follow());
  mockRelationships.clear();
  mockAskedAbout.length = 0;
  mockReadOutcomes.length = 0;
  mockHeldReads.length = 0;
  mockFollowOutcomes.length = 0;
  mockHeldFollows.length = 0;
  mockWrites.length = 0;
  mockRpcNames.length = 0;
  mockViewerId = 'me';
  mockWindow(390, 1);
  // Held for the signed-in session, past any one screen: each test is a fresh session.
  clearFollowerOverrides();
});

const open = async () => {
  const view = await renderWithProviders(<NotificationsScreen />);
  await waitFor(() => expect(view.getAllByText(/started following you/).length).toBeGreaterThan(0));
  return view;
};

/**
 * **Seeing them is what reads them**, as of 2026-08-23.
 *
 * The screen has had both behaviours: mark-on-open, then a reader-driven `Mark all
 * read`, and now this. Beta feedback was that pressing a button to say "yes, I looked"
 * is friction with nothing on the other side of it.
 *
 * The objection the middle version answered still holds and is still answered — the
 * marking happens *after* the rows are on screen, so the first paint is always the
 * unread one. What is gone is the requirement to press anything, and with it the
 * summary strip, which could never be reached once opening the screen cleared it.
 */
describe('reading is seeing', () => {
  it('paints the rows unread before it marks them', async () => {
    const view = await open();

    expect(view.getByLabelText(/^Unread\./)).toBeTruthy();
  });

  it('offers no control for something that needs no asking', async () => {
    const view = await open();

    expect(view.queryByLabelText('Mark all notifications read')).toBeNull();
    expect(view.queryByText(/unread$/)).toBeNull();
  });
});

/**
 * **Avatar, event, time and unread dot on one line of sight** (§65.2 #07, Preserve.md J),
 * and no total in the heading: the bell carries the signal, the inbox does not count.
 */
describe('the row geometry', () => {
  it('keeps the heading to its name, with no count', () => {
    expect(NOTIFICATIONS_HEADER.title).toBe('Notifications');
    expect(JSON.stringify(NOTIFICATIONS_HEADER)).not.toMatch(
      /"(?:title|headerTitle)":"[^"]*\d/,
    );
  });

  it('aligns pictures and the unread dot with the first line', async () => {
    const view = await open();
    const dot = StyleSheet.flatten(
      view.getByTestId('unread-dot', { includeHiddenElements: true }).props.style,
    ) as ViewStyle;
    const row = StyleSheet.flatten(
      dot &&
        view.getByTestId('unread-dot', { includeHiddenElements: true }).parent?.props?.style,
    ) as ViewStyle;
    if (HONEY) {
      expect(row.alignItems).toBe('flex-start');
      const { lineHeight, fontSize } = theme.typography.callout;
      expect(Number(dot.marginTop) + Number(dot.height) / 2).toBe(lineHeight / 2);
      const opts = { includeHiddenElements: true };
      const marks = view.getAllByTestId('notification-mark', opts);
      const copies = view.getAllByTestId('notification-copy', opts);
      expect(marks.length).toBe(copies.length);
      for (const mark of marks) {
        expect(StyleSheet.flatten(mark.props.style).marginTop).toBe(Math.round((lineHeight - fontSize) / 2));
      }
      for (const copy of copies) {
        expect(StyleSheet.flatten(copy.props.style).paddingTop ?? 0).toBe(0);
      }
    } else {
      // The minimal layout centres the whole row, which centres the dot with it.
      expect(row.alignItems).toBe('center');
      expect(dot.marginTop).toBeUndefined();
    }
  });
});

describe('a follow notification', () => {
  it('dates itself in relative terms', async () => {
    const view = await open();

    expect(view.getByText('2d ago')).toBeTruthy();
  });
});

/**
 * **"Started following you" keeps a control that says where the reader stands**
 * (founder, 2026-12-31).
 *
 * It used to offer Follow back and then vanish once the reader followed — asserted here,
 * until this change, as "withdraws Follow back once the reader already follows them". The
 * founder's screenshot was that bare row, read as the app having lost track. The incoming
 * notification cannot say whether the reader follows the actor; the reader's outgoing
 * edge from `follow_state_with` can, so the row now always states it.
 */
describe('the follower row’s control', () => {
  const rowLabel = /Ada started following you/;
  const followButton = (view: Awaited<ReturnType<typeof open>>) =>
    view.findByRole('button', { name: 'Follow' });
  const followWrites = () => mockWrites.filter((write) => write.name === 'follow');

  it('offers Follow, filled Maroon, once the read says there is no edge', async () => {
    const view = await open();

    const button = await followButton(view);
    expect(StyleSheet.flatten(button.props.style).backgroundColor).toBe(theme.semantic.action);
    expect(button.props.accessibilityHint).toBe('Follow Ada');
    // The old offer's wording is gone from this row.
    expect(view.queryByRole('button', { name: 'Follow back' })).toBeNull();
  });

  it('says Following, in the Maroon outline, when the reader already follows them', async () => {
    mockRelationships.set('them', { following: 'approved' });
    const view = await open();

    const button = await view.findByRole('button', { name: 'Following' });
    const style = StyleSheet.flatten(button.props.style);
    expect(style.borderColor).toBe(theme.semantic.action);
    expect(style.borderWidth).toBe(2);
    expect(style.backgroundColor).not.toBe(theme.semantic.action);
    expect(view.queryByRole('button', { name: 'Follow' })).toBeNull();
    // The notification itself stays, and so does the control.
    expect(view.getByText(/started following you/)).toBeTruthy();
  });

  it('says Requested while the reader’s request to a private account is pending', async () => {
    mockRelationships.set('them', { following: 'pending' });
    const view = await open();

    const button = await view.findByRole('button', { name: 'Requested' });
    expect(StyleSheet.flatten(button.props.style).borderColor).toBe(theme.semantic.action);
    expect(view.queryByRole('button', { name: 'Follow' })).toBeNull();
  });

  it('never flashes Follow before the read has answered', async () => {
    mockRelationships.set('them', { following: 'approved' });
    mockReadOutcomes.push('hang');
    const view = await open();

    expect(
      view.getByTestId('follower-status-checking', { includeHiddenElements: true }),
    ).toBeTruthy();
    expect(view.queryByRole('button', { name: 'Follow' })).toBeNull();
    expect(view.queryByRole('button', { name: 'Following' })).toBeNull();

    await act(async () => mockHeldReads.shift()?.());
    expect(await view.findByRole('button', { name: 'Following' })).toBeTruthy();
    expect(view.queryByTestId('follower-status-checking', { includeHiddenElements: true })).toBeNull();
  });

  it('turns Follow into Following in place, with one write and no navigation', async () => {
    const view = await open();

    await act(async () => fireEvent.press(await followButton(view)));

    expect(await view.findByRole('button', { name: 'Following' })).toBeTruthy();
    expect(followWrites()).toHaveLength(1);
    expect(followWrites()[0]?.args).toMatchObject({ p_followee_id: 'them' });
    expect(mockPush).not.toHaveBeenCalled();
    // Following is not a reason to call the row read: only seeing or opening it does that.
    expect(view.getByLabelText(/^Unread\. Ada started following you/)).toBeTruthy();
    expect(mockRpcNames).not.toContain('read_inbox_rows');
  });

  it('turns Follow into Requested when the account is private', async () => {
    mockFollowOutcomes.push({ kind: 'ok', state: 'pending' });
    const view = await open();

    await act(async () => fireEvent.press(await followButton(view)));

    expect(await view.findByRole('button', { name: 'Requested' })).toBeTruthy();
    expect(view.queryByRole('button', { name: 'Following' })).toBeNull();
  });

  it('refuses a second tap while the first follow is saving', async () => {
    mockFollowOutcomes.push({ kind: 'hang' });
    const view = await open();
    const button = await followButton(view);

    await act(async () => {
      fireEvent.press(button);
      fireEvent.press(button);
    });
    expect(followWrites()).toHaveLength(1);
    const saving = view.getByRole('button', { name: 'Follow' });
    expect(saving.props.accessibilityState).toMatchObject({ disabled: true, busy: true });
    fireEvent.press(saving);
    expect(followWrites()).toHaveLength(1);

    await act(async () => mockHeldFollows.shift()?.());
    expect(await view.findByRole('button', { name: 'Following' })).toBeTruthy();
    expect(followWrites()).toHaveLength(1);
  });

  it('keeps Following when every read after a successful follow fails', async () => {
    const view = await open();
    const button = await followButton(view);
    // Each read after the write — the reconcile inside the write and the screen's own.
    mockReadOutcomes.push('fail', 'fail', 'fail', 'fail');

    await act(async () => fireEvent.press(button));

    expect(await view.findByRole('button', { name: 'Following' })).toBeTruthy();
    expect(view.queryByRole('button', { name: 'Follow' })).toBeNull();
    expect(view.queryByRole('button', { name: 'Retry' })).toBeNull();
  });

  it('says so when a follow is refused, and offers Follow again only afterwards', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    mockFollowOutcomes.push({ kind: 'refused' });
    const view = await open();

    await act(async () => fireEvent.press(await followButton(view)));

    await waitFor(() => expect(alert).toHaveBeenCalledWith('Could not follow', expect.any(String)));
    const again = await followButton(view);
    await waitFor(() => expect(again.props.accessibilityState?.disabled).toBe(false));
    expect(view.queryByRole('button', { name: 'Following' })).toBeNull();
    alert.mockRestore();
  });

  it('reconciles a follow whose reply was lost, and does not call it a failure', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    mockFollowOutcomes.push({ kind: 'lost' });
    const view = await open();

    await act(async () => fireEvent.press(await followButton(view)));

    // The write committed; the read after it is what the row draws.
    expect(await view.findByRole('button', { name: 'Following' })).toBeTruthy();
    expect(alert).not.toHaveBeenCalled();
    alert.mockRestore();
  });

  /**
   * **A follow whose outcome is unknown is neither offered again nor claimed** (2026-12-31
   * review). The four cases the review reproduced, through the real hooks and a real query
   * client: TanStack keeps the last good answer through a failed refetch, and that answer
   * predates the write, so only a read sent after it may settle the row.
   */
  describe('when the outcome of a follow is not known', () => {
    const unconfirmedCaption = (view: Awaited<ReturnType<typeof open>>) =>
      view.queryByTestId('follower-unconfirmed');

    it('stays unconfirmed when the reply is lost and the read after it fails too', async () => {
      const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
      mockFollowOutcomes.push({ kind: 'lost' });
      const view = await open();
      const button = await followButton(view);
      // The reconcile inside the write, and the screen's own read after it.
      mockReadOutcomes.push('fail', 'fail');

      await act(async () => fireEvent.press(button));

      const retry = await view.findByRole('button', { name: 'Retry' });
      expect(retry.props.accessibilityHint).toBe('Checks whether your follow of Ada went through');
      expect(unconfirmedCaption(view)).toHaveTextContent('Couldn’t confirm your follow');
      expect(view.getByLabelText(/Ada started following you\. Couldn’t confirm your follow$/)).toBeTruthy();
      // Neither outcome is claimed, and no second write can be started.
      expect(view.queryByRole('button', { name: 'Follow' })).toBeNull();
      expect(view.queryByRole('button', { name: 'Following' })).toBeNull();
      expect(alert).not.toHaveBeenCalled();
      // Ada's row still has an older answer, so this is not a failed batch.
      expect(view.queryByTestId('follow-status-notice')).toBeNull();

      const reads = mockAskedAbout.length;
      await act(async () => fireEvent.press(retry));

      // Retry is a read, and the read is what settles it: the write had landed.
      expect(await view.findByRole('button', { name: 'Following' })).toBeTruthy();
      expect(mockAskedAbout.length).toBe(reads + 1);
      expect(followWrites()).toHaveLength(1);
      expect(unconfirmedCaption(view)).toBeNull();
      expect(alert).not.toHaveBeenCalled();
      alert.mockRestore();
    });

    it('offers Follow again only once a fresh read shows the follow did not land', async () => {
      mockFollowOutcomes.push({ kind: 'dropped' });
      const view = await open();
      const button = await followButton(view);
      mockReadOutcomes.push('fail', 'fail');

      await act(async () => fireEvent.press(button));
      const retry = await view.findByRole('button', { name: 'Retry' });
      expect(view.queryByRole('button', { name: 'Follow' })).toBeNull();

      await act(async () => fireEvent.press(retry));

      const again = await followButton(view);
      await waitFor(() => expect(again.props.accessibilityState?.disabled).toBe(false));
      expect(unconfirmedCaption(view)).toBeNull();
      expect(followWrites()).toHaveLength(1);
    });

    it('says Could not follow once the read after a lost reply proves nothing landed', async () => {
      const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
      mockFollowOutcomes.push({ kind: 'dropped' });
      const view = await open();

      await act(async () => fireEvent.press(await followButton(view)));

      await waitFor(() => expect(alert).toHaveBeenCalledWith('Could not follow', expect.any(String)));
      const again = await followButton(view);
      await waitFor(() => expect(again.props.accessibilityState?.disabled).toBe(false));
      expect(view.queryByRole('button', { name: 'Retry' })).toBeNull();
      alert.mockRestore();
    });

    it('does not trust a replayed follow that names no state until a read says which', async () => {
      mockFollowOutcomes.push({ kind: 'replayed' });
      const view = await open();
      const button = await followButton(view);
      mockReadOutcomes.push('fail', 'fail');

      await act(async () => fireEvent.press(button));

      // Still drawn as Follow before this review: an `already_applied` with no state.
      const retry = await view.findByRole('button', { name: 'Retry' });
      expect(view.queryByRole('button', { name: 'Follow' })).toBeNull();
      expect(view.queryByRole('button', { name: 'Following' })).toBeNull();

      await act(async () => fireEvent.press(retry));
      expect(await view.findByRole('button', { name: 'Following' })).toBeTruthy();
      expect(followWrites()).toHaveLength(1);
    });

    it('settles a replayed follow straight away when the read after it answers', async () => {
      mockFollowOutcomes.push({ kind: 'replayed' });
      const view = await open();

      await act(async () => fireEvent.press(await followButton(view)));

      expect(await view.findByRole('button', { name: 'Following' })).toBeTruthy();
      expect(view.queryByRole('button', { name: 'Retry' })).toBeNull();
    });

    /**
     * **Closing the inbox is not an answer** (2026-12-31 review, GPT §2). The relationship
     * cache outlives the screen, so a reopened inbox draws the read from before the write —
     * no edge — and an override kept only by the screen would be gone with it, offering
     * Follow again over a follow that may have landed.
     *
     * The client here keeps reads the way the app's does (`createQueryClient`: a minute
     * fresh, five minutes kept), rather than the test default of dropping them on unmount,
     * which would hide exactly this.
     */
    describe('across closing and reopening the inbox', () => {
      const Inbox = ({ shown }: { shown: boolean }) => (shown ? <NotificationsScreen /> : null);
      const openReopenable = async () => {
        const view = await renderWithProviders(<Inbox shown={false} />);
        view.client.setDefaultOptions({ queries: { retry: false, staleTime: 60_000 } });
        await view.rerender(<Inbox shown />);
        await waitFor(() => expect(view.getAllByText(/started following you/).length).toBeGreaterThan(0));
        const close = () => view.rerender(<Inbox shown={false} />);
        const reopen = async () => {
          await view.rerender(<Inbox shown />);
          await waitFor(() => expect(view.getAllByText(/started following you/).length).toBeGreaterThan(0));
        };
        return { view, close, reopen };
      };

      it('keeps an unconfirmed follow, and its read-only Retry, after the inbox is reopened', async () => {
        const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
        mockFollowOutcomes.push({ kind: 'lost' });
        const { view, close, reopen } = await openReopenable();
        const button = await followButton(view);
        mockReadOutcomes.push('fail', 'fail');
        await act(async () => fireEvent.press(button));
        await view.findByRole('button', { name: 'Retry' });

        await close();
        expect(view.queryByText(/started following you/)).toBeNull();
        // Whatever the reopened screen reads first fails too, if it reads at all.
        mockReadOutcomes.push('fail');
        await reopen();

        // The cached answer predates the write; it is not allowed to offer Follow again — not
        // on the first frame, nor once the reopened screen's own read, if any, has failed.
        expect(view.queryByRole('button', { name: 'Follow' })).toBeNull();
        await waitFor(() =>
          expect(view.getByRole('button', { name: 'Retry' }).props.accessibilityHint).toBe(
            'Checks whether your follow of Ada went through',
          ),
        );
        const retry = view.getByRole('button', { name: 'Retry' });
        expect(unconfirmedCaption(view)).toHaveTextContent('Couldn’t confirm your follow');
        expect(view.queryByRole('button', { name: 'Follow' })).toBeNull();
        expect(view.queryByRole('button', { name: 'Following' })).toBeNull();
        expect(followWrites()).toHaveLength(1);

        mockReadOutcomes.length = 0;
        const reads = mockAskedAbout.length;
        await act(async () => fireEvent.press(retry));

        // Still a read and never a write, and the read sent after the write settles it.
        expect(await view.findByRole('button', { name: 'Following' })).toBeTruthy();
        expect(mockAskedAbout.length).toBe(reads + 1);
        expect(followWrites()).toHaveLength(1);
        expect(unconfirmedCaption(view)).toBeNull();

        // Settled for good: the next reopening draws the answer, with nothing held over.
        await close();
        await reopen();
        expect(await view.findByRole('button', { name: 'Following' })).toBeTruthy();
        expect(unconfirmedCaption(view)).toBeNull();
        expect(followWrites()).toHaveLength(1);
        expect(alert).not.toHaveBeenCalled();
        alert.mockRestore();
        view.client.clear();
      });

      /**
       * GPT, follow-up review: the write was held only by the screen that sent it, and the
       * override only exists once the write is answered — so in between, a reopened inbox
       * drew the cached read from before the write and offered Follow, and a second write.
       */
      it('holds a follow still on its way after the inbox is reopened, with no second write', async () => {
        mockFollowOutcomes.push({ kind: 'hang' });
        const { view, close, reopen } = await openReopenable();
        await act(async () => fireEvent.press(await followButton(view)));
        expect(followWrites()).toHaveLength(1);
        expect(mockHeldFollows).toHaveLength(1);

        await close();
        await reopen();

        const saving = view.getByRole('button', { name: 'Follow' });
        expect(saving.props.accessibilityState).toMatchObject({ disabled: true, busy: true });
        await act(async () => fireEvent.press(saving));
        expect(followWrites()).toHaveLength(1);

        // Answered after the screen that sent it has gone: the reopened one draws it.
        await act(async () => mockHeldFollows.shift()?.());
        expect(await view.findByRole('button', { name: 'Following' })).toBeTruthy();
        expect(view.queryByRole('button', { name: 'Follow' })).toBeNull();
        expect(followWrites()).toHaveLength(1);
        view.client.clear();
      });
    });
  });

  /**
   * **One notice for a failed batch, not a Retry on every row** (2026-12-31 review,
   * screenshot 13). Rows with an answer keep it; rows without one draw no control.
   */
  describe('when the relationship read fails', () => {
    const others = () =>
      mockNotifications.push(
        follow({ id: 'n2', actor_id: 'grace', actor_username: 'grace', actor_display_name: 'Grace' }),
        follow({ id: 'n3', actor_id: 'mo', actor_username: 'mo', actor_display_name: 'Mo' }),
      );

    it('shows one notice above the list, and its Retry reads exactly once', async () => {
      others();
      mockReadOutcomes.push('fail');
      const view = await open();

      const notice = await view.findByTestId('follow-status-notice');
      expect(notice).toHaveTextContent('Couldn’t load follow status. Retry');
      expect(notice.props.accessibilityLabel).toBe('Couldn’t load follow status. Retry');
      expect(view.getAllByTestId('follow-status-notice')).toHaveLength(1);
      // No row carries a Retry of its own, or an offer drawn from no answer.
      expect(view.queryByRole('button', { name: 'Retry' })).toBeNull();
      expect(view.queryByRole('button', { name: 'Follow' })).toBeNull();
      // Above the rows it is about.
      type Node = typeof notice;
      const all: Node[] = [];
      const walk = (node: Node) => {
        all.push(node);
        for (const child of node.children) if (typeof child !== 'string') walk(child);
      };
      walk(view.root!);
      expect(all.indexOf(notice)).toBeGreaterThanOrEqual(0);
      expect(all.indexOf(notice)).toBeLessThan(all.indexOf(view.getAllByTestId('notification-entry')[0]!));

      const reads = mockAskedAbout.length;
      mockReadOutcomes.push('hang');
      await act(async () => {
        fireEvent.press(notice);
        fireEvent.press(notice);
      });
      expect(mockAskedAbout.length).toBe(reads + 1);
      expect(view.getByTestId('follow-status-notice').props.accessibilityState).toMatchObject({
        disabled: true,
      });

      await act(async () => mockHeldReads.shift()?.());
      expect(await view.findAllByRole('button', { name: 'Follow' })).toHaveLength(3);
      expect(view.queryByTestId('follow-status-notice')).toBeNull();
      expect(mockAskedAbout.length).toBe(reads + 1);
      expect(mockWrites).toHaveLength(0);
    });

    it('keeps confirmed states drawn when only a newly arrived row has no answer', async () => {
      mockRelationships.set('them', { following: 'approved' });
      const view = await open();
      expect(await view.findByRole('button', { name: 'Following' })).toBeTruthy();

      mockNotifications.push(
        follow({ id: 'n2', actor_id: 'grace', actor_username: 'grace', actor_display_name: 'Grace' }),
      );
      mockReadOutcomes.push('fail');
      await act(async () => view.client.invalidateQueries({ queryKey: ['notifications'] }));

      expect(await view.findByTestId('follow-status-notice')).toBeTruthy();
      expect(view.getByText(/Grace/)).toBeTruthy();
      expect(view.getByRole('button', { name: 'Following' })).toBeTruthy();
      expect(view.queryByRole('button', { name: 'Follow' })).toBeNull();
      expect(view.queryByRole('button', { name: 'Retry' })).toBeNull();

      await act(async () => fireEvent.press(view.getByTestId('follow-status-notice')));
      expect(await followButton(view)).toBeTruthy();
      expect(view.getByRole('button', { name: 'Following' })).toBeTruthy();
    });

    it('lets an unconfirmed follow share the notice’s Retry rather than add its own', async () => {
      others();
      mockFollowOutcomes.push({ kind: 'lost' });
      const view = await open();
      const [ada] = await view.findAllByRole('button', { name: 'Follow' });
      mockReadOutcomes.push('fail', 'fail');
      await act(async () => fireEvent.press(ada!));
      await view.findByRole('button', { name: 'Retry' });

      // A newly arrived row with no answer turns it into a failed batch.
      mockNotifications.push(
        follow({ id: 'n4', actor_id: 'zed', actor_username: 'zed', actor_display_name: 'Zed' }),
      );
      mockReadOutcomes.push('fail');
      await act(async () => view.client.invalidateQueries({ queryKey: ['notifications'] }));

      expect(await view.findByTestId('follow-status-notice')).toBeTruthy();
      expect(view.queryByRole('button', { name: 'Retry' })).toBeNull();
      expect(view.getByTestId('follower-unconfirmed')).toBeTruthy();

      await act(async () => fireEvent.press(view.getByTestId('follow-status-notice')));
      await waitFor(() => expect(view.getAllByRole('button', { name: 'Following' })).toHaveLength(1));
      expect(view.queryByTestId('follower-unconfirmed')).toBeNull();
      expect(followWrites()).toHaveLength(1);
    });
  });

  /**
   * **Nothing crosses from one account to the next** (2026-12-31 review). The same people
   * can follow both accounts; one account's answers and just-landed follows are not the
   * other's, as a placeholder or as an override.
   */
  it('keeps one account’s follows and answers away from the next, for the same people', async () => {
    const view = await open();
    await act(async () => fireEvent.press(await followButton(view)));
    expect(await view.findByRole('button', { name: 'Following' })).toBeTruthy();

    // Another account, which the same person follows and which does not follow them.
    mockViewerId = 'other';
    mockRelationships.clear();
    mockReadOutcomes.push('hang');
    await view.rerender(<NotificationsScreen />);
    await waitFor(() => expect(mockHeldReads.length).toBe(1));

    expect(view.getByText(/Ada started following you/)).toBeTruthy();
    expect(view.queryByRole('button', { name: 'Following' })).toBeNull();
    expect(view.queryByRole('button', { name: 'Follow' })).toBeNull();
    expect(view.getByTestId('follower-status-checking', { includeHiddenElements: true })).toBeTruthy();

    await act(async () => mockHeldReads.shift()?.());
    expect(await followButton(view)).toBeTruthy();
    expect(view.queryByRole('button', { name: 'Following' })).toBeNull();
  });

  /**
   * GPT, follow-up review: a write answered after the account changed used to create the
   * session store for its own, old account when none was held yet. The next account's
   * overrides were then discarded as another viewer's, and its unconfirmed follow offered
   * Follow again.
   */
  it('keeps a late answer for the previous account from taking the next account’s store', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    mockFollowOutcomes.push({ kind: 'hang' });
    const view = await open();
    await act(async () => fireEvent.press(await followButton(view)));
    expect(mockHeldFollows).toHaveLength(1);

    mockViewerId = 'other';
    await view.rerender(<NotificationsScreen />);
    await followButton(view);

    // The first account's follow is answered now, and every read after it fails, so the
    // next account's answer stays as it was.
    mockReadOutcomes.push('fail', 'fail', 'fail', 'fail');
    await act(async () => mockHeldFollows.shift()?.());
    const offer = await followButton(view);
    await waitFor(() => expect(offer.props.accessibilityState?.disabled).toBe(false));

    // This account's own follow, whose reply is lost and whose reads fail.
    mockFollowOutcomes.push({ kind: 'lost' });
    mockReadOutcomes.length = 0;
    mockReadOutcomes.push('fail', 'fail', 'fail', 'fail');
    await act(async () => fireEvent.press(offer));
    expect(followWrites()).toHaveLength(2);

    expect(await view.findByRole('button', { name: 'Retry' })).toBeTruthy();
    expect(view.queryByRole('button', { name: 'Follow' })).toBeNull();
    expect(followWrites()).toHaveLength(2);
    expect(followWrites()[1]?.args).toMatchObject({ p_followee_id: 'them' });
    alert.mockRestore();
  });

  /**
   * **A follow answered after a sign-out says and reads nothing** (2026-12-31 review). The
   * inbox that sent it has gone, but its queries' `refetch` has not: TanStack rebuilds a
   * cleared query from the observer's own options, so a read sent by the old handler went
   * out as the account now signed in and was cached under the previous account's key — and a
   * lost reply's read then "settled" with the next account's edges and alerted it.
   *
   * The app's cache lifetimes (`createQueryClient`), so a rebuilt query would still be found.
   */
  it.each([
    ['confirmed', undefined],
    ['lost', 'dropped'],
    ['refused', 'refused'],
  ] as const)('ignores a %s reply that arrives after a sign-out and another sign-in', async (_, reply) => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const Inbox = ({ shown }: { shown: boolean }) => (shown ? <NotificationsScreen /> : null);
    const view = await renderWithProviders(<Inbox shown={false} />);
    view.client.setDefaultOptions({ queries: { retry: false, staleTime: 60_000, gcTime: 300_000 } });
    const shownRows = () =>
      waitFor(() => expect(view.getAllByText(/started following you/).length).toBeGreaterThan(0));
    await view.rerender(<Inbox shown />);
    await shownRows();

    // Account A follows, and the reply is held.
    mockFollowOutcomes.push({ kind: 'hang', reply });
    await act(async () => fireEvent.press(await followButton(view)));
    expect(mockHeldFollows).toHaveLength(1);

    // A signs out, as `session.tsx` does it, and the inbox goes with the session.
    await view.rerender(<Inbox shown={false} />);
    view.client.clear();
    clearFollowerOverrides();

    // B signs in: the same person follows B, and the server now answers as B.
    mockViewerId = 'other';
    mockNotifications.length = 0;
    mockNotifications.push(follow({ id: 'other-n1' }));
    await view.rerender(<Inbox shown />);
    await shownRows();
    await followButton(view);

    // A's reply arrives now.
    await act(async () => mockHeldFollows.shift()?.());
    await waitFor(() => expect(followerWritesInFlight().size).toBe(0));

    // Nothing of B's was cached under A's keys, and A's outcome was never said to B.
    const cache = view.client.getQueryCache();
    expect(cache.findAll({ queryKey: ['notifications', 'me'] })).toHaveLength(0);
    expect(cache.findAll({ queryKey: ['relationships', 'me'] })).toHaveLength(0);
    expect(alert).not.toHaveBeenCalled();
    // B's own inbox is untouched, with its own Follow free to press.
    expect(cache.findAll({ queryKey: ['relationships', 'other'] }).length).toBeGreaterThan(0);
    const offer = await followButton(view);
    await waitFor(() => expect(offer.props.accessibilityState?.disabled).toBe(false));
    expect(followWrites()).toHaveLength(1);
    alert.mockRestore();
    view.client.clear();
  });

  it('opens the profile from Following and Requested, and writes nothing', async () => {
    mockRelationships.set('them', { following: 'approved' });
    mockRelationships.set('grace', { following: 'pending' });
    mockNotifications.push(
      follow({ id: 'n2', actor_id: 'grace', actor_username: 'grace', actor_display_name: 'Grace' }),
    );
    const view = await open();

    const following = await view.findByRole('button', { name: 'Following' });
    expect(following.props.accessibilityHint).toBe('Opens their profile');
    await act(async () => fireEvent.press(following));
    expect(mockPush).toHaveBeenLastCalledWith('/u/ada');

    await act(async () => fireEvent.press(view.getByRole('button', { name: 'Requested' })));
    expect(mockPush).toHaveBeenLastCalledWith('/u/grace');
    expect(mockWrites).toHaveLength(0);
  });

  it('keeps the row and the control as two targets', async () => {
    const view = await open();
    await followButton(view);

    const row = view.getByLabelText(rowLabel);
    expect(within(row).queryByRole('button', { name: 'Follow' })).toBeNull();
    await act(async () => fireEvent.press(row));
    expect(mockPush).toHaveBeenCalledWith('/u/ada');
    expect(mockWrites).toHaveLength(0);

    mockPush.mockClear();
    await act(async () => fireEvent.press(view.getByRole('button', { name: 'Follow' })));
    await view.findByRole('button', { name: 'Following' });
    expect(mockPush).not.toHaveBeenCalled();
  });

  /**
   * The read the screen is waiting on after one follow is an uncertain moment for every
   * other row: an offer pressed then could be pressed against a stale answer. The settled
   * rows stay drawn and stay pressable — they only open a profile.
   */
  it('keeps settled rows visible, and holds other offers, while a read is in flight', async () => {
    mockRelationships.set('them', { following: 'approved' });
    mockNotifications.push(
      follow({ id: 'n2', actor_id: 'grace', actor_username: 'grace', actor_display_name: 'Grace' }),
      follow({ id: 'n3', actor_id: 'mo', actor_username: 'mo', actor_display_name: 'Mo' }),
    );
    const view = await open();
    const offers = await view.findAllByRole('button', { name: 'Follow' });
    expect(offers).toHaveLength(2);
    // The reconcile read inside the write is held; every read after it answers.
    mockReadOutcomes.push('hang');

    await act(async () => fireEvent.press(offers[0]!));

    // The write has answered and its reconcile read is held open. Ada's settled row stays
    // drawn and pressable; Grace's offer is held as saving and Mo's as checking.
    await waitFor(() => expect(mockHeldReads.length).toBeGreaterThan(0));
    const settled = view.getByRole('button', { name: 'Following' });
    expect(settled.props.accessibilityState?.disabled).toBe(false);
    const [grace, mo] = view.getAllByRole('button', { name: 'Follow' });
    expect(grace?.props.accessibilityState).toMatchObject({ disabled: true, busy: true });
    expect(grace?.props.accessibilityHint).toBe('Saving your follow');
    expect(mo?.props.accessibilityState?.disabled).toBe(true);
    // The shared write lock speaks first while Grace's follow is still being reconciled.
    expect(mo?.props.accessibilityHint).toBe('One at a time');
    fireEvent.press(mo!);
    expect(followWrites()).toHaveLength(1);

    await act(async () => {
      while (mockHeldReads.length) mockHeldReads.shift()?.();
    });
    await waitFor(() =>
      expect(view.getAllByRole('button', { name: 'Following' })).toHaveLength(2),
    );
    await waitFor(() =>
      expect(view.getByRole('button', { name: 'Follow' }).props.accessibilityState?.disabled).toBe(
        false,
      ),
    );
  });

  it('draws nothing for the reader, a missing actor, a gone account or a block', async () => {
    mockNotifications.length = 0;
    mockNotifications.push(
      follow({ id: 's1', actor_id: 'me', actor_username: 'sai', actor_display_name: 'Sai' }),
      follow({ id: 's2', actor_id: null }),
      follow({ id: 's3', actor_id: 'gone', actor_username: null, actor_display_name: 'Gone' }),
      follow({ id: 's4', actor_id: 'blocked', actor_username: 'blk', actor_display_name: 'Blk' }),
    );
    mockRelationships.set('blocked', { following: null, blocked: true });
    const view = await renderWithProviders(<NotificationsScreen />);

    // The actorless row never reaches the screen at all — the reader drops a follow with
    // nobody behind it — so three are drawn; `followerActionFor` answers it directly below.
    await waitFor(() => expect(view.getAllByText(/started following you/).length).toBe(3));
    await waitFor(() => expect(mockAskedAbout.length).toBeGreaterThan(0));
    for (const name of ['Follow', 'Following', 'Requested', 'Retry', 'Follow back']) {
      expect(view.queryByRole('button', { name })).toBeNull();
    }
    expect(view.queryByTestId('follower-status-checking', { includeHiddenElements: true })).toBeNull();
  });

  describe('where it sits', () => {
    const textInset = theme.layout.gutter + theme.layout.avatar.sm + theme.space[3];

    it('sits beside the sentence at an ordinary phone width', async () => {
      mockWindow(390, 1);
      const view = await open();
      await followButton(view);

      expect(view.getByTestId('follower-action-beside')).toBeTruthy();
      expect(view.queryByTestId('follower-action-below')).toBeNull();
      // Centred on the whole text block, sentence and time together.
      const wrapper = view.getByTestId('follower-action-beside').parent;
      expect(StyleSheet.flatten(wrapper?.props.style)).toMatchObject({
        flexDirection: 'row',
        alignItems: 'center',
      });
    });

    it('moves under the sentence, at its leading edge, on a narrow phone', async () => {
      mockWindow(320, 1);
      const view = await open();
      await followButton(view);

      const below = view.getByTestId('follower-action-below');
      expect(view.queryByTestId('follower-action-beside')).toBeNull();
      expect(StyleSheet.flatten(below.props.style).paddingLeft).toBe(textInset);
    });

    it('moves under the sentence at large text on an ordinary phone', async () => {
      mockWindow(390, 1.5);
      const view = await open();
      await followButton(view);

      expect(view.getByTestId('follower-action-below')).toBeTruthy();
    });

    /**
     * A long name beside the button would lose "started following you" to the two-line
     * clamp. The row measures its own sentence at the width it has beside the control and
     * moves the control under it when the sentence would be cut. The layouts are fired by
     * hand, as Jest has no layout engine: the heights are what a device would report.
     */
    /** The ruler is hidden from screen readers, which the default queries respect. */
    const hidden = { includeHiddenElements: true } as const;
    const measureSentence = async (
      view: Awaited<ReturnType<typeof open>>,
      clamped: number,
      full: number,
    ) => {
      const layout = (height: number) => ({
        nativeEvent: { layout: { x: 0, y: 0, width: 160, height } },
      });
      await fireEvent(view.getByTestId('follower-sentence-clamped', hidden), 'layout', layout(clamped));
      await fireEvent(view.getByTestId('follower-sentence-full', hidden), 'layout', layout(full));
    };

    it('moves under the sentence when a long name would be cut short beside it', async () => {
      mockWindow(390, 1);
      const view = await open();
      await followButton(view);
      const measure = view.getByTestId('follower-sentence-measure', hidden);
      // Invisible and silent: it is a ruler, not content.
      expect(measure.props.pointerEvents).toBe('none');
      expect(measure.props.importantForAccessibility).toBe('no-hide-descendants');
      expect(StyleSheet.flatten(measure.props.style)).toMatchObject({
        position: 'absolute',
        opacity: 0,
      });

      await measureSentence(view, 40, 60);

      expect(view.getByTestId('follower-action-below')).toBeTruthy();
      expect(view.queryByTestId('follower-action-beside')).toBeNull();
      // Not re-measured at the wider width below, so it cannot flip back.
      expect(view.queryByTestId('follower-sentence-measure', hidden)).toBeNull();
      expect(view.getByRole('button', { name: 'Follow' })).toBeTruthy();
      // And with the row to itself, the sentence is no longer held to two lines.
      expect(view.getByText(/^Ada started following you$/).props.numberOfLines).toBeUndefined();
    });

    /** The ruler holds words and nothing a keyboard or a finger can reach (2026-12-31 review). */
    it('keeps the ruler free of anything to focus or press', async () => {
      mockWindow(390, 1);
      const view = await open();
      await followButton(view);

      const measure = view.getByTestId('follower-sentence-measure', hidden);
      const nodes: (typeof measure)[] = [];
      const walk = (node: typeof measure) => {
        nodes.push(node);
        for (const child of node.children) if (typeof child !== 'string') walk(child);
      };
      walk(measure);
      expect(nodes.length).toBeGreaterThan(2);
      for (const node of nodes) {
        expect(node.props.accessibilityRole).toBeUndefined();
        expect(node.props.onPress ?? node.props.onClick ?? node.props.onResponderRelease).toBeUndefined();
        expect(node.props.focusable).not.toBe(true);
      }
    });

    /**
     * **Very long names at large text** (2026-12-31 review). Stacked, the sentence has the
     * row to itself and is not clamped, so "started following you" survives however many
     * lines the name takes; beside the control it keeps its two measured lines.
     */
    it.each([
      [390, 2],
      [320, 1.5],
      [430, 3],
    ])('keeps the whole sentence of a very long name at %ipt and %fx text', async (width, scale) => {
      mockWindow(width, scale);
      const longName = 'Maximiliana Alexandrovna Featherstonehaugh-Montgomery of Greater Wolverhampton';
      mockNotifications.length = 0;
      mockNotifications.push(follow({ actor_display_name: longName }));
      const view = await renderWithProviders(<NotificationsScreen />);
      await followButton(view);

      const sentence = view.getByText(new RegExp(`^${longName} started following you$`));
      expect(sentence.props.numberOfLines).toBeUndefined();
      expect(view.getByTestId('follower-action-below')).toBeTruthy();
      expect(view.queryByTestId('follower-sentence-measure', hidden)).toBeNull();
      // The spoken label carries all of it too.
      expect(view.getByLabelText(new RegExp(`${longName} started following you$`))).toBeTruthy();
    });

    it('keeps the two-line clamp, and its ruler, beside the control', async () => {
      mockWindow(390, 1);
      const view = await open();
      await followButton(view);

      expect(view.getByTestId('follower-action-beside')).toBeTruthy();
      // The default query skips the hidden ruler, so this is the sentence on screen.
      expect(view.getByText(/^Ada started following you$/).props.numberOfLines).toBe(2);
      expect(view.getByTestId('follower-sentence-measure', hidden)).toBeTruthy();
    });

    it('ignores a zero-width layout, as from a screen held under another', async () => {
      mockWindow(390, 1);
      const view = await open();
      await followButton(view);
      const zero = (height: number) => ({
        nativeEvent: { layout: { x: 0, y: 0, width: 0, height } },
      });
      await fireEvent(view.getByTestId('follower-sentence-clamped', hidden), 'layout', zero(40));
      await fireEvent(view.getByTestId('follower-sentence-full', hidden), 'layout', zero(400));

      expect(view.getByTestId('follower-action-beside')).toBeTruthy();
      expect(view.queryByTestId('follower-action-below')).toBeNull();
    });

    it('stays beside the sentence when the sentence fits its two lines', async () => {
      mockWindow(390, 1);
      const view = await open();
      await followButton(view);

      await measureSentence(view, 40, 40);

      expect(view.getByTestId('follower-action-beside')).toBeTruthy();
      expect(view.queryByTestId('follower-action-below')).toBeNull();
    });

    it('gives the button a full 44pt target inside its own box', async () => {
      mockWindow(390, 1);
      const view = await open();
      const button = await followButton(view);

      const box = StyleSheet.flatten(button.parent?.props.style);
      expect(box.minHeight).toBeGreaterThanOrEqual(theme.layout.minTapTarget);
      const visible = StyleSheet.flatten(button.props.style).minHeight as number;
      const slop = button.props.hitSlop as { top: number; bottom: number };
      expect(visible + slop.top + slop.bottom).toBeGreaterThanOrEqual(theme.layout.minTapTarget);
      // The slop stays inside the box, so Android cannot clip it and it cannot reach a
      // neighbouring row.
      expect(visible + slop.top + slop.bottom).toBeLessThanOrEqual(box.minHeight as number);
    });

    it('keeps one footprint for Follow, Following and Requested', async () => {
      mockWindow(390, 1);
      mockRelationships.set('grace', { following: 'approved' });
      mockRelationships.set('mo', { following: 'pending' });
      mockNotifications.push(
        follow({ id: 'n2', actor_id: 'grace', actor_username: 'grace', actor_display_name: 'Grace' }),
        follow({ id: 'n3', actor_id: 'mo', actor_username: 'mo', actor_display_name: 'Mo' }),
      );
      const view = await open();

      const widths = await Promise.all(
        ['Follow', 'Following', 'Requested'].map(async (name) => {
          const button = await view.findByRole('button', { name });
          return StyleSheet.flatten(button.parent?.props.style).width;
        }),
      );
      expect(new Set(widths).size).toBe(1);
    });
  });
});

/**
 * **Both directions between the profile and the inbox**, through the real hooks and one
 * cache. The profile's `FollowControl` stands in for the screen a row opens; both are
 * mounted at once, which is the stack as it is when the reader comes back.
 */
describe('the follower row and the profile it opens', () => {
  function ProfileStandIn() {
    const relationships = useRelationships(['them'], 'me');
    return (
      <View testID="profile-stand-in">
        <FollowControl
          userId="them"
          name="Ada"
          viewerId="me"
          relationship={relationships.data?.get('them')}
          isSelf={false}
          surface="profile"
        />
      </View>
    );
  }

  const both = async () => {
    const view = await renderWithProviders(
      <>
        <NotificationsScreen />
        <ProfileStandIn />
      </>,
    );
    await waitFor(() => expect(view.getByText(/started following you/)).toBeTruthy());
    return view;
  };
  const inboxEntry = (view: Awaited<ReturnType<typeof both>>) =>
    view.getAllByTestId('notification-entry')[0]!;
  const profile = (view: Awaited<ReturnType<typeof both>>) => view.getByTestId('profile-stand-in');

  it('shows Following on the row after a follow made on the profile', async () => {
    const view = await both();
    await waitFor(() =>
      expect(within(inboxEntry(view)).getByRole('button', { name: 'Follow' })).toBeTruthy(),
    );

    await act(async () =>
      fireEvent.press(within(profile(view)).getByRole('button', { name: 'Follow' })),
    );

    await waitFor(() =>
      expect(within(inboxEntry(view)).getByRole('button', { name: 'Following' })).toBeTruthy(),
    );
  });

  it('shows Follow on the row again after an unfollow confirmed on the profile', async () => {
    mockRelationships.set('them', { following: 'approved' });
    const alert = jest
      .spyOn(Alert, 'alert')
      .mockImplementation((_title, _message, buttons) =>
        buttons?.find((button) => button.style === 'destructive')?.onPress?.(),
      );
    const view = await both();
    await waitFor(() =>
      expect(within(inboxEntry(view)).getByRole('button', { name: 'Following' })).toBeTruthy(),
    );

    await act(async () =>
      fireEvent.press(within(profile(view)).getByRole('button', { name: 'Following' })),
    );

    expect(alert).toHaveBeenCalledWith('Unfollow Ada?', expect.any(String), expect.any(Array));
    await waitFor(() =>
      expect(within(inboxEntry(view)).getByRole('button', { name: 'Follow' })).toBeTruthy(),
    );
    alert.mockRestore();
  });

  /**
   * **The review's reproduction** (2026-12-31): follow on the row, unfollow on the profile,
   * then a new row changes the inbox's actor batch. The previous answer becomes the
   * placeholder — `dataUpdatedAt` zero — and the old timestamp check let the row's own
   * just-landed Following come back over an unfollow the server had already confirmed.
   */
  it('never brings an old Following back after an unfollow when the actor batch changes', async () => {
    const alert = jest
      .spyOn(Alert, 'alert')
      .mockImplementation((_title, _message, buttons) =>
        buttons?.find((button) => button.style === 'destructive')?.onPress?.(),
      );
    const view = await both();
    await act(async () =>
      fireEvent.press(await within(inboxEntry(view)).findByRole('button', { name: 'Follow' })),
    );
    await waitFor(() =>
      expect(within(profile(view)).getByRole('button', { name: 'Following' })).toBeTruthy(),
    );
    expect(within(inboxEntry(view)).getByRole('button', { name: 'Following' })).toBeTruthy();

    await act(async () =>
      fireEvent.press(within(profile(view)).getByRole('button', { name: 'Following' })),
    );
    await waitFor(() =>
      expect(within(inboxEntry(view)).getByRole('button', { name: 'Follow' })).toBeTruthy(),
    );

    // A new follower arrives; the new batch's read is held, so the old answer is the
    // placeholder for as long as the test looks.
    mockNotifications.push(
      follow({ id: 'n2', actor_id: 'grace', actor_username: 'grace', actor_display_name: 'Grace' }),
    );
    mockReadOutcomes.push('hang');
    await act(async () => view.client.invalidateQueries({ queryKey: ['notifications'] }));
    await waitFor(() => expect(view.getByText(/Grace started following you/)).toBeTruthy());
    await waitFor(() => expect(mockHeldReads.length).toBe(1));

    expect(within(inboxEntry(view)).queryByRole('button', { name: 'Following' })).toBeNull();
    expect(within(inboxEntry(view)).getByRole('button', { name: 'Follow' })).toBeTruthy();

    // And once the new batch answers, it says the same.
    await act(async () => mockHeldReads.shift()?.());
    expect(within(inboxEntry(view)).queryByRole('button', { name: 'Following' })).toBeNull();
    expect(within(inboxEntry(view)).getByRole('button', { name: 'Follow' })).toBeTruthy();
    alert.mockRestore();
  });

  it('shows Following on the profile after a follow made on the row', async () => {
    const view = await both();
    await waitFor(() =>
      expect(within(inboxEntry(view)).getByRole('button', { name: 'Follow' })).toBeTruthy(),
    );

    await act(async () =>
      fireEvent.press(within(inboxEntry(view)).getByRole('button', { name: 'Follow' })),
    );

    await waitFor(() =>
      expect(within(profile(view)).getByRole('button', { name: 'Following' })).toBeTruthy(),
    );
  });
});

describe('read is something the reader does', () => {
  it('is still drawn unread on the visit that reads it', async () => {
    const view = await open();

    // Still unread after the screen has rendered: only the control changes this.
    expect(view.getByLabelText(/^Unread./)).toBeTruthy();
  });
});

/**
 * The proactive rows (20261028000100). Both are actorless on the server, so neither may
 * be dropped for having no actor, and neither may draw a blank face.
 */
describe('proactive rows', () => {
  const proactiveRow = (overrides: Record<string, unknown>) =>
    follow({
      id: 'p1',
      actor_id: null,
      actor_username: null,
      actor_display_name: null,
      media_item_id: 'dune',
      media_title: 'Dune',
      media_kind: 'movie',
      subject_type: 'media_item',
      subject_id: 'dune',
      ...overrides,
    });

  it('names the friends in a cluster, counts the rest, and opens the conversation', async () => {
    mockNotifications.length = 0;
    mockNotifications.push(
      proactiveRow({
        id: '22222222-2222-4222-8222-222222222222',
        kind: 'watchlist_social',
        type: 'watchlist_social',
        cluster_count: 6,
        cluster_actors: [
          { username: 'ravi', display_name: 'Ravi', avatar_path: null },
          { username: 'eric', display_name: 'Eric', avatar_path: null },
          { username: 'mo', display_name: 'Mo', avatar_path: null },
        ],
      }),
    );
    const view = await renderWithProviders(<NotificationsScreen />);
    await waitFor(() => expect(view.getByText('Ravi, Eric and 4 others')).toBeTruthy());
    expect(view.getByText('Ask what they thought')).toBeTruthy();
    const label = /Ravi, Eric and 4 others watched Dune\. Ask what they thought/;
    expect(view.getByLabelText(label)).toBeTruthy();

    fireEvent.press(view.getByLabelText(label));
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/activity/11111111-1111-4111-8111-111111111111'));
  });

  it('draws a film opening with its date, read now', async () => {
    mockNotifications.length = 0;
    mockNotifications.push(
      proactiveRow({
        kind: 'theatrical_release',
        type: 'theatrical_release',
        payload: { opens_on: '2099-05-15' },
      }),
    );
    const view = await renderWithProviders(<NotificationsScreen />);
    await waitFor(() => expect(view.getByText(/opens Fri, May 15/)).toBeTruthy());
    expect(view.getByText('On your Watchlist')).toBeTruthy();
  });

  /**
   * 20261031000100. The season's own row: the show and the season spelled out, the US date
   * under it, and a tap that opens the season rather than the show.
   */
  const premiereRow = (payload: Record<string, unknown>, overrides: Record<string, unknown> = {}) =>
    proactiveRow({
      kind: 'season_premiere',
      type: 'season_premiere',
      media_item_id: 'severance-s3',
      media_title: 'Season 3',
      media_kind: 'season',
      series_title: 'Severance',
      subject_id: 'severance-s3',
      payload: { candidate_id: 'c1', region: 'US', ...payload },
      ...overrides,
    });

  it('draws a new season with the date it became available, and opens that season', async () => {
    mockNotifications.length = 0;
    mockNotifications.push(premiereRow({ available_on: '2026-05-15', season_number: 3 }));
    const view = await renderWithProviders(<NotificationsScreen />);
    await waitFor(() => expect(view.getByText('Severance, Season 3')).toBeTruthy());
    expect(view.getByText('Available in the US from May 15')).toBeTruthy();
    // Not claimed as saved: the reader may only have watched the season before.
    expect(view.queryByText('On your Watchlist')).toBeNull();
    const label = /Severance, Season 3\. Available in the US from May 15/;
    expect(view.getByLabelText(label)).toBeTruthy();

    fireEvent.press(view.getByLabelText(label));
    expect(mockPush).toHaveBeenCalledWith('/title/severance-s3');
  });

  it('names a season by its own title when the payload has no number', async () => {
    mockNotifications.length = 0;
    mockNotifications.push(
      premiereRow({ available_on: '2026-05-15' }, { media_title: 'The Final Chapter' }),
    );
    const view = await renderWithProviders(<NotificationsScreen />);
    await waitFor(() => expect(view.getByText('Severance, The Final Chapter')).toBeTruthy());
    expect(view.getByText('Available in the US from May 15')).toBeTruthy();
  });

  it('never draws a social row with nobody left in it, or a resurfacing row at all', async () => {
    mockNotifications.length = 0;
    mockNotifications.push(
      proactiveRow({
        id: 'gone',
        kind: 'watchlist_social',
        type: 'watchlist_social',
        cluster_count: 0,
        cluster_actors: [],
      }),
      proactiveRow({ id: 'hidden', kind: 'watchlist_resurface', type: 'watchlist_resurface' }),
    );
    const view = await renderWithProviders(<NotificationsScreen />);
    await waitFor(() => expect(view.getByText(HONEY ? 'All caught up' : 'Nothing yet')).toBeTruthy());
  });
});
/**
 * **The row a brand-new account opens Bingd to.**
 *
 * `redeem_invite` notified the inviter and, since `20260819000500`, created
 * the invitee's follow for them. The invitee was told nothing — so the person who had
 * never seen the app arrived to a follow they did not watch happen and an empty inbox.
 * `20260823000100` files the missing half; these assert how it reads.
 */
describe('the welcome an invitation writes back', () => {
  const welcome = (overrides: Record<string, unknown> = {}) =>
    follow({
      id: 'w1',
      kind: 'invite_welcome',
      type: 'invite_welcome',
      actor_username: 'ada',
      actor_display_name: 'Ada',
      ...overrides,
    });

  it('greets before it reports, and names the inviter', async () => {
    mockNotifications.length = 0;
    mockNotifications.push(welcome());
    const view = await renderWithProviders(<NotificationsScreen />);

    await waitFor(() => expect(view.getByText('Welcome to bingd. ')).toBeTruthy());
    expect(view.getByText('Ada')).toBeTruthy();
    expect(view.getByText(' invited you 🎉')).toBeTruthy();
  });

  /**
   * The emoji is drawn and not spoken. "Party popper" in the middle of the only
   * sentence naming the person who brought them helps nobody, and the celebration is
   * the part that survives being dropped.
   */
  it('spells the greeting out for a screen reader, without the emoji', async () => {
    mockNotifications.length = 0;
    mockNotifications.push(welcome());
    const view = await renderWithProviders(<NotificationsScreen />);

    await waitFor(() =>
      expect(view.getByLabelText(/Welcome to bingd\. Ada invited you/)).toBeTruthy(),
    );
    expect(view.queryByLabelText(/🎉/)).toBeNull();
  });

  it('paints as unread like any other row', async () => {
    mockNotifications.length = 0;
    mockNotifications.push(welcome());
    const view = await renderWithProviders(<NotificationsScreen />);

    await waitFor(() => expect(view.getByLabelText(/^Unread./)).toBeTruthy());
  });

  /**
   * "Follow back" is wrong on a welcome — it is the invitee's own edge that the row is
   * about, and there is nothing to return. In practice this control is rare, because the
   * redemption already made the follow; it appears if the reader later unfollows and
   * comes back to the row.
   */
  it('offers Follow rather than Follow back when there is no edge', async () => {
    mockNotifications.length = 0;
    mockNotifications.push(welcome());
    const view = await renderWithProviders(<NotificationsScreen />);

    await waitFor(() => expect(view.getByRole('button', { name: 'Follow' })).toBeTruthy());
    expect(view.queryByRole('button', { name: 'Follow back' })).toBeNull();
  });

  /**
   * The defect independent review found, as its cause rather than its symptom: the
   * screen has to *ask* about the inviter, or every answer downstream is "unknown"
   * and unknown reads as "no edge".
   */
  it('asks the server what the reader already owes the inviter', async () => {
    mockNotifications.length = 0;
    mockNotifications.push(welcome());
    const view = await renderWithProviders(<NotificationsScreen />);

    await waitFor(() => expect(view.getByText('Ada')).toBeTruthy());
    expect(mockAskedAbout.at(-1)).toContain('them');
  });

  /**
   * **It says Following rather than disappearing**, which is the 20260831000100
   * correction and the one that matters most on this row.
   *
   * `redeem_invite` creates the invitee's follow as part of acceptance, so the edge
   * exists before the welcome is ever drawn — which meant the old hide-once-followed
   * rule hid the control on essentially every welcome ever rendered. The row that
   * exists to introduce two accounts said nothing about whether they were connected.
   */
  it('says Following once the follow the redemption made is in place', async () => {
    mockNotifications.length = 0;
    mockNotifications.push(welcome());
    mockRelationships.set('them', { following: 'approved' });
    const view = await renderWithProviders(<NotificationsScreen />);

    await waitFor(() => expect(view.getByRole('button', { name: 'Following' })).toBeTruthy());
    // And never the offer, which would invite a follow that already exists.
    expect(view.queryByRole('button', { name: 'Follow' })).toBeNull();
  });

  /**
   * A private inviter leaves the invitee's follow *pending*, which is not the same as
   * not following and not the same as following. It keeps its own word, for
   * `FollowControl`'s reason: collapsing it into "Following" would tell somebody they
   * have access they have not been granted.
   */
  it('says Requested while a request to a private inviter is pending', async () => {
    mockNotifications.length = 0;
    mockNotifications.push(welcome());
    mockRelationships.set('them', { following: 'pending' });
    const view = await renderWithProviders(<NotificationsScreen />);

    await waitFor(() => expect(view.getByRole('button', { name: 'Requested' })).toBeTruthy());
    expect(view.queryByRole('button', { name: 'Follow' })).toBeNull();
  });

  /**
   * The settled state is a statement rather than an offer, so it does not invite the
   * tap that would undo the relationship. Ending one from an inbox row is a mis-tap
   * away from a follow nobody meant to lose; `FollowControl` on the profile is where
   * Unfollow and Withdraw live, and the row already opens it.
   */
  it('does not dress its settled state as something to press', async () => {
    mockNotifications.length = 0;
    mockNotifications.push(welcome());
    mockRelationships.set('them', { following: 'approved' });
    const view = await renderWithProviders(<NotificationsScreen />);

    const control = await waitFor(() => view.getByRole('button', { name: 'Following' }));
    // The hint is the row's own destination, not "Follow Ada" — which is what a
    // settled control must never promise.
    expect(control.props.accessibilityHint).toBe('Opens their profile');
  });
});

/**
 * **The inviter's half of the same acceptance** (20260831000100).
 *
 * It replaced a plain `follow` row — "Ada started following you" — which said nothing
 * about where this person came from. The sentence that did say so belonged to
 * `invite_activated`, which does not fire until the invitee has finished their first five, so the
 * inviter learnt the interesting fact days late or never.
 *
 * Where the row *leads* is asserted in `routing.test.ts`, which owns the destination
 * matrix for every kind and fails if a new one is added unrouted.
 */
describe('the row an acceptance files for the inviter', () => {
  const joined = (overrides: Record<string, unknown> = {}) =>
    follow({
      id: 'j1',
      kind: 'invite_joined',
      type: 'invite_joined',
      actor_username: 'ada',
      actor_display_name: 'Ada',
      ...overrides,
    });

  it('says who joined and where they came from', async () => {
    mockNotifications.length = 0;
    mockNotifications.push(joined());
    const view = await renderWithProviders(<NotificationsScreen />);

    await waitFor(() => expect(view.getByText('joined bingd from your invite')).toBeTruthy());
    expect(view.getByText('Ada')).toBeTruthy();
    // Never the sentence it replaced.
    expect(view.queryByText(/started following you/)).toBeNull();
  });

  it('spells the whole sentence out for a screen reader', async () => {
    mockNotifications.length = 0;
    mockNotifications.push(joined());
    const view = await renderWithProviders(<NotificationsScreen />);

    await waitFor(() =>
      expect(view.getByLabelText(/Ada joined bingd from your invite/)).toBeTruthy(),
    );
  });

  it('paints as unread, so it reaches the bell', async () => {
    mockNotifications.length = 0;
    mockNotifications.push(joined());
    const view = await renderWithProviders(<NotificationsScreen />);

    await waitFor(() => expect(view.getByLabelText(/^Unread\./)).toBeTruthy());
  });

  /**
   * The agreement between `CAN_OFFER_FOLLOW` and `relationshipActionFor`, which is the
   * defect independent review found on the welcome row and which this row inherits: a
   * kind that reaches the control without reaching the list of actors whose state gets
   * fetched draws nothing where its state should be.
   */
  it('asks the server what the inviter owes the person who joined', async () => {
    mockNotifications.length = 0;
    mockNotifications.push(joined());
    const view = await renderWithProviders(<NotificationsScreen />);

    await waitFor(() => expect(view.getByText('Ada')).toBeTruthy());
    expect(mockAskedAbout.at(-1)).toContain('them');
  });

  /**
   * **"Follow back" and not "Follow"**: the invitee has followed the inviter, so there
   * genuinely is something to return. The mirror of the welcome's rule. Since
   * `20260912000200` the redemption returns it in the same transaction, so this label is
   * what remains after the inviter unfollows — the state is read at draw time, which is
   * why no CTA had to be removed when the semantics changed.
   */
  it('offers Follow back when the inviter does not follow them yet', async () => {
    mockNotifications.length = 0;
    mockNotifications.push(joined());
    const view = await renderWithProviders(<NotificationsScreen />);

    await waitFor(() => expect(view.getByRole('button', { name: 'Follow back' })).toBeTruthy());
    expect(view.queryByRole('button', { name: 'Follow' })).toBeNull();
  });

  it('says Requested when the inviter has asked a private invitee', async () => {
    mockNotifications.length = 0;
    mockNotifications.push(joined());
    mockRelationships.set('them', { following: 'pending' });
    const view = await renderWithProviders(<NotificationsScreen />);

    await waitFor(() => expect(view.getByRole('button', { name: 'Requested' })).toBeTruthy());
    expect(view.queryByRole('button', { name: 'Follow back' })).toBeNull();
  });

  it('says Following once the inviter has followed them back', async () => {
    mockNotifications.length = 0;
    mockNotifications.push(joined());
    mockRelationships.set('them', { following: 'approved' });
    const view = await renderWithProviders(<NotificationsScreen />);

    await waitFor(() => expect(view.getByRole('button', { name: 'Following' })).toBeTruthy());
    expect(view.queryByRole('button', { name: 'Follow back' })).toBeNull();
  });
});

/**
 * The fulfilment a ranking writes back (20260827000600).
 *
 * The server owns when it fires and to whom; what the client owns is the sentence —
 * the founder's copy, title inline — the fallback when the post is gone, and the
 * absence of any follow control on a row about somebody the reader already chose to
 * recommend things to.
 */
describe('the fulfilment a ranking writes back', () => {
  const fulfilment = (overrides: Record<string, unknown> = {}) =>
    follow({
      id: 'n-fulfilled',
      kind: 'recommendation_ranked',
      type: 'recommendation_ranked',
      media_item_id: 'm-vox',
      media_title: 'Season 1',
      media_kind: 'season',
      series_title: 'The Legend of Vox Machina',
      subject_type: 'feed_event',
      subject_id: 'event-9',
      payload: { recommendation_id: 'rec-1' },
      ...overrides,
    });

  it('says the founder’s sentence with the title inline, formatted like the rest of the app', async () => {
    mockNotifications.length = 0;
    mockNotifications.push(fulfilment());
    const view = await renderWithProviders(<NotificationsScreen />);

    await waitFor(() => expect(view.getByText('Ada')).toBeTruthy());
    expect(view.getByText(' ranked ')).toBeTruthy();
    expect(view.getByText('The Legend of Vox Machina, S1')).toBeTruthy();
    expect(view.getByText(' from your recommendation')).toBeTruthy();
  });

  it('does not repeat the title on its own line below the sentence', async () => {
    mockNotifications.length = 0;
    mockNotifications.push(fulfilment());
    const view = await renderWithProviders(<NotificationsScreen />);

    await waitFor(() => expect(view.getByText('Ada')).toBeTruthy());
    expect(view.getAllByText('The Legend of Vox Machina, S1')).toHaveLength(1);
  });

  it('falls back to the plain sentence when the ranking post has gone', async () => {
    mockNotifications.length = 0;
    mockNotifications.push(
      fulfilment({
        media_item_id: null,
        media_title: null,
        media_kind: null,
        series_title: null,
      }),
    );
    const view = await renderWithProviders(<NotificationsScreen />);

    await waitFor(() => expect(view.getByText('Ada')).toBeTruthy());
    expect(view.getByText(/ranked your recommendation/)).toBeTruthy();
  });

  it('offers no follow control — the reader already knows this person', async () => {
    mockNotifications.length = 0;
    mockNotifications.push(fulfilment());
    const view = await renderWithProviders(<NotificationsScreen />);

    await waitFor(() => expect(view.getByText('Ada')).toBeTruthy());
    expect(view.queryByRole('button', { name: 'Follow back' })).toBeNull();
    expect(view.queryByRole('button', { name: 'Follow' })).toBeNull();
  });
});

/**
 * The rhythm pass (20260827000600): hairline rules between rows, inset to the text
 * edge, and the three age shelves — which appear only when they separate something.
 */
describe('the shelves and the rules between rows', () => {
  it('separates neighbouring rows with an inset hairline, and only between them', async () => {
    mockNotifications.length = 0;
    mockNotifications.push(
      follow({ id: 'a1', created_at: new Date(Date.now() - 60 * 60 * 1000).toISOString() }),
      follow({ id: 'a2', created_at: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString() }),
      follow({ id: 'a3', created_at: new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString() }),
    );
    const view = await renderWithProviders(<NotificationsScreen />);

    await waitFor(() => expect(view.getAllByText(/started following you/)).toHaveLength(3));
    // Three rows, two gaps: a rule after the last row would underline the section.
    const dividers = view.getAllByTestId('notification-divider');
    expect(dividers).toHaveLength(2);
    const style = StyleSheet.flatten(dividers.at(0)?.props.style);
    // Inset to where the sentences begin, so the avatar column stays unbroken.
    expect(style?.marginLeft).toBe(
      theme.layout.gutter + theme.layout.avatar.sm + theme.space[3],
    );
    expect(style?.backgroundColor).toBe(theme.border.hairline);
  });

  it('draws rows as lines, so an unread row still stands out from a read one (BI3)', async () => {
    mockNotifications.length = 0;
    mockNotifications.push(
      follow({ id: 'u1', created_at: new Date(Date.now() - 60 * 60 * 1000).toISOString() }),
      follow({
        id: 'r1',
        created_at: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(),
        read_at: new Date().toISOString(),
      }),
    );
    const view = await renderWithProviders(<NotificationsScreen />);

    await waitFor(() => expect(view.getAllByText(/started following you/)).toHaveLength(2));
    // The entry is the row's own wrapper — the tint has to cover the follower control
    // beside the sentence as well as the sentence, so it is found by name rather than as
    // the press target's immediate parent.
    type Node = { parent: Node | null; props: { testID?: string; style?: unknown } };
    const entryOf = (row: Node) => {
      let node: Node | null = row;
      while (node && node.props.testID !== 'notification-entry') node = node.parent;
      return StyleSheet.flatten(node?.props.style as never) as Record<string, unknown>;
    };
    const unread = entryOf(view.getByLabelText(/^Unread\./) as never);
    const read = entryOf(
      view.getAllByRole('button').find((b) => /^\S+ started following you/.test(String(b.props.accessibilityLabel)) && !/^Unread/.test(String(b.props.accessibilityLabel))) as never,
    );
    expect(unread.backgroundColor).toBe(theme.surface.raised);
    expect(read.backgroundColor).toBeUndefined();
    expect(read.borderRadius).toBeUndefined();
    expect(view.getAllByTestId('notification-divider')).toHaveLength(1);
  });

  it('shelves rows by age once there is more than one shelf to show', async () => {
    mockNotifications.length = 0;
    mockNotifications.push(
      follow({ id: 'a1', created_at: new Date(Date.now() - 60 * 60 * 1000).toISOString() }),
      follow({
        id: 'a2',
        created_at: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString(),
      }),
      follow({
        id: 'a3',
        created_at: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString(),
      }),
    );
    const view = await renderWithProviders(<NotificationsScreen />);

    await waitFor(() => expect(view.getAllByText(/started following you/)).toHaveLength(3));
    expect(view.getByText(HONEY ? 'Today' : 'TODAY')).toBeTruthy();
    expect(view.getByText(HONEY ? 'This week' : 'THIS WEEK')).toBeTruthy();
    expect(view.getByText(HONEY ? 'Earlier' : 'EARLIER')).toBeTruthy();
  });

  it('shows no heading over a single shelf with nothing above it', async () => {
    // One follow, two days old — the default fixture. A lone label captioning the
    // whole screen separates nothing.
    const view = await open();

    expect(view.queryByText('TODAY')).toBeNull();
    if (HONEY) expect(view.getByText('This week')).toBeTruthy();
    else expect(view.queryByText('THIS WEEK')).toBeNull();
    expect(view.queryByText('EARLIER')).toBeNull();
  });

  it('keeps the heading when a requests section sits above the shelf', async () => {
    mockNotifications.push(
      follow({ id: 'r1', kind: 'follow_request', type: 'follow_request' }),
    );
    const view = await open();

    // The old behaviour, carried: "Earlier" marked where the requests ended.
    expect(view.getByText(HONEY ? 'Follow requests' : 'FOLLOW REQUESTS')).toBeTruthy();
    expect(view.getByText(HONEY ? 'This week' : 'THIS WEEK')).toBeTruthy();
  });
});

/**
 * The friendship record (20260827000200) — what replaces the vanishing Accept.
 *
 * The server files it pre-read with `payload.mutual` frozen at acceptance; what the
 * client owns is the two sentences and the one control, so that is what is pinned.
 */
describe('the friendship a request leaves behind', () => {
  const friendship = (overrides: Record<string, unknown> = {}) =>
    follow({
      id: 'n-friend',
      kind: 'friendship',
      type: 'friendship',
      read_at: new Date().toISOString(),
      payload: { mutual: true },
      ...overrides,
    });

  it('says the mutual sentence the founder wrote', async () => {
    mockNotifications.length = 0;
    mockNotifications.push(friendship());
    const view = await renderWithProviders(<NotificationsScreen />);

    await waitFor(() => expect(view.getByText('Ada')).toBeTruthy());
    expect(view.getByText(/You and/)).toBeTruthy();
    expect(view.getByText(/are now friends/)).toBeTruthy();
  });

  it('says who follows you when the acceptance was one-way', async () => {
    mockNotifications.length = 0;
    mockNotifications.push(friendship({ payload: { mutual: false } }));
    const view = await renderWithProviders(<NotificationsScreen />);

    await waitFor(() => expect(view.getByText('Ada')).toBeTruthy());
    expect(view.getByText(/now follows you/)).toBeTruthy();
    expect(view.queryByText(/are now friends/)).toBeNull();
  });

  it('offers Follow back on a one-way friendship', async () => {
    mockNotifications.length = 0;
    mockNotifications.push(friendship({ payload: { mutual: false } }));
    const view = await renderWithProviders(<NotificationsScreen />);

    await waitFor(() => expect(view.getByText('Ada')).toBeTruthy());
    expect(view.getByText('Follow back')).toBeTruthy();
  });

  it('offers no control on a mutual friendship — the reader already follows them', async () => {
    mockNotifications.length = 0;
    mockNotifications.push(friendship());
    mockRelationships.set('them', { following: 'approved' });
    const view = await renderWithProviders(<NotificationsScreen />);

    await waitFor(() => expect(view.getByText('Ada')).toBeTruthy());
    expect(view.queryByText('Follow back')).toBeNull();
  });
});

// ---------------------------------------------------------------------------

/**
 * **The blank band between the header and TODAY** (founder physical screenshot).
 *
 * It was safe-area duplication and nothing else. This screen declares
 * `headerShown: true`, and a native-stack header has already consumed the status-bar
 * inset before it draws — so `Screen`'s default top edge added the same inset a second
 * time, *below* the header, as an empty strip about the height of a status bar.
 *
 * Asserted as the resolved padding rather than as the `edges` array, so the fix cannot
 * be "the prop is right" while the band is still there.
 */
describe('the top of the page', () => {
  const rootPadding = (view: Awaited<ReturnType<typeof open>>) =>
    StyleSheet.flatten(view.getByTestId('screen-safe-area').props.style);

  it('adds no second status-bar inset under the header', async () => {
    const view = await open();
    expect(rootPadding(view).paddingTop).toBe(0);
  });

  it('keeps the horizontal insets, which belong to nobody else', async () => {
    // `edges={[]}` would have fixed the band and dropped these with it — they still
    // matter in landscape and under a notch.
    const view = await open();
    const style = rootPadding(view);
    expect(style.paddingLeft).toBe(mockInsets.left);
    expect(style.paddingRight).toBe(mockInsets.right);
  });

  it('leaves the first section its ordinary heading spacing', async () => {
    /**
     * The gap was never this screen's own rhythm, so the fix must not have taken any of
     * it away. Summed from the heading up to the root: with the duplicate inset gone,
     * everything above TODAY is the one `space[4]` that `section` declares — which is
     * the air every other list screen in the app has over its first heading.
     */
    // Two shelves, because a heading is only drawn once there is more than one to tell
    // apart — and TODAY is the heading the founder's screenshot has the band above.
    mockNotifications.length = 0;
    mockNotifications.push(
      follow({ id: 'a1', created_at: new Date(Date.now() - 60 * 60 * 1000).toISOString() }),
      follow({
        id: 'a2',
        created_at: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString(),
      }),
    );
    // `open()` waits on a single row, so this one renders directly.
    const view = await renderWithProviders(<NotificationsScreen />);
    await waitFor(() => expect(view.getByText(HONEY ? 'Today' : 'TODAY')).toBeTruthy());

    let total = 0;
    let node: { parent: unknown; props: Record<string, unknown> } | null = view.getByLabelText('Today');
    while (node) {
      const style = (StyleSheet.flatten(node.props.style) ?? {}) as ViewStyle;
      total += Number(style.paddingTop ?? style.paddingVertical ?? 0);
      node = node.parent as typeof node;
    }
    expect(total).toBe(theme.space[4]);
  });
});

// ---------------------------------------------------------------------------
/**
 * **Enough context to decide whether to open it** — founder, 2026-08-30.
 *
 * "Ravi commented on your activity" is a row you have to tap to understand. One line of
 * what was actually said is the difference, and the constraint that came with it in the
 * same breath is that the line must never carry a spoiler or a retracted remark.
 *
 * The withholding is the server's — `my_notifications` sends `comment_excerpt: null` and
 * `comment_spoilers: true` — so what is asserted here is the other half: that the screen
 * draws what it is given, says why when there is nothing, and never grows a row to fit a
 * long comment.
 */
const commentRow = (overrides: Record<string, unknown> = {}) =>
  follow({
    id: 'c1',
    kind: 'comment',
    type: 'comment',
    subject_type: 'feed_event',
    subject_id: 'event-1',
    media_item_id: 'media-1',
    media_title: 'Sinners',
    media_kind: 'movie',
    comment_excerpt: 'Pretty good',
    comment_spoilers: false,
    ...overrides,
  });

describe('the comment preview', () => {
  it('draws one line of what was said, under the sentence', async () => {
    mockNotifications.length = 0;
    mockNotifications.push(commentRow());

    const view = await renderWithProviders(<NotificationsScreen />);
    await waitFor(() => expect(view.getByText(/commented on your/)).toBeTruthy());

    expect(view.getByText('Pretty good')).toBeTruthy();
  });

  it('names the activity as a watch when the server says it was one', async () => {
    // **The noun comes from the activity, not from the title** (founder, 2026-08-29).
    // `my_notifications` returns the subject event's type since 20260901000100, so
    // "your Sinners watch" is a claim the row can actually support.
    mockNotifications.length = 0;
    mockNotifications.push(commentRow({ subject_activity_type: 'title_ranked' }));

    const view = await renderWithProviders(<NotificationsScreen />);
    await waitFor(() =>
      expect(
        view.getByLabelText('Unread. Ada commented on your Sinners watch. Pretty good'),
      ).toBeTruthy(),
    );
    expect(view.getByText(' watch')).toBeTruthy();
    // Once, not twice: the standalone subject line is suppressed when the title is
    // already inside the clause.
    expect(view.getAllByText(/Sinners/)).toHaveLength(1);
  });

  it('keeps the neutral noun for an activity that is not a watch claim', async () => {
    // A comment under a watchlist addition is not a watch, and saying so would be the
    // app asserting a viewing that never happened.
    mockNotifications.length = 0;
    mockNotifications.push(commentRow({ subject_activity_type: 'watchlist_added' }));

    const view = await renderWithProviders(<NotificationsScreen />);
    await waitFor(() =>
      expect(
        view.getByLabelText('Unread. Ada commented on your Sinners activity. Pretty good'),
      ).toBeTruthy(),
    );
  });

  it('says a reply is a reply, and says what it is a reply to', async () => {
    // Both rows `add_comment` writes are `type = 'comment'`; `payload.reply_to` is the
    // server's own way of telling "somebody talked under your activity" from "somebody
    // answered your comment". It has always been written and nothing read it.
    mockNotifications.length = 0;
    mockNotifications.push(
      commentRow({
        subject_activity_type: 'title_ranked',
        payload: { reply_to: 'parent-1' },
      }),
    );

    const view = await renderWithProviders(<NotificationsScreen />);
    await waitFor(() =>
      expect(
        view.getByLabelText('Unread. Ada replied to your comment on Sinners. Pretty good'),
      ).toBeTruthy(),
    );
  });

  it('says a reaction was to the watch it was left on', async () => {
    mockNotifications.length = 0;
    mockNotifications.push(
      commentRow({
        id: 'r1',
        kind: 'reaction',
        type: 'reaction',
        comment_excerpt: null,
        subject_activity_type: 'title_ranked',
      }),
    );

    const view = await renderWithProviders(<NotificationsScreen />);
    await waitFor(() =>
      expect(view.getByLabelText('Unread. Ada reacted to your Sinners watch')).toBeTruthy(),
    );
  });

  it('does the same for a mention, with the mention’s own sentence', async () => {
    mockNotifications.length = 0;
    mockNotifications.push(
      commentRow({
        id: 'm1',
        kind: 'mention',
        type: 'mention',
        comment_excerpt: 'sirrr what is that supposed to mean',
        payload: { reply: false },
      }),
    );

    const view = await renderWithProviders(<NotificationsScreen />);
    await waitFor(() => expect(view.getByText(/mentioned you in a comment/)).toBeTruthy());

    expect(view.getByText('sirrr what is that supposed to mean')).toBeTruthy();
  });

  it('says "in a reply" when that is what it was', async () => {
    mockNotifications.length = 0;
    mockNotifications.push(
      commentRow({ id: 'm2', kind: 'mention', type: 'mention', payload: { reply: true } }),
    );

    const view = await renderWithProviders(<NotificationsScreen />);
    await waitFor(() => expect(view.getByText(/mentioned you in a reply/)).toBeTruthy());
  });

  /**
   * The shape contract. A comment is up to a thousand characters and the server sends at
   * most 140 of them; this is the last bound, and without it one long remark would set
   * the height of a row in a list whose whole job is to be scanned.
   */
  it('never lets a long comment grow the row', async () => {
    mockNotifications.length = 0;
    const long = 'a '.repeat(120).trim();
    mockNotifications.push(commentRow({ comment_excerpt: long }));

    const view = await renderWithProviders(<NotificationsScreen />);
    await waitFor(() => expect(view.getByText(long)).toBeTruthy());

    expect(view.getByText(long).props.numberOfLines).toBe(1);
  });

  /**
   * The founder's spoiler rule. The row still says something — an absent second line
   * reads as a rendering bug, and "Contains spoilers" is a useful thing to know before
   * tapping.
   */
  it('says Contains spoilers instead of the text, and the text is nowhere', async () => {
    mockNotifications.length = 0;
    mockNotifications.push(commentRow({ comment_excerpt: null, comment_spoilers: true }));

    const view = await renderWithProviders(<NotificationsScreen />);
    await waitFor(() => expect(view.getByText('Contains spoilers')).toBeTruthy());

    // The whole tree, not the row: the point is that no such string reached the client.
    expect(JSON.stringify(view.toJSON())).not.toContain('Pretty good');
  });

  /**
   * A retracted comment. The server sends neither the text nor the spoiler flag, so there
   * is nothing to draw and nothing to explain — the row is the sentence it always was,
   * and the tap still resolves through the ordinary chain.
   */
  it('draws no second line at all for a comment that is gone', async () => {
    mockNotifications.length = 0;
    mockNotifications.push(commentRow({ comment_excerpt: null, comment_spoilers: false }));

    const view = await renderWithProviders(<NotificationsScreen />);
    await waitFor(() => expect(view.getByText(/commented on your/)).toBeTruthy());

    expect(view.queryByText('Contains spoilers')).toBeNull();
    expect(view.queryByText('Pretty good')).toBeNull();
  });
});

// ---------------------------------------------------------------------------
const watchTagRow = (overrides: Record<string, unknown> = {}) =>
  follow({
    id: 'w1',
    kind: 'watch_tag',
    type: 'watch_tag',
    actor_display_name: 'Suraj',
    subject_type: 'media_item',
    subject_id: 'media-1',
    media_item_id: 'media-1',
    media_title: '100 Meters',
    media_kind: 'movie',
    viewer_ranked: false,
    ...overrides,
  });

describe('the watched-with row', () => {
  /**
   * "Suraj watched 100 Meters with you" — the founder's copy, with the title inside the
   * sentence rather than on a line beneath it. The old shape said "watched something with
   * you" and then the film's name, which is two facts the reader has to join up.
   */
  it('puts the title inside the sentence, and does not repeat it below', async () => {
    mockNotifications.length = 0;
    mockNotifications.push(watchTagRow());

    const view = await renderWithProviders(<NotificationsScreen />);
    await waitFor(() => expect(view.getByText(' watched ')).toBeTruthy());

    expect(view.getByText(' with you')).toBeTruthy();
    // Once, not twice: the subject line is suppressed for this kind.
    expect(view.getAllByText('100 Meters')).toHaveLength(1);
    expect(view.queryByText(/watched something with you/)).toBeNull();
  });

  /** A title that has left the catalogue has no name to put in the middle. */
  it('falls back to the plain sentence when the title is gone', async () => {
    mockNotifications.length = 0;
    mockNotifications.push(
      watchTagRow({ media_item_id: null, media_title: null, media_kind: null }),
    );

    const view = await renderWithProviders(<NotificationsScreen />);
    await waitFor(() => expect(view.getByText(/watched something with you/)).toBeTruthy());
  });

  it('offers Rank when the reader has not ranked it', async () => {
    mockNotifications.length = 0;
    mockNotifications.push(watchTagRow());

    const view = await renderWithProviders(<NotificationsScreen />);
    await waitFor(() => expect(view.getByRole('button', { name: 'Rank' })).toBeTruthy());
  });

  /**
   * The control disappears on the next refetch after they rank it, because
   * `viewer_ranked` is resolved server-side in the read that draws the row. There is no
   * local state and nothing to invalidate — which is what this asserts by changing only
   * that field.
   */
  it('does not offer Rank once they have', async () => {
    mockNotifications.length = 0;
    mockNotifications.push(watchTagRow({ viewer_ranked: true }));

    const view = await renderWithProviders(<NotificationsScreen />);
    await waitFor(() => expect(view.getByText(' with you')).toBeTruthy());

    expect(view.queryByRole('button', { name: 'Rank' })).toBeNull();
  });

  it('offers nothing when the title itself has gone', async () => {
    mockNotifications.length = 0;
    mockNotifications.push(
      watchTagRow({ media_item_id: null, media_title: null, media_kind: null }),
    );

    const view = await renderWithProviders(<NotificationsScreen />);
    await waitFor(() => expect(view.getByText(/watched something with you/)).toBeTruthy());

    expect(view.queryByRole('button', { name: 'Rank' })).toBeNull();
  });

  /**
   * **Rank opens the title page, never the ranking sheet** — the founder was explicit. A
   * notification is a claim about something that may have happened days ago; dropping the
   * reader into a comparison session from a Bell tap is a modal state entered by accident.
   * The hint is what the row promises out loud, and it says the same thing.
   */
  it('promises the title page rather than a ranking session', async () => {
    mockNotifications.length = 0;
    mockNotifications.push(watchTagRow());

    const view = await renderWithProviders(<NotificationsScreen />);
    await waitFor(() => expect(view.getByRole('button', { name: 'Rank' })).toBeTruthy());

    expect(view.getByRole('button', { name: 'Rank' }).props.accessibilityHint).toBe(
      'Opens the title, where you can rank it',
    );
  });

  it('does not offer Rank on anything that is not a watched-with row', async () => {
    mockNotifications.length = 0;
    mockNotifications.push(commentRow());

    const view = await renderWithProviders(<NotificationsScreen />);
    await waitFor(() => expect(view.getByText(/commented on your/)).toBeTruthy());

    expect(view.queryByRole('button', { name: 'Rank' })).toBeNull();
  });
});

describe('a Letterboxd import', () => {
  const importRow = (kind: string, overrides: Record<string, unknown> = {}) =>
    follow({
      id: `${kind}-1`,
      kind,
      type: kind,
      actor_id: null,
      actor_username: null,
      actor_display_name: null,
      subject_type: 'import_job',
      subject_id: 'job-9',
      payload: { job_id: 'job-9', watched: 19 },
      ...overrides,
    });

  it.each([
    ['import_started', 'Letterboxd import started'],
    ['import_completed', 'Your Letterboxd history is ready'],
    ['import_failed', 'We couldn’t finish your Letterboxd import'],
  ])('draws %s with no actor, in the words the push used', async (kind, headline) => {
    mockNotifications.length = 0;
    mockNotifications.push(importRow(kind));
    const view = await renderWithProviders(<NotificationsScreen />);

    await waitFor(() => expect(view.getByText(headline)).toBeTruthy());
    // Spoken as the headline alone: an actorless row has no name to template in.
    expect(view.getByLabelText(new RegExp(`^Unread\. ${headline}$`))).toBeTruthy();
    expect(view.queryByText(/null|match/i)).toBeNull();
  });

  it.each([
    ['import_started', 'IMDb import started'],
    ['import_completed', 'Your IMDb history is ready'],
    ['import_failed', 'We couldn’t finish your IMDb import'],
  ])('names IMDb on %s when the payload says so (20261113000100)', async (kind, headline) => {
    mockNotifications.length = 0;
    mockNotifications.push(
      importRow(kind, { id: `${kind}-imdb`, payload: { job_id: 'job-9', provider: 'imdb' } }),
    );
    const view = await renderWithProviders(<NotificationsScreen />);

    await waitFor(() => expect(view.getByText(headline)).toBeTruthy());
    expect(view.queryByText(/Letterboxd/)).toBeNull();
  });

  it('opens the exact job it is about when tapped with the app open', async () => {
    mockPush.mockClear();
    mockNotifications.length = 0;
    mockNotifications.push(importRow('import_completed'));
    const view = await renderWithProviders(<NotificationsScreen />);

    await waitFor(() => expect(view.getByText('Your Letterboxd history is ready')).toBeTruthy());
    fireEvent.press(view.getByLabelText(/Your Letterboxd history is ready/));
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/settings/import',
      params: { job: 'job-9' },
    });
  });
});

/**
 * **The author answering without tapping Reply** (`20261021000100`, founder 2026-09-25).
 *
 * A third `comment` row, told apart by `payload.participant`. It needs its own sentence
 * because the post belongs to the actor: "commented on your ranking" would be false, and
 * "replied to your comment" would claim a Reply they never tapped. What the row has to
 * convey is that somebody joined a conversation this reader is already in.
 */
describe('the author’s follow-up', () => {
  it('says the author also commented, not that they commented on yours', async () => {
    mockNotifications.length = 0;
    mockNotifications.push(
      commentRow({
        payload: { comment_id: 'x', participant: true },
        subject_activity_type: 'title_ranked',
      }),
    );

    const view = await renderWithProviders(<NotificationsScreen />);

    await waitFor(() => expect(view.getByText(/also commented on the/)).toBeTruthy());
    expect(view.queryByText(/commented on your/)).toBeNull();
    expect(view.queryByText(/replied to your comment/)).toBeNull();
  });

  it('still says "commented on your" for an ordinary comment', async () => {
    // The discriminator is the payload flag and nothing else, so the existing row is
    // untouched by its arrival.
    mockNotifications.length = 0;
    mockNotifications.push(commentRow({ subject_activity_type: 'title_ranked' }));

    const view = await renderWithProviders(<NotificationsScreen />);

    await waitFor(() => expect(view.getByText(/commented on your/)).toBeTruthy());
    expect(view.queryByText(/also commented/)).toBeNull();
  });
});

/**
 * **A comment notification opens at its comment, and says what it is** (2026-11-22).
 *
 * The reported thread's last notification went to the post's owner, who had been replied
 * to under their own comment — and `add_comment` gives the owner the generic
 * `{comment_id}` row either way, so it read "commented on your …". The stored comment's
 * `parent_id` settles it.
 */
describe('a comment notification, tapped and read', () => {
  it('opens the Comments page at the comment the row is about', async () => {
    mockNotifications.length = 0;
    mockNotifications.push(commentRow({ payload: { comment_id: 'k1' } }));

    const view = await renderWithProviders(<NotificationsScreen />);
    await waitFor(() => expect(view.getByText(/commented on your/)).toBeTruthy());
    await fireEvent.press(view.getByLabelText(/Ada commented on your/));

    expect(mockPush).toHaveBeenCalledWith('/activity/event-1?comment=k1');
  });

  it('opens a mention at its comment too', async () => {
    mockNotifications.length = 0;
    mockNotifications.push(
      commentRow({ kind: 'mention', type: 'mention', payload: { comment_id: 'k2', reply: true } }),
    );

    const view = await renderWithProviders(<NotificationsScreen />);
    await waitFor(() => expect(view.getByText(/mentioned you in a reply/)).toBeTruthy());
    await fireEvent.press(view.getByLabelText(/Ada mentioned you in a reply/));

    expect(mockPush).toHaveBeenCalledWith('/activity/event-1?comment=k2');
  });

  it('opens an older row with no comment id at the activity, as before', async () => {
    mockNotifications.length = 0;
    mockNotifications.push(commentRow({ payload: {} }));

    const view = await renderWithProviders(<NotificationsScreen />);
    await waitFor(() => expect(view.getByText(/commented on your/)).toBeTruthy());
    await fireEvent.press(view.getByLabelText(/Ada commented on your/));

    expect(mockPush).toHaveBeenCalledWith('/activity/event-1');
  });

  it('calls a reply in the owner’s own thread a reply, not a comment on the post', async () => {
    mockNotifications.length = 0;
    mockNotifications.push(commentRow({ payload: { comment_id: 'k3' } }));
    mockCommentTable.push(
      { id: 'k3', parent_id: 'root-1', author_id: 'them' },
      { id: 'root-1', parent_id: null, author_id: 'me' },
    );

    const view = await renderWithProviders(<NotificationsScreen />);
    await waitFor(() => expect(view.getByText(/replied under your comment on/)).toBeTruthy());
    expect(view.queryByText(/commented on your/)).toBeNull();
  });

  it('keeps a top-level comment a comment, and a comment it cannot see generic', async () => {
    mockNotifications.length = 0;
    mockNotifications.push(
      commentRow({ id: 'a', payload: { comment_id: 'top' } }),
      commentRow({ id: 'b', payload: { comment_id: 'hidden' } }),
    );
    mockCommentTable.push({ id: 'top', parent_id: null, author_id: 'them' });

    const view = await renderWithProviders(<NotificationsScreen />);
    await waitFor(() => expect(view.getAllByText(/commented on your/)).toHaveLength(2));
    expect(view.queryByText(/replied/)).toBeNull();
  });

  it('says the post author also commented on their post, which the reader is in', async () => {
    mockNotifications.length = 0;
    // The participant row goes to somebody who does not own the post, so the title is not
    // resolved for them — the case that used to read "commented on your activity".
    mockNotifications.push(
      commentRow({
        media_item_id: null,
        media_title: null,
        payload: { comment_id: 'k4', participant: true },
      }),
    );

    const view = await renderWithProviders(<NotificationsScreen />);
    await waitFor(() => expect(view.getByText(/also commented on their activity/)).toBeTruthy());
    expect(view.queryByText(/on your activity/)).toBeNull();
  });
});

it('opens the goal editor from an actorless New Year invitation', async () => {
  mockNotifications.push(follow({
    id: 'year', kind: 'goal_reminder_2027', type: 'goal_reminder_2027',
    actor_id: null, actor_username: null, actor_display_name: null,
    subject_id: null, subject_type: null,
  }));
  const view = await open();
  const message = await view.findByText('Happy New Year! Set your 2027 movie or TV season goal.');
  await fireEvent.press(message);
  expect(mockPush).toHaveBeenCalledWith({ pathname: '/profile', params: { goalYear: '2027' } });
});
