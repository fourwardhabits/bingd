import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Poster, Text } from '@/ui/components';
import { brand, inkAlpha } from '@/ui/tokens/color';
import { createThemedStyles, useTheme } from '@/ui/tokens';
import { lineBox, STUDY_LINES } from '@/ui/tokens/typography';
import { wine } from '@/ui/tokens/wine';

import type { ForYouListTile } from './ForYouList';

export type LeadTitleProps = {
  /** The wall's first tile — the same object the grid would have drawn first. */
  tile: ForYouListTile;
  /** One sentence on why, from the slate's own explanation; omitted when there is none. */
  reason?: string | null;
  /**
   * The title's landscape still (`backdrop_path`, w1280), carried on the slate's own
   * candidate read. Absent for a catalogue title or a slate cached before it was read.
   */
  backdropUri?: string | null;
  /** The poster at the size a 201pt-tall centred frame needs (w500), for the fallback. */
  posterUri?: string | null;
  /** Its product genres, when known; the first two are printed. */
  genres?: readonly string[];
  onPress: (tile: ForYouListTile) => void;
  onToggleSave: (tile: ForYouListTile) => void;
  onDismiss: (tile: ForYouListTile) => void;
  /**
   * The watchlist has not been read yet, or a write to it is still settling (L1l-ui). The
   * button is drawn but not offered, because "Save" would be a guess: the title may already
   * be saved. The tap itself is held by the screen as well (`toggleSaveById`).
   */
  saveUnavailable?: boolean;
  /**
   * The list view follows (P17-4): its first row brings its own 12pt above, so the lead adds
   * none below its rule rather than doubling it to 24. The grid keeps the lead's 12.
   */
  beforeList?: boolean;
};

/** The still's shape (§16, site v9 For You): 16:9, so 358 × 201 at 390. */
export const LEAD_ASPECT = 16 / 9;
/**
 * The disc behind the corner glyphs, and its ink, chosen so they read on white or black art.
 * 36 across, 12pt in from the still's corner, as site v9 draws its bookmark.
 */
export const LEAD_DISC = 36;
export const LEAD_DISC_INSET = 12;
export const LEAD_DISC_INK = 0.72;
/** Darker, not fainter, while pressed: a translucent press would drop the glyph's contrast. */
export const LEAD_DISC_INK_PRESSED = 0.84;
/** Honey: the saved bookmark's glyph, as on the site's saved tiles. */
export const LEAD_SAVED_GLYPH = wine.semantic.action;
/** Parchment: every other corner glyph. */
export const LEAD_GLYPH = brand.parchment;

/**
 * **One lead recommendation, drawn as the site draws it** (§16 and the checkpoint 3 review;
 * new layout only, Recommended only).
 *
 * The first title of Recommended as ONE 16:9 still across the page (358 × 201 at 390, 12pt
 * corners), then its real reason (Figtree 13/18), its title (Playfair 19/23) and its year
 * and genres when known, closed by a fine rule before the wall. It is the wall's own first
 * tile — not an extra pick — so the grid or list below starts at the second and no title
 * is on screen twice.
 *
 * The art is the title's landscape still from the slate's own read. With none (a catalogue
 * title, a slate cached before the read) or a still that fails to load, the frame holds the
 * poster whole, centred and uncropped, on the page's quiet ground; with no poster either,
 * the app's designed no-art poster. Never a crop of a portrait and never an empty box.
 *
 * Save and Not for me are the wall's corner controls in the still's top-right corner: a
 * bookmark over an X, each its own 44pt box, neither inside the press that opens the title,
 * both on a dark disc so they read over white or black art (and darker, not fainter, while
 * pressed). **One pair since P17**: each half of a single 36 × 72 capsule sits against the
 * seam between the two boxes, so the glyphs read as one control while the boxes still meet
 * edge to edge and never overlap, and the capsule keeps the 12pt corner inset. The handlers are the wall's own: the same write, the same optimistic removal,
 * the same labels.
 */
export function LeadTitle({
  tile,
  reason,
  backdropUri,
  posterUri,
  genres,
  onPress,
  onToggleSave,
  onDismiss,
  saveUnavailable = false,
  beforeList = false,
}: LeadTitleProps) {
  const theme = useTheme();
  const styles = useStyles();
  // A still or poster that fails is remembered by its address, so a new title's art is
  // tried afresh rather than inheriting the last one's failure.
  const [failedStill, setFailedStill] = useState<string | null>(null);
  const [failedPoster, setFailedPoster] = useState<string | null>(null);
  const still = backdropUri && backdropUri !== failedStill ? backdropUri : null;
  const poster = posterUri ?? tile.posterUri ?? null;
  const shownPoster = poster && poster !== failedPoster ? poster : null;
  const facts = [tile.year ? String(tile.year) : null, ...(genres ?? []).slice(0, 2)].filter(
    (part): part is string => Boolean(part),
  );
  const label = [`${tile.title}${tile.year ? `, ${tile.year}` : ''}`, reason ?? null]
    .filter(Boolean)
    .join('. ');
  return (
    <View style={[styles.lead, beforeList && styles.leadBeforeList]} testID="for-you-lead">
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityHint="Opens the title"
        onPress={() => onPress(tile)}
        style={({ pressed }) => [styles.body, pressed && styles.pressed]}
        testID="for-you-lead-body"
      >
        <View style={styles.still} testID="for-you-lead-still">
          {still ? (
            <Image
              source={{ uri: still }}
              recyclingKey={still}
              contentFit="cover"
              priority="high"
              transition={theme.duration.state}
              onError={() => setFailedStill(still)}
              style={StyleSheet.absoluteFill}
              accessibilityIgnoresInvertColors
              testID="for-you-lead-backdrop"
            />
          ) : (
            // The poster whole, centred at the frame's full height: an intentional frame,
            // never a portrait cropped to a landscape box.
            <View style={styles.posterFrame} testID="for-you-lead-poster">
              {shownPoster ? (
                <Image
                  source={{ uri: shownPoster }}
                  recyclingKey={shownPoster}
                  contentFit="contain"
                  priority="high"
                  onError={() => setFailedPoster(shownPoster)}
                  style={styles.posterImage}
                  accessibilityIgnoresInvertColors
                  testID="for-you-lead-poster-image"
                />
              ) : (
                <Poster uri={null} title={tile.title} width="fill" />
              )}
            </View>
          )}
        </View>
        <View style={styles.words}>
          {reason ? (
            <Text variant="footnote" tone="secondary" testID="for-you-lead-reason">
              {reason}
            </Text>
          ) : null}
          <Text heading="media" style={styles.title} testID="for-you-lead-title">
            {tile.title}
          </Text>
          {facts.length > 0 ? (
            <Text variant="footnote" tone="secondary" testID="for-you-lead-facts">
              {facts.join(' · ')}
            </Text>
          ) : null}
        </View>
      </Pressable>
      <View style={styles.corner} pointerEvents="box-none" testID="for-you-lead-actions">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={
            tile.saved
              ? `Remove ${tile.title} from watchlist`
              : `Save ${tile.title} to watchlist`
          }
          accessibilityState={{ selected: Boolean(tile.saved), disabled: saveUnavailable }}
          accessibilityHint={
            saveUnavailable ? 'Available once your watchlist has loaded' : undefined
          }
          disabled={saveUnavailable}
          onPress={() => onToggleSave(tile)}
          style={[styles.cornerAction, styles.pairUpper]}
          testID="for-you-lead-save"
        >
          {({ pressed }) => (
            <View
              style={[
                styles.disc,
                pressed && styles.discPressed,
                saveUnavailable && styles.unavailable,
              ]}
              testID="for-you-lead-save-disc"
            >
              <Ionicons
                name={tile.saved ? 'bookmark' : 'bookmark-outline'}
                size={18}
                color={tile.saved ? LEAD_SAVED_GLYPH : LEAD_GLYPH}
              />
            </View>
          )}
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Not interested in ${tile.title}`}
          accessibilityHint="Removes it from your recommendations"
          onPress={() => onDismiss(tile)}
          style={[styles.cornerAction, styles.pairLower]}
          testID="for-you-lead-dismiss"
        >
          {({ pressed }) => (
            <View
              style={[styles.disc, pressed && styles.discPressed]}
              testID="for-you-lead-dismiss-disc"
            >
              <Ionicons name="close" size={18} color={LEAD_GLYPH} />
            </View>
          )}
        </Pressable>
      </View>
    </View>
  );
}

const useStyles = createThemedStyles((theme) => ({
  // The page's gutters (358 at 390), a fine rule under the words, then the wall.
  leadBeforeList: { marginBottom: 0 },
  lead: {
    marginHorizontal: theme.layout.gutter,
    marginBottom: theme.space[3],
    paddingBottom: theme.space[3],
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: theme.border.strong,
  },
  body: { gap: theme.space[3] },
  still: {
    width: '100%',
    aspectRatio: LEAD_ASPECT,
    borderRadius: 12,
    overflow: 'hidden',
    backgroundColor: theme.surface.sunken,
    alignItems: 'center',
    justifyContent: 'center',
  },
  posterFrame: { height: '100%', aspectRatio: theme.layout.aspect.poster },
  posterImage: { width: '100%', height: '100%' },
  words: { gap: 2 },
  // Playfair 19/23 (site v9), tight as the study's headings; Android's line box is taller.
  title: {
    fontSize: 19,
    lineHeight: lineBox(STUDY_LINES.leadTitle),
    letterSpacing: -0.19,
    color: theme.text.primary,
  },
  // Each control its own 44pt box down the still's right edge, the disc centred in it so
  // its edge sits LEAD_DISC_INSET from the corner (8 + (44 − 36) / 2 = 12).
  // The capsule's top is the upper box's spare height down (its half sits on the seam), so
  // the box starts that much higher; across, the half is centred in its box as before.
  corner: {
    position: 'absolute',
    top: LEAD_DISC_INSET - (theme.layout.minTapTarget - LEAD_DISC),
    right: LEAD_DISC_INSET - (theme.layout.minTapTarget - LEAD_DISC) / 2,
    width: theme.layout.minTapTarget,
  },
  // Four points of daylight between the circles, with full independent hit areas.
  pairUpper: { justifyContent: 'flex-end', paddingTop: 0, paddingBottom: 2 },
  pairLower: { justifyContent: 'flex-start', paddingTop: 2 },
  cornerAction: {
    width: theme.layout.minTapTarget,
    height: theme.layout.minTapTarget,
    alignItems: 'center',
    justifyContent: 'center',
  },
  disc: {
    width: LEAD_DISC,
    height: LEAD_DISC,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: inkAlpha(LEAD_DISC_INK),
  },
  discPressed: { backgroundColor: inkAlpha(LEAD_DISC_INK_PRESSED) },
  pressed: { opacity: 0.85 },
  // Not yet known, not disabled for good: dimmed, and back the moment the read lands.
  unavailable: { opacity: 0.5 },
}));
