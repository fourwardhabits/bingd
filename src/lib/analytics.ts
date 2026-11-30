import PostHog from 'posthog-react-native';
import { Platform } from 'react-native';

import { env } from './env';
import { releaseContext } from './release';

import type { NotificationKind } from '@/features/notifications/use-notifications';

/**
 * Product analytics, against a first-party event schema (decision log §24).
 *
 * The schema is the point of this file. Autocapture is off, deliberately: in a
 * mobile app it records the text of whatever was tapped, which here means film
 * titles out of somebody's private collection. PRD §22 does not permit that to
 * leave the device, and "we only look at aggregates" is not a control.
 *
 * So every event is declared below, and **the type is the enforcement**. There
 * is no `track(name: string, props: object)` overload to reach for in a hurry.
 * Properties are counts, closed sets of values and booleans; there is no declared
 * event that accepts a title, a username, a note, a bio or a search query, so one
 * cannot be sent by accident or in a rush before a demo.
 *
 * ---------------------------------------------------------------------------
 * THE QUESTION THIS SET IS SIZED TO ANSWER
 *
 * One question, for the friend beta and nothing beyond it: **do people activate,
 * run the core loop, use the social side — and which build were they on when they
 * did it.** Eleven events. Not a funnel platform, not retention infrastructure,
 * not an attribution model; those are in `docs/product/deferred-roadmap.md` with
 * the reasons they are not here.
 *
 * The vocabulary and the exact once-per semantics of every event are written down
 * in `docs/product/analytics.md`, which is the founder-readable half of this file.
 *
 * ---------------------------------------------------------------------------
 * WHAT AN EVENT IS ALLOWED TO MEAN
 *
 * Review 21 spent seven rounds on one sentence: **a client's observation is not
 * proof of a server outcome.** That rule has a weaker but real analytics form.
 *
 * Analytics does not need ledger semantics — nobody is paid out of this data — but
 * an event must not be *obviously* wrong in the direction that flatters. So every
 * emission here sits behind an outcome the server actually confirmed, and none of
 * them sits on a reconciliation path. The consequence is stated rather than
 * hidden: a write that commits and loses its reply is **under-counted**, because
 * the client that could not hear the answer does not claim one. Undercounting a
 * lost reply is a small bias in a known direction; double-counting a retry is a
 * number that looks like growth and is not.
 */

// ---------------------------------------------------------------------------
// Common property vocabularies
// ---------------------------------------------------------------------------

/**
 * A film, one season of a show, or a whole show. `tv_series` joined on 2026-11-14, when a
 * whole show became rankable in its own pool (20261114000200); it is the word the list
 * events already used for a whole series, so the two vocabularies agree.
 */
export type MediaKind = 'movie' | 'tv_season' | 'tv_series';

/** The analytics word for a catalogue kind. */
export const mediaKindFor = (kind: 'movie' | 'season' | 'series'): MediaKind =>
  kind === 'season' ? 'tv_season' : kind === 'series' ? 'tv_series' : 'movie';

/**
 * Where in the app the action was taken.
 *
 * Named for the surface a person would recognise rather than for the component or the
 * route, because a component gets renamed in a redesign and the historical data then
 * refers to something that no longer exists.
 */
export type Surface =
  | 'search'
  | 'collection'
  | 'feed'
  | 'for_you'
  | 'sent_to_you'
  | 'profile'
  | 'title'
  | 'onboarding'
  | 'awards'
  /**
   * The notification inbox, which is a real origin rather than a category padded out
   * for symmetry: following back from a "started following you" row is how a beta
   * network actually closes into mutuals, and it is the only follow entry point that
   * is not somebody's profile.
   */
  | 'notifications'
  /** The Group Picks results list, for saves made from a group's pick. */
  | 'group_picks'
  /**
   * Somebody's list, for the per-title bookmark on a list row (lists-prd.md §K).
   *
   * Distinct from `collection` and from `profile`, because the question a list answers
   * is a different one: it is the only surface where a save is usually made from
   * *another* person's curation rather than from browsing. The bulk "Add all unseen"
   * is deliberately **not** in this number — it has its own event,
   * `list_watchlist_bulk_added`, so that one tap adding nine titles cannot be read as
   * nine deliberate saves.
   */
  | 'list'
  /**
   * The People mode of the Feed tab (2026-09-08). Distinct from `for_you`, which is where
   * People discovery used to live: the two would otherwise be one number spanning a move,
   * and whether the move worked is the question.
   */
  | 'people';

/**
 * The steps of the first-run flow that report their own completion.
 *
 * Named for what the reader did rather than for the route, on the same rule `Surface`
 * follows: a file gets renamed in a redesign and the historical data then refers to a
 * screen nobody can find. `sign_in` is absent because auth already has its own events,
 * and the opening is absent because it runs before an account exists to attach it to.
 */
export type OnboardingStep =
  | 'profile'
  /**
   * The five-title run, reported once at its end. Kept named `pick` rather than renamed
   * with the redesign that made choosing and ranking one loop (2026-09-09): the event is
   * emitted at the same moment, means the same thing, and renaming it would split one
   * funnel into two that no dashboard can add together.
   */
  | 'pick'
  /**
   * The ranking half of the five-first run (founder brief, 2026-11-29). Viewed when the
   * first comparison sheet of the run is asked for; completed `continued` when the fifth
   * placement lands, `skipped` on *Not now* once at least one of the five is ranked. `pick`
   * is now the selection half alone: completed `continued` when five chosen titles start the
   * run, `skipped` on *Not now* before any is ranked. Same two events, one more word.
   */
  | 'rank'
  | 'payoff'
  /**
   * The optional *Already use Letterboxd?* step (2026-09-13). `skipped` is *Not now* when
   * the importer knows no import is running; `continued` is every other leave, including
   * one where an import may be running but that is not yet known.
   */
  | 'letterboxd'
  | 'people'
  | 'notifications';

/**
 * Which branch the People step drew, decided by what the account actually has.
 *
 * A closed set of five words and never a person. `connected` is an account that arrived
 * on somebody's invitation, `connected_alone` the same with nobody left to suggest;
 * `starter_shared` and `starter_active` are the two orderings of the organic list; and
 * `could_not_load` is the read having failed, which is deliberately its own answer
 * rather than being folded into an empty list.
 */
export type PeopleStepVariant =
  'connected' | 'connected_alone' | 'starter_shared' | 'starter_active' | 'could_not_load';
export type SignInMethod = 'email_code' | 'password' | 'apple' | 'google';

/**
 * Which of the five links on a profile header was opened.
 *
 * Declared here rather than imported from `features/profile/social-links`, which is
 * where the same five words are the product's own vocabulary. That is deliberate and it
 * is the direction of the dependency: `lib/` does not reach into `features/`, and an
 * analytics vocabulary that follows a feature module's type would silently gain a sixth
 * value the day somebody adds a sixth network — which is exactly the moment a human
 * should be deciding whether the series can absorb it. The two are kept in step by a
 * compile-time check at the one call site (`SocialLinkRow`), not by an import.
 */
export type SocialLinkNetwork = 'instagram' | 'tiktok' | 'youtube' | 'x' | 'website';

/**
 * Which of the two doors to the My lists screen was used.
 *
 * `collection` is Collection's Lists mode (the selector's third option since 2026-09-21). `profile_manage`
 * is `Manage ›` on the owner's own Lists shelf. They reach the identical screen, and
 * **the split is the entire point**: it is the measurement behind whether a text action
 * on a title row is discoverable enough to stay one (§Q.3, §M).
 */
export type MyListsEntry = 'collection' | 'profile_manage';

/**
 * The three modes, as the database spells them.
 *
 * Declared here rather than imported from `features/lists/types`, on the same rule
 * `SocialLinkNetwork` records: `lib/` does not reach into `features/`, and an analytics
 * vocabulary that followed a feature module's type would silently gain a fourth value
 * the day somebody adds one — which is exactly the moment a human should decide whether
 * the series can absorb it. The two are kept in step by a compile-time check at the call
 * site, not by an import.
 */
export type ListVisibilityName = 'private' | 'link' | 'public';

/** Where a list was made. The two entry points of §G, and there are only two. */
export type ListCreateSurface = 'my_lists' | 'title_menu';

/** Where a title was added to a list: the list's own Add sheet, or a title's ⋯. */
export type ListAddSurface = 'list_add_sheet' | 'title_menu';

/**
 * What kind of thing was added.
 *
 * Wider than `MediaKind`, which is a film or a season because those are the two loggable
 * units (AD-1). A list also holds a **whole series** — "watch The Bear" is a thing people
 * mean — so this vocabulary has a third value and deliberately does not reuse that one.
 */
export type ListMediaKind = 'movie' | 'tv_season' | 'tv_series';

/**
 * How a list screen was reached.
 *
 * `my_lists` and `profile_shelf` are the two in-app doors; `deep_link` is a URL from
 * outside; `title_menu` is the push straight after creating a list from a title's ⋯.
 */
export type ListOpenSurface = 'my_lists' | 'profile_shelf' | 'deep_link' | 'title_menu';

/**
 * Which monthly leaderboard is being looked at.
 *
 * The server's own metric names, so the event, the chip and the RPC argument are one
 * string. A separate analytics vocabulary here would be a fourth spelling of the same
 * four things and the first one to drift.
 */
export type LeaderboardMetricName = 'titles' | 'movies' | 'tv' | 'reviews';

/** The three bands. `not_for_me` is the database's spelling and the one used here. */
export type Bucket = 'loved' | 'fine' | 'not_for_me';

/**
 * Which act a completed ranking was, in the vocabulary `RankingSheet` already uses for
 * its `mode` prop — and the one PR #114 settled on the Ranked menu.
 *
 * Four completions reach the same `placed` answer and mean four different things:
 *
 * - `start` — a first placement. The title had no position; it has one now.
 * - `rebucket` — *Change your rating* into a different band. A correction, no activity.
 * - `rerank` — *Rank it again*, or *Change your rating* re-choosing the band it
 *   already has. A correction inside the band, no activity.
 * - `again` — *Log another watch*. A second viewing, and the one completion of an
 *   already-ranked title that writes a new `title_ranked` activity.
 *
 * **Without this, `rerank` and `again` were indistinguishable from `start`.** The event
 * carried only `rebucket: boolean`, so a Rank it again — which the founder's own
 * Terrace House report is about — counted as a brand-new ranking in every funnel that
 * reads `ranking_completed` as "watched and placed a new title". The rerank-versus-rewatch
 * distinction lives in the database (`_rank_finalize`'s `p_new_watch`) and on the menu;
 * this is the same distinction carried into the one place that could not see it.
 */
/**
 * `backlog` (unified Backlog + Refine, 2026-09-21): a first placement made from the
 * Unranked backlog session. It is a title getting a position, so it belongs in
 * `ranking_completed`; its own word keeps it apart from a `start` made one title at a time.
 */
export type RankingMode = 'start' | 'rebucket' | 'rerank' | 'again' | 'backlog';

/**
 * Where a person came from, when that is ever known.
 *
 * **One value has a writer, and only one.** `invite` is set by `redeem_invite`
 * succeeding (`features/invite/redeem.ts`), which is the single mechanism that
 * establishes how somebody arrived without inferring it. Every other value is still
 * unset and must stay that way until something can state it: deriving a source from
 * behaviour ("they followed three people quickly, so it must be a friend referral") is
 * the thing this type exists to make somebody argue for out loud rather than do
 * quietly.
 */
export type AcquisitionSource =
  | 'friend_direct'
  | 'launch_party'
  | 'beli'
  | 'letterboxd'
  | 'amc_alist'
  | 'reddit'
  | 'instagram'
  | 'organic_store'
  | 'invite'
  | 'other';

// ---------------------------------------------------------------------------
// The events
// ---------------------------------------------------------------------------

/**
 * Every event the app may emit.
 *
 * Adding one is a deliberate act: name it for the user's outcome rather than for the
 * component that fired it, and be able to say what it does **not** mean. Both halves
 * are written down per event in `docs/product/analytics.md`.
 */
/**
 * Where a watch date came from (T1, `watch_date_basis`). A closed set of five words and
 * the one new vocabulary this epic puts on the wire (§P).
 */
export type WatchBasis = 'today_default' | 'reader' | 'diary' | 'unattributed' | 'none';

export type AnalyticsEvent =
  // --- Activation ---------------------------------------------------------
  /**
   * A Supabase session exists. **Not** an account: `profiles.id` references
   * `auth.users(id)` and the profile is created afterwards, so there is a real and
   * persistent state in between (auth.md §4). Kept separate from `signup_completed`
   * because the gap between the two *is* a metric — people who authenticated and then
   * abandoned the profile form.
   */
  | { name: 'sign_in_completed'; props: { method: SignInMethod } }
  /**
   * Google sign-in was refused **before** the provider was contacted, or came back on a
   * URL that was not the callback we sent (2026-09-10).
   *
   * It exists because the failure it names is otherwise invisible: GoTrue answers an
   * unusable `redirect_to` by substituting `site_url` rather than by erroring, so the
   * person authenticates with Google and is then left on `https://bingd.app` with no
   * session and nothing raised. Nobody reports "it worked and then nothing happened" as
   * a bug, so the count has to come from the client.
   *
   * `problem` is a closed set on purpose. **No URL, no query string, no fragment, no
   * email** — an OAuth `code` lives in the query and a token in the fragment, so a
   * property that could hold either would put credentials in an analytics pipeline. The
   * sanitized scheme/host/path goes to the flight recorder and to Sentry, which are
   * on-device and handled-error surfaces respectively; it does not go here.
   */
  | {
      name: 'sign_in_redirect_rejected';
      props: { problem: 'no_scheme' | 'not_the_app' | 'wrong_landing' };
    }
  /**
   * `create_profile` answered `created`. The account now exists.
   *
   * Not an install, not a sign-in, and **not** `already_exists` — that answer means the
   * profile was already there, which is a replay rather than a signup.
   */
  | { name: 'signup_completed'; props?: undefined }
  /**
   * The first-run taste flow genuinely became active for this account, on this device.
   *
   * **Once**, from `useBeginTasteOnboarding`, at the moment the phase is written as
   * `active` — not on every mount of the screen, not on a resume of a flow that was
   * already active, and not on a rerender. It is the denominator `onboarding_completed`
   * never had: without it, an account that saw "Build your taste" and closed the app is
   * indistinguishable from one that was never offered it. No properties, because at this
   * moment nothing about the flow has happened yet.
   */
  | { name: 'onboarding_started'; props?: undefined }
  /**
   * The first-run taste flow ended, by either exit.
   *
   * `skipped` is what distinguishes them, and it is one event rather than two so the
   * denominator cannot drift: everybody who reaches the end of the flow is in here.
   *
   * **Both properties are `| undefined` rather than optional, and the difference is the
   * point.** The key must still be written at the call site — omitting it is a compile
   * error, so a property cannot be lost in a hurry — but `undefined` is a permitted
   * value, and `sanitize` drops it, so the event arrives without the property.
   *
   * That is how "not known" is said here. Neither of these is always knowable at the
   * moment the flow ends: the notification step can mount before the taste query has
   * answered, which on a relaunch straight onto it always happens, and an account that
   * was mid-flow before the outcome was recorded at all has nothing to read back. The
   * previous versions resolved both to a confident value — `skipped: false` and
   * `titles_ranked: 0` — and a manufactured number is worse than a missing one, because
   * a gap is visible in a chart and a fabricated zero is not.
   */
  | {
      name: 'onboarding_completed';
      props: { skipped: boolean | undefined; titles_ranked: number | undefined };
    }
  /**
   * One step of the first-run flow was left, in either direction.
   *
   * **Ten steps means ten places to lose somebody**, and "it converts" stopped being a
   * useful sentence about onboarding the moment it grew past one screen. This is the
   * only event that can say *which* step, and the flow's whole measurement rests on it
   * (`04-analytics-and-measurement.md` §2).
   *
   * It follows the **step**, not the tap: emitted once as the step is left, so a lost
   * reply under-counts rather than double-counts, which is the direction `analytics.md`
   * §6 requires everywhere.
   *
   * `variant` is the People step's branch and is absent on every other step. It reports
   * the branch rendered **on entry**, so a `could_not_load` that was retried into a real
   * list still says what the reader first met: the question this answers is what the
   * screen showed, not what it eventually became.
   *
   * No ids, no handles, and no count of who was suggested. Step 9 is a private read of
   * one person's social neighbourhood, and analytics must not be able to reconstruct
   * that graph from outside it.
   */
  | {
      name: 'onboarding_step_completed';
      props: {
        step: OnboardingStep;
        variant?: PeopleStepVariant;
        outcome: 'continued' | 'skipped';
      };
    }
  /**
   * One step of the first-run flow was **shown** (Onboarding 2.0, OB-1, 2026-11-14).
   *
   * The other half of `onboarding_step_completed`, and the reason it exists: a completion
   * says who left a step, and nothing said who reached one. Drop-off per step is
   * `viewed − completed`, counted per person, which is the funnel this flow was built to
   * be measured by and could not be.
   *
   * **Once per step per run, in one app session**, when the step's screen first draws its
   * real content: not while it is loading, not on a re-render, not on a remount, and not
   * when a sheet opens over it (`features/onboarding/step-viewed.ts`). A relaunch that
   * resumes a step can send it again — the guard is process memory, deliberately — so the
   * count is per person rather than per event: two views and one completion from one
   * person is one person who completed.
   *
   * `step` is the same closed vocabulary as the completion, so the two join on it. No
   * other property: a step is a place, and nothing about the person belongs on it.
   */
  | { name: 'onboarding_step_viewed'; props: { step: OnboardingStep } }
  /**
   * The onboarding notification question settled (OB-1, 2026-11-14).
   *
   * `result` is one of four words and is what the step **showed**, not what was tapped:
   * `granted` is a token minted and stored, `pending` is permission given with the
   * registration still running at the deadline, `undelivered` is permission given and a
   * binary that cannot deliver, and `declined` is either the OS refusing **or Not now**.
   * Those two share a value on purpose: from the product's side both are "this person
   * will not get a push", and the OS does not say which happened on every platform.
   *
   * `had_follow` is the step's own "at least one approved outgoing follow" answer — the
   * one that decides Feed or For You — read, never re-asked. `false` when that answer has
   * not arrived yet at the moment the question settles, so it under-reports rather than
   * guesses (see `analytics.md`).
   *
   * Once per visit. Never for `asking` or `working`, which are not answers.
   */
  | {
      name: 'notification_permission_result';
      props: {
        result: 'granted' | 'declined' | 'pending' | 'undelivered';
        had_follow: boolean;
      };
    }
  /**
   * The People step's inline `@username` search was used (OB-1/OB-6, 2026-11-14).
   *
   * Sent once, as the step is left, and only if at least one search settled. `searches` is
   * how many distinct trimmed queries came back; `had_results` is whether any of them found
   * somebody other than the viewer. **Never the query, never a handle, never who was
   * found** — what somebody typed into a people search is the most personal free text in
   * the flow. Opening a result and following from one are `member_search_result_opened`
   * and `follow_created`, both with `surface: 'onboarding'`.
   */
  | {
      name: 'onboarding_people_search_used';
      props: { searches: number; had_results: boolean };
    }

  // --- Core loop ----------------------------------------------------------
  /**
   * A title was given a bucket, which is what puts it in the collection.
   *
   * **Not** a ranking — a bucket is a band, not a position (PRD §11) — and not the log
   * sheet opening.
   */
  | {
      name: 'title_logged';
      props: { media_kind: MediaKind; surface: Surface; bucket: Bucket };
    }
  /**
   * A viewing was recorded (T3b, epic §P).
   *
   * `kind` separates the three acts that write one: the first log of a title, a
   * rewatch from *Log another watch*, and a past watch added from the Watch History
   * screen. `basis` is where the date came from, and it is the property this epic
   * exists to be able to ask about: §C.3.8's defect — a new user backfilling three
   * hundred old films through Search, every one stamped Today — was undetectable
   * precisely because nothing recorded whether a date was chosen or defaulted.
   *
   * **A recording time, never a consumption one** (§L.2). The event's timestamp says
   * when somebody used bingd; `watched_on` is not sent and must never be inferred
   * from it.
   */
  | {
      name: 'watch_logged';
      props: { kind: 'first' | 'rewatch' | 'past'; basis: WatchBasis; surface: Surface };
    }
  /** Which half of *Log another watch* the reader took (§P). */
  | { name: 'rewatch_decision'; props: { choice: 'keep' | 'recheck' } }
  /**
   * The Watch History screen was opened.
   *
   * `watch_count` is a BUCKET — "1", "2-5", "6-20", "20+" — and not the number.
   * A title's exact watch count is a fact about one person's history, and a count plus
   * a timestamp is how an id-free analytics stream stops being id-free.
   */
  | { name: 'watch_history_opened'; props: { watch_count: string } }
  /**
   * A ranking session opened: the server answered the opening call with a comparison
   * to show, or with a placement outright (an empty band needs no comparison).
   *
   * **Not** the Rank tap, and not the sheet mounting — a `rank_start` that is refused
   * emits nothing. Once per session, on whichever attempt first succeeds: a retry
   * after a lost reply that then opens is one start, and a pivot, a skip and an undo
   * inside the session are none. Paired with `ranking_completed` it is the abandonment
   * rate, which is the number the pre-GTM audit found the beta could not state. Same
   * `mode` vocabulary as the completion, so the two join on it.
   */
  | {
      name: 'ranking_started';
      props: { media_kind: MediaKind; surface: Surface; mode: RankingMode };
    }
  /**
   * One canonical exact ranking completed: the server answered `placed`, and the title
   * has a position.
   *
   * **Not** the ranking sheet opening, not a comparison answered, and not a session
   * that was abandoned or cancelled. `mode` says which of the four acts completed —
   * see `RankingMode` — so a rerank or a rewatch of an already-ranked title cannot be
   * read as a first placement. `rebucket` is kept beside it for the dashboards and
   * saved queries written against it: it is exactly `mode === 'rebucket'`, and a
   * second spelling of one fact is tolerable where removing the first would cut a
   * series in two.
   *
   * `skips` is how many *Too tough* presses the server accepted during the session
   * (2026-09-07). Counted on the client from the answered `rank_skip` calls, because
   * `_rank_finalize` does not return the session's skip count — an Undo after a skip
   * does not subtract, so this is the number of times the control was used rather than
   * the net. It is the one number that says whether Too tough is a control people lean
   * on or one they never find.
   */
  | {
      name: 'ranking_completed';
      props: {
        media_kind: MediaKind;
        surface: Surface;
        comparisons: number;
        rebucket: boolean;
        mode: RankingMode;
        skips: number;
        /**
         * Which of the First Five this placement was, 1 to 5 (OB-1, 2026-11-14).
         *
         * **Present only when `surface` is `onboarding`**, and absent — not null, not 0 —
         * everywhere else, so a chart split by it cannot pick up a ranking from the Log tab.
         * An empty-band placement with no comparison still takes its number: it is still
         * the run's first title, and the index counts titles, not comparisons.
         */
        first_five_index?: number;
        /**
         * Whether the first-comparison coach line was on screen during this placement's
         * comparisons (OB-1/OB-3). Onboarding only, like `first_five_index`.
         */
        coach_shown?: boolean;
      };
    }
  /**
   * The Details sheet was opened on one side of a comparison.
   *
   * **The recognition question, counted.** A comparison the reader cannot answer from
   * two posters is the one the ranking loses them on, and Details is the escape hatch
   * built for it — but nothing said how often it is reached for, or whether the two
   * kinds reach for it at anything like the same rate. The hypothesis the memory-aid
   * pass is built on is that a season needs it far more than a film does, because a
   * poster with a number on it is the same poster in every season of a show, and this
   * is the only number that can say whether that is true.
   *
   * Fires on the press that actually opens the sheet, so a Details pressed while the
   * opponent is still loading — which opens nothing — emits nothing. Once per open, and
   * twice in one comparison if the reader checks both sides, which is a real thing to
   * have done rather than a duplicate.
   *
   * **Nothing follows it yet, and that is deliberate.** The obvious companion is what
   * the reader did next — picked, gave up, or left — and it is not here, because there
   * are four ways out of a comparison and one of them (Undo) rolls the pair back
   * underneath the answer, which makes a naive outcome event attribute one comparison's
   * Details to the next comparison's pick. Session-level joining against
   * `ranking_started` and `ranking_completed` answers the coarse version of the same
   * question without that hazard.
   */
  | { name: 'comparison_info_opened'; props: { media_kind: MediaKind; surface: Surface } }
  /**
   * Added to the watchlist. Removal is not an event — nothing in the beta asks.
   *
   * **No `media_kind`, deliberately.** The watchlist accepts a series as well as a film
   * or a season ("want to watch this show" is coherent even though logging is
   * season-level), so the kind here would need a third value that no other event has —
   * and two of the four surfaces that offer the bookmark hold only a media id anyway.
   * A property that is right on two screens and guessed on the other two is worse than
   * an absent one.
   */
  | { name: 'watchlist_added'; props: { surface: Surface } }

  // --- Social and discovery -----------------------------------------------
  /**
   * A `follow` committed.
   *
   * `state` is the honest half: following a private account creates a **request**, not
   * a follow, and counting the two together would report a network that does not exist
   * yet.
   */
  | { name: 'follow_created'; props: { surface: Surface; state: 'approved' | 'pending' } }
  /**
   * `recommend_title` stored a recommendation. **Not** the share sheet opening, and not
   * a refusal — `recommend_title` returns `not_mutual` inside a 200, so a 200 is not a
   * send (`use-recommend.ts`).
   */
  | {
      name: 'recommendation_sent';
      /**
       * `has_note` (20260929000100): whether the sender wrote one. Whether, never what —
       * the note's text is somebody's writing and is not an analytics property.
       */
      props: { media_kind: MediaKind; surface: Surface; has_note: boolean };
    }
  /**
   * The **recipient** opened a recommendation they had not opened before. Owned by the
   * recipient, not by the sender. Not a delivery and not an impression.
   *
   * `surface` is `sent_to_you` for a tap in that list and, since 20260929000100, `title`
   * when the title page shows the recommendation and marks it — which is how an open from
   * the inbox, a push or search is counted at all. `has_note` as on the send.
   */
  | {
      name: 'recommendation_opened';
      props: { media_kind: MediaKind; surface: Surface; has_note: boolean };
    }
  /**
   * A member search result was opened.
   *
   * Here because member search shipped in this tranche and "did anybody use it" is a
   * question the beta actually has to answer. `position` and nothing else: **the query
   * text is never sent** — see `FORBIDDEN_PROPERTY_KEYS`.
   */
  | { name: 'member_search_result_opened'; props: { surface: Surface; position: number } }

  // --- Growth -------------------------------------------------------------
  /**
   * `create_invite_link` minted or returned the caller's link **and recorded the
   * creation**. It is the strongest growth-intent signal that exists without a web
   * property, and it is deliberately not called a send: opening a share sheet is not an
   * invitation delivered (`growth-instrumentation.md`).
   *
   * A replayed operation id answers `already_applied` and writes no creation row, so it
   * emits nothing — the event follows the row, not the tap.
   */
  | { name: 'invite_link_created'; props: { surface: Surface; has_title: boolean } }
  /**
   * A real account claimed a valid invitation and `invite_attributions` gained a row.
   *
   * The redemption, not the open and not the install. `redeem_invite` answers `ok`
   * exactly for the call whose insert landed, so a replay, a second device and a lost
   * reply all emit nothing — the event follows the row, as `invite_link_created` does.
   *
   * **No properties at all.** The inviter is another person, and the token is in
   * `FORBIDDEN_PROPERTY_KEYS`. What the founder needs from this event is that it
   * happened and who it is attributed to, and the second half is a database join rather
   * than a property on a vendor's timeline.
   */
  | { name: 'invite_redeemed'; props?: undefined }
  /**
   * An attributed invitee reached activation: **five** ranked titles — the completed
   * *Your First Five* (PRD §17, amended 2026-09-11). It was PRD §28's ten before
   * `20260916000100`, and §28's own activation metric still is ten; the two questions
   * parted company when onboarding gained an ending.
   *
   * Emitted by the **invitee's** session, because they are the one who ranked. The
   * server decides: `_rank_finalize` returns `activated: true` only for the transaction
   * whose guarded UPDATE flipped `activated_at`, so two devices finishing the fifth
   * ranking at the same moment produce one event and a retry produces none.
   *
   * Nothing is inferred here. An app that counted rankings client-side would emit this
   * for accounts with no attribution at all, and would emit it again after a reinstall.
   */
  | { name: 'invite_activated'; props?: undefined }

  // --- Experiments ----------------------------------------------------------
  /**
   * The Leaderboard was opened from the Feed's toggle.
   *
   * One of this tranche's two explicit experiments (founder §27), and the only one that
   * needs an event at all: the board is behind a control nothing else leads to, so
   * "did anybody find it" has no other answer. Carries the metric it opened on — which
   * is always the default today, and will not be if the surface ever remembers a choice.
   *
   * Emitted on entering the mode, not per render and not on every chip. Leaving and
   * returning is a second view, because it is a second decision to look.
   */
  | { name: 'leaderboard_viewed'; props: { metric: LeaderboardMetricName } }
  /**
   * A different metric chip was chosen.
   *
   * The question is which of the four people actually care about, which is what decides
   * whether the set stays at four. Only a *change* — re-tapping the chip you are on
   * emits nothing, or the count would measure fidgeting.
   */
  | { name: 'leaderboard_metric_selected'; props: { metric: LeaderboardMetricName } }

  // --- Social activation (2026-09-08, founder §A17) --------------------------
  /**
   * The People mode of the Feed tab was opened.
   *
   * The activation question this release exists to answer is whether somebody who joins
   * connects with people they actually know, and the first half of that is whether they
   * ever reach the surface where they could. `source` is how they arrived, which is the
   * part worth measuring: a permanent mode nobody finds and a contextual CTA at the end of
   * onboarding are two different mechanisms and only one of them can be improved by moving
   * a control.
   *
   * Emitted on entering the mode rather than per render, the rule `leaderboard_viewed`
   * already follows on the same control: leaving and coming back is a second decision to
   * look, and a re-render on the busiest screen in the app is not.
   */
  | {
      name: 'people_suggestions_viewed';
      props: { source: PeopleEntry; mode: PeopleSuggestionMode };
    }
  /**
   * Mutuals or Match was chosen.
   *
   * Which of the two answers people actually want, which is what decides whether the pair
   * stays a pair. Only a *change*, exactly as `leaderboard_metric_selected` is, or the
   * count measures fidgeting.
   */
  | { name: 'people_suggestions_mode_changed'; props: { mode: PeopleSuggestionMode } }
  /**
   * An aggregated follow story was opened into its list of people.
   *
   * The one thing worth knowing about follow activity that the follow itself does not
   * already say: whether a "followed Ravi and 4 others" row is a thing readers act on or a
   * line they scroll past. No count and no ids — see `ALLOWED_PROPERTY_KEYS`.
   *
   * **`people_suggestion_followed` and `people_suggestion_request_sent` are deliberately
   * not separate events.** §A17 names them, and they already exist: `follow_created`
   * carries `surface` and `state`, so a follow started from People is
   * `{ surface: 'people', state: 'approved' }` and a request is the same event with
   * `state: 'pending'`. Two more names for one row would make "how many follows happened"
   * a sum over three events, which is how a funnel comes to disagree with itself.
   */
  | { name: 'follow_activity_opened'; props?: undefined }
  /**
   * A redeemed personal invite left the two accounts mutually connected.
   *
   * Follows the *row* and not the tap, the rule `invite_redeemed` states: `redeem_invite`
   * answers `connected` only when both edges came out approved, so this is the server's
   * fact rather than the client's inference. A private inviter answers `connected: false`
   * and emits nothing here — their side is a request until they answer it, and
   * `invite_redeemed` plus `follow_created` already describe that state.
   *
   * Emitted beside `invite_redeemed` rather than instead of it: one counts invitations
   * claimed, this counts the ones that produced a connection, and the ratio is the whole
   * point of §A7.
   */
  | { name: 'invite_auto_follow_succeeded'; props?: undefined }

  // --- Help & Support -------------------------------------------------------
  /**
   * A Help & Support row was tapped, and a mail draft to support@bingd.app was asked for.
   *
   * **The tap, not a message received.** Everything after this happens in somebody
   * else's app: the draft may be abandoned, edited beyond recognition or never sent, and
   * this app is not told which. So the name says `opened`, and the number it produces is
   * *how many people reached for the support channel* — an upper bound on mail received,
   * never a count of it. It is emitted even when the mail client fails to launch, because
   * a person who tried and could not is the single most important reading this event has.
   *
   * `type` and nothing else. The subject is a constant, the body is a template, and the
   * only part of either that is a person's own words is the part they type after the
   * draft opens — which this app never sees and would not be allowed to send if it did.
   * There is no address, no account and no free text in this event.
   */
  | { name: 'settings_support_email_opened'; props: { type: SupportTopicName } }

  // --- Group Picks ----------------------------------------------------------
  /**
   * The Group Picks chip was tapped and the sheet opened.
   *
   * The tap, not a generation: somebody can open the sheet, look at the picker and
   * leave, and the gap between this and `group_picks_generated` is exactly the number
   * who did. No properties — the group does not exist yet at this moment.
   */
  | { name: 'group_picks_opened'; props?: undefined }
  /**
   * A group asked for picks and the list was built.
   *
   * Once per generation — a new member set or a new medium — and never re-emitted by a
   * filter change, which narrows the same list. `group_size` is the effective group the
   * server actually scored over; `result_count` is what the list showed before any
   * filter; `source_mix` is the per-source tally as one short string (for example
   * `saved:4|group:9|rewatch:2|trending:0`), which says what kind of list this was
   * without naming one title in it. No member, no title, no id travels here.
   */
  | {
      name: 'group_picks_generated';
      props: {
        group_size: number;
        result_count: number;
        source_mix: string;
        filter_count: number;
      };
    }
  /**
   * A Group Picks row was opened into its title page.
   *
   * `position` is one-based within the list as shown, which answers the only question
   * this event exists for — do people take the first suggestion or dig — without
   * carrying what the title was.
   */
  | { name: 'group_picks_result_opened'; props: { position: number } }
  /**
   * Somebody said a review helped them, or took it back (20260911000100).
   *
   * The pair rather than one event with a boolean, because the two are different
   * questions: how often does written criticism land, and how often does a reader change
   * their mind about it. **No review id, no author id, no text** — the value of this
   * metric is the rate, and a review is a paragraph a person wrote about a film they
   * watched, which is exactly the kind of thing `sanitize` exists to keep out of an
   * analytics payload.
   */
  | { name: 'review_helpful_added'; props?: undefined }
  | { name: 'review_helpful_removed'; props?: undefined }
  /**
   * The reader changed how the Reviews tab is ordered.
   *
   * Carries the resolved sort — the same five values the RPC takes — because the
   * question it answers is whether anybody uses anything but the default, and a boolean
   * "changed the sort" cannot answer it. `following` appears without a direction because
   * it is a filter and has none.
   */
  | {
      name: 'reviews_sort_changed';
      // Rating (post-QA sprint 2) is the Cinematic Editorial sheet's client-side order.
      props: {
        sort:
          | 'top_desc'
          | 'top_asc'
          | 'following'
          | 'recent_desc'
          | 'recent_asc'
          | 'rating_desc'
          | 'rating_asc';
      };
    }

  // --- Recommendations ------------------------------------------------------
  /**
   * A genuinely new For You wall was put in front of somebody.
   *
   * **The question this exists to answer is whether repetition is getting better**, and
   * it cannot be read off opens or watchlist saves: a reader who is shown the same nine
   * films every week and saves one of them looks identical in those numbers to a reader
   * being shown a fresh wall. `repeat_count` is the measurement — how many of the titles
   * on this wall the reader had already been shown inside the impression window — so the
   * founder's "Jobs and Creed III again" becomes a number rather than a recollection.
   *
   * `size` beside it is what makes the ratio meaningful, and `medium` separates the two
   * walls, which have different pool depths and will not improve at the same rate.
   *
   * **Emitted once per distinct slate, from the same guard the impression writer uses.**
   * A wall that re-renders, or grows by a page it has already recorded, emits nothing —
   * the guard is `noteImpressions`' own returned set, so the event and the impression
   * cannot disagree about what "shown" means. No title id travels.
   *
   * **`size: 0` is a real value** (2026-09-07): the slate query settled successfully
   * and scored nothing for the *unfiltered* wall, so the reader met an empty For You.
   * Emitted once per wall key from the hook's own guard rather than from the impression
   * writer, which has nothing to record. Never while the query is pending, never for a
   * failed request, and never for a wall the reader emptied with their own filters.
   */
  | {
      name: 'for_you_slate_shown';
      props: {
        medium: 'movies' | 'tv';
        size: number;
        repeat_count: number;
        /**
         * How many liked titles the wall could anchor on (2026-09-13). Anchor selection
         * only has something to rotate above eight, so this is what separates a reader whose
         * repetition rotation can help from one whose band is simply small.
         */
        liked_titles: number;
        /** How many of this launch's anchors had a TMDB list to contribute. At most eight. */
        anchors_used: number;
        /** How many candidates survived eligibility — the universe the wall is drawn from. */
        pool_size: number;
        /**
         * Which For You engine drew the wall (2026-11-10, Engine V2): `v1`, `v2_metadata`,
         * `v2_hybrid`, or the allowlist-only prototype `v2_metadata_social` (2026-11-13).
         * One of a closed set of server-chosen words; never anything about the reader.
         */
        engine: 'v1' | 'v2_metadata' | 'v2_hybrid' | 'v2_metadata_social';
        /** How many distinct original languages are on the wall. A count, never a code. */
        wall_languages: number;
      };
    }

  // --- Similar, on a title page ---------------------------------------------
  /**
   * Somebody moved to the Similar tab on purpose.
   *
   * Two events and no more, because the question is a product question rather than a
   * mechanism one: **is the title page a place people explore from**.
   *
   * **Since 2026-09-13 Similar is a film's default tab**, so arriving on a film is not
   * this event — that is a page view, which the page already reports, and a film reader
   * who never touches the tab row still sees the grid. What this counts is a *choice*:
   * the tab pressed while something else was showing, which on a season or series page is
   * the only way to reach it and on a film is coming back to it. `similar_title_opened`
   * below is therefore the better signal on films, and this one on television.
   *
   * Emitted on the press. Deliberately **not** deferred until the grid settles — the
   * reader's interest in the tab does not depend on the answer, and an event that waits
   * for a network reply stops counting the opens that failed.
   *
   * `medium` rather than a source and a destination kind. They are the same thing by
   * construction on this surface: a film's associations are films and a season's are its
   * show's, resolved to `series` by the adapter, so a second property would be the first
   * one spelled differently. `series` and `season` both report `tv` for the same reason
   * For You's two walls do — the reader is on television either way.
   *
   * It is also the only property either Similar event carries, which is the tab being
   * honest about itself: V1 shows the provider's list in the provider's order, so there
   * is no mechanism of ours for a second property to describe.
   */
  | { name: 'similar_tab_opened'; props: { medium: 'movies' | 'tv' } }
  /**
   * Somebody opened a title *from* the Similar tab.
   *
   * The pair to the event above: opens over taps is whether the answers were any good.
   *
   * **There is deliberately no `personalized` property.** An earlier draft carried one,
   * because the tab reranked its candidates through the For You scorer. It does not any
   * more — the founder's V1 is the provider's order untouched (2026-09-12) — so the
   * property would be a column of `false`, which is the kind of permanently-constant
   * series this file refuses elsewhere. It comes back with the bounded rerank, if that
   * ever ships, in the change that makes it mean something.
   *
   * No title id and no position. A destination would be a `media_item_id`, which is on
   * the forbidden list, and an index would only be a rank of a thing that is not named.
   */
  | { name: 'similar_title_opened'; props: { medium: 'movies' | 'tv' } }
  /**
   * A social icon on a profile header was tapped, and the phone was asked to open it.
   *
   * **One event for a whole feature**, and the count is the whole question: profile
   * links are either used or they are decoration, and after outreach the answer decides
   * whether this grows a sixth network or stays where it is. A second event would be
   * measuring a feature that has not yet earned one.
   *
   * `network` is a closed set of five words. **Nothing else, and the exclusions are the
   * point**: no handle, no URL, no target profile id, no display name. A handle *is* a
   * username — the thing at the top of `FORBIDDEN_PROPERTY_KEYS` — and a URL contains
   * one by construction, so either would put a person's identity on somebody else's
   * account into an analytics pipeline. The target id would be worse: it would turn
   * this into a record of who looked at whom.
   *
   * So what this can answer is "are these tapped, and which ones", and it cannot answer
   * "whose", which is the correct pair of capabilities for a decoration-or-not question.
   *
   * Emitted **after** a configured link is tapped, never on a render of the row. A row
   * that is drawn is not a row that was used, and the founder's question is about use.
   */
  | { name: 'profile_social_link_opened'; props: { network: SocialLinkNetwork } }

  // --- Notifications ----------------------------------------------------------
  /**
   * A notification was opened: a push tapped from the lock screen or notification centre,
   * or a row tapped in the inbox (2026-10-28, proactive notifications).
   *
   * The kind and the channel, and whether it was one of the proactive kinds — nothing
   * about who or which title. The per-notification record (which candidate, where it
   * led, and what the reader did with the title afterwards) is server-side in
   * `notification_opens`, where it can be joined to the ledger without any of it ever
   * reaching a vendor.
   */
  | {
      name: 'notification_opened';
      // `kind` is the closed NotificationKind vocabulary, validated before `track`: a
      // payload's free text can never reach the vendor under it.
      props: { kind: NotificationKind; channel: 'push' | 'inbox'; proactive: boolean };
    }

  // --- Weekly streak --------------------------------------------------------
  /**
   * The streak section was drawn on the reader's own profile, with what it said.
   *
   * **The question this exists to answer is whether streaks are worth keeping**, and
   * that cannot be read off engagement alone — it needs the distribution. `weeks` is the
   * current run, `ranked_this_week` is whether it is already safe, and `days_left` is
   * how much of the week remains. Together they say how many people are looking at a
   * live streak versus a zero, which is the difference between a mechanic that is
   * working and one that is decoration.
   *
   * Emitted on the profile, once per settled read rather than per render — the section
   * is on a tab that stays mounted, and an event per render would count scrolling.
   *
   * **There is deliberately no `streak_reminder_sent` or `..._opened` yet.** Those
   * describe a push that does not exist: the reminder needs a scheduler, a stored
   * timezone and a frequency cap, all of which are documented and deferred in
   * `docs/product/notifications.md`. Declaring the events early would put permanently
   * empty series in the dashboard and make a deferred feature look broken rather than
   * absent.
   */
  | {
      name: 'streak_state_viewed';
      props: { weeks: number; ranked_this_week: boolean; days_left: number };
    }

  // --- Letterboxd import ----------------------------------------------------
  /**
   * The importer was opened, and from where.
   *
   * The denominator for everything below, and the only measurement of whether the
   * onboarding mention does anything. Contract V3 §9 makes the import **optional and
   * skippable**, which means the honest question is not "how many finished" but "how many
   * of the people who found it finished" — and without a first step that has an entry
   * point on it, a low completion rate and a discoverability problem look identical.
   *
   * **On `onboarding` it is a tap, not a view** (2026-09-13). The onboarding step is shown
   * to everybody who finishes the ranking run, so counting its mount would make this the
   * step's impressions and the two surfaces incomparable. It fires when somebody presses
   * *Import from Letterboxd* or asks how to get the file; the step's own exposure is
   * `onboarding_step_completed` with `step: 'letterboxd'`.
   *
   * **On the choice of service, too** (2026-11-11). Settings ▸ Import from opens on the
   * choice between Letterboxd and IMDb, and an open counted before the choice could only
   * guess the provider. It is counted when a service is chosen, or when the screen shows
   * an import that is already running (whose provider is the job's).
   */
  | { name: 'import_opened'; props: { surface: ImportSurface; provider?: ImportProviderName } }
  /**
   * The "how to export from Letterboxd" instructions were opened.
   *
   * Worth its own name because it sits on the one step of this flow that happens in
   * **somebody else's app**. Everything between opening these instructions and coming back
   * with a file is invisible to us, so the ratio of this to `import_archive_selected` is
   * the only read available on whether the hand-off works.
   */
  | {
      name: 'import_instructions_opened';
      props: { surface: ImportSurface; provider?: ImportProviderName };
    }
  /**
   * A file came back from the picker and was read — or could not be.
   *
   * **The most important event in this funnel**, because the step it measures is the one
   * most likely to fail for reasons the person cannot see: they picked a CSV out of a
   * folder they had already unzipped, or a screenshot, or the wrong archive entirely.
   * `outcome` is the closed set of refusals `readArchive` can return plus `ok` and
   * `cancelled`, and it is what turns "people drop off here" into "people drop off here
   * *because*".
   *
   * **No filename, no path, no size.** A filename is somebody's own words and often their
   * username; the archive is named after their account.
   */
  | {
      name: 'import_archive_selected';
      props: { outcome: ImportSelectOutcome; provider?: ImportProviderName };
    }
  /**
   * The preview was accepted and the upload began.
   *
   * Counts, never titles. `films` is what would be added to the collection and `viewings`
   * the diary entries attached to them — two numbers that say how big a real import is,
   * which is the thing nobody currently knows and which every bound in the pipeline was
   * guessed against.
   *
   * **`films` is movies only** (2026-11-11). An IMDb file also stages its TV shows, which
   * are matched to the show and not added, so they are counted apart as `tv_shows`
   * (always 0 for Letterboxd, whose archive holds films only).
   */
  | {
      name: 'import_started';
      props: {
        films: number;
        tv_shows: number;
        viewings: number;
        provider?: ImportProviderName;
      };
    }
  /**
   * The job reached `done` while somebody was still watching.
   *
   * **An undercount of completions, on purpose, and the name does not pretend otherwise.**
   * The work finishes on a `pg_cron` tick with no client attached, so an import that
   * completes after the app is closed emits nothing. `import_started` is the reliable
   * denominator; this is "finished while being watched", and the gap between them is
   * mostly people who closed the app, which they are explicitly told they may do.
   *
   * `unresolved` is the repair surface's own number — the films the catalogue could not
   * place — because a completion rate that ignores it would call an import that matched
   * nothing a success.
   */
  | {
      name: 'import_completed';
      props: { applied: number; unresolved: number; provider?: ImportProviderName };
    }

  // --- Lists ---------------------------------------------------------------
  /**
   * The My lists screen mounted.
   *
   * **`entry` is the discoverability tripwire, and it is why this event ships with the
   * feature rather than with the dashboards** (founder, 2026-09-19). `My lists ›` is a
   * text action on Collection's title row rather than a permanent segment — that buys
   * the clutter constraint at a real cost in discoverability, and this split is how the
   * cost gets measured. It is the **only** evidence that would justify ever promoting
   * Lists to a Collection segment, and deferring it would make the first thirty days —
   * the ones that matter — unrecoverable.
   *
   * Once per mount, with `owned_count` as the caller's own number of lists. Never a
   * title, an id or a name.
   */
  | { name: 'my_lists_opened'; props: { entry: MyListsEntry; owned_count: number } }
  /**
   * `create_list` answered ok. **Not** the New list sheet opening, and not a refusal.
   *
   * `would_have_exceeded_3_lists` is true when the account already owned three or more
   * in-app lists — i.e. this creation would have been refused under a three-list cap.
   * **The event is the source of truth for it**, because a later SQL snapshot cannot see
   * a list that was created and then deleted. It is never shown to anybody and there is
   * no client branch on it (§P.1).
   */
  | {
      name: 'list_created';
      props: {
        surface: ListCreateSurface;
        visibility: ListVisibilityName;
        order_style: 'ranked' | 'unranked';
        has_first_item: boolean;
        owned_count_after: number;
        would_have_exceeded_3_lists: boolean;
      };
    }
  /**
   * `add_list_item` answered `added`. **Not** `already` — a second tap on a title that is
   * already on the list adds nothing and must not read as growth.
   */
  | {
      name: 'list_item_added';
      props: { surface: ListAddSurface; media_kind: ListMediaKind; count_after: number };
    }
  /** `update_list` changed the visibility. The same call with an unchanged mode emits nothing. */
  | {
      name: 'list_visibility_changed';
      props: {
        from: ListVisibilityName;
        to: ListVisibilityName;
        surface: 'edit' | 'share_prompt';
        profile_private: boolean;
      };
    }
  /**
   * The system share sheet **opened** for a list URL.
   *
   * The opening, not a completed share: the OS does not tell an app what somebody did
   * with the sheet, and an event claiming otherwise would be inventing the number.
   */
  | {
      name: 'list_shared';
      props: { visibility: ListVisibilityName; item_count: number; is_owner: boolean };
    }
  /** The First Five card's preview opened: somebody considered sharing. */
  | { name: 'first_five_share_opened'; props?: undefined }
  /**
   * The system share sheet **opened** for the First Five card, as an image or as words.
   *
   * The opening, not a completed share, for the same reason as `list_shared`.
   */
  | { name: 'first_five_shared'; props: { kind: 'image' | 'text' } }
  /** No image could be made, so the sheet offered the words instead. */
  | { name: 'first_five_share_failed'; props?: undefined }
  /**
   * The list screen resolved a list the reader may see. **Not** the unavailable state.
   *
   * `visibility_class` is only ever sent by the owner, who is the one caller the server
   * tells. For a non-owner it is `undefined` and `sanitize` drops the key, because a
   * viewer is deliberately not told whether they are reading a public or a link-only
   * list — and a manufactured value would be worse than a missing one.
   */
  | {
      name: 'list_opened';
      props: {
        surface: ListOpenSurface;
        is_owner: boolean;
        relation: 'self' | 'following' | 'other';
        visibility_class: 'public' | 'link' | undefined;
      };
    }
  /**
   * `add_list_to_watchlist` answered ok — the "Add N unseen to my Watchlist" button.
   *
   * Counts only. The RPC writes no feed events, so this is the only record that a list
   * turned into somebody's plan, which is the §M metric the whole utility half rests on.
   */
  | { name: 'list_watchlist_bulk_added'; props: { added: number; skipped_seen: number } }
  /**
   * `create_list` answered `list_limit` — the 100 ceiling, which is a sanity bound and
   * not a tier. Its own event rather than a property on `list_created`, because a
   * refusal is not a creation and folding it in would inflate the creation count.
   */
  | { name: 'list_limit_reached'; props?: undefined }
  /**
   * One Refine target finished (T5, epic §P): the server answered `placed` for a `refine`
   * session. `outcome` is the ledger's word; `reason` is why it was offered. Together they
   * answer §P's "is Refine worth it?" — moved per answer, by the evidence that chose it.
   */
  | {
      name: 'refine_target_outcome';
      props: {
        outcome: 'moved' | 'unchanged' | 'kept';
        reason: string;
        comparisons: number;
        medium: 'movies' | 'tv';
        /** Why the server offered it (unified design §5), so thresholds tune from use. */
        signal_gap: boolean;
        signal_contradicted: boolean;
        signal_crossed: boolean;
        /** It also cleared the card threshold, not only the candidate one. */
        signal_strong: boolean;
      };
    }
  /**
   * Collection drew the Refine card (unified design §5): once per mount of the card. The
   * counts are the server's, at both thresholds — what made the card show.
   */
  | {
      name: 'refine_card_shown';
      props: { strong: number; qualifying: number; medium: 'movies' | 'tv' };
    }
  /**
   * A backlog sitting ended (unified design §7). `ended_by`: `done` (a checkpoint's Done),
   * `caught_up` (nothing left to rank, or it handed over to Refine) or `close`.
   */
  | {
      name: 'backlog_session_ended';
      props: {
        placed: number;
        skipped: number;
        ended_by: 'done' | 'caught_up' | 'close';
        medium: 'movies' | 'tv';
      };
    }
  /**
   * A Refine sitting ended. `ended_by`: `done` (the checkpoint's Done), `exhausted` (the
   * server had nothing else worth a look) or `close` (left mid-round).
   */
  | {
      name: 'refine_session_ended';
      props: {
        targets: number;
        moved: number;
        comparisons: number;
        ended_by: 'done' | 'exhausted' | 'close';
        medium: 'movies' | 'tv';
      };
    };

/**
 * Which of the two support rows. Spelled here rather than imported from `lib/support`,
 * so the analytics vocabulary does not acquire a dependency on the feature that emits
 * it — `support.ts` is checked against this by the compiler at the call site.
 */
export type SupportTopicName = 'feedback' | 'problem';

/**
 * Where somebody reached the importer from.
 *
 * Two words, and the second one is the reason this property exists: Contract V3 §9 makes
 * the import optional, so the onboarding entry is a *discoverability* treatment, and the
 * only way to tell whether it earns its place is to know which of the two doors people
 * came through. Since 2026-09-13 that door is an optional step of its own after *Your
 * First Five* (`app/onboarding/letterboxd.tsx`) rather than a sentence on the payoff.
 */
export type ImportSurface = 'settings' | 'onboarding';

/**
 * What happened when a picked file was read.
 *
 * The refusals `readArchive` can answer with, plus the two outcomes that are not refusals.
 * A closed set of words and never a filename: an export archive is named after the
 * account that produced it.
 */
export type ImportSelectOutcome =
  | 'ok'
  | 'cancelled'
  | 'not_a_zip'
  | 'not_letterboxd'
  | 'damaged'
  | 'too_large'
  | 'too_many_entries'
  | 'entry_too_large'
  | 'empty'
  | 'unreadable'
  /**
   * The read threw something no refusal describes.
   *
   * Kept as an outcome rather than folded into `unreadable` because the two mean different
   * things to whoever is looking at the number: `unreadable` is a file the OS would not
   * hand over, and this is a bug in our own reader. A non-zero count here is a defect
   * report, not a user-behaviour signal.
   */
  | 'unexpected'
  /**
   * Bigger than the whole-job safety ceiling. Distinct from `too_large`, which is the raw
   * file: this one is a well-formed export whose normalised row count or weight is past
   * what one job may hold. A non-zero count here is either a library nobody anticipated or
   * a client producing rows it should not.
   */
  | 'too_many_films'
  /**
   * The IMDb reader's refusals (20261113000100): a ZIP picked on the IMDb screen, a CSV that
   * is not an IMDb ratings export, an IMDb list or watchlist export, and a ratings export
   * holding only types bingd has no destination for (episodes, games).
   */
  | 'is_zip'
  | 'not_imdb'
  | 'imdb_list'
  | 'nothing_supported';

/**
 * Whose export an import event is about. Sent on every import event since 2026-11-11;
 * optional on the events so an event from a build that predates it (Letterboxd's sent
 * none, IMDb's sent it on some) still reads as what it was.
 */
export type ImportProviderName = 'letterboxd' | 'imdb';

/** Which People list. The server's own two, so the event and the chip are one vocabulary. */
export type PeopleSuggestionMode = 'mutuals' | 'match';

/**
 * How somebody reached People (§A17).
 *
 * `people` is the permanent mode's own control — the Feed tab's toggle. The other three
 * are contextual routes into it, and they are the ones whose value is unknown: the whole
 * question is whether an activation prompt at the end of onboarding does more than a
 * control a reader has to find.
 *
 * `invite` is declared and has no emitter yet, for the reason `DEFERRED_EVENTS` exists:
 * the invitation flow ends in a mutual connection rather than in a prompt to go and find
 * people (§A7), so there is nothing honest to attribute to it today. Naming it here is
 * what makes adding that route a decision rather than a new string.
 */
export type PeopleEntry = 'people' | 'onboarding' | 'sparse_feed' | 'invite';

/** The emittable names, for tests and for the spec to be checked against. */
export const ANALYTICS_EVENTS = [
  'sign_in_completed',
  'signup_completed',
  'onboarding_started',
  'onboarding_completed',
  'onboarding_step_completed',
  // Onboarding 2.0 (OB-1, 2026-11-14): the step's arrival, the notification answer, and
  // whether the People step's search was used.
  'onboarding_step_viewed',
  'notification_permission_result',
  'onboarding_people_search_used',
  'title_logged',
  // T3b (2026-09-20). Engagement events: their timestamps are recording times and must
  // never feed a consumption metric (epic §L.2, §P).
  'watch_logged',
  'rewatch_decision',
  'watch_history_opened',
  'ranking_started',
  'ranking_completed',
  // T5 Refine (epic §P). Deliberately NOT `ranking_completed` with a fifth mode: that event
  // is read as "a title got a position", and a refine that confirms one is not that.
  'refine_target_outcome',
  'refine_session_ended',
  // Unified Backlog + Refine (2026-09-21).
  'refine_card_shown',
  'backlog_session_ended',
  'watchlist_added',
  'follow_created',
  'recommendation_sent',
  'recommendation_opened',
  'member_search_result_opened',
  'invite_link_created',
  'invite_redeemed',
  'invite_activated',
  'settings_support_email_opened',
  'group_picks_opened',
  'group_picks_generated',
  'group_picks_result_opened',
  /**
   * Both arrived on 2026-09-06 (#112 and #108) as members of the union above and were
   * never added here, so `analytics.test.ts` pinned seventeen names while the app
   * emitted nineteen. This list is "the emittable names, for tests and for the spec to
   * be checked against", and a list the spec is checked against has to be complete or
   * the check proves nothing.
   */
  'for_you_slate_shown',
  'streak_state_viewed',
  'review_helpful_added',
  'review_helpful_removed',
  'reviews_sort_changed',
  // 2026-09-08, social connection activation (§A17).
  'people_suggestions_viewed',
  'people_suggestions_mode_changed',
  'follow_activity_opened',
  'invite_auto_follow_succeeded',
  // 2026-09-10, the OAuth callback guard.
  'sign_in_redirect_rejected',
  // 2026-09-11, the Similar tab on a title page.
  'similar_tab_opened',
  'similar_title_opened',
  // 2026-09-11, the Letterboxd import (Contract V3 §9).
  'import_opened',
  'import_instructions_opened',
  'import_archive_selected',
  'import_started',
  'import_completed',
  // 2026-09-11, the comparison memory aids.
  'comparison_info_opened',
  // 2026-09-15, the five optional links on a profile header. One name for the whole
  // feature, because the count is the whole question.
  'profile_social_link_opened',
  // 2026-10-28, proactive notifications: a push or an inbox row opened.
  'notification_opened',
] as const satisfies readonly AnalyticsEvent['name'][];

/**
 * Named, specified, and **not emittable** — deliberately absent from the union above.
 *
 * Each one describes a state this app cannot currently observe. Declaring the name
 * without the ability to send it is the point: it records the taxonomy on the day the
 * state exists, and it makes emitting one a compile error until then rather than a
 * judgement somebody makes at 2am before a demo.
 *
 * **`invite_redeemed` and `invite_activated` left this list on 2026-08-19**, which is
 * the mechanism working as designed: `20260819000500` gave both of them a writer, so
 * both moved into the union above and became emittable in the same change that made
 * them true. One entry remains.
 */
export const DEFERRED_EVENTS = {
  /**
   * An award tier was crossed. The durable ledger exists now (20260828000100) and
   * the crossing happens SERVER-side, inside whichever write moved the metric —
   * three of the twenty tracks cross on somebody else's action, with the earner's
   * app not even running. Client analytics can only observe the aftermath (a
   * notification arriving), and an event emitted from an observation is the
   * observed-state bug this file's history is about. Deferred until there is a
   * client-side moment that IS the crossing, or a server-side analytics path.
   */
  award_earned: 'crossed server-side (20260828000100); no honest client emission point',
  /**
   * §A17 names it, and there is no state it could describe. The reverse follow edge is
   * written inside `redeem_invite`'s own transaction with the attribution row it depends
   * on, so it cannot half-succeed: either the redemption committed and the edge exists, or
   * the redemption did not and the client is looking at a refusal it already reports.
   *
   * The one case that is *not* a mutual connection is a private inviter, whose side stays a
   * request until they answer it — and calling that a failure would mislabel the privacy
   * decision §A7 deliberately preserved. `invite_redeemed` plus `follow_created`'s `state`
   * already say exactly what happened there.
   *
   * Deferred rather than deleted, so that if a future non-transactional path ever creates
   * this edge separately, the name is already here and the taxonomy does not have to be
   * reopened in a hurry.
   */
  invite_auto_follow_failed:
    'the reverse edge commits with the attribution in one transaction and cannot partially fail; a private inviter is pending, not failed',
} as const;

// ---------------------------------------------------------------------------
// The privacy boundary, enforced at runtime as well as in the type
// ---------------------------------------------------------------------------

/**
 * Every property key any declared event may carry, plus the release context.
 *
 * `track` filters against this, which is belt and braces over the union above — and the
 * braces are the part that survives somebody adding a property in a hurry. The type
 * stops a bad *event*; this stops a bad *key* reaching the wire even if the type were
 * widened by accident.
 */
export const ALLOWED_PROPERTY_KEYS: readonly string[] = [
  // Event properties.
  'method',
  'skipped',
  'titles_ranked',
  'media_kind',
  'surface',
  'bucket',
  'comparisons',
  'rebucket',
  // Which act a ranking completion was (`RankingMode`). A closed set of four words;
  // never a title, an id or a person.
  'mode',
  // How many Too tough presses a completed session had (2026-09-07). A count.
  'skips',
  'state',
  'position',
  'has_title',
  'type',
  // Group Picks (2026-09-03). Counts and one tally string; the tally names sources
  // (`saved:4|group:9|...`), never a title, a person, or an id.
  'group_size',
  'result_count',
  'source_mix',
  'filter_count',
  // First-run flow (2026-09-09). `step` and `outcome` are closed sets of words, and
  // `variant` is the People step's branch: five words, never a person.
  'step',
  'variant',
  'outcome',
  /**
   * Onboarding 2.0 (OB-1, 2026-11-14). `first_five_index` is 1 to 5 and `coach_shown` a
   * boolean, both on onboarding's `ranking_completed` only. `result` is the notification
   * step's four words and `had_follow` a boolean. `searches` is a count of the People
   * step's settled queries and `had_results` a boolean — **never the query**, which stays
   * forbidden under `query` and `search`.
   */
  'first_five_index',
  'coach_shown',
  'result',
  'had_follow',
  'searches',
  'had_results',
  // People activation (2026-09-08). `mode` is already above — a closed set of words, here
  // `mutuals` or `match`. `source` is how somebody reached People, and is likewise a closed
  // set of four words (`PeopleEntry`): never a person, a handle or a referrer.
  'source',
  // Why an OAuth callback was refused (2026-09-10, `sign_in_redirect_rejected`). Three
  // words — `no_scheme`, `not_the_app`, `wrong_landing` — and deliberately never the URL
  // itself: an authorization code lives in the query string and a token in the fragment,
  // so a key that could hold one would put credentials on the wire. The sanitized
  // scheme/host/path goes to the flight recorder and to Sentry instead.
  'problem',
  /**
   * The watch-history epic's four keys (2026-09-20, §P).
   *
   * `basis` joins as a **closed enum** — `today_default`, `reader`, `diary`,
   * `unattributed`, `none` — which is the whole reason it is safe to send: it says
   * how hard somebody asserted a date and says nothing about which date, which title or
   * which person. `kind` and `choice` are closed sets of three and two words.
   * `watch_count` is a bucket string, never the count: an exact watch count plus a
   * timestamp is a fingerprint.
   */
  'kind',
  'basis',
  'choice',
  'watch_count',
  /**
   * Refine's (T5). `reason` is one of five closed words about ranking evidence; `targets`,
   * `moved` and `comparisons` are small counts for one sitting; `ended_by` is three words.
   * None of them names a title or a position.
   */
  'reason',
  'targets',
  'moved',
  'ended_by',
  /**
   * Which of the two media the reader is on — `movies` or `tv` (2026-09-11, Similar).
   *
   * **Adding it here also lets `for_you_slate_shown.medium` reach the wire**, which it
   * has not been doing: that event declared the property in its type and the key was
   * never added to this list, so `sanitize` has been dropping it since the event
   * shipped. The same is true of `size` and `repeat_count` there, and of the three
   * `streak_state_viewed` properties — deliberately left alone here rather than fixed in
   * passing, because each is a live series whose shape changing is a decision of its
   * own. This one is added because the Similar events below are unreadable without it.
   */
  'medium',
  /**
   * `for_you_slate_shown`'s counts (2026-09-13, the For You repetition fix).
   *
   * **`size` and `repeat_count` were declared on the event and never allowed, so neither
   * has reached the wire since it shipped** — the note above names it. They are added now
   * because the repetition fix is evaluated on exactly that ratio after outreach, and the
   * three new counts beside them are meaningless without it. All five are integers about
   * a wall: how big it is, how much of it was already seen, the liked band it drew from,
   * how many anchors had a list, and how many candidates survived. Never an id or a title.
   */
  'size',
  'repeat_count',
  'liked_titles',
  'anchors_used',
  'pool_size',
  /**
   * Engine V2 (2026-11-10). `engine` is one of the closed engine ids `recommendation_engine`
   * answers with; `wall_languages` is a count of distinct original languages on one wall.
   * Neither names a title, a language or a person.
   */
  'engine',
  'wall_languages',
  // The Letterboxd import (2026-09-11). Four counts and nothing else: how many films an
  // archive held, how many viewings were attached to them, how many rows the catalogue
  // placed, and how many it could not. `surface` and `outcome` are already above and carry
  // the rest — deliberately never a filename, which is named after somebody's account, and
  // never a title, because what a person has watched is the content of the import rather
  // than a measurement of it.
  'films',
  'viewings',
  'applied',
  'unresolved',
  /**
   * The IMDb import (2026-11-11). `provider` is one of two words, `letterboxd` or `imdb`
   * (`ImportProviderName`): whose export, never whose account. `tv_shows` is a count of
   * the shows an IMDb file held, beside `films`, never a title.
   *
   * **`provider` was declared on the IMDb events and never allowed**, so `sanitize` had
   * been dropping it: until this line no import event could be split by service.
   */
  'provider',
  'tv_shows',
  /**
   * Which profile link was opened (2026-09-15, `profile_social_link_opened`).
   *
   * Five words and nothing else. The handle and the URL are deliberately *not* here and
   * there is no key they could arrive under: a handle is a `username`, which is second
   * on `FORBIDDEN_PROPERTY_KEYS`, and a URL contains one by construction. Neither is
   * there a key for whose profile it was — that would turn a "is this used" count into
   * a record of who looked at whom.
   */
  'network',
  // `notification_opened` (2026-10-28): push or inbox, and whether the kind is proactive.
  'channel',
  'proactive',
  // Release identity (`lib/release.ts`).
  'environment',
  'platform',
  'app_version',
  'build_number',
  'runtime_version',
  'eas_channel',
  'eas_update_id',
  'build_kind',
  // Future, nullable, set by nobody today.
  'acquisition_source',
  'beta_cohort',
];

/**
 * Keys that must never appear, asserted by test against the list above.
 *
 * This is not a second filter — the allowlist already is one. It is a **statement of
 * what the exclusion is for**, so that widening the allowlist to include one of these
 * has to break a test whose name says why.
 */
export const FORBIDDEN_PROPERTY_KEYS: readonly string[] = [
  'email',
  'username',
  'display_name',
  'name',
  'title',
  'query',
  'search',
  'note',
  'review',
  'comment',
  'bio',
  'dob',
  'date_of_birth',
  'avatar',
  'avatar_path',
  'token',
  'invite_token',
  'password',
  'access_token',
  'phone',
  'media_item_id',
  'recipient_id',
  'actor_id',
];

const allowed = new Set(ALLOWED_PROPERTY_KEYS);

/**
 * The only shapes a property may have.
 *
 * Scalars, and nothing else. An object or an array is how a whole row reaches a vendor
 * by accident — somebody spreads `...profile` into a property bag and the bio travels
 * with it — so the shape is refused outright rather than walked and pruned.
 */
export type PropertyValue = string | number | boolean;

/**
 * Drops anything not declared, and anything that is not a scalar.
 *
 * Null and undefined go too: an absent property is cleaner than a null one, because a
 * null groups in a chart and reads as a value somebody chose.
 */
export function sanitize(
  props: Record<string, unknown> | undefined,
): Record<string, PropertyValue> {
  const out: Record<string, PropertyValue> = {};
  for (const [key, value] of Object.entries(props ?? {})) {
    if (!allowed.has(key)) continue;
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
      out[key] = value;
    }
  }
  return out;
}

/** The release fields as a plain bag, so `sanitize` can be the only thing that shapes them. */
const releaseProperties = (): Record<string, unknown> => ({ ...releaseContext() });

// ---------------------------------------------------------------------------
// The client
// ---------------------------------------------------------------------------

export const analyticsEnabled = Boolean(env.posthogKey);

let client: PostHog | null = null;

/**
 * The account currently associated with events, as far as this process knows.
 *
 * Held so that `identify(null)` on a cold start — which `session.tsx` issues before the
 * stored session has resolved — does **not** call `reset()`. Resetting there throws away
 * the anonymous distinct id and the registered super properties on every single launch,
 * which breaks the one thing an anonymous id is for: joining somebody's pre-signup
 * events to their account when they finally create one.
 */
let identified: string | null = null;

export function initAnalytics(): PostHog | null {
  if (!env.posthogKey) return null;
  // posthog-react-native requires a native storage backend. Web builds used for previews
  // and screenshot harnesses do not have one, so analytics is disabled there.
  if (Platform.OS === 'web') return null;
  client ??= new PostHog(env.posthogKey, {
    host: env.posthogHost,
    // Named events only. See the note at the top of this file.
    //
    // Lifecycle events are the one exception and they are kept: Application Installed
    // and Application Opened are generated by the library from state this app does not
    // have, they carry no user content, and "how many launches" is not worth a
    // hand-written event. The custom `app_opened` that used to sit beside them has been
    // removed — two events for one launch is the duplicate-capture problem in miniature,
    // and the library's version is the one that gets background and foreground right.
    captureAppLifecycleEvents: true,
    disabled: false,
  });
  registerRelease();
  return client;
}

/**
 * Release identity as super properties, so that the library-generated lifecycle events
 * carry it too.
 *
 * `track` **also** merges it into each event explicitly, and that is not redundancy for
 * its own sake: `register` is asynchronous and persists, so a first launch can capture a
 * lifecycle event before it lands. Merging per event means a canonical event is never
 * missing its build, whatever the ordering did.
 */
function registerRelease() {
  void client?.register(sanitize(releaseProperties()));
}

export function getAnalytics(): PostHog | null {
  return client;
}

/**
 * The only way to emit an event. Overloaded on the event union so that omitting
 * required properties, or inventing an event, is a compile error.
 */
export function track(event: AnalyticsEvent): void {
  if (!client) return;
  client.capture(event.name, {
    ...sanitize(event.props as Record<string, unknown> | undefined),
    ...sanitize(releaseProperties()),
  });
}

/**
 * Associates events with an account.
 *
 * The internal UUID and nothing else — no email, no username, no display name. A person
 * profile carrying a username turns an analytics vendor into a second copy of the social
 * graph, which is not what was agreed to when somebody signed up.
 *
 * Three transitions, and each one is a decision:
 *
 * - **none → somebody.** `identify`. The anonymous events from before signup join the
 *   account, which is the whole signup funnel.
 * - **somebody → none** (sign-out, and account deletion, which signs out). `reset`, so a
 *   second account on the same device is a separate person to the vendor.
 * - **somebody → somebody else** with no sign-out in between. `reset` *first*. Without
 *   it PostHog aliases the second account onto the first one's anonymous id and the two
 *   people become one for ever — the identity mistake that cannot be undone afterwards.
 *
 * Super properties do not survive `reset`, so the release context is registered again
 * after every one.
 */
export function identify(userId: string | null): void {
  if (!client) {
    identified = userId;
    return;
  }
  if (userId === identified) return;

  if (!userId) {
    client.reset();
    identified = null;
    registerRelease();
    return;
  }

  if (identified) {
    client.reset();
    registerRelease();
  }
  client.identify(userId);
  identified = userId;
}

/**
 * The residual this design does not close, written down rather than assumed away.
 *
 * `identified` is **process-local**, and PostHog's distinct id is **persisted**. The two
 * agree in every sequence a person can actually produce, because a sign-out resets both
 * and a relaunch restores the same account it was killed with — which is why
 * `session.tsx` is careful to call `identify(null)` only once the session is *known* to
 * be absent, rather than while it is still loading. A launch that resolves to signed-out
 * therefore clears any identity a previous process left behind.
 *
 * The sliver that remains is a process killed in the window between a session changing
 * and the effect that reports it: the new account's session persists, the old account's
 * distinct id persists, and the next launch identifies the new account without a reset.
 * Closing it means persisting the identified id to storage and reading it back
 * asynchronously before the first `identify` — real complexity, on a path measured in
 * milliseconds, for a friend beta. Recorded as debt instead.
 */

/** Exported for tests, which must not inherit the previous one's client or identity. */
export function resetAnalyticsForTests() {
  client = null;
  identified = null;
}

/**
 * Where this person came from, and which beta group they belong to.
 *
 * **It has exactly one caller, and it is the one this function was written for.** A
 * successful `redeem_invite` calls it with `'invite'`, and every event this install
 * sends from that point carries the source. Both fields stay nullable by design and
 * neither may be inferred from behaviour; `beta_cohort` and every other source still
 * have no writer, and each needs a founder decision about where the value came from
 * rather than a client-side guess.
 *
 * **Registered rather than sent, so it is not retroactive.** PostHog super-properties
 * attach to events from here on; the `signup_completed` that happened two screens ago
 * does not gain a source. That is the honest shape — the app did not know then — and it
 * means the invite funnel is joined in the database on `invite_attributions`, with this
 * as the cheap cross-check rather than the record.
 */
export function setAcquisition(input: {
  source?: AcquisitionSource | null;
  cohort?: string | null;
}): void {
  if (!client) return;
  void client.register(
    sanitize({ acquisition_source: input.source, beta_cohort: input.cohort }),
  );
}
