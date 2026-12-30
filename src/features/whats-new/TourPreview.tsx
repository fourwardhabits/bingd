import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, View, useWindowDimensions } from 'react-native';

import { LeadTitle } from '@/features/recommendations/LeadTitle';
import { SEARCH_CATEGORIES } from '@/features/search/categories';
import {
  CARD_GAP,
  CARD_INSET,
  CategoryGraphicView,
  categoryGrid,
} from '@/features/search/CategoryCard';
import { AppHeader, Text } from '@/ui/components';
import {
  createThemedStyles,
  theme as staticTheme,
  useTheme,
} from '@/ui/tokens';
import { lineBox, STUDY_LINES } from '@/ui/tokens/typography';

// Drawn samples only. No account data, navigation, artwork requests or active controls.
export type TourPreviewStep = 'search' | 'group';

export function TourPreview({ step }: { step: TourPreviewStep }) {
  const styles = useStyles();
  return (
    <View
      style={styles.page}
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      testID={`tour-preview-${step}`}
    >
      <AppHeader right={step === 'group' ? <KindSwitch /> : undefined} />
      <View style={styles.content}>
        {step === 'search' ? <SearchPreview /> : <GroupPreview />}
      </View>
    </View>
  );
}

const inert = () => {};

function SearchPreview() {
  const theme = useTheme();
  const styles = useStyles();
  const { width } = useWindowDimensions();
  // The same two-up grid as Search, at the preview's width, with the drawn graphics only:
  // no artwork is requested for a preview.
  const { fontScale } = useWindowDimensions();
  // At the reader's text size, as Search itself sizes it, so a large text size stacks the
  // cards rather than breaking their names.
  const grid = categoryGrid(
    width,
    fontScale,
    PREVIEW_CATEGORIES.map((category) => category.title),
  );
  return (
    <>
      <View style={styles.field}>
        <Ionicons name="search" size={theme.layout.icon.md} color={theme.text.tertiary} />
        <Text variant="body" tone="tertiary" numberOfLines={1}>
          A film, a series, or @someone
        </Text>
      </View>
      <View style={styles.headingRow}>
        <Text variant="title3">Recent searches</Text>
        <Text variant="callout" style={styles.action}>
          Clear
        </Text>
      </View>
      <View style={styles.chips}>
        {['MAD', 'The Take', 'Marty Supreme'].map((word) => (
          <View key={word} style={styles.chip}>
            <Text variant="callout" numberOfLines={1}>
              {word}
            </Text>
          </View>
        ))}
      </View>
      <Text variant="title3" style={styles.heading}>
        Popular
      </Text>
      <View style={styles.chips} testID="tour-preview-popular">
        {['Hamlet', 'The Wild Robot', 'Sinners'].map((word) => (
          <View key={word} style={styles.outline}>
            <Text variant="subhead" numberOfLines={1} style={styles.outlineLabel}>
              {word}
            </Text>
          </View>
        ))}
      </View>
      <Text variant="title3" style={styles.heading}>
        Categories
      </Text>
      <View style={styles.cards} testID="tour-preview-categories">
        {PREVIEW_CATEGORIES.slice(0, grid.columns).map((category) => (
          <View
            key={category.id}
            style={[styles.card, { width: grid.card }]}
            testID={`tour-preview-${category.id}`}
          >
            <View style={[styles.still, grid.still]}>
              <CategoryGraphicView id={category.id} />
            </View>
            <Text variant="subhead" style={styles.cardTitle}>
              {category.title}
            </Text>
          </View>
        ))}
      </View>
    </>
  );
}

/** The first two of Search's own categories, by their real names. */
const PREVIEW_CATEGORIES = SEARCH_CATEGORIES.slice(0, 2);

function KindSwitch() {
  const styles = useStyles();
  return (
    <View style={styles.switch} testID="tour-preview-kind">
      <View style={[styles.switchOption, styles.switchOn]}>
        <Text variant="callout" style={styles.switchOnLabel}>
          Movies
        </Text>
      </View>
      <View style={styles.switchOption}>
        <Text variant="callout">TV</Text>
      </View>
    </View>
  );
}

const SHORTCUTS = ['Sent to You', 'Find for a Group'] as const;
const HEADING = 'Recommended';
/** Figtree 700's advance for these labels, held wide: measured 0.42 em, estimated 0.46. */
const SANS_EM = 0.46;

/**
 * Whether the two shortcuts fit side by side at this width and text size: each label, its
 * glyph, gap and padding in half the row (estimated wide, as the app's other reflow rules).
 * Otherwise they stack, each the row's full width, so *Find for a Group* is never cut.
 */
export function shortcutsFit(width: number, fontScale: number): boolean {
  const column = width - 2 * staticTheme.layout.gutter;
  const half = (column - staticTheme.space[3]) / 2;
  const size = staticTheme.typography.callout.fontSize * Math.max(fontScale, 1);
  const label = Math.max(...SHORTCUTS.map((text) => [...text].length)) * SANS_EM * size;
  return (
    label + staticTheme.layout.icon.sm + staticTheme.space[1] + 2 * staticTheme.space[2] <= half
  );
}

/**
 * *Recommended* in the heading's serif, in ems: measured 6.74 (188.6pt at 28 with the bundled
 * Playfair), held at 6.9. One word, so it cannot wrap; it can only break mid-word.
 */
const HEADING_EM = 6.9;

/**
 * The heading's own text-size ceiling at this width: as large as the reader's setting
 * allows while *Recommended* still fits the row whole, never below its ordinary size. The
 * preview is hidden from assistive technology; the card's copy carries the words.
 */
export function headingScaleCap(width: number): number {
  const column = width - 2 * staticTheme.layout.gutter;
  return Math.max(1, column / (HEADING_EM * staticTheme.typography.title1.fontSize));
}

function GroupPreview() {
  const theme = useTheme();
  const styles = useStyles();
  const { width, fontScale } = useWindowDimensions();
  const side = shortcutsFit(width, fontScale);
  return (
    <>
      <Text
        variant="title1"
        style={styles.heading}
        maxFontSizeMultiplier={headingScaleCap(width)}
        testID="tour-preview-heading"
      >
        {HEADING}
      </Text>
      <View
        style={[styles.buttons, !side && styles.buttonsStacked]}
        testID="tour-preview-shortcuts"
      >
        <View style={[styles.button, !side && styles.buttonStacked]}>
          <Text variant="callout" numberOfLines={side ? 1 : undefined}>
            {SHORTCUTS[0]}
          </Text>
        </View>
        {/* Where Group Picks lives, highlighted. Nobody is selected and nothing is sent. */}
        <View
          style={[styles.button, !side && styles.buttonStacked, styles.highlight]}
          testID="tour-preview-find-for-a-group"
        >
          <Ionicons
            name="people-outline"
            size={theme.layout.icon.sm}
            color={theme.semantic.action}
          />
          <Text
            variant="callout"
            style={[styles.action, styles.shortcutLabel]}
            numberOfLines={side ? 1 : undefined}
          >
            {SHORTCUTS[1]}
          </Text>
        </View>
      </View>
      {/* For You's own lead, in its own landscape proportions (D2): the 16:9 frame with the
          app's no-art treatment, then the reason and the title. A sample, so no artwork. */}
      <View style={styles.leadSample} testID="tour-preview-lead">
        <LeadTitle
          tile={{ id: 'tour-sample-lead', title: 'A film for tonight', posterUri: null }}
          reason="Because you loved a favourite"
          onPress={inert}
          onToggleSave={inert}
          onDismiss={inert}
        />
      </View>
    </>
  );
}

const useStyles = createThemedStyles((theme) => ({
  page: { flex: 1, backgroundColor: theme.surface.base },
  content: {
    paddingHorizontal: theme.layout.gutter,
    paddingTop: theme.space[4],
    gap: theme.space[3],
  },
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.space[2],
    minHeight: 48,
    paddingHorizontal: theme.space[3],
    borderRadius: 14,
    backgroundColor: theme.surface.raised,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.border.hairline,
  },
  headingRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  heading: { paddingTop: theme.space[1] },
  action: { color: theme.semantic.action, fontFamily: theme.typography.headline.fontFamily },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.space[2] },
  chip: {
    paddingHorizontal: 14,
    minHeight: theme.layout.minTapTarget,
    justifyContent: 'center',
    borderRadius: theme.radius.full,
    backgroundColor: theme.surface.sunken,
  },
  // Search's Popular chips and category cards, as Search draws them (site v9).
  outline: {
    paddingHorizontal: 14,
    minHeight: theme.layout.minTapTarget,
    justifyContent: 'center',
    borderRadius: theme.radius.full,
    borderWidth: 1,
    borderColor: theme.semantic.action,
  },
  outlineLabel: {
    fontFamily: theme.typography.headline.fontFamily,
    lineHeight: lineBox(STUDY_LINES.chip),
    color: theme.semantic.action,
  },
  cards: { flexDirection: 'row', gap: CARD_GAP },
  card: {
    padding: CARD_INSET,
    paddingBottom: CARD_INSET + 2,
    gap: CARD_INSET,
    borderRadius: 10,
    backgroundColor: theme.surface.sunken,
  },
  still: { borderRadius: 6, overflow: 'hidden' },
  cardTitle: {
    fontFamily: theme.typography.headline.fontFamily,
    lineHeight: lineBox(STUDY_LINES.cardTitle),
  },
  switch: {
    flexDirection: 'row',
    padding: 2,
    borderRadius: theme.radius.control,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.border.hairline,
  },
  switchOption: {
    paddingHorizontal: theme.space[3],
    minHeight: 32,
    justifyContent: 'center',
    borderRadius: theme.radius.control - 2,
  },
  switchOn: { backgroundColor: theme.semantic.action },
  switchOnLabel: { color: theme.semantic.actionText },
  buttons: { flexDirection: 'row', gap: theme.space[3] },
  buttonsStacked: { flexDirection: 'column', gap: theme.space[2] },
  buttonStacked: { flex: 0, paddingVertical: theme.space[2] },
  shortcutLabel: { flexShrink: 1, textAlign: 'center' },
  // LeadTitle keeps the page's gutter itself.
  leadSample: { marginHorizontal: -theme.layout.gutter },
  button: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: theme.space[1],
    minHeight: theme.layout.minTapTarget + theme.space[1],
    paddingHorizontal: theme.space[2],
    borderRadius: theme.radius.card,
    backgroundColor: theme.surface.raised,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.border.hairline,
  },
  highlight: { borderWidth: 2, borderColor: theme.semantic.action },
}));
