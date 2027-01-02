import { Ionicons } from '@expo/vector-icons';
import { Stack, useFocusEffect, useRouter } from 'expo-router';
import {
  Fragment,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';

import { useCurrentProfile } from '@/features/auth';
import { AwardBadge } from '@/features/awards/AwardBadge';
import { badgeFor } from '@/features/awards/badges';
import { GOAL_LABEL, goalAchievement } from '@/features/goals/goals';
import {
  followerActionFitsInline,
  followerActionWidth,
} from '@/features/notifications/follower-action-layout';
import {
  answerFor,
  followerStanding,
  noOverrides,
  overridesFor,
  retireSettled,
  settles,
  withOverride,
  type FollowerOverride,
} from '@/features/notifications/follower-overrides';
import {
  beginFollowerWrite,
  endFollowerWrite,
  followerOverrideSession,
  followerWriteKey,
  followerWritesInFlight,
  heldFollowerOverrides,
  holdFollowerOverrides,
  subscribeFollowerOverrides,
} from '@/features/notifications/follower-override-session';
import { recordNotificationOpen } from '@/features/notifications/open-telemetry';
import { useWatchlistPost } from '@/features/notifications/use-watchlist-post';
import { hintFor, hrefFor, targetFor } from '@/features/notifications/routing';
import {
  availablePhrase,
  canRankFromRow,
  clusterPhrase,
  followerActionFor,
  relationshipActionFor,
  sectionFor,
  sentenceFor,
  type InboxSentence,
  spokenSentence,
  useCommentShapes,
  useMarkNotificationsRead,
  useNotifications,
  verbFor,
  withCommentShape,
  IMPORT_KINDS,
  type FollowerAction,
  type InboxSection,
  type Notification,
} from '@/features/notifications/use-notifications';
import {
  relationshipReadMark,
  useRelationships,
  useSocialWrites,
  type SocialWriteResult,
} from '@/features/profile/use-social';
import { relativeTime } from '@/features/recommendations/use-sent-to-you';
import { compactName } from '@/lib/titles';
import {
  Avatar,
  Button,
  EmptyState,
  LoadingScreen,
  Screen,
  SectionHeader,
  Text,
} from '@/ui/components';
import { createThemedStyles, useTheme } from '@/ui/tokens';
import { HONEY } from '@/ui/tokens/wine';

/**
 * Notifications, and the follow requests that made this screen necessary.
 *
 * `respond_follow_request` has existed and been tested since 20260817000200, and the
 * `follow_request` inbox row has been written since. **Nothing read it.** A private
 * account could receive requests and had nowhere to see them, which made the private
 * setting a way to become unreachable rather than a way to choose — and the founder's
 * two-user acceptance gate is not passable without this surface.
 *
 * Requests sit above everything else and are the only rows with controls on them,
 * because they are the only rows that are a *task*. A reaction is news; a request is
 * somebody waiting. Everything else is a line of text and a face that opens a profile.
 *
 * There is no preference matrix. `notification_preferences` exists and nothing writes
 * it; there is one delivery channel, it cannot be switched off without making requests
 * unanswerable, and a screen of switches over a table nothing reads is exactly the
 * dead control this run was told not to ship.
 *
 * **Read is something the reader does, not something opening the screen does to them.**
 * This screen used to mark everything read on its first render, which made `read_at` a
 * column with exactly one observable value: by the time anybody could look, nothing was
 * unread. The founder's correction asks for read/unread *and* a Mark all read control,
 * and the two only mean anything together — so the rows now say which they are, and the
 * control is the only thing that changes it.
 */
/**
 * The control in the navigation bar, as its own component so it can be looked at.
 *
 * `headerRight` is a function React Navigation calls, not something a screen renders,
 * so an inline element here is unreachable from a test of the screen — which is how a
 * control ends up shipping with no accessible name. Nothing else about it wants to be
 * separate; being nameable is the whole reason.
 *
 * **The bell wearing a gear, restored** (founder, 2026-09-25). This control has been
 * decided three times, and the history belongs here because the last decision was the
 * opposite of this one.
 *
 *   #61   the composite arrived: a bell says *notifications*, a gear says *settings*,
 *         and the pair says *notification settings* without a word.
 *   #62   the Paper disc behind the gear came off — the founder's device read it as a
 *         badge background, a count bubble on a control that carries no count. At this
 *         weight the filled gear separates from the bell's strokes unaided.
 *   #111  the whole composite came off, on a physical Android pass: the glyphs were read
 *         as overlapping into one shape, the gear looking punched through the bell. It
 *         became `settings-outline`, the glyph `AppHeader` puts in the Profile corner.
 *   now   the founder asks for it back, because a bare gear on this screen says
 *         *settings* and not *notification settings*.
 *
 * What is restored is **#62's geometry exactly** rather than a fourth drawing of the
 * idea: the filled `settings-sharp` cut at 12pt on the bell's lower-right shoulder, no
 * disc, and the *combined* glyph centred in its 44pt square rather than the bell alone.
 * Two device passes produced that shape; inventing a new one would spend them.
 *
 * **#111's report is not answered by this and should be checked on a device.** If the two
 * glyphs still merge on Android, the fix is a size or spacing change here — the bare gear
 * is the thing that has now been rejected.
 */
export function NotificationSettingsButton() {
  const theme = useTheme();
  const styles = useStyles();
  const router = useRouter();

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Notification settings"
      onPress={() => router.push('/settings/notification-preferences')}
      style={({ pressed }) => [styles.gear, pressed && styles.gearPressed]}
    >
      <View style={styles.bellWrap}>
        <Ionicons
          name="notifications-outline"
          size={theme.layout.icon.md}
          color={theme.text.secondary}
        />
        {/**
         * **The plug, which is what #111 was actually reporting.**
         *
         * `settings-sharp` is a filled gear with a *hole punched through its middle* —
         * the glyph is a ring, not a disc. Laid over the bell, the bell's own strokes
         * showed through that hole, and what a reader saw was not two shapes but one
         * malformed one. That is the "transparent, punched through" defect, and neither
         * the disc removal (#62) nor removing the composite (#111) named it.
         *
         * A small opaque square of the surface colour sits *behind* the gear and is
         * sized to the hole rather than to the glyph, so it fills the middle and leaves
         * no visible ring around the teeth. It is not the disc #62 removed: that one was
         * larger than the gear and read as a badge bubble; this one is smaller than the
         * gear and is invisible except through the hole it plugs.
         */}
        <View style={styles.gearPlug} />
        {/**
         * The filled cut, not the outline: at this size an outlined gear is a smudge.
         *
         * **Maroon since 2026-09-25.** Against a grey bell the two glyphs now separate by
         * hue as well as by shape, which is the separation the composite needed and the
         * reason it can be small enough not to crowd the bell. It is the app's action
         * colour on a control that is an action, and at 12pt it reads as an annotation
         * rather than as emphasis — the founder's "if maroon over-emphasises it, keep
         * both grey" judgement call, made in favour of maroon because the grey-on-grey
         * merge is the defect being fixed.
         */}
        <Ionicons
          name="settings-sharp"
          size={GEAR_BADGE_SIZE}
          color={theme.semantic.action}
          style={styles.gearGlyph}
        />
      </View>
    </Pressable>
  );
}

/** Small enough to read as an annotation on the bell, large enough to still be a gear. */
const GEAR_BADGE_SIZE = 12;

/** How far the gear pokes past the bell's lower-right corner. */
const GEAR_OVERHANG = { x: 3, y: 2 };

/**
 * The plug behind the gear's hole, **measured from the font rather than guessed**
 * (founder, device QA, 2026-09-25: "a little of the bell is still visible through the
 * gear's centre").
 *
 * `settings-sharp` has two contours in Ionicons.ttf: the gear at 450x460 units of a
 * 512-unit em, and the hole at 165x164 units centred on it (offset 0.5 and 1.0 units,
 * which is nothing). At `fontSize: ${GEAR_BADGE_SIZE}` that hole is **3.87pt across**.
 *
 * The first plug was `GEAR_BADGE_SIZE / 3` — a 4pt circle over a 3.87pt hole, which is
 * 0.07pt of margin. That is less than a pixel on any density, so the hole's antialiased
 * edge was never covered and the bell read through it as a faint ring. This is the same
 * fix, sized properly: 0.4 of the glyph is 4.8pt, which clears the hole by 0.47pt all
 * round and still stops 2.6pt short of the gear's own outer edge, so it can never show
 * past the glyph it hides behind.
 */
const GEAR_PLUG_SIZE = GEAR_BADGE_SIZE * 0.4;

/** Nothing the relationship read can return: the follower rows' first answer is always new. */
const NOT_SEEN = Symbol('not seen');

/** Under a follower sentence whose follow has an unknown outcome, and in its spoken label. */
const UNCONFIRMED_FOLLOW = 'Couldn’t confirm your follow';

/**
 * The three shelves, in the small-caps maroon voice every section on this surface
 * already speaks — "Earlier" was here first, as the one heading under the requests.
 */
const SECTION_TITLES: Record<InboxSection, string> = {
  today: 'Today',
  week: 'This week',
  earlier: 'Earlier',
};

/**
 * The navigation bar this screen asks for, as a value so it can be looked at.
 *
 * `Stack.Screen` swallows its options — they are read by the navigator, not rendered —
 * so an inline object here is unreachable from a test of anything. That is how a header
 * control ships without an accessible name (`NotificationSettingsButton` is separate for
 * the same reason) and, since 20260901000100, how the iOS glass opt-out below could have
 * been added and silently lost.
 */
export const NOTIFICATIONS_HEADER = {
  headerShown: true,
  title: 'Notifications',
  headerBackTitle: 'Back',
  /**
   * **The bubble behind this glyph on iOS was UIKit's, not the app's**
   * (founder device pass, 2026-08-29; Android showed the bare icon).
   *
   * Audited rather than guessed at. There is no disc in this component — PR #62
   * removed the app-owned one — and no `headerBlurEffect` or background anywhere
   * in `rootStackScreenOptions`. What draws it is iOS 26: a custom `headerRight`
   * element reaches `ScreenStackHeaderRightView` as a `UIBarButtonItem`
   * `customView`, and from iOS 26 those items are given a shared glass background
   * in the navigation bar.
   *
   * `hidesSharedBackground` is UIKit's own opt-out for exactly that
   * (`UIBarButtonItem.hidesSharedBackground`), and react-native-screens 4.26 —
   * the version already inside the installed beta binary — plumbs it through.
   * The only way to reach it is the items form: `headerRight` renders the view
   * with no props, while `unstable_headerRightItems` passes the flag per item
   * (`useHeaderConfigProps`). So the same component is handed over twice: as an
   * item on iOS, where the flag has somewhere to land, and as `headerRight`
   * everywhere else, which is what Android and the tests read. Nothing is styled
   * per platform and no native code changes, so this rides an OTA.
   *
   * Where somebody looks the moment they decide they are getting too many of
   * these, which is here rather than back in the Settings list.
   *
   * A glyph rather than the word, which the founder asked for off the device —
   * “Settings” in a navigation bar reads as a second destination competing with
   * the title beside it. And a bell wearing a small gear rather than a bare
   * gear, because a bare gear here claimed to be app settings when it opens
   * notification preferences alone. The words survive for a screen reader,
   * which is where they were doing the work.
   *
   * The `Pressable` is the full 44pt square and the glyph is 24 inside it. Not
   * `hitSlop`: Android clips touches outside a parent's box, so slop around an
   * icon is a target that measures right on iOS and is a 24pt tap on Android
   * (`ActivityRow`, review 29a).
   */
  headerRight: () => <NotificationSettingsButton />,
  unstable_headerRightItems: () => [
    {
      type: 'custom' as const,
      element: <NotificationSettingsButton />,
      hidesSharedBackground: true,
    },
  ],
} as const;

export default function NotificationsScreen() {
  const theme = useTheme();
  const styles = useStyles();
  const profile = useCurrentProfile();
  const router = useRouter();
  const notifications = useNotifications(profile.id);
  const watchlistPost = useWatchlistPost(profile.id);
  const markRead = useMarkNotificationsRead(profile.id);
  const { follow, respondToRequest, busy } = useSocialWrites(profile.id, 'notifications');

  /**
   * **What each comment row's comment turned out to be** (2026-11-22). A generic
   * `comment` row is what the post's owner gets whether the remark was new or a reply to
   * their own comment, so the payload alone called a reply "commented on your …". The
   * comment's `parent_id` says which; `withCommentShape` only ever moves a row towards
   * "replied" when the stored comment proves it, and a comment this reader can no longer
   * see keeps the row's generic sentence. See `useCommentShapes`.
   */
  const fetched = notifications.data;
  const generic = useMemo(
    () =>
      (fetched ?? [])
        .filter((row) => row.kind === 'comment' && !row.commentIsReply && !row.commentIsFollowUp)
        .map((row) => row.commentId)
        .filter((id): id is string => Boolean(id)),
    [fetched],
  );
  const shapes = useCommentShapes(profile.id, generic);
  const rows = useMemo(
    () => (fetched ?? []).map((row) => withCommentShape(row, shapes.data, profile.id)),
    [fetched, shapes.data, profile.id],
  );
  const requests = rows.filter((row) => row.kind === 'follow_request');
  const rest = useMemo(() => rows.filter((row) => row.kind !== 'follow_request'), [rows]);
  /**
   * The founder's diagnosis of this list was that everything ran together — six
   * kinds of event as one undifferentiated column. The fix is rhythm, not
   * furniture: hairline rules between rows (below, in the render) and these three
   * age shelves, which are the only grouping this inbox gets. No tabs, no
   * per-kind categories — the list stays one list, newest first, exactly as
   * `my_notifications` returns it; the shelves just name the fold lines that were
   * already there.
   *
   * **Headings earn their place or disappear.** A single shelf under no requests
   * would be one label captioning the entire screen — noise with nothing to
   * separate — so the headings render only when there are at least two shelves,
   * or a requests section above for the first shelf to mark the end of. That
   * second case is exactly the old behaviour: "Earlier", shown only under
   * requests, was this rule with one shelf.
   */
  const { dataUpdatedAt } = notifications;
  const groupedRest = useMemo(() => {
    // Anchored to the moment the rows arrived rather than to the render — a render
    // must be pure, and the shelf a row sits on should change when the data does,
    // not when an unrelated state update happens to repaint the screen.
    const byAge: Record<InboxSection, Notification[]> = { today: [], week: [], earlier: [] };
    for (const row of rest) byAge[sectionFor(row.createdAt, dataUpdatedAt)].push(row);
    return (Object.keys(SECTION_TITLES) as InboxSection[])
      .map((age) => [age, byAge[age]] as const)
      .filter(([, list]) => list.length > 0);
  }, [rest, dataUpdatedAt]);
  const showHeadings = HONEY || requests.length > 0 || groupedRest.length > 1;
  // Hold the rendered unread set for this focused visit. Changing data or
  // navigating away cannot mark a later server arrival that was never loaded.
  const { mutate: acknowledge } = markRead;
  const unread=useRef(new Set<string>());
  const touched=useRef(new Set<string>());
  const latest=useRef<string[]>([]);
  useLayoutEffect(()=>{
    if (notifications.isPending || notifications.isError) return;
    latest.current=rows.filter(r=>!r.readAt).map(r=>r.id);
    unread.current=new Set(latest.current.filter(id=>!touched.current.has(id)));
  },[rows,notifications.isPending,notifications.isError]);
  useFocusEffect(useCallback(()=>{
    touched.current.clear();
    unread.current=new Set(latest.current);
    return ()=>{
      const ids=[...unread.current];
      unread.current.clear();
      if(ids.length) acknowledge(ids);
    };
  },[acknowledge]));
  function readOne(row:Notification){
    if(row.readAt || !unread.current.delete(row.id)) return;
    touched.current.add(row.id);
    acknowledge([row.id],{onError:()=>{
      touched.current.delete(row.id);
      unread.current.add(row.id);
    }});
  }

  /**
   * Whether the reader already follows the people these rows are about.
   *
   * Asked once for the whole screen rather than per row, and only about the actors
   * whose rows can carry a follow control — `follow_state_with` is security invoker,
   * so it reports the caller's own edges and nothing else, but a list of ids is still
   * a list of ids and there is no reason to send the ones no control depends on.
   *
   * **This list and `relationshipActionFor` have to agree.** Found by independent
   * review of `20260823000100`: `invite_welcome` was added to the follow gate and not
   * here, so the inviter's state was never asked for, `relationships` had nothing under
   * their id, and "nobody has looked" was read as "there is no edge" — which offered
   * Follow on every welcome row, including the overwhelmingly common one where the
   * redemption had already created the follow a second earlier.
   *
   * The two invite rows now *depend* on that answer rather than merely being gated by
   * it: they draw Following or Requested from it, so an id missing here would show a
   * blank where the state should be instead of a wrong offer.
   */
  const CAN_OFFER_FOLLOW: readonly Notification['kind'][] = [
    'follow',
    'invite_welcome',
    // 20260831000100 — the inviter's half of the same acceptance, and it draws the
    // same three states from the same read.
    'invite_joined',
    // 20260827000200 — and added here in the same change as the follow gate, which
    // is the agreement the paragraph above exists to enforce.
    'friendship',
  ];
  const followActors = [
    ...new Set(
      rows
        .filter((row) => CAN_OFFER_FOLLOW.includes(row.kind))
        .map((row) => row.actorId)
        .filter(Boolean),
    ),
  ] as string[];
  /**
   * `keepPrevious`: a newly arrived row changes the actor set and so the query key, and
   * without it every settled Following on the screen would blank while the new set is
   * read. The previous answer has no entry for the new actor, which is exactly how
   * `followerActionFor` and the `resolved` check below know that one row is still being
   * looked up — an absent entry is never read as "no edge" (`useRelationships`).
   */
  const relationships = useRelationships(followActors, profile.id, { keepPrevious: true });
  /** Whether this particular actor's edge has been answered, rather than the read at all. */
  const answeredFor = (actorId: string | null) =>
    Boolean(actorId && relationships.data?.has(actorId));

  const followBack = async (row: Notification) => {
    if (!row.actorId) return;
    // Three states, not two: `relationships` may not have resolved for this actor, and
    // "nobody has looked" is not "there was no edge". Unknown emits nothing
    // (`use-social.ts`).
    const known = relationships.data?.get(row.actorId);
    const result = await follow({
      userId: row.actorId,
      priorState: known === undefined ? 'unknown' : known.following ? 'existing' : 'none',
    });
    if (!result.ok) {
      Alert.alert('Could not follow', result.message);
      return;
    }
    await Promise.all([notifications.refetch(), relationships.refetch()]);
  };

  /**
   * **The follower row's Follow, which now stays on the row** (founder, 2026-12-31).
   *
   * One write per actor at a time, held by a synchronous check rather than by state: two
   * taps inside one frame both see the same render, and `useSocialWrites`' own `busy` is
   * state, so only a synchronous check can refuse the second. The write is held in the
   * session store, not by this screen, so closing and reopening the inbox while it is on
   * its way does not offer Follow again (`beginFollowerWrite`). The control stays disabled
   * until the write has been reconciled — `useSocialWrites` has already refetched on any outcome
   * that might have committed before it returns, and a success refetches again here —
   * so there is never a moment where Follow can be pressed against a stale answer.
   *
   * **Three outcomes, not two** (2026-12-31 review). A refusal proves nothing was written
   * and says so. A confirmed `{status: 'ok', state}` is drawn as that state. Anything else
   * — a reply lost after the request left, or a replay answered `already_applied` with no
   * state — is *unknown*, and the row neither offers Follow again nor claims Following
   * until a read sent after the write has answered for this actor. Cached or retained data
   * cannot settle it: TanStack keeps the last good answer through a failed refetch, and
   * that answer predates the write (`follower-overrides.ts`).
   *
   * What the server said, or did not say, is held as an override until such a read lands,
   * and then retired for good — so an unfollow confirmed later on the profile is never
   * overturned by an old override coming back with a placeholder batch.
   */
  const viewerId = profile.id;
  /**
   * **The answer the follower rows draw from**: this viewer's current answer, or else the
   * last one this viewer actually received. A placeholder is only kept while a new actor
   * batch is pending; if that read *fails*, TanStack drops it, and every settled Following
   * on the screen would blank because one new row could not be looked up. The kept answer
   * is a real read for this account, so its states are safe to keep showing — and its read
   * mark is old, so it can never settle a follow made after it (`follower-overrides.ts`).
   */
  const currentAnswer = answerFor(relationships.data, viewerId);
  const [lastAnswer, setLastAnswer] = useState<{
    viewerId: string;
    answer: NonNullable<typeof currentAnswer>;
  } | null>(null);
  /** Follow writes on their way, held for the session past this screen (`beginFollowerWrite`). */
  const writesInFlight = useSyncExternalStore(
    subscribeFollowerOverrides,
    followerWritesInFlight,
    followerWritesInFlight,
  );
  /**
   * **Held for the signed-in session, not by this screen** (2026-12-31 review, GPT §2): the
   * relationship cache outlives the inbox, so an override that lived here was gone on
   * reopening while the read from before the write was still cached, and Follow came back
   * over a follow that may have landed. See `follower-override-session.ts` for what ends one.
   */
  const heldOverrides = useSyncExternalStore(
    subscribeFollowerOverrides,
    heldFollowerOverrides,
    heldFollowerOverrides,
  );
  /**
   * On each new answer, or a new account, keep the answer if it is this account's. Adjusted
   * during render rather than in an effect (React's "storing information from previous
   * renders").
   */
  const [seenAnswer, setSeenAnswer] = useState<{ data: unknown; viewerId: string }>(() => ({
    data: NOT_SEEN,
    viewerId,
  }));
  if (seenAnswer.data !== relationships.data || seenAnswer.viewerId !== viewerId) {
    setSeenAnswer({ data: relationships.data, viewerId });
    if (currentAnswer) setLastAnswer({ viewerId, answer: currentAnswer });
  }
  const followerAnswer =
    currentAnswer ?? (lastAnswer?.viewerId === viewerId ? lastAnswer.answer : undefined);
  /**
   * What this answer settles is ignored from this render on, so no frame draws a retired
   * override after the read that retired it, and retired in the session store once the
   * render is committed — for good, so no older batch can bring it back on this mount or the
   * next. Another account's store is dropped the same way. The session store is not written
   * during render: its other readers would be told of a change mid-render.
   */
  const overrides = retireSettled(
    overridesFor(heldOverrides ?? noOverrides(viewerId), viewerId),
    viewerId,
    relationships.data,
  );
  useEffect(() => {
    holdFollowerOverrides(followerOverrideSession(), (store) =>
      store ? retireSettled(store, viewerId, relationships.data) : store,
    );
  }, [relationships.data, viewerId]);
  /**
   * Records a write's override, unless the session it was made in has ended since. A store
   * that already belongs to another account is left alone (`withOverride`): the write
   * describes this account's edge, and the store is the next one's. No store is created
   * here: the write claimed one for this account when it started (`beginFollowerWrite`),
   * so an empty store is never this write's to take.
   */
  const holdOverride = (startedIn: number, actorId: string, override: FollowerOverride) =>
    holdFollowerOverrides(startedIn, (store) =>
      store ? withOverride(store, viewerId, actorId, override) : store,
    );

  const followFromRow = async (row: Notification) => {
    const actorId = row.actorId;
    if (!actorId) return;
    // No second write while the first one's outcome is unknown: Retry reads, it never writes.
    if (overrides.byActor[actorId]?.kind === 'unconfirmed') return;
    const startedIn = followerOverrideSession();
    // Nor while one is still on its way, from this mount or an earlier one. Keyed by account
    // as well, so a write in flight for one account never holds the same row for the next.
    const write = beginFollowerWrite(viewerId, actorId);
    if (write === null) return;
    try {
      const known = followerAnswer?.get(actorId);
      let result: SocialWriteResult;
      try {
        result = await follow({
          userId: actorId,
          // The control only offers Follow on an answered read with no edge, so this is
          // 'none' in practice; spelled out so it can never claim more than was known.
          priorState: known === undefined ? 'unknown' : known.following ? 'existing' : 'none',
        });
      } catch (error) {
        // A throw after the request left is as uncertain as a lost reply.
        result = {
          ok: false,
          outcome: 'unknown',
          message: error instanceof Error ? error.message : 'Something went wrong. Try again.',
        };
      }
      /**
       * **Answered after a sign-out: nothing to say, nothing to read** (2026-12-31 review).
       * The account that asked is gone. These `refetch`es outlive the screen — TanStack
       * rebuilds a cleared query from the observer's own options — so a read sent from here
       * would go out as the account now signed in and be cached under this one's keys, where
       * it could also "settle" this write and alert the next account. The `finally` below
       * still releases the write.
       */
      if (startedIn !== followerOverrideSession()) return;
      if (!result.ok && result.outcome === 'refused') {
        Alert.alert('Could not follow', result.message);
        return;
      }
      // Every read sent from here on was sent after the server answered (or failed to).
      const after = relationshipReadMark();
      if (result.ok && result.state) {
        holdOverride(startedIn, actorId, { kind: 'landed', state: result.state, after });
        await Promise.all([notifications.refetch(), relationships.refetch()]);
        return;
      }
      const override = { kind: 'unconfirmed', after } as const;
      holdOverride(startedIn, actorId, override);
      const [fresh] = await Promise.all([
        relationships.refetch(),
        result.ok ? notifications.refetch() : null,
      ]);
      /**
       * Said only once a fresh read proves it: the reply was lost and the read sent after it
       * shows no edge. If that read failed too, the row stays unconfirmed with its Retry and
       * nothing claims either outcome.
       */
      if (
        !result.ok &&
        // Nor if the session ended while that read was out.
        startedIn === followerOverrideSession() &&
        settles(fresh.data, viewerId, actorId, override) &&
        !fresh.data?.get(actorId)?.following
      ) {
        Alert.alert('Could not follow', result.message);
      }
    } finally {
      endFollowerWrite(viewerId, actorId, write);
    }
  };

  /** Where the reader stands with a follower, with an unsettled write's override applied. */
  const followerStandingFor = (actorId: string | null) =>
    actorId
      ? followerStanding(overrides, viewerId, actorId, followerAnswer)
      : { edge: undefined, unconfirmed: false };
  const relationshipReadFailed = relationships.isError && !relationships.isFetching;
  /**
   * **One notice for a failed batch**, not a Retry on every row (2026-12-31 review). Shown
   * while the read has failed and at least one actor has no answer to draw; rows that do
   * have one — a settled state from an earlier read, or a confirmed write — keep it.
   */
  const [batchRetrying, setBatchRetrying] = useState(false);
  const batchUnloaded =
    followActors.some((actorId) => !followerAnswer?.has(actorId)) &&
    // Held while its own Retry runs: a query with no data goes back to pending when it
    // refetches, and the notice would vanish and the list jump for the length of the read.
    (relationships.isError || batchRetrying);
  const retryRelationships = () => {
    // One read per press: ignored while one is already on its way.
    if (relationships.isFetching) return;
    setBatchRetrying(true);
    void relationships.refetch().finally(() => setBatchRetrying(false));
  };

  const { width: windowWidth, fontScale } = useWindowDimensions();
  const followerInline = followerActionFitsInline(windowWidth, fontScale);
  const followerSlotWidth = followerActionWidth(fontScale);
  /**
   * Follower rows whose sentence would be cut short beside the control, at this width and
   * text size. A long name beside the button loses "started following you" to the two-line
   * clamp, so that row puts its control under the sentence instead, where the sentence has
   * the full width it had before. Measured (`SentenceFit`), never guessed from a name's
   * length, and keyed by width and scale so a decision is only ever made at the beside width
   * it was measured at: a row that moved below is not re-measured there and cannot flip back.
   */
  const [crowdedRows, setCrowdedRows] = useState<ReadonlySet<string>>(() => new Set());
  const crowdKey = (rowId: string) => `${rowId}@${windowWidth}x${fontScale}`;
  const markCrowded = (key: string) =>
    setCrowdedRows((current) => (current.has(key) ? current : new Set(current).add(key)));

  const answer = async (row: Notification, approve: boolean) => {
    if (!row.actorId) return;
    const result = await respondToRequest({ userId: row.actorId, approve });
    if (!result.ok) {
      Alert.alert(approve ? 'Could not approve' : 'Could not decline', result.message);
      return;
    }
    await notifications.refetch();
  };

  /**
   * Where the row leads.
   *
   * Every destination comes from `routing.ts` rather than from a condition here. What
   * this replaced was one rule — a recommendation opened the title, everything else
   * opened the actor — with no answer at all for the case that matters: by the time
   * somebody taps a notification, the thing it points at may have been deleted,
   * blocked, or made private. The resolver returns an ordered chain whose last link
   * always survives, so a tap can land on a useful parent but never on a blank screen.
   */
  const openRow = async (row: Notification) => {
    readOne(row);
    const post = row.kind === 'watchlist_social' ? await watchlistPost(row.id) : null;
    if (post === 'cancelled') return;
    const target = post ?? targetFor(row);
    const href = hrefFor(target);

    // Nothing survived. Say so rather than absorbing the tap: a press that does
    // nothing is indistinguishable from one the app missed, and the reader repeats it.
    if (!href || target.kind === 'unavailable') {
      Alert.alert(
        'No longer available',
        target.kind === 'unavailable' ? target.reason : 'This is no longer available.',
      );
      return;
    }
    // The kind of screen, never the path: no id or username reaches the open record.
    recordNotificationOpen({
      notificationId: row.id,
      kind: row.kind,
      channel: 'inbox',
      destination: target.kind,
    });
    router.push(href);
  };

  /** The person on a follow request, which is the same chain by another entry point. */
  const openActor = (row: Notification) => openRow(row);

  /**
   * The follower row's control, in each of its five states.
   *
   * **A sibling of the row's own Pressable, never inside it**, so a press on Follow can
   * only follow and a press on the sentence can only open the profile. The Follow fill is
   * the primary Maroon `FollowControl` uses on the profile; Following and Requested wear
   * its Maroon outline and open the profile the row opens — where unfollowing and
   * withdrawing live, behind their confirmation — and never write anything themselves.
   *
   * All three share one fixed width (`followerActionWidth`), and the box around them is
   * the full 44pt target with the `sm` button's slop inside it, so Android cannot clip
   * the target and the slop cannot reach the neighbouring row.
   */
  const renderFollowerControl = (row: Notification, action: FollowerAction) => {
    const name = row.actorName ?? row.actorUsername ?? 'them';
    const actorId = row.actorId ?? '';
    if (action === 'checking') {
      return (
        <View
          testID="follower-status-checking"
          style={[styles.followerSlotBox, { width: followerSlotWidth }]}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          <ActivityIndicator size="small" color={theme.text.tertiary} />
        </View>
      );
    }
    // The batch notice above the list speaks for a row with no answer, and carries its Retry.
    if (action === 'unloaded') return null;
    if (action === 'unconfirmed') {
      // Under a failed batch the notice's one Retry is this row's too; the row keeps its
      // caption, so it still says which follow is in doubt.
      if (batchUnloaded) return null;
      return (
        <View style={[styles.followerSlotBox, { width: followerSlotWidth }]}>
          <Button
            label="Retry"
            kind="secondary"
            size="sm"
            stretch
            accessibilityHint={`Checks whether your follow of ${name} went through`}
            onPress={retryRelationships}
            disabled={relationships.isFetching}
            disabledReason="Checking again"
          />
        </View>
      );
    }
    if (action === 'follow') {
      const saving = writesInFlight.has(followerWriteKey(viewerId, actorId));
      return (
        <View style={[styles.followerSlotBox, { width: followerSlotWidth }]}>
          <Button
            label="Follow"
            kind="primary"
            size="sm"
            stretch
            accessibilityHint={`Follow ${name}`}
            accessibilityState={{ busy: saving }}
            onPress={() => void followFromRow(row)}
            disabled={saving || busy || relationships.isFetching}
            disabledReason={
              saving
                ? 'Saving your follow'
                : busy
                  ? 'One at a time'
                  : `Checking whether you follow ${name}`
            }
          />
        </View>
      );
    }
    return (
      <View style={[styles.followerSlotBox, { width: followerSlotWidth }]}>
        <Button
          label={action === 'following' ? 'Following' : 'Requested'}
          kind="outline"
          size="sm"
          stretch
          accessibilityHint={hintFor(row)}
          onPress={() => void openRow(row)}
        />
      </View>
    );
  };

  return (
    /**
     * **No top edge** (founder physical finding: a large blank band between the
     * Notifications header and TODAY).
     *
     * The gap was safe-area duplication, not padding. This screen declares
     * `headerShown: true`, and a native-stack header already consumes the status-bar
     * inset before it draws — so `Screen`'s default `['top', 'left', 'right']` added the
     * *same* inset a second time, below the header, as an empty band roughly the height
     * of the status bar. Nothing in this file's own spacing was wrong: `section`'s
     * `space[4]` above the first heading is the same air every other list screen has.
     *
     * `['left', 'right']` rather than `[]`: the horizontal insets still matter in
     * landscape and under a notch, and only the top one is the header's to own. The
     * three other header-bearing screens reached the same place from the other
     * direction (`edges={[]}`, for a full-bleed hero). Nothing moves under the status
     * bar — the header is still there, at its own height, doing that job.
     */
    <Screen includeBottomInset edges={['left', 'right']}>
      <Stack.Screen options={NOTIFICATIONS_HEADER} />

      {notifications.isPending ? (
        <LoadingScreen />
      ) : notifications.isError ? (
        <EmptyState
          kind="couldNotLoad"
          title="Could not load your notifications"
          body="Check your connection and try again."
          action={{ label: 'Try again', onPress: () => void notifications.refetch() }}
        />
      ) : rows.length === 0 ? (
        <EmptyState
          kind="nothingYet"
          title={HONEY ? "All caught up" : "Nothing yet"}
          body="Follows, reactions, comments and recommendations land here."
        />
      ) : (
        <ScrollView contentContainerStyle={styles.page}>
          {requests.length ? (
            <View style={styles.section}>
              <SectionHeader editorial={HONEY} title="Follow requests" />
              {requests.map((row) => (
                <View key={row.id} style={[styles.request, !row.readAt && styles.unread]}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`${row.readAt ? '' : 'Unread. '}${row.actorName}, @${row.actorUsername}, wants to follow you`}
                    accessibilityHint="Opens their profile"
                    onPress={() => openActor(row)}
                    style={styles.person}
                  >
                    <Avatar size="sm" uri={row.actorAvatarUri} name={row.actorName ?? ''} />
                    <View style={styles.personCopy}>
                      <Text variant="callout" numberOfLines={1}>
                        {row.actorName}
                      </Text>
                      <Text variant="caption" tone="tertiary" numberOfLines={1}>
                        @{row.actorUsername} · wants to follow you
                      </Text>
                    </View>
                    <UnreadDot show={!row.readAt} />
                  </Pressable>
                  <View style={styles.answers}>
                    <Button
                      label="Approve"
                      onPress={() => void answer(row, true)}
                      disabled={busy}
                      disabledReason="One at a time"
                    />
                    {/* Declining is silent by design (20260817000200): being told you
                        were turned down is a message nobody chose to send, and it
                        invites exactly the exchange the private setting avoids. */}
                    <Button
                      label="Decline"
                      kind="secondary"
                      onPress={() => void answer(row, false)}
                      disabled={busy}
                      disabledReason="One at a time"
                    />
                  </View>
                </View>
              ))}
            </View>
          ) : null}

          {/* One compact notice for a failed relationship batch, above the rows it is about
              (2026-12-31 review). The whole line is the target, as `RankedSummary`'s. */}
          {batchUnloaded ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Couldn’t load follow status. Retry"
              accessibilityHint="Checks again whether you follow these people"
              accessibilityState={{ disabled: relationships.isFetching, busy: relationships.isFetching }}
              disabled={relationships.isFetching}
              onPress={retryRelationships}
              style={({ pressed }) => [
                styles.batchNotice,
                (pressed || relationships.isFetching) && styles.pressed,
              ]}
              testID="follow-status-notice"
            >
              <Text variant="footnote" tone="secondary">
                Couldn’t load follow status.{' '}
                <Text variant="footnote" tone="action" style={styles.batchRetry}>
                  Retry
                </Text>
              </Text>
            </Pressable>
          ) : null}

          {groupedRest.map(([age, list]) => (
            <View key={age} style={styles.section}>
              {showHeadings ? <SectionHeader editorial={HONEY} title={SECTION_TITLES[age]} /> : null}
              {list.map((row, index) => {
                // The subject, named the way the rest of the app names it: a season
                // says which show it belongs to, because its own title is "Season 2".
                const subject = row.mediaItemId
                  ? compactName({
                      kind: row.mediaKind,
                      title: row.mediaTitle,
                      seriesTitle: row.seriesTitle,
                    })
                  : null;
                // How the row reads, decided once and rendered twice — emphasised on
                // screen, said whole to a screen reader. See `sentenceFor`.
                const sentence = sentenceFor(row, subject);
                const relationshipAction = relationshipActionFor(
                  row,
                  relationships.data?.get(row.actorId ?? ''),
                  answeredFor(row.actorId),
                );
                const standing = followerStandingFor(row.actorId);
                const followerAction = followerActionFor(
                  row,
                  profile.id,
                  standing.edge,
                  relationshipReadFailed,
                  standing.unconfirmed,
                );
                const unconfirmed = followerAction === 'unconfirmed';
                const followerControl = followerAction
                  ? renderFollowerControl(row, followerAction)
                  : null;
                const crowdedKey = crowdKey(row.id);
                const beside =
                  Boolean(followerControl) && followerInline && !crowdedRows.has(crowdedKey);
                /**
                 * A follower sentence with the full row to itself is never clamped: at large
                 * text a long name can need a third line, and cutting "started following
                 * you" is the defect the stacked layout exists to avoid (2026-12-31 review).
                 * Beside the control it keeps its two lines, which `SentenceFit` measures.
                 */
                const sentenceLines = row.kind === 'follow' && !beside ? undefined : 2;

                return (
                  <Fragment key={row.id}>
                    {/* Between rows and only between them: a rule after the last row
                        would underline the section itself, which the heading above the
                        next one already does. Inset to the text edge, so the avatars
                        keep an unbroken left column — the same alignment the follow
                        request rows' full-width rule deliberately does not share,
                        because those are cards with controls and these are lines. */}
                    {index > 0 ? (
                      <View testID="notification-divider" style={styles.divider} />
                    ) : null}
                    <View
                      testID="notification-entry"
                      style={[styles.entry, !row.readAt && styles.unread]}
                    >
                      {/* The follower row's control sits beside the sentence where it
                        fits, as a sibling of the row's Pressable — two targets, never one
                        inside the other — and under the sentence where it does not. */}
                      <View style={beside ? styles.besideRow : undefined}>
                        <Pressable
                          accessibilityRole="button"
                          // The award row is the first actorless sentence: templating a
                          // null actor into the label read "null You earned…" aloud, so
                          // the actor's name joins the sentence only when there is one.
                          accessibilityLabel={`${row.readAt ? '' : 'Unread. '}${
                            row.kind === 'invite_welcome' ? 'Welcome to bingd. ' : ''
                          }${
                            row.kind === 'award_earned'
                              ? // The earned tier, from the same function the row's own
                                // sentence and the Awards sheet read.
                                `You earned ${row.award?.title ?? 'a new Award'}`
                              : row.kind === 'goal_completed' || row.kind === 'goal_reminder_2027' || IMPORT_KINDS.has(row.kind)
                                ? // The second actorless sentence. `verbFor` returns the
                                  // whole clause here, so there is no name to template in
                                  // and no "null" to read aloud.
                                  verbFor(
                                    row.kind,
                                    row.mediaKind,
                                    row.goal,
                                    undefined,
                                    row.importProvider,
                                  )
                                : row.kind === 'watchlist_social'
                                  ? // The people are the cluster, not an actor.
                                    `${clusterPhrase(row.cluster) ?? 'Friends'} ${spokenSentence(sentence)}. Ask what they thought`
                                  : row.kind === 'theatrical_release'
                                    ? `${spokenSentence(sentence)}. On your Watchlist`
                                    : row.kind === 'season_premiere'
                                      ? // Not "On your Watchlist": the reader may have
                                        // only watched the season before it.
                                        `${spokenSentence(sentence)}. ${
                                          availablePhrase(row.availableOn) ??
                                          'Now available in the US'
                                        }`
                                      : `${row.actorName} ${spokenSentence(sentence)}`
                          }${
                            /* Only when the title is *not* already inside the clause.
                               Appending it to "watched 100 Meters with you" is how a
                               screen reader comes to say the film's name twice. */
                            subject && !sentence.subject ? `, ${subject}` : ''
                          }${
                            /* The preview is drawn inside this Pressable, and a label on a
                               Pressable replaces its children rather than joining them —
                               so a line a sighted reader can see would be silent without
                               this. `previewHidden` speaks for itself. */
                            row.preview
                              ? `. ${row.preview}`
                              : row.previewHidden
                                ? '. Contains spoilers'
                                : ''
                          }${unconfirmed ? `. ${UNCONFIRMED_FOLLOW}` : ''}`}
                          // From the same chain the tap uses, so the hint cannot promise a
                          // title and then open a profile.
                          accessibilityHint={hintFor(row)}
                          onPress={() => openRow(row)}
                          style={({ pressed }) => [
                            styles.row,
                            beside && styles.rowBeside,
                            pressed && styles.pressed,
                          ]}
                        >
                          <View style={styles.rowMark} testID="notification-mark">
                            {/* The award's own badge where every other row has a face —
                                nobody did this to the reader, and an empty avatar chip
                                says "somebody unnameable" rather than "your award". */}
                            {IMPORT_KINDS.has(row.kind) ? (
                              // The import's own mark. Nobody did this to the reader; they
                              // started it, so the row carries the thing rather than a face.
                              <View style={styles.goalMark}>
                                <Ionicons
                                  name={
                                    row.kind === 'import_failed'
                                      ? 'alert-circle-outline'
                                      : 'download-outline'
                                  }
                                  size={theme.layout.icon.md}
                                  color={
                                    row.kind === 'import_failed'
                                      ? theme.text.secondary
                                      : theme.semantic.action
                                  }
                                />
                              </View>
                            ) : row.kind === 'goal_completed' || row.kind === 'goal_reminder_2027' ? (
                              // The same flag the feed row leads with, at avatar size. An
                              // empty avatar chip would say "somebody unnameable" where the
                              // truth is that nobody did this to them.
                              <View style={styles.goalMark}>
                                <Ionicons
                                  name="flag"
                                  size={theme.layout.icon.md}
                                  color={theme.semantic.action}
                                />
                              </View>
                            ) : row.kind === 'award_earned' && row.award ? (
                              <AwardBadge
                                badge={badgeFor(row.award.key, row.award.tierKey)}
                                earned
                                size={theme.layout.avatar.sm}
                              />
                            ) : row.kind === 'watchlist_social' ? (
                              // The first friend's face: the row is about people, and the one
                              // who started it is who the reader most likely recognises.
                              <Avatar
                                size="sm"
                                uri={row.cluster?.actors[0]?.avatarUri ?? null}
                                name={row.cluster?.actors[0]?.name ?? ''}
                              />
                            ) : row.kind === 'theatrical_release' ? (
                              // About a film, not a person: the film's mark, not an empty face.
                              <View style={styles.goalMark}>
                                <Ionicons
                                  name="film-outline"
                                  size={theme.layout.icon.md}
                                  color={theme.semantic.action}
                                />
                              </View>
                            ) : row.kind === 'season_premiere' ? (
                              // The same, for a season: the show's mark, not an empty face.
                              <View style={styles.goalMark}>
                                <Ionicons
                                  name="tv-outline"
                                  size={theme.layout.icon.md}
                                  color={theme.semantic.action}
                                />
                              </View>
                            ) : (
                              <Avatar
                                size="sm"
                                uri={row.actorAvatarUri}
                                name={row.actorName ?? ''}
                              />
                            )}
                          </View>
                          <View style={styles.rowCopy} testID="notification-copy">
                            {/* The welcome is the one row whose sentence does not begin
                              with the actor. It is the first thing a new account ever
                              sees, so it greets before it reports, and the inviter's
                              name still carries the emphasis every other row gives the
                              person who did something.

                              The emoji lives here and not in `verbFor`, which supplies
                              the spoken label — "party popper" in the middle of that
                              sentence helps nobody, and the celebration is the part
                              that survives being dropped. */}
                            {row.kind === 'invite_welcome' ? (
                              <Text variant="callout" numberOfLines={2}>
                                <Text variant="callout" tone="secondary">
                                  Welcome to bingd.{' '}
                                </Text>
                                <Text variant="callout">{row.actorName}</Text>
                                <Text variant="callout" tone="secondary">
                                  {' '}
                                  invited you 🎉
                                </Text>
                              </Text>
                            ) : row.kind === 'award_earned' ? (
                              /* The congratulations, named: "You earned Whisper 🎉" — the
                               founder's copy. The award takes the emphasis every other row
                               gives the actor, because it is the subject; the emoji stays
                               out of the spoken label, same as the welcome's.

                               **The name is the tier that was earned** (2026-08-29), from
                               `awardAnnouncement` — the same function the feed post and the
                               Awards sheet row read. It was `payload.award_name`, the
                               track's family name, which is how the founder came to be
                               congratulated for "Comment Gremlin" and then find a row
                               headed "Whisper". */
                              <Text variant="callout" numberOfLines={2}>
                                <Text variant="callout" tone="secondary">
                                  You earned{' '}
                                </Text>
                                <Text variant="callout">{row.award?.title ?? 'a new Award'}</Text>
                                <Text variant="callout" tone="secondary">
                                  {' '}
                                  🎉
                                </Text>
                              </Text>
                            ) : IMPORT_KINDS.has(row.kind) ? (
                              /* The same headline the push and the import screen use. */
                              <Text variant="callout" numberOfLines={2}>
                                {verbFor(
                                  row.kind,
                                  undefined,
                                  undefined,
                                  undefined,
                                  row.importProvider,
                                )}
                              </Text>
                            ) : row.kind === 'goal_reminder_2027' ? (
                              <Text variant="callout">{verbFor(row.kind, null, null)}</Text>
                            ) : row.kind === 'goal_completed' ? (
                              /* "You hit your 2026 Movies goal 🎉" — the founder's copy.
                               The goal takes the emphasis every other row gives the actor,
                               because it is the subject; the emoji stays out of the spoken
                               label for the same reason the welcome's and the award's do. */
                              <Text variant="callout" numberOfLines={2}>
                                <Text variant="callout" tone="secondary">
                                  You hit your{' '}
                                </Text>
                                <Text variant="callout">
                                  {row.goal
                                    ? `${row.goal.year} ${GOAL_LABEL[row.goal.category]}`
                                    : 'annual'}{' '}
                                  goal
                                </Text>
                                <Text variant="callout" tone="secondary">
                                  {' '}
                                  🎉
                                </Text>
                              </Text>
                            ) : row.kind === 'watchlist_social' ? (
                              /* "Ravi, Eric and 4 others watched Dune", then "On your
                               Watchlist" underneath. The people take the emphasis an actor
                               gets, and the count is read now, so it grows with the row. */
                              <Text variant="callout" numberOfLines={2}>
                                <Text variant="callout">{clusterPhrase(row.cluster) ?? 'Friends'}</Text>
                                <Text
                                  variant="callout"
                                  tone="secondary"
                                >{` ${sentence.lead}`}</Text>
                                {sentence.subject ? (
                                  <Text variant="callout">{` ${sentence.subject}`}</Text>
                                ) : null}
                              </Text>
                            ) : row.kind === 'theatrical_release' ? (
                              /* "Dune: Part Three opens Fri, May 16". The date is rendered
                               from the payload at read time, so a row opened after the day
                               says "opened" rather than something untrue. */
                              <Text variant="callout" numberOfLines={2}>
                                {sentence.subject ? (
                                  <Text variant="callout">{sentence.subject}</Text>
                                ) : null}
                                <Text
                                  variant="callout"
                                  tone="secondary"
                                >{` ${sentence.tail ?? ''}`}</Text>
                              </Text>
                            ) : row.kind === 'season_premiere' ? (
                              /* "Severance, Season 3", the season alone on the line: the
                               date it became available is the line under it, read now. */
                              <Text variant="callout" numberOfLines={2}>
                                {sentence.subject ?? sentence.lead}
                              </Text>
                            ) : row.kind === 'friendship' && row.mutual ? (
                              /* The mutual acceptance is the other sentence that does not
                               begin with the actor: it is about the pair, and "You and
                               Abisola are now friends" is the founder's copy for it. The
                               one-way case falls through to the ordinary shape, where
                               `verbFor` says "now follows you". */
                              <Text variant="callout" numberOfLines={2}>
                                <Text variant="callout" tone="secondary">
                                  You and{' '}
                                </Text>
                                <Text variant="callout">{row.actorName}</Text>
                                <Text variant="callout" tone="secondary">
                                  {' '}
                                  are now friends
                                </Text>
                              </Text>
                            ) : (
                              /**
                               * The ordinary shape, and since 2026-08-29 it is what draws
                               * every row that names a title: "Suraj commented on your
                               * Marty Supreme watch", "Suraj watched 100 Meters with you",
                               * "Suraj ranked The Martian from your recommendation".
                               *
                               * Four inline special cases used to live here, two of them
                               * with matching branches in the accessibility label above.
                               * `sentenceFor` is those cases as data, so the emphasis and
                               * the spoken string cannot disagree — the title takes the
                               * same weight the actor does, because the sentence is about
                               * the two of them and the thing.
                               *
                               * Two lines, so a long season name wraps rather than eating
                               * the tail of the sentence.
                               */
                              <Text variant="callout" numberOfLines={sentenceLines}>
                                {ordinarySentence(row.actorName, sentence)}
                              </Text>
                            )}
                            {unconfirmed ? (
                              <Text
                                variant="caption"
                                tone="secondary"
                                testID="follower-unconfirmed"
                              >
                                {UNCONFIRMED_FOLLOW}
                              </Text>
                            ) : null}
                            {beside ? (
                              <SentenceFit onCrowded={() => markCrowded(crowdedKey)}>
                                {ordinarySentence(row.actorName, sentence)}
                              </SentenceFit>
                            ) : null}
                            {/* The title on its own line rather than after a separator.
                              "Suraj recommended a movie" and then "Inception" is the
                              founder's shape, and it is also what stops a long name
                              pushing the verb off the row. Not on a fulfilment, whose
                              sentence already carries the title inline. */}
                            {subject && !sentence.subject ? (
                              <Text variant="callout" tone="secondary" numberOfLines={1}>
                                {subject}
                              </Text>
                            ) : null}
                            {/**
                             * **What was actually said** (founder, 2026-08-30).
                             *
                             * "Ravi commented on your activity" does not tell you whether
                             * to open it. One line does.
                             *
                             * `numberOfLines={1}` is a shape contract as much as a style:
                             * a comment is up to a thousand characters, and a row that
                             * grew with it would break the scan rhythm of the whole
                             * inbox. The server sends at most 140, so this is the last of
                             * two bounds rather than the only one.
                             *
                             * **The text is never withheld here**, and that is deliberate:
                             * a spoiler-marked or retracted comment arrives as `preview:
                             * null` from `my_notifications`, so there is no string in this
                             * component to leak. `previewHidden` is the server saying
                             * *why*, and "Contains spoilers" is a useful thing to know
                             * before tapping — where an absent second line reads as a
                             * rendering bug.
                             *
                             * Caption rather than callout, so it sits under the sentence
                             * as context and does not compete with it.
                             */}
                            {/**
                             * **What was actually achieved**, on the two actorless rows
                             * (founder, 2026-08-29).
                             *
                             * "You earned Whisper 🎉" does not say what Whisper was for,
                             * and the feed row beside it used to answer with "Bronze",
                             * which says less. Both lines now come from the same two
                             * functions the feed reads — `awardAnnouncement` off the
                             * canonical thresholds, `goalAchievement` off the target the
                             * completion froze — so the inbox and the feed cannot quote
                             * different numbers for one event.
                             *
                             * Caption and secondary, in the slot a comment preview uses
                             * on the rows that have one: these two never do.
                             */}
                            {row.kind === 'award_earned' && row.award?.achievement ? (
                              <Text variant="caption" tone="secondary" numberOfLines={1}>
                                {row.award.achievement}
                              </Text>
                            ) : row.kind === 'goal_completed' && row.goal ? (
                              <Text variant="caption" tone="secondary" numberOfLines={1}>
                                {goalAchievement(row.goal.category, row.goal.target)}
                              </Text>
                            ) : row.kind === 'watchlist_social' ||
                              row.kind === 'theatrical_release' ? (
                              <Text variant="caption" tone="secondary" numberOfLines={1}>
                                {row.kind === 'watchlist_social' ? 'Ask what they thought' : 'On your Watchlist'}
                              </Text>
                            ) : row.kind === 'season_premiere' ? (
                              // When, rather than why: a season premiere is for a reader
                              // who saved the show or watched the season before, and the
                              // row does not claim to know which.
                              <Text variant="caption" tone="secondary" numberOfLines={1}>
                                {availablePhrase(row.availableOn) ?? 'Now available in the US'}
                              </Text>
                            ) : null}
                            {row.preview ? (
                              <Text variant="caption" tone="secondary" numberOfLines={1}>
                                {row.preview}
                              </Text>
                            ) : row.previewHidden ? (
                              <Text variant="caption" tone="tertiary" numberOfLines={1}>
                                Contains spoilers
                              </Text>
                            ) : null}
                            {/* "2d ago" rather than "23/08/2026". Recency is half of what
                              an inbox row is telling you, and a bare date makes the
                              reader do the subtraction — the same argument the
                              recommendations list already settled, through the same
                              helper so the two cannot drift. */}
                            <Text variant="caption" tone="tertiary">
                              {relativeTime(row.createdAt)}
                            </Text>
                          </View>
                          <UnreadDot show={!row.readAt} />
                        </Pressable>
                        {beside ? (
                          <View style={styles.followerBeside} testID="follower-action-beside">
                            {followerControl}
                          </View>
                        ) : null}
                      </View>
                      {followerControl && !beside ? (
                        <View style={styles.followerBelow} testID="follower-action-below">
                          {followerControl}
                        </View>
                      ) : null}
                      {/* The relationship control, on the rows that name somebody the
                        reader has an edge to or could have one to, and nowhere else.

                        **On `friendship` it is still an offer that disappears once
                        taken.** `follow` has its own persistent control above
                        (`followerActionFor`), which reports Following or Requested
                        instead of vanishing (founder, 2026-12-31).

                        **On the two invite rows it is a statement.** Those rows exist
                        to introduce two accounts, and `redeem_invite` creates the
                        follow as part of acceptance — so a control that hides itself
                        once an edge exists hid itself on essentially every welcome ever
                        drawn, and the row that is *about* a connection said nothing
                        about it. It now reads Following or Requested from
                        `follow_state_with`, which is the same truth `FollowControl`
                        draws on the profile.

                        Settled states wear the maroon outline and the offer keeps the
                        secondary fill, which is the hierarchy `FollowControl` and the
                        recommendation requests sheet already share. They are not dead
                        controls: they open the profile the row opens, which is where
                        unfollowing and withdrawing live — deliberately not here, since
                        an inbox row is a bad place to end a relationship by mis-tap.

                        **"Follow back" is wrong on a welcome**: the inviter never
                        followed them, so there is nothing to return. It is right on a
                        join, where the invitee has just followed the inviter. */}
                      {relationshipAction ? (
                        <View style={styles.rowAction}>
                          <Button
                            label={relationshipAction.label}
                            kind={relationshipAction.actionable ? 'secondary' : 'outline'}
                            size="sm"
                            hitSlop={theme.space[2]}
                            accessibilityHint={
                              relationshipAction.actionable
                                ? `Follow ${row.actorName ?? 'them'}`
                                : hintFor(row)
                            }
                            onPress={() =>
                              relationshipAction.actionable
                                ? void followBack(row)
                                : openRow(row)
                            }
                            disabled={busy && relationshipAction.actionable}
                            disabledReason="One at a time"
                          />
                        </View>
                      ) : null}
                      {/**
                       * **Rank, on a watched-with row for a title the reader has not
                       * placed** (founder, 2026-08-30).
                       *
                       * Somebody has just said they watched this with you; the useful
                       * next act is to place it, and before this the row was a sentence
                       * with nothing to do about it. In the same grammar as Follow back
                       * — a small secondary button in the row's action slot — because
                       * it is the same kind of thing: one optional act, offered where
                       * the news arrives.
                       *
                       * **It opens the title page and not the ranking sheet**, which is
                       * the founder's instruction and not a shortcut. A notification is
                       * a claim about something that may have happened days ago;
                       * dropping the reader straight into a comparison session from a
                       * Bell tap is a modal state entered by accident. The title page's
                       * own Rank button is what takes the next step, and it is where
                       * every ranking in this app begins.
                       *
                       * The same destination the row itself already has, so this is a
                       * second door onto one place rather than a second behaviour —
                       * which is also why it is `openRow` and not a route built here.
                       *
                       * `canRankFromRow` reads `viewerRanked`, resolved server-side in
                       * the read that drew the row. So the control disappears on the
                       * next refetch after they rank it, with nothing to invalidate.
                       */}
                      {canRankFromRow(row) ? (
                        <View style={styles.rowAction}>
                          <Button
                            label="Rank"
                            kind="secondary"
                            size="sm"
                            hitSlop={theme.space[2]}
                            accessibilityHint="Opens the title, where you can rank it"
                            onPress={() => openRow(row)}
                          />
                        </View>
                      ) : null}
                    </View>
                  </Fragment>
                );
              })}
            </View>
          ))}
        </ScrollView>
      )}
    </Screen>
  );
}

/**
 * Unread, as a mark rather than as a colour alone.
 *
 * The tinted row is the thing somebody notices while scanning; the dot is what makes it
 * readable for anyone who cannot see the tint, and the word "Unread" opens the label
 * for anyone who is listening rather than looking. Three signals for one bit of state,
 * which is the accessibility rule the score system already follows.
 */
/** The ordinary sentence's spans: the actor, the verb, and the title or tail if there is one. */
function ordinarySentence(
  actorName: string | null,
  sentence: InboxSentence,
) {
  return (
    <>
      <Text variant="callout">{actorName}</Text>
      <Text variant="callout" tone="secondary">{` ${sentence.lead}`}</Text>
      {sentence.subject ? <Text variant="callout">{` ${sentence.subject}`}</Text> : null}
      {sentence.tail ? (
        <Text variant="callout" tone="secondary">{` ${sentence.tail}`}</Text>
      ) : null}
    </>
  );
}

/**
 * Says whether a follower row's sentence fits its two lines beside the control.
 *
 * Two invisible copies at the sentence's own width, one clamped to two lines and one not.
 * If the unclamped copy is taller, the visible sentence is being cut, and `onCrowded` moves
 * the control under it. Hidden from touch and from screen readers; it draws nothing.
 */
type Size = { width: number; height: number };

function SentenceFit({ children, onCrowded }: { children: ReactNode; onCrowded: () => void }) {
  const styles = useStyles();
  const sizes = useRef<{ clamped?: Size; full?: Size }>({});
  /**
   * Judged only on a real layout: both copies at the same, non-zero width. A screen held
   * under another in a stack can report a zero-width layout, where every sentence is taller
   * than two lines, and a decision made there would stick.
   */
  const check = () => {
    const { clamped, full } = sizes.current;
    if (!clamped || !full || clamped.width <= 0 || Math.abs(clamped.width - full.width) > 0.5)
      return;
    if (full.height > clamped.height + 1) onCrowded();
  };
  return (
    <View
      testID="follower-sentence-measure"
      style={styles.sentenceMeasure}
      pointerEvents="none"
      accessibilityElementsHidden
      aria-hidden
      importantForAccessibility="no-hide-descendants"
    >
      <Text
        testID="follower-sentence-clamped"
        variant="callout"
        numberOfLines={2}
        onLayout={(event) => {
          sizes.current.clamped = event.nativeEvent.layout;
          check();
        }}
      >
        {children}
      </Text>
      <Text
        testID="follower-sentence-full"
        variant="callout"
        onLayout={(event) => {
          sizes.current.full = event.nativeEvent.layout;
          check();
        }}
      >
        {children}
      </Text>
    </View>
  );
}

function UnreadDot({ show }: { show: boolean }) {
  const styles = useStyles();
  if (!show) return null;
  return (
    <View
      style={styles.dot}
      accessibilityElementsHidden
      importantForAccessibility="no"
      testID="unread-dot"
    />
  );
}

const useStyles = createThemedStyles((theme) => ({
  sentenceMeasure: { position: 'absolute', left: 0, right: 0, top: 0, opacity: 0 },
  page: { paddingBottom: theme.space[10] },
  /** The failed-batch notice: one footnote line at the text gutter, a full 44pt target. */
  batchNotice: {
    minHeight: theme.layout.minTapTarget,
    justifyContent: 'center',
    paddingHorizontal: theme.layout.gutter,
    paddingTop: theme.space[3],
  },
  batchRetry: { fontFamily: theme.typography.headline.fontFamily },
  /**
   * A square the size of the minimum target, with the glyph centred in it. The
   * negative right margin pulls the box back to the bar's own edge — by exactly the
   * slack the square adds around the glyph, which is what centres the *glyph* on the
   * position the bar means. The old pull was a spacing token (12) rather than the
   * slack (10), so the glyph sat two points past the edge and read as off-centre.
   */
  gear: {
    width: theme.layout.minTapTarget,
    height: theme.layout.minTapTarget,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: -(theme.layout.minTapTarget - theme.layout.icon.md) / 2,
  },
  gearPressed: { opacity: 0.6 },
  /**
   * The glyph's own box, so the gear's absolute offsets measure from the bell rather than
   * from the 44pt touch square around it. The translate is half the gear's overhang, so
   * the *combined* glyph — bell plus the gear poking past its lower-right corner —
   * centres in the touch square rather than the bell alone.
   */
  bellWrap: {
    width: theme.layout.icon.md,
    height: theme.layout.icon.md,
    alignItems: 'center',
    justifyContent: 'center',
    transform: [{ translateX: -GEAR_OVERHANG.x / 2 }, { translateY: -GEAR_OVERHANG.y / 2 }],
  },
  /**
   * The gear, riding the bell's lower-right shoulder directly — no disc behind it. The
   * founder's device read the old Paper bubble as a badge background; the plug below is
   * not that, and is deliberately smaller than the gear rather than larger.
   */
  gearGlyph: {
    position: 'absolute',
    right: -GEAR_OVERHANG.x,
    bottom: -GEAR_OVERHANG.y,
  },
  /**
   * Behind the gear's hole and nothing more.
   *
   * Centred on the same point as the glyph and sized to roughly the hole's diameter —
   * `settings-sharp`'s inner circle is about a third of its box — so it cannot show
   * past the teeth at any density. `surface.base` because that is what a navigation bar
   * paints; the gear sits on the header's own ground, not on the bell.
   */
  gearPlug: {
    position: 'absolute',
    // Centred on the gear, stated as such: the glyph's own hole is centred to within a
    // unit, so anything else here would be correcting an offset that does not exist.
    right: -GEAR_OVERHANG.x + (GEAR_BADGE_SIZE - GEAR_PLUG_SIZE) / 2,
    bottom: -GEAR_OVERHANG.y + (GEAR_BADGE_SIZE - GEAR_PLUG_SIZE) / 2,
    width: GEAR_PLUG_SIZE,
    height: GEAR_PLUG_SIZE,
    borderRadius: GEAR_PLUG_SIZE / 2,
    backgroundColor: theme.surface.base,
  },
  unread: { backgroundColor: theme.surface.raised },

  dot: {
    width: 8,
    height: 8,
    borderRadius: theme.radius.full,
    backgroundColor: theme.semantic.action,
    ...(HONEY ? { marginTop: (theme.typography.callout.lineHeight - 8) / 2 } : null),
  },
  section: { paddingTop: theme.space[4], gap: theme.space[1] },
  /**
   * The rule between rows: the house hairline (`ActivityRow`, the Settings list),
   * inset to where the sentences begin so the avatar column stays unbroken. Drawn
   * as its own element rather than a border, because a border cannot be inset and
   * a full-bleed rule under every row is the "sea of boxes" this pass was told to
   * avoid — the line separates the text, and the faces separate themselves.
   */
  divider: {
    height: StyleSheet.hairlineWidth * 2,
    backgroundColor: theme.border.hairline,
    marginLeft: theme.layout.gutter + theme.layout.avatar.sm + theme.space[3],
  },
  // The tint belongs to the whole entry, including a Follow back button underneath,
  // or the unread state would stop halfway down the row it describes.
  // BI3 review: lines, not cards. A raised card on every entry was the unread tint's own
  // colour, so a read row and an unread one looked alike; the owner's inbox is flat rows,
  // thin rules between them and the dot (with this tint) on what is new.
  entry: { gap: theme.space[1] },
  request: {
    paddingHorizontal: theme.layout.gutter,
    paddingVertical: theme.space[3],
    gap: theme.space[3],
    borderBottomWidth: StyleSheet.hairlineWidth * 2,
    borderBottomColor: theme.border.hairline,
  },
  person: { flexDirection: 'row', alignItems: 'center', gap: theme.space[3] },
  /**
   * A row's own action, aligned under the sentence it belongs to.
   *
   * `answers` is shared with the follow-request block, which sits inside `request` and
   * inherits that block's gutter — so the same style read as inset there and flush
   * against the screen edge here, under an avatar indented by 16. This one states its
   * own inset: gutter, plus the avatar, plus the row's gap, which is exactly where the
   * text above it starts. `flexDirection: 'row'` keeps the button its label's width
   * rather than the screen's.
   */
  rowAction: {
    flexDirection: 'row',
    paddingLeft: theme.layout.gutter + theme.layout.avatar.sm + theme.space[3],
    paddingRight: theme.layout.gutter,
    paddingBottom: theme.space[2],
  },
  /**
   * The follower row with its control beside the sentence: the row's Pressable takes what
   * is left and the control is centred on the whole text block, sentence and time alike.
   */
  besideRow: { flexDirection: 'row', alignItems: 'center', gap: theme.space[3] },
  // The Pressable's own trailing gutter moves to the control, which is now the row's end.
  rowBeside: { flex: 1, paddingRight: 0 },
  followerBeside: { paddingRight: theme.layout.gutter },
  /**
   * Under the sentence on a narrow window or at large text, at the text's leading edge —
   * the inset `rowAction` states for the same reason.
   */
  followerBelow: {
    flexDirection: 'row',
    paddingLeft: theme.layout.gutter + theme.layout.avatar.sm + theme.space[3],
    paddingRight: theme.layout.gutter,
    paddingBottom: theme.space[1],
  },
  /**
   * The full 44pt target as the control's own box: the 36pt `sm` button is centred in it
   * and its 4pt slop stays inside, so Android cannot clip it and it cannot reach the row
   * above or below. The width is set per text scale (`followerActionWidth`).
   */
  followerSlotBox: {
    minHeight: theme.layout.minTapTarget,
    maxWidth: '100%',
    justifyContent: 'center',
    alignItems: 'stretch',
  },
  personCopy: { flex: 1, gap: 2 },
  answers: { flexDirection: 'row', gap: theme.space[3] },
  // The avatar slot, holding a glyph instead of a face for the one actorless kind that
  // has no badge of its own to draw.
  goalMark: {
    width: theme.layout.avatar.sm,
    height: theme.layout.avatar.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  row: {
    flexDirection: 'row',
    // Honey: the mark beside the first line of a long event, not the middle of all of it.
    alignItems: HONEY ? 'flex-start' : 'center',
    gap: theme.space[3],
    minHeight: theme.layout.rowMinHeight,
    paddingHorizontal: theme.layout.gutter,
    paddingVertical: theme.space[2],
  },
  // Match the picture to the top of the first line's letters, including wrapped events.
  rowMark: {
    marginTop: HONEY
      ? Math.max(0, Math.round((theme.typography.callout.lineHeight - theme.typography.callout.fontSize) / 2))
      : 0,
  },
  rowCopy: {
    flex: 1,
    gap: 2,
    ...(HONEY ? { marginBottom: theme.space[1] } : null),
  },
  pressed: { opacity: 0.7 },
}));
