import { View, type StyleProp, type ViewStyle } from 'react-native';

import { BUCKET_LABEL, formatScore, type Bucket } from '@/features/collection/score';

import { createThemedStyles } from '../tokens';
import { displayScore, Text } from './Text';

/**
 * **The score as a large number beside the byline** (§68 A5, new layout).
 *
 * Preview 12 put a 17pt Honey pill in the upper right of the still, over the picture, with
 * font scaling off. The Cards design and §65.2 #02 put one large number beside the byline
 * instead: Maroon on Light, Cream on Dark (`role.scoreText`), tabular, 28pt, right-aligned,
 * scaling with the reader's text size. The still stays clear.
 *
 * A readout, not a control. It carries ScoreBadge's exact spoken words on one accessible
 * element, so the digits inside are not announced a second time.
 */
export function FeedScore({
  score,
  bucket,
  style,
  testID,
}: {
  score: number;
  bucket?: Bucket | null;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}) {
  const styles = useStyles();
  const value = formatScore(score);
  return (
    <View
      style={[styles.score, style]}
      accessible
      accessibilityRole="text"
      accessibilityLabel={
        bucket ? `${value} out of 10, ${BUCKET_LABEL[bucket]}` : `${value} out of 10`
      }
      testID={testID}
    >
      <Text variant="scoreDisplay" style={styles.digits} numberOfLines={1}>
        {displayScore(value)}
      </Text>
    </View>
  );
}

const useStyles = createThemedStyles((theme) => ({
  score: { alignItems: 'flex-end', justifyContent: 'flex-start', flexShrink: 0 },
  digits: { color: theme.role.scoreText, textAlign: 'right' },
}));
