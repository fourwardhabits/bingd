import { Pressable, type PressableProps } from 'react-native';

import { createThemedStyles, theme } from '../tokens';
import { Text } from './Text';

/**
 * **A text action** (§68 C): a word in the action colour, no box, a full 44pt target.
 * Profile's *Share profile* and *Invite friends* under the stats, where Preview 12 drew two
 * bordered buttons inside a card.
 */
export type TextActionProps = Omit<PressableProps, 'children' | 'style'> & {
  label: string;
  testID?: string;
};

export function TextAction({ label, disabled, ...rest }: TextActionProps) {
  const styles = useStyles();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={SLOP}
      {...rest}
      disabled={disabled}
      accessibilityState={{ ...rest.accessibilityState, disabled: Boolean(disabled) }}
      style={({ pressed }) => [styles.root, pressed && !disabled && styles.pressed]}
    >
      <Text variant="callout" style={styles.label}>
        {label}
      </Text>
    </Pressable>
  );
}

const SLOP = { left: theme.space[1], right: theme.space[1] };

const useStyles = createThemedStyles((theme) => ({
  root: {
    minHeight: theme.layout.minTapTarget,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: theme.space[3],
  },
  label: {
    fontFamily: theme.typography.headline.fontFamily,
    color: theme.semantic.action,
    textAlign: 'center',
  },
  pressed: { opacity: 0.7 },
}));
