import { Stack, useLocalSearchParams } from 'expo-router';
import { useCurrentProfile } from '@/features/auth';
import { Album } from '@/features/awards/v2/Album';
import { Screen } from '@/ui/components';

export default function AwardBook() {
  const profile = useCurrentProfile();
  const { user, key } = useLocalSearchParams<{ user?: string; key?: string }>();
  if (!profile) return null;
  return (
    <Screen edges={['left', 'right']} includeBottomInset>
      <Stack.Screen options={{ headerShown: true, title: 'bingd.' }} />
      <Album viewerId={profile.id} userId={user || profile.id} award={key} />
    </Screen>
  );
}
