import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { useState } from 'react';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';

import { Text } from '@/ui/components';
import { createThemedStyles, theme as staticTheme } from '@/ui/tokens';
import { categoryGraphic } from '@/ui/tokens/category-art';
import { lineBox, STUDY_LINES } from '@/ui/tokens/typography';

/**
 * **Search's category cards and Popular chips** (§68, Suraj's U4 review, site v9; new layout
 * only), shared by Search and the tour's preview of it.
 */

/** Site v9 at 390: two columns 10 apart; a card's 8 inset around a 158 × 94 still. */
export const CARD_GAP = 10;
export const CARD_INSET = 8;
const STILL_RATIO = 94 / 158;

/**
 * The grid for a width: two columns, each card's still keeping the study's landscape shape.
 * One column only when a title's longest word would not fit the card at the reader's text
 * size; otherwise titles wrap inside their card.
 */
export function categoryGrid(width: number, fontScale: number, titles: readonly string[]) {
  const gutter = staticTheme.layout.gutter;
  const columnsFor = (columns: number) => {
    const card = (width - 2 * gutter - (columns - 1) * CARD_GAP) / columns;
    const still = card - 2 * CARD_INSET;
    return { columns, card, still: { width: still, height: still * STILL_RATIO } };
  };
  const two = columnsFor(2);
  // Figtree 700 runs about 0.6 em a character at its widest; held on the wide side.
  const longest = Math.max(
    ...titles.flatMap((title) => title.split(/\s+/).map((word) => word.length)),
  );
  const fits = longest * 0.6 * 14 * Math.max(1, fontScale) <= two.still.width;
  return fits ? two : columnsFor(1);
}

export function CategoryCard({
  id,
  title,
  hint,
  art,
  width,
  still,
  onPress,
}: {
  id: string;
  title: string;
  hint: string;
  art: string | undefined;
  width: number;
  still: { width: number; height: number };
  onPress: () => void;
}) {
  const styles = useStyles();
  // A still that fails to load is dropped for this card, by its address, so the graphic is
  // all that is left; a new address (a later read) gets its own try.
  const [failed, setFailed] = useState<string | null>(null);
  const shown = art && art !== failed ? art : null;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      // The description lives here and on the shelf itself, not on the card (site v9).
      accessibilityHint={hint}
      onPress={onPress}
      style={({ pressed }) => [styles.card, { width }, pressed && styles.pressed]}
      testID={`search-category-${id}`}
    >
      <View style={[styles.still, still]} testID={`search-category-art-${id}`}>
        {/* The graphic is always drawn underneath: there is no empty box while a still
            loads, and a still that fails to load leaves the graphic. */}
        <CategoryGraphicView id={id} />
        {shown ? (
          <Image
            source={{ uri: shown }}
            recyclingKey={`${id}#${shown}`}
            contentFit="cover"
            transition={160}
            style={StyleSheet.absoluteFill}
            accessibilityIgnoresInvertColors
            onError={() => setFailed(shown)}
            testID={`search-category-still-${id}`}
          />
        ) : null}
      </View>
      <Text variant="subhead" style={styles.title}>
        {title}
      </Text>
    </Pressable>
  );
}

/** The drawn fallback: a sky, a low sun, two hills and the category's glyph. */
export function CategoryGraphicView({ id }: { id: string }) {
  const graphic = categoryGraphic(id);
  return (
    <View
      style={[
        StyleSheet.absoluteFill,
        graphicStyles.ground,
        {
          experimental_backgroundImage: `linear-gradient(to bottom, ${graphic.sky[0]}, ${graphic.sky[1]})`,
          backgroundColor: graphic.sky[1],
        },
      ]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      testID={`search-category-graphic-${id}`}
    >
      <View
        style={[
          graphicStyles.sun,
          { left: `${graphic.sunAt * 100 - 20}%`, backgroundColor: graphic.sun },
        ]}
      />
      <View style={[graphicStyles.hillFar, { backgroundColor: graphic.hills[0] }]} />
      <View style={[graphicStyles.hillNear, { backgroundColor: graphic.hills[1] }]} />
      <Ionicons
        name={graphic.glyph as keyof typeof Ionicons.glyphMap}
        size={20}
        color={graphic.glyphInk}
        style={graphicStyles.glyph}
      />
    </View>
  );
}

/** A Popular title as a wrapping outline chip (site v9), opening that title. */
export function PopularChip({
  label,
  accessibilityLabel,
  onPress,
  testID,
}: {
  label: string;
  accessibilityLabel: string;
  onPress: () => void;
  testID?: string;
}) {
  const styles = useStyles();
  const { fontScale } = useWindowDimensions();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityHint="Trending this week. Opens the title."
      onPress={onPress}
      style={({ pressed }) => [styles.chip, fontScale >= 1.5 && styles.roomierLabel, pressed && styles.pressed]}
      testID={testID}
    >
      <Text variant="subhead" numberOfLines={1} style={styles.chipLabel}>
        {label}
      </Text>
    </Pressable>
  );
}

const graphicStyles = StyleSheet.create({
  ground: { overflow: 'hidden' },
  sun: { position: 'absolute', top: '18%', width: '40%', aspectRatio: 1, borderRadius: 999 },
  hillFar: {
    position: 'absolute',
    left: '-30%',
    right: '10%',
    bottom: '-55%',
    height: '95%',
    borderRadius: 999,
  },
  hillNear: {
    position: 'absolute',
    left: '25%',
    right: '-35%',
    bottom: '-70%',
    height: '100%',
    borderRadius: 999,
  },
  glyph: { position: 'absolute', left: 8, top: 8 },
});

const useStyles = createThemedStyles((theme) => ({
  card: {
    padding: CARD_INSET,
    paddingBottom: CARD_INSET + 2,
    gap: CARD_INSET,
    borderRadius: 10,
    backgroundColor: theme.surface.sunken,
  },
  still: { borderRadius: 6, overflow: 'hidden' },
  title: {
    fontFamily: theme.typography.headline.fontFamily,
    fontSize: 14,
    lineHeight: lineBox(STUDY_LINES.cardTitle),
    color: theme.text.primary,
  },
  chip: {
    minHeight: theme.layout.minTapTarget,
    maxWidth: '100%',
    paddingHorizontal: 14,
    justifyContent: 'center',
    borderRadius: theme.radius.full,
    borderWidth: 1,
    borderColor: theme.semantic.action,
  },
  // Trade horizontal inset for letters before truncating an enlarged single-line title.
  roomierLabel: { paddingHorizontal: 8 },
  chipLabel: {
    fontFamily: theme.typography.headline.fontFamily,
    fontSize: 14,
    lineHeight: lineBox(STUDY_LINES.chip),
    color: theme.semantic.action,
  },
  pressed: { opacity: 0.7 },
}));
