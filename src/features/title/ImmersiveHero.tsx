import { Image } from 'expo-image';
import type { ReactNode } from 'react';
import { Platform, StyleSheet, View, useWindowDimensions } from 'react-native';

import type { HeroArtwork } from '@/lib/hero';
import { Poster } from '@/ui/components';
import { missingArtGround } from '@/ui/components/TitleHero';
import { inkAlpha, theme, createThemedStyles, useTheme } from '@/ui/tokens';
import { HONEY } from '@/ui/tokens/wine';

export type ImmersiveHeroProps = {
  artwork: HeroArtwork;
  /** The sharp poster for a poster-only title, and the initials frame for none. */
  posterUri: string | null;
  title: string;
  /** The status bar's height, which the top band has to clear. */
  topInset: number;
  /**
   * The height of the page's visible area, measured from its scroll view. The sharp band
   * grows toward a share of it on a tall phone. Absent, the window's height stands in.
   */
  viewportHeight?: number;
  /** The whole hero's height, artwork and module together. */
  onHeight?: (height: number) => void;
  /**
   * Where the module's top edge sits, from the top of the page. The top bar's reveal ends
   * here, so the bar is opaque before the module's controls pass under it.
   */
  onModuleTop?: (y: number) => void;
  /**
   * The artwork is on screen (§65.4.2): the title accent may sample it now, from the file
   * this image already loaded. Absent when the accent is off.
   */
  onArtworkLoad?: () => void;
  /**
   * The accent's wash (§65.4.5), drawn at the band's lower edge under the title card,
   * which is opaque, so no reading text is ever on it. Absent when there is no accent.
   */
  wash?: ReactNode;
  /**
   * On Light no accent wash is drawn over the art's foot. The art still fades into the page
   * (P17: the owner's Light title dissolves into Cream as Dark's does into Garnet).
   */
  hardEdge?: boolean;
  /** The module's contents: title, genres, metadata, director, actions and scores. */
  children: ReactNode;
};

/**
 * The Cinematic Editorial title page's head (founder direction, title-page sprint,
 * 2026-11-06).
 *
 *     ┌──────────────────────────────┐
 *     │   sharp backdrop             │  ← the band: the title's own image, unblurred
 *     │                              │
 *     │  ┌────────────────────────┐  │  ← the module rises over the band's lower 22%,
 *     │  │ Title                  │  │    12pt in from each edge, corners rounded
 *     └──┤ Genre · Genre · +2     ├──┘  ← the band ends; Paper from edge to edge
 *        │ 2023 · R · 125 min     │
 *        │ Directed by …          │     The module is closed by one hairline and no
 *        │ [Rank] ▢ ▢ ▢           │     shadow (final title refinement, 2026-11-06):
 *        │ You | bingd. | Follow. │     the card that rose over the picture. The
 *        └────────────────────────┘     sections below it are the page's own full
 *     About …                           width, on the app's 16pt gutter.
 *
 * **What went** (same brief): the blurred, darkened reflection of the backdrop that filled
 * the rest of the first screen, the strips that softened the band into it, the band's dark
 * foot, the spare height above and below the module, and the chevron. The page is as tall
 * as its contents and scrolls as an ordinary page; nothing snaps.
 *
 * **The band is unchanged**: 16:9 of the width made a quarter taller, growing toward 40% of
 * the visible height on a tall phone and never past 1.4× the 16:9 frame, so a backdrop is
 * never stretched to portrait and faces are not cut to fill a tall screen. A poster-only
 * title keeps its soft poster ground with the poster sharp on it — that is the band itself,
 * not an extension below it — and a title with no artwork keeps Parchment and the initials.
 *
 * **The overlap is a share of the band, not a fixed point**, so it scales with every phone:
 * 22% of the band's displayed height, within the brief's 20–25%, which leaves the band's
 * upper three-quarters — where a backdrop's subject usually is — clear.
 */
export function ImmersiveHero({
  artwork,
  posterUri,
  title,
  topInset,
  viewportHeight,
  onHeight,
  onModuleTop,
  onArtworkLoad,
  wash,
  hardEdge = false,
  children,
}: ImmersiveHeroProps) {
  const styles = useStyles();
  const live = useTheme();
  const { width, height: windowHeight } = useWindowDimensions();
  const viewport = Math.round(viewportHeight && viewportHeight > 0 ? viewportHeight : windowHeight);
  const barBand = topInset + NAV_BAR_HEIGHT;
  const band = bandHeight({ treatment: artwork.treatment, width, viewport, barBand });
  // Start the identity in the opaque foot of the fade. Leave upright posters clear.
  const open = HONEY;
  const overlap = open ? (artwork.treatment === 'backdrop' ? Math.min(42, Math.round(band * 0.13)) : 0) : moduleOverlap(band);
  const onArtwork = Boolean(artwork.uri);
  const fade = open ? studyFadeHeight(artwork.treatment, band) : 0;

  return (
    <View
      testID="immersive-hero"
      style={styles.hero}
      onLayout={(event) => onHeight?.(event.nativeEvent.layout.height)}
    >
      <View
        testID="immersive-art"
        style={[styles.band, !artwork.uri && styles.fallback, { height: band }]}
      >
        {artwork.treatment === 'backdrop' ? (
          <Image
            source={{ uri: artwork.uri }}
            contentFit="cover"
            contentPosition="center"
            transition={theme.duration.navigation}
            onLoad={onArtworkLoad}
            style={StyleSheet.absoluteFill}
            accessibilityIgnoresInvertColors
          />
        ) : (
          <>
            {/* A poster-only title: the poster's own colours as a soft ground, and the
                poster itself sharp and centred on it. No artwork at all: Parchment, and
                the designed initials frame — the brand's own fallback. */}
            {artwork.uri ? (
              <>
                <Image
                  source={{ uri: artwork.uri }}
                  contentFit="cover"
                  blurRadius={POSTER_BLUR}
                  onLoad={onArtworkLoad}
                  style={StyleSheet.absoluteFill}
                  accessibilityIgnoresInvertColors
                />
                <View style={[StyleSheet.absoluteFill, styles.posterDim]} pointerEvents="none" />
              </>
            ) : null}
            <View style={[styles.posterSlot, { top: barBand }]} testID="immersive-poster">
              <Poster uri={posterUri} title={title} width={POSTER_WIDTH} />
            </View>
          </>
        )}
        {wash && onArtwork && !hardEdge ? (
          <View
            pointerEvents="none"
            // The same narrow edge in both layouts: in the new one it shows through the
            // fade below rather than above a card.
            style={[styles.washSlot, { height: moduleOverlap(band) + WASH_ABOVE_MODULE }]}
          >
            {wash}
          </View>
        ) : null}
        {/* The new layout's one fade: the art's foot dissolves into the live page colour
            (never black, never a fixed Paper), over the wash, so the page begins where the
            picture ends and no reading text is ever on the art. */}
        {fade > 0 ? (
          <View
            pointerEvents="none"
            testID="immersive-fade"
            style={[
              styles.pageFade,
              {
                height: fade,
                experimental_backgroundImage: studyFadeGradient(live.fade),
              },
            ]}
          />
        ) : null}
        {/* The scrim the top controls need on any artwork — the one `TitleHero` draws. */}
        {onArtwork ? (
          <View
            pointerEvents="none"
            style={[styles.topScrim, { height: barBand, experimental_backgroundImage: TOP_SCRIM }]}
          />
        ) : null}
      </View>

      <View
        style={[open ? styles.openRow : styles.moduleRow, { marginTop: -overlap }]}
        onLayout={(event) => onModuleTop?.(Math.round(event.nativeEvent.layout.y))}
        testID="immersive-module-row"
      >
        <View testID="immersive-module" style={open ? styles.openModule : styles.module}>
          {children}
        </View>
      </View>
    </View>
  );
}

/**
 * The sharp band's height.
 *
 * A backdrop: 16:9 of the width made a quarter taller, growing toward 40% of the visible
 * height on a tall phone, and never past 1.4× the 16:9 frame, which is the most a backdrop
 * is cropped at the sides. However wide the screen, at least `MIN_VISIBLE` of picture shows
 * between the bar and the module.
 *
 * A poster stands upright under the bar, with room for the module to overlap its foot.
 */
export function bandHeight({
  treatment,
  width,
  viewport,
  barBand,
}: {
  treatment: HeroArtwork['treatment'];
  width: number;
  viewport: number;
  barBand: number;
}): number {
  if (HONEY) {
    // The study's open art (site v9 Title): 289 high at 390, from the top of the screen;
    // never less than the bar plus a clear strip of picture. A poster-only title keeps its
    // upright poster under the bar, with a short foot for the fade rather than an overlap.
    if (treatment !== 'backdrop') return barBand + POSTER_HEIGHT + STUDY_POSTER_FOOT;
    return Math.max(Math.round(width * STUDY_ART_SHARE), barBand + MIN_VISIBLE);
  }
  if (treatment !== 'backdrop') return barBand + POSTER_HEIGHT + POSTER_FOOT;
  const frame = width / BACKDROP_RATIO;
  const floor = Math.max(Math.round(frame * BAND_STRETCH), barBand + MIN_VISIBLE);
  const ceiling = Math.max(Math.round(frame * BAND_MAX_STRETCH), floor);
  return Math.min(Math.max(Math.round(viewport * BAND_SHARE), floor), ceiling);
}

/**
 * The band's visible crop, as the title accent samples it (§65.4.1): `cover`, centred, in a
 * frame of the band's width over its height.
 */
export function immersiveBandAspect({
  treatment,
  width,
  viewport,
  topInset,
}: {
  treatment: HeroArtwork['treatment'];
  width: number;
  viewport: number;
  topInset: number;
}): number {
  return width / bandHeight({ treatment, width, viewport, barBand: topInset + NAV_BAR_HEIGHT });
}

/** How much of the wash shows above the title card: a narrow edge, over the art only. */
const WASH_ABOVE_MODULE = 24;

/**
 * **The open title head** (§68, checkpoint 3 review; new layout only), from site v9's Title
 * at 390: the art edge to edge from the top of the screen, 289 high; its lower part fading
 * into the page; the body under it on a 19pt line.
 */
export const STUDY_ART_SHARE = 289 / 390;
export const STUDY_BODY_INSET = 19;
/** The share of a backdrop that fades into the page: its lower 36%. */
export const STUDY_FADE_SHARE = 0.36;
/** Under a poster-only title's poster: the foot the fade crosses, clear of the poster. */
export const STUDY_POSTER_FOOT = 32;

/**
 * The fade's curve, in the live page colour: eased, as `TitleHero`'s, so it reads as the
 * art dissolving rather than as a ramp with a visible start, and full page colour arriving
 * at the edge the body starts on.
 */
export const studyFadeGradient = (fade: (alpha: number) => string) =>
  [
    'linear-gradient(to bottom,',
    `${fade(0)} 0%,`,
    `${fade(0.035)} 10%,`,
    `${fade(0.12)} 20%,`,
    `${fade(0.25)} 30%,`,
    `${fade(0.40)} 40%,`,
    `${fade(0.56)} 50%,`,
    `${fade(0.71)} 60%,`,
    `${fade(0.84)} 70%,`,
    `${fade(0.93)} 80%,`,
    `${fade(0.98)} 90%,`,
    `${fade(1)} 100%)`,
  ].join(' ');

/** How tall the art's fade into the page is. */
export function studyFadeHeight(treatment: HeroArtwork['treatment'], band: number): number {
  return treatment === 'backdrop' ? Math.round(band * STUDY_FADE_SHARE) : STUDY_POSTER_FOOT;
}

/** How far the module rises over the band: a share of the band's displayed height. */
export function moduleOverlap(band: number): number {
  return Math.round(band * OVERLAP_SHARE);
}

/** The sheet's inset from each screen edge where it overlaps the artwork. */
export const SHEET_INSET = theme.space[3];
/** The module's own horizontal padding, which the page's sections below share. */
export const SHEET_PADDING = theme.space[4];
/** The page's one content line under the hero: the sheet's inset plus its padding. */
export const SHEET_CONTENT_INSET = SHEET_INSET + SHEET_PADDING;

const NAV_BAR_HEIGHT = Platform.select({ android: 56, default: 44 }) as number;
const BACKDROP_RATIO = 16 / 9;
/** A quarter taller than 16:9: the band's least height. */
const BAND_STRETCH = 1.25;
/** The most the band grows to fill a tall screen: about 14% cropped from each side. */
const BAND_MAX_STRETCH = 1.4;
/** How much of the visible height the band aims for, between those two. */
const BAND_SHARE = 0.4;
/** However wide the screen, at least this much picture shows between the bar and module. */
const MIN_VISIBLE = 120;
/** The share of the band the module rises over (founder: 20–25%). */
const OVERLAP_SHARE = 0.22;
/** Below a poster-only title's poster: the room its band keeps for the module's overlap. */
const POSTER_FOOT = 56;
const POSTER_HEIGHT = theme.poster.detail.height;
const POSTER_WIDTH = theme.poster.detail.width;
/** A poster-only title's soft band. */
const POSTER_BLUR = 30;

/** The same top scrim `TitleHero` draws, so the back and menu controls read on any art. */
const TOP_SCRIM = [
  'linear-gradient(to bottom,',
  `${inkAlpha(0.38)} 0%,`,
  `${inkAlpha(0.22)} 45%,`,
  `${inkAlpha(0.06)} 78%,`,
  `${inkAlpha(0)} 100%)`,
].join(' ');

const useStyles = createThemedStyles((theme) => ({
  hero: { flexDirection: 'column' },
  band: { overflow: 'hidden', backgroundColor: theme.surface.sunken },
  // No artwork at all: the deep title fade in Dark, as `TitleHero` (§65 review C).
  fallback: { backgroundColor: missingArtGround(theme) },
  topScrim: { position: 'absolute', top: 0, left: 0, right: 0 },
  washSlot: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  pageFade: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  posterDim: { backgroundColor: inkAlpha(0.25) },
  posterSlot: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  moduleRow: { paddingHorizontal: SHEET_INSET },
  /**
   * The new layout's open body (site v9 Title): no card, no border, no radius; the page
   * itself on a 19pt line, starting where the art's fade ends.
   */
  openRow: { paddingHorizontal: STUDY_BODY_INSET },
  openModule: { paddingTop: theme.space[1], gap: theme.space[4] },
  /**
   * **The title card** (final title refinement, 2026-11-06). Paper, rounded, inset 12pt, and
   * closed by one hairline — the app's quietest edge, no shadow — so it reads as the card
   * that rose over the artwork, and the page under it as ordinary full-width Paper. Without
   * the line the card vanished below the band and its 28pt text line read as misaligned
   * against the sections' 16pt gutter.
   */
  module: {
    backgroundColor: theme.surface.base,
    borderRadius: theme.radius.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.border.hairline,
    paddingHorizontal: SHEET_PADDING,
    paddingTop: theme.space[4],
    paddingBottom: theme.space[4],
    gap: theme.space[3],
  },
}));
