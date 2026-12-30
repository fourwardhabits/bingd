import { Ionicons } from '@expo/vector-icons';
import { useQueryClient } from '@tanstack/react-query';
import { useFocusEffect, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ComponentProps,
  type MutableRefObject,
  type ReactNode,
} from 'react';
import { Alert, BackHandler, Keyboard, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { CollectionFilterSheet } from '@/features/collection/CollectionFilterSheet';
import { useOutsideDismiss } from '@/features/collection/use-outside-dismiss';
import {
  activeFilterCount,
  applyFilters,
  emptyFilters,
  isFiltered,
  type CollectionFilters,
} from '@/features/collection/filters';
import { invalidateAfterWatchlistChange } from '@/features/collection/invalidate';
import { useWatchlist } from '@/features/collection/use-collection';
import { mustReconcile, newOperationId, setWatchlist } from '@/features/collection/writes';
import { PeoplePicker } from '@/features/people/PeoplePicker';
import { track } from '@/lib/analytics';
import { posterUri } from '@/lib/images';
import {
  Button,
  DismissFooter,
  EmptyScoreBadge,
  EmptyState,
  FilterChip,
  ScoreBadge,
  Sheet,
  SheetHeader,
  SkeletonRow,
  Text,
  TitleRow,
} from '@/ui/components';
import { createThemedStyles, useTheme } from '@/ui/tokens';
import { HONEY } from '@/ui/tokens/wine';

import {
  GROUP_PICKS_MIN,
  GROUP_PICKS_MIN_MEMBERS,
  hasSharedSaves,
  reasonFor,
  selectGroupPicks,
  sourceMix,
  type GroupPick,
} from './group-picks';
import { useRecommendRecipients } from './use-recommend';
import type { Medium } from './use-for-you';
import { useGroupPicks } from './use-group-picks';
import type { GroupPicksSession } from './use-group-picks-visit';

export type GroupPicksSheetProps = {
  viewerAvatar?: string | null;
  viewerId: string;
  /** The wall the sheet was opened from. Movies answers movies; TV answers series. */
  medium: Medium;
  onClose: () => void;
  /**
   * §62 open defect 2. When given, opening a result hands the temporary group to the screen
   * instead of closing it, so Back from the title can reopen on the same people, results and
   * place. Without it the sheet keeps its original behaviour and closes.
   */
  onLeaveForTitle?: (session: GroupPicksSession) => void;
  /** A group handed over by `onLeaveForTitle`, to reopen on. Ignored for another medium. */
  resume?: GroupPicksSession | null;
  /**
   * `'page'`: drawn as the body of the Group Picks route (§65.2 #06, new layout) instead of a
   * sheet. The route stays mounted under a title, so opening a result simply pushes — the
   * people, the answer, the filters and the scroll are still there on Back — and leaving the
   * page (`onClose`, Close or Back) is the explicit exit that clears the group.
   */
  presentation?: 'sheet' | 'page';
  /**
   * **Back, handed to the host screen** (BI3 review). Given, the page does not listen for
   * Android Back itself: it keeps here the one step it owns (closing its open filter panel),
   * and the host's own focus-scoped handler runs it before closing the group
   * (`backThroughGroup`). One handler, one fixed order — filters, then the group — whatever
   * order focus effects re-register in after a title is popped.
   */
  backRef?: MutableRefObject<GroupBack | null>;
};

/** The page's own step on Back: true when it handled the press. */
export type GroupBack = () => boolean;

/**
 * The host screen's Back while the group is open inline: the group's own step first (its
 * filter panel), and only when it has none, closing the group. Always consumed.
 */
export function backThroughGroup(groupBack: MutableRefObject<GroupBack | null>, closeGroup: () => void) {
  if (!groupBack.current?.()) closeGroup();
  return true;
}

/**
 * Group Picks: who's watching, then what to watch.
 *
 * One ephemeral group per open. The selection lives in this component's state, the
 * scored answer lives in a five-minute query cache, and closing the sheet discards
 * the group — there is nothing to name, save, or invite anybody to. The people
 * offered are the same population RecommendSheet offers, through the same hook and
 * the same extracted picker, with the reader pinned into seat one.
 *
 * The results are a list rather than a wall because the reason is the row's second
 * fact, and a reason under a poster tile is a caption nobody reads. Each row gives
 * exactly one reason, worded from the aggregates the server returns; the trailing
 * number is the community bingd. score or the empty circle, never the group's
 * internal ranking, which stays internal.
 */
export function GroupPicksSheet({
  viewerAvatar,
  viewerId,
  medium,
  onClose,
  onLeaveForTitle,
  resume,
  presentation = 'sheet',
  backRef,
}: GroupPicksSheetProps) {
  const page = presentation === 'page';
  const theme = useTheme();
  const styles = useStyles();
  const router = useRouter();
  const queryClient = useQueryClient();
  const recipients = useRecommendRecipients(viewerId);
  /** A handed-over group from this same medium, or nothing: a clean start. */
  const [restored] = useState(() => (resume && resume.medium === medium ? resume : null));

  const [selected, setSelected] = useState<Set<string>>(() => new Set(restored?.selected ?? []));
  /** Null while choosing; the frozen member list once picks were asked for. */
  const [confirmed, setConfirmed] = useState<string[] | null>(restored?.confirmed ?? null);
  /**
   * This sheet's own filters, deliberately not shared with the For You wall: a group
   * deciding on comedy tonight is not the reader's standing mood. Reset with the sheet.
   */
  const [filters, setFilters] = useState<CollectionFilters>(
    () => restored?.filters ?? emptyFilters(),
  );
  /** How far down the results the reader is, kept so a title visit can return to it. */
  const scrollY = useRef(restored?.scrollY ?? 0);
  const listRef = useRef<ScrollView>(null);
  /** The saved offset is applied once, when the list first has room for it. */
  const scrollPending = useRef((restored?.scrollY ?? 0) > 0);
  const [filtering, setFiltering] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  /**
   * **Inline filters on the page** (BI3): the For You toolbar's compact disclosure panel,
   * opened under the count row rather than as a sheet over the results. The sheet keeps its
   * own modal filters, since it is already a sheet.
   */
  const inlineFilters = page && HONEY;
  // Android Back closes the open panel first. Inline on For You the screen's handler asks
  // for this step (`backRef`); as its own route the page listens, but only while focused, so
  // a title pushed over it or another tab is never answered by a panel it cannot see.
  const closeFilters = useCallback(() => {
    setFiltering(false);
    return true;
  }, []);
  const panelOpen = inlineFilters && filtering;
  /**
   * **Inside the For You tab** (P17-4): the page fills what the tab leaves under its toolbar,
   * with no Close (Find for a Group toggles it, and Back closes it) and no bottom inset of its
   * own, since the tab bar already stands on the safe area. The standalone route is
   * unchanged: its Close and inset stay.
   */
  const embedded = page && backRef !== undefined;
  /** A touch outside the inline panel closes it and discards its draft, as Back does. */
  const outside = useOutsideDismiss(panelOpen, closeFilters);
  useEffect(() => {
    if (!backRef) return;
    backRef.current = panelOpen ? closeFilters : null;
    return () => {
      backRef.current = null;
    };
  }, [backRef, panelOpen, closeFilters]);
  useFocusEffect(
    useCallback(() => {
      if (backRef || !panelOpen) return;
      const sub = BackHandler.addEventListener('hardwareBackPress', closeFilters);
      return () => sub.remove();
    }, [backRef, panelOpen, closeFilters]),
  );

  const people = recipients.data ?? [];
  const slate = useGroupPicks(viewerId, confirmed ?? [], medium, confirmed !== null);
  const watchlist = useWatchlist(viewerId);
  const savedIds = new Set((watchlist.data ?? []).map((row) => row.mediaItemId));

  /**
   * `group_picks_generated`, once per answer the reader was actually shown.
   *
   * Keyed to the query data itself: a new member set or medium is a new fetch and a
   * new emission; a filter change narrows in place and emits nothing, because the
   * filters are not in the query key by design.
   */
  const generated = slate.data;
  useEffect(() => {
    if (!generated) return;
    const shown = selectGroupPicks(generated.picks);
    track({
      name: 'group_picks_generated',
      props: {
        group_size: generated.effectiveMemberCount,
        result_count: shown.length,
        source_mix: sourceMix(shown),
        filter_count: 0,
      },
    });
  }, [generated]);

  const openPick = (pick: GroupPick, position: number) => {
    track({ name: 'group_picks_result_opened', props: { position } });
    // The sheet goes first: a push underneath an open modal navigates a screen nobody can
    // see. With `onLeaveForTitle` the group is handed to the screen rather than spent, so
    // Back from the title reopens it (§62 open defect 2). As a page nothing is handed over:
    // the route stays mounted underneath the title, with all of it.
    if (page) {
      // Nothing to hand over.
    } else if (onLeaveForTitle) {
      onLeaveForTitle({
        selected: [...selected],
        confirmed,
        filters,
        scrollY: scrollY.current,
        medium,
      });
    } else {
      onClose();
    }
    router.push(`/title/${pick.item.mediaItemId}`);
  };

  /**
   * One write at a time, and only from a settled watchlist (L1l, the B1225 WX2 contract in
   * `use-watchlist-toggle.ts`): a tap while the watchlist is loading or failed decided from
   * an empty set and saved a title that was already saved. A failed read is asked again
   * instead, and the write holds the next tap until the watchlist has been read again.
   */
  const saving = useRef<string | null>(null);
  const watchlistUnread = !watchlist.isSuccess && !watchlist.isError;
  const toggleSave = async (pick: GroupPick) => {
    if (saving.current) return;
    if (!watchlist.isSuccess || watchlist.isFetching) {
      if (watchlist.isError && !watchlist.isFetching) {
        void watchlist.refetch();
        Alert.alert('Could not load your watchlist', 'Check your connection and try again.');
      }
      return;
    }
    const mediaItemId = pick.item.mediaItemId;
    const present = !savedIds.has(mediaItemId);
    saving.current = mediaItemId;
    setBusy(mediaItemId);
    try {
      const result = await setWatchlist({ operationId: newOperationId(), mediaItemId, present });

      // Additions only, and only on `ok` — the same rule as every other bookmark.
      if (present && result.outcome === 'ok') {
        track({ name: 'watchlist_added', props: { surface: 'group_picks' } });
      }
      if (mustReconcile(result)) {
        await invalidateAfterWatchlistChange(queryClient, viewerId);
      }
      if (result.outcome === 'failed') {
        Alert.alert('Could not update watchlist', result.message);
      }
    } finally {
      saving.current = null;
      setBusy(null);
    }
  };

  // ------------------------------------------------------------------ choosing
  if (confirmed === null) {
    const groupSize = selected.size + 1;
    // Honey: who is chosen stays readable while a search hides their rows.
    const chosenPeople = [...selected]
      .map((id) => people.find((person) => person.id === id))
      .filter((person): person is NonNullable<typeof person> => Boolean(person));
    const chosen = HONEY || page
      ? [...selected]
          .map((id) => people.find((person) => person.id === id)?.name)
          .filter((name): name is string => Boolean(name))
      : [];
    const chosenSpoken =
      chosen.length <= 1
        ? chosen.join('')
        : `${chosen.slice(0, -1).join(', ')} and ${chosen.slice(-1).join('')}`;
    return (
      <GroupFrame
        page={page}
        embedded={embedded}
        onClose={onClose}
        // The standard browsing sheet (FU1113-B): the picker and the picks share one height.
        /**
         * **The CTA stays pinned, and Close sits quietly under it** (founder spec §4,
         * 2026-11-13). The picker scrolls above both; the CTA's behaviour is unchanged,
         * and Close is the sheet's standard, labelled way out — the scrim is hidden from
         * a screen reader, so a sheet without one leaves VoiceOver nowhere to go.
         */
        footer={
          <>
            {people.length > 0 ? (
              <View style={styles.actions}>
                {/**
                 * **The disabled button asks for what is missing** (founder, physical QA,
                 * 2026-09-08).
                 *
                 * The sheet opens with the reader already in seat one, so the button used to
                 * read `Get picks for 1` and be dead — a control offering to do the thing,
                 * for the number of people currently chosen, that refuses to do it. On a
                 * device that reads as broken rather than as unmet, and the reader is left to
                 * infer the rule from a greyed-out number.
                 *
                 * So below the minimum it states the requirement as an instruction, and at or
                 * above it counts. `GROUP_PICKS_MIN_MEMBERS` is the same rule the disabled
                 * state has always enforced — named, not changed. Nothing about who is asked
                 * for or what the server is sent moves.
                 */}
                <Button
                  label={
                    groupSize < GROUP_PICKS_MIN_MEMBERS
                      ? 'Add someone to get picks'
                      : `Get picks for ${groupSize}`
                  }
                  fit
                  onPress={() => {
                    // The friend search can still hold the keyboard; the picks need the room.
                    Keyboard.dismiss();
                    // A new group starts with the filter panel shut.
                    setFiltering(false);
                    setConfirmed([...selected]);
                  }}
                  disabled={groupSize < GROUP_PICKS_MIN_MEMBERS}
                  disabledReason="Choose at least one person to watch with."
                />
              </View>
            ) : null}
            {embedded ? null : <DismissFooter onPress={onClose} />}
          </>
        }
      >
        {/**
         * **One scroller for everything above the action** (independent review 2,
         * title-page sprint, 2026-11-06). At a large text size on a short phone the heading
         * and the sentence take several lines each; with the rows in a bounded list of their
         * own, the list was squeezed to nothing and the action pushed out of the sheet. Now
         * the heading, the question, the search, You and the rows scroll together and give
         * way first, and the action below them always stays in the sheet. Where everything
         * fits, nothing scrolls and nothing moves.
         */}
        <ScrollView
          style={styles.choosing}
          keyboardShouldPersistTaps="handled"
          testID="group-choosing"
        >
        {embedded ? (
          <View style={styles.whoHeader}>
            <Text variant="title2" heading="section" accessibilityRole="header">Who&apos;s watching?</Text>
            <Text variant="footnote" tone="secondary">Pick up to five friends to find something you’ll all enjoy.</Text>
          </View>
        ) : <SheetHeader title="Group Recommendations"  maxFontSizeMultiplier={HEADING_MAX_SCALE}>
          {/**
           * **One sentence saying what this is** (founder, physical QA, 2026-09-08).
           *
           * The sheet opened on a title, a question and a list of faces, which assumes
           * the reader already knows what this feature does. It is one of the few things
           * in bingd. that has no equivalent elsewhere, so it is precisely the screen
           * that cannot assume it — and the cost of explaining it is one line.
           *
           * Deliberately not a carousel, a tutorial or a dismissible tip. It sits above
           * the question rather than replacing it: this line says what will happen, and
           * `Who's watching?` is still the instruction for the control underneath.
           *
           * **Find for a Group, and Group Recommendations in here** (founder, title-page
           * sprint, 2026-11-06), after Group Picks and then Watch Together, which read as
           * watching in sync rather than recommendations for several people. Only the words
           * changed; the endpoint, analytics names and selected-person rules are still
           * `group_picks`. The sentence is the founder's and names no medium; the wall the
           * sheet was opened from still decides which medium the picks answer for.
           */}
          <Text variant="footnote" tone="secondary">
            Choose who’s watching, and get recommendations based on everyone’s tastes.
          </Text>
          <Text variant="footnote" tone="tertiary">
            Who&apos;s watching?
          </Text>
        </SheetHeader>}
        {page && chosenPeople.length > 0 ? (
          <View style={styles.selectedRow} testID="group-selected-row">
            <Text variant="caption" tone="tertiary">
              Watching with
            </Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.selectedChips}>
              {chosenPeople.map((person) => (
                <FilterChip
                  key={person.id}
                  icon="close"
                  label={person.name}
                  selected
                  accessibilityLabel={`Remove ${person.name} from the group`}
                  onPress={() =>
                    setSelected((previous) => {
                      const next = new Set(previous);
                      next.delete(person.id);
                      return next;
                    })
                  }
                />
              ))}
            </ScrollView>
          </View>
        ) : chosen.length > 0 ? (
          <Text
            variant="footnote"
            tone="secondary"
            numberOfLines={1}
            ellipsizeMode="middle"
            style={styles.status}
            accessibilityLabel={`With ${chosenSpoken}`}
            testID="group-chosen"
          >
            {chosen.length <= 2
              ? `With ${chosenSpoken}`
              : `With ${chosen.slice(0, 2).join(', ')} and ${chosen.length - 2} more`}
          </Text>
        ) : null}

        {recipients.isPending ? (
          <Text variant="footnote" tone="tertiary" style={styles.status}>
            Finding your people…
          </Text>
        ) : recipients.isError ? (
          <View style={styles.status}>
            <EmptyState
              kind="couldNotLoad"
              compact
              title="Could not load your friends"
              body="Check your connection and try again."
              action={{ label: 'Try again', onPress: () => void recipients.refetch() }}
            />
          </View>
        ) : people.length === 0 ? (
          <View style={styles.status}>
            <EmptyState
              kind="nothingYet"
              compact
              title="Nobody to watch with yet"
              body="Follow people to get picks for a group."
            />
          </View>
        ) : (
          <PeoplePicker
            people={people}
            selected={selected}
            onToggle={(personId) =>
              setSelected((previous) => {
                const next = new Set(previous);
                if (next.has(personId)) next.delete(personId);
                else next.add(personId);
                return next;
              })
            }
            pinned={{ name: 'You', avatarUri: viewerAvatar }}
            portraitRail={embedded && HONEY}
            max={6}
            searchPlaceholder="Search your friends"
            inline
          />
        )}
        </ScrollView>

      </GroupFrame>
    );
  }

  // ------------------------------------------------------------------- results
  const pool = slate.data?.picks ?? [];
  const visibleItems = applyFilters(
    pool.map((pick) => pick.item),
    filters,
  );
  const filteredPool = pool.filter((pick) =>
    visibleItems.some((item) => item.mediaItemId === pick.item.mediaItemId),
  );
  const picks = selectGroupPicks(filteredPool);
  const activeCount = activeFilterCount(filters);
  const memberNames = [
    'You',
    ...confirmed
      .map((id) => people.find((person) => person.id === id)?.name)
      .filter((name): name is string => Boolean(name)),
  ];

  return (
    <GroupFrame
      page={page}
      embedded={embedded}
      containerProps={outside.containerProps}
      onClose={onClose}
      // Dismiss-only from here: the picks are the content, and each row leads somewhere.
      // On a page, Change people goes back to choosing with the same people still chosen.
      footer={
        page ? (
          <View style={styles.actions}>
            <Button
              label="Change people"
              kind="secondary"
              fit
              onPress={() => {
                setFiltering(false);
                setConfirmed(null);
              }}
            />
            {embedded ? null : <DismissFooter onPress={onClose} />}
          </View>
        ) : (
          <DismissFooter onPress={onClose} />
        )
      }
    >
      <SheetHeader title="Group Recommendations" maxFontSizeMultiplier={HEADING_MAX_SCALE}>
        {/* The group, restated as names, so the list underneath has a visible subject.
            Labels rather than controls: the group is spent when the sheet closes. */}
        <View style={styles.members} accessibilityRole="text">
          {memberNames.map((name) => (
            <View key={name} style={[styles.memberChip, HONEY && styles.memberChipFits]}>
              <Text variant="caption" tone="secondary">
                {name}
              </Text>
            </View>
          ))}
        </View>
      </SheetHeader>

      {slate.isPending ? (
        <SkeletonRow count={5} />
      ) : slate.isError ? (
        <View style={styles.status}>
          <EmptyState
            kind="couldNotLoad"
            compact
            title="Could not get picks"
            body="Check your connection and try again."
            action={{ label: 'Try again', onPress: () => void slate.refetch() }}
          />
        </View>
      ) : (
        <>
          <View
            style={[styles.countRow, HONEY && styles.countRowWraps]}
            testID="group-picks-count-row"
          >
            <Text variant="footnote" tone="tertiary">
              {picks.length === 1 ? '1 pick' : `${picks.length} picks`}
            </Text>
            <View style={[styles.countChips, HONEY && styles.countChipsWrap]}>
              {/* Its touches are the panel's own, so a second press closes it (P17-4). */}
              <View onTouchStart={outside.onTouchInside}>
                <FilterChip
                  icon="options-outline"
                  label={activeCount ? `Filters · ${activeCount}` : 'Filters'}
                  selected={activeCount > 0}
                  onPress={() => setFiltering((open) => (inlineFilters ? !open : true))}
                />
              </View>
              {isFiltered(filters) ? (
                <FilterChip icon="close" label="Clear all" onPress={() => setFilters(emptyFilters())} />
              ) : null}
            </View>
          </View>

          {inlineFilters && filtering ? (
            <CollectionFilterSheet
              inline
              onTouchInside={outside.onTouchInside}
              items={pool.map((pick) => pick.item)}
              value={filters}
              showBuckets={false}
              onApply={(next) => {
                setFilters(next);
                setFiltering(false);
              }}
              onClose={() => setFiltering(false)}
            />
          ) : null}

          {pool.length === 0 ? (
            <View style={styles.status}>
              <EmptyState
                kind="nothingYet"
                compact
                title="Nothing to pick yet"
                body="A few more rankings will make these picks sharper."
              />
            </View>
          ) : picks.length === 0 ? (
            <View style={styles.status}>
              <EmptyState
                kind="nothingMatches"
                compact
                title="Nothing matches your filters"
                body="Try removing one, or clear them and start again."
                action={{ label: 'Clear all', onPress: () => setFilters(emptyFilters()) }}
              />
            </View>
          ) : (
            <ScrollView
              ref={listRef}
              style={styles.list}
              testID="group-picks-list"
              scrollEventThrottle={64}
              onScroll={(event) => {
                scrollY.current = event.nativeEvent.contentOffset.y;
              }}
              onContentSizeChange={(_, height) => {
                if (!scrollPending.current || height <= scrollY.current) return;
                scrollPending.current = false;
                listRef.current?.scrollTo({ y: scrollY.current, animated: false });
              }}
            >
              {!hasSharedSaves(picks) ? (
                <Text variant="footnote" tone="tertiary" style={styles.quiet}>
                  Nobody has saved the same titles yet, so these come from everyone&apos;s
                  taste.
                </Text>
              ) : null}
              {picks.map((pick, index) => {
                const isSaved = savedIds.has(pick.item.mediaItemId);
                return (
                  <TitleRow
                    key={pick.item.mediaItemId}
                    title={pick.item.title}
                    year={pick.item.year}
                    posterUri={posterUri(pick.item.posterPath, 'row')}
                    secondary={reasonFor(pick)}
                    wrapDetails={page}
                    trailing={
                      <View style={styles.trailing}>
                        {/* The bingd. community score, or the same empty circle the
                            title page shows below its sample floor. Never the group's
                            internal ranking. */}
                        {pick.communityScore == null ? (
                          <EmptyScoreBadge size="sm" />
                        ) : (
                          <ScoreBadge score={pick.communityScore} size="sm" />
                        )}
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={
                            isSaved
                              ? `Remove ${pick.item.title} from your watchlist`
                              : `Add ${pick.item.title} to your watchlist`
                          }
                          accessibilityState={{
                            selected: isSaved,
                            // Not yet known while the first read is out (L1l): not offered
                            // as "Add" until the watchlist says it is not there.
                            disabled: busy === pick.item.mediaItemId || watchlistUnread,
                          }}
                          disabled={busy === pick.item.mediaItemId || watchlistUnread}
                          hitSlop={theme.space[2]}
                          onPress={() => void toggleSave(pick)}
                        >
                          <Ionicons
                            name={isSaved ? 'bookmark' : 'bookmark-outline'}
                            size={theme.layout.icon.md}
                            color={isSaved ? theme.semantic.action : theme.text.tertiary}
                          />
                        </Pressable>
                      </View>
                    }
                    divided
                    onPress={() => openPick(pick, index + 1)}
                  />
                );
              })}
              {picks.length > 0 && picks.length < GROUP_PICKS_MIN && !isFiltered(filters) ? (
                <Text variant="footnote" tone="tertiary" style={styles.quiet}>
                  A few more rankings will make these picks sharper.
                </Text>
              ) : null}
            </ScrollView>
          )}
        </>
      )}

      {filtering && !inlineFilters ? (
        <CollectionFilterSheet
          // The whole returned pool, pre-filter, so the options describe everything the
          // group could see rather than what the current narrowing left.
          items={pool.map((pick) => pick.item)}
          value={filters}
          showBuckets={false}
          onApply={(next) => {
            setFilters(next);
            setFiltering(false);
          }}
          onClose={() => setFiltering(false)}
        />
      ) : null}
    </GroupFrame>
  );
}

/**
 * The sheet the minimal layout has always used, or the body of the Group Picks route. One
 * set of contents either way, so the two cannot drift in what they offer.
 */
function GroupFrame({
  page,
  embedded = false,
  containerProps,
  onClose,
  footer,
  children,
}: {
  page: boolean;
  /** Inside the For You tab: no bottom inset, which the tab bar already stands on. */
  embedded?: boolean;
  /** The page's outside-touch listener for the inline filter panel, while it is open. */
  containerProps?: ComponentProps<typeof View> | null;
  onClose: () => void;
  footer?: ReactNode;
  children: ReactNode;
}) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  if (!page) {
    return (
      <Sheet
        visible
        onClose={onClose}
        label="Group Recommendations"
        fullPage={HONEY}
        size="standard"
        footer={footer}
      >
        {children}
      </Sheet>
    );
  }
  return (
    <View style={styles.page} testID="group-picks-page" {...containerProps}>
      <View style={styles.pageBody}>{children}</View>
      {footer ? (
        <View
          style={[styles.pageFooter, embedded ? styles.pageFooterInTab : { paddingBottom: insets.bottom }]}
          testID="group-picks-page-footer"
        >
          {footer}
        </View>
      ) : null}
    </View>
  );
}

/**
 * The sheet's heading grows with the system text size only so far: at 2× on a 320pt
 * phone "Recommendations" no longer fits a line and broke mid-word (title-page sprint,
 * 2026-11-06). The cap was 1.5× of the 17pt `headline` — a 25.5pt ceiling. The heading is
 * the shared 22pt serif `title2` since 2026-11-13, so the cap is restated to hold the same
 * ceiling rather than the same ratio (1.15 × 22 ≈ 25.3pt; independent review). Still well
 * above the body text it heads.
 */
const HEADING_MAX_SCALE = 1.15;

const useStyles = createThemedStyles((theme) => ({
  // Gives way first when the sheet's 90% runs out, so the action below always shows.
  whoHeader: { padding: theme.layout.gutter, gap: theme.space[1] },
  choosing: { flexGrow: 0, flexShrink: 1 },
  members: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.space[2] },
  memberChip: {
    paddingHorizontal: theme.space[3],
    paddingVertical: theme.space[1],
    borderRadius: theme.radius.full,
    backgroundColor: theme.surface.sunken,
  },
  countRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: theme.layout.gutter,
    paddingBottom: theme.space[2],
  },
  countChips: { flexDirection: 'row', gap: theme.space[2] },
  // L3l (new layout): at 320pt and large text the count, Filters · 3 and Clear all wrap onto
  // further lines instead of running off the sheet; at regular sizes the row is unchanged.
  countRowWraps: { flexWrap: 'wrap', rowGap: theme.space[2] },
  countChipsWrap: { flexWrap: 'wrap', flexShrink: 1 },
  // A long name wraps inside its chip rather than pushing the chip past the edge.
  memberChipFits: { maxWidth: '100%' },
  // Shrinks to the room left above the Close footer; no fixed cap (it was 520).
  list: { flexShrink: 1 },
  quiet: { paddingHorizontal: theme.layout.gutter, paddingVertical: theme.space[2] },
  trailing: { flexDirection: 'row', alignItems: 'center', gap: theme.space[2] },
  status: { paddingHorizontal: theme.layout.gutter, paddingVertical: theme.space[2] },
  actions: {
    paddingHorizontal: theme.layout.gutter,
    paddingTop: theme.space[3],
  },
  selectedRow: {
    paddingHorizontal: theme.layout.gutter,
    paddingVertical: theme.space[2],
    gap: theme.space[1],
  },
  selectedChips: { gap: theme.space[2] },
  page: { flex: 1, backgroundColor: theme.surface.base },
  pageBody: { flex: 1 },
  pageFooterInTab: { paddingBottom: theme.space[2] },
  pageFooter: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: theme.border.hairline,
    backgroundColor: theme.surface.base,
  },
}));
