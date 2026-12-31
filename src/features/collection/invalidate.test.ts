import { QueryClient, QueryObserver } from '@tanstack/react-query';
import { queryKeys } from '@/lib/query';
import { groupPicksKey } from '@/features/recommendations/use-group-picks';
import { topRatedKey } from '@/features/recommendations/use-top-rated';

import {
  invalidateAfterCollectionChange,
  invalidateAfterImport,
  invalidateAfterWatchlistChange,
  invalidateRankingsBesides,
} from './invalidate';

/**
 * The founder ranked a film and the Feed did not show it.
 *
 * The ranking path invalidated the category's rankings, the collection and the title
 * — the set that was correct when it was written, and wrong since the feed started
 * reading `feed_events`, which `_rank_finalize` writes. Nothing invalidated the feed.
 *
 * These tests assert the *set*, because that is what regressed: a surface added later
 * and not added to the list. They also assert what is deliberately left alone, so the
 * fix cannot quietly become "invalidate everything", which would refetch the
 * catalogue and the search cache on every ranking.
 */

const USER = 'user-1';
const OTHER = 'user-2';
const TITLE = 'film-1';

/** Which keys an invalidation actually touched, by seeding one query per key. */
const invalidatedBy = (
  seeds: readonly (readonly unknown[])[],
  run: (client: QueryClient) => void,
) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  for (const key of seeds) client.setQueryData(key, 'seeded');

  const before = new Map(
    seeds.map((key) => [
      JSON.stringify(key),
      client.getQueryState(key)?.isInvalidated ?? false,
    ]),
  );
  run(client);

  const touched = new Set<string>();
  for (const key of seeds) {
    const now = client.getQueryState(key)?.isInvalidated ?? false;
    if (now && !before.get(JSON.stringify(key))) touched.add(JSON.stringify(key));
  }
  return touched;
};

const KEYS = {
  myScores: ['my-scores', USER],
  rankedMovies: ['rankings', USER, 'movies'],
  rankedSeasons: ['rankings', USER, 'tv_seasons'],
  collection: ['collection', USER],
  watchlist: ['collection', USER, 'watchlist'],
  title: ['title', TITLE],
  titlePersonal: ['title', TITLE, 'personal', USER],
  logState: ['log-state', USER, TITLE],
  feed: ['feed', USER, { cursor: undefined }],
  actorActivity: ['actor-activity', USER, 5],
  watched: ['watched', USER],
  // The Bell. A watched-with row offers Rank only while the reader has not ranked the
  // title, and that answer is resolved server-side in the read that draws the row —
  // so ranking it is exactly the event that has to move this key (review 68).
  notifications: ['notifications', USER],
  // Somebody else's inbox, which nothing this reader does can move.
  otherUserNotifications: ['notifications', OTHER],
  // The real hook key, account first. It was seeded here without the account while
  // the hook had gained one, so the assertion below passed against a key nothing uses.
  community: ['community-score', USER, TITLE],
  // Another account's aggregate for the same film, which must be left alone.
  otherUserCommunity: ['community-score', OTHER, TITLE],
  // Other people's rankings, which nothing this reader does can move.
  following: ['following-score', USER, TITLE],
  // The Reviews tab for this title, one key per sort chip — the founder's stale-review
  // bug, 2026-08-28. Both must go: invalidating only the visible one leaves the old text
  // waiting behind the other chip.
  reviewsTop: ['title-reviews', TITLE, 'top'],
  reviewsRecent: ['title-reviews', TITLE, 'recent'],
  // The Reviews **tab label's** number, which is its own read under its own root — and
  // not a prefix of the two above, which is exactly why it went stale (founder,
  // 2026-09-25).
  reviewCount: ['title-review-count', TITLE],
  // The same number for another film, which an edit here cannot touch.
  otherTitleReviewCount: ['title-review-count', 'film-2'],
  // The author's own profile Reviews shelf, which reads public_notes under its own key.
  profileNotes: ['profile-notes', USER],
  // One activity opened from a notification, which hydrates its note the same way.
  activityEvent: ['activity-event', USER, 'event-1'],
  // Another film's Reviews tab, which an edit here cannot touch.
  otherTitleReviews: ['title-reviews', 'film-2', 'top'],
  // Somebody else's profile Reviews shelf.
  otherProfileNotes: ['profile-notes', OTHER],
  goalsThisYear: ['goals', USER, 2026],
  goalsLastYear: ['goals', USER, 2025],
  awards: ['awards', USER],
  // Left alone on purpose.
  search: ['search', 'inception'],
  otherUserGoals: ['goals', OTHER, 2026],
  otherUserAwards: ['awards', OTHER],
  credits: ['credits', TITLE],
  videos: ['videos', TITLE],
  otherTitle: ['title', 'film-2'],
  otherUserFeed: ['feed', OTHER, { cursor: undefined }],
  otherUserCollection: ['collection', OTHER],
  // The Feed's poster rails, keyed by viewer and post: a rerank moves an author's score on
  // a grouped post without changing its id or count (Codex, PR 312).
  groupPreviews: ['feed-group-previews', USER, 'e1#3'],
} as const;

const all = Object.values(KEYS);
const has = (set: Set<string>, key: readonly unknown[]) => set.has(JSON.stringify(key));

describe('after a ranking completes', () => {
  const touched = () =>
    invalidatedBy(all, (client) =>
      invalidateAfterCollectionChange(client, USER, TITLE, { category: 'movies' }),
    );

  /**
   * **Search's score badge** (founder QA, 2026-09-21). A just-ranked Black Panther showed
   * the dashed Rank badge in Search, because the score map it reads was never refreshed
   * after a ranking: the title was logged, so it was not a +, and it was missing from the
   * stale map, so it was not a score.
   */
  it('refreshes the reader’s own scores, which Search draws its row badge from', async () => {
    expect(has(touched(), KEYS.myScores)).toBe(true);
  });

  it('refreshes the Feed — the one that was missing', async () => {
    expect(has(touched(), KEYS.feed)).toBe(true);
  });

  it('refreshes the Feed’s poster rails, whose scores a rerank moves', async () => {
    expect(has(touched(), KEYS.groupPreviews)).toBe(true);
  });

  it('refreshes Profile’s recent activity', async () => {
    expect(has(touched(), KEYS.actorActivity)).toBe(true);
  });

  it('refreshes the Collection and the ranked list it landed in', async () => {
    const set = touched();
    expect(has(set, KEYS.collection)).toBe(true);
    expect(has(set, KEYS.rankedMovies)).toBe(true);
  });

  it('refreshes the Watchlist, which the server just changed underneath it', async () => {
    // `20260815040000` removes a watchlist row once the title is ranked, so a screen
    // still saying "In watchlist" would be the server right and the client wrong.
    expect(has(touched(), KEYS.watchlist)).toBe(true);
  });

  it('refreshes the personal title state without reloading the catalogue', async () => {
    const set = touched();
    expect(has(set, KEYS.title)).toBe(false);
    expect(has(set, KEYS.titlePersonal)).toBe(true);
    expect(has(set, KEYS.logState)).toBe(true);
  });

  it('refreshes the watched set, so spoiler notes about it stop being masked', async () => {
    expect(has(touched(), KEYS.watched)).toBe(true);
  });

  /**
   * The inbox, because one of its rows is a question about this collection.
   *
   * A watched-with notification offers **Rank** only while `viewer_ranked` is false, and
   * that is resolved server-side in the read that draws the row (20260830000100). Nothing
   * else would tell the cache the answer had changed: the inbox holds 30s of staleness
   * and its focus refetch is gated on it, so tapping Rank, ranking the title and coming
   * straight back left the control still offered — an action pointing at a state the
   * reader had already reached. Independent review 68.
   */
  it('refreshes the reader’s inbox, where a Rank action depends on this', async () => {
    expect(has(touched(), KEYS.notifications)).toBe(true);
  });

  it('leaves somebody else’s inbox alone', async () => {
    expect(has(touched(), KEYS.otherUserNotifications)).toBe(false);
  });

  it('refreshes this title’s community score, which now includes the new rating', async () => {
    expect(has(touched(), KEYS.community)).toBe(true);
  });

  /**
   * 20261119000100 (founder spec t168u §4G, §4K-14). A reader counts toward community
   * scores only from their tenth ranking in a category, so the ranking that crosses the
   * line moves every title they have ranked in it — and a season moves its show. A
   * different title's cached score must go stale too, and so must every other surface
   * that averages strangers' rankings with the same rule. Keys are the real hook shapes.
   */
  describe('community scores across the category (contributor eligibility)', () => {
    const OTHER_TITLE = 'film-9';
    const eligibilityKeys = {
      otherTitleCommunity: ['community-score', USER, OTHER_TITLE],
      parentShowCommunity: ['community-score', USER, 'show-1'],
      topRatedMovies: topRatedKey(USER, 'movies'),
      topRatedTv: topRatedKey(USER, 'tv'),
      groupPicks: groupPicksKey(USER, ['user-3', USER], 'movies'),
      starterMovies: ['onboarding-starter-movies', USER],
      // Somebody else's caches, which this reader's write cannot reach.
      otherUserCommunity: ['community-score', OTHER, OTHER_TITLE],
      otherUserTopRated: topRatedKey(OTHER, 'movies'),
      otherUserGroupPicks: groupPicksKey(OTHER, ['user-3', OTHER], 'movies'),
      otherUserStarter: ['onboarding-starter-movies', OTHER],
    } as const;
    const crossing = () =>
      invalidatedBy([...all, ...Object.values(eligibilityKeys)], (client) =>
        invalidateAfterCollectionChange(client, USER, TITLE, { category: 'movies' }),
      );

    it('invalidates the reader’s community score for a different title too', () => {
      const set = crossing();
      expect(has(set, eligibilityKeys.otherTitleCommunity)).toBe(true);
      expect(has(set, eligibilityKeys.parentShowCommunity)).toBe(true);
    });

    it('invalidates Top Rated, group picks and the starter list for the reader', () => {
      const set = crossing();
      expect(has(set, eligibilityKeys.topRatedMovies)).toBe(true);
      expect(has(set, eligibilityKeys.topRatedTv)).toBe(true);
      expect(has(set, eligibilityKeys.groupPicks)).toBe(true);
      expect(has(set, eligibilityKeys.starterMovies)).toBe(true);
    });

    it('leaves another account’s community surfaces alone', () => {
      const set = crossing();
      for (const key of [
        eligibilityKeys.otherUserCommunity,
        eligibilityKeys.otherUserTopRated,
        eligibilityKeys.otherUserGroupPicks,
        eligibilityKeys.otherUserStarter,
      ]) {
        expect(has(set, key)).toBe(false);
      }
    });

    it('does the same after a removal or a rerank with no category', () => {
      const set = invalidatedBy(Object.values(eligibilityKeys), (client) =>
        invalidateAfterCollectionChange(client, USER, TITLE),
      );
      expect(has(set, eligibilityKeys.otherTitleCommunity)).toBe(true);
      expect(has(set, eligibilityKeys.topRatedMovies)).toBe(true);
      expect(has(set, eligibilityKeys.otherUserCommunity)).toBe(false);
    });
  });

  it('refreshes bingd. Awards, which thirteen tracks read the collection for', async () => {
    // The failure this module exists to prevent, repeated: Awards was built after the
    // list and never added to it, so a badge earned by the film just logged did not move
    // until the one-minute staleTime expired — and `use-awards.ts` carried a comment
    // saying the opposite. Independent review 21.
    expect(has(touched(), KEYS.awards)).toBe(true);
  });

  /**
   * **The founder's stale-review bug, as the assertion that would have caught it.**
   *
   * Editing a published review left the old text on the title's Reviews tab. Everything
   * server-side was already right — `save_note` stored the text, `title_reviews` selects
   * `um.note` live, and `user_media`'s primary key makes a duplicate row unreachable —
   * and nothing invalidated the key, so React Query kept serving the slate it had. The
   * global staleTime is 60s and the log sheet opens *over* the title screen, so closing
   * it neither unmounted the query nor expired it: it looked exactly like a write that
   * had not persisted.
   *
   * Both sorts, because the tab has two chips and the stale text would otherwise be
   * waiting behind the one the reader was not on.
   */
  it('refreshes this title’s Reviews tab, on both sorts', async () => {
    const set = touched();
    expect(has(set, KEYS.reviewsTop)).toBe(true);
    expect(has(set, KEYS.reviewsRecent)).toBe(true);
  });

  it('refreshes the author’s own profile Reviews shelf', async () => {
    expect(has(touched(), KEYS.profileNotes)).toBe(true);
  });

  it('refreshes a single activity, which carries the note text too', async () => {
    expect(has(touched(), KEYS.activityEvent)).toBe(true);
  });

  it('leaves another film’s Reviews tab alone', async () => {
    // The key carries the media item, so an edit on one title must not refetch every
    // Reviews tab this session has opened.
    expect(has(touched(), KEYS.otherTitleReviews)).toBe(false);
  });

  it('leaves somebody else’s Reviews shelf alone', async () => {
    expect(has(touched(), KEYS.otherProfileNotes)).toBe(false);
  });

  it('leaves somebody else’s awards alone', async () => {
    expect(has(touched(), KEYS.otherUserAwards)).toBe(false);
  });

  it('leaves the following score alone, which the reader cannot move', async () => {
    // It is the mean over other people's rankings. Nothing this reader does to their
    // own collection changes it, and refetching it here would spend a round trip to be
    // told the same number.
    expect(has(touched(), KEYS.following)).toBe(false);
  });

  it('refreshes goal progress for every year, not just the current one', async () => {
    // A film logged today can carry a watch date from last December, which moves that
    // year's bar and not this one's. The caller does not know which, so both go.
    const set = touched();
    expect(has(set, KEYS.goalsThisYear)).toBe(true);
    expect(has(set, KEYS.goalsLastYear)).toBe(true);
  });

  it('leaves the catalogue, search and other people alone', async () => {
    // The instruction was explicit that this must not be solved by invalidating
    // everything. Search and credits are the expensive reads a ranking cannot change.
    const set = touched();
    for (const key of [
      KEYS.search,
      KEYS.credits,
      KEYS.videos,
      KEYS.otherTitle,
      KEYS.otherUserFeed,
      KEYS.otherUserCollection,
      KEYS.otherUserGoals,
      KEYS.otherUserCommunity,
    ]) {
      expect(has(set, key)).toBe(false);
    }
  });

  it('touches only the category that changed', async () => {
    const set = touched();
    expect(has(set, KEYS.rankedMovies)).toBe(true);
    expect(has(set, KEYS.rankedSeasons)).toBe(false);
  });
});

describe('when the category is not known', () => {
  it('refreshes both ranked lists, since a re-bucket can move a title between them', async () => {
    const set = invalidatedBy(all, (client) =>
      invalidateAfterCollectionChange(client, USER, TITLE),
    );

    expect(has(set, KEYS.rankedMovies)).toBe(true);
    expect(has(set, KEYS.rankedSeasons)).toBe(true);
  });
});

/**
 * The bookmark control, which four screens carry and none of them owned.
 *
 * The title page, the Feed, Recommendations and a person's credits each kept their own
 * invalidation list — the arrangement this whole module exists to argue against — and all
 * four moved **Queue Dragon** without saying so. 24 → 25, and the badge stayed at 24 for a
 * minute. Independent review 21b.
 */
describe('after a watchlist change', () => {
  const touched = () =>
    invalidatedBy(all, (client) => invalidateAfterWatchlistChange(client, USER));

  it('refreshes the watchlist itself', async () => {
    expect(has(touched(), KEYS.watchlist)).toBe(true);
  });

  it('refreshes bingd. Awards, which is what Queue Dragon counts', async () => {
    expect(has(touched(), KEYS.awards)).toBe(true);
  });

  it('leaves the rest of the collection and the ranked lists alone', async () => {
    // A bookmark is not a log. Invalidating the collection here would refetch every
    // logged title and both ranked lists on a single tap, four screens over.
    const set = touched();
    for (const key of [KEYS.collection, KEYS.rankedMovies, KEYS.rankedSeasons, KEYS.watched]) {
      expect(has(set, key)).toBe(false);
    }
  });

  it('leaves another account’s watchlist and awards alone', async () => {
    const set = touched();
    expect(has(set, KEYS.otherUserCollection)).toBe(false);
    expect(has(set, KEYS.otherUserAwards)).toBe(false);
  });

  /**
   * **B1225 W.** A removal inside a session's open window takes the title out of its post,
   * and a re-add inside it puts the title back, without the post moving. A rail is keyed by
   * count and session version, and a remove-then-restore can land on a key already cached
   * with other members, so the reader's own rails and an open View all sheet are re-read.
   * Another account's rails cannot be moved by this reader's bookmark.
   */
  it('refreshes the reader’s own rails and the open View all sheet, and nobody else’s', () => {
    const rails = ['feed-group-previews', USER, ['event-1#2#v1']];
    const otherRails = ['feed-group-previews', OTHER, ['event-1#2#v1']];
    const sheet = ['watchlist-group', 'event-1'];
    const set = invalidatedBy([rails, otherRails, sheet], (client) =>
      invalidateAfterWatchlistChange(client, USER),
    );
    expect(set.has(JSON.stringify(rails))).toBe(true);
    expect(set.has(JSON.stringify(sheet))).toBe(true);
    expect(set.has(JSON.stringify(otherRails))).toBe(false);
  });

  /**
   * **B1225 WX2.** The title page reads its bookmark from `['title', id, 'personal', reader]`,
   * outside the collection key, so a removal from the Feed left a reopened title saying
   * "saved". Every title page of this reader's is read again, and nobody else's; so is any
   * activity page they have open, whose post the write may just have corrected.
   */
  it('refreshes this reader’s own title pages and activity pages, and nobody else’s', () => {
    const mine = ['title', TITLE, 'personal', USER];
    const another = ['title', 'film-2', 'personal', USER];
    const theirs = ['title', TITLE, 'personal', OTHER];
    const titleRow = ['title', TITLE];
    const activity = ['activity-event', USER, 'event-1'];
    const theirActivity = ['activity-event', OTHER, 'event-1'];
    const set = invalidatedBy(
      [mine, another, theirs, titleRow, activity, theirActivity],
      (client) => invalidateAfterWatchlistChange(client, USER),
    );
    expect(set.has(JSON.stringify(mine))).toBe(true);
    expect(set.has(JSON.stringify(another))).toBe(true);
    expect(set.has(JSON.stringify(activity))).toBe(true);
    expect(set.has(JSON.stringify(theirs))).toBe(false);
    expect(set.has(JSON.stringify(titleRow))).toBe(false);
    expect(set.has(JSON.stringify(theirActivity))).toBe(false);
  });

  /**
   * **B1225 WX2.** A bookmark holds its next tap until the watchlist it decides from has been
   * read again, so the reconciliation it awaits settles only once that read has landed.
   */
  it('settles only once the watchlist has been read again', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const key = [...queryKeys.collection(USER), 'watchlist'];
    client.setQueryData(key, []);
    let release: (rows: string[]) => void = () => {};
    let reading = false;
    const observer = new QueryObserver(client, {
      queryKey: key,
      queryFn: () =>
        new Promise<string[]>((resolve) => {
          reading = true;
          release = resolve;
        }),
      staleTime: Infinity,
    });
    const stop = observer.subscribe(() => {});
    let settled = false;
    const done = Promise.resolve(invalidateAfterWatchlistChange(client, USER) as unknown).then(
      () => {
        settled = true;
      },
    );
    for (let tick = 0; tick < 20 && !reading; tick += 1) await Promise.resolve();
    expect(reading).toBe(true);
    await Promise.resolve();
    expect(settled).toBe(false);

    release(['film-1']);
    await done;
    expect(settled).toBe(true);
    expect(client.getQueryData(key)).toEqual(['film-1']);
    stop();
  });

  /**
   * **B1225 C.** A list's rows carry the reader's own bookmark (`viewer_watchlisted`), so a
   * change made on any surface refreshes every list's rows, not only a list it came from.
   */
  it('refreshes every list’s rows, and not the lists themselves', () => {
    const one = queryKeys.listItems('list-1');
    const two = queryKeys.listItems('list-2');
    const list = queryKeys.list('list-1');
    const set = invalidatedBy([one, two, list], (client) =>
      invalidateAfterWatchlistChange(client, USER),
    );
    expect(set.has(JSON.stringify(one))).toBe(true);
    expect(set.has(JSON.stringify(two))).toBe(true);
    expect(set.has(JSON.stringify(list))).toBe(false);
  });
});

describe('the profile counts', () => {
  const stats = ['profile-stats', USER];

  it('are refreshed by a collection change, because Movies counts the watched collection', () => {
    const touched = invalidatedBy([stats], (client) =>
      invalidateAfterCollectionChange(client, USER, TITLE),
    );
    expect(has(touched, stats)).toBe(true);
  });
});

describe('after Quick Add or a file import ends', () => {
  it('refreshes all three queues even when the previous queue was empty', () => {
    const keys = ['movies', 'tv_shows', 'tv_seasons'].map((k) => queryKeys.rankingBacklog(USER, k));
    const set = invalidatedBy(keys, invalidateAfterImport);
    for (const key of keys) expect(has(set, key)).toBe(true);
  });

  const touched = () =>
    invalidatedBy([...all, ['profile-stats', USER] as const], invalidateAfterImport);

  it('refreshes Collection, the profile counts, awards and goals', () => {
    const set = touched();
    expect(has(set, KEYS.collection)).toBe(true);
    expect(has(set, ['profile-stats', USER])).toBe(true);
    expect(has(set, KEYS.awards)).toBe(true);
    expect(has(set, KEYS.goalsThisYear)).toBe(true);
  });

  it('leaves the rankings alone, because an import writes none', () => {
    expect(has(touched(), KEYS.rankedMovies)).toBe(false);
    expect(has(touched(), KEYS.search)).toBe(false);
  });
});

/**
 * **One current score, everywhere, without a restart** (founder release check,
 * 2026-09-21). After a new ranking or a rerank, the title page, Collection and Search —
 * and a list's rows, which read the same score as Search — must all show the same current
 * score. Each consumer's key is built here from the hook that reads it, so a consumer that
 * moves to a key outside `invalidateAfterCollectionChange` fails this rather than showing a
 * stale number. `RankingSheet` calls it on every completed placement, new or rerank.
 *
 * Historical numbers are deliberately NOT on this path: a watch-backed feed post keeps
 * its own frozen `payload.score`, and Watch History reads the same, so a rerank that
 * refreshes these keys still cannot move them (use-feed.test, watch-history.test).
 */
describe('every current-score consumer shares the ranking invalidation', () => {
  const consumers = {
    // app/title/[id].tsx — the `personal` read that carries `ranked` and its position.
    titlePage: queryKeys.title(TITLE).concat(['personal', USER]),
    // useTitleScore — band sizes under the category's rankings key.
    titleScoreBands: [...queryKeys.rankings(USER, 'movies'), 'bands'],
    // Collection — useRankedCollection and useLoggedCollection.
    collectionRanked: queryKeys.rankings(USER, 'movies'),
    collectionLogged: queryKeys.collection(USER),
    // Search and list rows — useMyScores.
    searchAndLists: queryKeys.myScores(USER),
    // The log sheet's own state for the title.
    logState: queryKeys.logState(USER, TITLE),
  } as const;

  it.each([
    ['a new ranking', { category: 'movies' as const }],
    ['a rerank, or a lost reply with no category', {}],
  ])('refreshes all of them after %s', (_label, options) => {
    const seeds = Object.values(consumers);
    const touched = invalidatedBy(seeds, (client) =>
      invalidateAfterCollectionChange(client, USER, TITLE, options),
    );
    for (const [name, key] of Object.entries(consumers)) {
      expect({ name, refreshed: touched.has(JSON.stringify(key)) }).toEqual({
        name,
        refreshed: true,
      });
    }
  });
});

/**
 * **The Reviews tab's number and its rows are one question** (founder, physical QA,
 * 2026-09-25).
 *
 * A public review turned private left the tab reading `Reviews (1)` with nothing behind
 * it, through a refresh. Not a server fault — `title_review_count` and
 * `title_reviews_v2` share a predicate by construction (20260911000100) — and not a write
 * that failed. The count's key root is `title-review-count` and the list's is
 * `title-reviews`, so invalidating the list matched the count not at all, and the 60s
 * global `staleTime` kept the old digit for the whole minute.
 *
 * These assert the pairing rather than the number, because the number is the server's to
 * decide and the pairing is the only part a client can get wrong.
 */
describe('the Reviews tab number', () => {
  const touched = () =>
    invalidatedBy(all, (client) => invalidateAfterCollectionChange(client, USER, TITLE));

  it('is refreshed whenever the review list is', async () => {
    const set = touched();
    // Both, or neither — a count that survives its own list is the bug.
    expect(has(set, KEYS.reviewsTop)).toBe(true);
    expect(has(set, KEYS.reviewCount)).toBe(true);
  });

  it('is left alone for every other title', async () => {
    expect(has(touched(), KEYS.otherTitleReviewCount)).toBe(false);
  });

  it('is refreshed after a ranking too, not only after a note edit', async () => {
    // Both note writers and the ranking come through this one function; a ranking can
    // change whose review is visible to whom, so the number moves with it.
    const set = invalidatedBy(all, (client) =>
      invalidateAfterCollectionChange(client, USER, TITLE, { category: 'movies' }),
    );
    expect(has(set, KEYS.reviewCount)).toBe(true);
  });
});

/**
 * **The placement supersedes the post-log refresh, key for key** (perf P4, 2026-11-25).
 *
 * When a first log leads into a ranking that places, the Log sheet's held refresh — the
 * category-less call — is not run. What runs instead is the ranking sheet's refresh for
 * the placed category plus `invalidateRankingsBesides`. These tests record every filter
 * both sides hand the client, including the awards helper's, so the proof does not depend
 * on which keys a test happened to seed: a key added to only one branch of the helper
 * fails here instead of going stale behind a ranking.
 */
describe('what a placement leaves for the post-log refresh', () => {
  const recorded = (run: (client: QueryClient) => void) => {
    const client = new QueryClient();
    const spy = jest.spyOn(client, 'invalidateQueries');
    run(client);
    return new Set(spy.mock.calls.map(([filters]) => JSON.stringify(filters?.queryKey)));
  };
  const heldRefresh = recorded((client) =>
    invalidateAfterCollectionChange(client, USER, TITLE),
  );

  for (const category of ['movies', 'tv_seasons', 'tv_shows']) {
    it(`is nothing but the other pools after a placement in ${category}`, () => {
      const placement = recorded((client) =>
        invalidateAfterCollectionChange(client, USER, TITLE, { category }),
      );
      const remainder = recorded((client) => invalidateRankingsBesides(client, USER, category));

      expect(new Set([...placement, ...remainder])).toEqual(heldRefresh);
      // Narrow: two ranked lists, and none of them the one the placement refreshed.
      expect([...remainder].sort()).toEqual(
        ['movies', 'tv_seasons', 'tv_shows']
          .filter((pool) => pool !== category)
          .map((pool) => JSON.stringify(queryKeys.rankings(USER, pool)))
          .sort(),
      );
      // And the held refresh covers nothing the two together miss.
      for (const key of heldRefresh)
        expect(placement.has(key) || remainder.has(key)).toBe(true);
    });
  }

  it('is nothing at all when the placement named no pool, which refreshed all three', () => {
    for (const category of [undefined, 'something_new']) {
      const placement = recorded((client) =>
        invalidateAfterCollectionChange(client, USER, TITLE, { category }),
      );
      expect(placement).toEqual(heldRefresh);
      expect(recorded((client) => invalidateRankingsBesides(client, USER, category)).size).toBe(
        0,
      );
    }
  });

  it('includes every surface the post-log refresh is for', () => {
    // The list the P4 review asked about by name. Watch history, log-state, the Feed, Search
    // badges (my-scores), the Watchlist (by the collection prefix), the title page,
    // sent-to-you and the inbox.
    for (const key of [
      queryKeys.collection(USER),
      queryKeys.myScores(USER),
      [...queryKeys.title(TITLE), 'personal', USER],
      queryKeys.logState(USER, TITLE),
      queryKeys.watchHistory(USER, TITLE),
      queryKeys.watchCount(USER, TITLE),
      ['feed', USER],
      ['actor-activity', USER],
      ['notifications', USER],
      ['sent-to-you', USER],
      ['profile-watchlist', USER],
      ['goals', USER],
    ]) {
      expect(heldRefresh.has(JSON.stringify(key))).toBe(true);
    }
  });
});
