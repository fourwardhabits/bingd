import {useNewUnlocks} from '../awards/use-new-unlocks';
import {trackCelebrations} from '../awards/celebration-queue';
import { useEffect, useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { useCurrentProfile } from '@/features/auth';
import { today } from '@/features/collection/dates';
import { taggableWith, useTaggablePeople } from '@/features/collection/use-companions';
import { track } from '@/lib/analytics';
import { theme } from '@/ui/tokens';
import { BucketChoices, Poster, Sheet, Text, type BucketChoicesProps } from '@/ui/components';

import { LogPageHead } from '@/features/collection/LogPageHead';
import { HONEY } from '@/ui/tokens/wine';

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
  /** The landscape still for the new layout's head (P17); absent, the poster is cropped. */
  backdropUri?: string | null;
  count?:number; rank?:string; format?:string;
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
  backdropUri = null,
  count,rank,format,subtitle = null,
  onClose,
  onRank,
  onSaved,
  onDismissed,
}: LogAnotherWatchSheetProps) {
  const profile = useCurrentProfile();
  const detectBeforeRank = useNewUnlocks(profile.id);
  function captureLogAwards(){
    trackCelebrations(detectBeforeRank().then(rows=>rows.map(row=>({kind:'award' as const,...row}))));
  }
  const people = useTaggablePeople(profile.id);

  const [date, setDate] = useState<string | null>(today());
  // Whether the reader touched the date: untouched means the sheet's own default stands,
  // which is exactly what `today_default` records.
  const [chosen, setChosen] = useState(false);
  const [companions, setCompanions] = useState<string[]>([]);
  // The viewing owns this private note. Freeze the draft for retries since an uncertain
  // failure may have committed. The title-level review stays untouched.
  const [note, setNote] = useState('');
  const [memory, setMemory] = useState('');
  /**
   * **Share this watch's note as its own review** (B403R). Off every time the sheet opens,
   * whatever the reader usually chooses: a watch is shared only by choosing it here or in
   * its editor. Written after the watch is saved, on that watch only.
   */
  const [share, setShare] = useState(false);
  const [spoilers, setSpoilers] = useState(false);
  const operation = useRef<string | null>(null);
  const [uncertain, setUncertain] = useState(false);
  /**
   * **The watch this sheet saved** (B1225): its id and the note it was saved with, once the
   * save is known to have committed. From then on a band never logs again — a replay of the
   * operation would drop any change silently — the details stay frozen as saved, and only
   * this watch's sharing is written, on this id, before anything ranks.
   */
  const committed = useRef<{ id: string; note: string | null } | null>(null);
  const [saved, setSaved] = useState(false);
  /**
   * A sharing write whose answer was lost, or that may have landed (B1225): the note may be
   * public. Cleared only by a confirmed sharing write on this watch, so Share off then makes
   * it private explicitly, and nothing ranks until one has landed.
   */
  const shareUnknown = useRef(false);
  const [shareUncertain, setShareUncertain] = useState(false);
  const busy = useRef(false);
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  const close = () => {
    if (saving) return;
    const leave=()=>{live.current=false;onClose();};
    if(HONEY && !committed.current && !uncertain && (note.trim() || chosen || companions.length)){
      Alert.alert('Discard this watch?', 'Your changes will be lost.', [{text:'Keep editing',style:'cancel'},{text:'Discard',style:'destructive',onPress:leave}]);
    } else leave();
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
    if (memory && !share) {
      setError('Check your review and private note before saving.');
      return;
    }
    if (share && !normalWatchNote(note)) {
      setError('Write a note to share it as a review.');
      return;
    }
    busy.current = true;
    setSaving(true);
    setError(null);
    let watch = committed.current;
    if (!watch) {
      const operationId = (operation.current ??= newOperationId());
      const result = await logRewatch({
        operationId,
        mediaItemId,
        watchedOn: date,
        basis,
        note: normalWatchNote(note),
        memory,
        spoilers,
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
          definite && result?.outcome === 'failed'
            ? result.message
            : 'Could not confirm this watch was saved.',
        );
        return;
      }
      watch = { id: result.watchEventId, note: normalWatchNote(note) };
      committed.current = watch;
      if (live.current) setSaved(true);
    }

    /**
     * **This watch's sharing, as the reader chose it, before anything ranks** (B1225):
     * shared when Share is on; made private, explicitly, when it is off after a sharing write
     * that may have landed. Always on the saved id, against the saved note, so the server's
     * stale-text check still holds.
     */
    if (!memory && (share || shareUnknown.current)) {
      const shared = await setWatchSharing({
        operationId: newOperationId(),
        watchEventId: watch.id,
        visibility: share ? 'public' : 'private',
        spoilers: share ? spoilers : false,
        expectedNote: watch.note,
      }).catch(() => null);
      if (!shared || shared.outcome === 'failed') {
        // A lost answer, or a refusal that may have committed: the note may be public now.
        if (!shared || shared.changed === true) shareUnknown.current = true;
        // The watch is saved and stays this one: a band again writes only its sharing.
        busy.current = false;
        onSaved();
        if (!live.current) return;
        setSaving(false);
        setShareUncertain(shareUnknown.current);
        const why =
          shared?.outcome === 'failed' && shared.changed !== true
            ? shared.message
            : 'Try again.';
        setError(
          !share
            ? `Your watch is saved, but we couldn’t confirm its note is private. ${why}`
            : shareUnknown.current
              ? `Your watch is saved, but we couldn’t confirm whether its note was shared. ${why}`
              : `Your watch is saved, but its note wasn’t shared. ${why}`,
        );
        return;
      }
      shareUnknown.current = false;
      if (live.current) setShareUncertain(false);
    }

    // Keep the guard set after success to prevent another submission before dismissal.
    track({ name: 'watch_logged', props: { kind: 'rewatch', basis, surface: 'title' } });
    // Refresh the saved viewing even when the reader dismissed the sheet during the save:
    // held for the re-rank that follows, or at once when none will.
    onSaved({ ranking: live.current });
    if (!live.current) return;
    setSaving(false);
    track({ name: 'rewatch_decision', props: { choice: 'recheck' } });
    captureLogAwards();
    onRank(watch.id, bucket);
  };

  const buckets = (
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
  );
  // What the last band tap left: said where the next tap is, on the page (P17).
  const status = (
    <>
      {error ? (
        <Text variant="footnote" tone="action" style={styles.status} testID="rewatch-error">
          {error}
        </Text>
      ) : null}
      {uncertain ? (
        <Text
          variant="footnote"
          tone="tertiary"
          style={styles.status}
          testID="rewatch-retry-hint"
        >
          Choose a band to try again with these details. It will not be saved twice.
        </Text>
      ) : null}
    </>
  );
  const n=count==null?null:count+1;
  const suffix=n && (n%100<11 || n%100>13) ? ({1:'st',2:'nd',3:'rd'} as Record<number,string>)[n%10]??'th':'th';
  const context=n?'Your '+n+suffix+' watch':'Another watch';
  const meta=[subtitle,format].filter(Boolean).join(' · ');
  return (
    // P17 (owner review): the new layout's log page, the same frame and head as logging a
    // title, with the rows first and How was it? last. The fallback keeps its sheet.
    <Sheet
      visible={open}
      onClose={close}
      onDismissed={onDismissed}
      label={`Log another watch of ${title}`}
      fullPage={HONEY} immersiveArtwork={HONEY}
    >
      <ScrollView
        contentContainerStyle={[styles.content, HONEY && styles.pageContent]}
        keyboardShouldPersistTaps="handled"
        bounces={false}
        testID="rewatch-scroll" style={HONEY ? {flex:1} : undefined}
      >
        {HONEY ? (
          <LogPageHead
            backdropUri={backdropUri}
            posterUri={posterUri}
            posterTitle={title}
            heading={title}
            meta={meta}
            label="Log rewatch"
            onClose={close}
          />
        ) : (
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
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close"
              onPress={close}
              hitSlop={theme.space[3]}
            >
              <Text variant="callout" tone="secondary">
                Close
              </Text>
            </Pressable>
          </View>
        )}

        {HONEY ? null : buckets}
        {HONEY ? null : status}
        {HONEY && <Text variant="footnote" tone="secondary" style={{marginHorizontal:theme.layout.gutter}}>{context}{rank?' · Currently '+rank:''}</Text>}
        <WatchDetailsRows context={context}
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
            memory,
            onMemory: setMemory,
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
              // Once the watch is saved its details are frozen, but its sharing is still the
              // reader's to choose, on this watch (B1225).
              enabled: saved && !saving,
              // Never "only you" while a lost sharing answer may have made it public.
              caption:
                shareUncertain && !share
                  ? 'It may be shared now. Choose a band to make it private.'
                  : undefined,
            },
          }}
          disabled={saving || uncertain || saved}
          layout={HONEY || memory ? 'log' : undefined}
        />
        {HONEY && saved && !saving && share && !memory && error ? (
          <Pressable accessibilityRole="button" onPress={() => {
            setShare(false);
            setSpoilers(false);
            setError(null);
          }} style={{ padding: theme.space[4] }}>
            <Text tone="action">Keep as a private note</Text>
          </Pressable>
        ) : null}
        {HONEY ? status : null}
        {HONEY ? buckets : null}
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
  prompt: { textAlign: HONEY?'left':'center' },
  // The page's foot: the question closes the rows above, as the log page's does.
  pageContent: { flexGrow:1, gap: theme.space[3], paddingBottom:10 },
  status: { paddingHorizontal: theme.layout.gutter, textAlign: 'center' },
});
