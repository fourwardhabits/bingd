import { Pressable, StyleSheet, View } from 'react-native';

import { theme, useTheme } from '../tokens';
import { HONEY } from '../tokens/wine';
import { Text } from './Text';

export type SectionHeaderProps = {
  title: string;
  pageTitle?: boolean;
  actionLabel?: string;
  /**
   * What a screen reader calls the action, when the visible label alone is ambiguous.
   * Two "See all"s on one page are two controls nobody can tell apart by ear.
   */
  actionAccessibilityLabel?: string;
  onPressAction?: () => void;
  /**
   * Print the title exactly as given instead of upper-casing it.
   *
   * **One caller, and it is a brand exception the founder made deliberately**: the
   * profile's awards shelf reads `bingd AWARDS`, because the product's name is
   * lower-case and `BINGD AWARDS` spells it wrong. Everything else on every surface
   * stays upper-cased, which is what makes this an exception rather than a second style.
   * (Plain text writes the name without the wordmark's period, founder 2026-09-13.)
   *
   * The spoken name is `title` either way — uppercasing was always a style and never a
   * spelling, which is why `accessibilityLabel` has never been derived from it.
   */
  exactCase?: boolean;
  /**
   * **Which heading this is** (heading system, docs/design/heading-system.md).
   *
   * `large` is a **section heading** (`sectionHeading`, 13pt): a section of a content page —
   * the Feed, both profiles (the same sections on yours and on somebody else's are the same
   * heading), the title page in both layouts, the person page, Settings' index, My lists,
   * Watch history. `standard`, the default, is a **group label** (`groupLabel`, 12pt): a
   * group inside a sheet, a settings sub-screen or a dense list such as Search's results
   * and Notifications' days.
   *
   * Named for size because it predates the roles, and kept so the shelves that pass it
   * through (`PosterShelf`'s `headingSize`) did not have to change with them.
   */
  size?: SectionHeaderSize;
  /**
   * The most this heading grows with the reader's text size, as a multiple of its token
   * (`maxFontSizeMultiplier`). Absent (the default) it scales without a ceiling, as every
   * heading always has.
   *
   * **One caller: the Feed tab's headings** (`FeedHeading`), which share a row with a
   * fixed-width control and stop at the display ceiling instead (header consistency,
   * 2026-11-22). It replaced `fit`, which shrank LEADERBOARD and DISCOVER PEOPLE onto one
   * line by however much each needed and left TRENDING NOW alone — three headings in one
   * slot drawn at three sizes. A ceiling is the same size for every word, so nothing in
   * the row is shrunk and nothing is drawn smaller than its neighbour.
   */
  maxScale?: number;
  /**
   * Let the action drop under the heading when the two do not fit on one line, rather than
   * running off the screen: the Cinematic title page's sections at a large text size, whose
   * Trailers action is the reader's one way to ask for previews (title-page sprint,
   * 2026-11-06). Where both fit, nothing moves.
   */
  wrap?: boolean;
  /**
   * The heading's own line height rather than a 44pt row, so the content under it starts
   * about 8pt below the words rather than 14pt plus whatever the content adds: the
   * Cinematic title page, where the gap under ABOUT read as too large on the phone (final
   * title refinement, 2026-11-06).
   *
   * **An action keeps a 46pt target, over plain views only.** Its slop reaches 20pt up and
   * 8pt down from its 18pt line, and the row is raised above the body that follows
   * (`zIndex`), so React picks the action anywhere in that box. The caller owes it that
   * space as *non-scrolling* view: at least `TIGHT_SLOP.top` of its own seam above the
   * heading, and `TIGHT_SLOP.bottom` of padding before any scroll view below. Android's
   * native dispatch ignores slop, and a horizontal rail still coasting from a fling
   * intercepts any touch inside its own bounds (independent review 2), so the slop must
   * never sit over one.
   */
  tight?: boolean;
  /**
   * **The section rhythm, from `theme.layout.section`** (FU1113-B). `true` puts
   * `section.above` over the heading and `section.headingToControls` under it; an object
   * picks which of the token's steps to apply. Absent (the default) adds nothing, so every
   * existing header is unchanged.
   */
  spacing?: boolean | { above?: SectionSpacingStep; below?: SectionSpacingStep };
  /**
   * **An editorial heading** (§68 A2, new layout only): sentence-case DM Serif Display at
   * 22/28 in the page's primary ink — *Trending now*, *Recent activity* — the heading the
   * Wine & Honey study draws over content. Actions, dates and scores stay Inter. The
   * minimal layout keeps its uppercase label whatever this says.
   */
  editorial?: boolean;
  /**
   * The editorial heading's size: the Feed's 22/25.3 (`title2`), or Search's 21/23.1
   * (`title3`, §68 site v9). New layout only.
   */
  editorialSize?: 'feed' | 'search';
  /**
   * **A fine rule after an editorial heading** (§68 site v9), filling what the row leaves
   * between the title and its action or the row's end, and vanishing where it does not fit.
   */
  rule?: boolean;
};

/** A step of `theme.layout.section`, by name. */
export type SectionSpacingStep = keyof typeof theme.layout.section;

/** The margins a `spacing` value resolves to — exported so a hand-built heading can match. */
export const sectionSpacing = (spacing: SectionHeaderProps['spacing']) => {
  if (!spacing) return null;
  const { above, below } =
    spacing === true
      ? { above: 'above' as const, below: 'headingToControls' as const }
      : spacing;
  return {
    marginTop: above ? theme.layout.section[above] : 0,
    marginBottom: below ? theme.layout.section[below] : 0,
  };
};

export type SectionHeaderSize = 'standard' | 'large';

/**
 * The one way a screen names a section or a group (design-system.md §8,
 * heading-system.md).
 *
 * Maroon rather than tertiary grey. A header at 12pt, medium weight and 5.2:1
 * is small, faint and light all at once, and the three together read as a
 * disclaimer under the content instead of a label over it. Maroon is 8.2:1 on
 * Paper and is already the app's structural colour.
 *
 * The gutter padding lives here and not at the call site, which is why
 * screens must not hand-roll a header: Profile did, omitted the padding on one
 * of its two, and shipped a heading flush to the screen edge.
 *
 * **Spacing under it** (heading-system.md §4): the first item it names starts
 * `section.headingToContent` (12) under its line, a sentence that explains it
 * `section.headingToText` (8). The default 44pt row already leaves 13 under an 18pt line, so
 * content follows it directly; a `tight` heading leaves it to the caller.
 */
export function SectionHeader({
  title,
  actionLabel,
  actionAccessibilityLabel,
  onPressAction,
  exactCase = false,
  size = 'standard',
  maxScale,
  wrap = false,
  tight = false,
  spacing,
  pageTitle = false,
  editorial = false,
  editorialSize = 'feed',
  rule = false,
}: SectionHeaderProps) {
  const serif = HONEY && (editorial || pageTitle);
  return (
    <View
      style={[styles.row, wrap && styles.wrap, tight && styles.tight, sectionSpacing(spacing)]}
      accessibilityRole="header"
      // Uppercasing is a style, not a spelling. Without this a screen reader
      // spells out "T O P  R A N K E D".
      accessibilityLabel={title}
    >
      <Text
        variant={
          serif
            ? editorialSize === 'search'
              ? 'title3'
              : 'title2'
            : size === 'large'
              ? 'sectionHeading'
              : 'groupLabel'
        }
        heading={serif ? (pageTitle ? 'page' : 'section') : undefined}
        tone={serif ? 'primary' : 'action'}
        // The token itself uppercases, so printing the title as given is not enough: the
        // style has to be undone as well, or the exception quietly does nothing.
        // Only when asked: an explicit `undefined` would override the token's own ceiling.
        {...(maxScale !== undefined ? { maxFontSizeMultiplier: maxScale } : null)}
        // An editorial heading wraps rather than shrinks (§68 A2: never shrink to fit).
        style={
          serif
            ? [styles.exactCase, styles.editorial]
            : exactCase
              ? styles.exactCase
              : undefined
        }
      >
        {exactCase || serif ? title : title.toUpperCase()}
      </Text>
      {serif && rule ? <HeadingRule /> : null}
      {actionLabel && onPressAction ? (
        // The row is already 44pt tall; the control fills that height rather than
        // hugging one line of footnote, and the slop covers its narrow width. Nothing
        // visible changes — the label sits where it sat (design-system.md §10).
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={actionAccessibilityLabel}
          onPress={onPressAction}
          hitSlop={tight ? TIGHT_SLOP : theme.space[2]}
          // An editorial heading with no rule keeps 12pt from its action, so at large text
          // it wraps before it reaches the label (U4 review: "Recent activity" ended 1.6pt
          // from "See all" at 320 with 1.6x text). A drawn rule already brings its own 12pt.
          style={[tight ? undefined : styles.action, serif && !rule && !wrap && styles.actionApart]}
        >
          <Text variant="footnote" tone="action">
            {actionLabel}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/** The fine rule, in whatever surface the heading sits on (the page or the Wine shelf). */
function HeadingRule() {
  const live = useTheme();
  return (
    <View
      style={[styles.rule, { backgroundColor: live.border.strong }]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      testID="section-rule"
    />
  );
}

/**
 * A footnote line is 18pt; 20pt above and 8pt below it make a 46pt target that lies over the
 * section's own seam and the body's top padding, never over a rail (see `tight`).
 */
export const TIGHT_SLOP = {
  top: theme.space[5],
  bottom: theme.space[2],
  left: theme.space[2],
  right: theme.space[2],
} as const;

const styles = StyleSheet.create({
  tight: { minHeight: 0, zIndex: 1 },
  wrap: { flexWrap: 'wrap', columnGap: theme.space[3] },
  row: {
    minHeight: theme.layout.minTapTarget,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: theme.layout.gutter,
  },
  action: { minHeight: theme.layout.minTapTarget, justifyContent: 'center' },
  actionApart: { marginLeft: theme.space[3] },
  exactCase: { textTransform: 'none' },
  editorial: { flexShrink: 1 },
  rule: {
    flex: 1,
    minWidth: 0,
    height: StyleSheet.hairlineWidth * 2,
    marginLeft: theme.space[3],
  },
});
