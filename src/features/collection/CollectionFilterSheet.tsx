import { Ionicons } from '@expo/vector-icons';
import { useMemo, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, View, useWindowDimensions, type GestureResponderEvent } from 'react-native';

import { languageName } from '@/lib/language';
import { Button, Sheet, SortMenu, Text } from '@/ui/components';
import {
  isDirectional,
  sortDirectionIcon,
  spokenSortLabel,
  type SortAxisSpec,
  type SortState,
} from '@/ui/sort';
import { theme, createThemedStyles, useTheme } from '@/ui/tokens';

import {
  emptyFilters,
  facetOptions,
  type CollectionFilters,
  type CollectionItem,
  type Decade,
} from './filters';
import { BUCKET_LABEL, type Bucket } from './score';

export type CollectionFilterSheetProps<Axis extends string = string> = {
  inline?: boolean;
  /** Every item *before* filtering, so the options describe the whole collection. */
  items: readonly CollectionItem[];
  /**
   * The filters currently applied, read once when the sheet opens.
   *
   * **This component must be mounted only while the sheet is open**, which is why
   * there is no `visible` prop. The draft is seeded by a `useState` initializer, and
   * an initializer runs on mount and never again — so a sheet that stayed mounted
   * would keep a draft the user abandoned: clear everything, cancel, reopen, and the
   * sheet would show no filters while the wall was still filtered, with Apply then
   * clearing them for real. The same defect in `GoalSheet` was found by independent
   * review on 2026-08-16, where it cost a stored goal rather than a filter.
   */
  value: CollectionFilters;
  /** Whether to offer rating filters — a watchlist has nothing ranked on it. */
  showBuckets: boolean;
  onApply: (next: CollectionFilters) => void;
  onClose: () => void;
  /**
   * **Sort, as the sheet's first section** — Collection's one Filter & Sort entry (founder,
   * UI cohesion pass, 2026-11-06). Absent for every other caller, whose sheet is unchanged.
   *
   * It applies as it always did: on the press, with no Apply. The sheet stays open so the
   * reader sees the order change and can press the same axis again to reverse it; only the
   * filters below wait for Apply, because only they ever did. **Shuffle is the exception**
   * (approved spec, 2026-11-10): it has nothing to reverse, so the caller closes the sheet
   * from `onChange` / `onRepeatUndirected` and the reader sees the new order at once.
   */
  sort?: {
    axes: readonly SortAxisSpec<Axis>[];
    value: SortState<Axis>;
    onChange: (next: SortState<Axis>) => void;
    /** Pressing Shuffle while on it reshuffles; it stays enabled, with a hint saying so. */
    onRepeatUndirected?: () => void;
  };
  /**
   * What the sheet is announced as. Defaults to the reader's own collection; a profile's
   * Collection sheet over somebody else's ranking names theirs instead.
   */
  label?: string;
  /**
   * Inline only: a touch that began inside the panel, so the page's outside-touch dismissal
   * (`useOutsideDismiss`) can tell it from one outside (P17).
   */
  onTouchInside?: (event: GestureResponderEvent) => void;
};

const BUCKETS: Bucket[] = ['loved', 'fine', 'not_for_me'];

const SECTION = theme.layout.section;

/**
 * One filter sheet for every collection surface.
 *
 * Movies and TV, Watched and Watchlist, List and Wall all filter the same shape
 * through the same control — and the upcoming For You page is meant to reuse it
 * rather than grow a second one. What varies between surfaces is which facets have
 * anything to say, and that is decided from the data rather than by the caller:
 * a collection with no anime offers no Anime option, and a watchlist does not
 * show rating filters because nothing on it has a rating.
 *
 * **There is no Type section, and there was one until 2026-08-29.** It held Anime alone,
 * which implied a third medium beside Movies and TV that nothing in the app offers.
 * Anime is a genre now and arrives inside the Genre list with the rest;
 * `filters.ts` carries the reasoning and the one semantic that changed with it.
 *
 * Edits are local until Apply. A sheet that filtered live would re-sort the wall
 * under the reader while they were still choosing, and Clear all would have no
 * meaning distinct from unticking everything.
 */
export function CollectionFilterSheet<Axis extends string = string>({
  items,
  value,
  showBuckets,
  inline = false,
  onApply,
  onClose,
  sort,
  label,
  onTouchInside,
}: CollectionFilterSheetProps<Axis>) {
  const styles = useStyles();
  const theme = useTheme();
  const { width, fontScale } = useWindowDimensions();
  const [draft, setDraft] = useState<CollectionFilters>(value);

  const options = useMemo(() => facetOptions(items), [items]);
  const [expanded, setExpanded] = useState<string | null>(null);
  const disclosure = (title: string, count: number) => inline ? ({
    expanded: expanded === title, count,
    onToggle: () => setExpanded(expanded === title ? null : title),
  }) : {};

  const toggle = <T,>(list: T[], entry: T): T[] =>
    list.includes(entry) ? list.filter((one) => one !== entry) : [...list, entry];

  const content = (
    <>
      {/**
       * **Sort and Filter scroll together** (independent review, UI cohesion pass). Sort was
       * a fixed block above the scroller, so at the largest text sizes on a small phone it
       * could take the whole sheet and leave the filters no height at all. One scroller,
       * allowed to shrink inside the sheet's 90% cap, keeps every choice reachable, and
       * Clear all / Apply stay below it, always on screen.
       */}
      <ScrollView
        nestedScrollEnabled={inline}
        style={sort ? styles.bodyWithSort : styles.body}
        contentContainerStyle={styles.content}
        testID="collection-filter-scroll"
      >
        {sort ? (
          // No gap of its own: `SortMenu` sets its chips on the gutter and a
          // `headingToControls` (8pt) below its heading itself.
          <View testID="collection-sort-section">
            <Text variant="headline" accessibilityRole="header" style={styles.part}>
              Sort
            </Text>
            <SortMenu
              axes={sort.axes}
              value={sort.value}
              onChange={sort.onChange}
              // Stays open: the order changes behind the sheet, and a second press reverses.
              onClose={() => {}}
              onRepeatUndirected={sort.onRepeatUndirected}
            />
          </View>
        ) : null}
        {sort ? (
          <Text variant="headline" accessibilityRole="header" style={[styles.part, styles.filterPart]}>
            Filter
          </Text>
        ) : null}
        {showBuckets ? (
          <Section title="Rating" {...disclosure('Rating', draft.buckets.length)}>
            {BUCKETS.map((bucket) => (
              <Option
                key={bucket}
                label={BUCKET_LABEL[bucket]}
                selected={draft.buckets.includes(bucket)}
                onPress={() => setDraft({ ...draft, buckets: toggle(draft.buckets, bucket) })}
              />
            ))}
          </Section>
        ) : null}

        {options.genres.length ? (
          <Section title="Genre" {...disclosure('Genre', draft.genres.length)}>
            {options.genres.map(({ value: genre, count }) => (
              <Option
                key={genre}
                label={genre}
                count={count}
                selected={draft.genres.includes(genre)}
                onPress={() => setDraft({ ...draft, genres: toggle(draft.genres, genre) })}
              />
            ))}
          </Section>
        ) : null}

        {options.decades.length ? (
          <Section title="Decade" {...disclosure('Decade', draft.decades.length)}>
            {options.decades.map(({ value: decade, count }) => (
              <Option
                key={decade}
                label={decade === 'earlier' ? 'Earlier' : decade}
                count={count}
                selected={draft.decades.includes(decade)}
                onPress={() =>
                  setDraft({ ...draft, decades: toggle(draft.decades, decade as Decade) })
                }
              />
            ))}
          </Section>
        ) : null}

        {options.languages.length > 1 ? (
          <Section title="Language" {...disclosure('Language', draft.languages.length)}>
            {options.languages.map(({ value: code, count }) => (
              <Option
                key={code}
                // Never the raw code. "ja" is a database value, not a word.
                label={languageName(code) ?? code}
                count={count}
                selected={draft.languages.includes(code)}
                onPress={() => setDraft({ ...draft, languages: toggle(draft.languages, code) })}
              />
            ))}
          </Section>
        ) : null}
      </ScrollView>

      <View style={styles.actions}>
        <Button
          label="Clear all"
          kind="secondary"
          onPress={() => setDraft(emptyFilters())}
        />
        <Button label="Apply" onPress={() => onApply(draft)} />
      </View>
    </>
  );
  if (inline) {
    /**
     * **The compact in-page panel** (P17-4, owner spec): under the toolbar, with the list
     * still in view below it. One 44pt Sort row naming the order in force, then one centred
     * row with a summary per filter; a press opens that one section beneath, and only one is
     * ever open (Sort included). Reset and Apply share the last row at equal widths. There
     * is no Cancel row: a touch outside the panel and Android Back close it, and either
     * discards the draft, as Cancel did. Sort still applies on the press, as it always has.
     */
    const facets: { key: string; selected: string[]; options: ReactNode }[] = [];
    if (showBuckets) {
      facets.push({
        key: 'Rating',
        selected: draft.buckets.map((bucket) => BUCKET_LABEL[bucket]),
        options: BUCKETS.map((bucket) => (
          <Option row
            key={bucket}
            label={BUCKET_LABEL[bucket]}
            selected={draft.buckets.includes(bucket)}
            onPress={() => setDraft({ ...draft, buckets: toggle(draft.buckets, bucket) })}
          />
        )),
      });
    }
    if (options.genres.length) {
      facets.push({
        key: 'Genre',
        selected: draft.genres,
        options: options.genres.map(({ value: genre, count }) => (
          <Option row
            key={genre}
            label={genre}
            count={count}
            selected={draft.genres.includes(genre)}
            onPress={() => setDraft({ ...draft, genres: toggle(draft.genres, genre) })}
          />
        )),
      });
    }
    if (options.decades.length) {
      facets.push({
        key: 'Decade',
        selected: draft.decades.map((decade) => (decade === 'earlier' ? 'Earlier' : decade)),
        options: options.decades.map(({ value: decade, count }) => (
          <Option row
            key={decade}
            label={decade === 'earlier' ? 'Earlier' : decade}
            count={count}
            selected={draft.decades.includes(decade)}
            onPress={() => setDraft({ ...draft, decades: toggle(draft.decades, decade as Decade) })}
          />
        )),
      });
    }
    if (options.languages.length > 1) {
      facets.push({
        key: 'Language',
        selected: draft.languages.map((code) => languageName(code) ?? code),
        options: options.languages.map(({ value: code, count }) => (
          <Option row
            key={code}
            label={languageName(code) ?? code}
            count={count}
            selected={draft.languages.includes(code)}
            onPress={() => setDraft({ ...draft, languages: toggle(draft.languages, code) })}
          />
        )),
      });
    }
    const available = (width - 44) / Math.max(1, fontScale);
    const columns = available < 208 ? 1 : facets.length === 3 && available >= 304 ? 3 : 2;
    const open = facets.find((facet) => facet.key === expanded);
    const toggleSection = (key: string) => setExpanded(expanded === key ? null : key);
    const activeAxis = sort ? sort.axes.find((option) => option.axis === sort.value.axis) : undefined;
    const sortOpen = expanded === SORT_SECTION;
    return (
      <View testID="inline-filters" style={styles.inline} onTouchStart={onTouchInside}>
        {sort ? (
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: sortOpen }}
            accessibilityLabel={spokenSortLabel(sort.value, sort.axes)}
            accessibilityHint={sortOpen ? 'Hides the sort orders' : 'Shows the sort orders'}
            onPress={() => toggleSection(SORT_SECTION)}
            style={({ pressed }) => [styles.sortRow, pressed && styles.pressed]}
            testID="inline-sort-row"
          >
            <Text variant="footnote" tone="action">
              Sort
            </Text>
            <View style={styles.sortValue}>
              <Text variant="callout" numberOfLines={1} style={styles.shrink} testID="inline-sort-value">
                {activeAxis?.label ?? 'Sort'}
              </Text>
              {activeAxis && isDirectional(activeAxis) ? (
                <Ionicons
                  name={sortDirectionIcon(sort.value.direction)}
                  size={theme.layout.icon.sm}
                  color={theme.semantic.action}
                  testID="inline-sort-direction"
                />
              ) : null}
            </View>
            <Ionicons
              name={sortOpen ? 'chevron-up' : 'chevron-down'}
              size={theme.layout.icon.sm}
              color={theme.text.secondary}
            />
          </Pressable>
        ) : null}
        {sort && sortOpen ? (
          <View style={styles.inlineSection} testID="collection-sort-section">
            <SortMenu
              axes={sort.axes}
              value={sort.value}
              onChange={sort.onChange}
              onClose={() => {}}
              onRepeatUndirected={sort.onRepeatUndirected}
            />
          </View>
        ) : null}
        {facets.length ? (
          <View style={styles.summaryRow} testID="inline-filter-summary">
            {facets.map(({ key, selected }) => {
              const on = expanded === key;
              return (
                <Pressable
                  key={key}
                  accessibilityRole="button"
                  accessibilityState={{ expanded: on }}
                  accessibilityLabel={`${key}, ${selected.length} selected`}
                  accessibilityValue={{ text: summaryOf(selected) }}
                  onPress={() => toggleSection(key)}
                  style={({ pressed }) => [
                    styles.summary,
                    { flexBasis: columns === 3 ? '30%' : columns === 2 ? '46%' : '100%' },
                    selected.length > 0 && styles.summaryActive,
                    on && styles.summaryOpen,
                    pressed && styles.pressed,
                  ]}
                  testID={`inline-facet-${key.toLowerCase()}`}
                >
                  <View style={styles.shrink}>
                    <Text variant="footnote" tone={selected.length ? 'action' : 'primary'}>{key}</Text>
                    {selected.length ? (
                      <Text variant="caption" tone="action" numberOfLines={1}>
                        {summaryOf(selected)}
                      </Text>
                    ) : null}
                  </View>
                  <Ionicons
                    name={on ? 'chevron-up' : 'chevron-down'}
                    size={14}
                    color={theme.text.secondary}
                  />
                </Pressable>
              );
            })}
          </View>
        ) : null}
        {open ? (
          <ScrollView
            nestedScrollEnabled
            style={styles.inlineOptions}
            contentContainerStyle={styles.optionList}
            keyboardShouldPersistTaps="handled"
            testID="collection-filter-scroll"
          >
            {open.options}
          </ScrollView>
        ) : null}
        <View style={styles.inlineActions} testID="inline-filter-actions">
          <View style={styles.inlineAction}>
            <Button label="Reset" kind="secondary" size="sm" stretch onPress={() => setDraft(emptyFilters())} />
          </View>
          <View style={styles.inlineAction}>
            <Button label="Apply" size="sm" stretch onPress={() => onApply(draft)} />
          </View>
        </View>
      </View>
    );
  }
  return <Sheet visible onClose={onClose} label={label ?? (sort ? 'Filter and sort your collection' : 'Filter your collection')}>{content}</Sheet>;
}

/** The inline panel's Sort section key, never a facet's name. */
const SORT_SECTION = '__sort';

/**
 * One filter's summary on the inline panel (P17): Any, the one value chosen, or the first
 * and how many more, so a multi-select reads at a glance without opening it.
 */
export const summaryOf = (selected: readonly string[]) =>
  selected.length === 0 ? 'Any' : selected.length === 1 ? selected[0]! : `${selected[0]} +${selected.length - 1}`;

/**
 * One facet's heading and its options, on the gutter. Exported for the person page's
 * Filmography sheet (FU1113-C), so its Decade section is this one rather than a copy.
 */
export function Section({
  title,
  children,
  radio = false, expanded, count, onToggle,
}: {
  expanded?: boolean; count?: number; onToggle?: () => void;
  title: string;
  children: React.ReactNode;
  /** Its options are `kind="radio"`: the row is announced as one group named by the title. */
  radio?: boolean;
}) {
  const styles = useStyles();
  return (
    <View style={styles.section}>
      {onToggle ? (
        <Pressable accessibilityRole="button" accessibilityState={{ expanded }} onPress={onToggle}
          accessibilityLabel={title + ', ' + count + ' selected'} style={styles.disclosure}>
          <Text variant="callout">{title}</Text>
          <Text variant="footnote" tone="action">{count || 'Any'} {expanded ? '−' : '+'}</Text>
        </Pressable>
      ) : <Text variant="groupLabel" tone="action">
        {title.toUpperCase()}
      </Text>}
      {expanded !== false && <View
        style={styles.options}
        accessibilityRole={radio ? 'radiogroup' : undefined}
        accessibilityLabel={radio ? title : undefined}
      >
        {children}
      </View>}
    </View>
  );
}

/**
 * One option in a facet: a hairline chip, filled Maroon when chosen. Shared as `Section`.
 *
 * `checkbox` (the default, and every Collection facet): one of several that may be on
 * together. `radio`: exactly one of its section is on (added for the Leaderboard's combined
 * sheet, which the 2026-11-23 brief replaced with a dropdown and a switch; kept, unused, for
 * the next single-choice section). The chip is drawn the same either way; what changes is
 * what a screen reader is told (`radio`, `selected`) and the target, which takes the slop
 * `SortMenu`'s radio chips use (`chipHitSlop`) so the 32pt chip answers 44pt.
 */
export function Option({
  row,
  label,
  count,
  selected,
  onPress,
  kind = 'checkbox',
  testID,
}: {
  row?: boolean;
  label: string;
  count?: number;
  selected: boolean;
  onPress: () => void;
  kind?: 'checkbox' | 'radio';
  testID?: string;
}) {
  const styles = useStyles();
  const radio = kind === 'radio';
  return (
    <Pressable
      accessibilityRole={kind}
      accessibilityState={radio ? { selected } : { checked: selected }}
      accessibilityLabel={count == null ? label : `${label}, ${count}`}
      hitSlop={radio ? theme.layout.chipHitSlop : undefined}
      testID={testID}
      onPress={onPress}
      style={({ pressed }) => [styles.option, row && styles.optionRow, selected && styles.selected, pressed && styles.pressed]}
    >
      <Text variant="callout" tone={selected ? 'inverse' : 'primary'}>
        {label}
      </Text>
      {count != null ? (
        <Text variant="caption" tone={selected ? 'inverse' : 'tertiary'}>
          {count}
        </Text>
      ) : null}
    </Pressable>
  );
}

const useStyles = createThemedStyles((theme) => ({
  // Bounded, so a collection with thirty genres does not make the sheet the page.
  body: { maxHeight: 420 },
  // With Sort inside it, taller, and free to shrink to whatever the sheet's cap leaves
  // above the footer.
  bodyWithSort: { maxHeight: 560, flexShrink: 1 },
  /** The two parts' names: Sort, then Filter, each on the gutter. */
  part: { paddingHorizontal: theme.layout.gutter },
  // The Filter heading sits a heading's distance from its first section, not a section's:
  // the content's `between` gap, taken back down to `headingToControls`.
  filterPart: { marginBottom: SECTION.headingToControls - SECTION.between },
  /**
   * **The sheet's rhythm, from `theme.layout.section`** (FU1113-B, founder Preview QA).
   * `above` is the deliberate gap between the drag handle and the first section (GENRE, or
   * Rating, or Sort), which used to sit straight under the handle; `between` is the one
   * gap between every pair of sections — Sort, Rating, Genre, Decade, Language — so no two
   * seams differ.
   */
  content: {
    paddingTop: SECTION.above,
    paddingBottom: theme.space[4],
    gap: SECTION.between,
  },
  inline: {
    backgroundColor: theme.surface.raised,
    borderRadius: theme.radius.card,
    marginHorizontal: theme.space[2],
    marginBottom: theme.space[2],
    borderWidth: StyleSheet.hairlineWidth * 2,
    borderColor: theme.border.hairline,
    paddingBottom: theme.space[3],
    overflow: 'hidden',
  },
  /** One 44pt row: Sort, the order in force and its arrow, and the disclosure. */
  sortRow: {
    marginHorizontal: theme.space[3],
    marginTop: theme.space[2],
    backgroundColor: theme.surface.sunken,
    borderRadius: theme.radius.full,
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.space[2],
    minHeight: theme.layout.minTapTarget,
    paddingHorizontal: theme.space[3],
  },
  sortValue: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: theme.space[1], minWidth: 0 },
  shrink: { flexShrink: 1 },
  inlineSection: { paddingTop: theme.space[1], paddingBottom: theme.space[2] },
  // Equal columns. An unpaired final filter fills its row on narrow screens.
  summaryRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: theme.space[2],
    paddingHorizontal: theme.space[3],
    paddingTop: theme.space[2],
  },
  summary: {
    flexGrow: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: theme.space[1],
    minHeight: theme.layout.minTapTarget,
    paddingHorizontal: theme.space[1],
    paddingVertical: theme.space[1],
    borderRadius: theme.radius.control,
    borderWidth: StyleSheet.hairlineWidth * 2,
    borderColor: theme.border.hairline,
    backgroundColor: theme.surface.base,
  },
  summaryActive: { borderColor: theme.semantic.action },
  summaryOpen: { backgroundColor: theme.surface.raised, borderColor: theme.semantic.action },
  // Bounded, so a long genre list scrolls inside the panel and the titles stay in view.
  optionRow: { minHeight: 44, borderWidth: 0, justifyContent: 'space-between' },
  optionList: { gap: 2 },
  inlineOptions: { maxHeight: 216, marginTop: theme.space[3], paddingHorizontal: theme.space[3] },
  /** Reset and Apply, compact and equal, side by side. */
  inlineActions: {
    flexDirection: 'row',
    gap: theme.space[2],
    paddingHorizontal: theme.space[3],
    paddingTop: theme.space[3],
  },
  inlineAction: { flex: 1 },
  disclosure: { flexDirection: 'row', justifyContent: 'space-between', flexWrap: 'wrap', alignItems: 'center',
    minHeight: theme.layout.minTapTarget, paddingHorizontal: theme.space[3], borderRadius: theme.radius.control,
    backgroundColor: theme.surface.base },
  section: { gap: SECTION.headingToControls, paddingHorizontal: theme.layout.gutter },
  options: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.space[2] },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.space[2],
    minHeight: theme.layout.control.chipHeight,
    paddingHorizontal: theme.space[3],
    borderRadius: theme.radius.control,
    borderWidth: StyleSheet.hairlineWidth * 2,
    borderColor: theme.border.hairline,
    backgroundColor: theme.surface.raised,
  },
  selected: { backgroundColor: theme.semantic.action, borderColor: theme.semantic.action },
  // Wraps, so at the largest text sizes Apply drops under Clear all instead of running
  // off the edge.
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: theme.space[3],
    paddingHorizontal: theme.layout.gutter,
    paddingTop: theme.space[3],
  },
  pressed: { opacity: 0.7 },
}));
