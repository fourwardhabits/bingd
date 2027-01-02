import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef } from 'react';

import { GOAL_LABEL } from '@/features/goals/goals';
import { awardAnnouncement } from '@/features/awards/announcement';
import { avatarUri } from '@/lib/images';
import { supabase } from '@/lib/supabase';
import { classifyWrite, mustReconcile } from '@/lib/write-outcome';

/**
 * The kinds of notification this app writes, and the only ones it renders.
 *
 * A closed union rather than a string, because the founder's rule for this surface was
 * to render an event only where its meaning is unambiguous. Anything the database
 * grows later appears here as `null` from `verbFor` and is dropped, which is a
 * deliberate silence rather than a row that says "something happened".
 */
export type NotificationKind =
  | 'follow'
  | 'follow_request'
  | 'follow_approved'
  | 'reaction'
  | 'comment'
  /**
   * Somebody named this reader in a comment or a reply (`20260830000100`).
   *
   * A separate kind rather than a flavour of `comment`, because it is a different
   * statement — "there is a new remark on your post" versus "this remark is addressed
   * to you" — and because a mention arrives on activity that is very often not the
   * reader's at all. It shares the **Comments** preference category deliberately: the
   * settings screen already has that row, and a second control beside it would ask a
   * reader to hold a distinction the product does not otherwise make.
   *
   * At most one per (comment, person), for good, enforced by the `comment_mentions`
   * ledger rather than by anything here — so editing a comment, removing a mention and
   * putting it back cannot ring twice.
   */
  | 'mention'
  | 'watch_tag'
  | 'recommendation'
  /**
   * A recommendation this reader sent was ranked (`20260827000600`).
   *
   * Written by `_rank_finalize` — the one place a ranking is created — when the
   * recipient first reaches a completed ranking for the title, in the same
   * transaction, so a lost reply or a replay cannot double it and a Rank Again or
   * a bucket change cannot re-fire it. Actor is the person who ranked; recipient
   * is the recommender; `subject_id` is the exact `title_ranked` feed event, so
   * the row opens the recipient's actual post the way a comment row opens its
   * conversation.
   */
  | 'recommendation_ranked'
  /**
   * Somebody this reader invited reached activation — **five** ranked titles, the
   * completed *Your First Five* (PRD §17, amended 2026-09-11; ten before
   * `20260916000100`).
   *
   * **The writer arrived on 2026-08-19** (`20260819000500`), and the order it arrived
   * in is the point. The type, its preference category and its route were all built
   * first, deliberately, while `invite_attributions.activated_at` still had no writer:
   * so when `_maybe_activate_invite` filed its first row, that row was already
   * rendered, already silenceable through the `invites` category, and already routed
   * to the person who joined. Nothing here had to change.
   *
   * Written server-side at the activation transition, once — never from a client
   * observing the column, which could not tell a crossing from a state. That is the
   * same distinction `award_earned` below is still waiting on.
   */
  | 'invite_activated'
  /**
   * The inviter's own half of an acceptance, filed by `redeem_invite` at the moment an
   * invitation is redeemed (`20260831000100`).
   *
   * **It replaces the `follow` row that acceptance used to file, rather than joining
   * it.** The follow is still created; what changed is the sentence. "Ada Lovelace
   * joined bingd from your invite" is the fact worth telling, and "started following
   * you" was the incidental half of it — two rows for one act is the redundancy PRD §15
   * refuses.
   *
   * **Not to be confused with `invite_activated` above.** That is the activation
   * milestone at the fifth ranking; this is the social event at acceptance. Since
   * 20260920000100 an inviter holds one or the other for a given person, never both: this
   * row when acceptance filed it, `invite_activated` only when it did not.
   *
   * Filed only when the invitee's follow was auto-approved. A **private** inviter still
   * gets `follow_request`, because that row carries Approve and Decline and is the only
   * place in the app they exist.
   */
  | 'invite_joined'
  /**
   * The invitee's own welcome, filed by `redeem_invite` at the moment an invitation
   * is accepted (`20260823000100`).
   *
   * The only kind in this list whose recipient is the *new* account. Everything else
   * is news about somebody acting on an established reader; this is the first thing
   * a person ever sees in Bingd, and it exists because the invitee was the one party
   * to the exchange being told nothing — the inviter already gets a `follow`, and the
   * follow itself already happens without either of them watching it.
   *
   * Written server-side inside the redemption, so a lost reply or a remount cannot
   * produce a second one, and cannot lose the first.
   */
  | 'invite_welcome'
  /**
   * The accepter's own record of approving a follow request (`20260827000200`).
   *
   * The founder's correction: accepting a request made the notification vanish, so
   * the Bell kept every social fact except the one where two people connected. The
   * actionable `follow_request` row is still cleared on approval — an Accept that can
   * be drawn twice is a bug — and this row is what replaces the silence. Actor is the
   * requester; recipient is the accepter; born **pre-read**, because it reports the
   * reader's own tap. `mutual` freezes whether the connection was two-way at that
   * moment, which is what decides between "You and Abisola are now friends" and
   * "Abisola now follows you".
   *
   * Never pushed (`_push_eligible` does not list it) and always delivered — a record
   * of your own action is not a preference axis.
   */
  | 'friendship'
  /**
   * An award tier was crossed — written by `_maybe_award_unlocks` off the durable
   * unlock ledger since 20260828000100, which is exactly the server-side record
   * this comment used to say the type was waiting for. The crossing is detected
   * where the facts change (triggers on the source tables), recorded at most once
   * (the ledger's primary key), and this row is the earner's own congratulations:
   * actorless, because nobody did it to them, with the award named in `payload`.
   */
  | 'award_earned'
  /**
   * An annual watch goal was finished — written by `_maybe_goal_completion` off the
   * durable `goal_completions` ledger since 20260829000200.
   *
   * The same shape as `award_earned` and for the same reasons: the crossing is detected
   * where the facts change (a statement-level trigger on `user_media`), recorded at most
   * once per account, year and medium (the ledger's primary key), and this row is the
   * earner's own congratulations — actorless, because nobody did it to them.
   *
   * What makes it a *crossing* rather than a state is the arithmetic in the trigger:
   * the count before this write was below the target and the count after it is not. So
   * editing a goal downward under an existing count, a recalculation, a relaunch and the
   * migration's own rollout all produce nothing.
   */
  | 'goal_completed'
  | 'goal_reminder_2027'
  /**
   * A Letterboxd import's lifecycle (20260917001500): accepted, finished, or failed after
   * starting. Actorless, and `subject_type = 'import_job'` names the job a tap opens.
   */
  | 'import_started'
  | 'import_completed'
  | 'import_failed'
  /**
   * Proactive (20261028000100). Mutual friends watched a title on this reader's
   * Watchlist: one row per title per fixed seven-day window, updated as friends arrive.
   * Actorless on the server — who is in it is `cluster`, re-derived at read time — so a
   * block or an unfollow takes a name out without anybody rewriting the row.
   */
  | 'watchlist_social'
  /** Proactive (20261028000100). A film on the Watchlist opens in US theaters soon (T-7). */
  | 'theatrical_release'
  /**
   * Proactive (20261028000100), and **push only**: `my_notifications` never returns it,
   * so the inbox never draws it. It is in the union because a tap on the push routes
   * through the same resolver every other kind does.
   */
  | 'watchlist_resurface'
  /**
   * Proactive (20261031000100). A new season of a show this reader saved, or whose
   * previous season they watched, is now available in the US. Actorless like the film's
   * row, and the row is the **season's**: `mediaItemId` is that season, so a tap opens it.
   */
  | 'season_premiere';

/** One person in a `watchlist_social` cluster, as the inbox may name them. */
export type ClusterActor = { username: string; name: string; avatarUri: string | null };

export type Notification = {
  id: string;
  kind: NotificationKind;
  createdAt: string;
  readAt: string | null;
  actorId: string | null;
  actorUsername: string | null;
  actorName: string | null;
  actorAvatarUri: string | null;
  /** The title the event was about, where there is one. */
  mediaItemId: string | null;
  mediaTitle: string | null;
  /** A film or a season, which is what the sentence says out loud. */
  mediaKind: 'movie' | 'series' | 'season' | null;
  /** The show a season belongs to. A season's own title is "Season 2". */
  seriesTitle: string | null;
  /**
   * What the row points at, as the database recorded it.
   *
   * Carried so that routing can tell two silences apart. A `comment` row always has
   * a `feed_event` subject; `mediaItemId` going null therefore means the event was
   * deleted rather than that there was never one — the join in `my_notifications`
   * that resolves the title requires the event to still exist *and* still belong to
   * this reader. `routing.ts` reads exactly that difference.
   */
  subjectType: string | null;
  subjectId: string | null;
  /**
   * `friendship` only: whether the connection was mutual when it was made. Frozen at
   * acceptance by the server rather than re-derived here, so an unfollow later does
   * not rewrite what the row said. Null on every other kind.
   */
  mutual: boolean | null;
  /**
   * `award_earned` only (20260828000100): which award, for the row's sentence and
   * badge.
   *
   * The keys resolve artwork through `badgeFor`, which falls back to 🏅 for a track this
   * bundle predates. **The two strings come from `awardAnnouncement`** (2026-08-29) and
   * not from the payload: the earned tier's name and the threshold sentence behind it,
   * from the same canonical table the Awards sheet and the feed post read, which is what
   * stopped this row congratulating somebody for a name their Awards screen never shows.
   * Null on every other kind.
   */
  award: {
    key: string;
    tierKey: string;
    /** The earned tier's name — "Whisper" — or the family name on a metal track. */
    title: string;
    /** "Wrote 20 comments". Null for a track this bundle has never heard of. */
    achievement: string | null;
  } | null;
  /**
   * What kind of activity a `comment`, `reaction` or `mention` row is about
   * (`my_notifications.subject_activity_type`, 20260901000100).
   *
   * The inbox says "commented on your Marty Supreme watch", and *watch* is a claim about
   * the activity rather than about the title — a comment under a watchlist addition is
   * not a watch. This is the feed event's own type, so the noun is read from the thing
   * it describes instead of assumed. Null on a row with no event, and on a bundle
   * pointed at a database that predates the column.
   */
  subjectActivityType: string | null;
  /**
   * `goal_completed` only (20260829000200): which annual goal was finished, for the row's
   * sentence. Null on every other kind.
   */
  goal: { year: number; category: 'movies' | 'tv_seasons'; target: number } | null;
  /**
   * One line of what was written, on a `comment` or `mention` row. Null everywhere else,
   * and null on those two when the comment has been retracted, is spoiler-marked, or
   * belongs to somebody this reader may not see.
   *
   * **Withheld by the server, not by this file**, and that is the deliberate exception
   * to how spoilers work everywhere else in this app: `shouldMask` is viewer-relative
   * and lives on the client because a masked body is readable by exactly the accounts an
   * unmasked one is. The inbox is different — the row appears without being opened and
   * the same string goes to a lock screen — so `my_notifications` never sends it and
   * there is nothing here that could leak it.
   */
  /**
   * `mention` only: whether the comment that named this reader was a reply rather than a
   * top-level remark. Recorded by the server when the mention was filed, so the sentence
   * cannot be re-derived wrongly from a thread that has moved on.
   */
  mentionInReply: boolean;
  /**
   * Import lifecycle rows only (20261113000100): whose import it was, from the payload.
   * Null on every other kind and on a row written before the payload carried it, which
   * reads as Letterboxd, the only importer there was.
   */
  importProvider?: 'letterboxd' | 'imdb' | null;
  /**
   * `comment` only: whether the row is a reply to this reader's comment rather than a
   * remark under their activity.
   *
   * Both are `type = 'comment'` — `add_comment` files one row for the activity's owner
   * and one for the parent comment's author — and `payload.reply_to` is the server's own
   * way of telling them apart. It has always been written; nothing read it until the
   * founder asked for the two sentences to differ (2026-08-29).
   */
  commentIsReply: boolean;
  /**
   * `comment` only: whether the row is the POST AUTHOR following up with a new top-level
   * comment on a post this reader had already commented on (20261021000100).
   *
   * A third row of the same type, told apart by `payload.participant` exactly as
   * `payload.reply_to` tells the first two apart. It needs a sentence of its own because
   * the post belongs to the actor: "commented on your ranking" would be false, and
   * "replied to your comment" would claim a Reply they never tapped.
   */
  commentIsFollowUp: boolean;
  /**
   * `comment` and `mention` only: the comment the row is about (`payload.comment_id`), so
   * a tap opens the conversation *at* it rather than at the top. Null on every other kind
   * and on any row that predates the field, which then opens the activity as before.
   */
  commentId?: string | null;
  /**
   * `comment` only, and only after `withCommentShape`: a reply in a thread on the reader's
   * own post — under the reader's own root comment (`commentUnderMine`) or under somebody
   * else's (`commentInThread`). A reply, so not "commented on your"; and which comment in
   * the thread it answered is unknown, so never "replied to your comment".
   */
  commentUnderMine?: boolean;
  commentInThread?: boolean;
  preview: string | null;
  /**
   * Why there is no preview, when the reason is a spoiler claim. The row says "Contains
   * spoilers" rather than leaving a blank second line, which reads as a rendering bug.
   */
  previewHidden: boolean;
  /**
   * `watch_tag` only: whether this reader has already ranked the title.
   *
   * Decides whether the row offers Rank. Resolved in the read that draws the row rather
   * than held anywhere, so the control disappears on the next refetch after they rank
   * it, with no write and no invalidation to remember.
   */
  viewerRanked: boolean;
  /**
   * `watchlist_social` only (20261028000100): up to three people, earliest first, and how
   * many there are in all. Null on every other kind.
   */
  cluster: { count: number; actors: ClusterActor[] } | null;
  /** `theatrical_release` only (20261028000100): the US opening date, `YYYY-MM-DD`. */
  opensOn: string | null;
  /**
   * `season_premiere` only (20261031000100): the US date the season became available,
   * `YYYY-MM-DD`, and which season it is. The number is null where the catalogue has
   * none, and the row then names the season by its own title.
   */
  availableOn: string | null;
  seasonNumber: number | null;
};

const KINDS = new Set<string>([
  'follow',
  'follow_request',
  'follow_approved',
  'reaction',
  'comment',
  'mention',
  'watch_tag',
  'recommendation',
  'recommendation_ranked',
  'invite_activated',
  'invite_joined',
  'invite_welcome',
  'friendship',
  'award_earned',
  'goal_completed',
  'goal_reminder_2027',
  'import_started',
  'import_completed',
  'import_failed',
  'watchlist_social',
  'theatrical_release',
  'season_premiere',
]);

/**
 * The kinds that are somebody doing something, rather than something happening.
 *
 * Everything here is drawn with a name and a face, so a row that cannot name its
 * actor is dropped rather than rendered anonymously. `award_earned` is the first
 * kind that is genuinely nobody's action — it has a null `actor_id` by construction —
 * and it is not held to that rule. Before it existed the rule was simply "always",
 * which would have silently swallowed the first actorless notice ever written.
 */
const ACTORLESS_KINDS = new Set<string>([
  'award_earned',
  'goal_completed',
  'goal_reminder_2027',
  'import_started',
  'import_completed',
  'import_failed',
  // Proactive (20261028000100). Nobody did these to the reader; `cluster` names the
  // friends of a social row, and a film's row is about the film.
  'watchlist_social',
  'theatrical_release',
  // 20261031000100. A season's row is about the season.
  'season_premiere',
]);

/** The import lifecycle kinds, which the inbox draws with the import's own mark. */
export const IMPORT_KINDS: ReadonlySet<NotificationKind> = new Set<NotificationKind>([
  'import_started',
  'import_completed',
  'import_failed',
]);

/**
 * One read of the inbox, shared by `useNotifications` and `useNotificationCommentId` so
 * both observe one cache entry rather than two copies of the same rows.
 */
async function readInbox(): Promise<Notification[]> {
  const { data, error } = await supabase.rpc('my_notifications', { p_limit: 100 });
  if (error) throw error;

  return (
    (data ?? []) as {
      id: string;
      kind: string;
      created_at: string;
      read_at: string | null;
      actor_id: string | null;
      actor_username: string | null;
      actor_display_name: string | null;
      actor_avatar_path: string | null;
      media_item_id: string | null;
      media_title: string | null;
      media_kind: 'movie' | 'series' | 'season' | null;
      series_title: string | null;
      subject_type: string | null;
      subject_id: string | null;
      // 20260901000100, optional for the same rollout reason `comment_excerpt` is.
      subject_activity_type?: string | null;
      payload: {
        mutual?: boolean;
        award?: string;
        tier?: string;
        award_name?: string;
        tier_label?: string;
        goal_version?: number;
        // `goal_completed` (20260829000200).
        year?: number;
        category?: 'movies' | 'tv_seasons';
        target?: number;
        // `comment` and `mention`: the comment the row is about. Every comment-family
        // row has carried it since it was first written.
        comment_id?: string;
        // `mention` (20260830000100).
        reply?: boolean;
        // `comment` (20260826000600): present iff this row is about a *reply* to the
        // reader's own comment rather than a remark under their activity.
        reply_to?: string;
        participant?: boolean;
        // `theatrical_release` (20261028000100).
        opens_on?: string;
        // `season_premiere` (20261031000100).
        available_on?: string;
        season_number?: number | null;
        // Import lifecycle rows (20261113000100).
        provider?: string;
      } | null;
      // 20261028000100, `watchlist_social` only. Optional for the rollout reason above.
      cluster_actors?:
        | { username: string; display_name: string | null; avatar_path: string | null }[]
        | null;
      cluster_count?: number | null;
      // 20260830000100. Optional in the type for the same reason `mentions` is in
      // `use-comments`: a bundle can be newer than the database it is pointed at
      // during a rollout, and the absence must read as "no preview" rather than
      // throw.
      comment_excerpt?: string | null;
      comment_spoilers?: boolean | null;
      viewer_ranked?: boolean | null;
    }[]
  )
    .filter(
      (row) =>
        KINDS.has(row.kind) &&
        (Boolean(row.actor_username) || ACTORLESS_KINDS.has(row.kind)) &&
        // A social row with nobody left in it says nothing true. The server already
        // drops it; this is the second of two, against a database that predates it.
        (row.kind !== 'watchlist_social' || (row.cluster_count ?? 0) > 0),
    )
    .map((row) => ({
      id: row.id,
      kind: row.kind as NotificationKind,
      createdAt: row.created_at,
      readAt: row.read_at,
      actorId: row.actor_id,
      actorUsername: row.actor_username,
      actorName: row.actor_display_name || row.actor_username,
      actorAvatarUri: avatarUri(row.actor_avatar_path),
      mediaItemId: row.media_item_id,
      mediaTitle: row.media_title,
      mediaKind: row.media_kind,
      seriesTitle: row.series_title,
      subjectType: row.subject_type,
      subjectId: row.subject_id,
      subjectActivityType: row.subject_activity_type ?? null,
      mutual: row.kind === 'friendship' ? row.payload?.mutual === true : null,
      award:
        row.kind === 'award_earned' && row.payload?.award && row.payload?.tier
          ? {
              key: row.payload.award,
              tierKey: row.payload.tier,
              ...awardAnnouncement({
                key: row.payload.award,
                tierKey: row.payload.tier,
                // The payload's own names, as the fallback for a track this bundle
                // does not have. Never drawn when the track is known.
                name: row.payload.award_name ?? null,
                tierLabel: row.payload.tier_label ?? null,
                goalVersion: row.payload.goal_version ?? 2,
              }),
            }
          : null,
      goal:
        row.kind === 'goal_completed' && row.payload?.year && row.payload?.category
          ? {
              year: Number(row.payload.year),
              category: row.payload.category,
              target: Number(row.payload.target ?? 0),
            }
          : null,
      // Trimmed here rather than in the row, because the whitespace is an artefact of
      // how somebody typed and a preview is one line: a comment beginning with a
      // newline would otherwise draw an empty second line under the sentence.
      mentionInReply: row.kind === 'mention' && row.payload?.reply === true,
      importProvider: IMPORT_KINDS.has(row.kind as NotificationKind)
        ? row.payload?.provider === 'imdb'
          ? 'imdb'
          : 'letterboxd'
        : null,
      commentIsReply: row.kind === 'comment' && Boolean(row.payload?.reply_to),
      commentIsFollowUp: row.kind === 'comment' && Boolean(row.payload?.participant),
      commentId:
        (row.kind === 'comment' || row.kind === 'mention') &&
        typeof row.payload?.comment_id === 'string' &&
        row.payload.comment_id.length > 0
          ? row.payload.comment_id
          : null,
      preview: row.comment_excerpt?.replace(/\s+/g, ' ').trim() || null,
      previewHidden: row.comment_spoilers === true,
      viewerRanked: row.viewer_ranked === true,
      cluster:
        row.kind === 'watchlist_social'
          ? {
              count: Number(row.cluster_count ?? 0),
              actors: (row.cluster_actors ?? []).map((a) => ({
                username: a.username,
                name: a.display_name || a.username,
                avatarUri: avatarUri(a.avatar_path),
              })),
            }
          : null,
      opensOn:
        row.kind === 'theatrical_release' &&
        typeof row.payload?.opens_on === 'string' &&
        /^\d{4}-\d{2}-\d{2}$/.test(row.payload.opens_on)
          ? row.payload.opens_on
          : null,
      availableOn:
        row.kind === 'season_premiere' &&
        typeof row.payload?.available_on === 'string' &&
        /^\d{4}-\d{2}-\d{2}$/.test(row.payload.available_on)
          ? row.payload.available_on
          : null,
      seasonNumber:
        row.kind === 'season_premiere' &&
        typeof row.payload?.season_number === 'number' &&
        Number.isInteger(row.payload.season_number) &&
        row.payload.season_number > 0
          ? row.payload.season_number
          : null,
    }));
}

/**
 * The caller's own inbox.
 *
 * `my_notifications` is definer and the reason is the whole design of this surface: a
 * private account requesting to follow another private account fails
 * `can_view_profile`, so an invoker query would return the request with no name
 * attached and the one control that resolves it could not be drawn. The request would
 * be permanently unanswerable, which turns the private setting into a trap. It takes
 * no recipient and cannot be asked about anybody else — the same shape as `my_blocks`.
 *
 * Rows whose actor cannot be named are dropped rather than rendered anonymously —
 * unless the kind is genuinely actorless (`ACTORLESS_KINDS`): the award
 * congratulations has a null actor by construction and survives the filter, with
 * its own render branch on the Bell rather than a blank avatar.
 */
export function useNotifications(viewerId: string) {
  const query = useQuery({
    queryKey: ['notifications', viewerId],
    // Short, because the useful thing about an inbox is that it is current, and this
    // is one round trip against an index on (recipient_id, created_at desc).
    staleTime: 30_000,
    /**
     * The one query in the app that opts out of the global `refetchOnWindowFocus:
     * false`, because it is the one whose whole job is to be current about something
     * somebody else did.
     *
     * It does nothing without `startQueryFocusTracking` (`lib/query.ts`), which is
     * what makes "focus" mean "the app came back to the foreground" rather than a
     * browser event that never fires here.
     */
    refetchOnWindowFocus: true,
    queryFn: readInbox,
  });

  /**
   * The other half of "current": moving between tabs.
   *
   * Foreground is covered above, but the tab navigator keeps every visited tab
   * mounted, so walking from Collection back to Feed creates no new observer and
   * asks the server nothing. This is the boundary that closes it.
   *
   * **Gated on staleness rather than firing every time.** An ungated `refetch()`
   * ignores `staleTime` by design, which would turn a reader flicking between two
   * tabs into a request per tap. Read through a ref so the callback identity does
   * not change with the flag and re-run the effect on its own.
   */
  const { refetch, isStale } = query;
  const stale = useRef(isStale);
  // Mirrored in an effect rather than assigned during render: a ref written while
  // rendering is torn between two passes under concurrent rendering, and the lint rule
  // that says so is right even where this one would have got away with it.
  useEffect(() => {
    stale.current = isStale;
  }, [isStale]);

  useFocusEffect(
    useCallback(() => {
      if (stale.current) void refetch();
    }, [refetch]),
  );

  return query;
}

/**
 * Which comment a notification is about, looked up by the notification's id.
 *
 * For a **push** tap. The push payload carries the notification id but not the comment —
 * `push-sender` sends five fields, deliberately, and widening it would mean the sender and
 * `claim_push_batch` both changing. The inbox row already has the comment id in its
 * payload, so the activity page asks the same cache the bell and the inbox read (one
 * entry, one read: `readInbox`) and finds the row. A row that is not there — older than
 * the inbox's hundred, or no longer showable — answers null, and the page simply opens the
 * activity, which is where every comment push led before this.
 */
export function useNotificationCommentId(viewerId: string, notificationId: string | null) {
  const query = useQuery({
    queryKey: ['notifications', viewerId],
    queryFn: readInbox,
    enabled: Boolean(viewerId && notificationId),
    staleTime: 30_000,
  });
  const row = notificationId
    ? query.data?.find((candidate) => candidate.id === notificationId)
    : undefined;
  /**
   * **A cache fresh enough to be trusted can still predate the push** (Codex review, PR
   * #365): an inbox read seconds before the notification was written is inside
   * `staleTime`, so nothing would fetch and the row could never be found. So a row that is
   * missing from a successful read is asked for once more, per notification, before the
   * page gives up and opens the activity at the top.
   */
  const missing = Boolean(notificationId && query.isSuccess && !row);
  const { refetch } = query;
  const askedAgain = useRef<string | null>(null);
  useEffect(() => {
    if (!missing || !notificationId || askedAgain.current === notificationId) return;
    askedAgain.current = notificationId;
    void refetch();
  }, [missing, notificationId, refetch]);

  return { commentId: row?.commentId ?? null };
}

/**
 * What a `comment` row is, structurally, beyond what its payload says.
 *
 * `add_comment` files one generic row for the activity's owner, `{comment_id}`, whether
 * the comment was a new remark or a reply — the `reply_to` row goes only to a parent's
 * author who is *not* the owner. So the owner of a post who is answered under their own
 * comment was told "commented on your activity", which is the reported thread's last
 * notification described wrongly. The payload cannot say more; the comment can. This
 * reads `parent_id` for the rows' comments and the author of each parent, through the
 * same `comments_read` policy every comment read meets — a comment this reader may no
 * longer see is simply absent, and its row keeps the generic sentence.
 */
export type CommentShape = {
  isReply: boolean;
  /**
   * The author of the comment's stored parent — which is always the **thread's root**:
   * `_add_comment` re-points every reply at `_comment_root(...)`. It is therefore *not*
   * necessarily the person the reply answered (Reply may have been tapped on another
   * reply in that thread), and the copy below never claims it is (Codex review, PR #365).
   */
  rootAuthorId: string | null;
};

export function useCommentShapes(viewerId: string, commentIds: string[]) {
  const ids = [...new Set(commentIds)].sort();
  return useQuery({
    queryKey: ['comment-shapes', viewerId, ids],
    enabled: Boolean(viewerId) && ids.length > 0,
    staleTime: 60_000,
    queryFn: async (): Promise<Map<string, CommentShape>> => {
      const { data, error } = await supabase
        .from('comments')
        .select('id, parent_id')
        .in('id', ids);
      if (error) throw error;
      const rows = (data ?? []) as { id: string; parent_id: string | null }[];
      const parentIds = [
        ...new Set(rows.map((row) => row.parent_id).filter((id): id is string => Boolean(id))),
      ];
      const parents = new Map<string, string>();
      if (parentIds.length > 0) {
        const read = await supabase.from('comments').select('id, author_id').in('id', parentIds);
        if (read.error) throw read.error;
        for (const parent of (read.data ?? []) as { id: string; author_id: string }[]) {
          parents.set(parent.id, parent.author_id);
        }
      }
      const shapes = new Map<string, CommentShape>();
      for (const row of rows) {
        shapes.set(row.id, {
          isReply: row.parent_id !== null,
          rootAuthorId: row.parent_id ? (parents.get(row.parent_id) ?? null) : null,
        });
      }
      return shapes;
    },
  });
}

/**
 * A row with what its comment turned out to be folded in: a generic `comment` row whose
 * comment is stored as a reply *is* a reply, and says so. Only ever moves a row from
 * "commented" towards "replied" when the stored comment proves it; a top-level comment is
 * never called a reply.
 *
 * **Thread-level wording, never "to your comment"**, because the stored parent is the
 * thread's root and not necessarily the comment Reply was tapped on: "replied under your
 * comment" when the thread is the reader's, "replied in a thread on your …" otherwise.
 * Both are true whichever comment in the thread was answered.
 */
export function withCommentShape(
  row: Notification,
  shapes: Map<string, CommentShape> | undefined,
  viewerId: string,
): Notification {
  if (row.kind !== 'comment' || row.commentIsReply || row.commentIsFollowUp || !row.commentId) {
    return row;
  }
  const shape = shapes?.get(row.commentId);
  if (!shape?.isReply) return row;
  return shape.rootAuthorId === viewerId
    ? { ...row, commentUnderMine: true }
    : { ...row, commentInThread: true };
}

/**
 * How many are unanswered.
 *
 * Only follow requests count. A reaction is not a task and a comment is not a task;
 * a request is somebody waiting on the reader, and it is the one thing in this inbox
 * that stays true until they act — which is why Settings' row says "3 waiting" rather
 * than repeating the bell's number.
 */
export function pendingRequestCount(notifications: Notification[] | undefined) {
  return (notifications ?? []).filter((row) => row.kind === 'follow_request').length;
}

/**
 * How much has not been read, which is what the bell carries.
 *
 * It only became a usable number when read state became the reader's to change: while
 * the inbox marked itself read on open, this was zero every time anybody could have
 * looked at it.
 */
export function unreadCount(notifications: Notification[] | undefined) {
  return (notifications ?? []).filter((row) => !row.readAt).length;
}

/** The inbox's three ages. See `sectionFor`. */
export type InboxSection = 'today' | 'week' | 'earlier';

/**
 * Which shelf of the inbox a row belongs on.
 *
 * Three, and vague on purpose — Today, This week, Earlier — because the section is
 * scaffolding for scanning, not a second timestamp: the row already says "2d ago".
 * The boundaries use the same rounding `relativeTime` uses, so a row can never sit
 * under a heading its own label contradicts: "1d ago" (which begins at 23.5 hours)
 * is the first row of This week, and "7d ago" (6.5 days) the first of Earlier.
 *
 * `now` is injectable for the same reason `relativeTime`'s is: a test that reads
 * the clock is a test that rots.
 */
export function sectionFor(createdAt: string, now: number = Date.now()): InboxSection {
  const then = new Date(createdAt).getTime();
  if (!Number.isFinite(then)) return 'earlier';

  const hours = Math.round(Math.max(0, now - then) / 3_600_000);
  if (hours < 24) return 'today';

  const days = Math.round(hours / 24);
  if (days < 7) return 'week';

  return 'earlier';
}

/**
 * What the row says happened, in the second person.
 *
 * One place, because the wording is the only thing distinguishing three follow states
 * that are otherwise the same row — and `follow_request` versus `follow_approved` is
 * exactly the pair that reads backwards if it is written twice.
 *
 * A recommendation says which kind of thing it is — "recommended a movie", "recommended
 * a season" — because the title on the next line is often "Season 2", and the kind is
 * what makes that sentence mean anything before the show's name is read.
 */
export function verbFor(
  kind: NotificationKind,
  mediaKind?: Notification['mediaKind'],
  /**
   * `goal_completed` only. Optional for the same reason `mediaKind` is: most kinds have a
   * sentence that is a constant, and the two that do not take exactly what they need
   * rather than the whole row.
   */
  goal?: Notification['goal'],
  /**
   * `mention` only, and optional for the same reason the two above it are: one kind
   * needs it and thirteen do not. Absent reads as "in a comment", which is the more
   * common of the two and the safer thing to say about a row from a database that
   * predates the flag.
   */
  reply?: boolean,
  /** Import lifecycle rows only: whose import. Absent reads as Letterboxd. */
  importProvider?: 'letterboxd' | 'imdb' | null,
): string {
  const service = importProvider === 'imdb' ? 'IMDb' : 'Letterboxd';
  switch (kind) {
    case 'follow':
      return 'started following you';
    case 'follow_request':
      return 'wants to follow you';
    case 'follow_approved':
      return 'approved your follow request';
    case 'reaction':
      return 'reacted to your activity';
    case 'comment':
      return 'commented on your activity';
    /**
     * "in a comment" and "in a reply" are one sentence apart, and the founder asked for
     * the distinction where the copy already makes it. The `reply` flag is the server's
     * (`comment_mentions`' writer records it), so the two surfaces cannot disagree about
     * which a given row was.
     */
    case 'mention':
      return reply ? 'mentioned you in a reply' : 'mentioned you in a comment';
    /**
     * The tail of "Suraj watched 100 Meters with you", which is what the row draws when
     * it has the title. This is the fallback for a title that has left the catalogue —
     * and, unlike the row, it cannot put the name in the middle of the sentence, so it
     * says "something" where the row says the film.
     */
    case 'watch_tag':
      return 'watched something with you';
    case 'recommendation':
      if (mediaKind === 'season') return 'recommended a season';
      if (mediaKind === 'movie') return 'recommended a movie';
      return 'recommended something';
    /**
     * The spoken shape and the fallback shape. The row itself says "ranked
     * The Martian from your recommendation" with the title inline — the
     * founder's copy — and falls back to this when the event (and with it the
     * title) is gone. Here the title rides after the sentence, as every other
     * label appends its subject.
     */
    case 'recommendation_ranked':
      return 'ranked your recommendation';
    case 'invite_activated':
      return 'joined bingd from your invite';
    /**
     * The same sentence as `invite_activated`, deliberately, because it is the same
     * fact — and this is the row that says it at the moment it becomes true.
     *
     * **Never both for one person** (20260920000100). Since the activation bar became the
     * completed First Five, activation lands minutes after acceptance, and the founder's
     * inbox showed this sentence twice. Activation now files `invite_activated` only for an
     * inviter the acceptance did not already tell, so the server files one of the two.
     * Nothing here hides a second row: a duplicate is fixed where it is written.
     */
    case 'invite_joined':
      return 'joined bingd from your invite';
    /**
     * No emoji here, on purpose. The row draws one; a screen reader would say "party
     * popper" in the middle of the only sentence that tells a new reader who brought
     * them, and the celebration is the part that survives being dropped.
     */
    case 'invite_welcome':
      return 'invited you';
    /**
     * The non-mutual reading, which is the one this shape can say. The mutual case —
     * "You and Abisola are now friends" — does not begin with the actor, so the Bell
     * special-cases it beside the welcome; this is the spoken fallback and the row
     * for an approval that was one-way.
     */
    case 'friendship':
      return 'now follows you';
    /**
     * Second person, and no actor. Every other verb completes a sentence that began
     * with somebody's name; this one is the whole sentence, which is why the row
     * that draws it must not expect a face.
     */
    case 'award_earned':
      return 'You earned a new Award';
    /**
     * Second person and actorless, like the award above it — nobody did this to them.
     *
     * The year and the medium come from the row, because a congratulation that does not
     * say *which* goal is one the reader has to go and look up. The emoji is the founder's
     * copy and is the only one in this file: a goal is the single most deliberate thing
     * anybody does in this app, and it is the one place a 🎉 is not decoration.
     */
    case 'goal_reminder_2027':
      return 'Happy New Year! Set your 2027 movie or TV season goal.';
    case 'goal_completed':
      return goal
        ? `You hit your ${goal.year} ${GOAL_LABEL[goal.category]} goal 🎉`
        : 'You hit your goal 🎉';
    // The same headlines the pushes use (`push-sender/copy.ts`) and the import screen
    // tells the same story in: started, ready, or could not finish.
    case 'import_started':
      return `${service} import started`;
    case 'import_completed':
      return `Your ${service} history is ready`;
    case 'import_failed':
      return `We couldn’t finish your ${service} import`;
    // The fallbacks for a row whose title or people could not be resolved. The rows
    // themselves are drawn by the inbox from `clusterPhrase`, `opensPhrase` and
    // `availablePhrase` below.
    case 'watchlist_social':
      return 'Friends watched something on your Watchlist';
    case 'theatrical_release':
      return 'A film on your Watchlist opens soon';
    case 'watchlist_resurface':
      return 'Something on your Watchlist';
    case 'season_premiere':
      return 'A new season is now available';
  }
}

/**
 * Who is in a social cluster, at most two by name: "Ravi", "Ravi and Eric",
 * "Ravi, Eric and 1 other", "Ravi, Eric and 4 others". The same rule the push uses
 * (`push-sender/copy.ts` `watchersPhrase`), so the lock screen and the row agree.
 */
export function clusterPhrase(cluster: Notification['cluster']): string | null {
  if (!cluster || cluster.count < 1) return null;
  const [first, second] = cluster.actors.map((a) => a.name).filter(Boolean);
  const named = second ? 2 : first ? 1 : 0;
  const total = Math.max(cluster.count, named);
  const others = (n: number) => `${n} ${n === 1 ? 'other' : 'others'}`;
  if (!first) return total === 1 ? '1 friend' : `${total} friends`;
  if (!second || total === 1) return total <= 1 ? first : `${first} and ${others(total - 1)}`;
  if (total === 2) return `${first} and ${second}`;
  return `${first}, ${second} and ${others(total - 2)}`;
}

const SHORT_WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * A `YYYY-MM-DD` as a proactive row prints it: "Fri, May 16" while the day is still ahead
 * of the reader, "May 16" once it is not. Shared by the film's row and the season's
 * (20261031000100) so the two cannot write one date two ways. `today` is the reader's
 * local calendar date; the date itself is read in UTC so no zone can move it a day.
 */
function calendarDay(iso: string | null, today: Date): { ahead: boolean; day: string } | null {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const date = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return null;
  const local = new Date(Date.UTC(today.getFullYear(), today.getMonth(), today.getDate()));
  const day = `${SHORT_MONTHS[date.getUTCMonth()]} ${date.getUTCDate()}`;
  return date.getTime() > local.getTime()
    ? { ahead: true, day: `${SHORT_WEEKDAYS[date.getUTCDay()]}, ${day}` }
    : { ahead: false, day };
}

/**
 * A film row's date line, rendered at read time so a row read a week later still says
 * something true: "Opens Fri, May 16" before the day, "Opened May 16" on or after it.
 * `today` is the reader's local calendar date, injectable so a test does not read the
 * clock. The date is a calendar date and is read in UTC so no zone can move it a day.
 */
export function opensPhrase(opensOn: string | null, today: Date = new Date()): string | null {
  const opens = calendarDay(opensOn, today);
  if (!opens) return null;
  return opens.ahead ? `Opens ${opens.day}` : `Opened ${opens.day}`;
}

/**
 * A season row's date line (20261031000100): "Available in the US from May 16", in the
 * film row's date format. The server only files the row once the day has come in the US,
 * so it reads as a date already reached; a reader whose own calendar is still a day
 * behind gets the weekday, as the film's row would give them.
 */
export function availablePhrase(availableOn: string | null, today: Date = new Date()): string | null {
  const available = calendarDay(availableOn, today);
  return available ? `Available in the US from ${available.day}` : null;
}

/**
 * Which season a premiere row is about: "Severance, Season 3" (20261031000100).
 *
 * Spelled out rather than `compactName`'s "S3", because here the season *is* the news and
 * the payload's number is the season's own. Without a number the season's own title is
 * all there is ("Severance, The Final Chapter"), joined the way `compactName` joins it,
 * including its rule that a title which already contains the show's name stands alone.
 */
export function premiereName(
  row: Pick<Notification, 'mediaTitle' | 'seriesTitle' | 'seasonNumber'>,
): string | null {
  const own = row.mediaTitle?.trim() || null;
  const series = row.seriesTitle?.trim() || null;
  if (row.seasonNumber) {
    const season = `Season ${row.seasonNumber}`;
    return series ? `${series}, ${season}` : season;
  }
  if (!own) return null;
  if (!series || own.toLowerCase().includes(series.toLowerCase())) return own;
  return `${series}, ${own}`;
}

/**
 * The three parts of an inbox row's sentence: what comes before the title, the title
 * itself, and what comes after it.
 *
 * ---------------------------------------------------------------------------
 * WHY THE TITLE IS IN THE SENTENCE (founder, 2026-08-29)
 *
 * The inbox drew three disconnected lines —
 *
 *     bingd. founder commented on your activity
 *     Marty Supreme
 *     Thank you! Someone finally said it!!!
 *
 * — and the reader has to join the first two up themselves. "Your activity" is also the
 * vaguest possible noun for the one thing on the row that says which activity. So the
 * title moves into the clause: *commented on your Marty Supreme watch*.
 *
 * ---------------------------------------------------------------------------
 * WHY THIS IS A FUNCTION AND NOT FOUR MORE BRANCHES IN THE COMPONENT
 *
 * Two surfaces read it: the visible row, which emphasises `subject` and greys the rest,
 * and the accessibility label, which says the whole thing in one string. Those were
 * assembled separately, and the two cases already written that way — the watched-with
 * row and the fulfilment row — each needed a matching special case in the label to stop
 * a screen reader saying the film's name twice. Four more would have been four more
 * chances to get that wrong. One shape, two renderings.
 *
 * ---------------------------------------------------------------------------
 * THE NOUN COMES FROM THE ACTIVITY, NOT FROM THE TITLE
 *
 * "…your Marty Supreme watch" is a claim about what the activity *was*. A comment under
 * a watchlist addition is not a watch, so the noun is read from `subjectActivityType` —
 * the feed event's own type, which `my_notifications` returns since 20260901000100 — and
 * falls back to the neutral "activity" for anything that is not a watch claim, including
 * a bundle pointed at a database without the column.
 *
 * A row with no resolvable title gets `subject: null` and the sentence `verbFor` has
 * always given: the title is gone, and inventing a clause around a name nobody has is
 * how "commented on your  watch" gets shipped.
 */
export type InboxSentence = {
  /** Follows the actor's name. Never null: every sentence has a verb. */
  lead: string;
  /** The emphasised slot, when the title belongs inside the clause. */
  subject: string | null;
  /** After the title. Null where the clause ends on it. */
  tail: string | null;
};

/**
 * The three activity types that are a watch claim, and therefore the ones a comment can
 * be "on your <title> watch".
 *
 * A watchlist addition is deliberately absent: it is a thing somebody means to watch. It
 * takes the neutral noun, which still reads naturally with the title in it — "commented
 * on your Marty Supreme activity" — and does not assert a viewing that never happened.
 */
const WATCH_ACTIVITIES = new Set<string>(['title_ranked', 'title_logged', 'season_completed']);

const activityNoun = (type: string | null): string =>
  type && WATCH_ACTIVITIES.has(type) ? 'watch' : 'activity';

/**
 * How one row reads, given the compact title the caller has already resolved.
 *
 * `subject` is the caller's, not this function's, because the compact-name rules
 * (`lib/titles.ts`: a season says which show it belongs to) live where the title is
 * assembled and a second call here could disagree with the one the row already made.
 */
export function sentenceFor(row: Notification, subject: string | null): InboxSentence {
  const noun = activityNoun(row.subjectActivityType);

  if (subject) {
    switch (row.kind) {
      case 'comment':
        // A reply is about the reader's *comment*, not about their activity, so the
        // preposition changes and the noun does not apply at all. `payload.reply_to` is
        // what distinguishes the two rows `add_comment` writes.
        if (row.commentIsReply) {
          return { lead: 'replied to your comment on', subject, tail: null };
        }
        if (row.commentUnderMine) {
          return { lead: 'replied under your comment on', subject, tail: null };
        }
        if (row.commentInThread) {
          return { lead: 'replied to a comment on your', subject, tail: noun };
        }
        /**
         * The author following up under their own post. It is not "your" anything — the
         * ranking is theirs — and it is not a reply, because they did not tap one. What
         * it is is the post's author joining a conversation this reader is already in, and
         * "their" says whose post it is (2026-11-22: "the" left the reader to work out
         * that the person commenting was the person who posted).
         */
        if (row.commentIsFollowUp) {
          return { lead: 'also commented on their', subject, tail: noun };
        }
        return { lead: 'commented on your', subject, tail: noun };
      case 'reaction':
        return { lead: 'reacted to your', subject, tail: noun };
      case 'mention':
        return {
          lead: row.mentionInReply
            ? 'mentioned you in a reply on'
            : 'mentioned you in a comment on',
          subject,
          tail: null,
        };
      // The two that already read this way, now saying so through the same shape rather
      // than through a branch in the component and a matching branch in the label.
      case 'watch_tag':
        return { lead: 'watched', subject, tail: 'with you' };
      case 'recommendation_ranked':
        return { lead: 'ranked', subject, tail: 'from your recommendation' };
      // 20261028000100. "Ravi, Eric and 4 others watched Dune": the people come first and
      // are drawn by the row from `clusterPhrase`, the way an actor's name is.
      case 'watchlist_social':
        return { lead: 'watched', subject, tail: null };
      // "Dune opens Fri, May 16": the title leads, the date is read now, not when written.
      case 'theatrical_release': {
        const opens = opensPhrase(row.opensOn);
        return {
          lead: '',
          subject,
          tail: opens ? opens.charAt(0).toLowerCase() + opens.slice(1) : 'opens soon',
        };
      }
      // 20261031000100. "Severance, Season 3", with the date on the line under it
      // (`availablePhrase`). The name is the season's own, not the compact one: see
      // `premiereName`.
      case 'season_premiere':
        return { lead: '', subject: premiereName(row) ?? subject, tail: null };
      default:
        break;
    }
  }

  /**
   * A comment row whose title could not be resolved still says which of the four it is.
   * `verbFor` alone said "commented on your activity" for all of them, which called a reply
   * a remark and the post author's follow-up a comment on the reader's own post.
   */
  if (row.kind === 'comment') {
    return {
      lead: row.commentIsReply
        ? 'replied to your comment'
        : row.commentUnderMine
          ? 'replied under your comment'
          : row.commentInThread
          ? 'replied to a comment on your activity'
          : row.commentIsFollowUp
            ? 'also commented on their activity'
            : 'commented on your activity',
      subject: null,
      tail: null,
    };
  }

  // Everything else, and every row whose title could not be resolved: the verb is the
  // whole clause and the title — where there is one — sits on its own line under it.
  return {
    lead: verbFor(row.kind, row.mediaKind, row.goal, row.mentionInReply, row.importProvider),
    subject: null,
    tail: null,
  };
}

/** The sentence as one string, for a screen reader. */
export const spokenSentence = (sentence: InboxSentence): string =>
  [sentence.lead, sentence.subject, sentence.tail].filter(Boolean).join(' ');

/** What the row's relationship control says, and whether pressing it does anything. */
export type RelationshipAction = {
  label: 'Follow' | 'Follow back' | 'Requested' | 'Following';
  /** `Requested` and `Following` are statements of fact, not offers. */
  actionable: boolean;
};

/** The reader's own outgoing edge to a row's actor, as `follow_state_with` reports it. */
export type OutgoingEdge = {
  following?: 'approved' | 'pending' | null;
  blocked?: boolean;
};

/**
 * The two rows that are *about* a relationship, and therefore always state one.
 *
 * Everywhere else in this inbox a follow control is an offer that disappears once it
 * has been taken. On these two it is the point of the row, so it reports the state
 * instead of vanishing — see `relationshipActionFor`.
 */
const INVITE_ROWS = new Set<string>(['invite_welcome', 'invite_joined']);

/**
 * The relationship control for a row, or nothing.
 *
 * **This replaced `canFollowBack`, which could only answer yes or no.** That was right
 * for `follow` and wrong for the two invite rows, and the reason is what those rows
 * are for. `redeem_invite` creates the invitee's follow as part of acceptance, so by
 * the time the welcome is ever drawn the edge already exists — and a boolean gate meant
 * the control was hidden on essentially every welcome ever rendered. The row that
 * exists to introduce two accounts said nothing about whether they were connected.
 *
 * So on `invite_welcome` and `invite_joined` the control always appears and names the
 * truth: **Following**, **Requested**, or an offer to start. The first two are inert —
 * they are statements, and the place to undo a follow is the profile the row already
 * opens, where `FollowControl` has always drawn that state and its confirmation.
 *
 * **`Follow` on a welcome, `Follow back` on a join.** The wording is chosen for the
 * relationship each row is about rather than for what usually exists: on a welcome the
 * invitee has nothing to return, and on a join the inviter is being followed and can.
 * Since `20260912000200` a redeemed personal invite creates both edges, so both rows
 * ordinarily draw **Following** — these two labels are what is left when somebody has
 * since unfollowed and comes back to the row.
 *
 * **`follow` is no longer answered here** (founder, 2026-12-31). "Started following you"
 * keeps a persistent control that reports the reader's outgoing edge — Follow, Following
 * or Requested — rather than an offer that vanishes once taken; see `followerActionFor`.
 * `friendship` keeps the old rule exactly: Follow back only where no edge goes the other
 * way. `follow_request` is excluded because it has Approve and Decline, and a third
 * control that quietly starts a relationship in the opposite direction beside them is one
 * mis-tap from a follow nobody meant. `follow_approved` is excluded because the reader
 * followed *them*.
 *
 * `resolved` is not the same question as "is there an edge". Until `follow_state_with`
 * has answered for this actor, an absent entry means nobody has looked — and drawing
 * `Follow` on that would flash the wrong word on the row most likely to already be
 * Following.
 */
export function relationshipActionFor(
  row: Notification,
  edge: OutgoingEdge | undefined,
  resolved: boolean,
): RelationshipAction | null {
  if (!row.actorId) return null;
  // A block in either direction removes the rows themselves server-side; this is the
  // window before the next refetch, and an offer to follow somebody the reader has
  // blocked is not one of the states this control is allowed to draw.
  if (edge?.blocked) return null;

  if (INVITE_ROWS.has(row.kind)) {
    if (!resolved) return null;
    if (edge?.following === 'approved') return { label: 'Following', actionable: false };
    if (edge?.following === 'pending') return { label: 'Requested', actionable: false };
    return { label: row.kind === 'invite_welcome' ? 'Follow' : 'Follow back', actionable: true };
  }

  // `friendship` (20260827000200): a one-way acceptance is exactly "somebody now follows
  // you", and the edge check hides the control by itself whenever the friendship was
  // mutual. `follow` used to share this branch; it is `followerActionFor`'s now.
  if (row.kind === 'friendship') {
    return edge?.following ? null : { label: 'Follow back', actionable: true };
  }

  return null;
}

/**
 * What the control on a "started following you" row shows.
 *
 * - `follow` — the read answered for this actor and the reader has no outgoing edge: an
 *   offer, pressed once, that runs the shared follow mutation.
 * - `following` / `requested` — the reader's outgoing edge, approved or pending. Statements
 *   rather than offers: pressing them opens the profile the row opens, which is where
 *   unfollowing and withdrawing live behind their confirmation.
 * - `checking` — nobody has looked yet. A reserved slot, never a `Follow` that might be
 *   wrong for a second.
 * - `unloaded` — the read failed and there is no answer for this actor to show. The row
 *   draws no control of its own: one shared notice above the list says so and carries the
 *   single Retry for the batch (2026-12-31 review — a Retry on every row was too much).
 * - `unconfirmed` — the reader pressed Follow and the outcome is not known: the reply was
 *   lost, or a replay did not say which state the edge is in, and no read since has
 *   answered for this actor (`follower-overrides.ts`). Its own Retry reads and never writes,
 *   and no follow can be sent until a read settles it.
 */
export type FollowerAction =
  | 'follow'
  | 'following'
  | 'requested'
  | 'checking'
  | 'unloaded'
  | 'unconfirmed';

/**
 * The control on a `follow` row, or nothing (founder, 2026-12-31).
 *
 * **It used to vanish once the reader followed back**, as `relationshipActionFor` still
 * does for `friendship`. The founder read the bare row as the app having lost track of
 * whether they follow this person, which it had: the incoming notification says nothing
 * about the reader's outgoing edge, and the row stopped saying anything about it either.
 * It now always states that edge.
 *
 * **Absent is never "none".** `follow_state_with` returns one row for every id it is
 * asked about (`unnest` over the argument), so a successful read that included this actor
 * always has an entry for them — with `following: null` when there is no edge. An absent
 * entry therefore means this actor was not part of any read that has answered (the first
 * load, or a newly arrived row while the previous answer is still on screen), and that is
 * `checking`, or `unloaded` once the read has failed.
 *
 * `unconfirmed` comes before any edge: a follow whose outcome is unknown is not answered by
 * an older read that happens to be on screen, whatever it says.
 *
 * Nothing for a row with no actor, no handle to open (the account is gone), the reader
 * themselves, or somebody the reader has blocked — the block removes the row server-side
 * and this is the window before the refetch.
 */
export function followerActionFor(
  row: Notification,
  viewerId: string,
  edge: OutgoingEdge | undefined,
  readFailed: boolean,
  unconfirmed = false,
): FollowerAction | null {
  if (row.kind !== 'follow') return null;
  if (!row.actorId || !row.actorUsername || row.actorId === viewerId) return null;
  if (edge?.blocked) return null;
  if (unconfirmed) return 'unconfirmed';
  if (!edge) return readFailed ? 'unloaded' : 'checking';
  if (edge.following === 'approved') return 'following';
  if (edge.following === 'pending') return 'requested';
  return 'follow';
}

/**
 * Whether this row should offer Rank.
 *
 * Only on `watch_tag`, only where the title still resolves, and only where the reader
 * has not ranked it. Somebody has just said they watched this with you; the useful next
 * act is to place it, and before this the row was a sentence with nothing to do about it.
 *
 * **It leads to the title page, not to the ranking sheet**, and that is the founder's
 * instruction rather than a shortcut. A notification is a claim about something that
 * happened, possibly days ago; dropping the reader straight into a comparison session
 * from a Bell tap is a modal state entered by accident. The title page already has a
 * Rank button, it is where every other ranking in the app begins, and it gives them the
 * poster and the score before they commit to anything.
 *
 * `viewerRanked` is resolved server-side in the read that draws the row, so the control
 * disappears on the next refetch after they rank it. There is nothing to invalidate and
 * no local state that could disagree.
 */
export function canRankFromRow(row: Notification): boolean {
  return row.kind === 'watch_tag' && Boolean(row.mediaItemId) && !row.viewerRanked;
}

export function useMarkNotificationsRead(viewerId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (ids:string[]) => {
      const { error } = await supabase.rpc('read_inbox_rows',{p_ids:ids});
      if (error) throw error;
    },
    // `onSettled` rather than `onSuccess`: a mark-read that commits and loses its reply
    // leaves the badge showing a count the server no longer agrees with, and the reader
    // has no control that would ask again (`lib/write-outcome.ts`). A refusal this app
    // raises on purpose is the one case with nothing to refetch.
    onSettled: (_data, error) => {
      if (!mustReconcile(classifyWrite(error as { code?: string } | null))) return;
      return queryClient.invalidateQueries({ queryKey: ['notifications', viewerId] });
    },
  });
}
