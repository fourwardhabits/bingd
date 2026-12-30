import { ReviewPreview } from '@/features/profile/ReviewPreview';
import { View } from 'react-native';

import { shouldMask, type useWatched } from '@/features/collection/use-watched';
import { watchLabel } from '@/features/feed/activity';
import { posterUri } from '@/lib/images';
import { compactName } from '@/lib/titles';
import { SectionHeader, SpoilerNote, TitleRow } from '@/ui/components';
import { createThemedStyles } from '@/ui/tokens';

import { useProfileNotes } from './use-public-profile';

export type ProfileReviewsProps = {
  userId: string;
  viewerId: string;
  watched: ReturnType<typeof useWatched>['data'];
  onPressTitle: (mediaItemId: string) => void;
};

/**
 * **Reviews, last on the owner's profile** (§65.2 #04: Top ranked → Recent activity →
 * Watchlist → Lists → Reviews; new layout only).
 *
 * The same read and predicate as a visitor's Reviews section (`useProfileNotes`, through
 * `public_notes`), so an owner sees exactly the reviews other people see on them and no
 * private note. Absent when there are none, as on a visitor's view. A review is the
 * owner's own, so nothing is masked and there is nothing to report.
 */
export function ProfileReviews({
  userId,
  viewerId,
  watched,
  onPressTitle,
}: ProfileReviewsProps) {
  const styles = useStyles();
  const notes = useProfileNotes(userId);
  if (!notes.data?.length) return null;
  return (
    <View style={styles.section} testID="profile-reviews">
      <ReviewPreview entries={notes.data}>
        {(entry, leave) => (
          <View key={entry.id} style={styles.note}>
            <TitleRow
              boldTitle
              title={
                compactName({
                  kind: entry.kind,
                  title: entry.title,
                  seriesTitle: entry.seriesTitle,
                }) ?? entry.title
              }
              posterUri={posterUri(entry.posterPath)}
              secondary={watchLabel(entry.watchNumber) ?? undefined}
              onPress={() => leave(() => onPressTitle(entry.mediaItemId))}
            />
            <View style={styles.noteBody}>
              <SpoilerNote
                text={entry.note}
                hasSpoilers={entry.hasSpoilers}
                masked={shouldMask({
                  hasSpoilers: entry.hasSpoilers,
                  mediaItemId: entry.mediaItemId,
                  viewerId,
                  authorId: userId,
                  watched,
                })}
                identity={{ viewerId, kind: 'review', id: entry.id }}
                numberOfLines={4}
                titleForLabel={entry.title}
              />
            </View>
          </View>
        )}
      </ReviewPreview>
    </View>
  );
}

const useStyles = createThemedStyles((theme) => ({
  section: { paddingTop: theme.space[5] },
  note: { paddingBottom: theme.space[4] },
  noteBody: { paddingHorizontal: theme.layout.gutter, paddingTop: theme.space[1] },
}));
