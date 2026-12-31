import { useState, type ReactNode } from 'react';
import { StyleSheet, useWindowDimensions, View, type LayoutChangeEvent } from 'react-native';

import { Avatar, StatRow, Text } from '@/ui/components';
import { createThemedStyles, useTheme } from '@/ui/tokens';
import { drawnSize, longestWordFits } from '@/ui/reflow';
import { HONEY } from '@/ui/tokens/wine';

import { MeasuringCopy } from './measuring-copy';
import { SocialLinkRow } from './SocialLinkRow';
import { configuredSocialLinks, type ProfileSocialLinks } from './social-links';

// Keep the portrait centered across the same point on the cover seam. Narrow
// layouts and larger type reserve a little extra room for the name and handle.
export function profilePortrait(width: number, scale: number) {
  const size = width < 360 || scale > 1.3 ? 88 : 100;
  return { size, marginTop: (72 - size) / 2 };
}

export type ProfileIdentityProps = {
  /**
   * **One card for the top of the owner's profile** (founder Preview QA, 2026-11-07): the
   * avatar, name and handle, bio, links, stats and the two actions on one raised surface
   * with a hairline edge, so the identity reads as a unit rather than as rows floating on
   * the page. The stats centre in their quarters to match the centred actions. Own profile
   * only; somebody else's profile is unchanged.
   */
  card?: boolean;
  name: string;
  username: string;
  bio: string | null;
  avatarUri: string | null;
  /**
   * Absent on a profile the viewer may not read.
   *
   * Optional rather than zeroed, because zeros are not "no answer" — they are a
   * statement that somebody has no followers and has ranked nothing, which is a lie
   * told about a private account this viewer was never entitled to count. The row is
   * omitted instead. `20260819000100` made this reachable: a private account is now
   * findable, and its identity is drawn without its numbers.
   */
  stats?: {
    followers: number | string;
    following: number | string;
    movies: number | string;
    seasons: number | string;
  };
  /**
   * What tapping Followers or Following opens.
   *
   * Optional, and both screens pass it — but it stays optional because the *stat row*
   * has a case where it must not be a control: a profile whose numbers are drawn while
   * still loading shows `—`, and a button over a dash opens a list of nothing. The two
   * numbers that lead somewhere are named individually rather than as one callback with
   * an argument, so a screen cannot wire Followers to the Following list by passing the
   * wrong string.
   */
  onPressFollowers?: () => void;
  onPressFollowing?: () => void;
  /**
   * The other two stats became controls in the external-beta polish: on somebody
   * else's profile the counts were claims the reader could not check. Optional for
   * the same loading reason as the pair above. The own tab wires them too since the
   * ranking/hero tranche — "the collection is a tab away" left a number that was a
   * button on everyone's profile but your own, which the founder read as broken.
   */
  onPressMovies?: () => void;
  onPressSeasons?: () => void;
  /**
   * Drawn in the stat row's place when the counts could not be read at all.
   *
   * A third state was needed because the two this component already had cannot say it.
   * Absent `stats` means "this viewer is not entitled to these numbers", which is a
   * statement about the account rather than about the request; and the loading `—` is a
   * promise that an answer is coming. A failed read is neither, and rendering it as
   * either one is how the founder's TestFlight build showed four dashes for as long as
   * anybody was willing to look at them.
   *
   * A slot rather than an `isError` flag, because the copy and the retry belong to the
   * screen that owns the query — this component has no query to re-run.
   *
   * Takes precedence over `stats`: the counts are stale or absent whenever it is set,
   * and a row of numbers above an apology about those numbers is worse than either.
   */
  statsFallback?: ReactNode;
  /**
   * What this viewer can do here.
   *
   * One row on both screens — `ProfileActions` — and it is the same row: Share Profile,
   * then the act that depends on who is looking. Invite friends on your own profile, the
   * relationship on somebody else's. The *identity* above is identical either way, which
   * is the whole point of the component, and since the parity pass the shape of the
   * controls is too.
   */
  controls?: ReactNode;
  /**
   * Sits under the avatar, in the avatar's column.
   *
   * Unused by both profiles since Taste Match moved under the handle — kept because the
   * slot is the right shape for anything that genuinely belongs to the *photo* rather
   * than to the name, and removing it would be a change to a shared component made for
   * one caller's convenience.
   */
  badge?: ReactNode;
  /**
   * Directly under `@handle`, inside the identity block. Taste Match, on somebody else's
   * profile.
   *
   * **The founder's placement, and the reason it moved.** Under the avatar it was a
   * number in a sixty-point column, which is why it could only ever be a figure and a
   * word — and why the states where there is no figure had to render as nothing at all,
   * so the feature was invisible on exactly the profiles a friend beta produces. Under
   * the handle it has a line's width, so it can say what it knows in all four cases
   * (`tasteMatchState`), and it reads as what it is: a fact about the reader's
   * relationship to this person, next to the two things that identify them.
   */
  match?: ReactNode;
  /**
   * The five optional links, drawn as icons under the handle/Match block and above the
   * bio (20260921000100).
   *
   * **Absent on a profile that has none**, and absent means absent: `SocialLinkRow`
   * returns null rather than an empty row, so no height is reserved and the bio sits
   * exactly where it sits today. Every account that existed before this feature has
   * five nulls, which is the same case and is why nothing about an existing profile
   * changes.
   *
   * **It does not move the handle or Match.** The founder's rule is that the metadata
   * block reads the same whether or not this is there, so the row sits *below* the whole
   * identity block, at the page gutter, rather than inside the name column — where it
   * left an empty well under the avatar (founder, 2026-09-16).
   *
   * Both screens pass it, because these are not one of the things that depend on who is
   * looking. They are the same links on your own profile as on somebody else's, which
   * is most of what a profile is for.
   */
  socialLinks?: Partial<ProfileSocialLinks> | null;
  /**
   * New layout (§65.2 #04): how far the card rides up over the profile cover, so photo,
   * name, links, stats and actions read as one identity block on the backdrop.
   */
  coverOverlap?: number;
  /**
   * **On the page, under the cover** (§68 C, new layout). No card: the avatar alone rises
   * `avatarMeet` onto the cover's lower edge with `aside` (the owner's *Edit profile*) at
   * its right; then the serif name with up to two link icons beside it when they fit, the
   * handle, Taste Match and bio; one rule; the four stats; one rule; the actions.
   */
  flat?: boolean;
  avatarMeet?: number;
  aside?: ReactNode;
  /**
   * **Somebody else's readable profile, in the new layout** (founder, 2026-12-31). With
   * `flat` only. The name on its own line; under it the handle, with one or two link icons
   * beside it only when the whole handle and the icons' full targets measurably fit the
   * width the photo leaves; then Match on a line of its own — moved under the photo, at
   * the full width, when it does not fit beside it. Otherwise every icon moves to one row
   * of its own after Match and before the bio. Nothing is drawn under the bio, and `aside`
   * is not drawn: the relationship is in `controls`, beside Share profile.
   *
   * The owner's profile, your own handle reached by URL, the locked shell and the minimal
   * layout do not pass it and are unchanged.
   */
  visitor?: boolean;
};

/** An inline link cell (`SocialLinkRow`'s `inlineTargets`): the whole 48pt target. */
export const INLINE_LINK_CELL = 48;
/** Between two inline link cells (`SocialLinkRow`'s `inlineRow`). */
const INLINE_LINK_GAP = 4;
/** Between the end of the handle and the first inline icon cell. */
export const HANDLE_TO_LINKS = 8;

/**
 * Where the visitor header puts its links and its Match line, from measured widths.
 *
 * Every input is measured from something the decision does not move — the column the photo
 * leaves is `flex: 1` beside a fixed photo, and the handle and Match are measured at their
 * natural width off-screen — so the answer cannot oscillate. Until all of them are known
 * the links take their own row and Match stays in the column, which is never cramped.
 *
 * - Links beside the handle only for one or two of them, and only when the complete handle,
 *   the gap and every full 48pt cell fit the column: no partial icon, no clipped handle.
 * - Match under the photo only when its natural width is wider than the column.
 */
export function visitorIdentityLayout({
  columnWidth,
  handleWidth,
  matchWidth,
  linkCount,
}: {
  columnWidth: number | undefined;
  handleWidth: number | undefined;
  matchWidth: number | undefined;
  linkCount: number;
}) {
  const icons = linkCount * INLINE_LINK_CELL + Math.max(0, linkCount - 1) * INLINE_LINK_GAP;
  const linksBeside =
    columnWidth !== undefined &&
    handleWidth !== undefined &&
    linkCount >= 1 &&
    linkCount <= 2 &&
    Math.ceil(handleWidth) + HANDLE_TO_LINKS + icons <= Math.floor(columnWidth);
  const matchBelow =
    columnWidth !== undefined &&
    matchWidth !== undefined &&
    Math.ceil(matchWidth) > Math.floor(columnWidth);
  return { linksBeside, matchBelow };
}

/**
 * One profile, wherever it is being looked at.
 *
 * The founder's correction: the own-profile and public-profile experiences had drifted
 * into two products. One led with a large avatar beside the name; the other centred a
 * stack. One had five stats and the other four. Between them, a reader could not tell
 * that the thing they see on somebody else is the thing other people see on them, which
 * is most of what a profile is *for*.
 *
 * So the identity is this component and nothing else renders one. What differs between
 * the two screens is `controls` and `badge`, which is exactly the set of things that
 * genuinely depend on who is looking.
 *
 * THE LAYOUT, AFTER THE FINAL TUNING PASS
 *
 *     [avatar]   Name
 *                @handle
 *                87% Match
 *
 *     ⬡ ⬡ ⬡ ⬡ ⬡                ← full width at the gutter; no row at all if none
 *
 *     Bio, across the full width
 *
 *     Followers   Following   Movies   TV
 *
 *     [ Share Profile ]  [ Invite friends / Follow ]
 *
 * **The bio left the identity column.** It sat under the handle, in the width the photo
 * leaves — about two thirds of the screen — so a bio of any length wrapped early and
 * competed with the name for the same narrow channel. It is a sentence about a person
 * and it now gets the width of a sentence, below the header rather than inside it. Two
 * lines still, because a profile is not a blog.
 *
 * **Taste Match sits under the handle**, which is the founder's final placement and a
 * reversal of the one before it.
 *
 * It was under the avatar for a good reason — in the name column it had been a third
 * thing stacked against the identity, pushing the bio down — and that move had a cost
 * nobody priced: the avatar's column is about sixty points wide, so the badge could hold
 * a figure and a word and nothing else, and every state *without* a figure had to render
 * as nothing at all. On a friend beta, where five shared rankings is a high bar, that is
 * almost every profile. The founder's report was simply that Match is missing.
 *
 * Under the handle it has a line's width, so it can say `87% Match` when there is a
 * number and say why when there is not (`tasteMatchState`). The bio's move to full width
 * is what makes the room: this is the third line of a two-line column that used to hold
 * four things.
 *
 * Absent entirely on the reader's own profile: a 100% match with your own catalogue is a
 * tautology.
 *
 * **Stats above the buttons**, which is the swap the founder asked for. Identity flows
 * into the numbers that describe it without a row of controls interrupting, and Share
 * and Awards sit next to the goals and the collection below them — the content they
 * actually lead to — rather than between a face and its counts.
 *
 * **Four stats, not five.** The own profile had Followers, Following, Ranked, Watched
 * and Watchlist crammed into one row, at which width a three-digit number wraps. These
 * four are the ones that describe *this account as a collection*. Watched and Watchlist
 * are the reader's own working state and live in Collection, where they can be acted on.
 */
export function ProfileIdentity({
  name,
  username,
  bio,
  avatarUri,
  stats,
  statsFallback,
  controls,
  badge,
  match,
  socialLinks,
  onPressFollowers,
  onPressFollowing,
  onPressMovies,
  onPressSeasons,
  card = false,
  coverOverlap,
  flat = false,
  avatarMeet = 0,
  aside,
  visitor = false,
}: ProfileIdentityProps) {
  const styles = useStyles();
  const theme = useTheme();
  const { width: windowWidth, fontScale: windowScale } = useWindowDimensions();
  /** The visitor header's measurements: the photo's column, and the handle and Match off-screen. */
  const [measured, setMeasured] = useState<{ column?: number; handle?: number; match?: number }>(
    {},
  );
  const measure = (key: 'column' | 'handle' | 'match') => (event: LayoutChangeEvent) => {
    const width = event.nativeEvent.layout.width;
    setMeasured((prev) => (prev[key] === width ? prev : { ...prev, [key]: width }));
  };
  if (flat && visitor) {
    const portrait = profilePortrait(windowWidth, windowScale);
    const { linksBeside, matchBelow } = visitorIdentityLayout({
      columnWidth: measured.column,
      handleWidth: measured.handle,
      matchWidth: match ? measured.match : undefined,
      linkCount: configuredSocialLinks(socialLinks).length,
    });
    return (
      <View style={styles.flat} testID="profile-identity">
        {/* The handle and Match at their natural widths, off-screen and silent, so the
            decision above reads what is drawn — at this font scale, in this face — rather
            than a guess from character counts. */}
        <View
          style={styles.measure}
          pointerEvents="none"
          accessibilityElementsHidden
          aria-hidden
          importantForAccessibility="no-hide-descendants"
          testID="profile-identity-measure"
        >
          <View
            style={styles.measureItem}
            onLayout={measure('handle')}
            testID="profile-measure-handle"
          >
            <Text variant="callout" tone="secondary">
              @{username}
            </Text>
          </View>
          {match ? (
            <View
              style={styles.measureItem}
              onLayout={measure('match')}
              testID="profile-measure-match"
            >
              {/* A copy to measure, not a second Match control: nothing in it can take
                  a press or keyboard focus (`measuring-copy.ts`). */}
              <MeasuringCopy.Provider value>{match}</MeasuringCopy.Provider>
            </View>
          ) : null}
        </View>
        <View
          style={[styles.flatTop, { marginTop: -avatarMeet }]}
          testID="profile-identity-row"
        >
          <View
            style={[styles.copy, { paddingTop: avatarMeet + theme.space[3] }]}
            onLayout={measure('column')}
            testID="profile-identity-column"
          >
            {/* Wraps rather than shrinks: a long or enlarged name takes more lines. */}
            <Text
              variant="title1"
              tone="action"
              style={{ fontFamily: 'PlayfairDisplay_700Bold', lineHeight: 38 }}
              testID="profile-name"
            >
              {name}
            </Text>
            <View style={styles.handleRow} testID="profile-handle-row">
              {/* Wraps when it has to, rather than being cut: a handle is how somebody is
                  found, and an ellipsis in the middle of one names nobody. */}
              <Text variant="callout" tone="secondary" style={styles.handle}>
                @{username}
              </Text>
              {linksBeside ? (
                <SocialLinkRow links={socialLinks} style={styles.socialBeside} inlineTargets />
              ) : null}
            </View>
            {matchBelow ? null : match}
          </View>
          <View style={[styles.avatar, { marginTop: portrait.marginTop }]}>
            <View style={styles.avatarRing} testID="profile-avatar-ring">
              <Avatar size={portrait.size} uri={avatarUri} name={name} />
            </View>
            {badge}
          </View>
        </View>
        {matchBelow ? (
          <View style={styles.matchBelow} testID="profile-match-below">
            {match}
          </View>
        ) : null}
        {/* Every link, once, in canonical order, on a row of its own after Match and before
            the bio — and no row at all when there are none (`SocialLinkRow` returns null). */}
        {linksBeside ? null : (
          <SocialLinkRow links={socialLinks} style={styles.visitorSocial} />
        )}
        {bio ? (
          <Text variant="body" style={styles.flatBio} testID="profile-bio">
            {bio}
          </Text>
        ) : null}
        {statsFallback || stats ? <View style={styles.rule} testID="profile-rule" /> : null}
        {statsFallback ? (
          statsFallback
        ) : stats ? (
          <StatRow
            bare
            centered
            stats={[
              {
                label: 'Movies',
                value: stats.movies,
                onPress: onPressMovies,
                hint: 'Opens the list',
              },
              {
                label: 'TV Shows',
                value: stats.seasons,
                onPress: onPressSeasons,
                hint: 'Opens the list',
              },
              {
                label: 'Following',
                value: stats.following,
                onPress: onPressFollowing,
                hint: 'Opens the list',
              },
              {
                label: 'Followers',
                value: stats.followers,
                onPress: onPressFollowers,
                hint: 'Opens the list',
              },
            ]}
          />
        ) : null}
        {controls ? (
          <>
            {statsFallback || stats ? <View style={styles.rule} testID="profile-rule" /> : null}
            <View style={styles.flatControls}>{controls}</View>
          </>
        ) : null}
      </View>
    );
  }
  if (flat) {
    const portrait = profilePortrait(windowWidth, windowScale);
    return (
      <View style={styles.flat} testID="profile-identity">
        <View
          style={[styles.flatTop, { marginTop: -avatarMeet }]}
          testID="profile-identity-row"
        >
          <View style={[styles.copy, { paddingTop: avatarMeet + theme.space[3] }]}>
            {/* Wraps rather than shrinks: a long or enlarged name takes more lines. */}
            <Text variant="title1" tone="action" style={{fontFamily:'PlayfairDisplay_700Bold',lineHeight:38}} testID="profile-name" >
              {name}
            </Text>
            <Text variant="callout" tone="secondary" numberOfLines={1}>
              @{username}
            </Text>
            {match}
            {/* Somebody else's relationship (Follow, Requested, Following) stays in the
                identity row, under the name and beside the photo (BI3). */}
            {aside ? <View style={styles.asideUnder}>{aside}</View> : null}
          </View>
          <View style={[styles.avatar, { marginTop: portrait.marginTop }]}>
            <View style={styles.avatarRing} testID="profile-avatar-ring">
              <Avatar size={portrait.size} uri={avatarUri} name={name} />
            </View>
            {badge}
          </View>
        </View>
        {bio ? (
          <Text variant="body" style={styles.flatBio} testID="profile-bio">
            {bio}
          </Text>
        ) : null}
        <SocialLinkRow links={socialLinks} style={styles.flatSocial} />
        {statsFallback || stats ? <View style={styles.rule} testID="profile-rule" /> : null}
        {statsFallback ? (
          statsFallback
        ) : stats ? (
          <StatRow
            bare
            centered
            stats={[
              {
                label: 'Movies',
                value: stats.movies,
                onPress: onPressMovies,
                hint: 'Opens the list',
              },
              {
                label: 'TV Shows',
                value: stats.seasons,
                onPress: onPressSeasons,
                hint: 'Opens the list',
              },
              {
                label: 'Following',
                value: stats.following,
                onPress: onPressFollowing,
                hint: 'Opens the list',
              },
              {
                label: 'Followers',
                value: stats.followers,
                onPress: onPressFollowers,
                hint: 'Opens the list',
              },
            ]}
          />
        ) : null}
        {controls ? (
          <>
            {statsFallback || stats ? <View style={styles.rule} testID="profile-rule" /> : null}
            <View style={styles.flatControls}>{controls}</View>
          </>
        ) : null}
      </View>
    );
  }
  // Honey: one or two links ride beside the name at ordinary text on a 390pt+ phone with a
  // modest name and handle; longer, narrower, larger or busier keeps the row below the bio.
  const width = windowWidth;
  const fontScale = windowScale;
  const linkCount = configuredSocialLinks(socialLinks).length;
  /**
   * **Name under the photo only when a word of it cannot fit beside it** (L3l, new layout).
   * The column is what the photo leaves of the row (and of the card, when it is one); at
   * 320pt and 1.6x "Alexandria" broke mid-word there. Regular widths keep the row.
   */
  const nameColumn =
    width -
    2 * theme.layout.gutter -
    (card ? 2 * theme.layout.gutter : 0) -
    theme.layout.avatar.lg -
    theme.space[4];
  const stacked =
    HONEY && !longestWordFits(name, nameColumn, drawnSize(theme.typography.title2, fontScale));
  const linksBeside =
    HONEY &&
    !stacked &&
    linkCount > 0 &&
    linkCount <= 2 &&
    width >= 390 &&
    fontScale < 1.15 &&
    name.length <= BESIDE_NAME_MAX &&
    username.length <= BESIDE_HANDLE_MAX;
  return (
    <View
      style={[
        styles.block,
        card && styles.card,
        card && coverOverlap ? { marginTop: -coverOverlap } : null,
      ]}
      testID={card ? 'profile-card' : undefined}
    >
      <View
        style={[styles.identity, stacked && styles.identityStacked]}
        testID="profile-identity-row"
      >
        {/* The photo and whatever belongs to the photo. A column rather than the avatar
            alone, so the badge under it is centred on the picture and not on the row. */}
        <View style={styles.avatar}>
          <Avatar size="lg" uri={avatarUri} name={name} />
          {badge}
        </View>

        <View style={styles.copy}>
          {/* New layout: a long name, or a name at large text, takes a second line
              rather than an ellipsis (§65 QA); the links then sit under the bio. */}
          <Text variant="title2" numberOfLines={HONEY ? 2 : 1} testID="profile-name">
            {name}
          </Text>
          <Text variant="footnote" tone="secondary" numberOfLines={1}>
            @{username}
          </Text>
          {/* Directly under the handle and nowhere else. Absent entirely on the reader's
              own profile and while the answer is still in flight, rather than holding a
              line open for something that may never arrive. */}
          {match}
        </View>
        {linksBeside ? (
          <SocialLinkRow links={socialLinks} style={styles.socialBeside} inlineTargets />
        ) : null}
      </View>

      {/* Full width, under the header. Absent entirely rather than an empty line: a
          blank row still moves everything below it, and a profile with no bio should
          look like a profile with no bio rather than one with a gap. */}
      {bio ? (
        <View style={styles.bio}>
          <Text variant="callout" tone="secondary" numberOfLines={2}>
            {bio}
          </Text>
        </View>
      ) : null}

      {/**
       * **Under the bio** (founder, 2026-09-25), where it was above it since 2026-09-16.
       *
       * The order the page reads in is who this is, what they say about themselves, then
       * where else to find them — the links are a footnote to the identity rather than
       * part of it. Full width at the page gutter either way, so nothing about the row
       * itself changes; only what it follows.
       *
       * It keeps its own slot when there is no bio rather than moving up into the
       * identity block: `SocialLinkRow` renders nothing at all when there are no links,
       * so a profile with neither has no gap to show, and one with links but no bio gets
       * them exactly where the bio would have been.
       */}
      {linksBeside ? null : <SocialLinkRow links={socialLinks} style={styles.social} />}

      {statsFallback ? (
        statsFallback
      ) : stats ? (
        <StatRow
          centered={card}
          inCard={card}
          stats={[
            {
              label: 'Followers',
              value: stats.followers,
              onPress: onPressFollowers,
              hint: 'Opens the list',
            },
            {
              label: 'Following',
              value: stats.following,
              onPress: onPressFollowing,
              hint: 'Opens the list',
            },
            // Controls when the screen wires them (the external-beta polish): Top
            // Ranked below shows six, and these counts claim the rest. The tap opens
            // the full list, newest first.
            {
              label: 'Movies',
              value: stats.movies,
              onPress: onPressMovies,
              hint: 'Opens the list',
            },
            {
              label: 'TV Shows',
              value: stats.seasons,
              onPress: onPressSeasons,
              hint: 'Opens the list',
            },
          ]}
        />
      ) : null}

      {controls ? <View style={styles.controls}>{controls}</View> : null}
    </View>
  );
}

/** Honey: the longest name and handle (characters) that leave room for links beside them. */
const BESIDE_NAME_MAX = 9;
const BESIDE_HANDLE_MAX = 13;

const useStyles = createThemedStyles((theme) => ({
  flat: { paddingHorizontal: theme.layout.gutter, gap: theme.space[1] },
  // The photo's top edge rides onto the cover at the right; the name starts level with it at
  // the left, just under the cover (BI3).
  flatTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: theme.space[3],
  },
  // The page colour around the photo separates it from the art; the hairline is its edge.
  avatarRing: {
    padding: 3,
    borderRadius: theme.radius.full,
    backgroundColor: theme.surface.base,
  },
  asideUnder: { alignSelf: 'flex-start', paddingTop: theme.space[2] },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: theme.space[3],
    paddingTop: theme.space[3],
  },
  flatBio: { paddingTop: theme.space[2], color: theme.text.primary },
  flatSocial: {
    marginLeft: -(theme.layout.control.chipHeight - theme.layout.icon.sm) / 2,
    paddingTop: theme.space[1],
  },
  rule: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: theme.border.hairline,
    marginTop: theme.space[3],
    marginBottom: theme.space[1],
  },
  flatControls: { paddingTop: theme.space[1] },
  /**
   * The visitor header's measuring copies: out of the flow, invisible and untouchable.
   * Each item hugs its content, so its width is the natural width, bounded by the page.
   */
  measure: { position: 'absolute', left: 0, top: 0, opacity: 0, alignItems: 'flex-start' },
  measureItem: { alignSelf: 'flex-start' },
  // The handle and, when they fit, its icons: one line, the icons centred on the handle.
  handleRow: { flexDirection: 'row', alignItems: 'center', gap: HANDLE_TO_LINKS },
  handle: { flexShrink: 1 },
  // Match under the photo, at the page's full width, when the column was too narrow.
  matchBelow: { paddingTop: theme.space[1] },
  // The links' own row: the first glyph's drawn edge on the text edge, wrapping if it must.
  visitorSocial: {
    flexWrap: 'wrap',
    marginLeft: -(theme.layout.control.chipHeight - theme.layout.icon.sm) / 2,
    paddingTop: theme.space[1],
  },
  block: { gap: theme.space[1] },
  // The card's own inset is the gutter its rows already carry, so text sits 16pt inside
  // its edge; 16pt below the actions closes it.
  card: {
    marginHorizontal: theme.layout.gutter,
    marginTop: theme.space[3],
    paddingBottom: theme.space[4],
    backgroundColor: theme.surface.raised,
    borderRadius: theme.radius.card,
    borderWidth: StyleSheet.hairlineWidth * 2,
    borderColor: theme.border.hairline,
  },
  identity: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.space[4],
    paddingHorizontal: theme.layout.gutter,
    paddingTop: theme.space[4],
    paddingBottom: theme.space[3],
  },
  // Centred on the photo, not on the row, so a two-line badge under a 64pt avatar
  // stays under the 64pt avatar.
  avatar: { alignItems: 'center', gap: theme.space[1] },
  // The name gets the full width under the photo (L3l); the copy fills it.
  identityStacked: { flexDirection: 'column', alignItems: 'flex-start', gap: theme.space[3] },
  // Takes whatever the photo leaves, and wraps inside it rather than pushing the photo.
  copy: { flex: 1, gap: 2 },
  socialBeside: { flexShrink: 0 },
  // The gutter, less the space between a cell's edge and its glyph, so the first icon's
  // drawn edge lines up with the first letter of the bio rather than sitting inset.
  social: {
    paddingHorizontal: theme.layout.gutter,
    marginLeft: -(theme.layout.control.chipHeight - theme.layout.icon.sm) / 2,
    paddingBottom: theme.space[3],
  },
  bio: {
    paddingHorizontal: theme.layout.gutter,
    paddingBottom: theme.space[3],
  },
  controls: {
    paddingHorizontal: theme.layout.gutter,
    paddingTop: theme.space[3],
  },
}));
