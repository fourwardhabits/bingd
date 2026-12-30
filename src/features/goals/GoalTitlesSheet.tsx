import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { formatWatchDate } from '@/features/collection/dates';
import { posterUri } from '@/lib/images';
import { Button, Field, DismissFooter, EmptyState, PageBackHeader, Sheet, Text, TitleRow } from '@/ui/components';
import { theme } from '@/ui/tokens';
import { HONEY } from '@/ui/tokens/wine';

import { GoalBar } from './GoalBar';
import { GOAL_LABEL, type GoalCategory, type GoalStatus } from './goals';
import type { QualifyingWatch } from './use-goals';

export type GoalTitlesSheetProps = {
  category: GoalCategory;
  year: number;
  /** Exactly the rows that produced the count, in the order the query returned them. */
  titles: QualifyingWatch[];
  onPressTitle: (mediaItemId: string) => void;
  onClose: () => void;
  /**
   * New layout (§65.2 #04): the goal itself, so the sheet a goal opens shows its progress
   * directly, and the owner's two acts on it. All three or none: the minimal layout opens
   * the titles alone, as before.
   */
  status?: GoalStatus;
  onSaveTarget?: (target: number) => Promise<boolean>;
  saving?: boolean;
  onClear?: () => void;
};

/** The rows are the same collection used to compute the numerator. */
export function GoalTitlesSheet({
  category,
  year,
  titles,
  onPressTitle,
  onClose,
  status,
  onSaveTarget, saving,
  onClear,
}: GoalTitlesSheetProps) {
  const [draft,setDraft] = useState<string|null>(null);
  const valid = draft !== null && /^\d+$/.test(draft) && Number(draft) >= 1 && Number(draft) <= 10000;
  const noun = category === 'movies' ? 'films' : 'seasons';
  const heading = `${GOAL_LABEL[category]} in ${year}`;

  return (
    <Sheet
      visible
      onClose={onClose}
      label={`${GOAL_LABEL[category]} that counted toward your ${year} goal`}
      // The standard browsing sheet (FU1113-B): a fixed 80% with Close pinned below the list.
      // New layout (P17-5): a full page under the compact back bar, which names the goal,
      // so neither the large title nor a Close at its foot is drawn twice.
      size={HONEY ? undefined : 'standard'}
      fullPage={HONEY}
      footer={HONEY ? undefined : <DismissFooter onPress={onClose} />}
    >
      {HONEY ? (
        <PageBackHeader title="" onBack={onClose} backLabel="Back to your profile" testID="goal-page-header" />
      ) : null}
      <View style={styles.head}>
        {HONEY ? null : <Text variant="title2">{heading}</Text>}
        {!HONEY && <Text variant="footnote" tone="secondary">
          {titles.length === 1
            ? `One ${category === 'movies' ? 'film' : 'season'} counted.`
            : `${titles.length} ${noun} counted.`}{' '}
          A title counts once, on the date you say you watched it, so anything without a
          watch date is not here.
        </Text>}
        {status ? (
          <View style={styles.progress} testID="goal-sheet-progress">
            <GoalBar status={status} />
          </View>
        ) : null}
        {draft !== null && onSaveTarget ? (
          <View>
            <Field label="Target" value={draft} onChangeText={setDraft} keyboardType="number-pad"
              inputMode="numeric" maxLength={5} editable={!saving} autoFocus selectTextOnFocus
              error={valid ? undefined : 'Enter 1 to 10,000.'} />
            <View style={styles.actions}>
              <Button label="Save" size="sm" fit disabled={saving || !valid}
                onPress={async () => {if (valid && await onSaveTarget(Number(draft))) setDraft(null);}} />
              <Button label="Cancel" size="sm" fit kind="secondary" disabled={saving} onPress={()=>setDraft(null)} />
            </View>
          </View>
        ) : onSaveTarget || onClear ? (
          <View style={styles.actions}>
            {onSaveTarget && status ? (
              <Button label="Edit goal" kind="secondary" size="sm" fit disabled={saving}
                onPress={()=>setDraft(String(status.target))} testID="goal-sheet-edit" />
            ) : null}
            {onClear ? (
              <Button
                label="Clear goal"
                kind="tertiary"
                size="sm"
                fit
                accessibilityHint={`Removes your ${GOAL_LABEL[category].toLowerCase()} goal for ${year}`}
                disabled={saving} onPress={onClear}
                testID="goal-sheet-clear"
              />
            ) : null}
          </View>
        ) : null}
        {HONEY && <Text variant="title2" accessibilityRole="header">Titles</Text>}
      </View>

      <ScrollView style={styles.list} contentContainerStyle={styles.listContent}>
        {titles.length === 0 ? (
          <View style={styles.empty}>
            <EmptyState
              kind="nothingYet"
              compact
              title={`Nothing counted yet in ${year}`}
              body={`Log a ${category === 'movies' ? 'film' : 'season'} with a watch date and it will appear here.`}
            />
          </View>
        ) : (
          titles.map((watch) => (
            <TitleRow
              key={watch.mediaItemId}
              title={watch.title}
              posterUri={posterUri(watch.posterPath)}
              // The date is the whole reason the row is in this list, so it is what the
              // row says about itself rather than a genre or a runtime.
              secondary={watch.watchedOn ? `Watched ${formatWatchDate(watch.watchedOn)}` : null}
              divided
              onPress={() => onPressTitle(watch.mediaItemId)}
            />
          ))
        )}
      </ScrollView>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  head: {
    paddingHorizontal: theme.layout.gutter,
    paddingTop: theme.space[2],
    paddingBottom: theme.space[3],
    gap: theme.space[1],
  },
  progress: { paddingTop: theme.space[2] },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.space[2], paddingTop: theme.space[2] },
  // Flexes to the standard sheet's room; Close is pinned below it by the sheet.
  list: { flex: 1 },
  listContent: { paddingBottom: theme.space[2] },
  empty: { paddingHorizontal: theme.layout.gutter },
});
