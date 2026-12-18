import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { useCurrentProfile } from '@/features/auth';
import { today } from '@/features/collection/dates';
import { taggableWith, useTaggablePeople } from '@/features/collection/use-companions';
import { track } from '@/lib/analytics';
import { theme } from '@/ui/tokens';
import {
  BucketChoices,
  Poster,
  Sheet,
  Text,
  type BucketChoicesProps,
} from '@/ui/components';

import { WatchDetailsRows } from './WatchDetailsRows';
import { logRewatch, newOperationId, setWatchSharing } from './writes';
import { normalWatchNote, WATCH_NOTE_MAX_LENGTH, type WatchBasis } from './watch-history';

type BucketId = Parameters<BucketChoicesProps['onSelect']>[0];

export type LogAnotherWatchSheetProps = {
  open: boolean;
  title: string;
  mediaItemId: string;
  /** The log sheet's header: the poster and "2024 · Movie". */
  posterUri?: string | null;
  subtitle?: string | null;
  onClose: () => void;
  /**
   * The watch is saved and the reader chose how it felt this time. The caller opens the
   * ordinary comparisons for that band, tied to this viewing.
   */
  onRank: (watchEventId: string, bucket: BucketId) => void;
  /**
   * The collection changed (or may have). `ranking` is true when `onRank` follows at once,
   * so the caller can hold its refresh for that re-rank (B403R P, `open-first.ts`); a
   * failed, uncertain or unshared save, or a sheet dismissed mid-save, refreshes now.
   */
  onSaved: (next?: { ranking: boolean }) => void;
  /**
   * iOS has finished dismissing this sheet, forwarded from `Sheet`. The hand-off to the
   * comparisons is to another modal, which may not be presented until this one has gone
   * (`Sheet.onDismissed`), which is why the caller keeps this mounted while it leaves.
   */
  onDismissed?: () => void;
};

/**
 * *Log another watch* — **the ordinary log sheet, in rewatch mode** (founder QA,
 * 2026-09-21).
 *
 * The previous version was a sparse form of its own, and read as a second product flow.
 * This is the log sheet's layout, piece for piece: the poster header with Close, **How was
 * it?** with the same three bands (`BucketChoices`), then the same optional rows — Who I
 * watched with, Note, Watch date (`WatchDetailsRows`) — all closed by default.
 *
 * ---------------------------------------------------------------------------
 * THE TRANSACTION
 *
 * Choosing a band is the act. It (1) saves the new watch with its details in one call
 * (`log_rewatch_with_details`), then (2) opens the ordinary comparisons for that band,
 * tied to this viewing (`rank_again` with its id). Backing out, closing, killing the app
 * or never finishing leaves the watch saved and the ranking exactly as it was: the session
 * runs over the existing placement and commits only when it completes (20260826000500).
 * There is no Re-check / Keep-at-#N step, and nothing assumes last time's band.
 */
export function LogAnotherWatchSheet({
  open,
  title,
  mediaItemId,
  posterUri = null,
  subtitle = null,
  onClose,
  onRank,
  onSaved,
  onDismissed,
}: LogAnotherWatchSheetProps) {
  const profile = useCurrentProfile();
  const people = useTaggablePeople(profile.id);

  const [date, setDate] = useState<string | null>(today());
  // Whether the reader touched the date: untouched means the sheet's own default stands,
  // which is exactly what `today_default` records.
  const [chosen, setChosen] = useState(false);
  const [companions, setCompanions] = useState<string[]>([]);
  // The viewing owns this private note. Freeze the draft for retries since an uncertain
  // failure may have committed. The title-level review stays untouched.
  const [note, setNote] = useState('');
  /**
   * **Share this watch's note as its own review** (B403R). Off every time the sheet opens,
   * whatever the reader usually chooses: a watch is shared only by choosing it here or in
   * its editor. Written after the watch is saved, on that watch only.
   */
  const [share, setShare] = useState(false);
  const [spoilers, setSpoilers] = useState(false);
  const operation = useRef<string | null>(null);
  const [uncertain, setUncertain] = useState(false);
  const busy = useRef(false);
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  const close = () => {
    live.current = false;
    onClose();
  };
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // A chosen person who is no longer taggable (a lapsed follow) stays removable as an anonymous
  // chip: no stale name, and gone once deselected.
  const unavailable = companions
    .filter((id) => !(people.data ?? []).some((person) => person.id === id))
    .map((id) => ({ id, name: 'Unavailable person', username: '', avatarUri: null }));

  const basis = ((): Exclude<WatchBasis, 'diary'> => {
    if (date === null) return 'none';
    return chosen ? 'reader' : 'today_default';
  })();

  const choose = async (bucket: BucketId) => {
    if (busy.current) return;
    if (share && !normalWatchNote(note)) {
      setError('Write a note to share it as a review.');
      return;
    }
    busy.current = true;
    setSaving(true);
    setError(null);
    const operationId = (operation.current ??= newOperationId());
    const result = await logRewatch({
      operationId,
      mediaItemId,
      watchedOn: date,
      basis,
      note: normalWatchNote(note),
      companionIds: companions,
    }).catch(() => null);

    if (!result || result.outcome === 'failed' || !result.watchEventId) {
      busy.current = false;
      // A confirmed refusal unlocks this draft unless a previous attempt may have committed.
      // Refresh the collection after an uncertain result, even if the sheet has closed.
      const definite = !uncertain && result?.outcome === 'failed' && result.changed !== true;
      if (definite) operation.current = null;
      else onSaved();
      if (!live.current) return;
      setSaving(false);
      if (!definite) setUncertain(true);
      setError(
        definite && result?.outcome === 'failed' ? result.message : 'Could not confirm this watch was saved.',
      );
      return;
    }

    if (share) {
      const shared = await setWatchSharing({
        operationId: newOperationId(),
        watchEventId: result.watchEventId,
        visibility: 'public',
        spoilers,
        expectedNote: normalWatchNote(note),
      }).catch(() => null);
      if (!shared || shared.outcome === 'failed') {
        // The watch is saved, privately. The sheet stays: a band again replays the same
        // operation (the same watch, never a second) and shares it before ranking.
        busy.current = false;
        onSaved();
        if (!live.current) return;
        setSaving(false);
        setError(
          `Your watch is saved, but its note wasn’t shared. ${shared?.outcome === 'failed' ? shared.message : 'Try again.'}`,
        );
        return;
      }
    }

    // Keep the guard set after success to prevent another submission before dismissal.
    track({ name: 'watch_logged', props: { kind: 'rewatch', basis, surface: 'title' } });
    // Refresh the saved viewing even when the reader dismissed the sheet during the save:
    // held for the re-rank that follows, or at once when none will.
    onSaved({ ranking: live.current });
    if (!live.current) return;
    setSaving(false);
    track({ name: 'rewatch_decision', props: { choice: 'recheck' } });
    onRank(result.watchEventId, bucket);
  };

  return (
    <Sheet visible={open} onClose={close} onDismissed={onDismissed} label={`Log another watch of ${title}`}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" bounces={false}>
        <View style={styles.header}>
          <Poster uri={posterUri} title={title} size="xs" />
          <View style={styles.headerText}>
            <Text variant="headline" numberOfLines={2}>
              {title}
            </Text>
            <Text variant="footnote" tone="tertiary">
              {['Another watch', subtitle].filter(Boolean).join(' · ')}
            </Text>
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={close} hitSlop={theme.space[3]}>
            <Text variant="callout" tone="secondary">
              Close
            </Text>
          </Pressable>
        </View>

        <View style={styles.buckets}>
          <Text variant="title2" style={styles.prompt}>
            How was it?
          </Text>
          <BucketChoices
            selected={null}
            onSelect={(bucket) => void choose(bucket)}
            testID="rewatch-bucket-choices"
          />
        </View>

        {error ? (
          <Text variant="footnote" tone="action" style={styles.status} testID="rewatch-error">
            {error}
          </Text>
        ) : null}
        {uncertain ? (
          <Text variant="footnote" tone="tertiary" style={styles.status} testID="rewatch-retry-hint">
            Choose a band to try again with these details. It will not be saved twice.
          </Text>
        ) : null}

        <WatchDetailsRows
          date={date}
          onDate={(iso) => {
            setDate(iso);
            setChosen(true);
          }}
          people={taggableWith(people.data ?? [], unavailable)}
          peopleLoading={people.isPending}
          companionIds={companions}
          onToggleCompanion={(id) =>
            setCompanions((current) =>
              current.includes(id) ? current.filter((c) => c !== id) : [...current, id],
            )
          }
          note={{
            kind: 'watch',
            value: note,
            onChangeText: setNote,
            maxLength: WATCH_NOTE_MAX_LENGTH,
            share: {
              visibility: share ? 'public' : 'private',
              spoilers,
              onVisibility: (next) => {
                setShare(next === 'public');
                setError(null);
              },
              onSpoilers: setSpoilers,
            },
          }}
          disabled={saving || uncertain}
        />
      </ScrollView>
    </Sheet>
  );
}

// The log sheet's own measurements, so the two sheets are the same shape.
const styles = StyleSheet.create({
  content: { paddingBottom: theme.space[4], gap: theme.space[4] },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.space[3],
    paddingHorizontal: theme.layout.gutter,
    paddingTop: theme.space[2],
  },
  headerText: { flex: 1, gap: 2 },
  buckets: { gap: theme.space[3], paddingHorizontal: theme.layout.gutter },
  prompt: { textAlign: 'center' },
  status: { paddingHorizontal: theme.layout.gutter, textAlign: 'center' },
});
