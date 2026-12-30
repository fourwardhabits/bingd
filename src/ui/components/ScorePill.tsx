import { View, type StyleProp, type ViewStyle } from 'react-native';

import { BUCKET_LABEL, formatScore, type Bucket } from '@/features/collection/score';

import { createThemedStyles } from '../tokens';
import { Text } from './Text';

/**
 * An opaque score over art. The provisional Ink and Cream pair reverses with appearance.
 *
 * A readout, not a control: it never takes a press, and it carries its own spoken value so
 * the frame it sits on can stay a single button.
 *
 * The poster grid's upper-right badge (`PosterWall` `honeyChip`) is the same rule at tile
 * size; this is the hero and text-block size.
 */
export function ScorePill({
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
      style={[styles.pill, style]}
      accessible
      accessibilityRole="text"
      // ScoreBadge's exact words, so a screen reader hears one score the same way everywhere.
      accessibilityLabel={bucket ? `${value} out of 10, ${BUCKET_LABEL[bucket]}` : `${value} out of 10`}
      testID={testID}
    >
      <Text variant="headline" allowFontScaling={false} style={styles.digits}>
        {value}
      </Text>
    </View>
  );
}

const useStyles = createThemedStyles((theme) => ({
  pill: {
    minWidth: 48,
    paddingHorizontal: theme.space[2],
    paddingVertical: 3,
    borderRadius: theme.radius.control,
    backgroundColor: theme.semantic.score,
    alignItems: 'center',
    justifyContent: 'center',
    ...theme.elevation.e1,
  },
  digits: {
    color: theme.semantic.scoreInk,
    fontVariant: ['tabular-nums'],
  },
}));
