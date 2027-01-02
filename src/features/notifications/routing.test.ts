import {
  hintFor,
  hrefFor,
  hrefForPush,
  pushDestination,
  ROUTED_KINDS,
  targetChainFor,
  targetFor,
  type NotificationTarget,
} from './routing';
import type { Notification, NotificationKind } from './use-notifications';

/**
 * Where a notification leads, and where it leads once the thing it pointed at is gone.
 *
 * The second half is the point. A notification is a record of something that already
 * happened, so by the time anybody taps it the comment may be deleted, the account
 * blocked, the ranking unlogged, the title gone from the catalogue. Every kind is
 * asserted twice — once whole, once with its subject removed — because a routing table
 * that is only tested against live data is tested against the case that never breaks.
 */

/**
 * A complete row, which every test then takes something away from.
 *
 * Built whole rather than per test so that a "gone" case differs from the live one in
 * exactly one field, and the difference is visible in the test that makes it.
 */
const row = (over: Partial<Notification> & { kind: NotificationKind }): Notification => ({
  id: 'n1',
  createdAt: '2026-08-19T00:00:00Z',
  readAt: null,
  actorId: 'actor-1',
  actorUsername: 'suraj',
  actorName: 'Suraj',
  actorAvatarUri: null,
  mediaItemId: 'media-1',
  mediaTitle: 'Inception',
  mediaKind: 'movie',
  seriesTitle: null,
  subjectType: 'feed_event',
  subjectId: 'event-1',
  mutual: null,
  award: null,
  goal: null,
  mentionInReply: false,
  preview: null,
  previewHidden: false,
  viewerRanked: false,
  subjectActivityType: null,
  commentIsReply: false,
  commentIsFollowUp: false,
  cluster: null,
  opensOn: null,
  availableOn: null,
  seasonNumber: null,
  ...over,
});

describe('the routing matrix', () => {
  /**
   * The founder's table, asserted as a table.
   *
   * A `switch` returning the wrong branch for one kind is invisible in a test that
   * checks three of them, and this list is the artefact a reviewer reads.
   */
  const expected: Record<NotificationKind, NotificationTarget> = {
    follow_request: { kind: 'profile', username: 'suraj' },
    follow: { kind: 'profile', username: 'suraj' },
    follow_approved: { kind: 'profile', username: 'suraj' },
    // The accepter's record of a person (20260827000200): the person is the target.
    friendship: { kind: 'profile', username: 'suraj' },
    /**
     * **Changed 2026-08-26, and it is the founder's correction rather than a drift.**
     *
     * Both used to be `{ kind: 'title' }`, and this file argued for it: the title is
     * the nearest surviving parent of an activity. What that reasoning missed is that
     * the title page renders no comments, so a reader told "Ada commented on your
     * activity" arrived where the remark is invisible — reported by a friend as the app
     * freezing, which is what a screen that cannot contain what you came for looks like.
     *
     * The title is still the *second* link (asserted below), because the two ways this
     * goes stale are different: a deleted event leaves the title, and a title that left
     * the catalogue leaves the event.
     */
    comment: { kind: 'activity', eventId: 'event-1' },
    /**
     * The same chain as a comment (20260830000100), and deliberately not a special case:
     * a mention is one remark in one conversation, and `subject_id` is that conversation.
     * What makes it worth its own line here is that a mention usually lands on somebody
     * *else's* activity, so a resolver that started from `mediaItemId` — as an earlier
     * version of the comment chain did — would send exactly these rows nowhere.
     */
    mention: { kind: 'activity', eventId: 'event-1' },
    reaction: { kind: 'activity', eventId: 'event-1' },
    /**
     * The founder's explicit requirement (20260827000600): "Suraj ranked The Martian
     * from your recommendation" opens Suraj's exact ranking post — not his profile,
     * not the title page, not the top of the Feed. `subject_id` is that post's id,
     * written by `_rank_finalize` in the ranking's own transaction.
     */
    recommendation_ranked: { kind: 'activity', eventId: 'event-1' },
    watch_tag: { kind: 'title', mediaItemId: 'media-1' },
    recommendation: { kind: 'title', mediaItemId: 'media-1' },
    invite_activated: { kind: 'profile', username: 'suraj' },
    // The account that just joined (20260831000100). Same destination as
    // `invite_activated` and for the same reason: both rows are about that person.
    invite_joined: { kind: 'profile', username: 'suraj' },
    invite_welcome: { kind: 'profile', username: 'suraj' },
    award_earned: { kind: 'awards' },
    // The earner's own profile, where GoalsSection sits — not the feed post the same
    // crossing produced, and not the Awards sheet.
    goal_completed: { kind: 'goals' },
    goal_reminder_2027: { kind: 'goals', goalYear: '2027' },
    // The fixture row's subject is a feed event, not a job, so these resolve to the importer
    // itself. The job-bearing case is asserted on its own below.
    import_started: { kind: 'import', jobId: null },
    import_completed: { kind: 'import', jobId: null },
    import_failed: { kind: 'import', jobId: null },
    // The proactive kinds (20261028000100) open the title the reader saved, never one
    // friend's post: a cluster names several people.
    watchlist_social: { kind: 'title', mediaItemId: 'media-1' },
    theatrical_release: { kind: 'title', mediaItemId: 'media-1' },
    watchlist_resurface: { kind: 'title', mediaItemId: 'media-1' },
    // 20261031000100: the new season's own page. Asserted with a season below.
    season_premiere: { kind: 'title', mediaItemId: 'media-1' },
  };

  for (const kind of ROUTED_KINDS) {
    it(`routes ${kind} to its exact destination`, () => {
      expect(targetFor(row({ kind }))).toEqual(expected[kind]);
    });
  }

  it('covers every kind in the union, so a new one cannot be added unrouted', () => {
    expect(ROUTED_KINDS).toHaveLength(Object.keys(expected).length);
    expect([...ROUTED_KINDS].sort()).toEqual(Object.keys(expected).sort());
  });

  it('never returns an empty chain, whatever the row is missing', () => {
    for (const kind of ROUTED_KINDS) {
      const stripped = row({
        kind,
        actorUsername: null,
        actorId: null,
        mediaItemId: null,
        mediaTitle: null,
        mediaKind: null,
      });
      expect(targetChainFor(stripped).length).toBeGreaterThan(0);
      expect(targetFor(stripped)).toBeDefined();
    }
  });
});

describe('a Letterboxd import', () => {
  const importRow = (kind: NotificationKind, jobId: string | null = 'job-7') =>
    row({
      kind,
      actorId: null,
      actorUsername: null,
      actorName: null,
      mediaItemId: null,
      mediaTitle: null,
      mediaKind: null,
      subjectType: jobId ? 'import_job' : null,
      subjectId: jobId,
    });

  it.each(['import_started', 'import_completed', 'import_failed'] as const)(
    'opens %s on its own job, which the import screen reads from the route',
    (kind) => {
      const target = targetFor(importRow(kind));
      expect(target).toEqual({ kind: 'import', jobId: 'job-7' });
      expect(hrefFor(target)).toEqual({ pathname: '/settings/import', params: { job: 'job-7' } });
      expect(hintFor(importRow(kind))).toBe('Opens your Letterboxd import');
    },
  );

  it('falls back to the importer rather than nowhere when the row has lost its job', () => {
    const target = targetFor(importRow('import_completed', null));
    expect(hrefFor(target)).toEqual({ pathname: '/settings/import' });
  });
});

/**
 * A season premiere (20261031000100) is about the season, not the show: `mediaItemId` is
 * the season's own media item, from the inbox row and from the push alike, and the
 * destination recorded for the open is still `title`.
 */
describe('a season premiere', () => {
  const premiere = row({
    kind: 'season_premiere',
    actorId: null,
    actorUsername: null,
    actorName: null,
    mediaItemId: 'season-3',
    mediaTitle: 'Season 3',
    mediaKind: 'season',
    seriesTitle: 'Severance',
    subjectType: 'media_item',
    subjectId: 'season-3',
    availableOn: '2031-05-16',
    seasonNumber: 3,
  });

  it('opens that exact season, from the inbox and from a push', () => {
    expect(targetFor(premiere)).toEqual({ kind: 'title', mediaItemId: 'season-3' });
    expect(hrefFor(targetFor(premiere))).toBe('/title/season-3');
    expect(pushDestination({ kind: 'season_premiere', mediaItemId: 'season-3' })).toEqual({
      href: '/title/season-3',
      destination: 'title',
    });
  });

  it('stops safely when the season has left the catalogue', () => {
    expect(targetFor({ ...premiere, mediaItemId: null }).kind).toBe('unavailable');
    expect(pushDestination({ kind: 'season_premiere' }).destination).toBe('inbox');
  });
});

describe('a target that is gone', () => {
  /**
   * `my_notifications` drops a row whose actor is suspended or deleted outright, so a
   * null username reaching the client is the unusual case rather than the ordinary
   * one. It is still routed rather than crashed on — the resolver's contract is that
   * the last link always survives, and a contract with an exception is not one.
   */
  it.each(['follow', 'follow_request', 'follow_approved', 'invite_activated'] as const)(
    'sends %s to a safe stop when the account is no longer there',
    (kind) => {
      const target = targetFor(row({ kind, actorUsername: null, actorId: null }));
      expect(target.kind).toBe('unavailable');
      expect(hrefFor(target)).toBeNull();
    },
  );

  /**
   * A deleted comment, an unlogged ranking, a removed feed event. All three arrive the
   * same way: `my_notifications` resolves the title through a join that requires the
   * event to still exist *and* still belong to this reader, so `mediaItemId` is the
   * field that goes null.
   *
   * **The subject has to go with it**, and that is the part worth stating. Since the
   * chain leads with the activity, a row whose title is gone but whose `subject_id` is
   * still set resolves to the conversation — correctly, and asserted below. This case is
   * the one where the notification points at nothing at all.
   */
  it.each(['comment', 'mention', 'reaction', 'recommendation_ranked'] as const)(
    'sends %s to a safe stop when the activity is gone',
    (kind) => {
      const target = targetFor(
        row({ kind, mediaItemId: null, subjectType: null, subjectId: null }),
      );
      expect(target.kind).toBe('unavailable');
    },
  );

  /**
   * The chain doing its job, in the case it was extended for.
   *
   * A title can leave the catalogue while the activity is still there, and the
   * conversation on it is still readable — so this must not degrade to "unavailable"
   * merely because the *other* link is gone.
   */
  it.each(['comment', 'mention', 'reaction', 'recommendation_ranked'] as const)(
    'still opens the conversation for %s when only the title has gone',
    (kind) => {
      expect(targetFor(row({ kind, mediaItemId: null }))).toEqual({
        kind: 'activity',
        eventId: 'event-1',
      });
    },
  );

  /**
   * And the other way round: the event deleted, the title still in the catalogue.
   *
   * This is the case the title link was originally the whole answer to, and keeping it
   * as the second link is what stops the new destination being a regression for it.
   */
  it.each(['comment', 'reaction', 'recommendation_ranked'] as const)(
    'falls %s back to the title when the activity itself is gone',
    (kind) => {
      expect(targetFor(row({ kind, subjectType: null, subjectId: null }))).toEqual({
        kind: 'title',
        mediaItemId: 'media-1',
      });
    },
  );

  it('routes a reply whose recipient is not the activity owner', () => {
    /**
     * The case that would have been silently broken by resolving the conversation from
     * `mediaItemId` instead of from `subject_id`.
     *
     * `my_notifications` resolves the title through `fe.actor_id = auth.uid()` — the
     * reader's *own* activity. A reply notification's recipient is another commenter, so
     * that join yields null for them and the title link is empty. `subject_id` has no
     * such restriction, which is why the chain reads it.
     */
    expect(targetFor(row({ kind: 'comment', mediaItemId: null, mediaTitle: null }))).toEqual({
      kind: 'activity',
      eventId: 'event-1',
    });
  });

  it('does not fall back to the actor for a comment, which would leak nothing but help nobody', () => {
    // The parent of a comment is the activity, not the person who wrote it. Sending a
    // reader to a stranger's profile because their comment was deleted is a non
    // sequitur, and the founder's fallback order says activity, then title, then here.
    const target = targetFor(row({ kind: 'comment', mediaItemId: null }));
    expect(target.kind).not.toBe('profile');
  });

  it('falls a recommendation back to whoever sent it', () => {
    // Unlike a comment, the person *is* a useful parent here: the notification's whole
    // content is "this person thinks you should watch this".
    const target = targetFor(row({ kind: 'recommendation', mediaItemId: null }));
    expect(target).toEqual({ kind: 'profile', username: 'suraj' });
  });

  it('stops a recommendation safely when both the title and the sender are gone', () => {
    const target = targetFor(
      row({ kind: 'recommendation', mediaItemId: null, actorUsername: null }),
    );
    expect(target.kind).toBe('unavailable');
  });

  it('sends a watch tag to a safe stop when the title is gone', () => {
    expect(targetFor(row({ kind: 'watch_tag', mediaItemId: null })).kind).toBe('unavailable');
  });

  /**
   * The Awards sheet is computed from the reader's own collection and cannot 404, so
   * an award notification has no stale case to fall back from — including a stale one
   * for a tier that has since been recomputed away.
   */
  it('keeps an award pointing at the sheet even with everything else stripped', () => {
    const target = targetFor(
      row({ kind: 'award_earned', actorUsername: null, actorId: null, mediaItemId: null }),
    );
    expect(target).toEqual({ kind: 'awards' });
  });

  /**
   * **The award notification opens the award, not the shelf it is on** (2026-09-06).
   *
   * The identity was already in the row — `_maybe_award_unlocks` has written `award` and
   * `tier` into `notifications.payload` since 20260828000100, and `my_notifications`
   * surfaces both — so this needed no schema change and no new payload field. What it
   * needs is the fallback below, because rows written before the celebration existed
   * carry the same payload but reach an older resolver's expectations.
   */
  describe('an award notification with the tier it is about', () => {
    const earned = (award: { key: string; tierKey: string } | null) =>
      targetFor(row({ kind: 'award_earned', award } as Parameters<typeof targetFor>[0]));

    it('opens the celebration for that exact award', () => {
      expect(earned({ key: 'lol-mode', tierKey: 'giggle' })).toEqual({
        kind: 'award-celebration',
        awardKey: 'lol-mode',
        tierKey: 'giggle',
      });
    });

    it('falls back to the sheet when the row names no award', () => {
      // Where every award notification led before the celebration existed, which makes
      // this a degradation to the previous behaviour rather than to nothing.
      expect(earned(null)).toEqual({ kind: 'awards' });
    });

    it('falls back when the row names an award but no tier', () => {
      // Half an identity is not an identity: the celebration is keyed on the pair.
      expect(earned({ key: 'lol-mode', tierKey: '' })).toEqual({ kind: 'awards' });
    });

    it('leads to the celebration route with the pair on it', () => {
      expect(
        hrefFor({ kind: 'award-celebration', awardKey: 'lol-mode', tierKey: 'giggle' }),
      ).toEqual({
        pathname: '/awards/celebrate',
        params: { awards: 'lol-mode:giggle' },
      });
    });

    it('promises the award rather than the shelf', () => {
      expect(
        hintFor(
          row({
            kind: 'award_earned',
            award: { key: 'lol-mode', tierKey: 'giggle' },
          } as Parameters<typeof hintFor>[0]),
        ),
      ).toBe('Opens the award you earned');
    });
  });

  /**
   * Independent review 23's Major, pinned as the deliberate behaviour it is.
   *
   * The resolver does not consult `can_view_profile`, so an actor who went private
   * after the notification was written is still routed to. `20260819000100` built the
   * destination for exactly that: an identity-only profile with a Follow control.
   *
   * Gating this on viewability would make a private account's follow request
   * unreachable — the one thing this inbox may not do, and the reason
   * `my_notifications` is definer in the first place.
   */
  it('still routes to an actor who is no longer viewable, which is the private case working', () => {
    // Nothing in the row changes when an account goes private: the username is still
    // there, because `my_notifications` drops only suspended and deleted actors.
    for (const kind of ['follow_request', 'follow', 'follow_approved'] as const) {
      expect(targetFor(row({ kind }))).toEqual({ kind: 'profile', username: 'suraj' });
    }
  });

  it('says why, so the screen can tell the reader rather than absorbing the tap', () => {
    const target = targetFor(
      row({ kind: 'comment', mediaItemId: null, subjectType: null, subjectId: null }),
    );
    expect(target.kind === 'unavailable' && target.reason.length).toBeGreaterThan(0);
  });
});

describe('the href', () => {
  it('addresses a profile by handle and a title by id', () => {
    expect(hrefFor({ kind: 'profile', username: 'suraj' })).toBe('/u/suraj');
    expect(hrefFor({ kind: 'title', mediaItemId: 'abc' })).toBe('/title/abc');
    expect(hrefFor({ kind: 'activity', eventId: 'e1' })).toBe('/activity/e1');
  });

  it('opens the awards sheet by parameter, because it is not a route', () => {
    expect(hrefFor({ kind: 'awards' })).toEqual({
      pathname: '/profile',
      params: { awards: '1' },
    });
  });

  it('is null exactly when the target is unavailable', () => {
    expect(hrefFor({ kind: 'unavailable', reason: 'gone' })).toBeNull();
  });
});

describe('what the row promises before it is tapped', () => {
  /**
   * The hint is derived from the same chain the tap uses. What it replaced was a
   * ternary on `kind === 'recommendation'`, which announced "opens their profile" over
   * a comment row that opens a title, and announced it over a dead row too.
   */
  it('matches where the tap will actually go', () => {
    expect(hintFor(row({ kind: 'comment' }))).toBe('Opens the conversation');
    expect(hintFor(row({ kind: 'follow' }))).toBe('Opens their profile');
    expect(hintFor(row({ kind: 'award_earned' }))).toBe('Opens your awards');
  });

  it('does not promise a destination that is gone', () => {
    expect(
      hintFor(row({ kind: 'comment', mediaItemId: null, subjectType: null, subjectId: null })),
    ).toBe('No longer available');
    expect(hintFor(row({ kind: 'follow', actorUsername: null }))).toBe('No longer available');
  });
});

/**
 * What a tapped push records as its destination (2026-10-28): the kind of screen, from
 * the same resolution that produced the href, and never a path. The server refuses
 * anything outside this vocabulary.
 */
describe('push destinations', () => {
  const VOCABULARY = ['profile', 'title', 'activity', 'awards', 'award-celebration', 'goals', 'import', 'inbox'];

  it('names the screen kind, and agrees with the href it travels with', () => {
    const title = pushDestination({ kind: 'watchlist_social', mediaItemId: 'm1' });
    expect(title).toEqual({ href: '/title/m1', destination: 'title' });
    expect(hrefForPush({ kind: 'watchlist_social', mediaItemId: 'm1' })).toBe('/title/m1');

    expect(pushDestination({ kind: 'follow', actorUsername: 'ada' }).destination).toBe('profile');
    expect(pushDestination({ kind: 'comment', feedEventId: 'e1' }).destination).toBe('activity');
  });

  it('falls back to the inbox, never to text, for anything it cannot resolve', () => {
    for (const payload of [null, {}, { kind: 'nonsense' }, { kind: 'watchlist_social' }]) {
      expect(pushDestination(payload)).toEqual({
        href: '/settings/notifications',
        destination: 'inbox',
      });
    }
  });

  it('only ever produces a word from the closed vocabulary', () => {
    for (const kind of ROUTED_KINDS) {
      const { destination } = pushDestination({
        kind,
        actorUsername: 'ada',
        mediaItemId: 'm1',
        feedEventId: 'e1',
        importJobId: 'j1',
        awardKey: 'queue-dragon',
        awardTier: 'seedling',
      });
      expect(VOCABULARY).toContain(destination);
    }
  });
});

it('routes a New Year inbox row and push straight to the 2027 goal editor', () => {
  const kind = 'goal_reminder_2027';
  const link = { pathname: '/profile', params: { goalYear: '2027' } };
  expect(hrefFor(targetFor(row({ kind, actorUsername: null, actorId: null })))).toEqual(link);
  expect(hrefForPush({ kind })).toEqual(link);
  expect(hrefForPush({ kind: 'goal_completed' })).toEqual({ pathname: '/profile' });
});
