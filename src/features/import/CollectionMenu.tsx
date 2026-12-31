import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from '@/ui/components';
import { useTheme } from '@/ui/tokens';
import { ProviderLogos } from './ProviderLogo';

const rows = [
  { icon: 'film-outline', label: 'Quick Add Movies', href: '/settings/import?quick=movie' },
  { icon: 'tv-outline', label: 'Quick Add TV Shows', href: '/settings/import?quick=series' },
  { icon: 'download-outline', label: 'Import from', href: '/settings/import' },
] as const;

type Destination = (typeof rows)[number]['href'];

export function CollectionMenu({ open }: { open: (href: Destination) => void }) {
  const theme = useTheme();
  return (
    <View
      style={{
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: theme.border.hairline,
        backgroundColor: theme.surface.raised,
        borderRadius: theme.radius.card,
        overflow: 'hidden',
      }}
    >
      {rows.map(({ icon, label, href }) => {
        const files = href === '/settings/import';
        return (
          <Pressable
            key={href}
            accessibilityRole="button"
            accessibilityLabel={files ? 'Import from Letterboxd or IMDb' : label}
            onPress={() => open(href)}
            style={({ pressed }) => ({
              flexDirection: 'row',
              alignItems: 'center',
              gap: theme.space[3],
              paddingHorizontal: theme.space[4],
              paddingVertical: theme.space[3],
              minHeight: theme.layout.rowMinHeight,
              opacity: pressed ? 0.7 : 1,
              borderBottomWidth: files ? 0 : 2 * StyleSheet.hairlineWidth,
              borderBottomColor: theme.border.hairline,
            })}
          >
            <Ionicons name={icon} size={theme.layout.icon.md} color={theme.semantic.action} />
            <Text variant="body" style={{ flex: 1 }}>
              {label}
            </Text>
            {files ? <ProviderLogos /> : null}
            <Ionicons
              name="chevron-forward"
              size={theme.layout.icon.sm}
              color={theme.text.tertiary}
            />
          </Pressable>
        );
      })}
    </View>
  );
}
