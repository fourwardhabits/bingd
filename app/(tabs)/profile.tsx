import { useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useNavigation, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  RefreshControl,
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
import { shouldMask, useWatched } from '@/features/collection/use-watched';
import { activityMetadata, activitySentence, watchLabel } from '@/features/feed/activity';
import { CommentSheet } from '@/features/feed/CommentSheet';
import { useCommentCounts } from '@/features/feed/use-comments';
import { activityReaction } from '@/features/feed/reaction-summary';
import { ReactionDetail } from '@/features/feed/ReactionDetail';
import { useReactions, useSetReaction } from '@/features/feed/use-reactions';
import {
  feedItems,
  trimActorActivityToFirstPage,
  useActorActivity,
  type FeedItem,
} from '@/features/feed/use-feed';
import { ActivityPageFooter } from '@/features/feed/ActivityPageFooter';
import { activityLead } from '@/features/feed/ActivityLead';
import { isNearEnd } from '@/features/feed/near-end';
import { AwardsSheet } from '@/features/awards/AwardsSheet';
import { ProfileAwards } from '@/features/awards/ProfileAwards';
import { GoalsSection } from '@/features/goals/GoalsSection';
import { currentYear } from '@/features/goals/use-goals';
import { FollowListSheet } from '@/features/profile/FollowListSheet';
import { RankedTitlesSheet } from '@/features/profile/RankedTitlesSheet';
import { InviteFriendsButton } from '@/features/profile/InviteFriendsButton';
import { ProfileActions } from '@/features/profile/ProfileActions';
import { AVATAR_MEET, ProfileCover } from '@/features/profile/ProfileCover';
import { ProfileIdentity } from '@/features/profile/ProfileIdentity';
import { ProfileReviews } from '@/features/profile/ProfileReviews';
import { useCoverCandidates } from '@/features/profile/use-cover-candidates';
import { useProfileCover } from '@/features/profile/use-profile-cover';
import { ProfileLists } from '@/features/lists/ProfileLists';
import { ProfileWatchlist } from '@/features/profile/ProfileWatchlist';
import { TopRanked } from '@/features/profile/TopRanked';
import { useProfileStats } from '@/features/profile/use-public-profile';
import { posterUri } from '@/lib/images';
import { queryKeys } from '@/lib/query';
import { TAB_ROUTES } from '@/lib/routes';
import { useTabReset } from '@/ui/use-tab-reset';
import { theme, useTheme } from '@/ui/tokens';
import { HONEY } from '@/ui/tokens/wine';
import {
  ActivityRow,
  AppHeader,
  Button,
  HeaderBoundary,
  EmptyState,
  Screen,
  SectionHeader,
  SkeletonRow,
} from '@/ui/components';

/**
 * The viewer's own profile — the same product a visitor sees, with the controls that
 * depend on being them.
 *
 * The founder's correction: this and `/u/[username]` had drifted into two designs. One
 * led with a large avatar beside the name and the other centred a stack; one had five
 * stats and the other four; one carried a Share button in the identity block. A reader
 * could not tell that what they see on somebody else is what other people see on them,
 * which is most of what a profile is for.
 *
 * `ProfileIdentity` and `TopRanked` are now shared, and the difference between the two
 * screens is exactly the set of things that genuinely depend on who is looking: this
 * one gets Share Profile and Bingd Awards, the other gets Follow and a Taste Match.
 * Editing is not one of them — it lives behind the gear in the header, because it is
 * housekeeping rather than the thing a profile is for.
 *
 * Recent activity uses the Feed's own row rather than a weakened copy of it, so a
 * ranking on a profile shows its reactions, comments and shares like the same event
 * in the feed — which it is.
 */
export default function ProfileScreen() {
  const theme = useTheme();
  const profile = useCurrentProfile();
  const router = useRouter();
  const queryClient = useQueryClient();
  const feed = useActorActivity(profile.id);
  const watched = useWatched(profile.id);
  const stats = useProfileStats(profile.id);
  // §65.2 #04, new layout only: the cover and its owner sheet. The automatic cover is drawn
  // from what Top ranked already shows (`useCoverCandidates`), never from watch history.
  const coverCandidates = useCoverCandidates(profile.id, HONEY);
  const cover = useProfileCover(HONEY ? profile.id : null, coverCandidates);
  const [commentsFor, setCommentsFor] = useState<string | null>(null);
  /** The activity whose reactor list is open — the summary line is the way in. */
  const [detailFor, setDetailFor] = useState<string | null>(null);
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
  /**
   * Which of the two people lists is open, if either.
   *
   * One piece of state rather than two booleans, because they are mutually exclusive by
   * construction — a sheet is one sheet — and two booleans is a state where both are
   * true that somebody has to remember to prevent.
   */
  const [followList, setFollowList] = useState<'followers' | 'following' | null>(null);
  /**
   * The Movies / TV drill-down, same shape as `followList`. `/u/[username]` has had
   * this since the drill-down landed; the own tab left the two stats inert on the
   * theory that the full collection is a tab away — and the founder's device pass
   * answered that theory: a number that is a button on everyone else's profile and
   * a label on your own is a broken affordance, not a shortcut saved.
   */
  const [titleList, setTitleList] = useState<'movies' | 'tv_seasons' | null>(null);
  // Mounted only while open, like every other sheet in the app: it reads nine things
  // when it mounts, and one that stayed mounted would read them on every profile visit
  // for a screen nobody had asked for.
  //
  // `?awards=1` opens it on arrival, which is where an award notification and an
  // award feed tap route (`features/notifications/routing.ts`, 20260828000100). The
  // sheet is a component on this tab rather than a route of its own, so a parameter
  // is the only way in from outside.
  //
  // Read at mount AND consumed on change (review 67, Major 1). A tab stays mounted,
  // so an initial-state-only read meant a warm push tap — the app already open, the
  // tab already visited — updated the param and opened nothing. The effect opens on
  // every fresh arrival and immediately clears the param, which is what keeps the
  // original rule true by construction: closing the sheet cannot re-trigger a
  // param that is no longer there, and the *next* arrival sets it afresh.
  const { awards: awardsParam } = useLocalSearchParams<{ awards?: string }>();
  const navigation = useNavigation();
  const [awardsOpen, setAwardsOpen] = useState(!HONEY && awardsParam === '1');
  useEffect(() => {
    if (awardsParam === '1') {
      // Synchronising FROM an external system — the URL — which is the case the
      // rule's own doc carves out; the param is consumed in the same breath, so
      // this fires once per arrival, not per render.
      if (HONEY) router.push('/awards/book');
      // eslint-disable-next-line react-hooks/set-state-in-effect -- consume external navigation on legacy builds
      else setAwardsOpen(true);
      // This screen's own setParams, not the router's: a launch at the link mounts the tab
      // before the root navigator is ready, and `router.setParams` throws there (C16;
      // LinkParamsRouter.test.tsx). The screen's navigation object clears this route's own
      // parameter, including on a tab entered by `router.replace`.
      navigation.setParams({ awards: undefined } as never);
    }
  }, [awardsParam, navigation, router]);

  /**
   * **Re-tapping the Profile tab** (founder, physical iOS 1.0.1 build 8).
   *
   * The nested states here are sheets — Followers, Following, a stat's title list,
   * bingd. Awards — and a sheet is a place a reader experiences as a second screen, so
   * pressing the tab you are already on should leave it. `useTabReset` is the shared
   * subscription and states the rules.
   *
   * Every sheet on this page is a real `Modal` with `accessibilityViewIsModal`, so the
   * tab bar is not touchable while one is up and this branch is not reachable today. It
   * is here for the same reason the Top Rated selector closes Group Picks: "the tab
   * returns you to the top of this section" is meant to be a property of the screen
   * rather than a consequence of one component's presentation, and the day a sheet
   * becomes an inline panel is not the day to remember it.
   *
   * The comment sheet is deliberately not in the list. It is opened from an activity row
   * and can hold something half-typed; the others hold nothing.
   *
   * Already at the root, so: back to the top. No refetch — this page is four cached
   * reads and a paged feed, and spending them to animate a tab press is how a habit
   * becomes expensive.
   */
  const scroller = useRef<ScrollView>(null);

  useTabReset(
    useCallback(() => {
      if (followList || titleList || awardsOpen) {
        setFollowList(null);
        setTitleList(null);
        setAwardsOpen(false);
        return;
      }
      scroller.current?.scrollTo({ y: 0, animated: true });
    }, [followList, titleList, awardsOpen]),
  );

  /**
   * Own activity, asked for directly — not the follow feed filtered down to oneself.
   *
   * The filter was how the founder's own profile said "Nothing here yet" over a
   * substantial history: the feed query returns the newest ~30 events across the
   * *whole follow set*, so anybody who follows people more active than themselves
   * has their own older events pushed out of that window before the filter ever
   * runs. Ranking something new "fixed" it, which is exactly the signature — the
   * new event sat inside the window, the history never did.
   *
   * `useActorActivity` is the same query `/u/[username]` already uses for this
   * section: the newest N events *by this actor*, however old, with
   * `feed_events_read` still the authorisation. Recent means "their most recent",
   * not "recent enough for the feed".
   *
   * **Paged since the founder's decision that it should keep going.** `feedItems`
   * rather than a `flatMap`, for the same reason the feed uses it: the dedupe is part
   * of what makes the pagination correct rather than a tidy-up, because a refresh
   * trims the list back to one page and the page read after that is measured from a
   * first page that has moved.
   */
  const recent = useMemo(() => feedItems(feed.data?.pages), [feed.data]);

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
  const reactions = useReactions(eventIds, profile.id);
  const commentCounts = useCommentCounts(eventIds, profile.id);
  const { setReaction } = useSetReaction(profile.id);
  const openComments = commentsFor ? (recent.find((e) => e.id === commentsFor) ?? null) : null;

  const onScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    // The new layout shows five rows mid-page and pages on the full activity screen.
    if (HONEY) return;
    if (!feed.hasNextPage || feed.isFetchingNextPage || feed.isError) return;
    if (isNearEnd(event)) void feed.fetchNextPage();
  };

  /**
   * The profile as a link somebody else can open.
   *
   * The handle rather than the id, because it is the half a person can read back to
   * you, and `/u/[username]` is the route that already resolves one.
   */
  const shareProfile = async () => {
    const url = `https://bingd.app/u/${profile.username}`;
    try {
      await Share.share({ message: url, url });
    } catch (error) {
      Alert.alert(
        'Could not share',
        error instanceof Error ? error.message : 'Sharing failed.',
      );
    }
  };

  /**
   * What a pull actually refreshes.
   *
   * It used to be the feed and the counts, which are the two queries this file holds a
   * handle to — so a screen whose goals and rankings had failed stayed broken however
   * many times the reader pulled it, and the gesture that exists to rescue a stuck screen
   * rescued a third of one. Goals and Top Ranked own their reads, as they should: they
   * are sections, not slices of this component's state.
   *
   * So they are reached by key instead. `refetchQueries` rather than `invalidateQueries`,
   * because the case this exists for is a query that *failed*: invalidation marks an
   * entry stale, and nothing is going to ask a stale errored entry for anything.
   *
   * The Watchlist shelf is deliberately not here. It draws nothing at all when its read
   * comes back empty or failed — that is what makes an unviewable watchlist and an empty
   * one indistinguishable — so there is no stuck state on this screen for a pull to clear.
   */
  const refreshAll = () => {
    // Back to one page before the refetch, or a reader who had scrolled to page four
    // spends four round trips to see what is new at the top. The rows already on
    // screen stay drawn under the spinner — the entry is trimmed, not cleared.
    trimActorActivityToFirstPage(queryClient, profile.id);
    void feed.refetch();
    void stats.refetch();
    void queryClient.refetchQueries({ queryKey: queryKeys.goals(profile.id, currentYear()) });
    void queryClient.refetchQueries({ queryKey: queryKeys.rankings(profile.id, 'movies') });
    void queryClient.refetchQueries({ queryKey: queryKeys.rankings(profile.id, 'tv_seasons') });
    void queryClient.refetchQueries({ queryKey: queryKeys.rankings(profile.id, 'tv_shows') });
    // The new layout's cover and Reviews (L3m): both own their reads, and a pull is how a
    // failed one recovers. `useProfileNotes`' key; the cover's by its key.
    if (HONEY) {
      void queryClient.refetchQueries({ queryKey: queryKeys.profileCover(profile.id) });
      void queryClient.refetchQueries({ queryKey: ['profile-notes', profile.id] });
    }
  };

  const openFullActivity = () =>
    router.push({
      pathname: '/activity/by/[userId]',
      params: { userId: profile.id, name: profile.display_name || profile.username },
    });
  /** Recent activity: the whole paged list in the minimal layout, five rows in the new one. */
  const activitySection = (
    <View style={styles.section} testID="profile-recent-activity">
      <SectionHeader
        title="Recent activity"
        size="large"
        editorial
        // New layout: five rows here, the rest one tap away (§65.2 #04).
        actionLabel={HONEY && recent.length > 0 ? 'See all' : undefined}
        actionAccessibilityLabel="See all activity"
        onPressAction={HONEY && recent.length > 0 ? openFullActivity : undefined}
      />
      {feed.isPending ? (
        <SkeletonRow count={2} />
      ) : feed.isError && recent.length === 0 ? (
        /* Before the empty branch, not after it. A failed read would otherwise be
           indistinguishable from an account that has done nothing — and "Nothing
           here yet" is a statement about the reader rather than about the request.

           **`recent.length === 0` is what makes this the *first* page's error.**
           Once rows are on screen an infinite query still reports `isError` after a
           later page fails, and this state would then replace nothing but add a
           sentence about the whole read above a screenful of activity that arrived
           perfectly well. That case belongs to `ActivityPageFooter`, which apologises
           for the one page that failed and leaves the rest alone. */
        <EmptyState
          kind="couldNotLoad"
          compact
          title="Could not load your activity"
          body="Check your connection and try again."
          action={{ label: 'Try again', onPress: () => void feed.refetch() }}
        />
      ) : recent.length === 0 ? (
        <EmptyState
          kind="nothingYet"
          compact
          title="Nothing here yet"
          body="Rank or log a title and it will show up here."
        />
      ) : null}
      {/* The rows a row's step apart; the first follows the heading's row directly. */}
      <View style={styles.rows}>
        {(HONEY ? recent.slice(0, RECENT_ROWS) : recent).map((event) => {
          const summary = reactions.data?.get(event.id);
          return (
            <ActivityRow
              key={event.id}
              // §68 C: every row here is this person's; no face on the poster.
              scoped
              actorName={event.actorName}
              actorAvatarUri={event.actorAvatarUri}
              // The shared vocabulary, not a local guess. This line used to read
              // `type === 'title_logged' ? 'watched' : 'ranked'`, which called a
              // finished season "ranked" here and "finished" in the feed — one
              // event saying two things on two screens.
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
              /**
               * The same leading artwork the feed draws, from the same resolver.
               *
               * Without it an award row fell back to `<Poster uri={null}>` and
               * `MissingArtwork` drew the initial — a beige tile reading "S" where
               * the feed showed Spark, for the same event. The data was never
               * missing: this row is the same `FeedItem` from the same
               * `activityPage` call, and only the rendering differed.
               */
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
                viewerId: profile.id,
                authorId: event.actorId,
                watched: watched.data,
              })}
              timeLabel={new Date(event.activityAt).toLocaleDateString()}
              onPressTitle={() =>
                event.mediaItemId && router.push(`/title/${event.mediaItemId}`)
              }
              // The same interactions the Feed offers, because it is the same event.
              // Reading what people said about your own ranking is the point of
              // having the row here at all. Every row here is yours, and the heart is
              // offered on it as anywhere else (founder, 2026-11-11).
              reaction={activityReaction({
                summary,
                viewerId: profile.id,
                onToggle: () => void setReaction(event.id, summary?.mine ? null : 'love'),
                onOpenDetail: () => setDetailFor(event.id),
              })}
              onPressComments={() => setCommentsFor(event.id)}
              commentCount={commentCounts.data?.get(event.id) ?? 0}
            />
          );
        })}
        {HONEY ? null : (
        <ActivityPageFooter
          isFetchingNextPage={feed.isFetchingNextPage}
          isError={feed.isError}
          hasNextPage={feed.hasNextPage}
          count={recent.length}
          onRetry={() => void feed.fetchNextPage()}
        />
        )}
      </View>
    </View>
  );

  return (
    <Screen masthead>
      <AppHeader
        // The gear alone (founder, UI cohesion pass, 2026-11-06). The bell that sat
        // beside it was a second door to the inbox; the inbox's door is Feed's bell.
        settings={{ onPress: () => router.push('/settings') }}
      />
      {/* The divider every main tab draws under its header (founder final polish,
          2026-11-04). Profile was the one without it. */}
      <HeaderBoundary />
      <ScrollView
        ref={scroller}
        contentContainerStyle={styles.content}
        /**
         * **A goal's Save works on the first press with the keyboard up** (2026-09-16).
         *
         * The goal sheet is a `<Modal>`, drawn in a window of its own, but it is still a
         * React child of this scroller — and React Native's touch responder walks the
         * React tree, not the native one. With the default `'never'`, a scroller claims
         * any touch that starts while a text field is focused, *in the capture phase and
         * before the touched control is asked*, spends it dismissing the keyboard, and
         * the press never arrives. So the first Save lowered the keyboard, the sheet
         * slid down as it went, and nothing saved; the second Save worked.
         *
         * `'handled'` lets a press a control actually handles through, and still lowers
         * the keyboard for a tap on nothing. This screen has no text field of its own, so
         * the only presses it changes are the ones on sheets mounted beneath it.
         */
        keyboardShouldPersistTaps="handled"
        /**
         * The next page, asked for when the reader is within a screenful of the end.
         *
         * The three guards are the whole of the concurrency story, and
         * `isFetchingNextPage` is the one that matters: `onScroll` fires on every frame
         * of a flick, so without it a single gesture through the threshold would post
         * the same request a dozen times.
         *
         * `isError` is deliberate. A failed page must not be retried by the scroll
         * position the reader is already sitting at, or a dead connection becomes a
         * request loop — the footer offers the retry, and that is the only way back.
         */
        onScroll={onScroll}
        scrollEventThrottle={16}
        refreshControl={
          <RefreshControl
            // Still the two queries this component observes, deliberately: the spinner
            // has to be able to stop, and the sections refreshed by key above are ones
            // whose fetching state nothing here can see without inventing a subscription
            // to it. Both of these settle on their own, so the gesture always ends.
            refreshing={feed.isRefetching || stats.isRefetching}
            onRefresh={refreshAll}
            tintColor={theme.semantic.action}
            colors={[theme.semantic.action]}
          />
        }
      >
        {/* §68 (Suraj's U4 review): the cover is decoration here, centred and unobscured,
            with no control on it. The owner chooses it from Edit profile, beside the avatar
            (`CoverSetting`, with L3m's availability rules). */}
        {HONEY ? <ProfileCover cover={cover} /> : null}
        <ProfileIdentity
          // §68 C, new layout: on the page under the cover, no card; the avatar alone
          // meets the cover's lower edge, with the name at left.
          card={!HONEY}
          flat={HONEY}
          avatarMeet={HONEY ? AVATAR_MEET : undefined}
          name={profile.display_name || profile.username}
          username={profile.username}
          bio={profile.bio}
          avatarUri={profile.avatarUri}
          /* The same links a visitor sees, in the same place, because they are not one
             of the things that depend on who is looking. Read off the session profile
             rather than off `stats`: these are columns of the row `useCurrentProfile`
             already holds, so they are there on the first frame and never show a
             loading state of their own. */
          socialLinks={{
            instagram: profile.link_instagram,
            tiktok: profile.link_tiktok,
            youtube: profile.link_youtube,
            x: profile.link_x,
            website: profile.link_website,
          }}
          stats={{
            followers: stats.isPending ? '—' : (stats.data?.followers ?? 0),
            following: stats.isPending ? '—' : (stats.data?.following ?? 0),
            movies: stats.isPending ? '—' : (stats.data?.movies ?? 0),
            seasons: stats.isPending ? '—' : (stats.data?.seasons ?? 0),
          }}
          /**
           * `—` is a promise that a number is coming. When the read has failed it is a
           * promise nothing is going to keep.
           *
           * This is what the founder met on TestFlight: four dashes that never resolved,
           * with nothing on the screen admitting the request had failed and no way to ask
           * again. The `?? 0` above would have been worse — zero followers is a claim
           * about the account, not an absence of an answer — so the row steps aside for
           * the one thing the reader can act on.
           */
          statsFallback={
            stats.isError ? (
              <EmptyState
                kind="couldNotLoad"
                compact
                title="Could not load your counts"
                body="Check your connection and try again."
                action={{ label: 'Try again', onPress: () => void stats.refetch() }}
              />
            ) : undefined
          }
          /**
           * Not while the numbers are still `—`.
           *
           * The sheet would open and work — its own query does not depend on this one —
           * but a button under a dash is a button whose label says nothing about what is
           * behind it, and the wait is one round trip.
           */
          onPressFollowers={stats.isPending ? undefined : () => setFollowList('followers')}
          onPressFollowing={stats.isPending ? undefined : () => setFollowList('following')}
          onPressMovies={stats.isPending ? undefined : () => setTitleList('movies')}
          onPressSeasons={stats.isPending ? undefined : () => setTitleList('tv_seasons')}
          controls={
            /**
             * `[ Share Profile ] [ Invite friends ]`, one row.
             *
             * Share Profile is what a profile is *for*: the thing you hand to somebody
             * so they can follow you. Invite friends is the same act pointed at a person
             * who is not on Bingd yet, and on an app with no users it is the more
             * valuable of the two — so it takes the fill and comes up out of the row it
             * used to have to itself. Edit Profile is housekeeping and already has a
             * home behind the gear.
             *
             * **`bingd. Awards` has left this row.** It is a section on the page now,
             * above Goals, with its own See all into the same sheet the button opened.
             *
             * The row itself is `ProfileActions`, which is also what `/u/[username]`
             * draws — the ordering, the fill and the narrow-width behaviour all live
             * there, so the two screens cannot drift apart again. Own profile only for
             * the trailing half: an invite is from the signed-in person, and that page
             * is about somebody else.
             */
            HONEY ? (
              // Match both actions below the stats. Editing stays in Settings.
              <View style={styles.ownerControls} testID="profile-actions-text">
                <View style={styles.ownerAction}>
                  <Button
                    label="Share profile"
                    kind="secondary"
                    icon="share-outline"
                    inset="snug"
                    stretch
                    onPress={() => void shareProfile()}
                    testID="profile-share"
                  />
                </View>
                <View style={styles.ownerAction}>
                  <InviteFriendsButton kind="profile" />
                </View>
              </View>
            ) : (
              <ProfileActions
                compact
                onShare={() => void shareProfile()}
                trailing={<InviteFriendsButton size="sm" />}
              />
            )
          }
        />

        {/* **Your 2026 leads, and bingd. Awards follows it** (founder, physical Android,
            2026-09-07).

            The order was awards then goals, on the argument that an award is something
            earned and finished where a goal is in progress — identity before intention.
            The founder reversed it after a device pass, and the reason is what an owner
            opens their own profile *for*: the year they are having. This is the reader’s
            personal record, in progress, and it is the half of the page that changes
            week to week; the awards shelf is the settled half and reads better after it.

            Both still sit under the identity, stats and actions, which is unchanged: the
            page says who you are, then how you are doing, then what you have won.

            Movies goal, TV goal, then the weekly streak — all three inside this one
            section rather than the streak having a heading of its own. */}
        <GoalsSection
          userId={profile.id}
          onPressTitle={(id) => router.push(`/title/${id}`)}
          /* Own profile only. See GoalsSectionProps.streakUserId. */
          streakUserId={profile.id}
          // Section headings (heading system, 2026-11-22): the same six on somebody else's
          // profile are the same heading, where they were 12pt beside these 15.
          headingSize="large"
        />

        {/* After Your 2026: the settled half of the page, below the half that is still
            moving. See all opens the same sheet the old header button did. */}
        <ProfileAwards
          viewerId={profile.id}
          userId={profile.id}
          onSeeAll={() => setAwardsOpen(true)}
          // A badge on the shelf opens its own criteria; its rows lead where the full
          // sheet's do (founder spec §7, 2026-11-13).
          onPressTitle={(id) => router.push(`/title/${id}`)}
          onPressProfile={(handle) => router.push(`/u/${handle}`)}
          headingSize="large"
        />

        {/**
         * **See all goes to the Collection tab, not to a second list of the same
         * titles** (founder, 2026-08-29).
         *
         * The reader's own ranked collection already has a screen, and it is the
         * editable one -- rank, re-rank, log, filter. Opening a read-only sheet over
         * their own profile would be a second self-collection surface that can only
         * ever do less, which is the thing the founder's brief ruled out by name. The
         * ranked *stat* above still opens the sheet, because that control is explaining
         * a number rather than offering somewhere to go.
         */}
        <TopRanked
          userId={profile.id}
          headingSize="large"
          onPressTitle={(id) => router.push(`/title/${id}`)}
          onSeeAll={(category) =>
            // **Carrying the side they chose.** The Collection tab remembers a medium per
            // device, so arriving without saying which one meant tapping See all under
            // Movies and landing on TV. The param is read there as an expressed intent
            // and overrules the stored preference for that arrival — the same precedence
            // a tap on the selector itself already has.
            router.push({ pathname: TAB_ROUTES.collection, params: { medium: category } })
          }
        />

        {/* §65.2 #04 order in the new layout: Top ranked → Recent activity (five) →
            Watchlist → Lists → Reviews. The minimal layout keeps activity last. */}
        {HONEY ? activitySection : null}

        {/* Immediately after Top Ranked, and that order is the product decision rather
            than a layout one: what somebody loves, then what they want to watch next. */}
        <ProfileWatchlist
          userId={profile.id}
          onPressTitle={(id) => router.push(`/title/${id}`)}
          headingSize="large"
        />

        {/* **Lists, after Watchlist and before Recent activity** (founder, 2026-09-19).
            Deliberately not promoted above the Watchlist in v1: what somebody loves,
            then what they are about to watch, then what they have curated.

            **Public lists only, read-only — and that is true of the owner's own shelf
            too.** It shows what a visitor would see, so an owner holding four private
            lists reads "Nothing public yet" and learns the privacy model by looking at
            it. `Manage ›` is always here and opens the same screen Collection's
            `My lists ›` does, which is why the push carries its own `entry`: the split
            between the two doors is the discoverability measurement (§M, §Q.6). */}
        <ProfileLists
          ownerId={profile.id}
          isOwner
          onOpenList={(listId) => router.push(`/lists/${listId}?surface=profile_shelf`)}
          onManage={() => router.push('/lists?entry=profile_manage')}
          headingSize="large"
        />

        {HONEY ? null : activitySection}
        {HONEY ? (
          <ProfileReviews
            userId={profile.id}
            viewerId={profile.id}
            watched={watched.data}
            onPressTitle={(id) => router.push(`/title/${id}`)}
          />
        ) : null}
      </ScrollView>

      {/* The titles one Unranked sitting ranked (20261020000100). Mounted only while
          open, like every other sheet here. */}
      {rankingBatchFor ? (
        <RankingBatchSheet
          eventId={rankingBatchFor.id}
          medium={rankingBatchFor.medium as 'movies' | 'tv_seasons'}
          actorId={rankingBatchFor.actorId}
          viewerId={profile.id}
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

      <ReactionDetail
        summary={detailFor ? (reactions.data?.get(detailFor) ?? null) : null}
        onClose={() => setDetailFor(null)}
        onPressPerson={(username) => {
          setDetailFor(null);
          router.push(`/u/${username}`);
        }}
      />

      <CommentSheet
        eventId={commentsFor}
        mediaItemId={openComments?.mediaItemId ?? null}
        title={openComments?.title ?? null}
        viewerId={profile.id}
        watched={watched.data}
        onClose={() => setCommentsFor(null)}
        onPressPerson={(handle) => {
          setCommentsFor(null);
          router.push(`/u/${handle}`);
        }}
      />

      {awardsOpen ? (
        <AwardsSheet
          viewerId={profile.id}
          userId={profile.id}
          // The same drill-down the goals bars have, now on every row: a number the
          // reader is shown is one they can open and check, and each contributing
          // title or person leads where it already leads everywhere else.
          onPressTitle={(id) => {
            setAwardsOpen(false);
            router.push(`/title/${id}`);
          }}
          onPressProfile={(username) => {
            setAwardsOpen(false);
            router.push(`/u/${username}`);
          }}
          onClose={() => setAwardsOpen(false)}
        />
      ) : null}

      {/* Mounted only while open, like every other sheet here: it runs a paged read and
          a relationship lookup on mount, and one that stayed mounted would run them on
          every visit to this tab for a list nobody asked for. */}
      <FollowListSheet
        kind={followList}
        userId={profile.id}
        name={profile.display_name || profile.username}
        viewerId={profile.id}
        isSelf
        onClose={() => setFollowList(null)}
      />
      <RankedTitlesSheet
        category={titleList}
        onChangeCategory={setTitleList}
        userId={profile.id}
        name={profile.display_name || profile.username}
        isSelf
        onPressTitle={(id) => {
          setTitleList(null);
          router.push(`/title/${id}`);
        }}
        onClose={() => setTitleList(null)}
      />
    </Screen>
  );
}

/** How many recent rows the new layout shows before See all (§65.2 #04). */
const RECENT_ROWS = 5;

const styles = StyleSheet.create({
  ownerControls: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'stretch',
    gap: theme.space[2],
  },
  ownerAction: { flexBasis: 138, flexGrow: 1, flexShrink: 1, minWidth: 0 },
  content: { paddingBottom: theme.space[10] },
  /**
   * A profile section: 20pt of seam, then the heading's 44pt row, whose 13pt under the line
   * is the heading-to-content step (`section.headingToContent`, heading-system.md §4), so
   * the content follows it with no gap of its own.
   */
  section: { paddingTop: theme.space[5] },
  // Activity rows a row's step apart, as they were before the heading's gap was taken out.
  rows: { gap: theme.space[2] },
});
