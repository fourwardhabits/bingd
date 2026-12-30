import { Ionicons } from '@expo/vector-icons';
import { FlashList, type FlashListRef } from '@shopify/flash-list';
import { useRef, type ReactNode, type Ref } from 'react';
import {
  Animated,
  Pressable,
  ScrollView,
  View,
  useWindowDimensions,
  type AccessibilityActionEvent,
  type AccessibilityActionInfo,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

import { formatScore, type Bucket } from '@/features/collection/score';

import { hapticSelection } from '../haptics';
import { useMakeRoom } from '../use-make-room';
import { usePressScale, usePulse } from '../press';
import { inkAlpha, theme, createThemedStyles, useTheme } from '../tokens';
import { brand } from '../tokens/color';
import { HONEY } from '../tokens/wine';
import { Poster } from './Poster';
import { SectionHeader, type SectionHeaderSize } from './SectionHeader';
import { Text } from './Text';

export type PosterTile = {
  id: string;
  title: string;
  year?: number | null;
  posterUri?: string | null;
  blurhash?: string | null;
  /** Chipped onto the corner. Only for a title this user has ranked. */
  score?: number | null;
  bucket?: Bucket | null;
  /**
   * **A season's number, for its pill** (Candidate A, founder brief §4, 2026-11-14). Set
   * only by the Collection and profile walls, where a show and its seasons share one grid:
   * a season's chip reads `S1 - 9.8` on Parchment with a Maroon border and text, so it can
   * never be read as the show's own score, which keeps the filled Maroon number. `0` is
   * Specials, `SP - 9.8`. The separator is a hyphen with one space either side (founder
   * spec §7, 2026-11-13, after the colon of 2026-11-12), so the pair reads as a label and
   * its value rather than as two numbers. Absent everywhere else, so every other wall is
   * unchanged.
   */
  season?: number | null;
  /**
   * **Which kind of score a series poster carries** (WS-TVC, founder spec t168u §2). The TV
   * Collection draws one poster per series: `explicit` is the reader's own show ranking, in
   * the filled Maroon chip every score uses; `average` is the mean of their ranked seasons,
   * drawn as an **outlined** badge reading `SN AVG 8.7` (`SeasonAverageBadge`). Absent is
   * `explicit`.
   */
  scoreSource?: 'explicit' | 'average';
  /** For an `average`: how many ranked seasons it is the mean of, for the spoken label. */
  rankedSeasonCount?: number;
  scoreCorner?: boolean;
  rankedPosition?: number | null;
  /** On the viewer's watchlist. Only meaningful where `onToggleSave` is given. */
  saved?: boolean;
};

/**
 * The two ways artwork appears in bulk (design-system.md §8).
 *
 * They are the app's only decorative surfaces and they earn it by being
 * low-detail on purpose. A wall of covers is atmosphere; a label on every tile
 * competes with the screen the user is trying to reach. Everything a tile
 * cannot show goes into its accessibility label instead, so the information is
 * absent from the design rather than absent from the app.
 */

export type PosterShelfProps = {
  title: string;
  tiles: PosterTile[];
  onPressTile: (tile: PosterTile) => void;
  /** Turns the header into a button to the full list. */
  onPressAll?: () => void;
  /**
   * Whether the shelf draws its own heading.
   *
   * False when a caller has already put the title somewhere the shelf cannot reach — the
   * Feed draws it in a content header row shared with the mode toggle, and the same words
   * twice would be worse than either. `title` stays required: it is the shelf's
   * accessible name whether or not it is painted.
   */
  showTitle?: boolean;
  /** The heading's size. See `SectionHeader`'s `size`. */
  headingSize?: SectionHeaderSize;
  /**
   * **Trending's intentional tilt** (§68 A3, Trending alone; site v9 after Suraj's U4
   * review): 88 × 132 tiles one tile apart, turned −3°, +2.5°, −2.5°, +3° and staggered 4
   * up and 4 down, the art turned inside a touch area that stays square, with room above
   * and below for the corners and the next poster still peeking. Every other shelf, grid
   * and rail stays straight.
   */
  tilted?: boolean;
};

/**
 * The tilt for the poster at `index` (site v9, Suraj's U4 review): −3°, +2.5°, −2.5°, +3°
 * in turn, every other poster 4 units up and the next 4 down.
 */
const TILT_DEGREES = [-3, 2.5, -2.5, 3] as const;
export function trendingTilt(index: number) {
  return {
    degrees: TILT_DEGREES[index % TILT_DEGREES.length]!,
    stagger: index % 2 === 0 ? -TILT_STAGGER : TILT_STAGGER,
  };
}
export const TILT_STAGGER = 4;
/** Trending's tilted tile at every width (site v9): 88 × 132, one tile apart (pitch 88). */
export const TILT_TILE_WIDTH = 88;
/** §68 D: the For You corner controls' disc and glyph, new layout. */
export const LIGHT_DISC = 24;
const LIGHT_GLYPH = 14;
/**
 * Room above a tilted row: a raised poster's turned corner (4 of stagger and 2.2 of a 3°
 * turn on a 88 × 132 tile) stays inside it.
 */
export const TILT_ROOM = 7;
/**
 * Below the fan: room for the lowest poster's stagger (4) and turned corner (2.2), with
 * 1.8 to spare (P17). It was 30 (site v9), and with the shelf's fade and the heading's own
 * padding stacked under it the Feed showed about 60pt of empty band before *Recent
 * activity*; the shelf's fade now rises behind the posters' feet instead (`feed.tsx`).
 */
export const TILT_ROOM_BELOW = 8;

/**
 * Horizontal shelf, with the last card clipped at ~70%.
 *
 * That clip is the whole affordance. A shelf that happens to end flush with the
 * screen edge looks like a complete set, and the user never learns there is
 * more — so the width is derived from the screen rather than fixed, to make the
 * partial card happen on purpose instead of by luck.
 */
export function PosterShelf({
  title,
  tiles,
  onPressTile,
  onPressAll,
  showTitle = true,
  headingSize,
  tilted = false,
}: PosterShelfProps) {
  const styles = useStyles();
  const { width } = useWindowDimensions();
  const { gap, peek } = theme.layout.posterShelf;

  // Solve for a card width that leaves `peek` of one visible at the right edge:
  // gutter + n cards + n gaps + peek*card = width.
  const available = width - theme.layout.gutter;
  const columns = Math.max(
    2,
    Math.round((available + gap) / (theme.poster.md.width + gap) - peek),
  );
  const cardWidth = Math.floor((available - columns * gap) / (columns + peek));

  if (tiles.length === 0) return null;

  return (
    <View style={styles.shelf} accessibilityLabel={showTitle ? undefined : title}>
      {showTitle ? (
        <SectionHeader
          title={title}
          size={headingSize}
          actionLabel={onPressAll ? 'All' : undefined}
          onPressAction={onPressAll}
        />
      ) : null}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={[
          styles.shelfRow,
          // Site v9: the tilted fan is one tile apart (pitch 88), the turned corners just
          // meeting; room above and below keeps every corner inside the row.
          { gap: tilted ? 0 : gap },
          tilted && styles.tiltedRow,
        ]}
        // Free scrolling rather than snapping. A shelf that snaps implies pages,
        // and these are a continuous run of titles.
        decelerationRate="fast"
        testID={tilted ? 'poster-shelf-tilted' : undefined}
      >
        {tiles.map((tile, index) => {
          const tilt = tilted ? trendingTilt(index) : null;
          return (
            <Tile
              key={tile.id}
              tile={tile}
              width={tilted ? TILT_TILE_WIDTH : cardWidth}
              onPress={() => onPressTile(tile)}
              artStyle={
                tilt
                  ? { transform: [{ translateY: tilt.stagger }, { rotate: `${tilt.degrees}deg` }] }
                  : undefined
              }
            />
          );
        })}
      </ScrollView>
    </View>
  );
}

export type PosterRailProps = {
  /** The rail's accessible name, e.g. "Titles Maya added to their watchlist". */
  label: string;
  tiles: PosterTile[];
  onPressTile: (tile: PosterTile) => void;
  /**
   * The width the rail lives in. A Feed card is inset by the gutter on both sides, so the
   * rail is sized to the card rather than to the screen the way a shelf is.
   */
  width: number;
  /**
   * **The viewport's inset on both sides** (Feed QA polish, 2026-11-22). The scroll view
   * itself is drawn `inset` in from each side of `width` and clips there, so its visible
   * edge, the line a poster disappears at, sits inside the card while the rail is being
   * swiped, not only at rest.
   *
   * #368 put this as padding on the scroll's *content*. Content padding moves with the
   * content: it is a gap before the first poster and after the last, and mid-swipe a poster
   * slid all the way to the clip, which was the card's outline. A margin on the scroll view
   * moves the clip itself, so no poster can reach the card's edge at any offset.
   */
  inset?: number;
  /** Placeholder frames while the members load, instead of tiles. */
  loadingCount?: number;
  /**
   * **The reader's own watchlist control on every poster** (founder, 2026-11-22): the For
   * You tile's bookmark, top-right, reflecting `tile.saved`, which is the READER's state and
   * never the author's. A tap toggles it without opening the title; the rest of the poster
   * opens the title.
   */
  onToggleSave?: (tile: PosterTile) => void;
  testID?: string;
};

/** How many whole posters a rail shows before the peek (Feed poster rails, 2026-11-16). */
const RAIL_COLUMNS = 3;

/**
 * **A group's posters, inside a card** (Feed poster rails, founder spec 2026-11-16).
 *
 * The shelf's own tile — its press scale, its 2:3 poster, its Maroon score chip and its
 * season pill, its spoken label — in a row sized to the width it is given rather than to
 * the screen: three whole posters and part of a fourth, so the clip says there is more.
 * Free scrolling, no snapping, no labels under the artwork.
 *
 * The horizontal scroll is a plain nested `ScrollView`, which hands vertical drags to the
 * Feed and keeps horizontal ones, and a tap is resolved by the tile that was pressed — every
 * tile is keyed by its own title, so a recycled card never opens a neighbour's.
 */
export function PosterRail({
  label,
  tiles,
  onPressTile,
  width,
  inset = 0,
  loadingCount = 0,
  onToggleSave,
  testID,
}: PosterRailProps) {
  const styles = useStyles();
  return (
    <FeedRail label={label} width={width} inset={inset} testID={testID}>
      {(cardWidth) =>
        tiles.length
          ? tiles.map((tile, index) => (
              <Tile
                key={tile.id}
                tile={tile}
                width={cardWidth}
                // **Visible first** (perf P8, 2026-11-25). A rail mounts all of its tiles (up to
                // 12), but only three and part of a fourth are on screen until the reader swipes.
                // The ones past the peek load at the image loader's low priority, so they queue
                // behind the artwork the reader can see, here and on the next card, instead of
                // ahead of it. Order only: every tile still loads, nothing is deferred or
                // unmounted, and a tile already in the cache draws at once.
                priority={index > RAIL_COLUMNS ? 'low' : undefined}
                onPress={() => onPressTile(tile)}
                onToggleSave={onToggleSave ? () => onToggleSave(tile) : undefined}
                saveLabels={onToggleSave ? FEED_SAVE_LABELS : undefined}
              />
            ))
          : Array.from({ length: loadingCount }, (_, index) => (
              <View
                key={`placeholder-${index}`}
                style={[
                  styles.railPlaceholder,
                  { width: cardWidth, height: Math.round(cardWidth * 1.5) },
                ]}
                testID="poster-rail-placeholder"
                accessibilityElementsHidden
                importantForAccessibility="no-hide-descendants"
              />
            ))
      }
    </FeedRail>
  );
}

/** A single scrolling surface for the artwork inside a grouped feed card. */
export function FeedRail({
  label,
  width,
  inset = 0,
  testID,
  children,
}: Pick<PosterRailProps, 'label' | 'width' | 'inset' | 'testID'> & {
  children: (tileWidth: number) => ReactNode;
}) {
  const styles = useStyles();
  const { gap, peek } = theme.layout.posterShelf;
  // Every poster the same size, and the size #368 approved: inset + n posters + n gaps +
  // peek of one = width. The viewport is a further `inset` narrower on the right, so the
  // fourth poster shows a little over half of itself (0.57 of one at 320pt, 0.58 at 360pt).
  const cardWidth = Math.floor((width - inset - RAIL_COLUMNS * gap) / (RAIL_COLUMNS + peek));

  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      accessibilityLabel={label}
      style={[styles.railViewport, { marginHorizontal: inset }]}
      contentContainerStyle={[styles.railRow, { gap }]}
      decelerationRate="fast"
      testID={testID}
    >
      {children(cardWidth)}
    </ScrollView>
  );
}

export type PosterGridProps = {
  title?: string;
  tiles: PosterTile[];
  onPressTile: (tile: PosterTile) => void;
  onPressAll?: () => void;
  /**
   * Adds a watchlist control to every tile.
   *
   * Absent on the collection walls, which show things already in it. Present on For
   * You, where saving is the point of the screen and a trip through the title page to
   * do it would be the slowest possible route to the product's core action (PRD §28).
   */
  onToggleSave?: (tile: PosterTile) => void;
  /**
   * Adds a dismiss control under the watchlist one (founder, 2026-08-27).
   *
   * Only meaningful on a wall of *suggestions* — For You — where "not this one" is
   * feedback the reader has no other way to give. Collection walls show things the
   * reader chose, so they never pass it. Restrained on purpose: the same 28pt
   * corner treatment as the bookmark, an X rather than a word, and the label says
   * the act ("Not interested") because the glyph alone says nothing to a screen
   * reader.
   */
  onDismissTile?: (tile: PosterTile) => void;
  /** Long-press, for anything a wall of unlabelled artwork cannot say. */
  onLongPressTile?: (tile: PosterTile) => void;
  /**
   * The grid's side inset, when the page's content line is not the gutter: the Cinematic
   * title page's sheet (title-page sprint, 2026-11-06). Columns are sized inside it.
   */
  gutter?: number;
  /**
   * **Load the first screen of posters first** (perf, 2026-11-24). For You opens on this
   * grid with twenty tiles at once, and every one of them asks for its artwork in the same
   * moment, alongside whatever the other tabs are loading. This marks the tiles that fit
   * in one window height `high`, so the loader starts them ahead of the rest; the others
   * keep the default. Order only: nothing is fetched that was not before.
   */
  prioritizeFirstScreen?: boolean;
};

/**
 * How many tiles of a three-across grid fit in one window height: whole rows, plus the
 * row cut by the bottom edge. A tile is `width` wide at the poster's 2:3 and `gap` apart.
 */
export function firstScreenTileCount(
  windowHeight: number,
  cardWidth: number,
  gap: number,
  columns: number,
) {
  if (cardWidth <= 0) return 0;
  const rowHeight = cardWidth / theme.layout.aspect.poster + gap;
  return Math.ceil(windowHeight / rowHeight) * columns;
}

/**
 * Three across, tight gutters, no titles.
 *
 * Titles under a grid double its height and halve how much of a collection is
 * visible at once, which is the opposite of what a grid is for. Wide gutters on
 * a light ground make it read as scattered rather than as a wall.
 */
export function PosterGrid({
  title,
  tiles,
  onPressTile,
  onPressAll,
  onToggleSave,
  onDismissTile,
  onLongPressTile,
  gutter = theme.layout.gutter,
  prioritizeFirstScreen = false,
}: PosterGridProps) {
  const styles = useStyles();
  const { width, height } = useWindowDimensions();
  const { columns, gap } = theme.layout.posterGrid;

  const cardWidth = Math.floor((width - gutter * 2 - gap * (columns - 1)) / columns);
  const firstScreen = prioritizeFirstScreen
    ? firstScreenTileCount(height, cardWidth, gap, columns)
    : 0;

  if (tiles.length === 0) return null;

  return (
    <View style={styles.grid}>
      {title ? (
        <SectionHeader
          title={title}
          actionLabel={onPressAll ? 'All' : undefined}
          onPressAction={onPressAll}
        />
      ) : null}
      <View style={[styles.gridRows, { gap, paddingHorizontal: gutter }]}>
        {tiles.map((tile, index) => (
          <Tile
            key={tile.id}
            tile={tile}
            width={cardWidth}
            priority={index < firstScreen ? 'high' : undefined}
            onPress={() => onPressTile(tile)}
            onLongPress={onLongPressTile ? () => onLongPressTile(tile) : undefined}
            onToggleSave={onToggleSave ? () => onToggleSave(tile) : undefined}
            onDismiss={onDismissTile ? () => onDismissTile(tile) : undefined}
          />
        ))}
      </View>
    </View>
  );
}

export type PosterGridListProps = {
  tiles: PosterTile[];
  onPressTile: (tile: PosterTile) => void;
  /** Space above the first row and below the last, inside the scroller. */
  paddingTop?: number;
  paddingBottom?: number;
  /**
   * Drawn above the first row, inside the scroller, so it scrolls away with the wall
   * (Collection's toolbar, marquee cohesion sprint). Full width: it is not inset by the
   * wall's gutters, so it lays itself out from the screen's edges like any other row.
   */
  header?: React.ReactElement | null;
  /**
   * **Collection drag-to-rerank** (#318). Everything below is optional and absent on every
   * other wall, which is therefore unchanged.
   */
  listRef?: Ref<FlashListRef<PosterTile>>;
  /** Re-renders the visible tiles when the drag state the extras read from changes. */
  extraData?: unknown;
  /** False while a tile is lifted, so the finger moves the tile and not the wall. */
  scrollEnabled?: boolean;
  onScroll?: (event: NativeSyntheticEvent<NativeScrollEvent>) => void;
  /** Per-tile drag affordances: a long-press, actions, a rank label, a displacement. */
  tileExtras?: (tile: PosterTile, index: number) => PosterTileExtras | undefined;
};

/**
 * What a wall that can be reordered adds to one tile (#318). The long-press is handed the
 * tile's own view, so the caller can measure exactly where the lifted copy starts.
 */
export type PosterTileExtras = {
  onLongPress?: (node: View | null) => void;
  onPressOut?: () => void;
  accessibilityActions?: AccessibilityActionInfo[];
  onAccessibilityAction?: (event: AccessibilityActionEvent) => void;
  accessibilityHint?: string;
  /** A small label on the tile's top-left corner: the rank in a pool editor, `#3`. */
  badge?: string | null;
  /** The lifted tile's own slot, which the floating copy stands in for. */
  hidden?: boolean;
  /** Where a tile moves to make room, from its own place. */
  shift?: { x: number; y: number } | null;
};

/**
 * The same three-across wall as `PosterGrid`, **virtualised**, for a wall with no upper
 * bound (2026-09-16).
 *
 * `PosterGrid` draws every tile it is given into whatever scroller holds it, which is
 * right for the walls that are bounded by construction — For You's page, a profile's top
 * titles, a title's Similar tab. It was wrong for the Collection, which is as long as a
 * reader's library: a 688-title Letterboxd import mounted 688 tiles, each with its own
 * press animation, elevated frame and decoded image, and scrolling it lagged on the
 * device. This draws only the rows near the viewport and recycles the rest.
 *
 * It is a separate component rather than a mode of `PosterGrid` because it owns its own
 * scroller: a virtualised list nested inside a parent `ScrollView` measures its window as
 * its entire content and virtualises nothing. The caller gives it a flexing parent.
 *
 * **The tile is the same `Tile`**, so a wall drawn this way and one drawn by `PosterGrid`
 * cannot drift in size, label, chip or press feel. The gaps are the same too: every cell
 * is one third of the row, and the tile is aligned to the start, the centre or the end of
 * its third. With three tiles of `cardWidth` and two gaps filling the row exactly, that
 * places each gap at precisely `gap` — the arithmetic `PosterGrid` gets from `flexWrap`.
 */
export function PosterGridList({
  tiles,
  onPressTile,
  paddingTop = 0,
  paddingBottom = 0,
  header,
  listRef,
  extraData,
  scrollEnabled,
  onScroll,
  tileExtras,
}: PosterGridListProps) {
  const styles = useStyles();
  const { width } = useWindowDimensions();
  const { columns, gap } = theme.layout.posterGrid;

  const cardWidth = Math.floor(
    (width - theme.layout.gutter * 2 - gap * (columns - 1)) / columns,
  );

  return (
    <FlashList
      ref={listRef}
      data={tiles}
      numColumns={columns}
      // With the palette, so tiles drawn by renderItem repaint on an appearance change.
      extraData={[extraData, styles]}
      scrollEnabled={scrollEnabled}
      onScroll={onScroll}
      scrollEventThrottle={onScroll ? 16 : undefined}
      keyExtractor={(tile) => tile.id}
      // A sort or a filter replaces the data, and FlashList 2 would otherwise scroll to
      // keep whichever tile was first on screen in place — a jump to somewhere mid-wall
      // under a reader who only changed the order. A plain ScrollView kept the offset,
      // which is what this wall has always done.
      maintainVisibleContentPosition={GRID_POSITION}
      // Out to the screen's edges through the content's own gutter padding, which is
      // still inside the scroller's bounds, so every control in it stays touchable.
      ListHeaderComponent={header ? <View style={styles.fullBleed}>{header}</View> : null}
      contentContainerStyle={{
        paddingHorizontal: theme.layout.gutter,
        paddingTop,
        paddingBottom,
      }}
      renderItem={({ item, index }) => (
        <View
          style={[
            styles.gridCell,
            { paddingBottom: gap },
            index % columns === 0
              ? styles.cellStart
              : index % columns === columns - 1
                ? styles.cellEnd
                : styles.cellCentre,
          ]}
        >
          {tileExtras ? (
            <LiftableTile
              tile={item}
              width={cardWidth}
              onPress={() => onPressTile(item)}
              extras={tileExtras(item, index)}
            />
          ) : (
            <Tile tile={item} width={cardWidth} onPress={() => onPressTile(item)} />
          )}
        </View>
      )}
    />
  );
}

/**
 * A wall tile that can be lifted (#318): the ordinary `Tile`, inside a view the long-press
 * hands to the caller to measure, moved out of the way or hidden while another is held.
 * Recycled with its cell, which is fine: the ref names whichever tile the cell draws now.
 */
function LiftableTile({
  tile,
  width,
  onPress,
  extras,
}: {
  tile: PosterTile;
  width: number;
  onPress: () => void;
  extras: PosterTileExtras | undefined;
}) {
  const styles = useStyles();
  const node = useRef<View>(null);
  // Eased to its place while another title is held over it, rather than jumped there.
  const offset = useMakeRoom(extras?.shift, tile.id);
  return (
    <Animated.View
      ref={node}
      collapsable={false}
      style={[
        { transform: offset.getTranslateTransform() },
        extras?.hidden ? styles.hiddenTile : null,
      ]}
    >
      <Tile
        tile={tile}
        width={width}
        onPress={onPress}
        onLongPress={extras?.onLongPress ? () => extras.onLongPress?.(node.current) : undefined}
        onPressOut={extras?.onPressOut}
        accessibilityActions={extras?.accessibilityActions}
        onAccessibilityAction={extras?.onAccessibilityAction}
        accessibilityHint={extras?.accessibilityHint}
        badge={extras?.badge}
      />
    </Animated.View>
  );
}

/**
 * The lifted copy of a tile (#318): the same `Tile`, drawn over the wall while the reader
 * holds it. Never pressable — the finger is already on it, and it is not in the
 * accessibility tree, because the original stays there with its own actions.
 */
export function PosterTileCopy({
  tile,
  width,
  badge,
}: {
  tile: PosterTile;
  width: number;
  badge?: string | null;
}) {
  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Tile tile={tile} width={width} onPress={() => {}} badge={badge} />
    </View>
  );
}

const GRID_POSITION = { disabled: true } as const;

/**
 * One poster as a button.
 *
 * The label carries the title, the year and the score, because the tile shows
 * the first two nowhere and the third only as a two-character chip. A grid of
 * unlabelled images is the classic way to make a screen unusable without sight.
 */
function Tile({
  tile,
  width,
  onPress,
  onLongPress,
  onPressOut,
  onToggleSave,
  onDismiss,
  accessibilityActions,
  onAccessibilityAction,
  accessibilityHint,
  badge,
  saveLabels,
  priority,
  artStyle,
}: {
  tile: PosterTile;
  width: number;
  onPress: () => void;
  onLongPress?: () => void;
  onPressOut?: () => void;
  onToggleSave?: () => void;
  onDismiss?: () => void;
  accessibilityActions?: AccessibilityActionInfo[];
  onAccessibilityAction?: (event: AccessibilityActionEvent) => void;
  accessibilityHint?: string;
  /** A rank label on the top-left corner (#318's pool editor). */
  badge?: string | null;
  /** The bookmark's words, where they differ from For You's (the Feed's rails). */
  saveLabels?: SaveLabels;
  /** Passed to the artwork's loader; see `PosterGrid`'s `prioritizeFirstScreen`. */
  priority?: 'high' | 'low';
  /** A transform for the art alone (§68 tilt); the press target keeps its square box. */
  artStyle?: ViewStyle;
}) {
  const styles = useStyles();
  const { score } = tile;
  const average = tile.scoreSource === 'average';
  const feedTile=HONEY && saveLabels===FEED_SAVE_LABELS;
  const corner=HONEY ? !onDismiss : Boolean(tile.scoreCorner) && tile.season==null && !onToggleSave && !onDismiss;
  /**
   * **The wall is the app's most-pressed surface** (founder premium pass, 2026-09-08).
   *
   * For You, Collection's wall and every poster shelf are the same tile, and opening a
   * title from one of them is the commonest tap in the product. The opacity change alone
   * is what a *link* does; the scale is what makes a piece of artwork feel like an object
   * that was pushed.
   */
  const press = usePressScale();

  return (
    <Animated.View style={press.pressStyle}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={
          badge
            ? `${badge}, ${labelFor(tile, saveLabels?.state)}`
            : labelFor(tile, saveLabels?.state)
        }
        accessibilityHint={accessibilityHint}
        accessibilityActions={accessibilityActions}
        onAccessibilityAction={onAccessibilityAction}
        onPress={onPress}
        onLongPress={onLongPress}
        onPressIn={press.onPressIn}
        onPressOut={() => {
          press.onPressOut();
          onPressOut?.();
        }}
        style={({ pressed }) => [{ width }, pressed && styles.pressed]}
      >
        <ArtFrame style={artStyle}>
        <Poster
          uri={tile.posterUri}
          title={tile.title}
          blurhash={tile.blurhash}
          width={width}
          priority={priority}
        />
        {badge ? (
          <View
            style={styles.rankBadge}
            testID="poster-rank-badge"
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
          >
            <Text variant="caption" tone="inverse" allowFontScaling={false} numberOfLines={1} style={styles.rankInk}>
              {badge}
            </Text>
          </View>
        ) : null}
        {score != null && average && tile.season == null ? (
          // The season average: the shared outlined badge, `SN AVG 8.7` (FU1113-B).
          <SeasonAverageBadge
            score={score}
            style={corner ? styles.honeyCorner : styles.chipPosition}
            testID="poster-average-pill"
          />
        ) : score != null ? (
          <View
            // Explicit scores are filled. The season label inverts the same pair.
            style={[styles.chip, tile.season != null && styles.seasonChip, corner && styles.honeyChip]}
            testID={tile.season != null ? 'poster-season-pill' : 'poster-score-pill'}
            // Already in the label above, and a chip that announces itself
            // separately makes every tile two stops instead of one.
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
          >
            <Text
              variant="caption"
              style={tile.season != null ? [styles.outlinedDigits,HONEY && styles.seasonScore] : corner ? styles.honeyScore : styles.filledDigits}
              allowFontScaling={false}
              numberOfLines={1}
            >
              {tile.season != null ? seasonPillText(tile.season, score) : formatScore(score)}
            </Text>
          </View>
        ) : null}
        </ArtFrame>
      </Pressable>
      {/**
       * **The bookmark and the X sit beside the poster's press, not inside it**
       * (founder, final direction, 2026-11-03: correct 44pt targets).
       *
       * They used to be children of the poster's press with an 8pt slop each, so their
       * two 44pt targets overlapped by 12pt between the glyphs, and both were nested in
       * the press that opens the title. Now each is its own 44pt box in a column pinned to
       * the poster's corner: the boxes meet edge to edge and neither can open the title.
       * The glyphs are production's, 28pt and in the same corner; the X sits 12pt below
       * the bookmark rather than 4pt, which is what two whole 44pt boxes cost.
       */}
      {onToggleSave || onDismiss ? (
        <View style={[styles.corner,(feedTile|| (corner&&score!=null)) && {top:undefined,bottom:0}]} pointerEvents="box-none">
          {onToggleSave ? (
            <PosterSaveButton
              saved={Boolean(tile.saved)}
              title={tile.title}
              labels={saveLabels}
              onPress={onToggleSave}
            />
          ) : null}
          {onDismiss ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Not interested in ${tile.title}`}
              accessibilityHint="Removes it from your recommendations"
              onPress={onDismiss}
              // Quiet rather than Maroon: dismissal is an exit, not the primary act of the
              // wall.
              style={[styles.cornerAction, HONEY && styles.pairLower]}
              testID="poster-dismiss"
            >
              {({ pressed }) => (
                <View
                  style={[
                    styles.dismiss,
                    HONEY && styles.lightControl,
                    pressed && styles.pressed,
                  ]}
                  testID="poster-dismiss-glyph"
                >
                  <Ionicons name="close" size={HONEY ? LIGHT_GLYPH : 16} color={brand.parchment} />
                </View>
              )}
            </Pressable>
          ) : null}
        </View>
      ) : null}
    </Animated.View>
  );
}

/** The art's own frame when it is turned (§68 tilt); a straight tile adds no view at all. */
function ArtFrame({ style, children }: { style?: ViewStyle; children: React.ReactNode }) {
  return style ? (
    // Let the upright button own all hits, even where a corner paints over its neighbour.
    <View pointerEvents="none" style={style} testID="poster-tilted-art">
      {children}
    </View>
  ) : (
    <>{children}</>
  );
}

export type SaveLabels = {
  add: (title: string) => string;
  remove: (title: string) => string;
  /** How the tile's own label says the title is saved. */
  state: string;
};

const FOR_YOU_SAVE_LABELS: SaveLabels = {
  add: (title) => `Save ${title} to watchlist`,
  remove: (title) => `Remove ${title} from watchlist`,
  state: 'saved',
};

/**
 * The Feed's words (founder, 2026-11-22): the Feed shows somebody else's activity, so the
 * control says whose watchlist it writes to.
 */
export const FEED_SAVE_LABELS: SaveLabels = {
  add: (title) => `Add ${title} to your watchlist`,
  remove: (title) => `Remove ${title} from your watchlist`,
  state: 'in your watchlist',
};

export type PosterSaveButtonProps = {
  /** The READER's state: whether the title is on their own watchlist. */
  saved: boolean;
  title: string;
  onPress: () => void;
  labels?: SaveLabels;
  testID?: string;
};

/**
 * **The bookmark on a poster** (For You's tile, and since 2026-11-22 every title poster in
 * the Feed): a 44pt target, the 28pt Maroon square in its top-right corner, the glyph
 * filled when the reader has the title saved.
 *
 * **Saving is a state change, so it pulses and it buzzes** (2026-09-08). The glyph swap
 * happens between two frames: `bookmark-outline` becomes `bookmark` with no moment at
 * which anything moved, so on a device the change is something a reader notices a beat
 * later rather than something they see happen. One small pulse plus the lightest haptic is
 * what turns it into an acknowledgement.
 *
 * **On the way on only.** `usePulse` gets the *new* state, and celebrating the removal of a
 * bookmark would be the app disagreeing with the reader. The haptic fires either way,
 * because both directions are the reader having done something.
 *
 * It is its own press, never a child of the poster's, so it cannot open the title; the
 * caller places it beside the poster's press, in the poster's corner.
 */
export function PosterSaveButton({
  saved,
  title,
  onPress,
  labels = FOR_YOU_SAVE_LABELS,
  testID = 'poster-save',
}: PosterSaveButtonProps) {
  const theme = useTheme();
  const styles = useStyles();
  const bookmark = useSavePress(saved, onPress);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: saved }}
      accessibilityLabel={saved ? labels.remove(title) : labels.add(title)}
      onPress={bookmark.press}
      style={[styles.cornerAction, HONEY && styles.pairUpper]}
      testID={testID}
    >
      {({ pressed }) => (
        <Animated.View
          style={[
            styles.save,
            HONEY && styles.lightControl,
            pressed && styles.pressed,
            bookmark.pulseStyle,
          ]}
          testID={`${testID}-glyph`}
        >
          <Ionicons
            name={saved ? 'bookmark' : 'bookmark-outline'}
            size={HONEY ? LIGHT_GLYPH : 16}
            color={HONEY ? brand.parchment : theme.text.inverse}
          />
        </Animated.View>
      )}
    </Pressable>
  );
}

/**
 * A season's compact name on its pill: `S1`, `S10`, and `SP` for Specials (TMDB's season
 * 0), which a bare `S0` would leave a reader to decode.
 */
/** The save's haptic, add pulse and single write: shared by the corner save and the Honey feed row. */
function useSavePress(saved: boolean, onPress: () => void) {
  const pulse = usePulse();
  return {
    pulseStyle: pulse.pulseStyle,
    press: () => {
      hapticSelection();
      if (!saved) pulse.pulse();
      onPress();
    },
  };
}
/** Honey feed row Save: a row glyph with the corner save's feedback and FEED_SAVE_LABELS. */
export function RowSaveButton({
  saved,
  title,
  onPress,
  style,
  testID,
  children,
}: {
  saved: boolean;
  title: string;
  onPress: () => void;
  style: React.ComponentProps<typeof View>['style'];
  testID?: string;
  children?: React.ReactNode;
}) {
  const theme = useTheme();
  const styles = useStyles();
  const bookmark = useSavePress(saved, onPress);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: saved }}
      accessibilityLabel={saved ? FEED_SAVE_LABELS.remove(title) : FEED_SAVE_LABELS.add(title)}
      onPress={bookmark.press}
      style={({ pressed }) => [style, pressed && styles.pressed]}
      testID={testID}
    >
      <Animated.View style={bookmark.pulseStyle}>
        <Ionicons
          name={saved ? 'bookmark' : 'bookmark-outline'}
          size={theme.layout.icon.sm}
          color={saved ? theme.semantic.action : theme.text.secondary}
        />
      </Animated.View>
      {children}
    </Pressable>
  );
}
export const seasonPillLabel = (season: number) => (season === 0 ? 'SP' : `S${season}`);

/**
 * A season pill's whole text: `S1 - 9.8`, exactly one space either side of a hyphen-minus
 * (founder spec §7, 2026-11-13). The one place the format is written, so the pill and its
 * tests cannot drift apart.
 */
export const seasonPillText = (season: number, score: number) =>
  `${seasonPillLabel(season)} - ${formatScore(score)}`;

/**
 * **A season average's badge text: `SN AVG 9.4`** (FU1113-B). It replaces `AVG 9.4`, which
 * read as a generic average; "SN" says it is the mean of the reader's *season* rankings.
 * The one place the format is written, so every badge and its tests agree.
 */
export const seasonAverageBadgeText = (score: number) => `SN AVG ${formatScore(score)}`;

/**
 * **A season average, said aloud: one order everywhere** (design-system v3 A.2 #18).
 * `[name, ]Season average, X out of 10`: what the number is, then the number. The name leads
 * only where the badge is its own element in a row (`TitleRowActions`), so the reader knows
 * which title it belongs to.
 */
export const seasonAverageLabel = (score: number, name?: string) =>
  name
    ? `${name}, season average, ${formatScore(score)} out of 10`
    : `Season average, ${formatScore(score)} out of 10`;

export type SeasonAverageBadgeProps = {
  score: number;
  /** Positioning from the caller (a poster's corner); never the badge's own look. */
  style?: StyleProp<ViewStyle>;
  testID?: string;
  /** Makes the badge a button (a list row's score opens the title, as a circle does). */
  onPress?: () => void;
  /**
   * What a screen reader hears. Without `onPress` the badge is silent unless this is
   * given — a tile's label already carries the score; a list row's badge does not.
   */
  accessibilityLabel?: string;
};

/**
 * **The season-average badge, shared by every poster wall and list row** (FU1113-B).
 *
 * Outlined Maroon — a 1pt Maroon border and Maroon `SN AVG 9.4` on the raised white ground
 * — beside the explicit score's filled Maroon chip with light numerals, at the same height
 * (the border is inside the box, so the padding gives it back). The white ground is not
 * decoration: a hollow badge over poster art would put Maroon on whatever the poster is.
 *
 * **Compact, never full width.** It is sized by its text, which does not scale with the
 * reader's text size on a tile (the 2:3 artwork does not either), so the widest value,
 * `SN AVG 10.0`, fits a three-across tile on a 320pt phone with its 4pt insets.
 */
export function SeasonAverageBadge({
  score,
  style,
  testID = 'season-average-badge',
  onPress,
  accessibilityLabel,
}: SeasonAverageBadgeProps) {
  const styles = useStyles();
  // On a tile the tile's own label says the score, so the badge is silent there; a list
  // row's badge is the only place the number is, so given a label it states it.
  const spoken = !onPress && accessibilityLabel != null;
  const badge = (
    <View
      style={[styles.chip, styles.averageChip, onPress ? null : style]}
      testID={testID}
      accessible={spoken || undefined}
      accessibilityRole={spoken ? 'text' : undefined}
      accessibilityLabel={spoken ? accessibilityLabel : undefined}
      accessibilityElementsHidden={!onPress && !spoken}
      importantForAccessibility={onPress || spoken ? 'auto' : 'no-hide-descendants'}
    >
      <Text variant="caption" style={[styles.outlinedDigits, HONEY && styles.seasonScore]} allowFontScaling={false} numberOfLines={1}>
        {seasonAverageBadgeText(score)}
      </Text>
    </View>
  );
  if (!onPress) return badge;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? seasonAverageLabel(score)}
      onPress={onPress}
      // The badge is about 24pt tall; the slop lifts it to the 44pt target.
      hitSlop={theme.space[3]}
      style={({ pressed }) => [style, pressed && styles.pressed]}
    >
      {badge}
    </Pressable>
  );
}

const labelFor = (tile: PosterTile, savedWord = 'saved') => {
  const parts = [tile.title];
  // A season tile is titled by its show, and its pill is hidden from the screen reader, so
  // the spoken name says which season it opens (Codex review, 2026-11-17).
  if (tile.season != null) parts.push(`season ${tile.season}`);
  if (tile.year) parts.push(String(tile.year));
  // A season average says so before its number, so the two kinds of score are told apart
  // by ear as they are by eye (WS-TVC).
  if (tile.score != null && tile.scoreSource === 'average') {
    const n = tile.rankedSeasonCount ?? 0;
    parts.push(`average of ${n} ranked ${n === 1 ? 'season' : 'seasons'}`);
  }
  if (tile.score != null) parts.push(`scored ${formatScore(tile.score)} out of 10`);
  if (tile.rankedPosition != null) parts.push(`ranked number ${tile.rankedPosition}`);
  // Announced on the tile as well as on its own control, because "Saved" is state a
  // sighted reader gets from a filled glyph they can see without touching anything.
  if (tile.saved) parts.push(savedWord);
  return parts.join(', ');
};

const useStyles = createThemedStyles((theme) => ({
  shelf: { gap: theme.space[2] },
  shelfRow: { paddingHorizontal: theme.layout.gutter, paddingVertical: theme.space[1] },
  tiltedRow: { paddingTop: TILT_ROOM, paddingBottom: TILT_ROOM_BELOW },
  // The clip is the viewport's edge (`inset`), never the content's: see `PosterRail`.
  railViewport: { overflow: 'hidden', flexGrow: 0 },
  // Only the vertical room for the press scale; the side inset is the viewport's margin.
  railRow: { paddingVertical: theme.space[1] },
  // Parchment, the colour a poster with no artwork already is.
  railPlaceholder: {
    borderRadius: theme.radius.control,
    backgroundColor: theme.surface.sunken,
  },
  grid: { gap: theme.space[2] },
  gridRows: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingHorizontal: theme.layout.gutter,
  },
  // The width of the cell FlashList sized, never a flex share of it: a cell's height is
  // measured, and a flexing child would measure against the row instead of its tile.
  gridCell: { width: '100%' },
  fullBleed: { marginHorizontal: -theme.layout.gutter },
  cellStart: { alignItems: 'flex-start' },
  cellCentre: { alignItems: 'center' },
  cellEnd: { alignItems: 'flex-end' },
  // A 44pt-wide column on the poster's corner, holding one 44pt box per action.
  corner: { position: 'absolute', top: 0, right: 0, width: theme.layout.minTapTarget },
  // Each box is the whole target. The glyph sits in its top-right corner, 4pt in from the
  // poster's edge, as it always has.
  cornerAction: {
    width: theme.layout.minTapTarget,
    height: theme.layout.minTapTarget,
    alignItems: 'flex-end',
    justifyContent: 'flex-start',
    paddingTop: theme.space[1],
    paddingRight: theme.space[1],
  },
  save: {
    width: 28,
    height: 28,
    borderRadius: theme.radius.control,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: theme.semantic.action,
  },
  // Beneath the bookmark, same size, same corner column. Ink at 60% rather than
  // Maroon: the bookmark is the wall's invitation and this is its way out, and two
  // Maroon squares stacked would read as one two-part control.
  dismiss: {
    width: 28,
    height: 28,
    borderRadius: theme.radius.control,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: inkAlpha(0.6),
  },
  /**
   * **Lighter corner controls** (§68 D, new layout). Preview 12 repeated two solid 28pt
   * squares, Maroon and 60% ink, on every For You poster. Now each is a 24pt rounded square of the
   * same translucent ink with a Parchment glyph: still readable on white or black art (the
   * glyph sits on the disc, not on the poster), lighter to look at down a grid. The touch
   * areas are unchanged: two separate 44pt boxes, stacked, neither overlapping the other.
   */
  lightControl: {
    width: LIGHT_DISC,
    height: LIGHT_DISC,
    borderRadius: 6,
    backgroundColor: inkAlpha(0.55),
  },
  // Four points of daylight between the circles, with full independent hit areas.
  pairUpper: { justifyContent: 'flex-end', paddingTop: 0, paddingBottom: 2 },
  pairLower: { justifyContent: 'flex-start', paddingTop: 2 },
  // Where a tile's score sits: its bottom-right corner, 4pt in.
  chipPosition: { position: 'absolute', right: theme.space[1], bottom: theme.space[1] },
  chip: {
    position: 'absolute',
    right: theme.space[1],
    bottom: theme.space[1],
    minWidth: 34,
    paddingHorizontal: theme.space[1],
    paddingVertical: 2,
    borderRadius: theme.radius.control,
    alignItems: 'center',
    backgroundColor: theme.semantic.score,
  },
  filledDigits: { color: theme.semantic.scoreInk },
  outlinedDigits: { color: theme.semantic.score },
  seasonChip: {
    backgroundColor: theme.semantic.scoreInk,
    borderWidth: 1,
    borderColor: theme.semantic.score,
    // The border is inside the box, so the padding gives it back to keep the height.
    paddingVertical: 1,
  },
  /** The opaque ground keeps the outlined average legible over artwork. */
  averageChip: {
    // The badge's own box; a caller positions it (`chipPosition` on a tile).
    position: 'relative',
    right: 0,
    bottom: 0,
    alignSelf: 'flex-start',
    backgroundColor: theme.surface.raised,
    borderWidth: 1,
    borderColor: theme.semantic.score,
    paddingVertical: 1,
  },
  pressed: { opacity: 0.7 },
  /** The lifted tile's own slot: the floating copy is drawn in its place (#318). */
  hiddenTile: { opacity: 0 },
  rankInk: { color: brand.parchment },
  honeyCorner: { position: 'absolute', top: 5, right: 5, bottom: undefined, paddingVertical: 2 },
  honeyChip: {
    top: 5,
    right: 5,
    bottom: undefined,
    minWidth: 40,
    paddingVertical: 3,
  },
  // P17: the grid's corner score in the same score face and pair as every badge.
  seasonScore:{fontFamily:theme.typography.score.fontFamily},
  honeyScore: {
    fontSize: 15,
    lineHeight: 18,
    fontFamily: theme.typography.score.fontFamily,
    color: theme.semantic.scoreInk,
    includeFontPadding: false,
  },
  /** A pool editor's rank on the top-left corner, in ink so it never reads as a score. */
  rankBadge: {
    position: 'absolute',
    left: theme.space[1],
    top: theme.space[1],
    minWidth: 28,
    paddingHorizontal: theme.space[1],
    paddingVertical: 2,
    borderRadius: theme.radius.control,
    alignItems: 'center',
    backgroundColor: inkAlpha(0.72),
  },
}));
