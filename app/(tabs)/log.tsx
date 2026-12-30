import { FlashList, type FlashListRef } from '@shopify/flash-list';
import { useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useNavigation, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';

import { warmTitle } from '@/features/title/warm-title';
import { useCurrentProfile } from '@/features/auth';
import { useCelebrationHandoff } from '@/features/awards/celebration-queue';
import { LogSheet, type LoggableTitle, type PostRank } from '@/features/collection/LogSheet';
import { useLoggedCollection, useWatchlist } from '@/features/collection/use-collection';
import { useMyScores, type MyScore } from '@/features/collection/use-score';
import { TitleRowActions } from '@/features/collection/TitleRowActions';
import { rankingStateOf, resumeSubject } from '@/features/collection/ranking-state';
import { invalidateAfterWatchlistChange } from '@/features/collection/invalidate';
import { mustReconcile, newOperationId, setWatchlist } from '@/features/collection/writes';
import { RankingSheet, type RankingSubject } from '@/features/ranking/RankingSheet';
import { allRows, type AllRow, type AllSection } from '@/features/search/all-sections';
import { cooldownClock, providerQueryOf } from '@/features/search/provider-budget';
import { rememberPersonPreview } from '@/features/person/preview';
import { useCastSearch, type CastSearchResult } from '@/features/search/use-cast-search';
import {
  seriesChildState,
  seriesSecondaryLine,
  type SeriesChildState,
} from '@/features/search/series-state';
import { HONEY } from '@/ui/tokens/wine';
import { SearchDiscovery } from '@/features/search/SearchDiscovery';
import { GenreShelfRow } from '@/features/search/GenreShelfRow';
import { categoryById, genreCategory } from '@/features/search/categories';
import { genreForQuery } from '@/features/search/genre-aliases';
import { useRecentSearches } from '@/features/search/use-recent-searches';
import { useScrollGatedEnd } from '@/features/search/use-scroll-gated-end';
import { useScrollReset } from '@/features/search/use-scroll-reset';
import { matchCue, useTitleSearch, yearOf, type SearchResult } from '@/features/search/use-title-search';
import { useUserSearch, type UserResult } from '@/features/search/use-user-search';
import { followLabel, noRelationship, useRelationships } from '@/features/profile/use-social';
import { track } from '@/lib/analytics';
import { posterUri, profileUri } from '@/lib/images';
import { useTabReset } from '@/ui/use-tab-reset';
import { theme, useTheme } from '@/ui/tokens';
import {
  AppHeader,
  CastRow,
  HeaderBoundary,
  Chip,
  EmptyState,
  Screen,
  SearchField,
  SectionHeader,
  SkeletonRow,
  Text,
  TitleMetadata,
  TitleRow,
  UserRow,
} from '@/ui/components';

/**
 * All first, because the filter is a narrowing of a search the user has already made
 * and the unnarrowed state is the one they arrive in.
 *
 * **Five chips, and All previews every kind** (founder, 2026-09-13; grouped 2026-09-14).
 * Movies and TV filter the title results. Cast and Users show one kind alone, in full. All
 * is four short sections, Movies, TV, Cast and Users, each with a See all that selects its
 * chip, so discovering that an actor or a friend is searchable does not depend on already
 * knowing which chip to press. The rows still say what they are (poster for a title, round
 * portrait for a person) and restrained section headers name the groups. See
 * `all-sections.ts` for who qualifies and in what order.
 *
 * **No result counts on the chips**, deliberately: a count per chip would mean running
 * every search for every kind on every keystroke, and the Cast count would cost a
 * provider request each time. The Cast section under All rides free on the title search.
 *
 * **Cast and Users, not People.** With performers searchable, one word for both would be
 * ambiguous: Cast is people TMDB credits on films and shows, and Users is people with a
 * Bingd account.
 */
const FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'movies', label: 'Movies' },
  { id: 'tv', label: 'TV' },
  { id: 'cast', label: 'Cast' },
  { id: 'users', label: 'Users' },
] as const;

type Filter = (typeof FILTERS)[number]['id'];

/**
 * The centre + tab. Opens directly into title search, which is why there is no separate
 * Search tab (screens.md §2). One field, results as compact rows, each with a log action.
 *
 * A film opens the log sheet. A series opens its seasons first, because a series is not
 * loggable and the season is the rankable unit (AD-1) — the alternative is letting the
 * user tap something and be told no.
 */
export default function LogScreen() {
  const router = useRouter();
  const profile = useCurrentProfile();
  const [input, setInput] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [fieldFocused, setFieldFocused] = useState(false);
  const [logging, setLogging] = useState<LoggableTitle | null>(null);
  const [ranking, setRanking] = useState<RankingSubject | null>(null);
  /**
   * What a finished ranking scored, held only while the log sheet is showing it.
   *
   * Kept beside `logging` rather than inside it: it is a fact about a session that has
   * ended, not about the title, and folding it into `LoggableTitle` would put it on
   * every other caller of that type for nothing.
   */
  const [placement, setPlacement] = useState<PostRank | null>(null);
  // The title the open ranking is about, kept because `logging` is cleared at the
  // handoff and the post-rank sheet needs the same `LoggableTitle` back.
  const [ranked, setRanked] = useState<LoggableTitle | null>(null);
  /** Which title's watchlist write is in flight, or null. Draws the disabled control. */
  const [watchlistBusy, setWatchlistBusy] = useState<string | null>(null);
  /** The same fact, written synchronously, which is what makes it a guard. See below. */
  const watchlistInFlight = useRef<string | null>(null);
  /** The field, so a re-tap of this tab can put the cursor back in it. */
  const field = useRef<TextInput>(null);

  /**
   * **Re-tapping the Search tab** (founder, physical iOS 1.0.1 build 8).
   *
   * Search has no nested route either — a query, a filter, a widened member list and an
   * open season picker are all states of this one screen — so the habit that works
   * everywhere else did nothing here. `useTabReset` is the shared subscription and holds
   * the rules; what is this screen's own is that its root is an *empty field with the
   * keyboard up*, which is the state the tab exists to put somebody in. It is the same
   * state `autoFocus` gives on a first arrival, reached the same way.
   *
   * Unconditional rather than "reset if there is something to reset". Everything cleared
   * here is a query somebody is done with, the field ends up focused either way, and a
   * branch would only mean the second tap of two behaving differently from the first.
   *
   * The log and ranking sheets are deliberately untouched. Both are modals over this
   * screen with a write in progress behind them, and the tab bar is not reachable while
   * either is up — closing one from here would be inventing an exit nobody pressed.
   */
  useTabReset(
    useCallback(() => {
      setInput('');
      setFilter('all');
      field.current?.focus();
    }, []),
  );

  /**
   * **Arriving on Users** (`memberSearch()`, People's empty state). Applied during render
   * against the last request seen and cleared in the effect, as Collection applies
   * `show: 'unranked'`: Search is a tab and stays mounted, so a second arrival is a second
   * request rather than a param that never changed. The query is left as it was.
   */
  const { show: showRaw } = useLocalSearchParams<{ show?: string | string[] }>();
  const navigation = useNavigation();
  // A repeated param (`?show=users&show=users`) arrives as an array that is new on every
  // render; compared as-is it would set state on every render (independent review 1). One
  // string, compared by value.
  const showParam = Array.isArray(showRaw) ? showRaw[0] : showRaw;
  const [askedFor, setAskedFor] = useState<string | undefined>(undefined);
  if (showParam !== askedFor) {
    setAskedFor(showParam);
    if (showParam === 'users') setFilter('users');
  }
  useEffect(() => {
    if (showParam !== 'users') return;
    // This screen's own setParams, not the router's: a launch at the link mounts the tab
    // before the root navigator is ready, and `router.setParams` throws there (C16;
    // LinkParamsRouter.test.tsx). The screen's navigation object clears this route's own
    // parameter, including on a tab entered by `router.replace`.
    navigation.setParams({ show: undefined } as never);
  }, [showParam, navigation]);

  const queryClient = useQueryClient();
  /** Drains the post-ranking celebration queue when the log flow ends. */
  const celebrate = useCelebrationHandoff();

  /**
   * The reader's own watchlist, read through the same hook the Feed and For You read it
   * through — so the bookmark on a Search row and the bookmark on a Feed row are drawing
   * the same set, and saving on one screen fills in the other.
   */
  const watchlist = useWatchlist(profile.id);
  const saved = useMemo(
    () => new Set((watchlist.data ?? []).map((entry) => entry.mediaItemId)),
    [watchlist.data],
  );

  /**
   * The reader's own ranking state, which is what a search row now leads with.
   *
   * Two reads, both already cached app-wide by the time anybody reaches Search from an
   * ordinary session: `useMyScores` keys on `['my-scores', id]` and `useLoggedCollection`
   * on the collection key the Collection tab and For You both populate. Neither carries
   * artwork — a search row needs a number and a yes/no, not a second copy of the
   * collection.
   */
  const myScores = useMyScores(profile.id);
  const logged = useLoggedCollection(profile.id);
  const scores = useMemo(() => myScores.data ?? new Map<string, MyScore>(), [myScores.data]);
  /**
   * The bucket of every unfinished native placement (`rankingStateOf`), by media id.
   *
   * **Internal only** (founder, final UI simplification 2026-09-21): the row draws the
   * same `+` for these as for a title never touched. What differs is the tap — it goes
   * straight back into the comparisons instead of asking "How was it?" again. An import
   * never has a bucket (20261018000100), so it is never in here.
   */
  const unfinishedBuckets = useMemo(
    () =>
      new Map(
        (logged.data?.entries ?? [])
          .filter(
            (entry) =>
              rankingStateOf({ ranked: scores.has(entry.mediaItemId), bucket: entry.bucket }) ===
              'unfinished',
          )
          .map((entry) => [entry.mediaItemId, entry.bucket as string] as const),
      ),
    [logged.data, scores],
  );
  /**
   * The reader's season history, grouped by series, for the series rows.
   *
   * Derived from the two reads already in hand rather than fetched: a series row asks a
   * question about seasons, and every season this reader has logged is in `logged` with
   * every score in `scores`. See `series-state.ts` for the bug this closes.
   */
  const seriesState = useMemo(
    () => seriesChildState(logged.data?.entries ?? [], (id) => scores.has(id)),
    [logged.data, scores],
  );

  const { recent, remember, clear } = useRecentSearches(profile.id);

  const {
    results,
    idle,
    isPending,
    isError,
    isPlaceholderData,
    retry,
    providerSearching,
    providerExhausted,
    providerRateLimited,
    providerAvailableAt,
    providerFailed,
    providerPeople,
    titlesSettled,
    loadingMorePages,
    morePagesFailed,
    morePagesRateLimited,
    morePagesAvailableAt,
    hasMorePages,
    loadMorePages,
    retryMorePages,
  } = useTitleSearch(input, {
    // No title rows are drawn under Users or Cast, so neither the catalogue nor the provider
    // is asked there.
    wide: filter !== 'users' && filter !== 'cast',
  });

  const cast = useCastSearch(input, filter === 'cast');

  const filtered = useMemo(() => {
    if (filter === 'all') return results;
    // Users and Cast are not narrowings of titles — each list holds its own rows alone,
    // so the title results are simply absent rather than "filtered to nothing".
    if (filter === 'users' || filter === 'cast') return [];
    return results.filter((result) =>
      filter === 'movies' ? result.kind === 'movie' : result.kind !== 'movie',
    );
  }, [results, filter]);

  // Always the server's ceiling. The cap that matters is a display one, applied below,
  // and asking for ten and then for thirty when See all is pressed would make the
  // expansion a second round trip that can fail.
  // Only where members are drawn: All and Users. Movies, TV and Cast never show one.
  const users = useUserSearch(input, profile.id, 30, filter === 'all' || filter === 'users');
  const userResults = useMemo(() => users.data ?? [], [users.data]);
  // Only where members are drawn: a cached member list under Movies, TV or Cast is not
  // looked up (B403Q).
  const membersShown = filter === 'all' || filter === 'users';
  const relationships = useRelationships(
    useMemo(() => (membersShown ? userResults.map((user) => user.id) : []), [membersShown, userResults]),
    profile.id,
  );

  /**
   * **What the page lists, per chip** (founder, 2026-09-13).
   *
   * - **All** is grouped: Movies, TV, Cast and Users, three rows each, each with a See all
   *   that selects its chip when the chip holds more. Nobody has to already know that Cast
   *   and Users exist to find Leonardo DiCaprio or a friend. Who qualifies, and in what
   *   order the sections fall, is `all-sections.ts`: every type is gated on its own
   *   relevance and never scored against another.
   * - **Movies and TV** are title-only narrowings.
   * - **Users** is every account the server returned, no gate and no cap: the chip press
   *   is the intent the gate would be guessing.
   * - **Cast** is its own screen state (`CastResults`).
   *
   * The Cast section under All rides on the title search's own provider answer, so it
   * costs no request of its own. It replaced "See all N people", which widened the list
   * in place; See all now goes where the whole list already is.
   */
  const peopleMode = filter === 'users';
  const page = useMemo(() => {
    if (filter === 'all') {
      return allRows({
        query: input,
        titles: results,
        people: providerPeople,
        users: userResults,
        // Cast and Users wait for every title this query will get, so neither is drawn and
        // then pushed down by titles arriving above it.
        ready: titlesSettled,
      });
    }
    if (filter === 'users') {
      return {
        rows: userResults.map((user) => ({ type: 'user' as const, user })),
        cast: [],
        users: userResults,
      };
    }
    return {
      rows: filtered.map((result) => ({ type: 'title' as const, result })),
      cast: [],
      users: [],
    };
  }, [filter, input, results, providerPeople, userResults, filtered, titlesSettled]);
  const shownUsers = page.users;

  /**
   * The dataset the list is showing: which chip, and the query as the search normalises it.
   * A change starts the list at the top (`useScrollReset`); a page appended to the same
   * chip and query does not change it, so reading down never jumps back.
   */
  const listKey = `${filter}|${providerQueryOf(input)}`;

  /**
   * History is written on commitment, never on typing.
   *
   * The two commitments are submitting the field and choosing a result; nothing else
   * writes. This used to record whatever the debounced field held whenever that query
   * returned rows, and since every prefix of a real title returns rows, the history
   * filled with the keystrokes on the way to one search — `100%`, `100% l`, `100% lo`.
   * A prefix is not a search someone made, it is a search they were interrupted in the
   * middle of, and offering it back is offering back the interruption.
   *
   * Choosing a result records the *title*, not the query that found it. The stored
   * strings are re-run as searches rather than restored from a cache, so a title is a
   * query that finds itself, and it is the thing the person was actually looking for —
   * "spiderman" is what they could remember, "Spider-Man: Brand New Day" is what they
   * meant.
   */
  const commitSelection = (title: string) => remember(title);

  /**
   * **A query that names a genre, offered its shelf** (§65.2 #03, new layout only).
   *
   * `genreForQuery` resolves the spellings a reader types ("sci fi", "sci-fi", "scifi",
   * "science fiction") to one genre; the shelf is the one Browse genres opens, looked up
   * through `categoryById` so only a real shelf is offered. Under All, Movies and TV, where
   * titles are the answer; not under Cast or Users, which are people. Shown with or without
   * title matches: a genre is rarely the title of anything.
   */
  const typedGenre =
    HONEY && !idle && (filter === 'all' || filter === 'movies' || filter === 'tv')
      ? genreForQuery(input)
      : null;
  const typedShelf = typedGenre ? categoryById(genreCategory(typedGenre).id) : null;
  const openTypedShelf = () => {
    if (!typedShelf) return;
    // Remembered by the shelf's name, so the four spellings are one recent search.
    commitSelection(typedShelf.title);
    router.push(`/search/${typedShelf.id}`);
  };

  const openUser = (user: UserResult) => {
    commitSelection(user.name);
    /**
     * `member_search_result_opened`.
     *
     * The position in the list and nothing else. **Not the query, not the handle, not
     * the display name** — what somebody typed into a search box is exactly the kind of
     * free text this app's analytics refuses to carry (`lib/analytics.ts`), and the
     * question the beta actually has is whether member search gets used at all and
     * whether people take the first result or scroll.
     *
     * One-based, so a chart's "1" means the top row rather than an index.
     */
    track({
      name: 'member_search_result_opened',
      props: { surface: 'search', position: shownUsers.indexOf(user) + 1 },
    });
    router.push(`/u/${user.username}`);
  };

  /**
   * The word beside a person's name, or nothing.
   *
   * A label, never a control — the founder's row is "[avatar] Display Name / @handle /
   * follow state where appropriate", and a Follow button inside a search result is one
   * mis-tap from a relationship the user did not mean to start, which the other person
   * is notified about either way. The action lives on the profile the row opens.
   */
  const relationshipLabel = (user: UserResult) => {
    // Your own row. `search_users` stopped returning it at `20260819000100`, so this is
    // a floor rather than a branch anybody reaches — kept because "Follow" against
    // yourself is a control that cannot exist, and a server that changed its mind
    // should not be able to draw one.
    if (user.id === profile.id) return 'You';

    const label = followLabel(relationships.data?.get(user.id) ?? noRelationship());
    // "Follow" is the *absence* of a relationship. Printing it would describe an action
    // nothing on this row performs — the action lives on the profile the row opens.
    if (label !== 'Follow') return label;

    /**
     * **Private, where there is nothing else to say.**
     *
     * `20260819000100` made private accounts findable, and a row that looks identical
     * to a public one sets up a surprise: the tap leads to a locked profile and the
     * Follow becomes a request somebody has to answer. Saying so on the row is the
     * difference between a considered ask and an accidental one.
     *
     * Only when there is no relationship to name. "Following" is the more useful word
     * for an account already approved, and it already implies the rest.
     */
    return user.visibility === 'private' ? 'Private' : null;
  };

  const openTitle = (result: SearchResult) => {
    commitSelection(result.title);
    warmTitle(queryClient, result.id);
    router.push(`/title/${result.id}`);
  };

  /**
   * A performer opens their person page — the same route a face in a cast strip opens,
   * keyed by TMDB's person id — which is where their filmography is fetched and cached.
   * The name is remembered, because it is what the reader was looking for.
   */
  const openCast = (person: CastSearchResult) => {
    commitSelection(person.name);
    // What this row already drew, for the person page to show while it loads.
    rememberPersonPreview(person.id, { name: person.name, profilePath: person.profilePath });
    router.push(`/person/${person.id}`);
  };

  const openLog = (result: SearchResult) => {
    commitSelection(result.title);

    /**
     * **`+` on a series ranks the show** (TV show & season ranking, 2026-11-14). It used to
     * open a season picker, because the season was the only rankable unit; a whole show is
     * now ranked in its own pool, and this is the show-level ranking. Its seasons are
     * ranked from the show's page, where each season row has its own `+`.
     */
    const title: LoggableTitle = {
      id: result.id,
      title: result.title,
      year: yearOf(result.release_date),
      posterUri: posterUri(result.poster_path, 'card'),
      kind: result.kind === 'season' ? 'season' : result.kind === 'series' ? 'series' : 'movie',
    };
    // An unfinished native placement resumes its session — `rank_start` restores the
    // comparison and every answer — rather than starting over from "How was it?".
    const bucket = unfinishedBuckets.get(result.id);
    const resume = bucket ? resumeSubject(title, bucket) : null;
    if (resume) {
      setRanking(resume);
      setRanked(title);
      setPlacement(null);
      return;
    }
    setLogging(title);
  };

  /**
   * **Search is a capture surface, not only a lookup one** (founder, 2026-09-06).
   *
   * The job is somebody seeing a film named on Instagram, opening bingd., searching it,
   * saving it and leaving. That was Search → title detail → find the bookmark → back
   * out; it is now one tap on the row.
   *
   * **The canonical path, and deliberately not a Search-shaped copy of it.** This is the
   * same `setWatchlist` RPC, the same `newOperationId`, the same `mustReconcile`
   * reconciliation and the same `invalidateAfterWatchlistChange` the Feed, For You,
   * Group Picks and the person page all use — so a title saved from here is a title
   * saved, with the same server-side consequences. `set_watchlist` writes the
   * `watchlist_added` feed event, so a save from Search is as visible to the reader's
   * followers as a save from anywhere else. Suppressing that because the tap happened on
   * a different screen would be a second product rule nobody asked for.
   *
   * `surface: 'search'` is the one thing that differs, and it is a label on an analytics
   * event rather than a difference in behaviour. It was already in the `Surface` union.
   */
  const toggleWatchlist = async (result: SearchResult) => {
    /**
     * One write in flight at a time, and the guard is a **ref** rather than the state
     * below it.
     *
     * The state is what draws the disabled control, and it cannot be the guard: two taps
     * inside one tick both read the same render's `watchlistBusy`, both see null, and
     * both spend an operation id on one intent. React has not re-rendered in between and
     * `disabled` has not taken effect either. A ref is written synchronously, so the
     * second tap sees the first.
     *
     * The Feed's toggle has the state-only version and is fine in practice, because
     * nothing there is as tappable as a row you are already looking at while deciding.
     * This is the surface built for speed, so it gets the guard that actually holds.
     */
    if (watchlistInFlight.current) return;
    watchlistInFlight.current = result.id;
    setWatchlistBusy(result.id);

    const present = !saved.has(result.id);
    const outcome = await setWatchlist({
      operationId: newOperationId(),
      mediaItemId: result.id,
      present,
    });
    watchlistInFlight.current = null;
    setWatchlistBusy(null);

    // Additions only, and only on `ok` — the Feed's rule, verbatim. `already_applied` is
    // one intent replayed rather than a second save.
    if (present && outcome.outcome === 'ok') {
      track({ name: 'watchlist_added', props: { surface: 'search' } });
    }

    // Reconciled before the error is shown, not instead of it: `set_watchlist` can commit
    // and lose its reply, and the client cannot tell that from a refusal. See the same
    // comment on the Feed's toggle for the review that established this.
    if (mustReconcile(outcome)) {
      invalidateAfterWatchlistChange(queryClient, profile.id);
    }

    if (outcome.outcome === 'failed') {
      Alert.alert('Could not update watchlist', outcome.message);
    }
  };

  return (
    <Screen masthead>
      {/* Brand row, then the field on a row of its own — the same second-row
          position the category selector holds on For You and Collection. The
          previous compaction put the field beside the lockup, which crowded the
          brand row; the founder's correction is the cross-tab header rhythm:
          row one is who you are looking at, row two is what you do here. */}
      <AppHeader />
      <HeaderBoundary />
      <View style={[styles.searchRow, HONEY && styles.searchRowFind]}>
        <SearchField
          ref={field}
          find={HONEY}
          accessibilityLabel="Search"
          // Names both halves, because the second was invisible while it sat behind
          // a chip. "@handle" rather than "a member" so the sigil is discoverable.
          placeholder="A film, a series, or @someone"
          value={input}
          onChangeText={setInput}
          onClear={() => setInput('')}
          autoFocus
          autoCorrect={false}
          autoCapitalize="none"
          returnKeyType="search"
          onSubmitEditing={() => remember(input)}
          onFocus={() => setFieldFocused(true)}
          onBlur={() => setFieldFocused(false)}
          accessibilityHint="Results appear as you type"
        />
      </View>

      {/* Hidden while idle. A filter over nothing is five buttons that do
          nothing, and the recent searches below are not filterable by kind.

          A horizontal scroller rather than a row, as the cast strip is: five chips fit
          a 360pt phone at the default text size and do not at the larger accessibility
          sizes, where a fixed row would clip the last one off the screen. `handled` so a
          chip tapped with the keyboard up is a chip pressed, not a keyboard dismissed. */}
      {idle ? null : (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          style={styles.filterScroller}
          contentContainerStyle={styles.filters}
        >
          {FILTERS.map((option) => (
            <Chip
              key={option.id}
              label={option.label}
              selected={filter === option.id}
              onPress={() => setFilter(option.id)}
            />
          ))}
        </ScrollView>
      )}

      {typedShelf ? <GenreShelfRow shelf={typedShelf} onPress={openTypedShelf} /> : null}

      {!idle && filter === 'cast' ? (
        <CastResults search={cast} onOpen={openCast} listKey={listKey} />
      ) : (
        <Results
          idle={idle}
          peopleOnly={peopleMode}
          users={shownUsers}
          usersLoading={users.isPending && !idle}
          usersError={users.isError}
          cast={page.cast}
          rows={page.rows}
          listKey={listKey}
          onSeeAll={setFilter}
          onOpenCast={openCast}
          relationshipLabel={relationshipLabel}
          onOpenUser={openUser}
          loading={isPending && !idle}
          error={isError}
          stale={isPlaceholderData}
          results={filtered}
          filtered={filter !== 'all' && results.length > 0 && filtered.length === 0}
          recent={recent}
          onClearRecent={clear}
          onPickRecent={setInput}
          viewerId={profile.id}
          recentExpanded={fieldFocused}
          onOpenDiscoveryTitle={(id) => {
            warmTitle(queryClient, id);
            router.push(`/title/${id}`);
          }}
          onOpenCategory={(id) => router.push(`/search/${id}`)}
          searchingWider={providerSearching}
          // A later page's progress belongs to the Movies or TV list that asked for it; All
          // is previews and never asks, so it does not report one either.
          loadingMore={filter !== 'all' && loadingMorePages}
          moreFailed={filter !== 'all' && morePagesFailed}
          moreRateLimited={morePagesRateLimited}
          moreAvailableAt={morePagesAvailableAt}
          // Movies and TV only. Users is one server answer, not pages, and All is previews:
          // its See all is the way to the rest, so reaching its end asks for nothing.
          hasMore={filter !== 'all' && !peopleMode && hasMorePages}
          onEndOfList={filter === 'all' || peopleMode ? undefined : loadMorePages}
          onRetryMore={retryMorePages}
          exhausted={providerExhausted}
          rateLimited={providerRateLimited}
          availableAt={providerAvailableAt}
          providerFailed={providerFailed}
          onRetry={retry}
          onOpenTitle={openTitle}
          onOpenLog={openLog}
          saved={saved}
          scores={scores}
          seriesState={seriesState}
          watchlistBusy={watchlistBusy}
          onToggleWatchlist={toggleWatchlist}
        />
      )}

      <LogSheet
        title={logging}
        /* Both exits end the post-ranking flow, so both drain the celebration queue —
           see the same pair on the title screen. Empty queue, nothing happens. */
        onClose={() => {
          setLogging(null);
          setPlacement(null);
          celebrate();
        }}
        surface="search"
        postRank={placement}
        onDone={() => {
          setLogging(null);
          setPlacement(null);
          celebrate();
        }}
        onRank={(bucket, mode) => {
          if (!logging) return;
          // The log sheet closes as the comparison opens. screens.md §4 asks for one
          // continuous motion, and two stacked sheets is the opposite of that.
          setRanking({
            id: logging.id,
            title: logging.title,
            bucket,
            posterUri: logging.posterUri,
            kind: logging.kind,
            mode,
          });
          setRanked(logging);
          setLogging(null);
        }}
      />

      <RankingSheet
        subject={ranking}
        onClose={() => setRanking(null)}
        // Back into the sheet the ranking came out of, on the title it was about.
        // `ranked` is that title held across the handoff — `logging` was cleared when the
        // comparison opened, because two stacked sheets is what screens.md §4 forbids.
        onFinishLog={(result) => {
          setRanking(null);
          if (!ranked) return;
          setPlacement(result);
          setLogging(ranked);
        }}
        surface="search"
      />
    </Screen>
  );
}

/**
 * The empty states are deliberately distinct (design-system.md §8): nothing typed
 * yet, nothing matched, the filter hid everything, and the request failed each read
 * differently and offer different actions. Collapsing them is the usual mistake.
 */
function Results({
  idle,
  peopleOnly,
  users,
  usersLoading,
  usersError,
  cast,
  rows,
  listKey,
  onSeeAll,
  onOpenCast,
  relationshipLabel,
  onOpenUser,
  loading,
  error,
  stale,
  results,
  filtered,
  recent,
  onClearRecent,
  onPickRecent,
  viewerId,
  recentExpanded,
  onOpenDiscoveryTitle,
  onOpenCategory,
  searchingWider,
  exhausted,
  rateLimited,
  availableAt,
  providerFailed,
  onRetry,
  onOpenTitle,
  onOpenLog,
  saved,
  scores,
  seriesState,
  watchlistBusy,
  onToggleWatchlist,
  loadingMore,
  moreFailed,
  moreRateLimited,
  moreAvailableAt,
  hasMore,
  onEndOfList,
  onRetryMore,
}: {
  idle: boolean;
  peopleOnly: boolean;
  /** The accounts on the page: the Users section under All, or every match under Users. */
  users: UserResult[];
  usersLoading: boolean;
  usersError: boolean;
  /** The performers in the Cast section under All. Empty on every other chip. */
  cast: CastSearchResult[];
  /** The page, in order: see `allRows`. */
  rows: AllRow[];
  /** Which chip and query the rows are for. A change starts the list at the top. */
  listKey: string;
  /** A section's See all: selects that section's chip. */
  onSeeAll: (section: AllSection) => void;
  onOpenCast: (person: CastSearchResult) => void;
  relationshipLabel: (user: UserResult) => string | null;
  onOpenUser: (user: UserResult) => void;
  loading: boolean;
  error: boolean;
  stale: boolean;
  results: SearchResult[];
  filtered: boolean;
  recent: string[];
  onClearRecent: () => void;
  onPickRecent: (query: string) => void;
  /** §65.2 #03: the field has focus, so the history opens out. */
  viewerId: string;
  recentExpanded: boolean;
  onOpenDiscoveryTitle: (mediaItemId: string) => void;
  onOpenCategory: (categoryId: string) => void;
  searchingWider: boolean;
  exhausted: boolean;
  rateLimited: boolean;
  /** When wider search comes back, while rate limited. */
  availableAt: number | null;
  providerFailed: boolean;
  onRetry: () => void;
  onOpenTitle: (result: SearchResult) => void;
  /** Media ids on the reader's watchlist, from the canonical `useWatchlist`. */
  saved: Set<string>;
  /** Every score this reader has given, by media id (`useMyScores`). */
  scores: Map<string, MyScore>;
  /** Season activity per series id, for the series rows (`series-state.ts`). */
  seriesState: Map<string, SeriesChildState>;
  /** The id of the title whose watchlist write is in flight, or null. */
  watchlistBusy: string | null;
  onToggleWatchlist: (result: SearchResult) => void;
  /** A further page of provider titles is on its way. */
  loadingMore: boolean;
  /** A further page failed. `onRetry` asks for it again. */
  moreFailed: boolean;
  /** …because this hour's provider budget is spent. */
  moreRateLimited: boolean;
  /** When a refused later page can be asked for again. */
  moreAvailableAt: number | null;
  /** The provider has another page of titles for this query. */
  hasMore: boolean;
  /** Asks for the next page of titles; returns whether it asked. Absent where there are none. */
  onEndOfList?: () => boolean;
  /** Asks again for a later page that failed, and nothing else. */
  onRetryMore: () => void;
  onOpenLog: (result: SearchResult) => void;
}) {
  const theme = useTheme();
  // Declared before the early returns below, as every hook must be.
  const { onScrollBeginDrag, onEndReached } = useScrollGatedEnd(onEndOfList, rows.length);
  const list = useScrollReset<FlashListRef<AllRow>>(listKey);

  // Search opens on discovery. The members-only entry keeps its own prompt.
  if (idle && !peopleOnly) {
    return (
      <SearchDiscovery
        viewerId={viewerId}
        recent={recent}
        expanded={recentExpanded}
        onPickRecent={onPickRecent}
        onClearRecent={onClearRecent}
        onOpenTitle={onOpenDiscoveryTitle}
        onOpenCategory={onOpenCategory}
      />
    );
  }

  if (idle) {
    return (
      <ScrollView
        contentContainerStyle={styles.idle}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
      >
        <EmptyState
          kind="nothingYet"
          compact
          title="Find people"
          body="Search by name or @username."
        />
      </ScrollView>
    );
  }

  /**
   * The People chip: the list is member rows alone. Title-search states — its error,
   * its loading, its footers — have nothing to say here, so the empty branches come
   * before them and speak only about the member read. When somebody *did* match, the
   * chip falls through to the same list every other chip renders.
   */
  if (peopleOnly && users.length === 0) {
    if (usersLoading) return <SkeletonRow count={6} />;
    if (usersError) {
      return (
        <EmptyState
          kind="couldNotLoad"
          title="Could not search"
          body="Search needs a connection. Your own collection works offline."
        />
      );
    }
    return (
      <EmptyState
        kind="nothingMatches"
        title="Nobody by that name"
        body="Search a display name or an @handle."
      />
    );
  }

  // Accounts and performers already on the page. Either keeps the list up when the titles
  // failed or came back empty: they are rows the reader can act on.
  const others = users.length + cast.length;

  // A title error owns the page only when there is nothing else on it. With people
  // in hand the list stays — dropping rows the reader can act on because a *different*
  // query failed is the review-61 finding — and the failure becomes a footer below
  // them, in the same place the wider-search failure already reports.
  if (!peopleOnly && error && others === 0) {
    return (
      <EmptyState
        kind="couldNotLoad"
        title="Could not search"
        body="Search needs a connection. Your own collection works offline."
        action={{ label: 'Try again', onPress: onRetry }}
      />
    );
  }

  if (!peopleOnly && loading && others === 0) return <SkeletonRow count={6} />;

  if (!peopleOnly && results.length === 0 && others === 0) {
    // Nobody matched either, and the member read is still in flight. Saying "nothing
    // matches that" now would be a claim about a question still being asked.
    if (usersLoading) return <SkeletonRow count={6} />;

    // Several different silences, and saying the wrong one is worse than saying
    // nothing. Still looking is not the same as having looked and found nothing;
    // being rate limited is not a statement about the catalogue at all; and a
    // filter hiding every row is not a failed search.
    if (filtered) {
      // "Search further" says what it is doing, and says so when it fails: this page has no
      // list, so the footer that reports a later page is not on screen to do it.
      if (loadingMore) {
        return (
          <View style={styles.status}>
            <Text variant="body" tone="tertiary">
              Loading more…
            </Text>
          </View>
        );
      }
      if (moreFailed) {
        return (
          <EmptyState
            kind="couldNotLoad"
            title="More results did not load"
            body={
              moreRateLimited
                ? `Too many searches to load more just now. ${widerSearchReturns(moreAvailableAt)}`
                : 'Nothing of this kind on the first page, and the next page did not answer.'
            }
            action={{ label: 'Try again', onPress: onRetryMore }}
          />
        );
      }
      return (
        <EmptyState
          kind="nothingMatches"
          title="Nothing in this filter"
          body="There are results, just not of this kind. Try All."
          // Page 1 may simply have held none of this kind. With more pages to read, the
          // filter is not the end of the search.
          action={
            hasMore && onEndOfList
              ? { label: 'Search further', onPress: () => void onEndOfList() }
              : undefined
          }
        />
      );
    }

    if (searchingWider) {
      return (
        <View style={styles.status}>
          <Text variant="body" tone="tertiary">
            Looking further afield…
          </Text>
        </View>
      );
    }

    return (
      <EmptyState
        kind={providerFailed && !rateLimited ? 'couldNotLoad' : 'nothingMatches'}
        title={
          rateLimited
            ? 'Too many searches'
            : providerFailed
              ? 'Could not search wider'
              : 'Nothing matches that'
        }
        body={
          rateLimited
            ? // Not "give it a minute": the budget is per clock hour, so the honest
              // answer can be most of an hour away, and it is a time the app knows.
              widerSearchReturns(availableAt)
            : providerFailed
              ? // Not "nothing matches". The catalogue was searched and the
                // wider lookup broke, so the app does not actually know whether
                // this title exists.
                'Your catalogue has nothing, and the wider search did not answer.'
              : exhausted
                ? 'Check the spelling, or try the original title.'
                : 'Try a shorter search.'
        }
        action={
          // Rate limited included: the list footer has always offered it there, and the empty
          // page is the one place a reader stuck in the cooldown has nothing else to press.
          providerFailed ? { label: 'Try again', onPress: onRetry } : undefined
        }
      />
    );
  }

  // Somebody matched and the titles failed or came back empty. The list plainly has
  // people in it, so what happened to the titles is a footer under them rather than a
  // page-level state — and an error is named as one, never as "no titles match".
  const titlesError = !peopleOnly && error;
  // Not while the wider search is still out: with only people on the page, "no titles
  // match" before the provider has answered is a claim about a question still being asked.
  const titlesEmpty = !peopleOnly && !error && results.length === 0 && !searchingWider;

  return (
    <View style={styles.list}>
      <FlashList
        extraData={theme}
        ref={list}
        // FlashList 2 keeps the first visible row in place when data changes, by scrolling
        // after it re-measures — which would undo `useScrollReset`'s return to the top one
        // commit later, and hide rows that arrive above the top (independent review). A
        // search list is read from its top, so neither is wanted.
        maintainVisibleContentPosition={SEARCH_LIST_POSITION}
        data={rows}
        getItemType={(item) => item.type}
        // The wider search runs after the local one and adds to it, so its progress is
        // a footer rather than a state: the rows already found stay put and usable.
        ListFooterComponent={
          titlesError ? (
            <EmptyState
              kind="couldNotLoad"
              compact
              title="Could not search titles"
              body="Search needs a connection. Your own collection works offline."
              action={{ label: 'Try again', onPress: onRetry }}
            />
          ) : titlesEmpty ? (
            <>
              {loading ? <SkeletonRow count={4} /> : null}
              <EmptyState
                kind="nothingMatches"
                compact
                title="No titles match that"
                body="Nothing in the catalogue by that name."
              />
            </>
          ) : !peopleOnly && searchingWider ? (
            <View style={styles.status}>
              <Text variant="footnote" tone="tertiary">
                Looking further afield…
              </Text>
            </View>
          ) : !peopleOnly && loadingMore ? (
            <View style={styles.status}>
              <Text variant="footnote" tone="tertiary">
                Loading more…
              </Text>
            </View>
          ) : !peopleOnly && moreFailed ? (
            <View style={styles.status}>
              <Text variant="footnote" tone="secondary">
                {moreRateLimited
                  ? `Too many searches to load more just now. ${widerSearchReturns(moreAvailableAt)}`
                  : 'More results did not load.'}
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Load more results again"
                onPress={onRetryMore}
                hitSlop={theme.space[2]}
              >
                <Text variant="callout" tone="action">
                  Try again
                </Text>
              </Pressable>
            </View>
          ) : !peopleOnly && providerFailed ? (
            /**
             * A partial list has to say it is partial.
             *
             * This message used to appear only when the list was *empty*, which meant
             * the one case it most needed to cover was the one it missed: rows found
             * locally, wider search refused, and a user reading a short list as the
             * whole answer. That is the founder's `spiderman` failure wearing a
             * different hat — the catalogue looking complete when it is not — so
             * fixing the gate without fixing this would have left the same silence
             * one step further along.
             */
            <View style={styles.status}>
              <Text variant="footnote" tone="secondary">
                {rateLimited
                  ? `Too many searches to look wider just now. These are from your catalogue only. ${widerSearchReturns(availableAt)}`
                  : 'The wider search did not answer, so this may not be everything.'}
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Search wider again"
                onPress={onRetry}
                hitSlop={theme.space[2]}
              >
                <Text variant="callout" tone="action">
                  Try again
                </Text>
              </Pressable>
            </View>
          ) : !peopleOnly && hasMore && onEndOfList ? (
            /**
             * The way on for a list the end event cannot reach: too short to drag, or a
             * filter that kept two rows of a page. A quiet text control in the footer, the
             * same weight as Try again, not a button; scrolling to it loads the page anyway.
             */
            <View style={styles.status}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Show more results"
                onPress={() => void onEndOfList()}
                hitSlop={theme.space[2]}
              >
                <Text variant="callout" tone="action">
                  Show more results
                </Text>
              </Pressable>
            </View>
          ) : null
        }
        keyExtractor={(item) =>
          item.type === 'user'
            ? `user:${item.user.id}`
            : item.type === 'title'
              ? `title:${item.result.id}`
              : item.type === 'cast'
                ? `cast:${item.person.id}`
                : `header:${item.section}`
        }
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={styles.results}
        // A further page only for a reader who is scrolling: see `useScrollGatedEnd`.
        onScrollBeginDrag={onScrollBeginDrag}
        onEndReached={onEndReached}
        onEndReachedThreshold={0.5}
        renderItem={({ item }) => {
          if (item.type === 'header') {
            // The design system's one section header: maroon label, compact, no card. See all
            // selects the section's chip, which is where the whole list already is, and is
            // offered only when that chip holds more than the preview.
            const { section } = item;
            return item.seeAll ? (
              <SectionHeader editorial editorialSize="search"
                title={SECTION_TITLES[section]}
                actionLabel="See all"
                actionAccessibilityLabel={SEE_ALL_LABELS[section]}
                onPressAction={() => onSeeAll(section)}
              />
            ) : (
              <SectionHeader editorial editorialSize="search" title={SECTION_TITLES[section]} />
            );
          }
          if (item.type === 'user') {
            return (
              <UserRow
                name={item.user.name}
                username={item.user.username}
                avatarUri={item.user.avatarUri}
                relationship={relationshipLabel(item.user)}
                onPress={() => onOpenUser(item.user)}
              />
            );
          }
          if (item.type === 'cast') {
            return (
              <CastRow
                name={item.person.name}
                portraitUri={profileUri(item.person.profilePath)}
                knownFor={item.person.knownFor}
                onPress={() => onOpenCast(item.person)}
              />
            );
          }
          const title = item.result;
          // The reader's own state for this title, which is what the leading control is.
          const myScore = scores.get(title.id) ?? null;
          return (
            // Stale dims only what is stale — the title results lagging a beat behind
            // the keystroke, kept legible rather than blinking away. The person rows
            // come from their own query and stay at full strength.
            <View style={stale ? styles.stale : undefined}>
              <TitleRow
                divided={HONEY}
                spacious={HONEY}
                // The owner's active rows: the year opens the metadata line (BI3).
                yearInDetails={HONEY}
                title={title.title}
                year={yearOf(title.release_date)}
                posterUri={posterUri(title.poster_path)}
                // The matched performer or language, when the adapter matched one: the row
                // says why it answers "Nani Telugu". The existing tertiary line, nothing new.
                tertiary={matchCue(title.match)}
                secondary={
                  title.kind === 'series' ? (
                    /**
                     * **A series says what the reader has already done with it** (founder,
                     * physical Android, 2026-09-07).
                     *
                     * It said only what it was — `Series · 3 seasons` — so a show whose
                     * first season this reader had ranked was indistinguishable from one
                     * they had never opened, `+` and all. The fact lives on the season and
                     * the row is about the series; `seriesChildState` is the join.
                     *
                     * The line is unchanged since 2026-11-14, and the trailing control now
                     * follows the show's own ranking: its score once the show is ranked,
                     * else the `+` that starts a show-level ranking.
                     */
                    seriesSecondaryLine(title.season_count, seriesState.get(title.id))
                  ) : (
                    <TitleMetadata
                      year={yearOf(title.release_date)}
                      runtimeMinutes={title.runtime_minutes}
                      genres={title.genres}
                      showYear={HONEY}
                    />
                  )
                }
                /**
                 * **Now `TitleRowActions`, shared with list rows** (founder QA, 2026-09-21):
                 * a ranked title shows its score circle alone; an unranked one shows the
                 * Rank/log action and the one-tap Watchlist. The history below still holds.
                 *
                 * **Ranking state first, Watchlist second** (founder, 2026-09-06).
                 *
                 * The order was bookmark then `+`, and the founder's own use case is what
                 * reversed it: see a title recommended somewhere else, search bingd., act,
                 * leave. Ranking is what this app is for, so the ranking control leads and
                 * saving-for-later follows it.
                 *
                 * **The leading control is ranked or not** (founder, final UI
                 * simplification 2026-09-21): their score, in the app's one score
                 * treatment, or the canonical `+` — the same `+` for a title never touched,
                 * one watched or imported and never ranked, and a ranking left unfinished.
                 *
                 * Every tap leads to the **same** `LogSheet` this screen already opened,
                 * except an unfinished placement, which resumes its own session (`openLog`).
                 * There is no Search-specific ranking path: the sheet knows how to open a
                 * ranked title for a rebucket or a rerank, and inventing a second route
                 * into ranking is how two flows come to disagree about what a re-rank is.
                 *
                 * **A series is ranked as a show** (2026-11-14): its own explicit show
                 * score once ranked, and otherwise the same `+`, which now starts the
                 * show-level ranking. Seasons are ranked from the show's page.
                 *
                 * Both controls carry `hitSlop`, so each clears 44pt without the row
                 * growing. The row itself still opens the title: these are `Pressable`
                 * children of `trailing`, outside `TitleRow`'s own press target.
                 */
                trailing={
                  <TitleRowActions
                    name={title.title}
                    kind={title.kind === 'series' ? 'series' : title.kind === 'season' ? 'season' : 'movie'}
                    score={myScore}
                    saved={saved.has(title.id)}
                    busy={watchlistBusy === title.id}
                    onRank={() => onOpenLog(title)}
                    onToggleWatchlist={() => onToggleWatchlist(title)}
                  />
                }
                onPress={() => onOpenTitle(title)}
              />
            </View>
          );
        }}
      />
    </View>
  );
}

/**
 * When a rate-limited provider search comes back, as a sentence.
 *
 * The time when the app knows it — always, once the refusal has been seen — and the
 * plain fact otherwise, rather than a guess dressed as a number.
 */
function widerSearchReturns(availableAt: number | null) {
  return availableAt
    ? `Wider search is back at ${cooldownClock(availableAt)}.`
    : 'Wider search is back within the hour.';
}

/**
 * The Cast chip: performers TMDB knows by the name being typed.
 *
 * Its own list rather than rows threaded into `Results`, because nothing on it overlaps:
 * no titles, no accounts, no local pass and no member gate. The states are the same set
 * the title search distinguishes — still settling, rate limited with a time, failed with a
 * retry, answered with nobody — and each says which it is. Titles already in Bingd are one
 * chip away under All, which is what the rate-limited copy points to.
 */
function CastResults({
  search,
  onOpen,
  listKey,
}: {
  search: ReturnType<typeof useCastSearch>;
  onOpen: (person: CastSearchResult) => void;
  /** Which query the performers are for. A new one starts the list at the top. */
  listKey: string;
}) {
  const { results } = search;
  const list = useScrollReset<FlashListRef<CastSearchResult>>(listKey);

  if (!results.length) {
    if (search.rateLimited) {
      return (
        <EmptyState
          kind="nothingMatches"
          title="Too many searches"
          body={`Cast search is back at ${
            search.availableAt ? cooldownClock(search.availableAt) : 'the top of the hour'
          }. Titles in your catalogue still show under All.`}
          // Offered anyway: the device cannot know about a different account's hour, and
          // a person asking once is not the app asking on every keystroke.
          action={{ label: 'Try again', onPress: search.retry }}
        />
      );
    }
    if (search.failed) {
      return (
        <EmptyState
          kind="couldNotLoad"
          title="Could not search cast"
          body="The cast search did not answer. Check your connection and try again."
          action={{ label: 'Try again', onPress: search.retry }}
        />
      );
    }
    if (search.answered) {
      return (
        <EmptyState
          kind="nothingMatches"
          title="Nobody in the cast by that name"
          body="Try their full name, as it appears in the credits."
        />
      );
    }
    return <SkeletonRow count={6} />;
  }

  return (
    <View style={styles.list}>
      <FlashList
        ref={list}
        maintainVisibleContentPosition={SEARCH_LIST_POSITION}
        data={results}
        keyExtractor={(person) => `cast:${person.id}`}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={styles.results}
        ListFooterComponent={
          search.rateLimited ? (
            <View style={styles.status}>
              <Text variant="footnote" tone="secondary">
                {`Too many searches to look again just now. Cast search is back at ${
                  search.availableAt ? cooldownClock(search.availableAt) : 'the top of the hour'
                }.`}
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Search cast again"
                onPress={search.retry}
                hitSlop={theme.space[2]}
              >
                <Text variant="callout" tone="action">
                  Try again
                </Text>
              </Pressable>
            </View>
          ) : search.failed ? (
            <View style={styles.status}>
              <Text variant="footnote" tone="secondary">
                The cast search did not answer, so these are from your last search.
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Search cast again"
                onPress={search.retry}
                hitSlop={theme.space[2]}
              >
                <Text variant="callout" tone="action">
                  Try again
                </Text>
              </Pressable>
            </View>
          ) : null
        }
        renderItem={({ item }) => (
          // The previous name's performers stay legible while the next one settles,
          // dimmed like stale title rows, rather than blinking to a skeleton per keystroke.
          <View style={search.stale || search.searching ? styles.stale : undefined}>
            <CastRow
              name={item.name}
              portraitUri={profileUri(item.profilePath)}
              knownFor={item.knownFor}
              onPress={() => onOpen(item)}
            />
          </View>
        )}
      />
    </View>
  );
}

/**
 * What each section header says, and what its See all says to a screen reader.
 *
 * Four See alls can be on one page, so each is named for what it opens: "See all" four
 * times is four controls a screen reader cannot tell apart. The chip labels, so the header
 * and the chip it selects say the same word.
 */
const SECTION_TITLES = {
  movies: 'Movies',
  tv: 'TV',
  cast: 'Cast',
  users: 'Users',
} as const satisfies Record<AllSection, string>;
const SEE_ALL_LABELS = {
  movies: 'See all movies',
  tv: 'See all TV',
  cast: 'See all cast',
  users: 'See all users',
} as const satisfies Record<AllSection, string>;

/** See the Results list: a search list starts at its top and is not anchored elsewhere. */
const SEARCH_LIST_POSITION = { disabled: true } as const;

const styles = StyleSheet.create({
  /**
   * The two quick actions on a title row.
   *
   * A gap rather than padding, so the row's height is still set by its type and the
   * poster still fits inside it — `TitleRow`'s rule, and what keeps a second control
   * from making Search rows taller than Collection's. The controls carry their 44pt
   * targets in `hitSlop`, which costs no layout at all.
   */
  // The field's own row under the brand row — the cross-tab second-row position the
  // category selector holds elsewhere. Gutter-aligned with the content below it.
  /**
   * The field sits where it did, flush under the header seam with `space[2]` below it.
   * `SearchField`'s 44pt box is 2pt taller than the drawn field above and below, for its
   * clear button's target (A11Y-44, A.2 #11): the top 2pt overlaps the foot of the seam's
   * shade, which draws nothing over it and takes no touches (`pointerEvents="none"`), and
   * the bottom 2pt comes out of the padding.
   */
  searchRow: {
    paddingHorizontal: theme.layout.gutter,
    marginTop: -2,
    paddingBottom: theme.space[2] - 2,
  },
  /**
   * §68 site v9: under the deep masthead, which has no seam to overlap, the find box sits
   * 16 below it; the first heading's line follows about 22 below the box.
   */
  searchRowFind: { marginTop: 0, paddingTop: HONEY?20:theme.space[4], paddingBottom: theme.space[3] },
  // Its own height only. A horizontal ScrollView in a column otherwise grows to fill the
  // screen and pushes the results below the fold.
  filterScroller: { flexGrow: 0 },
  filters: {
    flexDirection: 'row',
    gap: theme.space[2],
    paddingHorizontal: theme.layout.gutter,
    // Top as well as bottom because the row sits directly under the header seam.
    paddingTop: theme.space[2],
    paddingBottom: theme.space[2],
  },
  list: { flex: 1 },
  status: { padding: theme.layout.gutter, gap: theme.space[2], alignItems: 'flex-start' },
  stale: { opacity: 0.6 },
  idle: { paddingTop: theme.space[2], paddingBottom: theme.space[8] },
  results: { paddingBottom: theme.space[8] },
});
