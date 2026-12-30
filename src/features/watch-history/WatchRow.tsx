import type { PairChange } from '../collection/watch-writing';
import { Ionicons } from '@expo/vector-icons';
import { useEffect, useRef, useState } from 'react';
import { Alert, Pressable, StyleSheet, View } from 'react-native';

import { formatWatchHistoryDate } from '@/features/collection/dates';
import type { Bucket } from '@/features/collection/score';
import { taggableWith, type Person } from '@/features/collection/use-companions';
import { fontFamily, theme, createThemedStyles, useTheme } from '@/ui/tokens';
import { Button, EDIT_ICON_NAME, SaveButton, ScoreBadge, Text } from '@/ui/components';

import { RERANK_ICON, RERANK_LABEL } from './rerank';
import { WatchDetailsRows } from './WatchDetailsRows';
import {
  isFromDiary,
  normalWatchNote,
  WATCH_NOTE_MAX_LENGTH,
  type WatchEvent,
  type WatchRowLabel,
  type WatchScore,
} from './watch-history';

/** A note longer than this opens collapsed to three lines, with More. */
const NOTE_PREVIEW = 140;

/**
 * *Edit watch*'s glyph: the shared Edit glyph (workstream B's `EDIT_ICON_NAME`,
 * `create-outline`), swapped in at integration as FU1113-A planned. Same glyph as before.
 */
const EDIT_WATCH_ICON = EDIT_ICON_NAME;

export type WatchEdit = {
  writing?: PairChange & { companionIds?: string[] };
  /** Present only when the date was changed; null clears it. */
  watchedOn?: string | null;
  /**
   * Present only when this watch's note or its companions changed. `note` is always the
   * whole note to store on THIS watch (`watch_events.note`; null clears it);
   * `companionIds` is present only when the companions changed, and absent leaves them.
   */
  details?: { note: string | null; companionIds?: string[]; expectedNote?: string | null };
  /**
   * Present only when this watch's own review changes (B403R): shared with this spoiler
   * flag, or taken back. Written after `details`, through `set_watch_sharing`, on THIS
   * watch only — never the title's review, never another watch's. An edited shared note is
   * shared again here, because the server takes any text change private.
   */
  sharing?: { visibility: 'public' | 'private'; spoilers: boolean; note: string | null };
};

/**
 * What a save came to: the editor closes only on `ok`, and says `message` otherwise.
 * `cancelled` is the reader declining to replace their review: nothing was written, the
 * editor stays open with the draft, and there is nothing to say.
 */
export type WatchSaveResult =
  | { ok: true }
  /**
   * `shareUnknown`: this watch's sharing write lost its answer or may have landed (B1225), so
   * the card may not yet say what the server holds.
   */
  | { ok: false; message: string; shareUnknown?: true }
  | { ok: false; cancelled: true };

export type WatchRowProps = {
  event: WatchEvent;
  label: WatchRowLabel;
  /** The opinion held at THIS watch (`scoresByWatch`) — never the current score. */
  score?: WatchScore | null;
  /** THIS watch's own note (`watch_events.note`): the card draws it and the editor edits it. */
  note?: string | null;
  memory?: string;
  companions?: Person[];
  /** THIS watch's saved sharing (B403R): its note is its own public review. */
  shared?: boolean;
  sharedSpoilers?: boolean;
  /** The editor opens with Share on: the card's own *Share as a review* (B5). */
  startSharing?: boolean;
  /** The title's review belongs to this watch: it offers no second one (B403R). */
  holdsTitleReview?: boolean;
  /**
   * The title's review itself, drawn on this watch because it was written at it (B403R
   * R22): labelled apart from this watch's own note, and edited with `onEditTitleReview`
   * in the title's review composer, never in this watch's editor.
   */
  titleReview?: { memory?: string; text: string; visibility: 'public' | 'private'; spoilers: boolean } | null;
  onEditTitleReview?: () => void;
  /** The reader's mutual follows, for the editor's picker. */
  people: Person[];
  peopleLoading?: boolean;
  /** Whether this is the title's only viewing, which changes what removing it means. */
  onlyWatch: boolean;
  editing: boolean;
  onEdit: () => void;
  onDismissEdit: () => void;
  /**
   * Writes the edit. Resolves `ok` once every write it made succeeded, or the reason one
   * failed. Both Saves — the editor's own and Rerank's ask-first *Save* — wait for it: the
   * editor closes, or the ranking opens, only over a saved watch; a failure keeps the
   * editor open with the draft in it and says why there.
   */
  onSave: (edit: WatchEdit) => Promise<WatchSaveResult>;
  onRemove: () => void;
  /**
   * **Rerank** (founder spec §5, 2026-11-13; it was *Edit ranking*). It opens the title's
   * existing correction flow — *Update your rating*'s band chooser and comparisons, in
   * `rerank` / `rebucket` mode — and records no watch. Absent for a title with no ranking
   * to correct, or while another card's editor is open, and then it is not drawn.
   */
  onEditRanking?: () => void;
  /**
   * **Share as a review** (B5): offers THIS watch's saved note to the title's review
   * composer, as a draft. The caller asks before it replaces an existing review and opens
   * the composer; nothing is written by this tap, and the watch note is never touched.
   * Drawn only on a card with a saved note, beside Edit watch and Rerank; absent while any
   * card's editor is open.
   */
  onShareNote?: () => void;
  busy?: boolean;
};

/**
 * One watch, as a card in this title's own historical feed (founder QA, 2026-09-21; card
 * refinement, founder spec §5, 2026-11-13; hierarchy, FU1113-A).
 *
 *     March 4, 2024                    (9.0)     ← the date top-left, the score top-right,
 *     With Alex                                    top-aligned with the date
 *     From Letterboxd                            ← the quiet metadata, straight under it
 *
 *     Better the second time.                    ← this watch's own note, below the metadata
 *     ✎ Edit watch    ⇄ Rerank                   ← the two acts, with the watch's facts
 *
 * The score is the reader's score AT this watch, never the current one: a later Rerank
 * moves the title page, never this card (`scoresByWatch`). No poster (the reader is inside
 * the title) and no `#X of Y`.
 *
 * **Editing opens inside the card**, in place of the action line, behind one hairline:
 * a header with Rerank on the left and Cancel · Save on the right — the standard
 * `SaveButton`, top right of the editor — then the log sheet's own rows
 * (`WatchDetailsRows`), then Remove, the destructive act, last and apart. So Rerank sits
 * at the same height in both states, and never under Remove again.
 *
 * The three acts stay three (UI consistency sprint, 2026-11-10):
 *   Log another watch   a new viewing — the title page's, not this screen's.
 *   Edit watch          this viewing's date, who with, and its own private note — the
 *                       note the card shows (`watch_events.note`), never the title's
 *                       review (FU1113-A).
 *   Rerank              the *current* ranking, through comparisons. No watch is created,
 *                       none is removed, and the scores frozen on earlier watches stay
 *                       frozen (`scoresByWatch`).
 *
 * And, on a card with a note, *Share as a review* (B5): not a fourth way to change this
 * watch but a door to the title's own review composer, opened on this note as a draft.
 * It writes nothing itself; the watch's note stays private on the watch.
 */
export function WatchRow({
  event,
  label,
  score = null,
  note,
  memory,
  companions = [],
  shared = false,
  sharedSpoilers = false,
  startSharing = false,
  holdsTitleReview = false,
  titleReview = null,
  onEditTitleReview,
  people,
  peopleLoading = false,
  onlyWatch,
  editing,
  onEdit,
  onDismissEdit,
  onSave,
  onRemove,
  onEditRanking,
  onShareNote,
  busy = false,
}: WatchRowProps) {
  const styles = useStyles();
  const [expanded, setExpanded] = useState(false);
  const [reviewExpanded, setReviewExpanded] = useState(false);
  // The full month and the year, this year's included, and never *Today* (UI refinement
  // B3, 2026-11-15): `formatWatchHistoryDate`, the Watch History screen's own form. The
  // date's `Text` has no line limit, so a long date in a large text size wraps.
  const dateLabel = event.watchedOn ? formatWatchHistoryDate(event.watchedOn) : 'Earlier';
  // The date alone (founder QA, 2026-11-12). The row's place in the list already says which
  // watch came first; *(First watch)* on one entry read as a tag on a single row.
  const primary = dateLabel;
  const source = isFromDiary(event) ? 'From Letterboxd' : null;
  const withLine = companions.length
    ? `With ${companions.map((person) => person.name).join(', ')}`
    : null;
  const longNote = Boolean(note && note.length > NOTE_PREVIEW);
  const longReview = Boolean(titleReview && titleReview.text.length > NOTE_PREVIEW);
  /**
   * **What each piece of writing on the card is** (B403R R22). The title's review and this
   * watch's own note can both be here, and one is public while the other may not be, so
   * each says what it is and who sees it.
   */
  const reviewLabel = titleReview
    ? [
        'Your review',
        titleReview.visibility === 'public' ? 'Public' : 'Private',
        titleReview.spoilers ? 'Spoilers' : null,
      ]
        .filter(Boolean)
        .join(' · ')
    : null;
  const noteLabel = shared
    ? ['Your review', 'Public', sharedSpoilers ? 'Spoilers' : null].filter(Boolean).join(' · ')
    : 'Private note';
  // The quiet facts about where the date came from, on one line under the date, so an
  // imported or undated watch costs a card one line, not two.
  const provenance = [label === 'earlier' ? 'Date not recorded' : null, source]
    .filter(Boolean)
    .join(' · ');

  /**
   * **Where the action line sits: beside the score when nothing comes between** (UI
   * refinement B4, 2026-11-15).
   *
   * The card's top row is the date block and the score circle, top-aligned, so the row is
   * as tall as the taller of the two. The circle is 40pt (`scoreBadge.sm`, more at large
   * text) and a date alone is one 22pt `headline` line, so on a watch with no companion
   * and no provenance the row was the circle's height and the action line, below the row,
   * started 18pt under the date's last line: empty space that only a companion line
   * (22 + 4 + 18 = 44pt, taller than the circle) ever filled. Nothing reserved it by
   * name — it was the circle's height standing in for the date block's.
   *
   * So when the next thing after the date block is the action line — the card has no note
   * and is not being edited — the action line joins the date block's column, beside the
   * circle: it follows the date or the last metadata line directly, and the card is as
   * tall as its content or the circle, whichever is taller. The order is unchanged (date,
   * companions, provenance, acts) and Edit watch and Rerank keep their 44pt targets and
   * wrap inside the column, never under the circle.
   *
   * **With a note the line stays where it was**, under the note at the card's full width
   * (FU1113-A): the note is prose and keeps the card's whole measure, so it starts below
   * the circle, and the acts follow it. The editor, too, keeps the card's full width.
   */
  const actionsBesideScore = !note && !titleReview && !editing;
  const actions = (
    <View
      style={[styles.actionLine, !actionsBesideScore && styles.actionLineInset]}
      testID={`watch-actions-${event.id}`}
    >
      <CardAction
        testID={`watch-edit-${event.id}`}
        icon={EDIT_WATCH_ICON}
        label="Edit watch"
        accessibilityLabel={`Edit this watch, ${dateLabel}`}
        onPress={onEdit}
      />
      {onEditRanking ? (
        <CardAction
          testID={`watch-rerank-${event.id}`}
          icon={RERANK_ICON}
          label={RERANK_LABEL}
          accessibilityHint="Compares this title again. Records no new watch."
          onPress={onEditRanking}
          // A write this screen started (a removal, a save) may still be in flight:
          // the ranking does not open over it (independent review).
          disabledReason={busy ? 'Saving' : undefined}
        />
      ) : null}
      {/**
       * **Share as a review, on the action line** (B5). The third of the card's acts, in
       * the same quiet form, because it is an act on this watch like the other two — and
       * here rather than inside the editor, because what it shares is the note the card
       * shows, which is the *saved* one: an editor's unsaved draft is never offered, and the
       * editor's own header (Rerank · Cancel · Save) stays as it is. Only on a card that has
       * a note — so it is always on the full-width line under the note (B4), never beside
       * the score.
       */}
      {titleReview && onEditTitleReview ? (
        <CardAction
          testID={`watch-edit-review-${event.id}`}
          icon={EDIT_WATCH_ICON}
          label="Edit review"
          accessibilityLabel={`Edit your review of this title, ${dateLabel}`}
          accessibilityHint="Opens your review. This watch’s own note is changed with Edit watch."
          onPress={onEditTitleReview}
          disabledReason={busy ? 'Saving' : undefined}
        />
      ) : null}
      {!memory && note && onShareNote ? (
        <CardAction
          testID={`watch-share-${event.id}`}
          icon="people-outline"
          label="Share as a review"
          accessibilityLabel={`Share this watch’s note as a review, ${dateLabel}`}
          accessibilityHint="Opens your review with this note. Nothing is shared until you choose to."
          onPress={onShareNote}
          disabledReason={busy ? 'Saving' : undefined}
        />
      ) : null}
    </View>
  );

  return (
    /**
     * **Each watch is a card** (UI wave, 2026-11-12): `surface.raised` on Paper,
     * `radius.card`, the hairline border `FeaturedCard` draws. The list spaces the cards.
     */
    <View style={styles.row} testID={`watch-row-${event.id}`}>
      {/**
       * **Date top-left, score top-right** (FU1113-A). The date is the card's anchor in
       * `headline`; who it was watched with sits directly under it, then where the date
       * came from, both quieter. The score circle is top-aligned with the date row, and
       * nothing in this row changes when the editor opens, so it never moves.
       *
       * The date block is sized by its own lines — no height, no minimum, and no line
       * drawn for a companion who is not there — inside a column that takes what the
       * score leaves (B4).
       */}
      <View style={styles.main} testID={`watch-main-${event.id}`}>
        <View style={styles.leadColumn} testID={`watch-lead-column-${event.id}`}>
          <View style={styles.lead} testID={`watch-lead-${event.id}`}>
            <Text variant="headline" style={styles.date} testID={`watch-date-${event.id}`}>
              {primary}
            </Text>
            {withLine ? (
              <Text variant="footnote" tone="secondary" testID={`watch-with-${event.id}`}>
                {withLine}
              </Text>
            ) : null}
            {provenance ? (
              <Text variant="footnote" tone="tertiary" testID={`watch-provenance-${event.id}`}>
                {provenance}
              </Text>
            ) : null}
          </View>
          {actionsBesideScore ? actions : null}
        </View>

        {score ? (
          <View testID={`watch-score-${event.id}`}>
            <ScoreBadge score={score.score} bucket={score.bucket as Bucket | null} size="sm" />
          </View>
        ) : null}
      </View>

      {/* The title's review, on the watch it was written at (B403R R22), above this
          watch's own note and labelled apart from it. */}
      {titleReview ? (
        <View style={styles.noteBlock} testID={`watch-review-block-${event.id}`}>
          <Text variant="footnote" tone="secondary" testID={`watch-review-label-${event.id}`}>
            {reviewLabel}
          </Text>
          <Text
            variant="bodySecondary"
            tone="secondary"
            numberOfLines={longReview && !reviewExpanded ? 3 : undefined}
            testID={`watch-review-${event.id}`}
          >
            {titleReview.text}
          </Text>
          {longReview ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => setReviewExpanded((was) => !was)}
              hitSlop={theme.space[2]}
              style={styles.more}
            >
              <Text variant="footnote" tone="action">
                {reviewExpanded ? 'Less' : 'More'}
              </Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}

      {/* This watch's own note, under the metadata, the full width of the card so a long
          note reads as prose. */}
      {note ? (
        <View style={styles.noteBlock} testID={`watch-note-block-${event.id}`}>
          <Text variant="footnote" tone="secondary" testID={`watch-note-label-${event.id}`}>
            {noteLabel}
          </Text>
          <Text
            variant="bodySecondary"
            tone="secondary"
            numberOfLines={longNote && !expanded ? 3 : undefined}
            testID={`watch-note-${event.id}`}
          >
            {note}
          </Text>
          {longNote ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => setExpanded((was) => !was)}
              hitSlop={theme.space[2]}
              style={styles.more}
            >
              <Text variant="footnote" tone="action">
                {expanded ? 'Less' : 'More'}
              </Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}

      {[titleReview?.memory, memory].map((text, index) => text ? (
        <View key={index} style={styles.noteBlock}>
          <Text variant="footnote" tone="secondary">Private note · Only you</Text>
          <Text variant="bodySecondary" tone="secondary">{text}</Text>
        </View>
      ) : null)}

      {editing ? (
        <WatchEditor
          memory={memory}
          event={event}
          note={note ?? null}
          companions={companions}
          shared={shared}
          sharedSpoilers={sharedSpoilers}
          startSharing={startSharing}
          holdsTitleReview={holdsTitleReview}
          people={people}
          peopleLoading={peopleLoading}
          onlyWatch={onlyWatch}
          busy={busy}
          onCancel={onDismissEdit}
          onSave={onSave}
          onRemove={onRemove}
          onEditRanking={onEditRanking}
        />
      ) : null}

      {/**
       * **Edit watch and Rerank, with the watch they belong to** (founder spec §5). Both
       * are quiet Maroon text actions with their glyphs, each a full 44pt target, on one
       * line that wraps at large text rather than running past the card. Here, under the
       * note, only when the card has one; otherwise beside the score, above (B4).
       */}
      {editing || actionsBesideScore ? null : actions}
    </View>
  );
}

/** A quiet text action with its glyph, at a full 44pt target: the card's two acts. */
function CardAction({
  icon,
  label,
  accessibilityLabel,
  accessibilityHint,
  onPress,
  disabledReason,
  testID,
}: {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  label: string;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  onPress?: () => void;
  /** Present while the act cannot be taken; drawn inert and said aloud. */
  disabledReason?: string;
  testID?: string;
}) {
  const theme = useTheme();
  const styles = useStyles();
  const disabled = Boolean(disabledReason) || !onPress;
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityHint={disabledReason ?? accessibilityHint}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.cardAction,
        pressed && styles.editPressed,
        disabled && styles.inert,
      ]}
    >
      <Ionicons name={icon} size={theme.layout.icon.sm - 2} color={theme.semantic.action} />
      <Text variant="footnote" tone="action" style={styles.editLabel}>
        {label}
      </Text>
    </Pressable>
  );
}

/** Said when sharing moved on the server while the reader was changing it here (L1m). */
export const SHARING_CONFLICT =
  'Sharing on this watch changed while you were editing. Check your review and private note, then save again.';

/**
 * Said when Rerank's "Save changes?" was answered after the watch changed under it (L1p):
 * what Save would write now is not what the question was asked about, so nothing is written
 * and the ranking does not open until the reader has seen it and saved again.
 */
export const PROMPT_CONFLICT =
  'This watch changed while you were deciding. Check it, then save again.';

/**
 * Said under Share while a draft is held private over a watch shared elsewhere (L1p): the
 * watch's review is public, and the reader's changed note stays private unless they share it.
 */
export const HELD_PRIVATE =
  'This watch was shared elsewhere. Your edited note stays private unless you share it.';

/** Whether two pending edits write the same thing (built in one order, so JSON compares). */
const sameEdit = (a: WatchEdit, b: WatchEdit) => JSON.stringify(a) === JSON.stringify(b);

type EditorBasis = {
  date: string | null;
  note: string | null;
  companionIds: string[];
  shared: boolean;
  spoilers: boolean;
};

const editorBasis = (
  event: WatchEvent,
  note: string | null,
  companions: Person[],
  shared: boolean,
  spoilers: boolean,
): EditorBasis => ({
  date: event.watchedOn,
  note: normalWatchNote(note),
  companionIds: companions.map((person) => person.id),
  shared,
  spoilers,
});

const sameBasis = (a: EditorBasis, b: EditorBasis) =>
  a.date === b.date &&
  a.note === b.note &&
  a.companionIds.join(',') === b.companionIds.join(',') &&
  a.shared === b.shared &&
  a.spoilers === b.spoilers;

export function WatchEditor({
  context,
  finishRef,
  event,
  note,
  memory,
  companions,
  shared,
  sharedSpoilers,
  startSharing,
  holdsTitleReview,
  people,
  peopleLoading,
  onlyWatch,
  busy,
  onCancel,
  onSave,
  onRemove,
  onEditRanking,
}: {
  context?: string;
  finishRef?: {current:(()=>Promise<boolean>)|null};
  event: WatchEvent;
  /** THIS watch's saved note, the same value the card above draws. */
  note: string | null;
  memory?: string;
  companions: Person[];
  /** THIS watch's saved sharing: the editor opens as it is, not as it was once. */
  shared: boolean;
  sharedSpoilers: boolean;
  startSharing: boolean;
  holdsTitleReview: boolean;
  people: Person[];
  peopleLoading: boolean;
  onlyWatch: boolean;
  busy: boolean;
  /** Closes the editor without saving; also how the editor's own Save closes it. */
  onCancel: () => void;
  /** Writes the edit; `ok` once all of it landed. */
  onSave: (edit: WatchEdit) => Promise<WatchSaveResult>;
  onRemove: () => void;
  onEditRanking?: () => void;
}) {
  const styles = useStyles();
  const [date, setDate] = useState(event.watchedOn);
  /**
   * **This watch's own note** (FU1113-A). The draft starts from the very value the card
   * shows (`watch_events.note`), so the editor never opens blank on a watch that has one,
   * and never on the title's review. It is written by Save, through `set_watch_details`,
   * on this `watch_event_id` only; Cancel drops it. The review is not read or written here.
   */
  const [initialMemory] = useState(memory ?? '');
  const [memoryDraft, setMemoryDraft] = useState(initialMemory);
  const [noteDraft, setNoteDraft] = useState(() => note ?? '');
  const [selected, setSelected] = useState(() => companions.map((person) => person.id));
  /**
   * **This watch's own review** (B403R). Opens as saved: a shared watch shows Share on, an
   * unshared one off. Only Save changes it, and only on this watch.
   */
  const [shareAsReview, setShareAsReview] = useState(shared || startSharing);
  const [spoilers, setSpoilers] = useState(sharedSpoilers);
  /** Why the last save failed, said inside the editor that still holds the draft. */
  const [failure, setFailure] = useState<string | null>(null);
  /**
   * A sharing write on this watch whose answer was lost or may have landed (B1225): the next
   * Save states this watch's sharing outright — private when Share is off — rather than
   * trusting the card, and the caption never says "only you" meanwhile.
   */
  const [sharingUnknown, setSharingUnknown] = useState(false);

  /**
   * **What the server held when each part of the draft was last in step with it** (L1m).
   *
   * The draft above starts from the watch as it was when the editor opened, and Save
   * compares it with the watch as it is now. A background refresh while the editor is
   * open (the history refetching after any collection change) moved the watch under the
   * draft, and every part the reader had not touched then read as a change: a watch made
   * private elsewhere was shared again by a Save that only changed its date, a public one
   * was taken private, a spoiler flag reverted, companions were put back.
   *
   * So the editor keeps the server's values its draft is relative to, and when the watch
   * moves:
   *   - a part the reader has not touched follows the server, so Save leaves it alone;
   *   - companions keep the reader's own additions and removals, over the new list;
   *   - a note the reader has edited keeps its draft and its `expectedNote`, so the server
   *     still refuses a note that changed under it (the existing check);
   *   - sharing the reader has touched, which the server has since changed to something
   *     other than what the reader chose, is a conflict: the next Save writes nothing and
   *     says so, and the Save after it writes what the editor then shows.
   */
  const fresh = editorBasis(event, note, companions, shared, sharedSpoilers);
  const [basis, setBasis] = useState(fresh);
  const [seen, setSeen] = useState(fresh);
  const [sharingConflict, setSharingConflict] = useState(false);
  /**
   * **A draft the reader is writing stays theirs to share** (L1p). Set when the server made
   * this watch public while the reader held a changed note with Share off: Share stays off,
   * because publishing the text another device shared is not a choice to publish the draft
   * that replaces it. Cleared by the reader's own Share tap. While it holds, a draft put back
   * to the server's text writes no sharing at all, so the review the server has stays as it is.
   */
  const [heldPrivate, setHeldPrivate] = useState(false);
  if (!sameBasis(seen, fresh)) {
    setSeen(fresh);
    const next = { ...basis };
    if (fresh.date !== seen.date) {
      if (date === basis.date) setDate(fresh.date);
      next.date = fresh.date;
    }
    if (fresh.note !== seen.note && normalWatchNote(noteDraft) === basis.note) {
      setNoteDraft(fresh.note ?? '');
      next.note = fresh.note;
    }
    if (fresh.companionIds.join(',') !== seen.companionIds.join(',')) {
      const added = selected.filter((id) => !basis.companionIds.includes(id));
      const removed = basis.companionIds.filter((id) => !selected.includes(id));
      setSelected([
        ...fresh.companionIds.filter((id) => !removed.includes(id)),
        ...added.filter((id) => !fresh.companionIds.includes(id)),
      ]);
      next.companionIds = fresh.companionIds;
    }
    if (fresh.shared !== seen.shared || fresh.spoilers !== seen.spoilers) {
      const shareTouched = shareAsReview !== basis.shared;
      const spoilersTouched = spoilers !== basis.spoilers;
      const agrees =
        fresh.shared === shareAsReview && (!shareAsReview || fresh.spoilers === spoilers);
      // The reader's own text, against the note this draft was written over (L1p).
      const drafted = normalWatchNote(noteDraft) !== basis.note;
      if ((shareTouched || spoilersTouched) && !agrees) setSharingConflict(true);
      // Untouched parts follow the server, with two exceptions over a draft: the server going
      // public never turns Share on for it, and a spoiler claim is never taken off it.
      const holdPrivate = drafted && fresh.shared && !shareAsReview;
      if (!shareTouched && !holdPrivate) setShareAsReview(fresh.shared);
      if (holdPrivate) setHeldPrivate(true);
      if (!spoilersTouched && !(drafted && spoilers && !fresh.spoilers)) {
        setSpoilers(fresh.spoilers);
      }
      next.shared = fresh.shared;
      next.spoilers = fresh.spoilers;
    }
    setBasis(next);
  }

  /** What Save would write for this watch: only the parts the reader changed. */
  const pendingEdit = (): WatchEdit => {
    const edit: WatchEdit = {};
    if (date !== event.watchedOn) edit.watchedOn = date;
    const before = companions.map((person) => person.id).sort().join(',');
    const after = [...selected].sort().join(',');
    const companionsChanged = before !== after;
    const nextNote = normalWatchNote(noteDraft);
    const noteChanged = nextNote !== normalWatchNote(note);
    if (initialMemory || memoryDraft || memory) {
      if (noteChanged || companionsChanged || memoryDraft !== initialMemory ||
          shareAsReview !== basis.shared || spoilers !== basis.spoilers) {
        edit.writing = {
          before: { note: basis.note ?? '', visibility: basis.shared ? 'public' : 'private',
            spoilers: basis.spoilers, memory: initialMemory },
          after: { note: nextNote ?? '', visibility: shareAsReview ? 'public' : 'private',
            spoilers, memory: memoryDraft },
          ...(companionsChanged ? { companionIds: selected } : {}),
        };
      }
      return edit;
    }
    // `set_watch_details` always writes the note, so it carries the draft whichever of the
    // two changed; companions travel only when they changed, and absent leaves them.
    if (noteChanged || companionsChanged) {
      edit.details = {
        note: nextNote,
        ...(companionsChanged ? { companionIds: selected } : {}),
        // What the server must still hold for Save to write: the note the draft was made
        // against (the one the editor opened on, or the server's since, if untouched).
        expectedNote: basis.note,
      };
    }
    // Shared only when chosen, and only text there is: an empty note is not a review. A text
    // change is taken private by the server, so a shared note that changed is shared again.
    if (shareAsReview && nextNote) {
      if (noteChanged || !shared || spoilers !== sharedSpoilers || sharingUnknown) {
        edit.sharing = { visibility: 'public', spoilers, note: nextNote };
      }
    } else if ((shared || sharingUnknown) && !noteChanged && !heldPrivate) {
      edit.sharing = { visibility: 'private', spoilers: false, note: null };
    }
    return edit;
  };

  const nothingToWrite = (edit: WatchEdit) =>
    edit.watchedOn === undefined && !edit.details && !edit.sharing && !edit.writing;

  /**
   * Whether this editor is still the one open. A save that lands after the reader has
   * cancelled, or opened another watch's editor, must not then open the ranking over
   * whatever they are doing now (independent review).
   */
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  /**
   * Set from the first tap of Save until that save has finished, so it cannot be tapped
   * into twice before the screen's own `busy` turns on (independent review). The ref
   * answers synchronously; the state draws the controls disabled and Save as *Saving…*.
   */
  const inFlight = useRef(false);
  const [submitting, setSubmitting] = useState(false);
  const begin = () => {
    if (inFlight.current) return false;
    inFlight.current = true;
    setSubmitting(true);
    return true;
  };
  const end = () => {
    inFlight.current = false;
    if (mounted.current) setSubmitting(false);
  };
  const locked = busy || submitting;

  /**
   * Writes the pending edit and waits for it. `true` once it landed (or there was nothing
   * to write). On a failure the editor stays open with every edit in it and the reason
   * under its header; the card above is untouched, because nothing is drawn as saved
   * before the server says so.
   */
  const commit = async (edit: WatchEdit): Promise<boolean> => {
    // Sharing changed on the server after the reader changed it here (L1m): nothing is
    // written until they have seen how it stands now and saved again.
    if (sharingConflict) {
      setSharingConflict(false);
      setFailure(SHARING_CONFLICT);
      return false;
    }
    if (nothingToWrite(edit)) return true;
    setFailure(null);
    const result = await onSave(edit);
    if (!result.ok && 'message' in result && mounted.current) setFailure(result.message);
    if (!result.ok && 'message' in result && result.shareUnknown === true && mounted.current) {
      setSharingUnknown(true);
    }
    if (result.ok && mounted.current) setSharingUnknown(false);
    return result.ok;
  };

  const save = async ():Promise<boolean> => {
    if (shareAsReview && !normalWatchNote(noteDraft)) {
      setFailure('Write a note to share it as a review.');
      return false;
    }
    if (!begin()) return false;
    let saved = false;
    try {
      saved = await commit(pendingEdit());
    } finally {
      end();
    }
    if (saved && mounted.current && !finishRef) onCancel();
    return saved;
  };
  useEffect(()=>{
    if(!finishRef) return;
    finishRef.current=save;
    return ()=>{finishRef.current=null};
  });

  /**
   * **Rerank never drops an unsaved edit silently** (stabilization pass, 2026-11-11). With
   * nothing pending it opens the ranking flow as before. With a changed date, companions
   * or note it asks first, in the app's own confirm — a native alert, as removing a title
   * or signing out asks:
   *
   *   Save     writes the watch, and opens the ranking only once that write has landed.
   *            A failed write says why inside the editor and leaves it open with the
   *            edits still in it.
   *   Discard  drops the edits, as Cancel does, and opens the ranking.
   *   Cancel   nothing: the editor stays open with the edits in it.
   *
   * The note is one of these edits now (FU1113-A): it is this watch's, saved by Save, so
   * typed text is never written behind the reader's back nor lost without asking.
   */
  /**
   * **The answer reads the editor as it is when it is given** (L1p). The question stays on
   * screen while the watch can refresh under it, and its buttons used to act on what was
   * captured when it was asked: a Save then wrote the old sharing and spoiler claim over the
   * server's new ones. Now the answer reads the latest edit, write and ranking:
   *   - the editor gone (closed, or another opened) → nothing is written and nothing opens;
   *   - what Save would write now differs from what was asked about → nothing is written,
   *     the ranking does not open, and the editor says why (`PROMPT_CONFLICT`);
   *   - otherwise exactly as before: the write, then the ranking once it has landed.
   */
  const latest = useRef({ pendingEdit, commit, open: onEditRanking });
  useEffect(() => {
    latest.current = { pendingEdit, commit, open: onEditRanking };
  });
  const editRanking = (open: () => void) => {
    if (inFlight.current) return;
    const asked = pendingEdit();
    if (nothingToWrite(asked)) {
      open();
      return;
    }
    Alert.alert(
      'Save changes to this watch?',
      'You changed this watch’s date, who you watched with, or its note.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Discard',
          style: 'destructive',
          onPress: () => {
            if (mounted.current) latest.current.open?.();
          },
        },
        {
          text: 'Save',
          onPress: () =>
            void (async () => {
              if (!mounted.current) return;
              const now = latest.current;
              const edit = now.pendingEdit();
              if (!sameEdit(edit, asked)) {
                setFailure(PROMPT_CONFLICT);
                return;
              }
              if (!begin()) return;
              let saved = false;
              try {
                saved = await now.commit(edit);
              } finally {
                end();
              }
              if (saved && mounted.current) latest.current.open?.();
            })(),
        },
      ],
    );
  };

  return (
    /**
     * **The editor, contained in its card behind one hairline** (founder spec §5). Its
     * header holds the editor's own acts — Rerank on the left, where the action line had
     * it; Cancel, secondary, and the standard `SaveButton` at the top right — so Save
     * never sits below the form or out of sight of the date it saves, and nothing here
     * covers the date or the score above.
     */
    <View style={styles.editor} testID={`watch-editor-${event.id}`}>
      {!finishRef && <View style={styles.editorHeader} testID={`watch-editor-header-${event.id}`}>
        <View style={styles.editorLead}>
          {onEditRanking ? (
            <CardAction
              testID={`watch-rerank-${event.id}`}
              icon={RERANK_ICON}
              label={RERANK_LABEL}
              accessibilityHint="Compares this title again. Records no new watch."
              onPress={() => editRanking(onEditRanking)}
              disabledReason={locked ? 'Saving' : undefined}
            />
          ) : null}
        </View>
        <View style={styles.editorActions}>
          <Button
            label="Cancel"
            kind="secondary"
            size="sm"
            hitSlop={COMPACT_SLOP}
            disabled={submitting}
            disabledReason={submitting ? 'Saving' : undefined}
            onPress={onCancel}
          />
          <SaveButton
            testID={`watch-save-${event.id}`}
            accessibilityLabel="Save"
            saving={submitting}
            disabled={busy || submitting}
            disabledReason={busy || submitting ? 'Saving' : undefined}
            onPress={() => void save()}
          />
        </View>
      </View>}

      <WatchDetailsRows
        context={context}
        layout={finishRef || memory || memoryDraft ? "log" : undefined}
        ruled={false}
        disabled={submitting}
        date={date}
        onDate={setDate}
        people={taggableWith(people, companions)}
        peopleLoading={peopleLoading}
        companionIds={selected}
        onToggleCompanion={(id) =>
          setSelected((current) =>
            current.includes(id) ? current.filter((c) => c !== id) : [...current, id],
          )
        }
        initialOpen={startSharing ? 'note' : undefined}
        note={{
          kind: 'watch',
          value: noteDraft,
          memory: memoryDraft,
          onMemory: setMemoryDraft,
          onChangeText: setNoteDraft,
          maxLength: WATCH_NOTE_MAX_LENGTH,
          privateHint: holdsTitleReview
            ? 'Only you see this note. Your review of this title belongs to this watch; change it with Edit review on this card.'
            : undefined,
          share: holdsTitleReview ? undefined : {
            visibility: shareAsReview ? 'public' : 'private',
            spoilers,
            onVisibility: (next) => {
              setShareAsReview(next === 'public');
              // The reader's own choice now (L1p): Share off is theirs to write as private.
              setHeldPrivate(false);
              setFailure(null);
            },
            onSpoilers: setSpoilers,
            // Never "only you" while a lost sharing answer may have made it public (B1225).
            caption:
              sharingUnknown && !shareAsReview
                ? 'It may be shared now. Save makes it private.'
                : heldPrivate && !shareAsReview
                  ? HELD_PRIVATE
                  : undefined,
          },
        }}
      />

      {failure ? (
        <Text
          variant="caption"
          tone="action"
          style={styles.failure}
          accessibilityLiveRegion="polite"
          testID={`watch-editor-error-${event.id}`}
        >
          {failure}
        </Text>
      ) : null}

      {/**
       * The only watch says something different, because the server refuses deleting it
       * (`P0001 last_watch`): a title in the collection has at least one watch, so what
       * the reader means is that the title should leave the collection — and it does that
       * (founder, 2026-09-25). Last and apart: the destructive act, behind Edit watch.
       */}
      {!finishRef && <Pressable
        accessibilityRole="button"
        disabled={locked}
        onPress={onRemove}
        style={({ pressed }) => [styles.remove, pressed && styles.editPressed]}
        testID={`watch-remove-${event.id}`}
      >
        <Text variant="footnote" tone="action">
          {onlyWatch ? 'Remove from collection' : 'Remove this watch'}
        </Text>
      </Pressable>}
    </View>
  );
}

/**
 * Cancel is drawn at `Button`'s small size — the compact action height, Save's own — and
 * this slop returns it to a 44pt target, inside the header row's padding.
 */
const COMPACT_SLOP = {
  top: (theme.layout.minTapTarget - theme.layout.control.compactAction.visibleHeight) / 2,
  bottom: (theme.layout.minTapTarget - theme.layout.control.compactAction.visibleHeight) / 2,
} as const;

const useStyles = createThemedStyles((theme) => ({
  /**
   * The card. Its inner gutters live on its parts rather than on the card, so the inline
   * editor can be the full width of the card without a negative margin.
   *
   * No height, no `overflow: hidden`: at the largest text sizes, on a 320pt screen, the
   * date wraps and the card grows with it rather than clipping anything.
   */
  row: {
    marginHorizontal: theme.layout.gutter,
    paddingTop: theme.space[3],
    backgroundColor: theme.surface.raised,
    borderRadius: theme.radius.card,
    borderWidth: StyleSheet.hairlineWidth * 2,
    borderColor: theme.border.hairline,
  },
  // The date block and the score, top-aligned: the circle's top meets the date row's.
  main: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: theme.space[3],
    paddingHorizontal: theme.layout.gutter,
  },
  /**
   * Takes what the score leaves, so a long date wraps here rather than under the circle —
   * and so does the action line when it sits here (B4). Grows across, never down: in the
   * row only its width is flexible, and its height is its content's.
   */
  leadColumn: { flex: 1, minWidth: 0 },
  /**
   * The date block: the date and the metadata under it, sized by its own lines. The lines
   * sit `space[1]` apart at most, so they read as one block with the date.
   */
  lead: { gap: theme.space[1] },
  // The anchor: the card's one line in display weight.
  date: { fontFamily: fontFamily.sansSemibold },
  // The note, below the metadata with modest air above it.
  noteBlock: {
    gap: theme.space[1],
    paddingHorizontal: theme.layout.gutter,
    paddingTop: theme.space[2],
  },
  more: { alignSelf: 'flex-start' },
  // Edit watch and Rerank. Wraps at large text; the card's bottom air is the row's own.
  actionLine: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    columnGap: theme.space[4],
    paddingTop: theme.space[1],
    paddingBottom: theme.space[1],
  },
  // Under a note the line is the card's full width, so it takes the card's own gutter; in
  // the date block's column the top row's gutter already applies.
  actionLineInset: { paddingHorizontal: theme.layout.gutter },
  // Glyph and word, the word centred in a full 44pt target.
  cardAction: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.space[1],
    minHeight: theme.layout.minTapTarget,
    minWidth: theme.layout.minTapTarget,
  },
  editLabel: { fontFamily: fontFamily.sansMedium },
  editPressed: { opacity: 0.6 },
  inert: { opacity: 0.4 },
  // One hairline: the boundary between the watch and the editing of it.
  editor: {
    marginTop: theme.space[2],
    borderTopWidth: StyleSheet.hairlineWidth * 2,
    borderTopColor: theme.border.hairline,
    paddingTop: theme.space[1],
    gap: theme.space[1],
  },
  // Rerank on the left, Cancel · Save at the top right; wraps rather than overflowing.
  editorHeader: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    rowGap: theme.space[1],
    paddingHorizontal: theme.layout.gutter,
  },
  editorLead: { flexShrink: 1 },
  editorActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    alignItems: 'center',
    gap: theme.space[2],
    marginLeft: 'auto',
  },
  // A failed save's reason, inside the editor that still holds the draft.
  failure: { paddingHorizontal: theme.layout.gutter },
  // A full 44pt target for the destructive act, the word on the gutter.
  remove: {
    minHeight: theme.layout.minTapTarget,
    justifyContent: 'center',
    alignSelf: 'flex-start',
    paddingHorizontal: theme.layout.gutter,
    marginBottom: theme.space[1],
  },
}));
