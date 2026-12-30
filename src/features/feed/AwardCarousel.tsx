import { useState } from 'react';
import { Sheet, SheetDone, Text } from '@/ui/components';
import { theme } from '@/ui/tokens';
import { Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { AwardBadge } from '@/features/awards/AwardBadge';
import { badgeFor } from '@/features/awards/badges';
import { FeedRail } from '@/ui/components/PosterWall';
import { FeedCard, type FeedCardProps } from './FeedCard';
import { FEED_CARD, feedCardInnerWidth } from './FeedPostSurface';
import type { FeedItem } from './use-feed';

type Props = Pick<
  FeedCardProps,
  'leading' | 'onPressActor' | 'timeLabel' | 'reaction' | 'onPressComments' | 'commentCount'
> & {
  items: FeedItem[];
  onPressAward: (item: FeedItem) => void;
};

/** Like grouped rankings, the first event owns one headline and one social row.
 * Each illustration opens the corresponding award. Only artwork scrolls. */
export function AwardCarousel({ items, onPressAward, ...card }: Props) {
  const { width } = useWindowDimensions();
  const [showGroup, setShowGroup] = useState(false);
  const lead = items[0];
  const others = items.length - 1;
  if (!lead?.award || !others) return null;
  const title = lead.award.title;
  return (
    <>
      <FeedCard
        {...card}
        actorName={lead.actorName}
        actorAvatarUri={lead.actorAvatarUri}
        verb="earned the"
        title={/\baward$/i.test(title) ? title : title + ' Award'}
        tailAction={{
          connector: '+',
          label: `${others} more`,
          onPress: () => setShowGroup(true),
        }}
        artwork={{ treatment: 'none', uri: null }}
        onPressTitle={() => onPressAward(lead)}
        awardRail={
          <FeedRail
            testID="award-carousel"
            label={`${lead.actorName}’s ${items.length} awards`}
            width={feedCardInnerWidth(width)}
            inset={FEED_CARD.inset}
          >
            {(size) =>
              items.map((event) => {
                const award = event.award;
                if (!award) return null;
                return (
                  <Pressable
                    key={event.id}
                    accessibilityRole="button"
                    accessibilityLabel={award.title}
                    accessibilityHint={award.achievement ?? 'Opens award details'}
                    onPress={() => onPressAward(event)}
                    style={({ pressed }) => ({
                      opacity: pressed ? 0.65 : 1,
                      paddingVertical: 4,
                    })}
                  >
                    <AwardBadge
                      bare
                      badge={badgeFor(award.key, award.tierKey)}
                      earned
                      size={size}
                    />
                  </Pressable>
                );
              })
            }
          </FeedRail>
        }
      />
      {showGroup && (
        <Sheet visible label="Awards earned" onClose={() => setShowGroup(false)}>
          <ScrollView testID="award-batch-scroll" contentContainerStyle={styles.scroll}>
            {items.map(
              (item) =>
                item.award && (
                  <Pressable
                    key={item.id}
                    style={styles.row}
                    accessibilityRole="button"
                    accessibilityLabel={item.award.title}
                    onPress={() => {
                      setShowGroup(false);
                      onPressAward(item);
                    }}
                  >
                    <AwardBadge
                      bare
                      earned
                      badge={badgeFor(item.award.key, item.award.tierKey)}
                      size={52}
                    />
                    <View style={styles.copy}>
                      <Text variant="callout">{item.award.title}</Text>
                      {item.award.achievement ? (
                        <Text variant="footnote" tone="tertiary">
                          {item.award.achievement}
                        </Text>
                      ) : null}
                    </View>
                  </Pressable>
                ),
            )}
          </ScrollView>
          <SheetDone onPress={() => setShowGroup(false)} />
        </Sheet>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  scroll: {
    paddingHorizontal: theme.layout.gutter,
    paddingBottom: theme.space[3],
    gap: theme.space[1],
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: theme.space[2],
    gap: theme.space[3],
  },
  copy: { flex: 1, gap: 2 },
});
