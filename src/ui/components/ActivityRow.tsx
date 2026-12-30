import { HONEY as isStudy } from '../tokens/wine';
import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, View } from 'react-native';

import type { Bucket } from '@/features/collection/score';

import { fontFamily, theme, createThemedStyles, useTheme } from '../tokens';
import { Avatar } from './Avatar';
import { ENGAGEMENT_EDGE, EngagementRow, type ActivityReaction } from './EngagementRow';
import { Poster } from './Poster';
import { ReactionControl } from './ReactionControl';
import { ReactionSummary } from './ReactionSummary';
import { HONEY } from '../tokens/wine';
import { ScoreBadge } from './ScoreBadge';
import { CompanionNames, SentenceLink } from './SentenceLink';
import { type SpoilerIdentity, SpoilerNote } from './SpoilerNote';
import { Text } from './Text';

// Defined beside the engagement row that draws it since 2026-11-19; still exported from
// here, where every caller has always imported it.
export type { ActivityReaction };

export type ActivityRowProps = {
  actorName: string;
  actorAvatarUri?: string | null;
  /** Opens the actor's profile. Absent for the viewer's own activity. */
  onPressActor?: () => void;
  /** The verb between the actor and the title: "ranked", "watched", "finished". */
  verb: string;
  /**
   * The words after the title, for an activity whose object is not the last thing in
   * the sentence: "added Dune (2021) **to their watchlist**".
   *
   * Absent for the three that read verb-then-object, which is most of them. It exists
   * because forcing every type through one template would give "added to their
   * watchlist Dune (2021)" — the founder asked for grammatical over uniform.
   */
  tail?: string | null;
  /**
   * A tail with something to press in it — "ranked Sheroes **and 2 more**", where the
   * count opens the rest (20261023000100).
   *
   * Two parts rather than one string, because they carry different weights and different
   * jobs: `connector` is ordinary sentence ink, so the eye finds the break after the
   * title, and `label` is an entity the reader can touch. A plain `tail` cannot express
   * that, and a whole second row type for one caller is what this exists to avoid.
   *
   * Ignored when `tail` is set; no caller wants both, and one sentence cannot end twice.
   */
  tailAction?: { connector: string; label: string; onPress: () => void } | null;
  /** Names the actor said they watched it with (PRD §14). */
  companions?: string[];
  /**
   * Opens every person the actor watched with. Given, "with Anna and **2 others**" makes
   * the count a link (founder, 2026-11-19); absent, the count is plain entity ink.
   */
  onPressCompanions?: () => void;
  /** Already in its compact form — "Parks and Recreation, S2" (`lib/titles.ts`). */
  title: string | null;
  year?: number | null;
  posterUri?: string | null;
  /** `PG-13 · 148m · Science Fiction · Adventure`, beneath the sentence. */
  metadata?: string | null;
  /** `2nd watch`, in grey under the metadata, on a rewatch's ranking post. */
  watchLabel?: string | null;
  score?: number | null;
  bucket?: Bucket | null;
  note?: string | null;
  noteHasSpoilers?: boolean;
  /** Decided by `shouldMask`, never by this component. */
  noteMasked?: boolean;
  /**
   * Which review the note is and who is reading, so a reveal is remembered for them on
   * every surface (B1225). Absent, a reveal lasts for this row and these words.
   */
  noteIdentity?: SpoilerIdentity | null;
  timeLabel: string;
  onPressTitle: () => void;
  onPressWatchlist?: () => void;
  inWatchlist?: boolean;
  /**
   * Opens the Recommend sheet for this title.
   *
   * This slot used to be Share, straight to the native sheet. Recommending is the
   * larger act and the sheet it opens ends in "Share off Bingd", so nothing was lost
   * by folding one into the other — and the row got back the width it was overflowing
   * by on a narrow screen, because it is one control rather than two.
   */
  onPressRecommend?: () => void;
  /**
   * Replaces the poster as the leading artwork, inside the same 40×60 box.
   *
   * The one caller is the award row (20260828000100), whose subject is a badge
   * and not a title — a fake poster would be worse than no artwork, and the
   * `MissingArtwork` initials of an award name would be worse than either. The
   * node is rendered inside `styles.lead`'s box under the same Pressable, so the
   * actor chip still stamps the corner, the single left text edge holds
   * (`textEdge` is derived from the poster's width), and the row's height does
   * not change. A caller MUST size its content within 40×60.
   */
  lead?: React.ReactNode;
  reaction?: ActivityReaction;
  /**
   * Opens the comment sheet. Absent means the surface has not wired comments up,
   * which is different from an activity with none.
   */
  onPressComments?: () => void;
  /**
   * How many comments this viewer may see. Deliberately a count and never a preview:
   * a comment can be marked as spoiling the title, and the only version of "no text
   * preview may leak a masked spoiler" that cannot be got wrong is one where the row
   * never holds a body at all. The bodies are fetched when the sheet opens.
   */
  commentCount?: number;
  /**
   * **The Feed's labelled actions** (founder, 2026-11-19): Like · Comment · Save · Share as
   * `EngagementRow` draws them on every Feed post, in place of this row's compact icons.
   *
   * The Feed draws an award, a goal and a post with no title through this row, and those
   * read as two tiny glyphs beside a card's labelled row. With this set the row carries
   * the card's controls: the reaction summary and the actions span the row, and the time
   * moves up under the metadata, where the card keeps it. Save is still the watchlist
   * bookmark and Share the Recommend sheet, so each appears only where the caller wired
   * one; an award and a goal have neither.
   *
   * Off by default: the profile and the conversation page keep the compact form.
   */
  labelledActions?: boolean;
  /**
   * **On the actor's own page** (§68 C, new layout): Profile, a visitor's profile and their
   * full activity. Every row there is the same person's, so the 18pt face and its ring on
   * the poster (22 of its 40 points) say nothing and are gone; the whole poster opens the
   * title. The row reads as the proposal: the title, `2nd watch · 2025`, the act (*Ranked*),
   * and the large score at the right. Companions, the `+ 1 more` link, the note, reactions
   * and the time stay; mixed lists (the Feed, a title's activity) keep the sentence.
   */
  scoped?: boolean;
};

/**
 * One activity, as a divider-separated row (screens.md §7).
 *
 * Rebuilt on 2026-08-16 after a device test. The structure was right and the density
 * was not: an avatar line, a card line, a note and an action line each took their own
 * band of the screen, so three events filled a phone and the feed read as a stack of
 * receipts. Beli fits five or six in the same space, and the difference is not
 * smaller type — it is that the sentence, the artwork and the score occupy *one*
 * band, with everything else hanging off it.
 *
 * So: poster on the left, the sentence and the metadata stacked beside it, the score
 * on the right, all in one row. Actions become icons under it rather than labelled
 * controls, because "Watchlist" set in a footnote beside "Saved" was the widest thing
 * on the row and said the least.
 *
 * ---------------------------------------------------------------------------
 * THE SENTENCE IS ONE SENTENCE (founder Feed finalization, 2026-08-20, item 1)
 *
 * That rebuild kept the title on its own line below the actor, and the physical
 * Android review found what that costs:
 *
 *     [avatar] Suraj Kandukuri ranked
 *              21 (2008)
 *
 * The break is unconditional, so the film reads as a separate field rather than as
 * the object of the verb — and on a short title it leaves a line half empty to do it.
 * The two `Text` blocks are now one:
 *
 *     [avatar] Suraj Kandukuri ranked 21 (2008)
 *
 * **Wrapped by the layout, never by us.** There is no explicit break anywhere in
 * here; a long title runs on and the text engine breaks it where the width runs out,
 * which is why `numberOfLines` is 3 rather than 1. Three is where truncation starts,
 * and it truncates the tail rather than breaking the row. How much width there is to
 * wrap into is worked out under ONE LEADING OBJECT below, which widened it.
 *
 * **Weight carries the structure, not size.** One type size for the whole sentence,
 * with the actor and the title in semibold Ink and the connective words in the
 * secondary tone. Mixing 13pt and 15pt inside one wrapping paragraph gives a ragged
 * baseline on the line where they meet, and the founder's own sketch —
 * `**Suraj Kandukuri** ranked **21 (2008)**` — distinguishes the two entities by
 * weight anyway. The year stays in the lighter tone so it reads as the title's
 * qualifier rather than as a third entity, and is joined to the title by a
 * **non-breaking space** so a wrap cannot strand it on a line of its own. Nesting it
 * inside the title's `Text` shares the styling and the press target but not the line
 * breaking, which is a distinction independent review had to point out.
 *
 * The poster and the score badge stay centred on the row as a whole. That is their
 * intended position and a taller sentence does not change it.
 *
 * The poster is small on purpose and that is unchanged. Beli's feed is carried by
 * food photography that its users took; every Bingd activity for the same film shows
 * the same official poster, so artwork cannot be what distinguishes one row from the
 * next. The score badge does that work.
 *
 * ---------------------------------------------------------------------------
 * ONE LEADING OBJECT, ONE TEXT EDGE (founder Feed refinement, 2026-08-20)
 *
 * The sentence was right and the composition around it was not. Bingd carries two
 * portraits per activity where Beli carries one photograph — a poster *and* a face —
 * and the row set them as two separate leading visuals with the sentence starting
 * after both:
 *
 *     [poster] [face] Suraj Kandukuri ranked 21 (2008)
 *     [poster] PG-13 · 148m · Drama
 *              ^ the metadata starts here, 32pt left of the sentence it describes
 *
 * That is the founder's two reports and they turn out to be one defect. The metadata
 * is a child of the sentence column; the sentence was a child of a *row inside* that
 * column, behind a 24pt avatar and an 8pt gap. So the two lines could not share a
 * left edge however they were styled — the avatar was standing in front of one of
 * them. Three compositions were tried against that:
 *
 *   A. Keep both leading visuals, pad the metadata by 32 to match. Rejected: it makes
 *      the misalignment invisible rather than absent, and the pad is a hand-maintained
 *      copy of the avatar's size that breaks the first time the avatar changes — which
 *      it does under Dynamic Type.
 *   B. Drop the avatar; let the actor's name in semibold carry identity. It aligns and
 *      it is the cleanest, but a feed of faces is how anyone scans who is talking, and
 *      the founder asked to integrate the avatar rather than to lose it.
 *   C. Overlay the face on the poster as a chip. Taken.
 *
 * The two portraits become one object: the poster is the anchor, the actor's face is a
 * 22pt ringed chip in its bottom-right corner. Bottom-right rather than bottom-left
 * because that corner points at the sentence the face belongs to, and because pushing
 * the chip left would thicken the gutter and drag the eye away from the text; and
 * contained rather than overhanging because an overhang eats the 12pt gap on a 360pt
 * screen and puts the touch target outside the parent box, where Android drops it.
 *
 * The alignment then falls out of the structure instead of being dialled in. With the
 * avatar gone from the sentence line there is no row to nest it in: the sentence and
 * the metadata are siblings in `copy`, `copy` starts at the poster's right edge, and
 * that edge is `textEdge` — the same constant the note, the picker, the reactors and
 * the actions were already indented to. One left edge for the whole row, and no
 * offset that has to be maintained against a leading element's width.
 *
 * The sentence column is 32pt wider for it — the avatar's 24 and its 8pt gap, handed
 * back — which is about 224pt on the narrowest device this app supports rather than
 * 192: 360 less two 16pt gutters, less the 40pt poster and the 40pt score badge with
 * their 12pt gaps. That is a sixth more room for the founder's long case,
 * `Keep Your Hands Off Eizouken!, S1 (2020)`, and for the watchlist form of it that
 * was reaching the third line. `numberOfLines` stays at 3, which is now headroom
 * rather than the ceiling.
 *
 * Row height does not move. The poster still sets it at 60pt, the actions row is
 * untouched, and the density the 2026-08-16 rebuild bought is intact.
 */
export function ActivityRow({
  actorName,
  actorAvatarUri,
  onPressActor,
  verb,
  tail = null,
  companions = [],
  onPressCompanions,
  title,
  year,
  posterUri,
  metadata,
  watchLabel,
  score,
  bucket,
  note,
  noteHasSpoilers = false,
  noteMasked = false,
  noteIdentity,
  timeLabel,
  onPressTitle,
  tailAction,
  onPressWatchlist,
  inWatchlist = false,
  onPressRecommend,
  lead,
  reaction,
  onPressComments,
  commentCount = 0,
  labelledActions = false,
  scoped: scopedProp = false,
}: ActivityRowProps) {
  const styles = useStyles();
  const filmName = title ?? 'a title';
  const scoped = HONEY && scopedProp;
  // A sentence that ends in a control is never clamped (the Feed card's rule): the count
  // is the only way into the rest, and truncation would cut exactly that.
  const holdsLink = tailAction != null || (companions.length > 2 && onPressCompanions != null);

  return (
    <View style={styles.row}>
      <View style={styles.main}>
        {/**
         * The leading visual: one object, not two.
         *
         * The poster is the anchor and the actor's face is a chip stamped into its
         * bottom-right corner. `lead` takes no dimensions of its own — it wraps the
         * `Poster`, so its box *is* the artwork's box, and the chip positions against
         * that. Nothing here duplicates `theme.poster.xs`.
         *
         * The chip is fully inside those bounds on purpose, and not for looks:
         * Android clips touches that fall outside a parent's box, so a chip hanging
         * off the corner — or one relying on `hitSlop` to reach a usable size — is a
         * profile link that works on iOS and silently does not on Android. Its
         * `Pressable` is a 32pt corner square; the visible circle is the 22pt ring
         * inset 3pt from the corner inside it. See `styles.chip` for why the padding
         * that separates those two numbers is asymmetric.
         *
         * Sibling order after the poster is what puts it on top. Neither view carries
         * elevation — `posterHasShadow` is false at `xs` — so paint order is not in
         * contention on Android either. `zIndex` says so explicitly anyway.
         */}
        <View style={styles.lead}>
          {/* The title, never the sentence. Poster derives its placeholder
              initials from whatever it is given, so passing the sentence in
              rendered "Someone ranked a title." as a confident-looking SR. */}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={[filmName, year, metadata].filter(Boolean).join(', ')}
            onPress={onPressTitle}
            style={({ pressed }) => pressed && styles.pressed}
          >
            {lead ?? <Poster uri={posterUri} title={filmName} size="xs" />}
          </Pressable>

          {/**
           * Two shapes, and the difference is not cosmetic.
           *
           * A `Pressable` with `disabled` is not an inert view. It declines the
           * responder, and React Native's responder negotiation then walks *up* the
           * ancestor chain — never sideways to a sibling painted underneath. The
           * poster's `Pressable` is that sibling. So a disabled chip laid over the
           * artwork does not pass its touches down to the poster; it swallows them,
           * and the bottom-right corner of the poster silently stops opening the
           * title. Independent review caught this and it is not a corner case:
           * `onPressActor` is absent on the viewer's own activity, and neither
           * `profile.tsx` nor `u/[username].tsx` passes it at all — every row on both
           * of those screens would have had a dead patch of artwork.
           *
           * With no profile to open, the face is therefore decoration and says so:
           * `pointerEvents="none"`, so the whole poster is one target again. It drops
           * out of the accessibility tree with it, which costs nothing — the actor's
           * name is in the sentence directly beside it, and announcing it twice was
           * noise the old `accessibilityLabel` was already making.
           */}
          {scoped ? null : onPressActor ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${actorName}'s profile`}
              onPress={onPressActor}
              style={({ pressed }) => [styles.chip, pressed && styles.pressed]}
            >
              <ActorFace uri={actorAvatarUri} name={actorName} />
            </Pressable>
          ) : (
            <View style={styles.chip} pointerEvents="none">
              <ActorFace uri={actorAvatarUri} name={actorName} />
            </View>
          )}
        </View>

        {scoped ? (
          <View style={styles.copy} testID="activity-scoped-copy">
            <Text variant="headline" numberOfLines={holdsLink ? undefined : 2}>
              <Text variant="headline" onPress={onPressTitle}>
                {filmName}
              </Text>
              {companions.length ? (
                <Text variant="subhead" tone="secondary">
                  {' with '}
                  <CompanionNames
                    names={companions}
                    onPressAll={onPressCompanions}
                    entityStyle={styles.entity}
                    testID="activity-companions-link"
                  />
                </Text>
              ) : null}
              {tailAction ? (
                <Text variant="subhead" tone="secondary">
                  {` ${tailAction.connector} `}
                  <SentenceLink
                    label={tailAction.label}
                    onPress={tailAction.onPress}
                    testID="activity-tail-link"
                  />
                </Text>
              ) : null}
            </Text>
            {watchLabel || year ? (
              <Text variant="subhead" tone="secondary" testID="activity-watch-label">
                {[watchLabel, year].filter(Boolean).join(' · ')}
              </Text>
            ) : null}
            <Text variant="footnote" tone="secondary" testID="activity-act">
              {capitalise([verb, tail].filter(Boolean).join(' '))}
            </Text>
            {labelledActions ? (
              <Text variant="caption" tone="tertiary" numberOfLines={1} testID="activity-time">
                {timeLabel}
              </Text>
            ) : null}
          </View>
        ) : (
        <View style={styles.copy}>
          {/**
           * One `Text`, and everything about the activity is inside it.
           *
           * Actor, verb, title, year, companions and tail are nested runs rather
           * than sibling blocks, which is what makes this a sentence the layout
           * can wrap instead of a stack of fields with a break between them. Both
           * entities keep their `onPress`, so the sentence is still the
           * navigation — a nested `Text` is pressable in React Native and does not
           * need a `Pressable` around it, which is just as well because wrapping
           * one here would reintroduce the block that was removed.
           *
           * It is a direct child of `copy` and carries no `flex`. Both matter: the
           * sibling it needs to line up with is the metadata directly below, and
           * `flex: 1` in a column would have it claim the column's height and
           * squeeze that line rather than sit above it.
           */}
          <Text variant="subhead" tone="secondary" numberOfLines={holdsLink ? undefined : 3}>
            <Text variant="subhead" style={styles.entity} onPress={onPressActor}>
              {actorName}
            </Text>
            {` ${verb} `}
            {/* The title and its year in one run, joined by a **non-breaking
                space**. Parenthesised and muted, the shape `TitleRow` prints and
                the founder's standard everywhere a title is named compactly:
                `The Last of Us, S1 (2023)`.

                The NBSP is the part that is load-bearing, and nesting alone did
                not buy it: one `Text` shares styling and press handling, but the
                text engine still breaks at any ordinary space inside it. With a
                plain space, a title that ends near the line width leaves `(2020)`
                stranded on a line of its own — the year separated from what it
                dates, which is the founder's rule and was the defect independent
                review found here. U+00A0 removes that break opportunity, so the
                wrap moves back into the title's own words where it belongs. */}
            <Text variant="subhead" style={styles.entity} onPress={onPressTitle}>
              {filmName}
              {year ? (
                <Text variant="subhead" tone="secondary" style={styles.year}>
                  {` (${year})`}
                </Text>
              ) : null}
            </Text>
            {/* After the title now, not after the verb. "Suraj watched Dune (2021)
                with Anna" is a sentence; "Suraj watched with Anna Dune (2021)",
                which is what the old order became once the title joined the line,
                is not. */}
            {companions.length ? (
              <Text variant="subhead" tone="secondary">
                {' with '}
                <CompanionNames
                  names={companions}
                  onPressAll={onPressCompanions}
                  entityStyle={styles.entity}
                  testID="activity-companions-link"
                />
              </Text>
            ) : null}
            {/* "ranked Sheroes and 2 more", and since grouped watchlist posts
                (20261125000100) "added Dune and 4 others to their watchlist": the count
                comes before the tail, so a sentence can carry both. */}
            {tailAction ? (
              <Text variant="subhead" tone="secondary">
                {` ${tailAction.connector} `}
                <SentenceLink
                  label={tailAction.label}
                  onPress={tailAction.onPress}
                  testID="activity-tail-link"
                />
              </Text>
            ) : null}
            {tail ? ` ${tail}` : null}
          </Text>

          {/* The row's second line, and a sibling of the sentence rather than a
              sibling of the block the sentence used to sit inside. That is the whole
              of the alignment fix — see the header. */}
          {metadata ? (
            <Text variant="caption" tone="tertiary" numberOfLines={1}>
              {metadata}
            </Text>
          ) : null}
          {watchLabel ? (
            <Text variant="caption" tone="tertiary" numberOfLines={1} testID="activity-watch-label">
              {watchLabel}
            </Text>
          ) : null}
          {/* With the Feed's labelled actions the time is not on the actions line, so it
              sits here, last, as the card's subline keeps it. Its own line, so an award's
              achievement keeps the whole of the line above. */}
          {labelledActions ? (
            <Text variant="caption" tone="tertiary" numberOfLines={1} testID="activity-time">
              {timeLabel}
            </Text>
          ) : null}
        </View>
        )}

        {score != null && scoped ? (
          // P17: the owner's page reads the score in the app's one score shape, the filled
          // circle, at the size search rows use (it was the bare 30pt numeral).
          <View style={styles.badge} testID="activity-score">
            <ScoreBadge score={score} bucket={bucket} size="md" />
          </View>
        ) : score != null ? (
          <View style={styles.badge}>
            <ScoreBadge score={score} bucket={bucket} size="sm" />
          </View>
        ) : null}
      </View>

      {note ? (
        <View style={styles.note}>
          <SpoilerNote
            text={note}
            hasSpoilers={noteHasSpoilers}
            masked={noteMasked}
            identity={noteIdentity}
            numberOfLines={2}
            titleForLabel={title}
          />
        </View>
      ) : null}

      {/* Who reacted, as a sentence on its own line — the Feed card's placement, so the
          two surfaces read reactions the same way (founder, 2026-11-10). Absent with no
          reactions. */}
      {reaction && reaction.count > 0 ? (
        <ReactionSummary
          glyphs={reaction.summaryGlyphs ?? reaction.glyphs ?? []}
          forms={
            reaction.summaryForms?.length
              ? reaction.summaryForms
              : [`${reaction.count} ${reaction.count === 1 ? 'reaction' : 'reactions'}`]
          }
          onPress={reaction.onPressSummary}
          style={labelledActions ? undefined : styles.summary}
          testID="activity-reactions"
        />
      ) : null}

      {/* Above the actions and inside the row — the comment thread's placement, which
          the founder preferred on the device (§17): the pill sits directly on top of
          the heart it belongs to, not in a floating band of its own. */}
      {reaction?.picker && reaction.canReact !== false ? (
        <View style={labelledActions ? undefined : styles.picker}>{reaction.picker}</View>
      ) : null}

      {labelledActions ? (
        // The Feed card's row, at the card's width: a column per action, labelled, 44pt.
        <EngagementRow iconOnly={isStudy}
          actorName={actorName}
          subject={filmName}
          reaction={reaction}
          onPressComments={onPressComments}
          commentCount={commentCount}
          onPressSave={onPressWatchlist}
          saved={inWatchlist}
          onPressShare={onPressRecommend}
          style={styles.labelledActions}
          testID="activity"
        />
      ) : (
      <View style={styles.actions}>
        {reaction && reaction.canReact !== false ? (
          /**
           * The one reaction control (§17) — the comment grammar, shared, as the
           * heart alone: the glyphs and who reacted are the summary line above
           * (2026-11-10), and still no per-kind tally — `disagree` is countable on
           * the activity it belongs to and nowhere else, which is the difference
           * between banter and a scoreboard (PRD §14). Absent on the reader's own
           * activity.
           */
          <ReactionControl
            label={
              reaction.mineGlyph
                ? `${reaction.mineLabel ? `${reaction.mineLabel}. ` : ''}You reacted to ${filmName}. Tap to remove, long press to change.`
                : `React to ${actorName}'s activity about ${filmName}. Long press for more reactions.`
            }
            active={Boolean(reaction.mineGlyph)}
            // The reader's own kind, which the control puts in the action slot (§6).
            // Already on this prop — every caller computes it, and `active` was
            // derived from it here anyway.
            mineGlyph={reaction.mineGlyph}
            glyphs={reaction.glyphs ?? []}
            count={reaction.count}
            onToggle={reaction.onPress}
            onOpenPicker={reaction.onLongPress}
            onOpenDetail={reaction.onPressSummary}
            showSummary={false}
          />
        ) : null}

        {/* Comments V1, 2026-08-17. The rule that kept a placeholder off this row
            still holds — the icon appears only where a surface has actually wired the
            sheet up, so it is never a control that does nothing.

            The badge is the count and there is no preview beside it. See the prop's
            comment: a body on this row would be a body to mask, and the mask that
            gets forgotten is always the preview. */}
        {onPressComments ? (
          <IconAction
            icon={commentCount > 0 ? 'chatbubble' : 'chatbubble-outline'}
            active={commentCount > 0}
            label={
              commentCount > 0
                ? `${commentCount} ${commentCount === 1 ? 'comment' : 'comments'} on ${actorName}'s activity about ${filmName}. Open them.`
                : `Comment on ${actorName}'s activity about ${filmName}`
            }
            onPress={onPressComments}
            badge={commentCount > 0 ? String(commentCount) : undefined}
          />
        ) : null}

        {onPressWatchlist ? (
          <IconAction
            icon={inWatchlist ? 'bookmark' : 'bookmark-outline'}
            active={inWatchlist}
            selected={inWatchlist}
            label={
              inWatchlist
                ? `${filmName} is in your watchlist`
                : `Add ${filmName} to your watchlist`
            }
            onPress={onPressWatchlist}
          />
        ) : null}

        {onPressRecommend ? (
          <IconAction
            icon="paper-plane-outline"
            label={`Recommend ${filmName} to a friend`}
            onPress={onPressRecommend}
          />
        ) : null}

        <Text variant="caption" tone="tertiary" style={styles.time}>
          {timeLabel}
        </Text>
      </View>
      )}
    </View>
  );
}

/**
 * The actor's face, ringed in Paper, for the corner of the poster.
 *
 * The ring is what makes the chip read as sitting *on* the artwork rather than being
 * punched out of it — a dark poster and a dark avatar would otherwise merge into one
 * shape. It is a padded background rather than a `borderWidth` because a border around
 * a clipped circle leaves a hairline seam on Android at this size.
 *
 * Extracted only so the pressable and the decorative form of the chip cannot drift
 * apart; it holds no behaviour of its own.
 */
/** `ranked` → `Ranked`: the act alone, on a page that is already the actor's. */
function capitalise(text: string) {
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : text;
}

function ActorFace({ uri, name }: { uri?: string | null; name: string }) {
  const styles = useStyles();
  return (
    <View style={styles.chipRing}>
      <Avatar size="xxs" uri={uri} name={name} />
    </View>
  );
}

/**
 * An action as an icon.
 *
 * The label is what a screen reader gets, and it names the thing being acted on
 * rather than the glyph — "Add Sinners to your watchlist", not "Bookmark". An icon
 * row is only denser than a text row if the meaning moves into the label rather than
 * being dropped.
 */
function IconAction({
  icon,
  label,
  onPress,
  active = false,
  selected,
  badge,
}: {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  label: string;
  onPress: () => void;
  active?: boolean;
  selected?: boolean;
  badge?: string;
}) {
  const theme = useTheme();
  const styles = useStyles();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={selected === undefined ? undefined : { selected }}
      onPress={onPress}
      hitSlop={theme.space[2]}
      style={({ pressed }) => [styles.action, pressed && styles.pressed]}
    >
      <Ionicons
        name={icon}
        size={theme.layout.icon.sm}
        color={active ? theme.semantic.action : theme.text.secondary}
      />
      {badge ? (
        <Text variant="caption" tone={active ? 'action' : 'secondary'}>
          {badge}
        </Text>
      ) : null}
    </Pressable>
  );
}

/**
 * The row's one left text edge.
 *
 * Everything below the sentence — the note, the picker, the reactor cluster and the
 * action icons — is indented to it, and so, now, is the sentence itself: `copy` starts
 * exactly here because the leading cluster is the poster's width and nothing else.
 *
 * It was already the indent those four used. What it was *not* was where the sentence
 * began, and that is the misalignment the founder reported: the sentence sat 32pt
 * further right than its own metadata, because the avatar and its gap were sitting in
 * front of it. One constant, one edge, and no offset anywhere that has to be kept in
 * step with a leading element's size by hand.
 */
const textEdge = theme.poster.xs.width + theme.space[3];

const useStyles = createThemedStyles((theme) => ({
  row: {
    paddingHorizontal: theme.layout.gutter,
    paddingVertical: theme.space[3],
    gap: theme.space[2],
    borderBottomWidth: StyleSheet.hairlineWidth * 2,
    borderBottomColor: theme.border.hairline,
  },
  main: { flexDirection: 'row', alignItems: 'center', gap: theme.space[3] },
  copy: { flex: 1, gap: 2 },
  /**
   * No dimensions: it wraps the `Poster`, so it measures exactly the artwork and the
   * chip has a box to sit in the corner of. Giving it an explicit 40×60 would be the
   * same number written twice, and the one that drifts is always the copy.
   */
  lead: { position: 'relative' },
  /**
   * The chip's touch box, and the padding is asymmetric on purpose.
   *
   * 3pt on the right and bottom is the visible inset from the poster's corner. 7pt on
   * the left and top is invisible and is touch target: it grows the box inwards, over
   * artwork, to 32×32 — which is exactly what this control measured before the
   * overlay, as a 24pt avatar with 4pt of `hitSlop` all round. Independent review
   * flagged the 28pt version as a regression against that, and it was.
   *
   * It grows inwards and no further. 44 is the floor `layout.minTapTarget` states
   * without exception and it cannot be met here by geometry — the poster is 40pt wide,
   * so no box inside it reaches 44. The two ways out are both worse: `hitSlop` spills
   * outside `lead`, and Android does not deliver touches outside a parent's bounds, so
   * the target would measure 44 in review on iOS and 28 on the device; and padding the
   * box out to the full 40 would hand two thirds of the artwork to the profile link,
   * so tapping a poster near its middle would stop opening the title. The face is the
   * *second* way to a profile — the actor's name in the sentence carries the same
   * `onPressActor` and is a wide, obvious, screen-reader-labelled target.
   */
  chip: {
    position: 'absolute',
    right: 0,
    bottom: 0,
    paddingRight: 3,
    paddingBottom: 3,
    paddingLeft: 7,
    paddingTop: 7,
    zIndex: 1,
  },
  chipRing: {
    padding: 2,
    borderRadius: theme.radius.full,
    backgroundColor: theme.surface.base,
  },
  entity: { fontFamily: fontFamily.sansSemibold, color: theme.text.primary },
  /**
   * The year sits inside the title's run, but it is not part of the entity: `(2008)`
   * is when the film is from, not what it is called. What stops a wrap orphaning it is
   * the non-breaking space at the join, not this nesting — see the sentence above.
   *
   * `tone="secondary"` on that nested `Text` mutes the colour and `variant` puts the
   * family back to the token's medium. This takes it one step further to the regular
   * weight, so the three weights on the row read as entity, sentence, qualifier.
   */
  year: { fontFamily: fontFamily.sans },
  badge: { alignSelf: 'center' },
  // Indented to the row's text edge, so a note reads as belonging to the sentence
  // above it rather than starting a new one. It now lines up with that sentence and
  // not merely with the poster it clears.
  note: { paddingLeft: textEdge },
  picker: { paddingLeft: textEdge },
  summary: { marginLeft: textEdge },
  /**
   * Four icons and a timestamp, on the narrowest screen this app supports.
   *
   * The gap was 20 and the row ran past the edge at 360pt once the comment badge had
   * two digits in it: the timestamp takes the remaining width, so what actually gets
   * cut is whichever control is last. Sixteen is enough separation for four tap
   * targets that are already 44pt tall, and it buys back twelve points.
   */
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.space[4],
    paddingLeft: textEdge,
  },
  action: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.space[1],
    minHeight: theme.layout.minTapTarget,
  },
  time: { flex: 1, textAlign: 'right' },
  /**
   * The labelled row reaches past the row's gutter to the card's: `ENGAGEMENT_EDGE` from
   * the screen's edge, as `FeedCard` sets it, so an award's Like and Comment sit in the
   * same columns a movie post's would with two actions.
   */
  labelledActions: { marginHorizontal: ENGAGEMENT_EDGE - theme.layout.gutter },
  pressed: { opacity: 0.7 },
}));
