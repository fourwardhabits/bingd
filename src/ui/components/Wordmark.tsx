import { createThemedStyles } from '../tokens';
import { HONEY } from '../tokens/wine';
import { Text } from './Text';

export type WordmarkProps = {
  size?: 'sm' | 'md' | 'lg';
};

const VARIANT = {
  sm: 'title2',
  md: 'title1',
  lg: 'display',
} as const;

export function Wordmark({ size = 'md' }: WordmarkProps) {
  const styles = useStyles();
  return (
    <Text variant={VARIANT[size]} style={styles.wordmark}>
      {HONEY ? <>bingd<Text variant={VARIANT[size]} style={styles.period}>.</Text></> : 'bingd.'}
    </Text>
  );
}

const useStyles = createThemedStyles((theme) => ({
  // Brand roles (§65.3): Wine on Light, cream with a tan period on maroon, Maroon on Paper.
  period: { color: theme.role.wordmarkPeriod },
  wordmark: {
    color: theme.role.wordmark,
  },
}));
