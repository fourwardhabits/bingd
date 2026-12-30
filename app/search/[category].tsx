import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { ScrollView, View } from 'react-native';

import { useCurrentProfile } from '@/features/auth';
import { categoryById } from '@/features/search/categories';
import { useSearchCategory } from '@/features/search/use-search-category';
import { posterUri } from '@/lib/images';
import { EmptyState, PosterGrid, Screen, SkeletonRow, Text } from '@/ui/components';
import { createThemedStyles } from '@/ui/tokens';

/**
 * One Search category's shelf (§65.2 #03): On Repeat, Weekend Binge, Under 100 Minutes,
 * Desert Epics, Food Classics, or a genre from Browse genres.
 *
 * A pushed screen, so opening a title and coming Back returns here at the same scroll, and
 * Back again returns to Search with its query and position exactly as they were (the tab is
 * never unmounted). The shelf holds still across both: same key, same data.
 *
 * An empty personal shelf explains itself and offers the category named by `fallbackId`,
 * so it is never a dead end.
 */
export default function SearchCategoryScreen() {
  const styles = useStyles();
  const router = useRouter();
  const profile = useCurrentProfile();
  const { category: id } = useLocalSearchParams<{ category: string }>();
  const category = categoryById(String(id ?? ''));
  const shelf = useSearchCategory(category, profile.id);
  const fallback = category?.fallbackId ? categoryById(category.fallbackId) : null;

  const title = category?.title ?? 'Search';
  const body = (() => {
    if (!category) {
      return (
        <EmptyState
          kind="nothingYet"
          title="Not a category"
          body="Go back to Search to browse."
        />
      );
    }
    if (shelf.isPending) return <SkeletonRow count={4} />;
    if (shelf.isError) {
      return (
        <EmptyState
          kind="couldNotLoad"
          title="Could not load this shelf"
          body="Check your connection and try again."
          action={{ label: 'Try again', onPress: () => void shelf.refetch() }}
        />
      );
    }
    if (shelf.data.items.length === 0) {
      return (
        <EmptyState
          kind="nothingYet"
          title={`Nothing in ${category.title} yet`}
          body={category.emptyText ?? 'No titles match this shelf right now.'}
          action={
            fallback
              ? {
                  label: `See ${fallback.title}`,
                  onPress: () => router.replace(`/search/${fallback.id}`),
                }
              : undefined
          }
        />
      );
    }
    return (
      <PosterGrid
        tiles={shelf.data.items.map((item) => ({
          id: item.id,
          title: item.title,
          year: item.year,
          posterUri: posterUri(item.posterPath, 'card'),
        }))}
        onPressTile={(tile) => router.push(`/title/${tile.id}`)}
        prioritizeFirstScreen
      />
    );
  })();

  return (
    <Screen includeBottomInset edges={['left', 'right']}>
      <Stack.Screen options={{ headerShown: true, title:'', headerBackTitle: 'Back', headerBackButtonDisplayMode:'minimal' }} />
      <ScrollView contentContainerStyle={styles.page} testID="search-category-screen">
        {category ? (
          <View style={styles.intro}>
            <Text variant="title1" heading="page" accessibilityRole="header">{title}</Text>
            <Text variant="body" tone="secondary">
              {category.description}
            </Text>
          </View>
        ) : null}
        {body}
      </ScrollView>
    </Screen>
  );
}

const useStyles = createThemedStyles((theme) => ({
  page: { paddingVertical: theme.space[3], gap: theme.space[3] },
  intro: {gap:8,paddingTop:8, paddingHorizontal: theme.layout.gutter },
}));
