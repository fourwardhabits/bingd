import { MastheadCap } from './MastheadCap';
import { router, type NativeStackHeaderProps } from 'expo-router';
import { Platform, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme, wineSurfaceTheme } from '../tokens';
import { AppHeader } from './AppHeader';
import { Text } from './Text';

// Keep artwork, onboarding and full-screen ranking flows in charge of their own bars.
const ownHeading = new Set([
  'settings',
  'settings/index',
  'settings/notifications',
  'settings/notification-preferences',
  'settings/privacy',
  'settings/account',
  'settings/import',
  'search/[category]',
  'awards/book',
  'u/[username]',
]);
export function usesMasthead(name: string) {
  return (
    ownHeading.has(name) ||
    name === 'settings' ||
    name.startsWith('settings/') ||
    ['group-picks', 'activity/[id]', 'activity/by/[userId]', 'lists/by/[userId]'].includes(name)
  );
}

export function StackMasthead({ navigation, route, options }: NativeStackHeaderProps) {
  const theme = useTheme();
  const masthead = wineSurfaceTheme('masthead', theme.scheme);
  const insets = useSafeAreaInsets();
  const title = ownHeading.has(route.name) ? '' : options.title;
  return (
    <View style={{ backgroundColor: theme.surface.base }}>
      <View
        style={{
          backgroundColor: masthead.surface.base,
          paddingLeft: insets.left,
          paddingRight: insets.right,
        }}
      >
        <MastheadCap
          height={Platform.OS === 'ios' && options.presentation === 'modal' ? 0 : insets.top}
        />
        <AppHeader
          back={{
            onPress: () =>
              navigation.canGoBack() ? navigation.goBack() : router.replace('/profile'),
          }}
          right={options.headerRight?.({ canGoBack: navigation.canGoBack() })}
        />
      </View>
      {title ? (
        <Text
          accessibilityRole="header"
          variant="title2"
          heading="page"
          style={{ marginHorizontal: theme.layout.gutter, marginTop: 16, marginBottom: 6 }}
        >
          {title}
        </Text>
      ) : null}
    </View>
  );
}
