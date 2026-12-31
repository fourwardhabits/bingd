import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import { Text } from '@/ui/components';
import { useTheme } from '@/ui/tokens';
import { restore } from './quick-drafts';
import { label, type Kind } from './quick-add';

export function QuickChoices({
  user,
  counts,
  onPick,
}: {
  user: string;
  counts: Record<Kind | 'skipped', number>;
  onPick: (kind: Kind) => void;
}) {
  const theme = useTheme();
  const [resume, setResume] = useState({ movie: 0, series: 0 });
  useEffect(() => {
    let alive = true;
    void Promise.all([restore(user, 'movie'), restore(user, 'series')]).then(([m, t]) => {
      if (alive) setResume({ movie: m.items.length, series: t.items.length });
    });
    return () => {
      alive = false;
    };
  }, [user, counts]);
  return (
    <>
      <View style={{ backgroundColor: theme.surface.raised, borderRadius: theme.radius.card }}>
        {(['movie', 'series'] as const).map((kind) => {
          const n = counts[kind],
            film = kind === 'movie';
          return (
            <Pressable
              key={kind}
              accessibilityRole="button"
              testID={'quick-' + kind}
              onPress={() => onPick(kind)}
              style={({ pressed }) => ({
                flexDirection: 'row',
                alignItems: 'center',
                gap: 12,
                padding: 16,
                opacity: pressed ? 0.6 : 1,
                borderBottomWidth: film ? 1 : 0,
                borderColor: theme.border.hairline,
              })}
            >
              <Ionicons
                name={film ? 'film-outline' : 'tv-outline'}
                size={22}
                color={theme.semantic.action}
              />
              <View style={{ flex: 1 }}>
                <Text variant="headline">
                  {film ? 'Quick Add Movies' : 'Quick Add TV Shows'}
                </Text>
                {n > 0 ? (
                  <Text variant="footnote" tone="action">
                    {n} {label(kind, n)} saved · Add more
                  </Text>
                ) : null}
                {resume[kind] > 0 ? (
                  <Text variant="footnote" tone="secondary">
                    Resume · {resume[kind]} selected
                  </Text>
                ) : null}
              </View>
              <Ionicons name="chevron-forward" size={16} color={theme.text.tertiary} />
            </Pressable>
          );
        })}
      </View>
      {counts.skipped > 0 ? (
        <Text variant="footnote" tone="secondary">
          {counts.skipped} already in your collection
        </Text>
      ) : null}
    </>
  );
}
