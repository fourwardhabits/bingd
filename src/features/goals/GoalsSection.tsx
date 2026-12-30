import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Alert, StyleSheet, useWindowDimensions, View } from 'react-native';

import { queryKeys } from '@/lib/query';
import {
  Button,
  EmptyState,
  SectionHeader,
  type SectionHeaderSize,
  SkeletonRow,
  Text,
} from '@/ui/components';
import { drawnSize, WORD_EM } from '@/ui/reflow';
import { theme, useTheme } from '@/ui/tokens';
import { HONEY } from '@/ui/tokens/wine';

import { StreakLine } from '@/features/streaks/StreakLine';

import { GoalBar } from './GoalBar';
import { GoalSheet } from './GoalSheet';
import { GoalTitlesSheet } from './GoalTitlesSheet';
import { currentYear, setWatchGoal, useWatchGoals } from './use-goals';
import type { GoalCategory } from './goals';

export type GoalsSectionProps = {
  userId: string;
  /** Overridable so a test — or a later year-in-review screen — can ask about another
   *  year without this component reaching for the clock itself. */
  year?: number;
  /**
   * Opens a title from the drill-down.
   *
   * Passed rather than routed here, because this section is rendered inside a screen
   * that already owns navigation — and a public profile could one day render it, where
   * "open my watch" is not the same destination.
   */
  onPressTitle?: (mediaItemId: string) => void;
  /**
   * Whose weekly streak to draw under the bars, or nothing.
   *
   * Own profile only: a streak is a private fact about effort rather than a public one
   * about taste, and this section is drawn on somebody else's profile too.
   */
  streakUserId?: string;
  /**
   * The heading's size: `large` on the reader's own Profile tab only (founder final
   * polish, 2026-11-04). Somebody else's profile draws this section too, and keeps the
   * standard 12pt heading.
   */
  headingSize?: SectionHeaderSize;
};

/**
 * "Your 2026" on the profile: the goals the user set, and how far along they are.
 *
 * The section is present whether or not a goal exists, because a goal nobody can find
 * is a goal nobody sets. What changes is what it says: with no goal it offers to take
 * one, and it does that in one line rather than with an illustrated empty state — this
 * is optional, and an apologetic block about a thing the user has chosen not to do
 * would take more of the profile than the feature is worth.
 */
export function GoalsSection({
  userId,
  year = currentYear(),
  onPressTitle,
  streakUserId,
  headingSize,
}: GoalsSectionProps) {
  const queryClient = useQueryClient();
  const goals = useWatchGoals(userId, year);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  // Which bar has been opened into its titles. Null is closed; the two sheets on this
  // section are independent states rather than one enum, because editing a target and
  // reading what counted are different questions about the same row.
  const [inspecting, setInspecting] = useState<GoalCategory | null>(null);

  const save = async (changes: { category: GoalCategory; target: number | null }[]) => {
    if (saving) return false;
    setSaving(true);

    // Sequential, not `Promise.all`. Two goals is two rows and there is no latency
    // worth winning here, while a partial failure reported as one alert is much
    // easier to reason about when the writes did not race each other.
    const failures: string[] = [];
    for (const change of changes) {
      const result = await setWatchGoal({ year, ...change }).catch(() => ({ok:false as const,message:'Could not reach bingd. Try again.'}));
      if (!result.ok) failures.push(result.message);
    }



    // Refetched regardless of failure: if the first write landed and the second did
    // not, the screen must show the half that stuck rather than the draft.
    await queryClient.invalidateQueries({ queryKey: queryKeys.goals(userId, year) });

    setSaving(false);
    if (failures.length) {
      Alert.alert('Could not save your goals', failures[0]);
      return false;
    }
    setEditing(false);
    return true;
  };

  const statuses = goals.data?.statuses ?? [];
  /** The invitation carries the streak only after an empty read. */
  const prompting = !goals.isPending && !goals.isError && statuses.length === 0;

  const { width, fontScale } = useWindowDimensions();
  const light = useTheme().scheme === 'light';
  const ownerPrompt = prompting && HONEY && light && !!streakUserId && streakUserId === userId;
  const title = `Your ${year}`;
  const action = 'Set a goal';
  // Allow the header's two gutters, the trailing gutter and the full-size button's
  // padding and outline. Native wrapping also covers a narrower parent or wider glyphs.
  const needed =
    (title.length * drawnSize(theme.typography.title2, fontScale) +
      action.length * drawnSize(theme.typography.headline, fontScale)) * WORD_EM +
    theme.layout.gutter * 3 + theme.space[5] * 2 + StyleSheet.hairlineWidth * 4;
  const compact = ownerPrompt && needed <= width;
  const invite = (
    <Button
      label={action}
      kind="secondary"
      size={ownerPrompt ? 'md' : 'sm'}
      onPress={() => setEditing(true)}
    />
  );
  const heading = (
    <SectionHeader
      title={title}
      size={headingSize}
      editorial
      // Never open a blank editor over an unknown current value.
      actionLabel={goals.isSuccess && statuses.length > 0 ? 'Edit' : undefined}
      onPressAction={goals.isSuccess && statuses.length > 0 ? () => setEditing(true) : undefined}
    />
  );

  return (
    <View style={styles.section}>
      {compact ? (
        <View style={styles.promptHeading} testID="goals-prompt-heading">
          {heading}
          {invite}
        </View>
      ) : heading}

      {goals.isPending ? (
        <SkeletonRow count={2} />
      ) : goals.isError ? (
        <View style={styles.body}>
          <EmptyState
            kind="couldNotLoad"
            compact
            title="Could not load your goals"
            body="Check your connection and try again."
            // The sentence told the reader to try again and gave them nothing to try it
            // with: the only way back was to leave the tab and come back, and a section
            // that names an action it does not offer is worse than one that stays quiet.
            action={{ label: 'Try again', onPress: () => void goals.refetch() }}
          />
        </View>
      ) : statuses.length === 0 ? (
        <View style={[styles.body, styles.prompt]}>
          <Text variant="footnote" tone="secondary" style={styles.promptCopy}>
            Set a goal for how many films or seasons you want to watch this year.
          </Text>
          {compact ? (
            <StreakLine userId={userId} inline />
          ) : (
            <View style={styles.promptAction} testID="goals-prompt-row">
              {invite}
              {streakUserId ? <StreakLine userId={streakUserId} inline /> : null}
            </View>
          )}
        </View>
      ) : (
        <View style={[styles.body, styles.bars]}>
          {statuses.map((status) => (
            <GoalBar
              key={status.category}
              status={status}
              // Only where the screen can act on a tap. Without a destination the sheet
              // would be a list of titles that lead nowhere.
              onPress={onPressTitle ? () => setInspecting(status.category) : undefined}
            />
          ))}
        </View>
      )}

      {/**
       * **The weekly streak, under the goal bars rather than in a section of its own**
       * (founder, 2026-09-06).
       *
       * It shipped with a `WEEKLY STREAK` heading and a two-line block, which made a
       * third heading in a part of the profile that already had two — and the streak
       * is not a peer of Goals and Awards. It is a fact about the year in progress,
       * which is exactly what this section is: `YOUR 2026` covers it.
       *
       * So: one compact row, no heading, directly beneath the bars. The section owns
       * it because the section owns the frame it belongs in, and putting it here means
       * a profile gains the information without gaining a band.
       *
       * `streakUserId` rather than `userId`, because this section is drawn on
       * somebody else's profile too and a streak is a private fact about effort —
       * the caller passes it only where that is the reader's own.
       */}
      {/* With the invitation above, or under the bars once a goal is set. */}
      {streakUserId && !prompting ? (
        <View style={styles.streak}>
          <StreakLine userId={streakUserId} />
        </View>
      ) : null}

      {/* Mounted only while open. The sheet seeds its draft from `targets` on mount,
          so a sheet that lived alongside this section would seed itself from `{}`
          while the query was still in flight — and an empty field is how that sheet
          says "remove this goal". See the comment on `GoalSheetProps.targets`. */}
      {editing ? (
        <GoalSheet
          year={year}
          targets={goals.data?.targets ?? {}}
          saving={saving}
          onSave={(changes) => void save(changes)}
          onClose={() => setEditing(false)}
        />
      ) : null}

      {/* The titles behind a number, from the same read that produced it — so the sheet
          cannot be open against a count it does not match. */}
      {inspecting && onPressTitle ? (
        <GoalTitlesSheet
          category={inspecting}
          year={year}
          titles={goals.data?.qualifying[inspecting] ?? []}
          onPressTitle={(mediaItemId) => {
            setInspecting(null);
            onPressTitle(mediaItemId);
          }}
          onClose={() => setInspecting(null)}
          // New layout (§65.2 #04): the goal opens its progress and titles together, with
          // the owner's edit and clear. Clear is the same write as emptying the field in
          // the edit sheet (`target: null`), behind a confirmation.
          status={HONEY ? statuses.find((entry) => entry.category === inspecting) : undefined}
          saving={saving}
          onSaveTarget={HONEY ? (target) => save([{category:inspecting,target}]) : undefined}
          onClear={
            HONEY
              ? () => {
                  const category = inspecting;
                  Alert.alert(
                    `Clear your ${year} goal?`,
                    'This resets progress and clears the titles counted here. Your watch history stays intact. Only new logs will count if you set this goal again.',
                    [
                      { text: 'Cancel', style: 'cancel' },
                      {
                        text: 'Clear goal',
                        style: 'destructive',
                        onPress: () => {
                          void save([{category,target:null}]).then(ok=>{if(ok)setInspecting(current=>current===category?null:current);});
                        },
                      },
                    ],
                  );
                }
              : undefined
          }
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  /**
   * A profile section: 20pt of seam, then the heading's 44pt row, whose 13pt under the line
   * is the heading-to-content step (`section.headingToContent`, heading-system.md §4), so
   * the content follows it with no gap of its own.
   */
  section: { paddingTop: theme.space[5] },
  // The streak under the bars, a row's step below them.
  streak: { paddingTop: theme.space[2] },
  body: { paddingHorizontal: theme.layout.gutter },
  bars: { gap: theme.space[4] },
  prompt: { gap: theme.space[3] },
  promptCopy: {},
  promptHeading: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingEnd: theme.layout.gutter,
    marginBottom: theme.space[2],
  },
  promptAction: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: theme.space[4],
    rowGap: theme.space[2],
  },
});
