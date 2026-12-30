import { editorial } from '@/ui/tokens/color';
import { useState } from 'react';
import { useWindowDimensions, Pressable, StyleSheet, View } from 'react-native';

import { BUCKET_LABEL } from '@/features/collection/score';

import { bucket as BUCKET_FILL, fontFamily, theme, createThemedStyles, useTheme } from '../tokens';
import { HONEY } from '../tokens/wine';
import { Text } from './Text';

/**
 * Always in this order, best first — the bands are ordered, so the control that
 * chooses one has to be too (design-system.md §3).
 *
 * The `id`s are the chip's own camelCase space and are mapped to the stored
 * `loved` / `fine` / `not_for_me` at the write. The words come from
 * `BUCKET_LABEL` so that rewording the scale is one edit rather than three.
 */
export const BUCKETS = [
  // The rating colours themselves, which every palette shares: a rating means the same in
  // Light, Dark and Paper (§65.3), so this table can be built once.
  { id: 'loved', label: BUCKET_LABEL.loved, color: BUCKET_FILL.loved },
  { id: 'fine', label: BUCKET_LABEL.fine, color: BUCKET_FILL.fine },
  { id: 'notForMe', label: BUCKET_LABEL.not_for_me, color: BUCKET_FILL.notForMe },
] as const;

export type BucketId = (typeof BUCKETS)[number]['id'];

type BucketChipProps = {
  size: number;
  stacked: boolean;
  bucket: (typeof BUCKETS)[number];
  selected: boolean;
  onPress: () => void;
};

export type BucketChoicesProps = {
  /** The chosen bucket, or `null` for a question not yet answered. */
  selected: BucketId | null;
  onSelect: (bucket: BucketId) => void;
  /**
   * The question the three choices answer, for a screen reader. A surface that no
   * longer draws it (the log sheet, since Option A) still names the group with it.
   */
  accessibilityLabel?: string;
  testID?: string;
};

export type ChipProps = {
  label: string;
  selected?: boolean;
  /** Omit for a chip that is a label rather than a control — the genre pills on
   *  the title page are metadata, and a button that does nothing when tapped is
   *  worse than plain text. */
  onPress?: () => void;
};

export function Chip({ label, selected = false, onPress }: ChipProps) {
  const styles = useStyles();
  const content = (
    <Text variant="callout" tone={selected ? 'primary' : 'secondary'}>
      {label}
    </Text>
  );

  if (!onPress) {
    return <View style={styles.chip}>{content}</View>;
  }

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={[styles.chip, selected && styles.chipSelected]}
      hitSlop={theme.space[2]}
    >
      {content}
    </Pressable>
  );
}

/**
 * Selection is signalled by fill, checkmark, and border simultaneously, so
 * colour is never the only carrier of meaning.
 *
 * Choosing a bucket never starts comparisons on its own — that is a separate
 * deliberate action (PRD §11).
 */
function BucketChip({ size, stacked, bucket, selected, onPress }: BucketChipProps) {
  const theme = useTheme();
  const styles = useStyles();
  if (HONEY) {
    const fill = bucket.id === "loved" ? theme.semantic.action : bucket.id === "fine" ? editorial.fineFill : editorial.dislikedFill;
    const ground = theme.text.primary;
    return (
      <Pressable
        accessibilityRole="radio"
        accessibilityState={{ selected }}
        accessibilityLabel={bucket.label}
        onPress={onPress}
        style={({ pressed }) => [
          styles.tile, stacked && {flex:0, minHeight:52},
          {
            backgroundColor: fill,
            borderColor: selected ? ground : fill,
          },
          pressed && styles.tilePressed,
        ]}
        testID={`bucket-tile-${bucket.id}`}
      >
        {selected ? (
          <Text
            variant="footnote"
            style={{ color: theme.bucketInk.loved }}
            accessibilityElementsHidden
            importantForAccessibility="no"
          >
            ✓
          </Text>
        ) : null}
        <Text
          variant="headline"
          numberOfLines={1}
          style={[styles.tileLabel, {fontSize:size}, {color:bucket.id==='fine'?editorial.fineInk:bucket.id==='loved'?theme.bucketInk.loved:editorial.dislikedInk}]}
          testID={`bucket-label-${bucket.id}`}
        >
          {bucket.label}
        </Text>
      </Pressable>
    );
  }
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      accessibilityLabel={bucket.label}
      onPress={onPress}
      style={styles.container}
      hitSlop={theme.space[2]}
    >
      <View
        style={[
          styles.circle,
          // Unchosen, the circle holds a faint wash of its own colour (post-QA sprint 2,
          // 2026-11-05), so the three read as three meanings before one is picked
          // rather than as three empty rings. Chosen, it fills, as it always did.
          {
            // Honey: Loved's Maroon ring all but vanishes on Wine, so it is cream in both states.
            // Loved's Maroon disappears on a dark page; cream rings it there (§65.3).
            borderColor:
              HONEY && theme.scheme === 'dark' && bucket.id === 'loved'
                ? theme.text.primary
                : bucket.color,
            backgroundColor: tintOf(bucket.color),
          },
          selected && { backgroundColor: bucket.color },
        ]}
        testID={`bucket-circle-${bucket.id}`}
      >
        {selected ? (
          <Text
            variant="headline"
            tone={bucket.id === 'loved' ? 'inverse' : 'onFill'}
            style={{ color: theme.bucketInk[bucket.id] }}
            accessibilityElementsHidden
          >
            ✓
          </Text>
        ) : null}
      </View>
      <Text variant="callout" style={styles.label} testID={`bucket-label-${bucket.id}`}>
        {bucket.label}
      </Text>
    </Pressable>
  );
}

/**
 * The three-choice scale, laid out — one component, so there is one answer to
 * "what does *How was it?* look like".
 *
 * It exists because there were two. `LogSheet` held the row privately, as a
 * `flexDirection: 'row'` wrapper in its own stylesheet; the onboarding sheet
 * mapped `BUCKETS` into a container that had a gap and nothing else. `BucketChip`
 * is written for a row — `flex: 1` is how three chips take equal columns — and in
 * a column parent of automatic height that same `flex: 1` resolves each chip to
 * zero, so the circles collapsed onto one another and the labels landed on top of
 * the circles below them. That is the founder's screenshot, and no amount of care
 * inside `BucketChip` could have prevented it: the mistake was in the parent that
 * both callers had to remember to write.
 *
 * So the parent is no longer something a caller writes. The row is the component,
 * the chip is its unit, and a third surface asking the same question gets the same
 * layout by construction rather than by copying.
 *
 * The gutter is deliberately *not* here — this sits inside sheets that pad their
 * own content block, and padding it twice is what makes a three-column row too
 * narrow to hold the longest label on a small phone.
 */
export function BucketChoices({
  selected,
  onSelect,
  accessibilityLabel,
  testID,
}: BucketChoicesProps) {
  const styles = useStyles();
  const {width, fontScale} = useWindowDimensions();
  const [measured, setMeasured] = useState(0);
  const available = measured || width-2*theme.layout.gutter;
  // Reserve the same width for the longest label across all three choices.
  const fit = Math.floor(((available-2*theme.space[3])/3-10)/(6.35*Math.max(1,fontScale)));
  const stacked = HONEY && fit < 13;
  const size = stacked ? 16 : Math.min(17,Math.max(13,fit));
  return (
    <View
      onLayout={e=>setMeasured(e.nativeEvent.layout.width)}
      style={[styles.choices,stacked && {flexDirection:'column'}]}
      accessibilityRole="radiogroup"
      accessibilityLabel={accessibilityLabel}
      testID={testID}
    >
      {BUCKETS.map((bucket) => (
        <BucketChip
          key={bucket.id}
          size={size} stacked={stacked} bucket={bucket}
          selected={selected === bucket.id}
          onPress={() => onSelect(bucket.id)}
        />
      ))}
    </View>
  );
}

const CIRCLE = 44;

/** A bucket colour at about a tenth of its strength — the unchosen circle's wash. */
export function tintOf(hex: string): string | undefined {
  return /^#[0-9a-f]{6}$/i.test(hex) ? `${hex}1F` : undefined;
}

/** A palette hex at a two-digit alpha; anything else is left as it is. */
const alphaOf = (hex: string, alpha: string) => (/^#[0-9a-f]{6}$/i.test(hex) ? `${hex}${alpha}` : hex);

const useStyles = createThemedStyles((theme) => ({
  chip: {
    minHeight: theme.layout.control.chipHeight,
    borderRadius: theme.radius.control,
    borderColor: theme.border.hairline,
    borderWidth: StyleSheet.hairlineWidth * 2,
    backgroundColor: theme.surface.raised,
    paddingHorizontal: theme.space[3],
    justifyContent: 'center',
    alignItems: 'center',
  },
  chipSelected: { backgroundColor: theme.surface.sunken },
  container: {
    flex: 1,
    alignItems: 'center',
    gap: theme.space[2],
    minHeight: theme.layout.minTapTarget,
  },
  circle: {
    width: CIRCLE,
    height: CIRCLE,
    borderRadius: theme.radius.full,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // Inter Regular (founder, UI cohesion pass, 2026-11-06): the tinted circles carry the
  // choice, and the labels name it without competing with them.
  label: { textAlign: 'center', fontFamily: fontFamily.sans },
  /**
   * Three equal columns, always. The gap is the sheet's own rhythm rather than a
   * number chosen here, and at a 320pt width it still leaves each column 88pt —
   * room for the 44pt circle with the longest label wrapping beneath it rather
   * than colliding with its neighbour.
   */
  choices: { flexDirection: 'row', gap: theme.space[3] },
  tile: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    minHeight: 76,
    paddingVertical: theme.space[3],
    paddingHorizontal: 4,
    borderRadius: theme.radius.card,
    borderWidth: StyleSheet.hairlineWidth * 2,
  },
  tilePressed: { opacity: 0.75 },
  tileLabel: { textAlign: 'center', color: theme.text.primary },
}));
