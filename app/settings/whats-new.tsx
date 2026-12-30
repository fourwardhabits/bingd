import { Stack, useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { TourModal } from '@/features/whats-new/TourModal';
import { Button, Screen, Text } from '@/ui/components';
import { createThemedStyles } from '@/ui/tokens';

// Manual replay leaves completion and progress untouched, including on direct links.
export default function WhatsNewScreen() {
  const styles = useStyles();
  const router = useRouter();
  const [replaying, setReplaying] = useState(true);
  return (
    <Screen includeBottomInset edges={['left', 'right']}>
      <Stack.Screen
        options={{ headerShown: true, title: "What's new", headerBackTitle: 'Back' }}
      />
      {replaying ? (
        <TourModal
          visible
          onFinish={() => {
            setReplaying(false);
            if (router.canGoBack()) router.back();
          }}
        />
      ) : (
        <View style={styles.rest} testID="whats-new-rest">
          <Text variant="body" tone="secondary">
            A short tour of Search and Find for a Group.
          </Text>
          <Button
            label="Replay the tour"
            kind="secondary"
            onPress={() => setReplaying(true)}
            testID="whats-new-replay"
          />
        </View>
      )}
    </Screen>
  );
}

const useStyles = createThemedStyles((theme) => ({
  rest: {
    paddingHorizontal: theme.layout.gutter,
    paddingVertical: theme.space[4],
    gap: theme.space[4],
  },
}));
