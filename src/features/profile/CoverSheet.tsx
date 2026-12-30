import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';

import { useDebounced } from '@/features/search/use-title-search';
import { backdropUri, posterUri } from '@/lib/images';
import { supabase } from '@/lib/supabase';
import {
  Button,
  DismissFooter,
  Poster,
  SearchField,
  Sheet,
  Text,
  TitleRow,
} from '@/ui/components';
import { createThemedStyles } from '@/ui/tokens';

import { useRankedFilmChoices } from './use-cover-candidates';
import { type CoverAvailability, type CoverSource } from './use-profile-cover';

type CoverHit = {
  id: string;
  kind: 'movie' | 'series';
  title: string;
  release_date: string | null;
  poster_path: string;
  backdrop_path?: string | null;
};

const MIN_QUERY = 2;

/**
 * Films and series from the catalogue, by title. The catalogue only: a cover is a
 * reference to a catalogue row (`set_profile_cover`), so a provider result that has never
 * been imported could not be chosen anyway. Seasons are left out (§65.2: "a film or
 * series"), as is anything without art to draw.
 */
export function useCoverSearch(input: string) {
  const query = useDebounced(input.trim());
  return useQuery({
    queryKey: ['cover-search', query],
    enabled: query.length >= MIN_QUERY,
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<CoverHit[]> => {
      const { data, error } = await supabase.rpc('search_titles', {
        p_query: query,
        p_limit: 25,
      });
      if (error) throw error;
      return ((data ?? []) as Partial<CoverHit & { kind: string }>[]).filter(
        (row): row is CoverHit =>
          (row.kind === 'movie' || row.kind === 'series') &&
          Boolean(row.poster_path) &&
          Boolean(row.id),
      );
    },
  });
}

export type CoverSheetProps = {
  userId: string;
  source: CoverSource;
  unsaved: boolean;
  hasChosen: boolean;
  /**
   * What the cover read said (L3m). `failed`: the current cover could not be read, so the
   * sheet says so and offers Try again rather than calling it automatic.
   */
  availability?: CoverAvailability;
  onRetry?: () => void;
  onChoose: (choice: CoverDraft) => void;
  onClose: () => void;
};

export type CoverDraft = { id: string; uri: string | null } | null;

/** The editor owns the draft. Closing this picker never writes the profile. */
export function CoverSheet({
  userId,
  source,
  unsaved,
  hasChosen,
  availability = 'supported',
  onRetry,
  onChoose,
  onClose,
}: CoverSheetProps) {
  const styles = useStyles();
  const [input, setInput] = useState('');
  const search = useCoverSearch(input);
  const choices = useRankedFilmChoices(userId);
  const choose = (id: string | null, backdrop?: string | null, poster?: string | null) => {
    onChoose(
      id
        ? { id, uri: backdropUri(backdrop, 'hero') ?? posterUri(poster, 'card') ?? null }
        : null,
    );
    onClose();
  };

  const showSearch = input.trim().length >= MIN_QUERY;
  return (
    <Sheet
      visible
      onClose={onClose}
      label="Profile cover"
      size="standard"
      footer={<DismissFooter onPress={onClose} />}
    >
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.body}>
        <View style={styles.head}>
          <Text variant="title2">Profile cover</Text>
          <Text variant="footnote" tone="secondary" testID="cover-sheet-source">
            {availability === 'failed'
              ? 'Could not check your current cover. Check your connection and try again.'
              : unsaved
                ? 'Preview only. Tap Save in Edit Profile to share your new cover.'
                : source === 'chosen'
                  ? 'You chose this cover. Visitors who can see your profile see it too.'
                : 'Automatic: the first title in your Top ranked with art, or a plain backdrop.'}
          </Text>
          {availability === 'failed' && onRetry ? (
            <Button
              label="Try again"
              kind="secondary"
              size="sm"
              fit
              onPress={onRetry}
              testID="cover-retry"
            />
          ) : null}
          {hasChosen ? (
            <Button
              label="Reset to automatic"
              kind="secondary"
              size="sm"
              fit
              onPress={() => void choose(null)}
              testID="cover-reset"
            />
          ) : null}
        </View>

        {choices.length ? (
          <View style={styles.group}>
            <Text variant="headline">From your Top ranked</Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.row}
            >
              {choices.map((entry) => (
                <Pressable
                  key={entry.mediaItemId}
                  accessibilityRole="button"
                  accessibilityLabel={`Use ${entry.title} as your cover`}
                  onPress={() =>
                    void choose(entry.mediaItemId, entry.backdropPath, entry.posterPath)
                  }
                  testID={`cover-choice-${entry.mediaItemId}`}
                >
                  <Poster
                    uri={posterUri(entry.posterPath, 'card')}
                    title={entry.title}
                    width={72}
                  />
                </Pressable>
              ))}
            </ScrollView>
          </View>
        ) : null}

        <View style={styles.group}>
          <Text variant="headline">Any film or series</Text>
          <SearchField
            value={input}
            onChangeText={setInput}
            onClear={() => setInput('')}
            placeholder="Search by title"
            accessibilityLabel="Search films and series for a cover"
            returnKeyType="search"
            autoCorrect={false}
          />
        </View>

        {showSearch && search.isError ? (
          <Text variant="footnote" tone="secondary" style={styles.note}>
            Could not search right now. Check your connection and try again.
          </Text>
        ) : showSearch && search.data && search.data.length === 0 ? (
          <Text variant="footnote" tone="secondary" style={styles.note}>
            No films or series with artwork match that.
          </Text>
        ) : null}
        {showSearch
          ? (search.data ?? []).map((hit) => (
              <TitleRow
                key={hit.id}
                title={hit.title}
                year={hit.release_date ? Number(hit.release_date.slice(0, 4)) : null}
                secondary={hit.kind === 'movie' ? 'Film' : 'Series'}
                posterUri={posterUri(hit.poster_path)}
                accessibilityHint="Uses it as your cover"
                divided
                onPress={() => void choose(hit.id, hit.backdrop_path, hit.poster_path)}
              />
            ))
          : null}
      </ScrollView>
    </Sheet>
  );
}

const useStyles = createThemedStyles((theme) => ({
  body: { paddingBottom: theme.space[4], gap: theme.space[4] },
  head: {
    paddingHorizontal: theme.layout.gutter,
    paddingTop: theme.space[2],
    gap: theme.space[2],
  },
  group: { paddingHorizontal: theme.layout.gutter, gap: theme.space[2] },
  row: { gap: theme.space[2] },
  note: { paddingHorizontal: theme.layout.gutter },
}));
