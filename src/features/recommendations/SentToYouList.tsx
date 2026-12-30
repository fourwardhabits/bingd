import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { posterUri } from '@/lib/images';
import { compactName } from '@/lib/titles';
import { Sheet, SheetRow, Text, TitleRow } from '@/ui/components';
import { createThemedStyles, useTheme } from '@/ui/tokens';

import { isUnread, relativeTime, type SentRecommendation } from './use-sent-to-you';

export type SentToYouListProps = {
  rows: SentRecommendation[];
  /** Media item ids on the viewer's watchlist. */
  saved: ReadonlySet<string>;
  busyId: string | null;
  onOpen: (row: SentRecommendation) => void;
  onToggleSave: (row: SentRecommendation) => void;
  /**
   * Removes one recommendation from Sent to You (20261130001200). Offered from the row's ⋯
   * menu, and only when given: without it the row has no menu at all.
   */
  onRemove?: (row: SentRecommendation) => void;
};

/**
 * `Sent to you`, as a list rather than a wall.
 *
 * For You is a poster wall because artwork is the whole proposition there: nothing on
 * it carries a reason worth reading, so the picture is the argument. Here the two
 * primary facts are *who* sent it and *when*, and neither is a picture. A wall would
 * put both of them under the tile in caption type, or leave them off — and a
 * recommendation with the sender left off is just a recommendation.
 *
 * So the poster is the thumbnail and the sentence is the row. The sender's name is
 * text on the line under the title and never drawn over the artwork, which was the
 * founder's explicit constraint.
 */
export function SentToYouList({
  rows,
  saved,
  busyId,
  onOpen,
  onToggleSave,
  onRemove,
}: SentToYouListProps) {
  const theme = useTheme();
  const styles = useStyles();
  /** The row whose ⋯ menu is open, or null. One menu, mounted only while open. */
  const [menuFor, setMenuFor] = useState<SentRecommendation | null>(null);
  const menuName = menuFor ? (compactName(menuFor) ?? menuFor.title) : '';

  return (
    <View>
      {rows.map((row) => {
        const name = compactName(row) ?? row.title;
        const isSaved = saved.has(row.mediaItemId);
        // Unread: neither opened nor seen listed here (FU1113-E). The tint, the dot and the
        // spoken "New" all follow it.
        const unopened = isUnread(row);

        return (
          <View
            key={row.id}
            style={[styles.wrap, unopened && styles.unopened]}
            testID={unopened ? `sent-unopened-${row.mediaItemId}` : undefined}
          >
            <TitleRow
              title={name}
              year={row.year}
              posterUri={posterUri(row.posterPath, 'row')}
              // Two facts, one line, sender first — which is the order somebody reads
              // it in: whose recommendation is this, and how recent.
              secondary={`${row.senderName} recommended this · ${relativeTime(row.recommendedAt)}`}
              // The sender's note, when there is one, takes the third line and may wrap to
              // a second (20260929000100). The metadata it displaces is still what the
              // filters read, and the title page shows it anyway; the full note is there too.
              tertiary={row.message ? `“${row.message}”` : metadataFor(row)}
              tertiaryLines={row.message ? 2 : 1}
              // Three lines of text per row; the compact padding left the sender
              // sentence nearly touching the divider (founder, 2026-08-27).
              spacious
              trailing={
                <View style={styles.trailing}>
                  {unopened ? (
                    <View
                      style={styles.dot}
                      accessibilityElementsHidden
                      importantForAccessibility="no"
                    />
                  ) : null}
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={
                      isSaved
                        ? `Remove ${name} from your watchlist`
                        : `Add ${name} to your watchlist`
                    }
                    accessibilityState={{ selected: isSaved, disabled: busyId === row.mediaItemId }}
                    disabled={busyId === row.mediaItemId}
                    hitSlop={theme.space[2]}
                    onPress={() => onToggleSave(row)}
                  >
                    <Ionicons
                      name={isSaved ? 'bookmark' : 'bookmark-outline'}
                      size={theme.layout.icon.md}
                      color={isSaved ? theme.semantic.action : theme.text.tertiary}
                    />
                  </Pressable>
                  {/**
                   * **The ⋯, smaller and quieter than the bookmark** (founder request,
                   * 2026-11-22). Removing is the rare act, so it sits behind a menu rather
                   * than as a second full-size glyph competing with Save. The same
                   * `Sheet` + `SheetRow` menu the title page's ⋯ and a profile's menu use.
                   */}
                  {onRemove ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`More options for ${name}`}
                      accessibilityHint="Remove it from Sent to You"
                      accessibilityState={{ expanded: menuFor?.id === row.id }}
                      onPress={() => setMenuFor(row)}
                      style={({ pressed }) => [styles.more, pressed && styles.pressed]}
                      testID={`sent-more-${row.id}`}
                    >
                      <Ionicons
                        name="ellipsis-horizontal"
                        size={theme.layout.icon.sm}
                        color={theme.text.tertiary}
                      />
                    </Pressable>
                  ) : null}
                </View>
              }
              divided
              onPress={() => onOpen(row)}
            />
            {/* The unread state said in words as well as in colour, for anybody who
                cannot see the tint or the dot. The same three-signal rule the inbox
                and the score system follow. */}
            {unopened ? (
              <Text style={styles.srOnly} accessibilityElementsHidden={false}>
                New
              </Text>
            ) : null}
          </View>
        );
      })}

      {menuFor && onRemove ? (
        <Sheet visible onClose={() => setMenuFor(null)} label={`Options for ${menuName}`}>
          <View style={styles.menu} testID="sent-menu">
            {/* The value line is the reassurance the act needs: it is the reader's own
                list, and nobody is told. Undo follows on the screen. */}
            <SheetRow
              icon="remove-circle-outline"
              label="Remove from Sent to You"
              value={`${menuFor.senderName} won’t be told`}
              onPress={() => {
                const row = menuFor;
                setMenuFor(null);
                onRemove(row);
              }}
            />
          </View>
        </Sheet>
      ) : null}
    </View>
  );
}

/**
 * The third line: what the thing is, from what the catalogue actually has.
 *
 * Built before it is rendered rather than rendered with empty parts, because a title
 * with no genres and no runtime would otherwise draw an empty line box — the same
 * defect review 17e found under the title heading.
 */
function metadataFor(row: SentRecommendation): string | null {
  const parts = [
    row.kind === 'season' ? 'Season' : null,
    row.genres.slice(0, 2).join(' · ') || null,
    row.runtimeMinutes ? `${row.runtimeMinutes}m` : null,
  ].filter(Boolean);

  return parts.length ? parts.join(' · ') : null;
}

const useStyles = createThemedStyles((theme) => ({
  wrap: { position: 'relative' },
  unopened: { backgroundColor: theme.surface.raised },
  trailing: { flexDirection: 'row', alignItems: 'center', gap: theme.space[2] },
  // A full 44pt box rather than slop: the bookmark's slop already reaches into the gap
  // between the two, and two slops meeting there would make the press ambiguous.
  more: {
    width: theme.layout.minTapTarget,
    height: theme.layout.minTapTarget,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: { opacity: 0.7 },
  menu: {
    paddingHorizontal: theme.layout.gutter,
    paddingTop: theme.space[2],
    paddingBottom: theme.space[6],
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: theme.radius.full,
    backgroundColor: theme.semantic.action,
  },
  // Present to a screen reader, absent to the eye: the tint and the dot already say
  // this, and a visible "New" badge on every row would compete with the sender's name
  // for the one line that matters.
  srOnly: { position: 'absolute', width: 1, height: 1, opacity: 0, left: -1, top: -1 },
}));
