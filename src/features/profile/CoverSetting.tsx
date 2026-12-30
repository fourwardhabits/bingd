import { editorial } from '@/ui/tokens/color';
import { Image } from 'expo-image';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { SectionHeader, Text } from '@/ui/components';
import { createThemedStyles } from '@/ui/tokens';

import { CoverSheet, type CoverDraft } from './CoverSheet';
import { useCoverCandidates } from './use-cover-candidates';
import { resolveCover, useProfileCover } from './use-profile-cover';

// undefined keeps the stored choice, null drafts an automatic cover.
export function CoverSetting({
  userId,
  draft,
  onChange,
  disabled,
}: {
  userId: string;
  draft: CoverDraft | undefined;
  onChange: (value: CoverDraft | undefined) => void;
  disabled: boolean;
}) {
  const styles = useStyles();
  const candidates = useCoverCandidates(userId, true);
  const cover = useProfileCover(userId, candidates);
  const [open, setOpen] = useState(false);
  const preview =
    draft === undefined
      ? cover
      : draft === null
        ? resolveCover(null, candidates)
        : { source: 'chosen' as const, uri: draft.uri };
  const hasChosen = draft === undefined ? cover.hasChosen : draft !== null;

  if (cover.availability === 'unsupported' || cover.availability === 'unknown') return null;

  const failed = cover.availability === 'failed';
  return (
    <View style={styles.section} testID="cover-setting">
      <SectionHeader editorial title="Profile cover" />
      <View style={styles.body}>
        <View style={styles.preview} testID="cover-setting-preview">
          {preview.uri ? (
            <Image
              source={{ uri: preview.uri }}
              style={StyleSheet.absoluteFill}
              contentFit="cover"
              contentPosition="center"
              accessible={false}
              testID="cover-setting-art"
            />
          ) : (
            <View style={[StyleSheet.absoluteFill, styles.neutral]} />
          )}
          <Pressable
            testID="cover-setting-open"
            accessibilityRole="button"
            disabled={disabled}
            accessibilityLabel="Edit cover image"
            accessibilityHint="Choose a film, series or automatic cover"
            onPress={() => setOpen(true)}
            style={({ pressed }) => [styles.edit, { opacity: pressed || disabled ? 0.75 : 1 }]}
          >
            <Text variant="subhead" style={{ color: editorial.coverLabel, textAlign: 'center' }}>
              Edit cover image
            </Text>
          </Pressable>
        </View>
        {(failed || draft !== undefined) && (
          <Text variant="footnote" tone="secondary" testID="cover-setting-source">
            {failed
              ? 'Could not check your current cover.'
              : draft
                ? 'New cover preview. Tap Save to apply.'
                : 'Automatic cover preview. Tap Save to apply.'}
          </Text>
        )}
      </View>
      {open ? (
        <CoverSheet
          userId={userId}
          source={preview.source}
          unsaved={draft !== undefined}
          hasChosen={hasChosen}
          availability={cover.availability}
          onRetry={cover.retry}
          onChoose={(next) => {
            const current = cover.hasChosen ? cover.mediaItemId : null;
            onChange(!failed && (next?.id ?? null) === current ? undefined : next);
          }}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </View>
  );
}

const useStyles = createThemedStyles((theme) => ({
  edit: {
    position: 'absolute',
    right: 10,
    bottom: 10,
    maxWidth: '92%',
    minHeight: 44,
    justifyContent: 'center',
    paddingVertical: 6,
    paddingHorizontal: 14,
    backgroundColor: 'rgba(28,16,22,0.82)',
    borderRadius: 14,
  },
  section: { paddingTop: theme.space[5], gap: theme.space[1] },
  body: {
    paddingHorizontal: theme.layout.gutter,
    paddingTop: theme.space[3],
    gap: theme.space[3],
    alignItems: 'flex-start',
  },
  preview: {
    alignSelf: 'stretch',
    aspectRatio: 16 / 9,
    borderRadius: theme.radius.card,
    overflow: 'hidden',
  },
  neutral: { backgroundColor: theme.surface.sunken },
}));
