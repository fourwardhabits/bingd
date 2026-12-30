import { Platform, Pressable, StyleSheet, View } from 'react-native';

import { fontFamily, theme, createThemedStyles } from '../tokens';
import { HONEY } from '../tokens/wine';
import { Text } from './Text';

export type CompactSwitchOption<T extends string> = {
  id: T;
  label: string;
  /**
   * A small Maroon dot beside the word, and what it means said after the label, e.g.
   * `new recommendations` makes "TV, new recommendations". Absent: no dot, and the option
   * reads and draws exactly as it always has (founder QA B6, 2026-11-15).
   */
  indicator?: string;
};

export type CompactSwitchProps<T extends string> = {
  /** What a screen reader calls the group, e.g. "Medium". */
  accessibilityLabel: string;
  options: readonly CompactSwitchOption<T>[];
  value: T;
  onChange: (next: T) => void;
};

/**
 * Two or three short choices in one quiet outline (founder revision brief, 2026-11-03).
 *
 * `Movies | TV` on For You and Collection, right of the page's dropdown (founder final
 * polish, 2026-11-04). Deliberately lighter than `SegmentedTabs` and the filled controls:
 * a hairline outline with 8pt corners (no pills), the chosen half on Parchment with
 * Maroon text, the other in secondary text, in Inter Medium at 14pt.
 *
 * **Maroon for the chosen word** (founder, nav cohesion sprint, 2026-11-06): the selected
 * state Collection's Watched | Watchlist control and the Leaderboard's categories use, so
 * one choice looks chosen the same way everywhere. Not the Feed mode toggle's solid
 * Maroon fill, which would make the switch louder than the logo beside it.
 *
 * **Each half is a 44pt press, and the 32pt outline is drawn behind them.** It used to be
 * the outline's own box, with `hitSlop` making up the height; but a press never answers
 * outside its parent's bounds, so the slop stopped at the outline and the real target was
 * 32pt (independent review, 2026-11-03). Now the halves are the full height and the
 * outline is a decoration inset inside them, so nothing depends on slop. Each half is
 * wider than 44pt by its word alone.
 *
 * **An option may carry a dot** (founder QA B6, 2026-11-15): For You puts one on the side
 * of Movies | TV that holds unread Sent to You rows while the other side is selected. It is
 * drawn in the fill's top-right padding, out of the flow, so a dot arriving or leaving never
 * moves the word or widens the half; it is the bell's Maroon at 6pt, quieter than a count.
 * The option's spoken label carries what it means, since a dot alone says nothing heard.
 */
export function CompactSwitch<T extends string>({
  accessibilityLabel,
  options,
  value,
  onChange,
}: CompactSwitchProps<T>) {
  const styles = useStyles();
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={accessibilityLabel} style={styles.group}>
      <View pointerEvents="none" style={styles.outline} />
      {options.map((option) => {
        const selected = option.id === value;
        return (
          <Pressable
            key={option.id}
            accessibilityRole="radio"
            accessibilityState={{ selected }}
            accessibilityLabel={
              option.indicator ? `${option.label}, ${option.indicator}` : option.label
            }
            onPress={() => {
              if (!selected) onChange(option.id);
            }}
            style={styles.option}
          >
            {({ pressed }) => (
              <View style={[styles.fill, selected && styles.selected, HONEY && (option.id === options[0]?.id ? {borderTopLeftRadius:9,borderBottomLeftRadius:9} : option.id === options[options.length-1]?.id ? {borderTopRightRadius:9,borderBottomRightRadius:9}:null), pressed && !selected && styles.pressed]}>
                <Text
                  variant="footnote"
                  tone={selected ? 'action' : 'secondary'}
                  numberOfLines={1}
                  style={HONEY && selected ? [styles.label, styles.selectedInk] : styles.label}
                >
                  {option.label}
                </Text>
                {option.indicator ? (
                  <View
                    testID={`compact-switch-indicator-${option.id}`}
                    style={HONEY && selected ? [styles.indicator, styles.selectedDot] : styles.indicator}
                    pointerEvents="none"
                    accessibilityElementsHidden
                    importantForAccessibility="no-hide-descendants"
                  />
                ) : null}
              </View>
            )}
          </Pressable>
        );
      })}
    </View>
  );
}

/** The outline's stroke, and the 2pt it keeps between itself and each half's fill. */
const STROKE = StyleSheet.hairlineWidth * 2;
const INNER = 2;
/** The fill's floor, and the press around it: 8 + 28 + 8 = 44 (Honey on Android: 10 + 28 + 10 = 48). */
const FILL = 28;
const TARGET = HONEY && Platform.OS === 'android' ? 48 : theme.layout.minTapTarget;
const PAD = (TARGET - FILL) / 2;
/** The unread dot, 6pt: it and its 2pt inset are the fill's 8pt side padding. */
const INDICATOR = 6;

const useStyles = createThemedStyles((theme) => ({
  group: {
    flexDirection: 'row',
    alignSelf: 'flex-start',
    paddingHorizontal: HONEY ? STROKE : STROKE + INNER,
    gap: HONEY ? 0 : INNER,
  },
  // Inset so it sits 2pt outside the fills, top and bottom, as the old box did; it
  // stretches with them at a large text size.
  outline: {
    position: 'absolute',
    top: PAD - INNER - STROKE,
    bottom: PAD - INNER - STROKE,
    left: 0,
    right: 0,
    borderRadius: HONEY?10:theme.radius.control,
    borderWidth: STROKE,
    borderColor: theme.border.hairline,
  },
  // A floor, not a fixed height: at a large system text size the fill grows past 28pt
  // and the press grows with it rather than clipping the word.
  // 44pt wide as well as tall: "TV" alone measures about 19pt, and its half was a 35pt
  // target until the floor applied both ways (final polish review, 2026-11-04).
  option: {
    minHeight: TARGET,
    minWidth: TARGET,
    paddingVertical: HONEY ? PAD-INNER : PAD,
    justifyContent: 'center',
  },
  fill: {
    minHeight: HONEY ? FILL+2*INNER : FILL,
    paddingHorizontal: theme.space[2],
    overflow: 'hidden',
    borderRadius: HONEY?0:theme.radius.control - INNER,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // Centred in its fill on Android too: Inter's font padding otherwise sets the word
  // about a point low in a 28pt fill (nav cohesion sprint, 2026-11-06). No effect on iOS.
  label: {
    fontFamily: fontFamily.sansMedium,
    fontSize: 14,
    lineHeight: 18,
    includeFontPadding: false,
    textAlignVertical: 'center',
  },
  // Honey: solid Honey fill, dark ink, and a dark dot so an indicator stays visible on it.
  selected: { backgroundColor: HONEY ? theme.semantic.action : theme.surface.sunken },
  selectedInk: { color: theme.semantic.actionText },
  selectedDot: { backgroundColor: theme.semantic.actionText },
  pressed: { opacity: 0.6 },
  // In the fill's 8pt side padding and above the word's cap height (about 9pt down a 28pt
  // fill), so it overlaps neither the word nor the outline: 2pt in from the fill's corner.
  indicator: {
    position: 'absolute',
    top: INNER,
    right: INNER,
    width: INDICATOR,
    height: INDICATOR,
    borderRadius: theme.radius.full,
    backgroundColor: theme.semantic.action,
  },
}));
