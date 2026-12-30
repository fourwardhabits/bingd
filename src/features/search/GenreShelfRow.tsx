import { Ionicons } from '@expo/vector-icons';
import { Pressable, View } from 'react-native';

import type { SearchCategory } from './categories';
import { Text } from '@/ui/components';
import { createThemedStyles, useTheme } from '@/ui/tokens';

/**
 * **A typed genre's shelf, offered above the results** (§65.2 #03, new layout only).
 *
 * "sci fi", "sci-fi", "scifi" and "science fiction" all name one genre (`genreForQuery`), and
 * none of them is the title of anything: a reader typing a genre was shown the titles that
 * happened to contain the words, or nothing, and no way to the Science Fiction shelf that
 * Browse genres opens. This row is that way, to the same shelf (`/search/genre:…`), above the
 * titles the query also matched, or alone when it matched none.
 *
 * It wraps rather than truncates at large text sizes: the genre's name is the whole point of it.
 */
export function GenreShelfRow({
  shelf,
  onPress,
}: {
  shelf: SearchCategory;
  onPress: () => void;
}) {
  const theme = useTheme();
  const styles = useStyles();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Browse ${shelf.title}`}
      accessibilityHint={`Opens the ${shelf.title} shelf of films and series`}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
      testID="search-genre-browse"
    >
      <Ionicons
        name="albums-outline"
        size={theme.layout.icon.md}
        color={theme.semantic.action}
      />
      <View style={styles.text}>
        <Text variant="headline">{`Browse ${shelf.title}`}</Text>
        <Text variant="caption" tone="secondary">
          {shelf.description}
        </Text>
      </View>
      <Ionicons
        name="chevron-forward"
        size={theme.layout.icon.sm}
        color={theme.text.tertiary}
      />
    </Pressable>
  );
}

const useStyles = createThemedStyles((theme) => ({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.space[3],
    minHeight: theme.layout.minTapTarget,
    marginHorizontal: theme.layout.gutter,
    marginBottom: theme.space[2],
    paddingHorizontal: theme.space[4],
    paddingVertical: theme.space[3],
    borderRadius: theme.radius.card,
    backgroundColor: theme.surface.raised,
    borderWidth: 1,
    borderColor: theme.border.hairline,
  },
  text: { flex: 1, flexShrink: 1, gap: 2 },
  pressed: { opacity: 0.7 },
}));
