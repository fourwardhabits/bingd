import {ReviewPreview} from '@/features/profile/ReviewPreview';
import { Stack, useLocalSearchParams, useNavigation, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';

import { RankingBatchSheet } from '@/features/feed/RankingBatchSheet';
import { WatchlistGroupSheet } from '@/features/feed/WatchlistGroupSheet';
import { batchMedium } from '@/features/ranking/RankedSummary';
import { useCurrentProfile } from '@/features/auth';
import { AwardsSheet } from '@/features/awards/AwardsSheet';
import { ProfileAwards } from '@/features/awards/ProfileAwards';
import { useLoggedCollection } from '@/features/collection/use-collection';
import { shouldMask, useWatched } from '@/features/collection/use-watched';
import { activityMetadata, activitySentence, watchLabel } from '@/features/feed/activity';
import { CommentSheet } from '@/features/feed/CommentSheet';
import { useCommentCounts } from '@/features/feed/use-comments';
import { feedItems, useActorActivity, type FeedItem } from '@/features/feed/use-feed';
import { ActivityPageFooter } from '@/features/feed/ActivityPageFooter';
import { activityLead } from '@/features/feed/ActivityLead';
import { isNearEnd } from '@/features/feed/near-end';
import { ReportSheet } from '@/features/moderation/ReportSheet';
import { FollowControl } from '@/features/profile/FollowControl';
import { FollowListSheet } from '@/features/profile/FollowListSheet';
import { RankedTitlesSheet } from '@/features/profile/RankedTitlesSheet';
import { AVATAR_MEET, ProfileCover } from '@/features/profile/ProfileCover';
import { ProfileIdentity } from '@/features/profile/ProfileIdentity';
import { useCoverCandidates } from '@/features/profile/use-cover-candidates';
import { useProfileCover } from '@/features/profile/use-profile-cover';
import { ProfileActions } from '@/features/profile/ProfileActions';
import { ProfileMenu } from '@/features/profile/ProfileMenu';
import { ProfileLists } from '@/features/lists/ProfileLists';
import { ProfileWatchlist } from '@/features/profile/ProfileWatchlist';
import { TopRanked } from '@/features/profile/TopRanked';
import {
  useProfileIdentity,
  useProfileNotes,
  usePublicProfile,
} from '@/features/profile/use-public-profile';
import {
  noRelationship,
  useMyBlocks,
  useRelationships,
  useSocialWrites,
} from '@/features/profile/use-social';
import { MatchExplainer, MatchLine } from '@/features/profile/MatchExplainer';
import { tasteMatchLine, useTasteMatch } from '@/features/profile/use-taste-match';
import { posterUri } from '@/lib/images';
import { compactName } from '@/lib/titles';
import {
  ActivityRow,
  EmptyState,
  LoadingScreen,
  Screen,
  SectionHeader,
  SpoilerNote,
  Text,
  TextAction,
  TitleRow,
} from '@/ui/components';
import { theme } from '@/ui/tokens';
import { HONEY } from '@/ui/tokens/wine';

/**
 * Somebody else's profile — `https://bingd.app/u/<username>`.
 *
 * The founder's device test found the profile was not yet a social one, and set the
 * question it has to answer: *what does this person like, and what have they thought
 * about films and TV.* So the page leads with the artwork of their best titles, then
 * their ranked lists, their notes, and what they have been doing — in that order,
 * because the first is the only one that reads at a glance.
 *
 * Nothing here decides who may see what. Every read is one the schema already
 * authorises: `public_profiles` is a `security_invoker` view, `rankings_read` is
 * `can_i_view`, and notes come through `public_notes`, which returns a row only if
 * its author made it public and the viewer may see them. A private account the viewer
 * does not follow resolves to nothing, and that is deliberately indistinguishable
 * from a username that was never taken (PRD §16).
 *
 * Notes carry the spoiler rules with them, resolved against *this* viewer's watched
 * set — so somebody who has seen Season 1 still gets Season 2 masked.
 */
export default function PublicProfileScreen() {
  const { username, awards: awardsParam } = useLocalSearchParams<{
    username: string;
    awards?: string;
  }>();
  const viewer = useCurrentProfile();
  const router = useRouter();
  const navigation = useNavigation();
  const [commentsFor, setCommentsFor] = useState<string | null>(null);
  /** The grouped ranking post whose titles are open, if any (20261020000100). */
  const [watchlistGroupFor, setWatchlistGroupFor] = useState<string | null>(null);
  const [rankingBatchFor, setRankingBatchFor] = useState<{
    id: string;
    medium: string;
    /** Whose group it is, so the sheet can show their reviews of its titles. */
    actorId?: string;
  } | null>(
    null,
  );
  // Mounted only while open, as on the own profile: it reads nine things when it
  // mounts, and one that stayed mounted would read them on every visit to anybody.
  //
  // `?awards=1` opens it on arrival — the profile tab's own idiom (20260828000100),
  // here for the feed's award rows: "Ada earned Movie Muncher" lands on Ada's
  // Awards, not on Ada's profile with one more tap to guess. Read at mount AND
  // consumed on change (review 67, Major 1): Expo Router can reuse a mounted
  // dynamic route, and an initial-state-only read would leave a second award tap
  // updating the param and opening nothing. The effect opens per fresh arrival and
  // clears the param, so a closed sheet stays closed until the next arrival sets
  // it again.
  //
  // **A request, held for the handle it was made on** (L1k). It opens the sheet only over
  // a profile this viewer can read (`profile.data`), and the sheet reads that profile's id
  // only. It used to mount whatever the read came to, so a private account (an identity
  // and no profile), an account the viewer blocked, and a missing handle all drew bingd
  // Awards, the private one reading that account's award facts by its identity id. While
  // the profile is loading the request waits; once the read has settled without a
  // readable profile, or the route has moved to another handle, it is dropped. Spent
  // either way: a refusal does not come back after an Unblock or a refetch.
  const [awardsFor, setAwardsFor] = useState<string | null>(
    awardsParam === '1' ? (username ?? null) : null,
  );
  const setAwardsOpen = (open: boolean) => setAwardsFor(open ? (username ?? null) : null);
  useEffect(() => {
    if (awardsParam === '1') {
      // URL-driven, consumed on arrival — the profile tab's exact pattern and
      // the same rule carve-out (see its comment).
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setAwardsFor(username ?? null);
      // This screen's own setParams, not the router's: a launch at /u/anna?awards=1 mounts
      // this route before the root navigator is ready, and `router.setParams` threw there
      // (C16; PublicAwardsLinkRouter.test.tsx). The tabs do the same (L1h).
      navigation.setParams({ awards: undefined } as never);
    }
  }, [awardsParam, navigation, username]);
  // Which review's reason sheet is open, by `user_media.id`.
  const [reportingReview, setReportingReview] = useState<string | null>(null);
  /** Which of the two people lists is open, if either. One sheet, so one piece of state. */
  const [followList, setFollowList] = useState<'followers' | 'following' | null>(null);
  // Which ranked-title count is open as a list, if any — Movies or TV seasons.
  const [titleList, setTitleList] = useState<'movies' | 'tv_seasons' | null>(null);
  // Whether the Match explanation is open. Its own state rather than a mode of the
  // sheets above, because it can be opened from a profile whose lists are also open.
  const [matchOpen, setMatchOpen] = useState(false);

  const profile = usePublicProfile(username ?? null);
  /**
   * Identity, asked for **every** profile rather than only the ones that come back
   * empty.
   *
   * Two reasons, and the second is the load-bearing one. It removes a wait: the
   * fallback surface is ready the moment the readable one is known to be absent,
   * instead of starting a second round trip at that point. And it removes a
   * disclosure: a request issued only for private accounts would report somebody's
   * visibility setting to anybody watching the network, which is precisely what the
   * server-side design of `profile_identity` avoids by answering for public accounts
   * too. Cheap — one indexed row on a handle.
   */
  const identity = useProfileIdentity(username ?? null);
  // The readable profile when there is one, the identity when there is not. Both name
  // the same account; only one of them can be read.
  const subjectId = profile.data?.id ?? identity.data?.id ?? '';
  const notes = useProfileNotes(profile.data?.id ?? null);
  const watched = useWatched(viewer.id);
  const activity = useActorActivity(profile.data?.id ?? null);
  // §65.2 #04, new layout only. Both reads are keyed to `profile.data`, which exists only
  // when `can_view_profile` let this viewer read the account: a private account they may
  // not read draws the neutral backdrop and asks for nothing.
  const coverCandidates = useCoverCandidates(profile.data?.id ?? null, HONEY);
  const cover = useProfileCover(HONEY ? (profile.data?.id ?? null) : null, coverCandidates);
  const relationships = useRelationships(subjectId ? [subjectId] : [], viewer.id);

  /**
   * The one case where an unavailable profile is not the end of the page.
   *
   * Blocking closes the door behind itself: `can_view_profile` goes false in both
   * directions, so the account leaves `public_profiles` and search *for the person who
   * blocked them too* — and the Unblock control lived on the profile that just
   * vanished. Independent review 12 found it; blocking was a one-way trip.
   *
   * `my_blocks` is the caller's own list and is the only read here that can name an
   * account the caller has deliberately made invisible. Matched on the handle, because
   * the handle is all this route has.
   */
  // Not on your own profile. The hook refuses it and so does the function, because a
  // 100% match with your own catalogue is a tautology the founder asked to be absent.
  const taste = useTasteMatch(subjectId || null, viewer.id);
  const blocks = useMyBlocks(viewer.id);
  const blockedMatch = (blocks.data ?? []).find((account) => account.username === username);
  const { unblock, busy: unblocking } = useSocialWrites(viewer.id, 'profile');

  const isSelf = profile.data?.id === viewer.id;

  /** The profile the sheet may open over: read, and for the handle the route names now. */
  const awardsSubject = awardsFor !== null && awardsFor === username ? profile.data : undefined;
  const awardsSettled = !profile.isPending && !(identity.isPending && !profile.data);
  if (
    awardsFor !== null &&
    (awardsFor !== username || (awardsSettled && !profile.data))
  ) {
    setAwardsFor(null);
  }
  const awardsOpen = Boolean(awardsSubject);

  /**
   * Who the header's menu is about, which is **not** always `subjectId`.
   *
   * Blocking closes the door behind itself: `can_view_profile` goes false in both
   * directions, so a blocked account is absent from `public_profiles` *and* from
   * `profile_identity` — and `subjectId` is built from those two, so it is empty on
   * exactly the profile where the moderation menu matters most. The one read that can
   * still name them is the viewer's own block list, which is why the blocked branch
   * below already reaches for `blockedMatch`.
   *
   * Review 41's third Major: without this fallback, Report was unreachable the moment
   * you blocked somebody. That is the inversion the database deliberately refuses to
   * have — `report()` checks that a subject exists and deliberately not that the caller
   * can still see it, so that blocking cannot become a way to suppress the complaint
   * (20260813002000 §4) — reintroduced in the client.
   *
   * Kept out of `subjectId` itself rather than folded into it: that value feeds Top
   * Ranked, the Awards sheet and the taste match, none of which should start a read
   * about an account the viewer has made invisible.
   */
  const menuUserId = subjectId || blockedMatch?.id || '';
  const menuName = profile.data?.name ?? identity.data?.name ?? `@${username}`;
  /**
   * `follow_state_with` answers for a blocked pair too, but only if it was asked — and
   * it is asked about `subjectId`, which is empty here. `blockedMatch` is the viewer's
   * own list, so its presence *is* the block; saying so directly is what makes the menu
   * offer Unblock rather than Block on the one profile where getting that backwards
   * would be worst.
   */
  const menuRelationship =
    relationships.data?.get(menuUserId) ??
    (blockedMatch ? { ...noRelationship(), blocked: true } : undefined);
  // Asked about this actor directly. Filtering the viewer's own feed would have
  // shown nothing for any public account they had not followed, because that query
  // spans the follow set — the authorisation comes from feed_events_read either way.
  //
  // Paged since the founder's decision that Recent activity should keep going as the
  // reader scrolls. `feedItems` rather than a `flatMap`, so a page read after the list
  // has moved cannot produce a duplicated React key.
  const recent = useMemo(() => feedItems(activity.data?.pages), [activity.data]);

  /** One post's sentence, the rule every surface shares (`activitySentence`). */
  const sentenceOf = (event: FeedItem) =>
    activitySentence(event, {
      ranking: () =>
        setRankingBatchFor({
          id: event.id,
          medium: batchMedium(event.kind),
          actorId: event.actorId,
        }),
      watchlist: setWatchlistGroupFor,
    });
  const eventIds = useMemo(() => recent.map((event) => event.id), [recent]);
  // Comments reach this page as well as the Feed, because this is where somebody
  // arrives after finding a person in Search — the Feed only carries activity by
  // accounts they already follow. Reactions deliberately stay Feed-only for now:
  // they were built there and moving them is a product decision, not a wiring one.
  const commentCounts = useCommentCounts(eventIds, viewer.id);
  const openComments = commentsFor ? (recent.find((e) => e.id === commentsFor) ?? null) : null;

  /**
   * The next page, once the reader is within a screenful of the end.
   *
   * The same three guards the feed uses, and `isFetchingNextPage` is the one that
   * matters: `onScroll` fires on every frame of a flick. `isError` keeps a failed page
   * from being retried by a scroll position somebody is already sitting at — the footer
   * offers the retry instead.
   */
  const onScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    // The new layout shows five rows mid-page and pages on the full activity screen.
    if (HONEY) return;
    if (!activity.hasNextPage || activity.isFetchingNextPage || activity.isError) return;
    if (isNearEnd(event)) void activity.fetchNextPage();
  };

  /**
   * The one line under the handle, and the two counts it needs to be honest.
   *
   * The founder reported Match missing on other people's profiles. It was wired and it
   * was silent: below `taste.min_common` shared rankings `taste_match` has no score, and
   * the badge under the avatar drew nothing rather than saying why. On a friend beta
   * that is nearly every profile.
   *
   * Saying *why* means knowing which side is short, and the intersection count cannot
   * tell — so both catalogue sizes go in. The subject's is on screen already; the
   * viewer's comes from their own logged collection, which Collection has usually
   * warmed and which is a cheap read either way. `tasteMatchLine` owns the decision;
   * this line owns the inputs.
   *
   * Since the 2026-08-28 tranche the line carries the **evidence** as well as the
   * number — `89% Match · 42 shared` — and `shared` is `common_count` from the same
   * `taste_match` row the percentage came from. That is founder §2's requirement stated
   * as a data path rather than as a promise: there is no second query and no second
   * definition of the shared population, so the two halves of the line cannot disagree
   * about what they were measured over. **No new server function was needed** —
   * `taste_match` has returned `common_count` since 20260817000400 and the hook has
   * always carried it; only the profile was throwing it away.
   */
  const viewerCollection = useLoggedCollection(viewer.id);
  const matchLine = tasteMatchLine({
    match: taste.data,
    isSelf: profile.data?.id === viewer.id,
    viewerRanked: viewerCollection.data?.rankedCount,
    subjectRanked: profile.data
      ? profile.data.rankedMovies + profile.data.rankedSeasons
      : undefined,
    name: profile.data?.name ?? `@${username}`,
  });

  /**
   * This profile as a link, and **this** profile means the one being looked at.
   *
   * The handle comes from `profile.data.username` — the row this screen resolved —
   * rather than from `viewer`, which is the signed-in reader and is the wrong person
   * in every case this screen exists for. It falls back to the route parameter, which
   * is the same handle by a less certain route: the control is only rendered once the
   * row is in hand, so the fallback exists to satisfy the type rather than to run.
   */
  const viewedHandle = profile.data?.username ?? username;

  const shareProfile = async () => {
    const url = `https://bingd.app/u/${viewedHandle}`;
    try {
      await Share.share({ message: url, url });
    } catch (error) {
      Alert.alert(
        'Could not share',
        error instanceof Error ? error.message : 'Sharing failed.',
      );
    }
  };

  const openFullActivity = () =>
    router.push({
      pathname: '/activity/by/[userId]',
      params: { userId: subjectId, name: profile.data?.name ?? '' },
    });
  /** Recent activity: the whole paged list in the minimal layout, five rows in the new one. */
  const activitySection = (
    <>
    {recent.length ? (
      <View style={styles.section} testID="profile-recent-activity">
        <SectionHeader
          title="Recent activity"
          size="large"
          editorial
          // New layout: five rows here, the rest one tap away (§65.2 #04).
          actionLabel={HONEY ? 'See all' : undefined}
          actionAccessibilityLabel="See all activity"
          onPressAction={HONEY ? openFullActivity : undefined}
        />
        {/* The rows a row's step apart; the first follows the heading's row directly. */}
        <View style={styles.rows}>
          {(HONEY ? recent.slice(0, RECENT_ROWS) : recent).map((event) => {
            return (
              <ActivityRow
                key={event.id}
                // §68 C: every row here is this person's; no face on the poster.
                scoped
                actorName={event.actorName}
                actorAvatarUri={event.actorAvatarUri}
                verb={sentenceOf(event).verb}
                tail={sentenceOf(event).tail}
                /* "ranked Sheroes and 2 more" (20261023000100); a session reads "ranked
                 Kaiju No. 8 + 15 more" (20261130000900). One rule, `activitySentence`. */
                tailAction={sentenceOf(event).tailAction}
                companions={event.companions}
                title={event.title}
                year={event.year}
                // §68 C: the viewing's own number, from the same read as its frozen score
                // (`feed_watch_scores`): "2nd watch · 2025". A first viewing says nothing, as
                // in the Feed. New layout only; the minimal layout's rows are unchanged.
                watchLabel={HONEY ? watchLabel(event.watchNumber) : null}
                posterUri={posterUri(event.posterPath)}
                // The same leading artwork the feed draws, from the same resolver —
                // an award row leads with its badge here too, rather than with the
                // initial of its name. See `ActivityLead`.
                lead={activityLead(event)}
                metadata={activityMetadata({
                  kind: event.kind,
                  genres: event.genres,
                  certification: event.certification,
                  runtimeMinutes: event.runtimeMinutes,
                  episodeCount: event.episodeCount,
                })}
                score={event.score}
                bucket={event.bucket}
                note={event.note?.text ?? null}
                noteHasSpoilers={event.note?.hasSpoilers ?? false}
                noteMasked={shouldMask({
                  hasSpoilers: event.note?.hasSpoilers ?? false,
                  mediaItemId: event.mediaItemId,
                  viewerId: viewer.id,
                  authorId: event.actorId,
                  watched: watched.data,
                })}
                noteIdentity={{ viewerId: viewer.id, kind: 'review', id: event.noteId }}
                timeLabel={new Date(event.activityAt).toLocaleDateString()}
                onPressTitle={() =>
                  event.mediaItemId && router.push(`/title/${event.mediaItemId}`)
                }
                onPressComments={() => setCommentsFor(event.id)}
                commentCount={commentCounts.data?.get(event.id) ?? 0}
              />
            );
          })}
          {/* A later page failing keeps the rows that arrived. This section has no
              first-page error state at all — it is drawn only when `recent.length`
              is non-zero — so the footer is the only thing here that can say a page
              did not load, and it says it about that page rather than about the
              history above it. */}
          {HONEY ? null : (
            <ActivityPageFooter
              isFetchingNextPage={activity.isFetchingNextPage}
              isError={activity.isError}
              hasNextPage={activity.hasNextPage}
              count={recent.length}
              onRetry={() => void activity.fetchNextPage()}
            />
          )}
        </View>
      </View>
    ) : null}
    </>
  );

  return (
    <Screen includeBottomInset edges={[]}>
      {/**
       * **The corner the owner's profile uses for its gear and bell.**
       *
       * Report and Block live behind this rather than as permanent buttons in the
       * action area — the founder's note, and the reasoning is in `ProfileMenu`. What
       * matters here is only that it is the *same corner*: a reader who has learned
       * that the controls for a profile are top right is right on both screens.
       *
       * `menuUserId` rather than `profile.data.id`, so it is present on the
       * discoverable-but-unreadable branch and on the *blocked* one — a private account
       * somebody wants to report, and an account they have already blocked, are the two
       * cases where the control matters most and the two where the readable row is
       * absent. Absent on the viewer's own profile, which this screen can be, and
       * absent when the handle resolved to nothing at all: there is nobody to report.
       */}
      <Stack.Screen
        options={{
          headerShown: true,
          title: profile.data?.name ?? '',
          headerBackTitle: 'Back',
          headerRight: () =>
            menuUserId && !isSelf ? (
              <ProfileMenu
                userId={menuUserId}
                name={menuName}
                viewerId={viewer.id}
                relationship={menuRelationship}
                surface="profile"
              />
            ) : null,
        }}
      />

      {profile.isPending || (!profile.data && identity.isPending) ? (
        <LoadingScreen />
      ) : profile.isError ? (
        <EmptyState
          kind="couldNotLoad"
          title="Could not load this profile"
          body="Check your connection and try again."
          action={{ label: 'Try again', onPress: () => void profile.refetch() }}
        />
      ) : !profile.data && blockedMatch ? (
        // Named, deliberately. This is not a disclosure — the viewer is the one who
        // blocked them, so they already know the account exists.
        <EmptyState
          kind="nothingYet"
          title={`You blocked @${blockedMatch.username}`}
          body="You will not see each other on bingd. Any follow between you is removed, and unblocking does not bring it back."
          action={{
            label: unblocking ? 'Unblocking…' : 'Unblock',
            onPress: () =>
              void (async () => {
                const result = await unblock({ userId: blockedMatch.id });
                if (!result.ok) Alert.alert('Could not unblock', result.message);
              })(),
          }}
        />
      ) : !profile.data && identity.data ? (
        /**
         * **Found, and not readable.** `20260819000100` separated the two: a private
         * account is discoverable by name so somebody who knows them can ask, while
         * everything they wrote stays behind `can_view_profile`.
         *
         * So this is the whole surface — the avatar, the name, the handle, the fact
         * that it is private, and the one control that changes anything. Not a grey
         * circle: replacing a real face with a placeholder would make the person
         * unrecognisable to exactly the friend the discovery exists for, and the avatar
         * is identity rather than activity.
         *
         * No stats, no Top Ranked, no activity, no Awards, no goals, no taste match.
         * Not hidden by this screen — the reads that would fill them return nothing,
         * which is where the rule belongs.
         */
        <ScrollView contentContainerStyle={styles.content}>
          {/* Neutral, with no read behind it: a locked profile shows no cover at all. */}
          {HONEY ? <ProfileCover cover={{ uri: null, source: 'none' }} /> : null}
          <ProfileIdentity
            // The owner's card, so a locked profile looks like the same screen (founder,
            // release pass, 2026-11-07). Follow is centred in it, at the card's size.
            card={!HONEY}
            flat={HONEY}
            avatarMeet={HONEY ? AVATAR_MEET : undefined}
            aside={
              HONEY ? (
                <FollowControl
                  userId={identity.data.id}
                  name={identity.data.name}
                  viewerId={viewer.id}
                  relationship={relationships.data?.get(identity.data.id)}
                  isSelf={false}
                  surface="profile"
                  size="compact"
                />
              ) : undefined
            }
            name={identity.data.name}
            username={identity.data.username}
            bio={null}
            avatarUri={identity.data.avatarUri}
            controls={
              HONEY ? undefined : (
              <View style={styles.centredControl}>
                <FollowControl
                  userId={identity.data.id}
                  name={identity.data.name}
                  viewerId={viewer.id}
                  relationship={relationships.data?.get(identity.data.id)}
                  isSelf={false}
                  surface="profile"
                  size="compact"
                />
              </View>
              )
            }
          />
          <EmptyState
            kind="nothingYet"
            compact
            title="This account is private"
            body="Follow them to see what they have watched, ranked and written."
          />
        </ScrollView>
      ) : !profile.data ? (
        // Nobody by that handle, an account that blocked the viewer, or a suspended
        // one. Deliberately one answer for all three: telling them apart would report
        // a block to the person it was applied to and a suspension to anybody who asks.
        <EmptyState
          kind="nothingYet"
          title={`@${username}`}
          body="This profile is not available."
        />
      ) : (
        <ScrollView
          contentContainerStyle={styles.content}
          onScroll={onScroll}
          scrollEventThrottle={16}
        >
          {/* The same component the viewer's own profile draws. The founder's
              correction: the two had become two designs, and a reader could not tell
              that what they see here is what other people see on them. What differs is
              `controls` and `badge`, which is exactly the set of things that depend on
              who is looking. */}
          {HONEY ? <ProfileCover cover={cover} /> : null}
          <ProfileIdentity
            // The owner's card on somebody else's profile too (founder, release pass,
            // 2026-11-07): identity, bio, links, centred stats and the centred actions on
            // one raised surface. Nothing owner-only comes with it.
            card={!HONEY}
            flat={HONEY}
            avatarMeet={HONEY ? AVATAR_MEET : undefined}
            /* Somebody else's readable profile in the new layout (founder, 2026-12-31): the
               name alone, then the handle with its links where they fit, then Match on a
               line of its own. The relationship left the identity row for the action row
               under the stats, beside Share profile. Your own handle reached by URL keeps
               the owner's shape. */
            visitor={HONEY && !isSelf}
            name={profile.data.name}
            username={profile.data.username}
            bio={profile.data.bio}
            avatarUri={profile.data.avatarUri}
            /* Read through `public_profiles` with the bio and gated by the same branch
               this whole block is inside — so a private account this viewer may not
               read never gets here, and there is no second visibility rule written for
               links. Deliberately not on the identity-only surface below: that one is
               drawn for an account the viewer may *not* read. */
            socialLinks={profile.data.socialLinks}
            stats={{
              followers: profile.data.followers,
              following: profile.data.following,
              movies: profile.data.watchedMovies,
              seasons: profile.data.watchedSeasons,
            }}
            /**
             * **The privacy gate for these two lists is the branch they are inside.**
             *
             * This whole block renders only when `usePublicProfile` returned a row, and
             * that hook reads `public_profiles` — a `security_invoker` view, so
             * `profiles_read` decides. A private account this viewer has not been
             * approved by never gets here at all: the screen falls through to the
             * identity-only surface below, which has no stats row and therefore no
             * counts to tap.
             *
             * So there is no visibility check written here, deliberately. The server
             * checks again anyway — `followers_of` is `security invoker` over
             * `follows_read` — and two gates that are each the existing rule is the
             * arrangement this codebase wants. What it must not grow is a *third* rule,
             * written on the client, that could disagree with both.
             */
            onPressFollowers={() => setFollowList('followers')}
            onPressFollowing={() => setFollowList('following')}
            // The same gate carries the other two stats: this branch means the
            // counts were drawn, and the sheet reads `rankings` under
            // `rankings_read`, which is what counted them.
            onPressMovies={() => setTitleList('movies')}
            onPressSeasons={() => setTitleList('tv_seasons')}
            match={
              /* Directly under the handle — the founder's final placement.

                 It was under the avatar, in a sixty-point column, which is why it could
                 only ever be a figure and a word and why every state without a figure
                 rendered as nothing at all. That is the "Match is missing" report: not a
                 wiring bug, a layout that had no room to explain itself.

                 Now it is a control as well as a line (§3): the compact pair cannot say
                 what either number means, so the sentence lives one tap away instead of
                 being cut. Absent entirely on the reader's own profile, while the answer
                 is still in flight, and on a private account this viewer may not read —
                 §25, and it comes for free because `taste_match` refuses that case and
                 this branch of the screen is not the one a locked shell renders. */
              matchLine ? (
                // The visitor header gives it its own line and lets it wrap rather than
                // clip `· 18 shared` at large text; elsewhere it keeps its one line.
                <MatchLine
                  line={matchLine}
                  onPress={() => setMatchOpen(true)}
                  wrap={HONEY && !isSelf}
                />
              ) : null
            }
            controls={
              /**
               * **The same row as the owner's profile, position for position.**
               *
               *     [ Share Profile ] [ Follow / Following / Requested ]
               *
               * The founder's rule for this pass: looking at somebody else should feel
               * like looking at your own profile. It was two stacked full-width rows
               * here — Share, then the relationship underneath — against one row of two
               * halves on the owner's page, so the two screens were a different *shape*
               * one tap apart. Self and other differ by **permission**, not by geometry,
               * and the trailing half is exactly where that permission difference
               * belongs: Invite friends on your own page, the relationship on somebody
               * else's. Inviting people "from" another person's profile would be a
               * sentence with the wrong subject; following yourself is not a thing you
               * can do — so on `/u/<your own handle>` the slot is empty again and Share
               * takes the whole row rather than half of it and a gap.
               *
               * **`bingd. Awards` used to be the other half of this row on both
               * screens.** It is a section on the page now, above Top ranked, with its
               * own See all into the same sheet the button opened.
               *
               * **The row is `ProfileActions`, which the owner's profile draws too.** It
               * was two `Button`s written out here, and they had drifted: the same
               * object wore two treatments one tap apart. Fixed in the component rather
               * than here, because a rule two call sites keep by agreement is a rule
               * that will be broken again — which is why the relationship moves *into*
               * the shared row rather than this screen growing a second one.
               *
               * Follow keeps the fill and Share keeps the outline, which is the row's
               * own rule: one filled control, spent on the act the page is for.
               */
              HONEY && !isSelf ? (
                /* Under the four stats, Share profile on the left and the relationship on
                   the right, two equal halves (founder, 2026-12-31). The same
                   `FollowControl` as everywhere else: its confirmation before Unfollow or
                   Withdraw, its `priorState` and its analytics all come with it. */
                <ProfileActions
                  visitor
                  onShare={() => void shareProfile()}
                  trailing={
                    <FollowControl
                      userId={subjectId}
                      name={profile.data.name}
                      viewerId={viewer.id}
                      relationship={relationships.data?.get(subjectId)}
                      isSelf={isSelf}
                      surface="profile"
                      size="pair"
                    />
                  }
                />
              ) : HONEY ? (
                // Your own handle reached by URL: Share alone, with no empty slot beside it.
                <View style={styles.textActions} testID="profile-actions-text">
                  <TextAction
                    label="Share profile"
                    onPress={() => void shareProfile()}
                    testID="profile-share"
                  />
                </View>
              ) : (
              <ProfileActions
                compact
                onShare={() => void shareProfile()}
                /**
                 * Decided here rather than left to `FollowControl`'s own `isSelf`.
                 *
                 * The control returns null for the reader themselves, but null is not
                 * *absent*: the row is handed a node either way, so it would draw an
                 * empty half beside a half-width Share — the dangling gap the slot is
                 * conditional to avoid. The prop is passed through as well, so the
                 * control still refuses on its own if this guard is ever loosened.
                 */
                trailing={
                  isSelf ? undefined : (
                    <FollowControl
                      userId={subjectId}
                      name={profile.data.name}
                      viewerId={viewer.id}
                      relationship={relationships.data?.get(subjectId)}
                      isSelf={isSelf}
                      surface="profile"
                      size="compact"
                    />
                  )
                }
              />
              )
            }
          />

          {/* The same shelf, in the same place, on both profiles — which is the parity
              rule this pass is holding to. The owner's has Goals under it and this one
              does not, so "above Goals" resolves here to "directly under the identity
              block", which is the same position on the page.

              The viewed user's awards, not the reader's: `subjectId` is the row this
              screen resolved. `viewer.id` is who is asking, and the sheet behind See all
              computes from what *that* account may read. */}
          <ProfileAwards
            viewerId={viewer.id}
            userId={subjectId}
            onSeeAll={() => setAwardsOpen(true)}
            // A badge on the shelf opens its own criteria; its rows lead where the full
            // sheet's do (founder spec §7, 2026-11-13).
            onPressTitle={(id) => router.push(`/title/${id}`)}
            onPressProfile={(handle) => router.push(`/u/${handle}`)}
            // Section headings, as on the reader's own profile: the same sections are one
            // heading on both (heading system, 2026-11-22).
            headingSize="large"
          />

          <TopRanked
            headingSize="large"
            userId={subjectId}
            otherName={isSelf ? null : profile.data.name}
            onPressTitle={(id: string) => router.push(`/title/${id}`)}
            /**
             * See all, into the same sheet the ranked stat opens (founder, 2026-08-29).
             *
             * One surface rather than two: the stat above explains a number and this
             * explains a wall, and both questions are answered by the same rank-ordered
             * list. A reader looking at their **own** profile through this screen is a
             * real case -- `/u/<their own username>` resolves here -- and it still opens
             * the sheet rather than the Collection tab, because the tab is a different
             * screen in a different stack and jumping there from somebody's profile is
             * navigation the reader did not ask for. The own-profile tab sends them to
             * the editable Collection instead, which is where that question belongs.
             */
            onSeeAll={(next) => setTitleList(next)}
          />

          {/* §65.2 #04 order in the new layout: Top ranked → Recent activity (five) →
              Watchlist → Lists → Reviews. The minimal layout keeps activity last. */}
          {HONEY ? activitySection : null}

          {/* Same position as the own profile, deliberately: the founder pass that made
              these two screens share ProfileIdentity and TopRanked exists so a reader can
              tell that what they see on somebody else is what others see on them. */}
          <ProfileWatchlist
            userId={subjectId}
            headingSize="large"
            onPressTitle={(id: string) => router.push(`/title/${id}`)}
          />

          {/* Same position as the own profile, for the reason directly above.

              **The section is absent entirely unless this account has at least one
              public list**, which is `ProfileWatchlist`'s own rule: a profile the viewer
              may not read and one with nothing public both answer zero rows, and the
              only way those two can look identical is if neither draws anything. An
              empty state here would itself be the disclosure.

              `See all` is a **push**, not a sheet — which is what removes the
              close-the-sheet-then-push sequencing hazard, and lets a shelf card open a
              list directly (§Q.4). */}
          <ProfileLists
            ownerId={subjectId}
            headingSize="large"
            isOwner={false}
            onOpenList={(listId: string) =>
              router.push(`/lists/${listId}?surface=profile_shelf`)
            }
            onSeeAll={() =>
              router.push({
                pathname: '/lists/by/[userId]',
                params: { userId: subjectId, name: profile.data?.name ?? '' },
              })
            }
          />

          {notes.data?.length ? (
            <View style={styles.section}>
              {/* **Reviews, because that is what these are.** This section is fed by
                  `public_notes`, so every row under it is writing its author chose to
                  publish — the same rows the title page lists under a tab called
                  Reviews, through the same predicate. Calling them Notes here was the
                  sharpest of the three names one object had. */}
              <ReviewPreview entries={notes.data}>{(entry,leave) => (
                <View key={entry.id} style={styles.note}>
                  <TitleRow boldTitle
                    title={
                      compactName({
                        kind: entry.kind,
                        title: entry.title,
                        seriesTitle: entry.seriesTitle,
                      }) ?? entry.title
                    }
                    posterUri={posterUri(entry.posterPath)}
                    // Which watch a review was written at, when there is more than one (B403R).
                    secondary={watchLabel(entry.watchNumber) ?? undefined}
                    onPress={() => leave(()=>router.push(`/title/${entry.mediaItemId}`))}
                  />
                  <View style={styles.noteBody}>
                    <SpoilerNote
                      text={entry.note}
                      hasSpoilers={entry.hasSpoilers}
                      // Every other author's spoiler is a tap, whatever this viewer
                      // has watched (B1225); the tap is remembered for this review.
                      masked={shouldMask({
                        hasSpoilers: entry.hasSpoilers,
                        mediaItemId: entry.mediaItemId,
                        viewerId: viewer.id,
                        authorId: subjectId,
                        watched: watched.data,
                      })}
                      identity={{ viewerId: viewer.id, kind: 'review', id: entry.id }}
                      numberOfLines={4}
                      titleForLabel={entry.title}
                    />

                    {/* The same reporting path the title page's Reviews tab offers, on
                        the same object. A review is one row of `user_media` wherever it
                        is read, so a reader who finds it here rather than on the title
                        has the same recourse.

                        Absent on the viewer's own profile — which this screen can be:
                        Settings › Privacy links here as "see your public profile". The
                        server refuses a self-report with a 22023, so the control would
                        only ever produce an error.

                        The slop is what carries the 44pt floor (`layout.minTapTarget`):
                        the control is one caption line, and a taller box would make
                        one word read as a button under every review. */}
                    {!isSelf ? (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={[
                          `Report this review of ${entry.title}`,
                          watchLabel(entry.watchNumber),
                        ]
                          .filter(Boolean)
                          .join(', ')}
                        accessibilityHint="Tells whoever runs bingd about this review"
                        onPress={() => leave(()=>setReportingReview(entry.id))}
                        hitSlop={
                          (theme.layout.minTapTarget - theme.typography.caption.lineHeight) / 2
                        }
                      >
                        <Text variant="caption" tone="tertiary">
                          Report
                        </Text>
                      </Pressable>
                    ) : null}
                  </View>
                </View>
              )}</ReviewPreview>
            </View>
          ) : null}

          {HONEY ? null : activitySection}
        </ScrollView>
      )}

      {/* The viewed user’s awards, not the reader’s. `subjectId` is the row this
          screen resolved; `viewer.id` is the person holding the phone, and using it
          here would open the reader’s own awards under somebody else’s name.

          Only reachable from this branch, which renders only once `profile.data` came
          back — so an account the viewer may not read never offers the control. The
          sheet’s own reads are RLS-governed on top of that. */}
      {awardsOpen ? (
        <AwardsSheet
          viewerId={viewer.id}
          userId={awardsSubject?.id ?? ''}
          onPressTitle={(id) => {
            setAwardsOpen(false);
            router.push(`/title/${id}`);
          }}
          onPressProfile={(handle) => {
            setAwardsOpen(false);
            router.push(`/u/${handle}`);
          }}
          onClose={() => setAwardsOpen(false)}
        />
      ) : null}

      <ReportSheet
        visible={reportingReview !== null}
        onClose={() => setReportingReview(null)}
        subject="review"
        subjectId={reportingReview ?? ''}
        noun="review"
      />

      {/* The titles one Unranked sitting ranked (20261020000100). Mounted only while
          open, like every other sheet here. */}
      {rankingBatchFor ? (
        <RankingBatchSheet
          eventId={rankingBatchFor.id}
          medium={rankingBatchFor.medium as 'movies' | 'tv_seasons'}
          actorId={rankingBatchFor.actorId}
          viewerId={viewer.id}
          onPressTitle={(id) => router.push(`/title/${id}`)}
          onClose={() => setRankingBatchFor(null)}
        />
      ) : null}

      {/* The titles one grouped watchlist post holds (20261125000100). Mounted only while
          open, like the sitting's sheet above it. A title closes the sheet and opens. */}
      {watchlistGroupFor ? (
        <WatchlistGroupSheet
          eventId={watchlistGroupFor}
          onPressTitle={(mediaItemId) => {
            setWatchlistGroupFor(null);
            router.push(`/title/${mediaItemId}`);
          }}
          onClose={() => setWatchlistGroupFor(null)}
        />
      ) : null}

      <CommentSheet
        eventId={commentsFor}
        mediaItemId={openComments?.mediaItemId ?? null}
        title={openComments?.title ?? null}
        viewerId={viewer.id}
        watched={watched.data}
        onClose={() => setCommentsFor(null)}
        onPressPerson={(handle) => {
          setCommentsFor(null);
          router.push(`/u/${handle}`);
        }}
      />

      {/* `profile.data` is what the counts came from, so the sheets cannot be opened
          for a profile whose stats were never drawn — see the note on the stat
          callbacks. */}
      {profile.data ? (
        <FollowListSheet
          kind={followList}
          userId={profile.data.id}
          name={profile.data.name}
          viewerId={viewer.id}
          isSelf={profile.data.id === viewer.id}
          onClose={() => setFollowList(null)}
        />
      ) : null}
      {profile.data ? (
        <RankedTitlesSheet
          category={titleList}
          onChangeCategory={setTitleList}
          userId={profile.data.id}
          name={profile.data.name}
          isSelf={profile.data.id === viewer.id}
          onPressTitle={(id) => {
            setTitleList(null);
            router.push(`/title/${id}`);
          }}
          onClose={() => setTitleList(null)}
        />
      ) : null}
      {/* Rendered only while there is a line to explain, so the sheet cannot be reached
          on a profile that has no Match — including the locked shell, which draws no
          identity block at all and therefore no line to tap. */}
      {matchLine ? (
        <MatchExplainer
          visible={matchOpen}
          onClose={() => setMatchOpen(false)}
          line={matchLine}
        />
      ) : null}
    </Screen>
  );
}

/** How many recent rows the new layout shows before See all (§65.2 #04). */
const RECENT_ROWS = 5;

const styles = StyleSheet.create({
  // Follow, alone on a locked profile's card, centred like the readable profile's pair.
  centredControl: { flexDirection: 'row', justifyContent: 'center' },
  textActions: { flexDirection: 'row', justifyContent: 'center' },
  content: { paddingBottom: theme.space[10] },
  // Taste Match had a style here — centred under the photo, two tight lines — and needs
  // none now that it is one line inside the identity column, which `ProfileIdentity`
  // already spaces.
  /**
   * A profile section: 20pt of seam, then the heading's 44pt row, whose 13pt under the line
   * is the heading-to-content step (`section.headingToContent`, heading-system.md §4), so
   * the content follows it with no gap of its own.
   */
  section: { paddingTop: theme.space[5] },
  // Activity rows a row's step apart, as they were before the heading's gap was taken out.
  rows: { gap: theme.space[2] },
  // Two reviews a row's step apart, as the section's gap used to set them.
  note: { paddingBottom: theme.space[4] },
  noteBody: { paddingHorizontal: theme.layout.gutter, paddingTop: theme.space[1] },
});
