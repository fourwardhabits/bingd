import { useQueryClient } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useNavigation, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';

import { warmTitle } from '@/features/title/warm-title';
import { useCurrentProfile } from '@/features/auth';
import {
  useLoggedCollection,
  useRankedCollection,
  useWatchlist,
  type CollectionMedium,
} from '@/features/collection/use-collection';
import {
  CollectionView,
  StateFill,
  initialViewState,
  isCollectionViewMode,
  type CollectionViewState,
} from '@/features/collection/CollectionView';
import { useRerank } from '@/features/collection/use-rerank';
import {
  filterByMedium,
  watchedItems,
  watchlistItems,
} from '@/features/collection/watched-rows';
import { useRankingBacklog } from '@/features/ranking/backlog';
import { useRefineCard } from '@/features/ranking/use-refine';
import { track } from '@/lib/analytics';
import { readPref, writePref } from '@/lib/prefs';
import { useTabReset } from '@/ui/use-tab-reset';
import { fontFamily, createThemedStyles, useTheme } from '@/ui/tokens';
import {
  AppHeader,
  Button,
  HeaderBoundary,
  EmptyState,
  MediumSelector,
  Screen,
  Sheet,
  SkeletonRow,
  Text,
} from '@/ui/components';
import { CompactSwitch, type CompactSwitchOption } from '@/ui/components/CompactSwitch';
import { HONEY } from '@/ui/tokens/wine';

type Segment = 'watched' | 'watchlist' | 'unranked';
/** Movies or TV; TV draws two rankings, seasons and shows (`CollectionMedium`). */
type Medium = CollectionMedium;

// The JS runtime survives tab changes, title visits and backgrounding.
const REMINDER_LAUNCH = Date.now();
type UnrankedNudgePref = 'never' | { launch: number; latestHistoryAt: number };
type NudgePrefs = Partial<Record<Medium, UnrankedNudgePref>>;
type NudgeState = {
  profileId: string;
  prefs: NudgePrefs;
};

const NUDGE_PREF_KEY = 'collection.unranked-nudge';

/**
 * Which side of the Movies/TV selector this reader was last on, per account.
 *
 * Local only, and deliberately not an account preference: it describes a device
 * habit rather than something about the user, so it does not belong in a table
 * that would then have to sync, migrate and be reasoned about server-side. It
 * rides the same `readPref`/`writePref` pair the nudge already uses.
 *
 * A TV-heavy reader was reopening Collection on Movies every single time and
 * switching back by hand. Movies stays the first-ever default — a new account
 * has no habit to remember — but after that the app follows the reader.
 */
const MEDIUM_PREF_KEY = 'collection.medium';

const isMedium = (value: unknown): value is Medium =>
  value === 'movies' || value === 'tv_seasons';

/**
 * **Movies or TV** — the side this tab remembers.
 *
 * Lists was a third mode here, an entry of the page's dropdown, from 2026-09-21 to the UI
 * cohesion pass (2026-11-06). It is the `My lists ›` link at the right of the count row
 * now, a push to the same screen Profile's manage link opens, so this tab has exactly the
 * two media to remember. A `'lists'` left in the store by the build before is not a side
 * and is ignored, like any other value this tab cannot draw: that reader opens on Movies.
 */
type CollectionMode = Medium;

const isMode = isMedium;

/** The medium, in the compact switch For You uses too, in the header's right corner. */
const COLLECTION_MEDIA: readonly CompactSwitchOption<Medium>[] = [
  { id: 'movies', label: 'Movies' },
  { id: 'tv_seasons', label: 'TV' },
];

/**
 * Poster or List, per account, across launches (founder §11).
 *
 * The same device-habit argument the medium preference above records, and the same
 * mechanism — `readPref`/`writePref` over the existing local store, no new native
 * dependency and no column. What differs is the default: Movies is the first-ever side
 * because a new account has no habit, and **Poster** is the first-ever mode because the
 * founder decided artwork is what a collection should open as. So an unset preference is
 * not "no opinion" here; it is an opinion the product holds until the reader overrules
 * it, at which point their choice is kept and reapplied on every launch.
 *
 * **Not to be confused with the Feed's Leaderboard toggle**, which is deliberately *not*
 * persisted (§6): Leaderboard is an alternate surface rather than a way of drawing the
 * same list, and a launch that opened on it would have replaced the homepage. The two
 * controls look alike on purpose and behave differently on purpose, and this is the
 * comment that says so on the side that does persist.
 */
const VIEW_MODE_PREF_KEY = 'collection.view-mode';

/**
 * **Watched, Watchlist or Unranked**, per account, across launches (founder, 2026-11-12).
 *
 * The third of this tab's device habits, and deliberately the same mechanism as the two
 * above: `readPref`/`writePref` over the existing local store, keyed by account, no column.
 * It is independent of the side — a reader on TV/Watchlist reopens on TV/Watchlist, and
 * either half can move without the other.
 *
 * **Only a choice writes it.** Watched is the first-ever default and is never saved on
 * mount, for the reason the view mode gives: a screen that stored its own default could
 * never change that default for anybody. What counts as a choice is listed at
 * `chooseSegment`; what does *not* is just as deliberate:
 *
 * - **The Unranked fallback.** A saved Unranked on a side that has nothing unranked draws
 *   Watched (`active` below), and the collection reads as having nothing unranked while it
 *   is still loading. Writing Watched there would erase the reader's choice on every cold
 *   start before the list arrived, so the display falls back and the store does not.
 * - **A navigation that asks for Unranked** (`show: 'unranked'`). It wins on arrival, over
 *   a read still in flight, but it is the importer's request rather than the reader's
 *   habit, so the saved segment stands until the reader's own next tap.
 */
const SEGMENT_PREF_KEY = 'collection.segment';

const isSegment = (value: unknown): value is Segment =>
  value === 'watched' || value === 'watchlist' || value === 'unranked';

/**
 * The user's own working surface (screens.md §5).
 *
 * Ranked and Watched used to be separate tabs and were largely the same list:
 * almost everything a user logs, they also rank. Two tabs that mostly agree
 * force a choice with no meaning behind it. They are now one Watched list
 * sorted by score, which reproduces the old Ranked tab exactly — score order
 * *is* position order — while also containing the unranked titles, each showing
 * a dashed Rank badge instead of a number. Unranked survives as a filter of that
 * list rather than as a different list.
 *
 * Lists is the fourth segment in the design and is absent here: there is no list
 * UI yet, and an empty tab that cannot be filled is worse than one that has not
 * arrived.
 *
 * Everything reads from the network. The SQLite mirror that would make a cold
 * start on the Underground show a collection rather than a skeleton does not
 * exist yet — see `client.md` §3.
 */
export default function CollectionScreen() {
  const theme = useTheme();
  const { fontScale } = useWindowDimensions();
  const styles = useStyles();
  const profile = useCurrentProfile();
  /** The side a navigation asked for, if any. See the effect that applies it. */
  const { medium: mediumParam, show: showParam } = useLocalSearchParams<{
    medium?: string;
    show?: string;
  }>();
  const navigation = useNavigation();
  const router = useRouter();
  const { data: loggedSummary } = useLoggedCollection(profile.id);
  /**
   * The segment, tagged with the account it belongs to — the shape `mediumPref` below has,
   * for the same reason: an account switch is then correct during the render that switches,
   * and a reader who is not the one this was set for sees Watched, never somebody else's
   * Watchlist, even while their own read is still out.
   */
  const [segmentPref, setSegmentPref] = useState<{ profileId: string; segment: Segment }>(() => ({
    profileId: profile.id,
    segment: 'watched',
  }));
  const segment: Segment = segmentPref.profileId === profile.id ? segmentPref.segment : 'watched';
  /**
   * The remembered side, tagged with the account it was read for.
   *
   * Carrying the id rather than resetting the value on sign-in is what makes a switch of
   * account correct *during the render that switches*, with no effect to fire and nothing
   * to clean up: a preference belongs to whoever it was read for, so one that does not
   * name the current reader is simply not theirs and the default stands.
   */
  const [mediumPref, setMediumPref] = useState<{ profileId: string; medium: CollectionMode }>(() => ({
    profileId: profile.id,
    /**
     * **A side asked for by whoever navigated here**, which today is See all on the
     * profile's Top ranked (2026-08-29).
     *
     * Seeded rather than applied in an effect, because it is known on the first render:
     * an effect would paint Movies and then correct itself, and setting state
     * synchronously inside one is the cascading render the lint rule exists to stop.
     *
     * Validated rather than trusted, like the stored value below, so a stale or
     * hand-typed link cannot put the selector in a state it has no tab for.
     */
    medium: isMedium(mediumParam) ? mediumParam : 'movies',
  }));
  const medium: Medium = mediumPref.profileId === profile.id ? mediumPref.medium : 'movies';
  const [showReminderOptions, setShowReminderOptions] = useState(false);
  const [nudgeState, setNudgeState] = useState<NudgeState | null>(null);
  const nudgePrefs = nudgeState?.profileId === profile.id ? nudgeState.prefs : null;
  const nudgePref = nudgePrefs?.[medium] ?? null;
  /**
   * Filters, sort, view mode and shuffle seed, owned here rather than by either
   * section, so they survive switching between Watched and Watchlist. A filter that
   * resets every time you glance at your watchlist is one nobody sets twice.
   */
  const [viewState, setViewState] = useState<CollectionViewState>(initialViewState);
  /** Whether this reader has touched the selector since their preference was read. */
  const chosenMedium = useRef(false);
  /** The same guard for the view control, for the same race. */
  const chosenMode = useRef(false);
  /** And for the segment: a tap, or a navigation's request, outranks a late read. */
  const chosenSegment = useRef(false);

  useEffect(() => {
    let cancelled = false;
    void readPref<NudgePrefs>(`${profile.id}.${NUDGE_PREF_KEY}`)
      .catch(() => null)
      .then((stored) => {
        if (cancelled) return;
        // Old dismissals were temporary and have no per-medium key.
        // Never convert one of those into a permanent opt-out.
        const prefs = stored && typeof stored === 'object' && !('dismissedAt' in stored)
          ? stored : {};
        setNudgeState({ profileId: profile.id, prefs });
      });
    return () => { cancelled = true; };
  }, [profile.id]);

  /**
   * The remembered side, applied when it arrives.
   *
   * Not gated on: the store is local and the collection is a network read, so the
   * stored side lands while the list is still a skeleton and there is nothing to
   * see flicker. `chosenMedium` is what stops a slow read from overruling a reader
   * who tapped TV in the meantime — the tap is the newer intent of the two, and a
   * preference that fights the control it came from is worse than none.
   *
   * The value is validated rather than trusted: a key left by an older build, or
   * one that failed to parse, must not put the selector in a state it cannot draw.
   */
  useEffect(() => {
    let cancelled = false;
    // The reader who touched the selector was the *previous* account. Left true, it would
    // make the incoming account's own stored side be discarded as though they had just
    // tapped the control themselves. A ref rather than state, so this costs no render.
    chosenMedium.current = false;
    readPref<unknown>(`${profile.id}.${MEDIUM_PREF_KEY}`)
      .then((stored) => {
        // **A side asked for by the navigation outranks the remembered one**, the same
        // way a tap on the selector does — see the seed in `useState` above. Without
        // this, See all under Movies opened Movies and then a slow preference read
        // moved it to TV, which is the defect from the other direction.
        if (cancelled || chosenMedium.current || isMedium(mediumParam)) return;
        if (isMode(stored)) setMediumPref({ profileId: profile.id, medium: stored });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [profile.id, mediumParam]);

  /**
   * The remembered segment, applied when it arrives.
   *
   * The view mode's shape below — `cancelled`, the ref reset per account, validated rather
   * than trusted, and resolved in both directions — so a miss or a failed read lands on
   * Watched for *this* account rather than leaving whatever was in state.
   *
   * **Declared before the `show: 'unranked'` effect, and that order is load-bearing.**
   * Effects run in declaration order, so this one resets `chosenSegment` and starts its
   * read first, and the navigation's effect then marks the segment chosen; the read finds
   * it chosen when it lands and stands down. The other way round, the reset would wipe the
   * navigation's mark on a first mount and a slow read could move Unranked to Watchlist.
   */
  useEffect(() => {
    let cancelled = false;
    chosenSegment.current = false;
    const settle = (stored: unknown) => {
      if (cancelled || chosenSegment.current) return;
      const next: Segment = isSegment(stored) ? stored : 'watched';
      setSegmentPref((current) =>
        current.profileId === profile.id && current.segment === next
          ? current
          : { profileId: profile.id, segment: next },
      );
    };
    readPref<unknown>(`${profile.id}.${SEGMENT_PREF_KEY}`)
      .then(settle)
      .catch(() => settle(null));
    return () => {
      cancelled = true;
    };
  }, [profile.id]);

  /**
   * **Unranked, asked for by name** (`unrankedMovies` in `src/lib/routes.ts`).
   *
   * The importer's summary ends on "Rank imported movies", and an import is films: so it
   * opens Movies on Unranked, whatever side and segment this tab was left on. Collection
   * is a tab and stays mounted, so the seeded medium above cannot carry this: it is
   * applied when it arrives and then cleared, the way the Feed applies `show: 'people'`,
   * so a second arrival is a second request rather than a param that never changed.
   *
   * `active` below still falls back to Watched while the side has nothing unranked, which
   * is also what it shows for the moment before the collection has loaded.
   *
   * Applied during render against the last request seen, rather than in the effect, for the
   * reason the seeded medium gives: state set inside an effect is a second paint of the
   * wrong segment. The effect only consumes the param, and marks the side as chosen so a
   * remembered side still being read from disk cannot overrule it.
   */
  const [askedFor, setAskedFor] = useState<string | undefined>(undefined);
  if (showParam !== askedFor) {
    setAskedFor(showParam);
    if (showParam === 'unranked') {
      setMediumPref({ profileId: profile.id, medium: 'movies' });
      // Not written: see `SEGMENT_PREF_KEY`. The reader's next tap is what saves.
      setSegmentPref({ profileId: profile.id, segment: 'unranked' });
    }
  }
  useEffect(() => {
    if (showParam !== 'unranked') return;
    chosenMedium.current = true;
    chosenSegment.current = true;
    // This screen's own setParams, not the router's: a launch at the link mounts the tab
    // before the root navigator is ready, and `router.setParams` throws there (C16;
    // LinkParamsRouter.test.tsx). The screen's navigation object clears this route's own
    // parameter, including on a tab entered by `router.replace`.
    navigation.setParams({ show: undefined } as never);
  }, [showParam, navigation]);

  /**
   * The remembered view mode, applied when it arrives.
   *
   * Deliberately the same shape as the medium read above, down to the `cancelled` flag
   * and the ref reset — two preferences with one pattern rather than two patterns, so a
   * fix to one is a fix to both.
   *
   * **Poster is not written on first use**, which is what makes "no saved preference"
   * a state that survives: the default lives in `initialViewState`, and the store gains
   * a key only when the reader actually chooses. A screen that saved its own default on
   * mount could never change that default for anybody who had opened Collection once.
   *
   * A value that fails `isCollectionViewMode` — a key left by the build that spelled
   * this `wall`, or one that failed to parse — is ignored rather than applied, so an
   * older string cannot put the control in a state it has no cell for.
   */
  useEffect(() => {
    let cancelled = false;
    chosenMode.current = false;
    readPref<unknown>(`${profile.id}.${VIEW_MODE_PREF_KEY}`)
      .then((stored) => {
        if (cancelled || chosenMode.current) return;
        /**
         * **Resolved in both directions, never only on a hit.**
         *
         * `viewState` is not tagged with the account it was read for, the way
         * `mediumPref` is — it holds filters and a sort as well, and tagging the whole
         * object would mean re-deriving four things to answer a question about one. So
         * the miss has to write too: without the `else`, an account that chose List
         * would hand its mode to the next account to sign in on the same device, which
         * has no stored preference and is owed the Poster default.
         */
        const mode = isCollectionViewMode(stored) ? stored : initialViewState().mode;
        setViewState((current) => (current.mode === mode ? current : { ...current, mode }));
      })
      .catch(() => {
        /**
         * A failed read resolves to the default too, rather than to whatever was there.
         *
         * Independent review's finding: `.catch(() => {})` left the *previous account's*
         * mode standing indefinitely on a store error, which is the same cross-account
         * leak the `else` branch above exists to close — reached by the one path that
         * skipped it. A store that refuses should cost the reader their preference, not
         * hand them somebody else's.
         */
        if (cancelled || chosenMode.current) return;
        const fallback = initialViewState().mode;
        setViewState((current) =>
          current.mode === fallback ? current : { ...current, mode: fallback },
        );
      });
    return () => {
      cancelled = true;
    };
  }, [profile.id]);

  /**
   * Every change to the view state, with the mode written through when it is the part
   * that moved.
   *
   * One handler rather than a second callback on `CollectionView`, because the component
   * owns four things in one object and splitting the mode out would mean it reporting the
   * same change twice. The comparison against the current mode is what keeps a filter tap
   * from writing the preference store — the founder's rule is that choosing List persists
   * List, not that touching the sort menu re-saves whatever mode you happen to be in.
   *
   * The write is not awaited and its failure is swallowed, exactly as the medium's is: a
   * store that refuses should cost the reader nothing more than opening on Poster next
   * time.
   */
  const changeView = (next: CollectionViewState) => {
    if (next.mode !== viewState.mode) {
      chosenMode.current = true;
      void writePref(`${profile.id}.${VIEW_MODE_PREF_KEY}`, next.mode).catch(() => {});
    }
    setViewState(next);
  };

  /**
   * Unranked titles **in the category being looked at**, which is the fix.
   *
   * The founder found it on the device: Movies showed an Unranked tab because a *TV
   * season* was unranked. `loggedSummary.unranked` spans the whole collection, and the
   * tab was drawn from its length — so one unranked season put an Unranked tab on the
   * Movies list, and tapping it produced an empty one, because the list underneath has
   * always filtered by medium (`watchlistItems(…, medium)`).
   *
   * The tab and the list it opens now ask the same question, through the same helper.
   * `filterByMedium` is the single definition of what belongs to which side — including
   * that a series counts as TV — so the two cannot drift apart again.
   */
  const unrankedFor = (which: Medium) =>
    filterByMedium(loggedSummary?.unranked ?? [], which).length;
  const unranked = filterByMedium(loggedSummary?.unranked ?? [], medium);
  const unrankedCount = unranked.length;
  // File imports can carry diary dates. Quick Add records a past watch
  // with neither a date nor a bucket. Only a new, still-unranked title counts.
  // Remember the server's addition time, so a relaunch, reordering the list
  // or ranking a title cannot make the same batch look new again.
  const latestHistoryAt = unranked.reduce((latest, item) => {
    if (item.kind === 'season' || !item.addedAt) return latest;
    if (!item.imported && (item.watchedOn || item.bucket)) return latest;
    return Math.max(latest, Date.parse(item.addedAt) || 0);
  }, 0);
  const rankedCount = loggedSummary?.rankedCount ?? 0;

  const segments: { id: Segment; label: string }[] = useMemo(
    () => [
      { id: 'watched', label: 'Watched' },
      { id: 'watchlist', label: 'Watchlist' },
      // Conditional: a tab that is empty for most users is a permanent reminder
      // of a chore nobody agreed to.
      ...(unrankedCount > 0 ? [{ id: 'unranked' as const, label: 'Unranked' }] : []),
    ],
    [unrankedCount],
  );

  // Ranking the last unranked title — or switching to a category with none — removes
  // the tab the user may be standing on. Derived rather than corrected in an effect:
  // the fallback applies in the same render the tab disappears, instead of one frame
  // later with a blank list in between. Watched, always, because it is the one segment
  // that is never absent.
  const active: Segment = segment === 'unranked' && unrankedCount === 0 ? 'watched' : segment;

  /**
   * **A segment the reader chose**, remembered for next time.
   *
   * Segment changes come through here from the marquee, the legacy Rank action,
   * the medium switch's fall back to Watched, and a re-press of the
   * tab. That last one is a choice too (founder, 2026-11-12): what the reader sees after it
   * is Watched, and a restart should show what they last saw rather than revive a Watchlist
   * they just pressed their way out of.
   *
   * Fire-and-forget, as the medium's write is: a store that refuses costs the reader
   * nothing more than opening on Watched next time.
   */
  const chooseSegment = useCallback(
    (next: Segment) => {
      chosenSegment.current = true;
      setSegmentPref({ profileId: profile.id, segment: next });
      void writePref(`${profile.id}.${SEGMENT_PREF_KEY}`, next).catch(() => {});
    },
    [profile.id],
  );

  /**
   * Switching Movies and TV, forgetting Unranked when the new side has none, and
   * remembering the choice for next time.
   *
   * The derivation above already draws the right tab, so the middle line is about the
   * state rather than the pixels: without it a reader who moved to Movies (no unranked,
   * so Watched) and back to TV would silently land on Unranked again, having chosen
   * Watched in between. Falling back deterministically means falling back for good.
   *
   * The write is not awaited and its failure is swallowed. Remembering the side is a
   * convenience, and a store that refuses should cost the reader nothing more than
   * opening on Movies next time.
   */
  const changeMedium = (next: CollectionMode) => {
    chosenMedium.current = true;
    setMediumPref({ profileId: profile.id, medium: next });
    if (segment === 'unranked' && unrankedFor(next) === 0) {
      // Saved, unlike the display-only fallback at `active`: this one is the consequence of
      // a tap, and "falling back for good" has to survive a restart to mean it.
      chooseSegment('watched');
    }
    void writePref(`${profile.id}.${MEDIUM_PREF_KEY}`, next).catch(() => {});
  };

  /**
   * **Re-tapping the Collection tab** (founder, physical iOS 1.0.1 build 8).
   *
   * Watchlist and Unranked are segments of this one route, so pressing the tab you are
   * already on had nothing to pop. `useTabReset` is the shared subscription and states
   * the rules; the root of this screen is the Watched list, which is the one segment
   * that is never absent.
   *
   * **The medium, the filters, the sort and the view mode all survive it**, and that is
   * the founder's own instruction rather than an omission. Movies-or-TV is remembered on
   * the device on purpose, and the note on `viewState` above says why the rest is held
   * across a segment change: a filter that resets every time you glance at your
   * watchlist is one nobody sets twice. Going back to the top of a section is not a
   * reason to throw away what somebody deliberately chose.
   *
   * **The Watched it lands on is remembered** (2026-11-12), like any other choice of
   * section: a restart shows what the reader last saw. See `chooseSegment`.
   *
   * There is no scroll-to-top here, because there is no handle to scroll: the list lives
   * inside `CollectionView` and belongs to it. Reaching through the boundary for a
   * gesture would be new plumbing on a screen that passed its own physical pass.
   */
  useTabReset(useCallback(() => chooseSegment('watched'), [chooseSegment]));

  /**
   * **The unranked backlog, when it is on** (unified Backlog + Refine, 2026-09-21).
   *
   * The server's `ranking_backlog` is then the one definition of what is left to rank in
   * this medium, and it changes two things about the card below: it no longer hides at
   * fifty ranked (imports make a large backlog common for somebody who ranks a lot), and it
   * says "titles left to rank" without a count — the Watched view stays light; exact counts
   * belong to Unranked, which the reader chose to open. While the flag is off (or the
   * backend predates it) everything here is exactly as it was.
   */
  const backlog = useRankingBacklog(profile.id, medium);
  const seriesQueue = useRankingBacklog(profile.id, 'tv_shows', medium === 'tv_seasons');
  const seriesTotal = medium === 'tv_seasons' ? (seriesQueue.data?.total ?? 0) : 0;
  const backlogOn = (backlog.data !== undefined && backlog.data.status !== 'disabled') || seriesTotal > 0;
  const regularTotal = backlog.data?.total ?? 0;
  const backlogTotal = regularTotal + seriesTotal;

  // Avoid offering the legacy action (or the wrong single TV action)
  // between the collection read and the two ranking queue reads.
  const queuesReady = !backlog.isPending && (medium === 'movies' || !seriesQueue.isPending);
  const paused = nudgePref === 'never' ||
    (nudgePref?.launch === REMINDER_LAUNCH && latestHistoryAt <= nudgePref.latestHistoryAt);
  const showNudge = queuesReady && nudgePrefs !== null && !!loggedSummary && !paused &&
    (backlogOn ? backlogTotal > 0 : unrankedCount > 0 && rankedCount < 50);

  /**
   * **My lists**, the one secondary way in (founder, UI cohesion pass, 2026-11-06): the
   * same screen Profile's manage link pushes, with this door's own `entry`, so the
   * discoverability event still tells the two apart. Every list control lives there and is
   * unchanged: New list, each list, and everything inside one.
   */
  const openLists = () => router.push('/lists?entry=collection');

  const dismissNudge = (forever: boolean) => {
    const next: UnrankedNudgePref = forever ? 'never' : { launch: REMINDER_LAUNCH, latestHistoryAt };
    const prefs = { ...nudgePrefs, [medium]: next };
    setNudgeState({ profileId: profile.id, prefs });
    void writePref(`${profile.id}.${NUDGE_PREF_KEY}`, prefs).catch(() => {});
  };

  const hideReminder = (forever: boolean) => {
    setShowReminderOptions(false);
    dismissNudge(forever);
  };

  /**
   * **The page's marquee: Watched ▾, Watchlist ▾ or Unranked ▾** (founder, marquee
   * cohesion sprint, 2026-11-07). It replaces the full-width Maroon segmented control,
   * which took a row of poster space to say one word. The same three choices, the same
   * rule — Unranked is offered only while this side has an unranked title — and the same
   * state, in For You's dropdown at the marquee size, at the left of the toolbar that
   * scrolls with the titles. The open menu marks the one showing.
   */
  const menuOptions: { id: Segment | 'lists'; label: string }[] = HONEY
    ? [...segments, { id: 'lists', label: 'Lists' }]
    : segments;
  const menuChoices = menuOptions.filter((option) => option.id !== 'lists').map((option) => option.label);
  const menuHint = HONEY
    ? `Choose ${menuChoices.slice(0, -1).join(', ')} or ${menuChoices.slice(-1).join('')}, or open Lists`
    : 'Choose Watched, Watchlist or Unranked';
  const marquee = (
    <MediumSelector
      size="marquee"
      marqueeTone={HONEY ? 'section' : 'action'}
      value={active}
      options={menuOptions}
      onChange={(next: Segment | 'lists') => (next === 'lists' ? openLists() : chooseSegment(next))}
      accessibilityHint={menuHint}
      testID="collection-mode"
    />
  );

  // Both entry points launch the same session. Pushing directly preserves
  // the reader's current segment for the trip back from ranking.
  const mixedTV = seriesTotal > 0 && regularTotal > 0;
  const rankActions = (
    <>
      {seriesTotal > 0 ? (
        <Button
          label={!mixedTV ? 'Start ranking' : active === 'watched' ? 'Rank shows' : `Rank shows (${seriesTotal})`}
          size="sm"
          onPress={() => router.push('/rank-session?medium=tv_shows&start=backlog')}
        />
      ) : null}
      {regularTotal > 0 ? (
        <Button
          label={!mixedTV ? 'Start ranking' : active === 'watched' ? 'Rank seasons' : `Rank seasons (${regularTotal})`}
          size="sm"
          onPress={() => router.push(`/rank-session?medium=${medium}&start=backlog`)}
        />
      ) : null}
    </>
  );
  const subject = medium === 'movies' ? 'movies' : mixedTV ? 'shows and seasons' : seriesTotal ? 'shows' : 'seasons';

  /**
   * The cards under the toolbar, which scroll with it: Watched's unranked or refine prompt,
   * Unranked's Start ranking. Watchlist has none.
   */
  const lead =
    active === 'watched' ? (
      showNudge ? (
        // Dismiss hides this medium's card. Unranked remains available.
        backlogOn ? (
          <View style={styles.nudge} testID="collection-unranked-card">
            {/* No count on Watched (founder decision 3): this view is a collection, not a
                task list. The count lives on Unranked. */}
            <View style={styles.nudgeHeading}>
              <View style={styles.nudgeCopy}>
                <Text variant="callout">You have titles left to rank</Text>
                <Text variant="footnote" tone="secondary">
                  Finish placing the {subject} you’ve already seen.
                </Text>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Hide ranking reminder"
                onPress={() => setShowReminderOptions(true)}
                style={styles.nudgeClose}
              >
                {/* Align to the first line even when the title wraps. The button stays 44pt. */}
                <View
                  testID="ranking-reminder-close-line"
                  style={{ height: theme.typography.callout.lineHeight * fontScale, justifyContent: 'center' }}
                >
                  <Ionicons name="close" size={20} color={theme.text.secondary} />
                </View>
              </Pressable>
            </View>
            <View style={styles.nudgeActions}>{rankActions}</View>
          </View>
        ) : (
          <View style={styles.nudge}>
            <Text variant="callout">You have unranked titles</Text>
            <Text variant="footnote" tone="secondary">
              Rank what you have watched to complete your Collection and improve your
              recommendations.
            </Text>
            <View style={styles.nudgeActions}>
              <Button label="Rank" size="sm" onPress={() => chooseSegment('unranked')} />
              <Button label="Dismiss" kind="secondary" size="sm" onPress={() => dismissNudge(false)} />
            </View>
          </View>
        )
      ) : (
        <RefineCard userId={profile.id} medium={medium} />
      )
    ) : active === 'unranked' && queuesReady && backlogOn && backlogTotal > 0 ? (
      /* **Start ranking, persistent on Unranked** (unified design §1): no dismiss, and the
         ordinary one-title-at-a-time ranking stays below it. No count line: the segment's
         own count already says how many (founder QA 11-14, §8), so the action sits
         straight under the heading. */
      <View style={styles.nudge} testID="collection-start-ranking-card">
        <Text variant="callout">Rank your unranked titles</Text>
        <View style={styles.nudgeActions}>{rankActions}</View>
      </View>
    ) : null;

  const section = {
    userId: profile.id,
    medium,
    state: viewState,
    onChange: changeView,
    lists: HONEY ? null : <MyListsLink onPress={openLists} />,
    title: marquee,
    lead,
  };

  return (
    <Screen masthead>
      {/**
       * **Movies | TV in the header's right corner** (founder, UI cohesion pass,
       * 2026-11-06), where Feed keeps its bell. The same switch, the same state and the
       * same one tap; it is simply no longer a row of its own under the header.
       */}
      <AppHeader
        right={
          <CompactSwitch
            accessibilityLabel="Medium"
            options={COLLECTION_MEDIA}
            value={medium}
            onChange={changeMedium}
          />
        }
      />
      <HeaderBoundary />
      {active === 'watched' ? <Watched {...section} /> : null}
      {active === 'watchlist' ? <Watchlist {...section} /> : null}
      {active === 'unranked' ? <Unranked {...section} /> : null}
      {showReminderOptions ? (
        <Sheet visible draggable label="Hide ranking reminder" onClose={() => setShowReminderOptions(false)}>
          <ScrollView style={{ flexShrink: 1 }} contentContainerStyle={{ gap: 12, padding: 20 }}>
            <Text variant="title2" accessibilityRole="header">
              {medium === 'movies' ? 'Hide the movie ranking reminder?' : 'Hide the TV ranking reminder?'}
            </Text>
            <Text tone="secondary">“Not now” hides it until your next app launch, import or Quick Add.</Text>
            <Text tone="secondary">You can always rank from Collection → Watched → Unranked.</Text>
            <Button label="Not now" onPress={() => hideReminder(false)} />
            <Button kind="secondary" label="Don’t show again" onPress={() => hideReminder(true)} />
            <Button kind="tertiary" label="Cancel" onPress={() => setShowReminderOptions(false)} />
          </ScrollView>
        </Sheet>
      ) : null}
    </Screen>
  );
}

/** What each of the three sections is handed: the shared view's state and the page's header. */
type SectionProps = {
  userId: string;
  medium: Medium;
  state: CollectionViewState;
  onChange: (next: CollectionViewState) => void;
  lists: React.ReactNode;
  /** The marquee, `Watched ▾`: drawn in every state, loading and failed included. */
  title: React.ReactNode;
  lead?: React.ReactNode;
};

/**
 * Everything watched, through the shared view.
 *
 * The list order, the filters and the List/Wall choice all live one level up in
 * `viewState`, so they survive a switch to Watchlist and back — which is what makes
 * a filter worth setting at all.
 */
function Watched({
  userId,
  medium,
  state,
  onChange,
  lists,
  title,
  lead,
}: SectionProps) {
  const isScreenFocused = useScreenFocused();
  const styles = useStyles();
  const router = useRouter();
  const queryClient = useQueryClient();
  const ranked = useRankedCollection(userId, medium);
  /**
   * **TV is two rankings** (TV show & season ranking, 2026-11-14): the seasons above and
   * the whole shows here, each scored against its own bands. The Watched wall draws **one
   * poster per series** from the two (WS-TVC, founder spec t168u §2, `watchedItems` →
   * `projectShows`): the explicit show score, else the mean of the ranked seasons. Both
   * pools are read whole, as they already were, so there is no request per series. Movies
   * never asks for this one.
   */
  const shows = useRankedCollection(userId, 'tv_shows', { enabled: medium === 'tv_seasons' });
  const logged = useLoggedCollection(userId);

  /**
   * **Drag-to-rerank** (#318, `docs/architecture/collection-rerank.md`). Movies drag in
   * place: the wall is the `movies` ranking. The TV wall is dragged in place too (#319,
   * `tv-wall.ts`): an explicit show moves among the explicit shows, and a show scored by its
   * seasons' average becomes an explicit show where it is dropped. There is no separate
   * Reorder view (founder QA, 2026-11-20): the wall is the one place TV is reordered. The
   * show and season rankings themselves are unchanged, and nothing is derived between them.
   */
  const rerank = useRerank(userId);

  const items = useMemo(
    () =>
      watchedItems(
        ranked.data ?? [],
        logged.data?.entries ?? [],
        medium,
        medium === 'tv_seasons' ? (shows.data ?? []) : [],
      ),
    [ranked.data, logged.data, medium, shows.data],
  );

  // The error said what had happened and offered nothing to do about it, on a screen with
  // no pull-to-refresh either — so a collection that failed to load stayed failed until the
  // app was killed. Both reads are retried, because either one can be the one that broke
  // and the view needs both.
  // Loading and failed are drawn by the same view as the titles, under the same toolbar,
  // so the marquee is never remounted when the read lands (`CollectionView`'s
  // `placeholder`, 2026-11-11).
  const placeholder =
    ranked.isError || logged.isError || (medium === 'tv_seasons' && shows.isError) ? (
      <CouldNotLoad
        onRetry={() => {
          void ranked.refetch();
          void logged.refetch();
          if (medium === 'tv_seasons') void shows.refetch();
        }}
      />
    ) : ranked.isPending || logged.isPending || (medium === 'tv_seasons' && shows.isPending) ? (
      <SkeletonRow count={7} />
    ) : undefined;

  return (
    <CollectionView
      isFocused={isScreenFocused}
      items={items}
      segment="watched"
      state={state}
      onChange={onChange}
      countAccessory={lists}
      title={title}
      lead={lead}
      placeholder={placeholder}
      onPressItem={(id) => {
        warmTitle(queryClient, id);
        router.push(`/title/${id}`);
      }}
      rerank={{
        controller: rerank,
        pool: medium === 'movies' ? 'movies' : null,
      }}
      empty={
        logged.data?.loggedCount === 0 ? (
          <EmptyState
            kind="nothingYet"
            title="Your watched list starts here"
            body="Log something you have seen and it lands here."
            action={{ label: 'Log a title', onPress: () => router.push('/log') }}
          />
        ) : (
          <View style={styles.padded}>
            <Text variant="body" tone="tertiary">
              Nothing here in {medium === 'movies' ? 'movies' : 'TV'} yet.
            </Text>
          </View>
        )
      }
    />
  );
}

function Watchlist({
  userId,
  medium,
  state,
  onChange,
  lists,
  title,
  lead,
}: SectionProps) {
  const isScreenFocused = useScreenFocused();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { data, isPending, isError, refetch } = useWatchlist(userId);
  const items = useMemo(() => watchlistItems(data ?? [], medium), [data, medium]);

  // See Watched: every state in the one view, so the marquee keeps its place.
  const placeholder = isError ? (
    <CouldNotLoad onRetry={() => void refetch()} />
  ) : isPending ? (
    <SkeletonRow count={7} />
  ) : undefined;

  return (
    <CollectionView
      isFocused={isScreenFocused}
      items={items}
      segment="watchlist"
      state={state}
      onChange={onChange}
      countAccessory={lists}
      title={title}
      lead={lead}
      placeholder={placeholder}
      onPressItem={(id) => {
        warmTitle(queryClient, id);
        router.push(`/title/${id}`);
      }}
      empty={
        <EmptyState
          kind="nothingYet"
          compact
          title="Nothing saved for later yet."
          body="Watchlist a title and it lands here."
        />
      }
    />
  );
}

/** Watched, but without a position yet. Same view, no score to sort by. */
function Unranked({
  userId,
  medium,
  state,
  onChange,
  lists,
  title,
  lead,
}: SectionProps) {
  const isScreenFocused = useScreenFocused();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { data, isPending, isError, refetch } = useLoggedCollection(userId);
  const items = useMemo(() => watchlistItems(data?.unranked ?? [], medium), [data, medium]);

  // See Watched: every state in the one view, so the marquee keeps its place.
  const placeholder = isError ? (
    <CouldNotLoad onRetry={() => void refetch()} />
  ) : isPending ? (
    <SkeletonRow count={7} />
  ) : undefined;

  return (
    <CollectionView
      isFocused={isScreenFocused}
      items={items}
      segment="unranked"
      state={state}
      onChange={onChange}
      countAccessory={lists}
      title={title}
      lead={lead}
      placeholder={placeholder}
      onPressItem={(id) => {
        warmTitle(queryClient, id);
        router.push(`/title/${id}`);
      }}
      empty={
        <EmptyState
          kind="nothingYet"
          compact
          title="Everything you watched is already ranked."
          body="Nothing waiting here."
        />
      }
    />
  );
}

/**
 * **"Fine-tune your rankings"** — Refine's only entry (unified design §1, §5, §6), in the
 * Watched card slot and the unranked card's look. It replaces T5's `Refine rankings ›`
 * line; there is no permanent manual entry.
 *
 * **Candidate exists ≠ show the card.** Drawn only when the server's `cta` says so — Refine
 * on, at least 20 ranked, nothing left to rank in this medium, a batch of at least three
 * titles strong enough to be worth an invitation, the day's ceiling not reached — and when
 * no Not now still holds. **Not now** is lifted by ranking activity, never by time: the
 * card may return after enough new placements in this medium AND a strong batch again
 * (`useRefineCard`). The number it names is the server's, at most five.
 */
function RefineCard({ userId, medium }: { userId: string; medium: Medium }) {
  const styles = useStyles();
  const router = useRouter();
  const card = useRefineCard(userId, medium);
  const analyticsMedium = medium === 'movies' ? 'movies' : 'tv';

  const reported = useRef(false);
  useEffect(() => {
    if (!card.show || reported.current) return;
    reported.current = true;
    track({
      name: 'refine_card_shown',
      props: { strong: card.strong, qualifying: card.qualifying, medium: analyticsMedium },
    });
  }, [analyticsMedium, card.qualifying, card.show, card.strong]);

  if (!card.show) return null;
  return (
    <View style={styles.nudge} testID="collection-refine-card">
      {/* The Unranked card's shape, to the line: heading, count, primary, secondary. No
          explanatory sentence (founder, 2026-09-22). */}
      <Text variant="callout">Fine-tune your rankings</Text>
      <Text variant="footnote" tone="secondary">
        {card.count === 1 ? '1 placement to refine' : `${card.count} placements to refine`}
      </Text>
      <View style={styles.nudgeActions}>
        <Button
          label="Refine rankings"
          size="sm"
          onPress={() => router.push(`/rank-session?medium=${medium}&start=refine`)}
        />
        <Button label="Not now" kind="secondary" size="sm" onPress={card.notNow} />
      </View>
    </View>
  );
}

/**
 * `My lists ›`, at the right of the count row: a labelled link in the app's action tone,
 * the size of the count beside it, with a full 44pt target. Words rather than a glyph,
 * because the list glyph is already the List view's, one row up.
 */
function MyListsLink({ onPress }: { onPress: () => void }) {
  const theme = useTheme();
  const styles = useStyles();
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel="My lists"
      accessibilityHint="Opens your lists"
      onPress={onPress}
      hitSlop={{ top: 6, bottom: 6 }}
      style={({ pressed }) => [styles.listsLink, pressed && styles.pressed]}
      testID="collection-my-lists"
    >
      <Text variant="footnote" tone="action" style={styles.listsLinkLabel}>
        My lists
      </Text>
      <Ionicons name="chevron-forward" size={14} color={theme.semantic.action} />
    </Pressable>
  );
}

/**
 * A section whose read failed, under the toolbar like every other state. It said what had
 * happened and offered nothing to do about it once, on a screen with no pull-to-refresh, so
 * a collection that failed to load stayed failed until the app was killed; it retries now.
 */
function CouldNotLoad({ onRetry }: { onRetry: () => void }) {
  return (
    <StateFill>
      <EmptyState
        kind="couldNotLoad"
        title="Could not load"
        body="Check your connection and try again."
        action={{ label: 'Try again', onPress: onRetry }}
      />
    </StateFill>
  );
}

const useStyles = createThemedStyles((theme) => ({
  listsLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    minHeight: theme.layout.minTapTarget - theme.space[3],
    paddingLeft: theme.space[3],
  },
  listsLinkLabel: { fontFamily: fontFamily.sansMedium },
  pressed: { opacity: 0.6 },

  nudgeHeading: { flexDirection: 'row', alignItems: 'flex-start' },
  nudgeCopy: { flex: 1, gap: theme.space[2] },
  nudgeClose: {
    width: theme.layout.minTapTarget,
    height: theme.layout.minTapTarget,
    alignItems: 'center',
    justifyContent: 'flex-start',
  },

  // A column now. As a row it put the copy and the dismissal at opposite edges,
  // which is what made them read as unrelated to each other.
  nudge: {
    marginHorizontal: theme.layout.gutter,
    marginTop: theme.space[3],
    marginBottom: theme.space[2],
    paddingHorizontal: theme.space[3],
    paddingTop: theme.space[3],
    // `space[3]` below the buttons, as above the heading: `space[2]` here plus the
    // `space[1]` that `nudgeActions` holds under them (A11Y-44).
    paddingBottom: theme.space[2],
    borderRadius: theme.radius.control,
    backgroundColor: theme.surface.raised,
    borderColor: theme.border.hairline,
    borderWidth: StyleSheet.hairlineWidth * 2,
    gap: theme.space[2],
  },
  /**
   * **`space[1]` above and below, so the `sm` buttons' own 4pt slop is inside this row**
   * (A11Y-44, design-system v3 A.2 #7). RN delivers no touch outside a parent's bounds, so
   * with nothing below the buttons the bottom 4pt of slop was clipped and every card's
   * buttons answered 40pt. The 4pt below came out of the card's bottom padding, so the card,
   * the buttons and the space under them are all the size they were.
   */
  nudgeActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: theme.space[2],
    paddingTop: theme.space[1],
    paddingBottom: theme.space[1],
  },

  count: {
    paddingHorizontal: theme.layout.gutter,
    paddingTop: theme.space[3],
    paddingBottom: theme.space[1],
  },
  list: { paddingBottom: theme.space[8] },
  padded: { padding: theme.layout.gutter },
}));

/** For the inline filter panel's Android Back (P17-4): only while this tab is on top. */
function useScreenFocused() {
  const navigation = useNavigation();
  return useCallback(() => navigation.isFocused(), [navigation]);
}
