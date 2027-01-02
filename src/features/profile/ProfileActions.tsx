import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button } from '@/ui/components';
import { theme } from '@/ui/tokens';

export type ProfileActionsProps = {
  onShare: () => void;
  /** Invite friends for owners, the relationship for visitors, or just Share on a self URL. */
  trailing?: ReactNode;
  /** Original compact row in the legacy card layout. */
  compact?: boolean;
  /** The shared flat profile row allows entire buttons to wrap at large text sizes. */
  paired?: boolean;
};

export function ProfileActions({
  onShare,
  trailing,
  compact = false,
  paired = false,
}: ProfileActionsProps) {
  if (paired) {
    return (
      <View style={styles.compactRow} testID="profile-actions-pair">
        <View style={styles.slot}>
          <Button
            label="Share profile"
            kind="secondary"
            tone="secondary"
            size="sm"
            onPress={onShare}
            testID="profile-share"
          />
        </View>
        {trailing ? <View style={styles.slot}>{trailing}</View> : null}
      </View>
    );
  }
  if (compact) {
    return (
      <View style={styles.compactRow} testID="profile-actions-compact">
        <Button
          label="Share Profile"
          kind="secondary"
          size="sm"
          // 12pt sides, so the pair stays on one line inside the card on a 320pt phone.
          fit
          hitSlop={COMPACT_SLOP}
          onPress={onShare}
        />
        {trailing}
      </View>
    );
  }
  return (
    <View style={styles.row}>
      <View style={styles.half}>
        <Button label="Share Profile" kind="secondary" fit onPress={onShare} />
      </View>
      {trailing ? <View style={styles.half}>{trailing}</View> : null}
    </View>
  );
}

const COMPACT_PADDING =
  (theme.layout.minTapTarget - theme.layout.control.compactAction.visibleHeight) / 2;
const styles = StyleSheet.create({
  // Two equal halves rather than one button and a chip: they are different kinds of
  // thing, and equal weight is what stops the fill reading as the only real control.
  row: { flexDirection: 'row', gap: theme.space[2] },
  half: { flex: 1 },
  // Keep the 36pt outline compact and reserve its touch padding inside the parent.
  slot: { maxWidth: '100%', paddingVertical: COMPACT_PADDING },
  // Native wrapping uses the real available width and the actual system font scale.
  compactRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: theme.space[3],
  },
});

/** A small button is 36pt drawn; this is the rest of its 44pt target. */
export const COMPACT_SLOP = { top: 4, bottom: 4 } as const;
