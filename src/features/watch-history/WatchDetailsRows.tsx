import { WatchWriting } from '../collection/WatchWriting';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { CompanionPicker } from '@/features/collection/CompanionPicker';
import { formatWatchDate, today } from '@/features/collection/dates';
import { NoteClaims, NoteInput } from '@/features/collection/NoteComposer';
import type { NoteVisibility } from '@/features/collection/writes';
import type { TitleNote } from '@/features/collection/use-title-note';
import { taggableWith, type Person } from '@/features/collection/use-companions';
import { WatchDatePicker } from '@/features/collection/WatchDatePicker';
import { EDIT_ICON_NAME, SheetRow, Text } from '@/ui/components';
import { createThemedStyles } from '@/ui/tokens';

import { clampWatchNote, watchNoteLength } from './watch-history';

/** The same ceiling `set_watch_details` enforces through `watch_tags.max_per_watch`. */
const MAX_COMPANIONS = 10;

/** How close to a watch note's limit the count appears: the last tenth of 1,000. */
const NEAR_LIMIT = 100;

/**
 * Which note the Note row edits — two different objects, never one through the other.
 *
 *   title  The title's one note, the review (`user_media.note` via `save_note`), with its
 *          two claims, Share and Spoilers. *Log another watch* (`LogAnotherWatchSheet`).
 *   watch  This watch's own note (`watch_events.note` via `set_watch_details`): owner-only
 *          by schema, so it has no claims, only the line saying so. *Edit watch* in Watch
 *          History (FU1113-A). The caller holds the draft and writes it on its own Save.
 */
export type WatchDetailsNote =
  | { kind: 'title'; titleNote: TitleNote }
  | {
      kind: 'watch';
      value: string;
      memory?: string;
      onMemory?: (value: string) => void;
      onChangeText: (next: string) => void;
      /** The column's limit; typing stops here. */
      maxLength: number;
      /**
       * **Share as a review, decided while writing** (founder QA, 2026-11-16). The same two
       * claims the log sheet's note has. They do not make this note public — it stays on
       * this watch, owner-only — they ask Save to publish a copy of it as the title's
       * review, with this spoiler flag. Off whenever the editor opens.
       */
      /** Said in place of the claims when this watch cannot be shared (B403R). */
      privateHint?: string;
      share?: {
        visibility: NoteVisibility;
        spoilers: boolean;
        onVisibility: (next: NoteVisibility) => void;
        onSpoilers: (next: boolean) => void;
        /**
         * The claims stay usable while `disabled` freezes the rest (B1225): a watch already
         * saved keeps its sharing the reader's to choose. Absent, they follow `disabled`.
         */
        enabled?: boolean;
        /** Said in place of the usual caption, when the usual one would not be true (B1225). */
        caption?: string;
      };
    };

/** What the claims say under a watch's note: what Save will do with each choice. */
export function watchShareCaption(visibility: NoteVisibility, spoilers: boolean): string {
  if (visibility === 'private') return 'Only you see this note.';
  return spoilers
    ? 'Save shares it as your review of this watch, hidden from every other reader until they tap Show.'
    : 'Save shares it as your review of this watch. Your other reviews stay as they are.';
}

export type WatchDetailsRowsProps = {
  /** `YYYY-MM-DD`, or null for *Earlier* — seen, at a time nobody recorded. */
  date: string | null;
  onDate: (iso: string | null) => void;
  /** The reader's mutual follows, plus anybody already on this watch. */
  people: Person[];
  peopleLoading?: boolean;
  companionIds: string[];
  onToggleCompanion: (id: string) => void;
  /**
   * The note the Note row edits (`WatchDetailsNote`). For `title`, the caller owns the
   * `useTitleNote` because it owns the commit: it must `flush()` when the reader presses
   * Save or picks a bucket. For `watch`, the caller owns the draft and its write.
   */
  note: WatchDetailsNote;
  /**
   * The hairline above the rows, which the log sheet draws. A Watch History card's editor
   * draws its own boundary above its header and passes `false`, so the editor is one ruled
   * region rather than two rules a few points apart (founder spec §5: fewer dividers).
   */
  ruled?: boolean;
  /**
   * Every control shut, values still shown: the Watch History editor passes it while its
   * Save is in flight (Codex review, #287). The save writes a snapshot of the draft and a
   * success closes the editor, so anything changed during the request would be dropped
   * without a word; shutting the controls means nothing can be.
   */
  disabled?: boolean;
  /** The row open when the editor opens: the Note, for a card's *Share as a review*. */
  initialOpen?: 'who' | 'note' | 'date';
  /**
   * **The log page's rows** (P17, new layout; Log another watch): *Watch date · Watched with ·
   * Note · Share as review*, ruled between the gutters, with the share claims as their own
   * row rather than inside the note. The watch-history editor keeps its own order.
   */
  context?: string;
  layout?: 'log';
};

type Open = 'who' | 'note' | 'date' | null;

/**
 * A watch's own details — **Who I watched with, Note, Watch date** — in the log sheet's own
 * rows (founder QA, 2026-09-21: "reuse the ranking/log detail components rather than
 * creating parallel flows"; design-system.md §11b).
 *
 * The same `SheetRow`s, the same `CompanionPicker`, the same note field (`NoteInput`, the
 * log sheet's own) and the same `WatchDatePicker`, in the same order and **all closed by
 * default**, with the same `Add` values. Used by the rewatch sheet and by editing a watch in
 * Watch History, so the two cannot drift from the ordinary log.
 *
 * **The Note row edits one of two notes, named by the caller** (`WatchDetailsNote`).
 *
 * *Log another watch* edits the title's one note, the review, with its two claims (founder
 * decision, 2026-09-25): there is one note per title and one place it is published from.
 *
 * *Edit watch* in Watch History edits **this watch's own note** (FU1113-A, 2026-11-13). The
 * card shows `watch_events.note`, so the editor behind it must edit that same field: when it
 * edited the review instead, a watch with its own note opened on a blank field (or on the
 * review), and typing there rewrote — and could publish — the review. The watch note is
 * owner-only by schema, so it has no Share or Spoilers, only a line that says so. Text is
 * never copied between the two notes.
 */
export function WatchDetailsRows({
  date,
  onDate,
  people,
  peopleLoading = false,
  companionIds,
  onToggleCompanion,
  note,
  ruled = true,
  disabled = false,
  initialOpen,
  context,
  layout,
}: WatchDetailsRowsProps) {
  const log = layout === 'log';
  const styles = useStyles();
  const [open, setOpen] = useState<Open>(initialOpen ?? null);

  const toggle = (row: Exclude<Open, null>) => setOpen((was) => (was === row ? null : row));

  const selected = taggableWith(people, []).filter((person) =>
    companionIds.includes(person.id),
  );
  const companionValue = companionIds.length
    ? companionIds.length === 1
      ? (selected[0]?.name ?? '1 person')
      : `${companionIds.length} people`
    : 'Add';
  const titleNote = note.kind === 'title' ? note.titleNote : null;
  // A watch's own note is the caller's draft, so it is always ready to open.
  const noteLoaded = titleNote ? titleNote.loaded : true;
  const written = (titleNote ? titleNote.note : note.kind === 'watch' ? note.value : '').trim();
  const words = written ? written.split(/\s+/).length : 0;
  const noteValue = !noteLoaded
    ? undefined
    : words
      ? titleNote?.visibility === 'public'
        ? `Shared · ${words} words`
        : `${words} words`
      : 'Add';

  const whoRow = (
    <>
      <SheetRow
        divided={log}
        icon="people-outline"
        // P17: "Watched with" on the log page; the spoken name keeps the whole phrase.
        label={log ? 'Watched with' : 'Who I watched with'}
        accessibilityLabel="Who I watched with"
        value={companionValue}
        expanded={open === 'who'}
        onPress={disabled ? undefined : () => toggle('who')}
      />
      {open === 'who' ? (
        <View style={styles.expanded} pointerEvents={disabled ? 'none' : 'auto'}>
          <CompanionPicker
            people={people}
            selected={companionIds}
            onToggle={onToggleCompanion}
            max={MAX_COMPANIONS}
            loading={peopleLoading}
          />
        </View>
      ) : null}
    </>
  );
  const noteRow = (
    <>
      <SheetRow
        divided={log}
        icon={EDIT_ICON_NAME}
        label="Note"
        value={noteValue}
        expanded={open === 'note'}
        // Shut until the stored note and the share preference are both read, so the share
        // state is settled — and on screen — before anything typed can be saved.
        // A saved watch keeps its sharing reachable while its details are frozen (B1225).
        onPress={
          noteLoaded && (!disabled || (note.kind === 'watch' && note.share?.enabled === true))
            ? () => {
                toggle('note');
              }
            : undefined
        }
        disabledReason={noteLoaded ? undefined : 'Loading'}
      />
      {open === 'note' && titleNote?.loaded ? (
        <View style={[styles.expanded, styles.noteBox]}>
          <NoteInput
            value={titleNote.note}
            label="Note"
            onChangeText={titleNote.onChangeText}
            onBlur={() => void titleNote.flush()}
          />
          {log ? null : (
            <NoteClaims
              visibility={titleNote.visibility}
              spoilers={titleNote.spoilers}
              onVisibility={titleNote.onVisibility}
              onSpoilers={titleNote.onSpoilers}
            />
          )}
        </View>
      ) : null}
      {open === 'note' && note.kind === 'watch' ? (
        <View style={[styles.expanded, styles.noteBox]} testID="watch-note-editor">
          <NoteInput
            value={note.value}
            label="Note"
            editable={!disabled}
            // `NoteInput` draws the review's 2,000 ceiling; a watch's column holds 1,000,
            // so the draft stops there rather than failing on Save. Counted in code points,
            // as the column counts, so an emoji at the limit is never cut in half.
            onChangeText={(next) => note.onChangeText(clampWatchNote(next, note.maxLength))}
            // Nothing saves on blur: the editor's Save writes the watch, or Cancel drops it.
            onBlur={() => {}}
          />
          {note.share && !log ? (
            <View
              pointerEvents={disabled && note.share.enabled !== true ? 'none' : 'auto'}
              testID="watch-note-claims"
            >
              <NoteClaims
                visibility={note.share.visibility}
                spoilers={note.share.spoilers}
                onVisibility={note.share.onVisibility}
                onSpoilers={note.share.onSpoilers}
                caption={
                  note.share.caption ??
                  watchShareCaption(note.share.visibility, note.share.spoilers)
                }
              />
            </View>
          ) : null}
          {/* The watch's note itself is private by schema; with the claims above, the line
              says so only near the limit, where the count is what it adds. */}
          {!note.share || watchNoteLength(note.value) >= note.maxLength - NEAR_LIMIT ? (
            <Text variant="footnote" tone="tertiary" testID="watch-note-private-hint">
              {watchNoteLength(note.value) >= note.maxLength - NEAR_LIMIT
                ? // The count alone while it is shared, or may be (B1225 C): never "only you".
                  log || note.share?.visibility === 'public' || note.share?.caption != null
                  ? `${watchNoteLength(note.value)}/${note.maxLength}`
                  : `Only you see this note · ${watchNoteLength(note.value)}/${note.maxLength}`
                : (note.privateHint ?? 'Only you see this note')}
            </Text>
          ) : null}
        </View>
      ) : null}
    </>
  );
  const dateRow = (
    <>
      <SheetRow
        divided={log}
        icon="calendar-outline"
        label="Watch date"
        // *Earlier*, the same word as the choice that produces it (T0b).
        value={date === null ? 'Earlier' : formatWatchDate(date)}
        expanded={open === 'date'}
        onPress={disabled ? undefined : () => toggle('date')}
      />
      {open === 'date' ? (
        <View style={styles.expanded} pointerEvents={disabled ? 'none' : 'auto'}>
          <WatchDatePicker
            value={date}
            anchor={date ?? today()}
            onChange={(iso) => onDate(iso)}
            onClear={() => onDate(null)}
          />
        </View>
      ) : null}
    </>
  );

  // In History retain the inline editor for the existing entry and offer
  // the missing one separately. A pair opens with both independent rows.
  const writing = note.kind === 'watch' && (log || (note.share && written && !initialOpen)) ? (
    <WatchWriting
      maxLength={note.maxLength}
      context={context}
      memory={note.memory}
      note={note.value}
      visibility={note.share?.visibility ?? 'private'}
      spoilers={note.share?.spoilers ?? false}
      allowReview={!!note.share && (log || note.share.visibility !== 'public')}
      allowPrivate={log || note.share?.visibility === 'public'}
      start={log && initialOpen === 'note'}
      disabledReason={disabled && !note.share?.enabled ? 'Saving' : undefined}
      readOnly={disabled}
      hint={log ? note.share?.caption ?? note.privateHint : undefined}
      onSave={(draft) => {
        if (disabled) return;
        note.onChangeText(clampWatchNote(draft.note, note.maxLength));
        note.onMemory?.(draft.memory ?? '');
        note.share?.onVisibility(draft.visibility);
        note.share?.onSpoilers(draft.spoilers);
      }}
    />
  ) : null;
  return (
    <View style={[styles.rows, !ruled && styles.unruled, log && styles.logRows]}>
      {log ? dateRow : whoRow}
      {log ? whoRow : noteRow}
      {writing}
      {!log ? dateRow : note.kind === 'title' ? noteRow : null}
    </View>
  );
}

const useStyles = createThemedStyles((theme) => ({
  // The log sheet's own rule above its rows.
  rows: {
    borderTopWidth: StyleSheet.hairlineWidth * 2,
    borderTopColor: theme.border.hairline,
    paddingTop: theme.space[2],
  },
  unruled: { borderTopWidth: 0, paddingTop: 0 },
  // The log page: each row draws its own rule, so the block has none above it.
  logRows: { borderTopWidth: 0, paddingTop: 0 },
  expanded: { paddingBottom: theme.space[2] },
  noteBox: { paddingHorizontal: theme.layout.gutter, gap: theme.space[2] },
}));
