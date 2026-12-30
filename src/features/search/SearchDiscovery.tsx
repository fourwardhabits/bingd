import { HONEY } from '@/ui/tokens/wine';
import { backdropUri } from '@/lib/images';
import { useDiscovery } from './use-search-category';
import { Ionicons } from '@expo/vector-icons';
import { Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';

import { useTrending, type TrendingItem } from '@/features/trending/use-trending';
import { SectionHeader, Text } from '@/ui/components';
import { createThemedStyles, useTheme } from '@/ui/tokens';

import { BROWSE_GENRES, SEARCH_CATEGORIES, genreCategory } from './categories';
import { launchCategories, discoveryMix } from './category-order';
import { CARD_GAP, CategoryCard, PopularChip, categoryGrid } from './CategoryCard';
import { useCategoryArt } from './use-category-art';

/** Site v9 shows a short run of Popular chips; the full list is the Feed's Trending shelf. */
const POPULAR_CHIPS = 8;

/**
 * **What Search shows before anything is typed** (§65.2 #03), in the new layout:
 *
 *   Recent searches → Popular → Browse genres → Categories
 *
 * - **Recent** is one compact row while the field is idle and the full list while it is
 *   focused, with Clear kept. Without a history, start with discovery.
 * - **Popular** is the cached public Trending list the Feed already reads — provider
 *   popularity, labelled as such. Never search volume, and nobody's queries.
 * - **Categories** are catalogue rules and curated ids (`categories.ts`), each opening its
 *   own shelf. **Browse genres** is a fixed list so the row never reshuffles.
 *
 * The query engine, filters, immediate rank entry and people-only entry are untouched: this
 * replaces only the idle prompt, and only in the new layout.
 */
export function SearchDiscovery({
  viewerId,
  recent,
  expanded,
  onPickRecent,
  onClearRecent,
  onOpenTitle,
  onOpenCategory,
}: {
  viewerId?: string;
  recent: string[];
  /** The field has focus: the history opens out. */
  expanded: boolean;
  onPickRecent: (query: string) => void;
  onClearRecent: () => void;
  onOpenTitle: (mediaItemId: string) => void;
  onOpenCategory: (categoryId: string) => void;
}) {
  const styles = useStyles();
  const trending = useTrending();
  const popular = (trending.data?.items ?? []).slice(0, POPULAR_CHIPS);
  const art = useCategoryArt();
  const live = useDiscovery(viewerId);
  const shelves = HONEY ? discoveryMix(launchCategories(),id=>(live.data?.[id]?.length ?? 0) >= 15) : launchCategories();
  const { width, fontScale } = useWindowDimensions();
  const grid = categoryGrid(
    width,
    fontScale,
    SEARCH_CATEGORIES.map((category) => category.title),
  );

  return (
    <ScrollView
      contentContainerStyle={styles.page}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      testID="search-discovery"
    >
      {recent.length > 0 ? (
        <View style={styles.section} testID="search-recent">
          <SectionHeader
            editorial
            editorialSize="search"
            title="Recent searches"
            actionLabel="Clear"
            onPressAction={onClearRecent}
          />
          {expanded ? (
            recent.map((query) => (
              <RecentRow key={query} query={query} onPress={onPickRecent} />
            ))
          ) : (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={styles.recentChips}
              testID="search-recent-compact"
            >
              {recent.map((query) => (
                <Pressable
                  key={query}
                  accessibilityRole="button"
                  accessibilityLabel={`Search again for ${query}`}
                  onPress={() => onPickRecent(query)}
                  style={({ pressed }) => [styles.recentChip, pressed && styles.pressed]}
                >
                  <Text variant="caption" numberOfLines={1}>
                    {query}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>
          )}
        </View>
      ) : null}

      {/* Site v9: the cached Trending titles as wrapping outline chips above Categories,
          labelled Popular because that is what they are. */}
      {popular.length > 0 ? (
        <View style={styles.section} testID="search-popular">
          <SectionHeader editorial editorialSize="search" title="Popular" />
          <View style={styles.wrapRow} testID="search-popular-chips">
            {popular.map((item) => (
              <PopularChip
                key={item.mediaItemId}
                label={chipLabel(item, popular)}
                accessibilityLabel={item.year ? `${item.title}, ${item.year}` : item.title}
                onPress={() => onOpenTitle(item.mediaItemId)}
                testID={`search-popular-${item.mediaItemId}`}
              />
            ))}
          </View>
        </View>
      ) : null}

      {!HONEY ? <View style={styles.section} testID="search-genres">
        <SectionHeader editorial editorialSize="search" title="Browse genres" />
        <View style={styles.genres}>
          {BROWSE_GENRES.map((genre) => {
            const category = genreCategory(genre);
            return (
              <Pressable
                key={genre}
                accessibilityRole="button"
                accessibilityLabel={`${genre} titles`}
                onPress={() => onOpenCategory(category.id)}
                style={({ pressed }) => [styles.genre, pressed && styles.pressed]}
                testID={`search-genre-${genre}`}
              >
                <Text variant="caption">{genre}</Text>
              </Pressable>
            );
          })}
        </View>
      </View> : null}

      {/* Site v9: two image-led columns. The rules, names and shelves are the categories'
          own; each description is the card's hint and the shelf's own line. */}
      <View style={styles.section} testID="search-categories">
        <SectionHeader editorial editorialSize="search" title={HONEY ? 'bingd. Categories' : 'Categories'} />
        <View
          style={[styles.wrapRow, styles.grid]}
          testID={`search-categories-${grid.columns}-up`}
        >
          {shelves.map((category) => (
            <CategoryCard
              key={category.id}
              id={category.id}
              title={category.title}
              hint={category.description}
              art={category.backdropPath ? backdropUri(category.backdropPath) ?? undefined : art[category.id]}
              width={grid.card}
              still={grid.still}
              onPress={() => onOpenCategory(category.id)}
            />
          ))}
        </View>
      </View>
    </ScrollView>
  );
}

function RecentRow({ query, onPress }: { query: string; onPress: (query: string) => void }) {
  const theme = useTheme();
  const styles = useStyles();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Search again for ${query}`}
      onPress={() => onPress(query)}
      style={({ pressed }) => [styles.recentRow, pressed && styles.pressed]}
    >
      <Ionicons name="time-outline" size={theme.layout.icon.md} color={theme.text.tertiary} />
      <Text variant="body" numberOfLines={1} style={styles.recentText}>
        {query}
      </Text>
    </Pressable>
  );
}

/** A title as its chip says it: the year only where two Popular titles share a name. */
function chipLabel(item: TrendingItem, all: readonly TrendingItem[]) {
  const letters = Array.from(item.title);
  if (HONEY && letters.length > 23) return letters.slice(0, 23).join('').trimEnd() + '…';
  const shared = all.some((other) => other !== item && other.title === item.title);
  return shared && item.year ? `${item.title} (${item.year})` : item.title;
}

const useStyles = createThemedStyles((theme) => ({
  page: { paddingBottom: theme.space[6], gap: theme.space[5] },
  section: { gap: theme.space[2] },
  recentChips: { paddingHorizontal: theme.layout.gutter, gap: theme.space[2] },
  recentChip: {
    maxWidth: 200,
    paddingHorizontal: 14,
    minHeight: theme.layout.minTapTarget,
    justifyContent: 'center',
    borderRadius: theme.radius.full,
    backgroundColor: theme.surface.sunken,
  },
  recentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.space[3],
    minHeight: theme.layout.minTapTarget,
    paddingHorizontal: theme.layout.gutter,
  },
  recentText: { flex: 1 },
  wrapRow: {
    paddingHorizontal: theme.layout.gutter,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: theme.space[2],
  },
  grid: { gap: CARD_GAP },
  genres: {
    paddingHorizontal: theme.layout.gutter,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: theme.space[2],
  },
  genre: {
    minHeight: theme.layout.minTapTarget,
    paddingHorizontal: theme.space[3],
    justifyContent: 'center',
    borderRadius: theme.radius.full,
    // §68 D: lighter than the strong 1pt ring each genre had.
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.border.hairline,
    backgroundColor: theme.surface.raised,
  },
  pressed: { opacity: 0.7 },
}));
