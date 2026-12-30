import { View } from 'react-native';
import { Text } from '@/ui/components';
import { useTheme } from '@/ui/tokens';

export function RankReceipt({
  score,
  shown,
  placement,

  summary,
  moved,
}: {
  moved?: boolean;
  summary?: string;
  score: number;
  shown: number;
  placement: string;
}) {
  const theme = useTheme();

  return (
    <View style={{ marginHorizontal: theme.layout.gutter, gap: 4 }}>
      <View style={{ alignItems: 'center', flexDirection: 'row', gap: 16 }}>
        <Text
          testID="reveal-panel"
          numberOfLines={1}
          adjustsFontSizeToFit
          accessibilityLabel={summary ?? score.toFixed(1) + ' out of 10'}
          style={{
            maxWidth: '48%',
            fontFamily: theme.typography.score.fontFamily,
            fontSize: 82,
            lineHeight: 100,
            color: theme.semantic.action,
          }}
        >
          {shown.toFixed(1)}
        </Text>
        <View
          testID="receipt-rank"
          style={{ flex: 1, justifyContent: 'center', minHeight: 48 }}
        >
          {placement.trim() ? (
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <Text
                testID={moved ? 'reveal-movement' : 'receipt-placement'}
                style={{ flexShrink: 1 }}
                variant="headline"
                tone="action"
              >
                {placement.replace(' → ', ' →\n')}
              </Text>
            </View>
          ) : null}
          <Text tone="secondary">Your score</Text>
        </View>
      </View>
    </View>
  );
}
