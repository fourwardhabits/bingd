import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import {
  ScrollView,
  StyleSheet,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';

import { useCurrentProfile } from '@/features/auth';
import { shouldMask, useWatched } from '@/features/collection/use-watched';
import { activityMetadata, activitySentence, watchLabel } from '@/features/feed/activity';
import { activityLead } from '@/features/feed/ActivityLead';
import { ActivityPageFooter } from '@/features/feed/ActivityPageFooter';
import { CommentSheet } from '@/features/feed/CommentSheet';
import { isNearEnd } from '@/features/feed/near-end';
import { RankingBatchSheet } from '@/features/feed/RankingBatchSheet';
import { activityReaction } from '@/features/feed/reaction-summary';
import { ReactionDetail } from '@/features/feed/ReactionDetail';
import { useCommentCounts } from '@/features/feed/use-comments';
import { feedItems, useActorActivity, type FeedItem } from '@/features/feed/use-feed';
import { useReactions, useSetReaction } from '@/features/feed/use-reactions';
import { WatchlistGroupSheet } from '@/features/feed/WatchlistGroupSheet';
import { batchMedium } from '@/features/ranking/RankedSummary';
import { posterUri } from '@/lib/images';
import { ActivityRow, EmptyState, Screen, SkeletonRow } from '@/ui/components';
import { theme } from '@/ui/tokens';
import { HONEY } from '@/ui/tokens/wine';

/**
 * **A profile's full activity** (§65.2 #04).
 *
 * The new profile layout shows five recent rows between Top ranked and the Watchlist;
 * this is where its See all goes, so the whole history stays one tap away. The same read
 * as the profile (`useActorActivity`, same key), so the rows already loaded there are here
 * on the first frame, and `feed_events_read` decides what a viewer may see: a profile this
 * viewer may not read answers nothing, which reads as nothing.
 *
 * Paging is the profile's own rule: the next page when the reader is near the end, one
 * request at a time, and a failed page offers a retry in its footer rather than being
 * asked for again by the scroll position the reader is sitting at.
 */
export default function ProfileActivityScreen() {
  const router = useRouter();
  const viewer = useCurrentProfile();
  const { userId, name } = useLocalSearchParams<{ userId?: string; name?: string }>();
  const actorId = typeof userId === 'string' && userId ? userId : null;
  const feed = useActorActivity(actorId);
  const watched = useWatched(viewer.id);
  const recent = useMemo(() => feedItems(feed.data?.pages), [feed.data]);
  const eventIds = useMemo(() => recent.map((event) => event.id), [recent]);
  const reactions = useReactions(eventIds, viewer.id);
  const commentCounts = useCommentCounts(eventIds, viewer.id);
  const { setReaction } = useSetReaction(viewer.id);
  const [commentsFor, setCommentsFor] = useState<string | null>(null);
  const [detailFor, setDetailFor] = useState<string | null>(null);
  const [watchlistGroupFor, setWatchlistGroupFor] = useState<string | null>(null);
  const [rankingBatchFor, setRankingBatchFor] = useState<{
    id: string;
    medium: string;
    actorId?: string;
  } | null>(null);
  const openComments = commentsFor ? (recent.find((e) => e.id === commentsFor) ?? null) : null;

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

  const onScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (!feed.hasNextPage || feed.isFetchingNextPage || feed.isError) return;
    if (isNearEnd(event)) void feed.fetchNextPage();
  };

  const title = typeof name === 'string' && name ? `${name}'s activity` : 'Activity';
  return (
    <Screen includeBottomInset edges={['left', 'right']}>
      <Stack.Screen options={{ title }} />
      <ScrollView
        contentContainerStyle={styles.content}
        onScroll={onScroll}
        scrollEventThrottle={16}
        testID="profile-activity"
      >
        {feed.isPending ? (
          <SkeletonRow count={4} />
        ) : feed.isError && recent.length === 0 ? (
          <EmptyState
            kind="couldNotLoad"
            compact
            title="Could not load this activity"
            body="Check your connection and try again."
            action={{ label: 'Try again', onPress: () => void feed.refetch() }}
          />
        ) : recent.length === 0 ? (
          <EmptyState
            kind="nothingYet"
            compact
            title="Nothing here yet"
            body="Ranks, logs and reviews show up here."
          />
        ) : null}
        <View style={styles.rows}>
          {recent.map((event) => {
            const summary = reactions.data?.get(event.id);
            const sentence = sentenceOf(event);
            return (
              <ActivityRow
                key={event.id}
                // §68 C: one person's full activity; no face on the poster.
                scoped
                actorName={event.actorName}
                actorAvatarUri={event.actorAvatarUri}
                verb={sentence.verb}
                tail={sentence.tail}
                tailAction={sentence.tailAction}
                companions={event.companions}
                title={event.title}
                year={event.year}
                // §68 C: the viewing's own number, from the same read as its frozen score
                // (`feed_watch_scores`): "2nd watch · 2025". A first viewing says nothing, as
                // in the Feed. New layout only; the minimal layout's rows are unchanged.
                watchLabel={HONEY ? watchLabel(event.watchNumber) : null}
                posterUri={posterUri(event.posterPath)}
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
                reaction={activityReaction({
                  summary,
                  viewerId: viewer.id,
                  onToggle: () => void setReaction(event.id, summary?.mine ? null : 'love'),
                  onOpenDetail: () => setDetailFor(event.id),
                })}
                onPressComments={() => setCommentsFor(event.id)}
                commentCount={commentCounts.data?.get(event.id) ?? 0}
              />
            );
          })}
          <ActivityPageFooter
            isFetchingNextPage={feed.isFetchingNextPage}
            isError={feed.isError}
            hasNextPage={feed.hasNextPage}
            count={recent.length}
            onRetry={() => void feed.fetchNextPage()}
          />
        </View>
      </ScrollView>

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
      {watchlistGroupFor ? (
        <WatchlistGroupSheet
          eventId={watchlistGroupFor}
          onPressTitle={(id) => {
            setWatchlistGroupFor(null);
            router.push(`/title/${id}`);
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
        viewerId={viewer.id}
        watched={watched.data}
        onClose={() => setCommentsFor(null)}
        onPressPerson={(handle) => {
          setCommentsFor(null);
          router.push(`/u/${handle}`);
        }}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { paddingTop: theme.space[3], paddingBottom: theme.space[6] },
  rows: { gap: theme.space[1] },
});
