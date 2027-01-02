import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Image } from 'expo-image';
import { Pressable, StyleSheet, View } from 'react-native';

import { Poster, Text } from '@/ui/components';
import {
  brand,
  createThemedStyles,
  inkAlpha,
  theme as staticTheme,
  useTheme,
} from '@/ui/tokens';

export type LogPageHeadProps = {
  /** The landscape still; absent, the poster is cropped into the same frame. */
  backdropUri?: string | null;
  posterUri: string | null;
  /** The title the poster fallback spells, when there is no poster. */
  posterTitle: string;
  /** The serif title beside the poster. */
  heading: string;
  /** One compact metadata line: `2025 · Movie`, `Another watch · 2025`. */
  meta: string;
  /** Reserved for ranking steps and the completed ranking. */
  label?: string;
  onClose: () => void;
};

/**
 * **The log pages' head** (BI3's light ranking reference, made a page in P17).
 *
 * The title's still (or its poster, cropped) fills the top of the page under a quiet ink
 * scrim, so the compact back bar stays readable on any artwork, then dissolves into the
 * page's own colour; the poster, the serif title and one line of metadata sit where the fade
 * ends. The same head for logging a film, a season, a whole show and another watch, so the
 * two log pages are one design. Pictures only: nothing here is fetched.
 *
 * The close button and Android Back both dismiss the page. The button is named "Close"
 * because it closes the page (nothing is lost: every row writes on its own, or the draft is
 * the sheet's), and there is no second ✕.
 */
export function LogPageHead({
  backdropUri = null,
  posterUri,
  posterTitle,
  heading,
  meta,
  label,
  onClose,
}: LogPageHeadProps) {
  const styles = useStyles();
  const theme = useTheme();
  const { top } = useSafeAreaInsets();
  const art = backdropUri ?? posterUri;
  // Take the remaining space after the rows and controls have been measured.
  // Short screens and long titles can still scroll at the minimum artwork height.
  return (
    <View testID="log-artwork-head" style={art ? styles.expand : undefined}>
      <StatusBar style="light" />
      <View
        testID="log-art-frame"
        style={[
          styles.art,
          art && styles.hero,
          { paddingTop: top, minHeight: top + (art ? 184 : 115) },
        ]}
      >
        {art ? (
          <Image
            source={{ uri: art }}
            style={StyleSheet.absoluteFill}
            contentFit="cover"
            transition={120}
            accessible={false}
            testID="log-artwork"
          />
        ) : (
          <View style={[StyleSheet.absoluteFill, styles.artFallback]} />
        )}
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.artScrim]} />
        <View
          pointerEvents="none"
          style={[
            StyleSheet.absoluteFill,
            { experimental_backgroundImage: fadeInto(theme.surface.base) },
          ]}
          testID="log-artwork-fade"
        />
        <View style={styles.artBar} testID="log-page-bar">
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close"
            onPress={onClose}
            style={({ pressed }) => [styles.artBack, pressed && styles.pressed]}
            testID="log-page-back"
          >
            <Ionicons name="close" size={theme.layout.icon.md} color={ARTWORK_INK} />
          </Pressable>
          {label ? (
            <Text
              variant="headline"
              style={styles.artLabel}
              accessibilityRole="header"
              numberOfLines={1}
              maxFontSizeMultiplier={1.5}
            >
              {label}
            </Text>
          ) : null}
        </View>
      </View>
      <View style={styles.identity}>
        <Poster uri={posterUri} title={posterTitle} size="sm" />
        <View style={styles.identityText}>
          <Text
            variant="title1"
            heading="media"
            accessibilityRole={label ? undefined : 'header'}
            style={{ fontSize: 34, lineHeight: 45 }}
            maxFontSizeMultiplier={1.4}
            testID="log-heading"
          >
            {heading}
          </Text>
          <Text variant="footnote" tone="secondary" numberOfLines={1}>
            {meta}
          </Text>
        </View>
      </View>
    </View>
  );
}

/** Legible on any still: the label and the chevron over the scrim (as PosterWall's). */
const ARTWORK_INK = brand.parchment;

/**
 * An eased dissolve into the sheet's colour (the hero's curve, `TitleHero`), drawn by the
 * platform rather than banded views. The sheet colour is a palette hex; anything else falls
 * back to the page fade the hero uses.
 */
export function fadeInto(sheet: string) {
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(sheet);
  const at = (alpha: number) =>
    match
      ? `rgba(${parseInt(match[1]!, 16)}, ${parseInt(match[2]!, 16)}, ${parseInt(match[3]!, 16)}, ${alpha})`
      : staticTheme.fade(alpha);
  return [
    'linear-gradient(to bottom,',
    `${at(0)} 0%,`,
    `${at(0)} 42%,`,
    `${at(0.18)} 58%,`,
    `${at(0.62)} 76%,`,
    `${at(0.92)} 90%,`,
    `${at(1)} 100%)`,
  ].join(' ');
}

const useStyles = createThemedStyles((theme) => ({
  expand: { flexGrow: 1 },
  hero: { flexGrow: 1 },
  art: { overflow: 'hidden' },
  artFallback: { backgroundColor: theme.semantic.action },
  // The hero's own top scrim, in Ink, a little deeper so the bar holds on a bright still.
  artScrim: {
    experimental_backgroundImage: `linear-gradient(to bottom, ${inkAlpha(0.75)} 0%, ${inkAlpha(0.65)} 16%, ${inkAlpha(0.22)} 32%, ${inkAlpha(0)} 55%)`,
  },
  // Reversing the row keeps Close on the right even when there is no label.
  artBar: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    paddingLeft: theme.layout.gutter - theme.space[2],
    paddingRight: theme.layout.gutter,
    minHeight: theme.layout.minTapTarget,
    paddingTop: theme.space[1],
    gap: theme.space[1],
  },
  artBack: {
    width: theme.layout.minTapTarget,
    height: theme.layout.minTapTarget,
    alignItems: 'center',
    justifyContent: 'center',
    paddingLeft: theme.space[1],
  },
  artLabel: { color: ARTWORK_INK, flex: 1, minWidth: 0 },
  identity: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: theme.space[3],
    paddingHorizontal: theme.layout.gutter,
    // The poster's top rides the last of the fade, as in the owner's reference.
    marginTop: -theme.space[10],
  },
  identityText: { flex: 1, gap: theme.space[1], paddingBottom: theme.space[1] },
  pressed: { opacity: 0.6 },
}));
