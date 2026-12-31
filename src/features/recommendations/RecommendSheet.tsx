import { useRef, useState } from 'react';
import { Pressable,ScrollView,StyleSheet, TextInput, View, useWindowDimensions } from 'react-native';

import { newOperationId } from '@/features/collection/writes';
import { PeoplePicker } from '@/features/people/PeoplePicker';
import { mediaKindFor, track, type Surface } from '@/lib/analytics';
import { compactName, type MediaKind } from '@/lib/titles';
import { Button, EmptyState, Sheet, Text } from '@/ui/components';
import { inputText, createThemedStyles, useTheme } from '@/ui/tokens';
import { HONEY } from '@/ui/tokens/wine';

import {
  NOTE_MAX,
  normaliseNote,
  useRecommendRecipients,
  useRecommendTitle,
  type Recipient,
} from './use-recommend';
import { SHARE_ICON, shareTitleOffBingd } from './share-title';

/** The counter appears only this close to the limit, so an ordinary note shows no number. */
const NOTE_COUNTER_FROM = 20;

export type RecommendSheetProps = {
  viewerId: string;
  mediaItemId: string;
  kind: MediaKind;
  title: string;
  seriesTitle?: string | null;
  seasonNumber?: number | null;
  onClose: () => void;
  /** Called once a recommendation has actually been filed, with the recipient's name. */
  onSent: (recipientName: string) => void;
  /** Where this sheet was opened from, for `recommendation_sent` and `invite_link_created`. */
  surface: Surface;
};

// Rounded up from the 17pt headline advances in both app fonts. The loading
// labels are shorter, so selecting people or sending never moves the buttons.
const RECOMMEND_WIDTH = 104;
const SHARE_WIDTH = 128;

/** "Ada", "Ada and Bo", "Ada, Bo and Cy" — names the way a sentence holds them. */
const listNames = (names: string[]): string =>
  names.length <= 1
    ? (names[0] ?? '')
    : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;

/**
 * What the confirmation underneath is handed. Names while they fit in a toast;
 * a count once they would not.
 */
const sentSummary = (names: string[]): string =>
  names.length <= 2 ? listNames(names) : `${names.length} people`;

/**
 * Recommend, as one considered act.
 *
 * **Choose your people, then send once.** The V1 shape was one recipient per tap, sent
 * immediately; the founder's 2026-08-27 revision is a picker — tap the people (each row
 * is a checkbox now, sitting exactly where the per-row send icon used to be), then press
 * the one button that says how many. What has *not* changed is what a send is: each
 * chosen person is their own `recommend_title` call under their own held operation id,
 * so the server's view — the follow requirement, direct-versus-pending, the per-pair
 * pending cap, the rate ceilings — is exactly the view it had when the taps were
 * separate. Multi-select is a UI over N recommendations, not a broadcast primitive.
 *
 * The people offered are everybody the sender follows, which is what the server accepts.
 * Whether they follow back decides only whether it lands in their list or waits as a
 * request, and the sender is deliberately not told which — "Sent" either way. If
 * somebody is refused anyway the relationship changed while the sheet was open, and the
 * message says so rather than reporting a code.
 *
 * A batch can half-succeed, and the sheet must not lose the half that worked: the
 * refused or unanswered people stay selected with the reason on the screen, the
 * successful ones leave the selection (their recommendation is stored; a second press
 * must not resend them), and the sheet closes only when everybody chosen has been sent.
 */
export function RecommendSheet({
  viewerId,
  mediaItemId,
  kind,
  title,
  seriesTitle,
  seasonNumber,
  onClose,
  onSent,
  surface,
}: RecommendSheetProps) {
  const theme = useTheme();
  const styles = useStyles();
  const recipients = useRecommendRecipients(viewerId);
  const send = useRecommendTitle(viewerId);

  const { width, fontScale } = useWindowDimensions();
  const noteInput = useRef<TextInput>(null);

  const [selected, setSelected] = useState<Set<string>>(new Set());
  /**
   * The optional note (20260929000100). One note for the whole send — everybody chosen
   * gets the same words — and it survives a half-failed batch, so a retry sends it again.
   */
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sharing, setSharing] = useState(false);
  /**
   * Everybody sent so far across the attempts one open sheet makes.
   *
   * A batch that half-fails leaves the sheet open for a retry of the failed half, and
   * when that retry succeeds the confirmation underneath should name everybody this
   * sheet sent to — not just the stragglers of the final pass.
   */
  const sentSoFar = useRef<string[]>([]);
  /**
   * The operation id for a send, per recipient, held across attempts.
   *
   * Keyed by person because the sheet can be tapped down a list and each name is its own
   * intent. Released as soon as the server answers anything at all — see `recommend`.
   */
  const sendIntents = useRef(new Map<string, string>());

  const people = recipients.data ?? [];
  // Budget the two labels separately, with the button's snug insets. Leave
  // fit up to 4% for rounding and font differences. Keep both words intact
  // by dropping decorative icons together before resorting to two rows.
  const available = width - 2 * theme.layout.gutter - theme.space[2];
  const padding = 2 * theme.space[2];
  const sendWidth = Math.ceil(RECOMMEND_WIDTH * fontScale * 0.96) + padding;
  const shareWidth = Math.ceil(SHARE_WIDTH * fontScale * 0.96) + padding + 4 * StyleSheet.hairlineWidth;
  const iconWidth = theme.layout.icon.sm + theme.space[2];
  const sideBySide = people.length > 0 && available >= sendWidth + shareWidth;
  const showIcons = !sideBySide || available >= sendWidth + shareWidth + 2 * iconWidth;
  const actionStyle = (basis: number) =>
    sideBySide ? { flexBasis: basis + (showIcons ? iconWidth : 0), flexGrow: 1 } : undefined;

  // Honey: the chosen names, in the order chosen, so a search that hides them hides no choice.
  const chosenNames = HONEY
    ? [...selected].flatMap((id) => people.find((person) => person.id === id)?.name ?? [])
    : [];
  const name = compactName({ kind, title, seriesTitle, seasonNumber }) ?? title;

  const toggle = (personId: string) => {
    if (sending) return;
    setSelected((previous) => {
      const next = new Set(previous);
      if (next.has(personId)) next.delete(personId);
      else next.add(personId);
      return next;
    });
  };

  const recommendSelected = async () => {
    if (sending || selected.size === 0) return;
    setSending(true);
    setError(null);

    // In list order rather than tap order, so the receipt below reads like the list.
    const chosen = people.filter((person) => selected.has(person.id));
    const sent: Recipient[] = [];
    const failed: { person: Recipient; message: string }[] = [];

    // One at a time, each its own call. The server's ceilings and the per-pair cap are
    // asked per recipient exactly as they were when each tap was its own send, and a
    // sequential walk keeps the receipt deterministic.
    for (const person of chosen) {
      /**
       * **One id per recipient, held only while the outcome is unknown.**
       *
       * Independent review 21i: `recommend_title` is keyed on (sender, recipient, title)
       * so it cannot store the same recommendation twice — but a replay with a *fresh*
       * id still spends a rate-limit slot and still moves `recommended_at`, which
       * reorders the recipient's list. Holding the id makes `_claim_operation` answer
       * `already_applied` instead, which is what that ledger is for. Multi-select is
       * where this earns its keep: a half-failed batch invites a retry press, and the
       * unanswered sends in it must replay under the ids they already spent.
       *
       * Released the moment the server answers **anything**, and that is not symmetry
       * for its own sake: a `refused` arrives as a 200 and **keeps its claim on
       * purpose** (`20260817001300` — a raise would roll the claim back and make
       * refused attempts free). Reusing a spent id would have the next attempt answered
       * `already_applied` and silently send nothing. So only `changed` — the outcome
       * nobody established — keeps it.
       */
      const held = sendIntents.current.get(person.id) ?? newOperationId();
      sendIntents.current.set(person.id, held);

      const result = await send.mutateAsync({
        operationId: held,
        recipientId: person.id,
        mediaItemId,
        note,
      });

      if (result.ok || !result.changed) sendIntents.current.delete(person.id);

      if (result.ok) {
        sent.push(person);
        /**
         * `recommendation_sent`, and only from `ok` — once per stored recommendation.
         *
         * `ok` here means the row is stored: the mutation has already separated the two
         * things a 200 can mean, since `recommend_title` returns `not_following` and
         * its siblings inside the body rather than raising them (`use-recommend.ts`).
         * A refusal and an unknown outcome emit nothing — the unknown one deliberately,
         * because that is the send whose id is being *held* for a retry, and a retry
         * that eventually succeeds is the send this event should count once.
         */
        track({
          name: 'recommendation_sent',
          props: {
            media_kind: mediaKindFor(kind),
            surface,
            // Whether, never what: the note's text is not an analytics property.
            has_note: normaliseNote(note) !== null,
          },
        });
      } else {
        failed.push({ person, message: result.message });
      }
    }

    setSending(false);
    sentSoFar.current.push(...sent.map((person) => person.name));

    if (failed.length === 0) {
      // The confirmation belongs to the screen underneath, which is still showing the
      // title this was about. A second one in here would be a message nobody sees,
      // because the sheet closes on the same tick.
      onSent(sentSummary(sentSoFar.current));
      onClose();
      return;
    }

    /**
     * The half-succeeded batch, said in full.
     *
     * The people who worked leave the selection — their recommendation is stored, and
     * a retry press must not spend another attempt on them — and the people who did
     * not stay selected under a line that names them, so "try again" means exactly the
     * failed half. A success silently absorbed into a failure message is a send the
     * sender re-does by hand; a failure silently absorbed into a close is worse.
     */
    setSelected(new Set(failed.map(({ person }) => person.id)));
    const sentLine = sent.length ? `Sent to ${listNames(sent.map((p) => p.name))}. ` : '';
    setError(
      `${sentLine}Could not send to ${listNames(failed.map(({ person }) => person.name))}. ` +
        (failed[0]?.message ?? ''),
    );
  };

  const shareOffPlatform = async () => {
    if (sharing) return;
    setSharing(true);
    setError(null);

    /**
     * One share, and it is the one the person asked for.
     *
     * This used to mint the sharer's reusable invite link and append
     * `Join me on bingd. https://bingd.app/i/<token>` underneath the title — the growth
     * loop taking a ride on a message about a film. It is gone, and the reason is not
     * tidiness. Somebody sending a friend a film is vouching for the film; a second
     * link that recruits for Bingd turns their recommendation into an advertisement
     * they did not agree to send, and the person who notices that is the person who
     * stops sharing. Trust in the sender is the growth loop.
     *
     * The recruitment still happens, one step later and to the right person: a
     * recipient without the app taps the title link, and bingd.app answers with the
     * install page (`web/src/page.mjs`). Nothing is lost by taking the invite URL out
     * of this message except the pretence that the sender chose to send it.
     *
     * Inviting deliberately is still one tap, on the profile — `InviteFriendsButton` —
     * and that path is where `create_invite_link` and `invite_link_created` now live
     * exclusively.
     *
     * The link is one segment, `media_items.id` (it used to be `/title/<kind>/<id>`, which
     * no route serves), and a typed note leads the message (20260929000100): it was written
     * for this title and this sheet, and sending the title without it would drop words the
     * person just typed. Both live in `share-title.ts` since 2026-11-21.
     */
    try {
      await shareTitleOffBingd({ mediaItemId, kind, title, seriesTitle, seasonNumber }, note);
      onClose();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Sharing failed.');
    } finally {
      setSharing(false);
    }
  };

  return (
    <Sheet visible fullPage={HONEY} onClose={onClose} label={`Recommend ${name}`}>
      {HONEY?<Pressable style={{minHeight:44,paddingHorizontal:16,justifyContent:'center'}} accessibilityRole="button" accessibilityLabel="Back" onPress={onClose}><Text variant="title2">‹</Text></Pressable>:null}
      <ScrollView style={{flexShrink:1}} contentContainerStyle={{flexGrow:1}} keyboardShouldPersistTaps="handled">
      <View style={styles.header}>
        <Text variant={HONEY?"title2":"headline"} numberOfLines={2}>
          Recommend {name}
        </Text>
      </View>

      {recipients.isPending ? (
        <Text variant="footnote" tone="tertiary" style={styles.status}>
          Finding your people…
        </Text>
      ) : recipients.isError ? (
        <View style={styles.status}>
          <EmptyState
            kind="couldNotLoad"
            compact
            title="Could not load your friends"
            body="Check your connection and try again."
            action={{ label: 'Try again', onPress: () => void recipients.refetch() }}
          />
        </View>
      ) : people.length === 0 ? (
        /**
         * **One subdued line, not an empty region** (founder, QA on an account following
         * nobody, 2026-09-25).
         *
         * This was an `EmptyState` — an illustration, a title and a body, sized for a
         * whole screen — inside a sheet whose only other content is two buttons. The
         * founder's report was that it "looks broken even though it is technically
         * valid", and that is what a page-sized absence does in a 200pt sheet: it reads
         * as content that failed to arrive rather than as an explanation.
         *
         * So: secondary body text, one sentence, and the sheet sizes around it. The
         * sentence names the place to go, because "follow people" without saying where is
         * an instruction the reader has to go and find. Not italic — the founder's rule,
         * and the right one at footnote weight.
         *
         * Following is still the only requirement. Nobody has to follow back: that
         * decides where a recommendation lands, not whether it can be sent, and the
         * sender is deliberately not told which (`20260826000400`).
         */
        <Text variant="footnote" tone="secondary" style={styles.status} testID="recommend-empty">
          Follow people from the People tab in Feed to recommend on bingd.
        </Text>
      ) : (
        // The picker itself lives in `features/people/PeoplePicker` since 2026-09-03,
        // extracted so Group Picks could reuse it. Neither optional addition — the
        // pinned self row, the cap — is passed here, so this sheet's behaviour is the
        // behaviour it always had.
        <PeoplePicker portraitRail={HONEY} inline={HONEY}
          people={people}
          selected={selected}
          onToggle={toggle}
          disabled={sending}
          searchPlaceholder="Search your friends"
        />
      )}

      {chosenNames.length > 0 ? (
        <Text
          variant="footnote"
          tone="secondary"
          numberOfLines={1}
          ellipsizeMode="middle"
          style={styles.status}
          accessibilityLabel={`To ${listNames(chosenNames)}`}
          testID="recommend-to"
        >
          {chosenNames.length <= 2
            ? `To ${listNames(chosenNames)}`
            : `To ${chosenNames.slice(0, 2).join(', ')} and ${chosenNames.length - 2} more`}
        </Text>
      ) : null}

      {error ? (
        <Text variant="footnote" tone="action" style={styles.status}>
          {error}
        </Text>
      ) : null}

      {/* The optional note, directly above the two actions (20260929000100).

          **A field, not an "Add a note" link that opens one.** A link would cost a tap to
          write a note and save nothing when there is none, and Recommend works with the
          field empty, so a note-less send takes exactly the taps it always did.

          One line that grows to three as it wraps; the return key never adds a line,
          because the server collapses whitespace into one paragraph and a field that
          showed line breaks would be promising something that is not kept. The counter
          appears only in the last twenty characters. The sheet already rises with the
          keyboard (`Sheet`), which is what keeps this and the buttons in view. */}
      {people.length > 0 ? (
        <View style={styles.note}>
          <Pressable
            accessible={false}
            testID="recommend-note-box"
            style={styles.noteBox}
            onPress={() => noteInput.current?.focus()}
          >
            <TextInput
              ref={noteInput}
              testID="recommend-note"
              value={note}
              onChangeText={(text) => setNote(text.replace(/\n/g, ' '))}
              placeholder={
                selected.size > 1
                  ? 'Add a note · everyone you picked sees it'
                  : 'Add a note (optional)'
              }
              placeholderTextColor={theme.text.tertiary}
              accessibilityLabel="Add a note, optional"
              maxLength={NOTE_MAX}
              multiline
              blurOnSubmit
              returnKeyType="done"
              editable={!sending}
              style={styles.noteInput}
            />
          </Pressable>
          {NOTE_MAX - note.length <= NOTE_COUNTER_FROM ? (
            <Text
              testID="recommend-note-counter"
              variant="caption"
              tone="tertiary"
              style={styles.counter}
            >
              {`${NOTE_MAX - note.length} left`}
            </Text>
          ) : null}
        </View>
      ) : null}

      </ScrollView>
      {/* Pinned under the picker, with the primary action first in either layout. */}
      <View
        testID="recommend-actions"
        style={[styles.actions, sideBySide ? styles.sideBySide : styles.stacked]}
      >
        {people.length > 0 ? (
          <View style={actionStyle(sendWidth)}>
            <Button
              label={sending ? 'Sending…' : 'Recommend'}
              icon={showIcons ? 'paper-plane-outline' : undefined}
              inset={sideBySide ? 'snug' : 'standard'}
              testID="recommend-send"
              fit
              onPress={() => void recommendSelected()}
              disabled={sending || selected.size === 0}
              disabledReason={
                sending ? 'Sending your recommendations.' : 'Choose somebody to recommend to.'
              }
            />
          </View>
        ) : null}
        <View style={actionStyle(shareWidth)}>
          <Button
            label={sharing ? 'Opening…' : 'Share off bingd'}
            kind="secondary"
            icon={showIcons ? SHARE_ICON : undefined}
            inset={sideBySide ? 'snug' : 'standard'}
            testID="recommend-share"
            fit
            onPress={() => void shareOffPlatform()}
            disabled={sharing}
            disabledReason="Preparing your link."
          />
        </View>
      </View>
    </Sheet>
  );
}

const useStyles = createThemedStyles((theme) => ({
  header: { paddingHorizontal: theme.layout.gutter, paddingBottom: theme.space[3] },
  status: { paddingHorizontal: theme.layout.gutter, paddingVertical: theme.space[2] },
  note: { paddingHorizontal: theme.layout.gutter, paddingTop: theme.space[3], gap: theme.space[1] },
  // Center the native multiline input at its intrinsic height on both platforms.
  // Pressing the spare space around a short note still focuses the field.
  noteBox: {
    justifyContent: 'center',
    minHeight: theme.layout.buttonMinHeight,
    borderRadius: theme.radius.control,
    borderWidth: StyleSheet.hairlineWidth * 2,
    borderColor: theme.border.strong,
    backgroundColor: theme.surface.raised,
  },
  noteInput: {
    ...inputText,
    textAlignVertical: 'center',
    maxHeight: theme.layout.buttonMinHeight * 2,
    paddingHorizontal: theme.space[3],
    paddingVertical: theme.space[2],
    color: theme.text.primary,
  },
  counter: { alignSelf: 'flex-end' },
  actions: {
    gap: theme.space[2],
    paddingHorizontal: theme.layout.gutter,
    paddingTop: theme.space[3],
  },
  sideBySide: { flexDirection: 'row' },
  stacked: { flexDirection: 'column' },
}));
