import type { QueryClient } from '@tanstack/react-query';

import { invalidateAwards } from '@/features/awards/invalidate';
import { queryKeys } from '@/lib/query';

/**
 * Everything that stops being true when someone logs or ranks a title.
 *
 * The founder ranked a film and the Feed did not show it. The cause was not a race
 * or a cache time — the ranking path simply never invalidated the feed key. It
 * invalidated the category's rankings, the collection and the title, which is the set
 * that was correct when it was written and has been wrong since the feed started
 * reading `feed_events`, which `_rank_finalize` writes to.
 *
 * The reason it went unnoticed is that each writer kept its own list. Two sheets,
 * two lists, and a surface added later only ever gets added to one of them. So the
 * list lives here now, and both writers call it — a new surface is added in one place
 * or it is broken in both, which is at least a failure that shows up immediately.
 *
 * This is deliberately not `queryClient.clear()` or an unkeyed invalidate. Every key
 * below is one a completed ranking genuinely changes, and the expensive reads that it
 * does not change — the catalogue, search, another person's profile, credits, videos —
 * are left alone.
 */
export function invalidateAfterCollectionChange(
  queryClient: QueryClient,
  userId: string,
  mediaItemId: string,
  // The ranking session reports its category as a bare string from the server, so
  // this takes one too and narrows it here rather than making every caller cast.
  options: { category?: string } = {},
) {
  const invalidate = (queryKey: readonly unknown[]) =>
    void queryClient.invalidateQueries({ queryKey });

  // The ranked list this title landed in. Both are invalidated when the category is
  // not known, because a re-bucket can move a title between them and the caller that
  // knows which one is the one that just finished a session.
  if (
    options.category === 'movies' ||
    options.category === 'tv_seasons' ||
    options.category === 'tv_shows'
  ) {
    invalidate(queryKeys.rankings(userId, options.category));
  } else {
    // All three pools (20261114000100): a whole show is ranked in its own.
    invalidate(queryKeys.rankings(userId, 'movies'));
    invalidate(queryKeys.rankings(userId, 'tv_seasons'));
    invalidate(queryKeys.rankings(userId, 'tv_shows'));
  }

  // Logged/ranked counts, the unranked queue, and — by prefix — the watchlist, whose
  // key is `[...collection(userId), 'watchlist']`. Ranking removes the title from the
  // watchlist server-side (20260815040000), so this is what stops a just-ranked title
  // still reading "In watchlist".
  invalidate(queryKeys.collection(userId));

  // The profile's Movies and TV count the watched collection since 20260917001600, so a
  // log or an unlog moves them as surely as a ranking does.
  invalidate(queryKeys.profileStats(userId));

  // The reader's score for every ranked title, which Search's row badge reads. It was
  // never invalidated here, so a title ranked a moment ago was still "logged but
  // unscored" in Search and drew the dashed Rank badge until the cache aged out
  // (founder QA, 2026-09-21 — Black Panther).
  invalidate(queryKeys.myScores(userId));

  // The backlog and Refine's card, by prefix over both categories (unified design): a title
  // ranked anywhere leaves the backlog, and a ranking can empty it — which is when Refine's
  // card becomes possible — or move titles past others, which is one of Refine's reasons.
  invalidate(['ranking-backlog', userId]);
  invalidate(['refine-availability', userId]);

  // The Feed's poster rails (20261127000100), every viewer's prefix: a rerank or an
  // unrank moves the author's score on a grouped post without changing its id or count,
  // which is all the preview's key holds (Codex, PR 312). Cheap — only rails on screen
  // are mounted, and each refetches one bounded read.
  invalidate(['feed-group-previews']);
  // And the rails' review marks (20261130000800), for the same reason: publishing,
  // editing or unsharing a review keeps every group's id, count and member pairs, which is
  // all that read's key holds (Codex, PR 347).
  invalidate(['feed-group-reviews']);

  // The profile's Watchlist shelf, which is *not* under that prefix — it is a bounded,
  // date-ordered read with a key of its own. Same reason as the line above: the trigger
  // in `20260815040000` takes a title off the watchlist the moment it is logged or
  // ranked, so a shelf still showing it is showing something the server has deleted.
  invalidate(['profile-watchlist', userId]);

  // A log changes the viewer's position, watch state and writing. The catalogue
  // metadata is unchanged and has its own enrichment and refresh paths.
  invalidate([...queryKeys.title(mediaItemId), 'personal', userId]);
  invalidate(queryKeys.logState(userId, mediaItemId));

  /**
   * **The watch history and its count** (20261003000100).
   *
   * Added here rather than beside each new writer, which is the failure this module's
   * own header describes and which the note surfaces above paid for twice: a surface
   * added later gets added to one writer's list or to none. Every act that can change a
   * viewing already comes through here — logging, unlogging, ranking, a rewatch, a date
   * edit — so this is the list that cannot be forgotten.
   *
   * The count is separate from the history for the reason `queryKeys.watchCount`
   * records, and both move together: a rewatch changes the number on the title line and
   * the rows on the screen behind it in one act.
   */
  invalidate(queryKeys.watchHistory(userId, mediaItemId));
  invalidate(queryKeys.watchCount(userId, mediaItemId));

  /**
   * **Search's On Repeat shelf** (§65.2 #03), which counts this reader's watch events: a
   * rewatch can put a title on it, and removing a viewing or a whole log can take one off.
   * Its `staleTime` is five minutes, so without this the shelf kept its old answer for that
   * long after the change (L1j). This reader's shelf only; the catalogue shelves read
   * nothing a collection change moves and are left alone.
   */
  invalidate(queryKeys.searchCategory('on-repeat', userId));

  /**
   * The yearly goal, which from T4 counts watch events rather than one cached date.
   *
   * It was not invalidated here before and did not need to be: `watched_on` moved only
   * through the log sheet, which invalidated the goal itself. A rewatch moves the goal
   * without moving the cache — the new viewing is not the latest date — so the bar would
   * have sat at its old number until something else happened to refetch it.
   *
   * By prefix, because the key carries the year and a backdated viewing can complete a
   * goal in a year that is not the current one.
   */
  invalidate(['goals', userId]);

  // The feed. `_rank_finalize` writes a `feed_events` row, so the activity exists the
  // moment the session ends and only the cache was hiding it. Keyed by prefix because
  // the full key carries a cursor object.
  invalidate(['feed', userId]);

  // Profile → Recent activity, which asks about one actor rather than a follow set.
  invalidate(['actor-activity', userId]);

  /**
   * **The three surfaces that show note text, which nothing has ever invalidated.**
   *
   * Founder physical finding, 2026-08-28: editing a published review left the old text
   * on the title's Reviews tab. The audit found one cause and it is this list — not a
   * write that failed, not a view, not a revision:
   *
   *   · `save_note` stores the new text and returns a new `note_updated_at`; the sheet's
   *     own state proves it landed, and re-opening the log sheet shows the edit.
   *   · `title_reviews` (20260825000100) selects `um.note` **live**, with no snapshot
   *     and no history table, so the server returns the new text the instant it is
   *     asked. `user_media` is keyed `(user_id, media_item_id)`, so there is not even a
   *     second row an edit could be selected out of — a duplicate review is unreachable.
   *   · Nothing asked. `['title-reviews', …]` appeared in exactly one place in the
   *     codebase — the hook that reads it.
   *
   * The global `staleTime` is 60s, which is why the founder could not shake it loose by
   * closing the sheet: the sheet opens *over* the title screen, so nothing unmounts, and
   * a remount inside the minute would not have refetched either. It looked like a write
   * that had not persisted and was a read nobody re-ran.
   *
   * This is the failure the module header describes — a surface added later gets added
   * to one writer's list or to none — reaching a third writer. It is fixed here, where
   * both note writers already come.
   *
   * **`title-reviews` by prefix**, because the full key is
   * `['title-reviews', mediaItemId, sort]` and the tab has two sorts: invalidating only
   * the visible one leaves the stale text waiting behind the other chip.
   *
   * **Only this title.** The key carries the media item, so no other film's Reviews tab
   * is refetched by an edit.
   *
   * A ranking moves this list too, not only a note edit: the row carries the author's
   * *live* score and the reaction count of their latest `title_ranked` event, both of
   * which a completed ranking changes. So it belongs to the whole collection change
   * rather than to a note-only branch.
   */
  invalidate(['title-reviews', mediaItemId]);

  /**
   * **The tab's own number, which is a separate read under a separate key.**
   *
   * Founder physical finding, 2026-09-25: a public review turned private vanished from
   * the Reviews tab, as it should, and the label kept saying `Reviews (1)` through a
   * refresh.
   *
   * The server was never wrong. `title_review_count` and `title_reviews_v2` ask the
   * identical question — `note is not null and note_visibility = 'public'` under
   * `can_view_profile` — and the migration that added the count (20260911000100) says so
   * in its comment. What was wrong is one character of key: the count lives under
   * `['title-review-count', mediaItemId]` and the line above invalidates
   * `['title-reviews', …]`, which is a **different root** and therefore not a prefix of
   * it. React Query matched nothing, and the 60s global `staleTime` did the rest — the
   * sheet opens over the title screen so nothing unmounts, and a refresh inside the
   * minute refetched a number it still considered fresh.
   *
   * This is the third time this module's header has been proved right: a surface added
   * later was added to the hook that reads it and to no writer's list. The list and the
   * number are one question, so they are invalidated together, here, where both note
   * writers already come.
   */
  invalidate(['title-review-count', mediaItemId]);

  /**
   * The author's own profile Reviews shelf, which reads `public_notes` under a key of
   * its own and had the identical defect for the identical reason.
   */
  invalidate(['profile-notes', userId]);

  /**
   * One activity opened from a notification, which hydrates through the same
   * `attachNotes` the feed does and so carries the note text with it.
   *
   * Keyed `['activity-event', viewerId, eventId]`, and the prefix here is the *viewer* —
   * this device's own reader. Stale copies in other people's caches are not reachable
   * from here and do not need to be: their `staleTime` expires and their feed refetches.
   */
  invalidate(['activity-event', userId]);

  // The spoiler set. Watching something is what unmasks other people's spoiler notes
  // about it, so a title logged now must stop being masked now.
  invalidate(['watched', userId]);

  /**
   * **The inbox, because one of its rows is a question about this collection.**
   *
   * A watched-with row offers **Rank** only while the reader has not ranked the title,
   * and `my_notifications` resolves that in the read that draws the row (`viewer_ranked`,
   * 20260830000100). Nothing else here would ever tell it the answer had changed: the
   * inbox's `staleTime` is 30s and its focus refetch is gated on staleness, so tapping
   * Rank, ranking the title and coming straight back left the control still offered —
   * an action pointing at a state the reader has already reached. Independent review 68.
   *
   * By prefix on the reader, which is the whole of that cache. Cheap: it is one round
   * trip against an index on `(recipient_id, created_at desc)`, and only when a
   * collection write has actually happened.
   */
  invalidate(['notifications', userId]);

  /**
   * **Sent to you, because a title you have just ranked is not a recommendation.**
   *
   * `useSentToYou` drops any recommendation whose media item this reader has ranked
   * (see its `withoutRanked`), and nothing here had ever told it to ask again — so
   * ranking a recommended film left it on the tab until the 30-second `staleTime`
   * expired and something refetched, which on a screen the reader is already looking at
   * is "it did not work".
   *
   * By prefix on the reader, which is the whole of that cache.
   */
  invalidate(['sent-to-you', userId]);

  /**
   * **Every community score this reader has cached, not just this title's**
   * (20261119000100, founder spec t168u §4G).
   *
   * The reader's own rating is part of the aggregate, and a score that excludes the
   * rating you just gave reads as broken. Since contributor eligibility, one write can
   * also move every *other* title in the category: a reader's rankings count toward
   * community scores only from their tenth ranking in that category, so the ranking that
   * takes them from nine to ten adds them to every movie (or every season and show) they
   * have ranked, and the removal that takes them from ten to nine takes them out of all
   * of them. A season ranking also moves its parent show's number, which averages each
   * person's seasons. This module cannot cheaply know whether a write crossed the line,
   * so it invalidates the reader's whole community-score cache by prefix: only the
   * queries on screen refetch, and the rest are marked stale for their next mount.
   *
   * The account is in the key because the aggregate is viewer-relative — it excludes
   * accounts blocked in either direction. The test seeds the real hook key shape
   * (`['community-score', userId, mediaItemId]`), because review 10b found this line
   * once invalidating a shape nothing used.
   *
   * The Following score is deliberately **not** invalidated here. It is the mean over
   * other people's rankings, and nothing the reader does to their own collection can
   * move it.
   */
  invalidate(['community-score', userId]);

  /**
   * The other surfaces that average strangers' rankings with the same eligibility rule,
   * for the same reason: Top Rated (`['top-rated', userId, medium]`), group picks
   * (`['group-picks', viewerId, members, medium]`, whose rows carry community_score) and
   * the onboarding starter list (`['onboarding-starter-movies', userId]`). By prefix on
   * the reader.
   */
  invalidate(['top-rated', userId]);
  invalidate(['group-picks', userId]);
  invalidate(['onboarding-starter-movies', userId]);

  /**
   * Taste Match, on every profile this session has looked at, and the People suggestions
   * that are scored by the same function.
   *
   * Both are computed over the *viewer's* rankings as one half of the pair, so ranking
   * anything moves every one of them at once — an 84% that does not move after the
   * reader ranks five more films is a number that looks stuck, and the People list is
   * ordered by exactly that number.
   *
   * Keyed by prefix on the viewer, which is the whole cached set: `['taste-match',
   * viewerId, subjectId]` and `['people-taste-matches', viewerId]`. The *other* half of
   * each pair moving — the subject ranking something — cannot be invalidated from here
   * and does not need to be: `useTasteMatch` holds no `staleTime`, so it refetches the
   * next time the profile is opened.
   *
   * `people-mutuals` is deliberately absent. It is a fact about the follow graph and
   * nothing about ranking a film changes it; `useSocialWrites` invalidates it where it
   * genuinely moves.
   */
  invalidate(['taste-match', userId]);
  invalidate(['people-taste-matches', userId]);

  // Yearly goal progress. Keyed by prefix rather than by `queryKeys.goals(userId,
  // year)`, because the year the user just logged is not necessarily the year on
  // screen: logging a film watched last December has to move *that* year's bar, and
  // this module has no business computing which year that was.
  invalidate(['goals', userId]);

  /**
   * Bingd Awards, which is the exact failure this module was written to prevent
   * happening again — and it happened again anyway, twice.
   *
   * Thirteen of the twenty tracks are functions of the watched collection, so logging a
   * film moves them by construction. Awards arrived after this list existed and was
   * never added to it, so for up to its one-minute `staleTime` the sheet showed the count
   * from before the log — while `use-awards.ts` asserted the opposite in a comment.
   * Review 21 found that; review 21b then found that fixing it *here* had fixed one
   * writer of five. So the key itself is not written out any more:
   * `awards/invalidate.ts` owns it, and the four other writers call the same function.
   */
  invalidateAwards(queryClient, userId);
}

const POOLS = ['movies', 'tv_seasons', 'tv_shows'] as const;

/**
 * What `invalidateAfterCollectionChange` **without** a category covers that the same call
 * **with** `category` does not: the ranked lists of the other pools. Nothing, when
 * `category` is not a pool, because the call then refreshed all three itself.
 *
 * It exists for one hand-over (perf P4, `ranking/open-first.ts`). The Log sheet's refresh
 * after a first log is the category-less call; when the ranking it leads into places, the
 * ranking sheet's own refresh is the call with the placed category, over the same title,
 * after both writes. Those two calls differ only in the ranked-list branch at the top of
 * that function, so this and the placement's refresh together are, key for key, the
 * refresh the Log sheet was holding. `invalidate.test.ts` checks that by recording both
 * sides, so a key added to one branch alone fails there rather than going stale.
 */
export function invalidateRankingsBesides(
  queryClient: QueryClient,
  userId: string,
  category: string | undefined,
) {
  if (!POOLS.some((pool) => pool === category)) return;
  for (const pool of POOLS) {
    if (pool === category) continue;
    void queryClient.invalidateQueries({ queryKey: queryKeys.rankings(userId, pool) });
  }
}

/**
 * Everything that stops being true when a title goes on or off the watchlist.
 *
 * Four surfaces carry a bookmark control — the title page, the Feed, Recommendations and
 * a person's credits — and each kept its own invalidation list, which is precisely the
 * arrangement the module above exists to argue against. All four moved **Queue Dragon**
 * and none of them said so: 24 → 25, and the badge did not move for a minute.
 *
 * The shared part is here. Each caller still adds what only it knows about — the title
 * page also refreshes the title, Recommendations also refreshes its slate — because
 * folding those in would make every bookmark press refetch surfaces it cannot change.
 */
/**
 * Everything a finished Quick Add, Letterboxd or IMDb import can have changed, for whoever is signed in.
 *
 * An import writes a whole history at once on the server, with no client write for any of
 * it to hang an invalidation on, so the screen that sees the job end is what tells the
 * cache. Keyed by prefix rather than by account because the importer does not hold the
 * account id, and every one of these is per-account data the next read re-fetches.
 *
 * Rankings are not here: an import writes none.
 */
export function invalidateAfterImport(queryClient: QueryClient) {
  for (const prefix of [
    'collection',
    'ranking-backlog',
    'profile-stats',
    'profile',
    'profile-watchlist',
    'watched',
    'goals',
    'awards',
    'notifications',
  ]) {
    void queryClient.invalidateQueries({ queryKey: [prefix] });
  }
  // An import adds watches by the hundred, so Search's On Repeat shelf (§65.2 #03) can
  // change for whoever is signed in. By its own prefix: the catalogue shelves beside it
  // under `['search', 'category']` read nothing an import moves (L1j).
  void queryClient.invalidateQueries({ queryKey: ['search', 'category', 'on-repeat'] });
}

export function invalidateAfterWatchlistChange(
  queryClient: QueryClient,
  userId: string,
): Promise<void> {
  /**
   * Returned (B1225 WX2), so a bookmark can hold its next tap until the watchlist it decides
   * from has been read again. A caller that ignores it is unchanged.
   */
  const watchlist = queryClient.invalidateQueries({
    queryKey: [...queryKeys.collection(userId), 'watchlist'],
  });

  /**
   * **The feed and the inbox, because a watchlist write can now delete a post.**
   *
   * Queue Dragon counts the watchlist, and since `20260904000100` a collection-derived
   * award is held only while the collection still supports it — so removing a title can
   * revoke a tier, and the revocation takes that tier's `award_earned` feed event and
   * its congratulations with it. Neither key was here, so the badge went and the post
   * announcing it sat in a cached feed for the rest of the minute, above a notification
   * for an award the reader no longer had.
   *
   * The same two keys are what `invalidateAfterCollectionChange` already invalidates
   * for exactly this reason on the watched side, and `actor-activity` joins them
   * because the profile's Recent activity is the same rows under a different key.
   *
   * **An add moves them too**, and always did: `set_watchlist(true)` writes the
   * reader's durable `watchlist_added` event (20260820000300), and nothing here said
   * so — a bookmark pressed from the Feed did not show up in it. That was a real gap
   * before this tranche and it is closed by the same three lines.
   */
  void queryClient.invalidateQueries({ queryKey: ['feed', userId] });
  void queryClient.invalidateQueries({ queryKey: ['actor-activity', userId] });
  void queryClient.invalidateQueries({ queryKey: ['notifications', userId] });

  /**
   * The profile shelf, which is a *second read of the same table* rather than a second
   * copy of the state (`profile/use-public-profile.ts`).
   *
   * It has its own key because it is bounded and ordered by `created_at` — twelve rows
   * rather than the whole backlog — so it is not a prefix of the collection key above and
   * would not have been invalidated by it. Keyed by prefix here because the full key
   * carries the limit.
   *
   * Only the viewer's own shelf. Saving a title cannot change what is on somebody else's,
   * and invalidating every profile visited this session would refetch a stranger's shelf
   * on every bookmark press.
   */
  void queryClient.invalidateQueries({ queryKey: ['profile-watchlist', userId] });

  /**
   * **The rails and the open View all sheet** (B1225 W, 20261225000100).
   *
   * A removal inside a session's open window now takes the title out of its post, and a
   * re-add inside it puts the title back, without the post moving. A rail is keyed by the
   * post's count and session version, and a remove-then-restore can come back to a key
   * already cached with other members, so the reader's own rails are re-read here rather
   * than trusted to their key. The sheet is mounted only while open and reads with
   * `staleTime: 0`, so this costs one read when it is open and none when it is not.
   */
  void queryClient.invalidateQueries({ queryKey: ['feed-group-previews', userId] });
  void queryClient.invalidateQueries({ queryKey: ['watchlist-group'] });

  /**
   * **This reader's own title pages, and the activity pages they have open** (B1225 WX2).
   * The title page reads its bookmark from `['title', id, 'personal', reader]`, which is not
   * under the collection key, so a removal from the Feed left a reopened title saying
   * "saved". Only this reader's personal reads, never a title row or another account's; an
   * open one is read again. `['activity-event', reader, id]` can be a post this write just
   * corrected or emptied.
   */
  void queryClient.invalidateQueries({
    predicate: (query) =>
      query.queryKey[0] === 'title' &&
      query.queryKey[2] === 'personal' &&
      query.queryKey[3] === userId,
  });
  void queryClient.invalidateQueries({ queryKey: ['activity-event', userId] });
  // Every list's rows (B1225 C): each carries this reader's own bookmark, `viewer_watchlisted`.
  void queryClient.invalidateQueries({ queryKey: ['list-items'] });

  invalidateAwards(queryClient, userId);
  return watchlist;
}
