import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import { createTestDb } from './harness.mjs';

/**
 * Reporting, suspension, and the guard that makes suspension mean something.
 *
 * The last two suites matter most. A suspended account that is merely hidden
 * still ranks, follows and tags into a void, and everything it did appears at
 * once the moment the suspension lifts — so the tests here check that writes are
 * actually refused, and that every write RPC invokes the guard rather than
 * merely coexisting with it.
 */

let t;
let reporter;
let offender;
let bystander;

let seq = 60000;

before(async () => {
  t = await createTestDb();
  reporter = await t.createUser({ username: 'reporter' });
  offender = await t.createUser({ username: 'offender' });
  bystander = await t.createUser({ username: 'bystander' });
  await t.actAs(reporter);
});

after(async () => {
  await t?.close();
});

const rpc = async (query, params) => (await t.sql(query, params)).rows[0].r;

describe('filing a report', () => {
  it('records one, resolving the owner server-side', async () => {
    await t.actAs(reporter);
    const r = await rpc(`select report('profile', $1, 'harassment', 'said a mean thing') as r`, [
      offender,
    ]);
    assert.equal(r.received, true);

    const { rows } = await t.sql(
      `select reporter_id, subject_owner, state, reason from reports where subject_id = $1`,
      [offender],
    );
    assert.equal(rows.length, 1);
    assert.equal(rows[0].reporter_id, reporter);
    assert.equal(rows[0].subject_owner, offender, 'the owner must be resolved, not supplied');
    assert.equal(rows[0].state, 'open');
  });

  it('is idempotent, so reporting twice cannot be used to pile on', async () => {
    await t.actAs(bystander);
    await rpc(`select report('profile', $1, 'spam') as r`, [offender]);
    await rpc(`select report('profile', $1, 'spam') as r`, [offender]);
    const { rows } = await t.sql(
      `select count(*)::integer as n from reports where reporter_id = $1 and subject_id = $2`,
      [bystander, offender],
    );
    assert.equal(rows[0].n, 1);
  });

  it('refuses a report of your own content', async () => {
    await t.actAs(reporter);
    await assert.rejects(
      () => t.sql(`select report('profile', $1, 'spam') as r`, [reporter]),
      /your own content/i,
    );
  });

  it('refuses an unknown subject without revealing whether it exists', async () => {
    await t.actAs(reporter);
    await assert.rejects(
      () => t.sql(`select report('list', gen_random_uuid(), 'spam') as r`),
      /no such subject/i,
    );
  });

  it('rejects a reason outside the taxonomy', async () => {
    await t.actAs(reporter);
    await assert.rejects(
      () => t.sql(`select report('profile', $1, 'i just do not like them') as r`, [offender]),
      /reports_known_reason/i,
    );
  });

  it('enforces the daily ceiling', async () => {
    const spammer = await t.createUser({ username: 'over_reporter' });
    await t.sql(`update app_config set value = '2'::jsonb where key = 'report.max_per_day'`);
    await t.actAs(spammer);

    for (let i = 0; i < 2; i += 1) {
      const target = await t.createUser({ username: `target_${i}` });
      await rpc(`select report('profile', $1, 'spam') as r`, [target]);
    }

    const last = await t.createUser({ username: 'one_too_many' });
    await assert.rejects(
      () => t.sql(`select report('profile', $1, 'spam') as r`, [last]),
      /limit reached/i,
    );

    await t.sql(`update app_config set value = '20'::jsonb where key = 'report.max_per_day'`);
  });

  it('resolves the owner of a reported list rather than trusting the caller', async () => {
    const { rows } = await t.sql(
      `insert into lists (owner_id, title, visibility) values ($1, 'Bad List', 'public') returning id`,
      [offender],
    );
    await t.actAs(reporter);
    await rpc(`select report('list_title', $1, 'hate_speech') as r`, [rows[0].id]);
    const { rows: got } = await t.sql(
      `select subject_owner from reports where subject_id = $1`,
      [rows[0].id],
    );
    assert.equal(got[0].subject_owner, offender);
  });
});

/**
 * The two subjects 20260825000100 added, and the one it deliberately did not.
 *
 * These are the surfaces that carry most of the writing in the product, and until that
 * migration neither had a value in `report_subject` — so the whole spine above existed
 * for usernames and list titles and for nothing anybody writes a paragraph in.
 *
 * What is worth testing here is not that the enum grew. It is that the owner is
 * resolved from the *canonical authorship column* in both cases, that a private note
 * stays outside the system entirely, and that the duplicate guarantee survives the one
 * case that would have broken it — two authors reviewing the same film.
 */
describe('reporting a comment', () => {
  let eventId;
  let commentId;

  before(async () => {
    const movie = await t.createMovie('a film with a comment under it', 60101);
    const { rows: ev } = await t.sql(
      `insert into feed_events (actor_id, type, media_item_id, payload)
       values ($1, 'title_ranked', $2, '{"position":1,"bucket":"loved","category":"movies","score":10}')
       returning id`,
      [bystander, movie],
    );
    eventId = ev[0].id;

    await t.actAs(offender);
    const { rows } = await t.sql(
      `select add_comment(gen_random_uuid(), $1, 'something abusive', false) as r`,
      [eventId],
    );
    commentId = rows[0].r.id ?? rows[0].r.comment_id;
  });

  it('resolves the author from comments.author_id, not from the event actor', async () => {
    await t.actAs(reporter);
    const r = await rpc(`select report('comment', $1, 'harassment') as r`, [commentId]);
    assert.equal(r.received, true);

    const { rows } = await t.sql(
      `select subject_owner, subject_type from reports where subject_id = $1`,
      [commentId],
    );
    assert.equal(rows.length, 1);
    assert.equal(rows[0].subject_type, 'comment');
    assert.equal(
      rows[0].subject_owner,
      offender,
      'a comment belongs to whoever wrote it, not to whoever it was written under',
    );
  });

  it('refuses a comment that no longer exists, the way every stale row is refused', async () => {
    await t.actAs(reporter);
    await assert.rejects(
      () => t.sql(`select report('comment', gen_random_uuid(), 'spam') as r`),
      /no such subject/i,
    );
  });

  it('refuses your own comment', async () => {
    await t.actAs(offender);
    await assert.rejects(
      () => t.sql(`select report('comment', $1, 'spam') as r`, [commentId]),
      /your own content/i,
    );
  });
});

describe('reporting a review', () => {
  let film;
  let reviewId;

  const publicNote = async (user, mediaItemId, text) => {
    await t.actAs(user);
    await t.sql(`select log_watched(gen_random_uuid(), $1, null, $2) as r`, [mediaItemId, text]);
    await t.sql(
      `select save_note(gen_random_uuid(), $1, $2, null, 'public'::note_visibility) as r`,
      [mediaItemId, text],
    );
    const { rows } = await t.sql(`select id from user_media where user_id = $1 and media_item_id = $2`, [
      user,
      mediaItemId,
    ]);
    return rows[0].id;
  };

  before(async () => {
    film = await t.createMovie('a film two people reviewed', 60102);
    reviewId = await publicNote(offender, film, 'an abusive review');
  });

  it('resolves the author from the user_media row the review lives on', async () => {
    await t.actAs(reporter);
    const r = await rpc(`select report('review', $1, 'hate_speech') as r`, [reviewId]);
    assert.equal(r.received, true);

    const { rows } = await t.sql(
      `select subject_owner, subject_type from reports where subject_id = $1`,
      [reviewId],
    );
    assert.equal(rows.length, 1);
    assert.equal(rows[0].subject_type, 'review');
    assert.equal(rows[0].subject_owner, offender, 'the owner must be resolved, not supplied');
  });

  /**
   * The defect the surrogate id exists to prevent.
   *
   * Reporting a review by its `media_item_id` would have made these two reports collide
   * on `reports_one_open_per_reporter`, so the second would hit `on conflict do nothing`
   * and vanish — while the reporter was told it had been received. Two distinct rows is
   * the whole justification for `user_media.id`.
   */
  it('keeps two authors reviewing one film as two reportable subjects', async () => {
    const second = await publicNote(bystander, film, 'a different abusive review');
    assert.notEqual(second, reviewId);

    await t.actAs(reporter);
    await rpc(`select report('review', $1, 'spam') as r`, [second]);

    const { rows } = await t.sql(
      `select count(*)::integer as n from reports
        where reporter_id = $1 and subject_type = 'review'`,
      [reporter],
    );
    assert.equal(rows[0].n, 2, 'one complaint per review, not one per title');
  });

  it('is still idempotent for one reporter against one review', async () => {
    const third = await t.createMovie('a film reported twice', 60103);
    const id = await publicNote(offender, third, 'more of the same');

    await t.actAs(reporter);
    await rpc(`select report('review', $1, 'spam') as r`, [id]);
    await rpc(`select report('review', $1, 'spam') as r`, [id]);

    const { rows } = await t.sql(
      `select count(*)::integer as n from reports where reporter_id = $1 and subject_id = $2`,
      [reporter, id],
    );
    assert.equal(rows[0].n, 1);
  });

  /**
   * A private note has exactly one reader — its author — so there is nobody it could
   * harm and nobody who could report it. The subject must not become the probe that
   * asks the server whether a row carries private writing.
   */
  it('refuses a note that is private, so a private note stays unreportable', async () => {
    const secret = await t.createMovie('a film with a private note', 60104);
    await t.actAs(offender);
    await t.sql(`select log_watched(gen_random_uuid(), $1, null, 'a private thought') as r`, [
      secret,
    ]);
    await t.sql(
      `select save_note(gen_random_uuid(), $1, 'a private thought', null, 'private'::note_visibility) as r`,
      [secret],
    );
    const { rows } = await t.sql(
      `select id from user_media where user_id = $1 and media_item_id = $2`,
      [offender, secret],
    );

    await t.actAs(reporter);
    await assert.rejects(
      () => t.sql(`select report('review', $1, 'spam') as r`, [rows[0].id]),
      /no such subject/i,
    );
  });

  it('has no subject for a private note at all', async () => {
    const { rows } = await t.sql(
      `select enumlabel from pg_enum e
         join pg_type ty on ty.oid = e.enumtypid
        where ty.typname = 'report_subject'`,
    );
    const labels = rows.map((r) => r.enumlabel);
    assert.ok(labels.includes('comment'), 'comment must be reportable');
    assert.ok(labels.includes('review'), 'review must be reportable');
    assert.ok(!labels.includes('note'), 'a private note must have no reporting path');
    assert.ok(!labels.includes('private_note'), 'a private note must have no reporting path');
  });

  it('rejects a subject outside the taxonomy entirely', async () => {
    await t.actAs(reporter);
    await assert.rejects(
      () => t.sql(`select report('reaction', $1, 'spam') as r`, [reviewId]),
      /invalid input value for enum/i,
    );
  });
});

describe('who can see a report', () => {
  it('shows a reporter only their own', async () => {
    const { rows } = await t.asUser(reporter, () => t.sql(`select subject_id from reports`));
    assert.ok(rows.length > 0, 'the reporter must see what they filed');
    assert.ok(
      rows.every((r) => r.subject_id !== null),
      'sanity',
    );
    const { rows: others } = await t.asUser(reporter, () =>
      t.sql(`select id from reports where reporter_id <> $1`, [reporter]),
    );
    assert.equal(others.length, 0, 'a reporter must not see other people reports');
  });

  it('never tells the reported user they were reported', async () => {
    const { rows } = await t.asUser(offender, () => t.sql(`select id from reports`));
    assert.equal(rows.length, 0);
  });

  it('keeps the moderation log operator-only', async () => {
    await t.sql(
      `insert into moderation_actions (subject_type, subject_id, action, rationale)
       values ('profile', $1, 'warn', 'first offence')`,
      [offender],
    );
    const { rows } = await t.asUser(reporter, () => t.sql(`select id from moderation_actions`));
    assert.equal(rows.length, 0);
  });
});

describe('suspension hides the account everywhere at once', () => {
  let suspended;

  before(async () => {
    suspended = await t.createUser({ username: 'suspended_one' });
    await t.sql(`update profiles set status = 'suspended' where id = $1`, [suspended]);
  });

  it('hides a suspended public profile from other users', async () => {
    const { rows } = await t.asUser(bystander, () =>
      t.sql(`select id from profiles where id = $1`, [suspended]),
    );
    assert.equal(rows.length, 0);
  });

  it('hides it from anonymous readers too', async () => {
    const { rows: [{ username }] } = await t.sql(
      `select username::text from profiles where id = $1`, [suspended]);
    const { rows } = await t.asAnon(() =>
      t.sql(`select * from public_profile_card($1)`, [username]),
    );
    assert.equal(rows.length, 0, 'the public web pages must not serve a suspended account');
  });

  it('still lets the suspended user load their own profile', async () => {
    // So the interface can explain what happened rather than looking broken.
    const { rows } = await t.asUser(suspended, () =>
      t.sql(`select id from profiles where id = $1`, [suspended]),
    );
    assert.equal(rows.length, 1);
  });

  it('reaches every surface through the one visibility rule', async () => {
    // AD-5: feed, lists and tags all authorize through can_view_profile, so this
    // asserts the single rule rather than seven separate policies.
    const { rows } = await t.sql(`select can_view_profile($1, $2) as ok`, [bystander, suspended]);
    assert.equal(rows[0].ok, false);
  });
});

describe('a suspended account cannot write', () => {
  let suspended;
  let film;

  before(async () => {
    suspended = await t.createUser({ username: 'no_writing' });
    film = await t.createMovie('Suspended Film', seq++);
    await t.sql(`update profiles set status = 'suspended' where id = $1`, [suspended]);
    await t.actAs(suspended);
  });

  after(async () => {
    await t.actAs(reporter);
  });

  it('refuses to start a ranking', async () => {
    await assert.rejects(
      () => t.sql(`select rank_start($1, 'loved') as r`, [film]),
      /suspended/i,
      'suspension must stop ranking, not merely hide it',
    );
  });

  it('refuses to file a report', async () => {
    await assert.rejects(
      () => t.sql(`select report('profile', $1, 'spam') as r`, [offender]),
      /suspended/i,
    );
  });

  it('refuses every other ranking mutation', async () => {
    for (const call of [
      `select rank_answer(gen_random_uuid(), gen_random_uuid()) as r`,
      `select rank_skip(gen_random_uuid()) as r`,
      `select rank_back(gen_random_uuid()) as r`,
      `select rank_unrank(gen_random_uuid()) as r`,
      `select rank_reorder(gen_random_uuid(), 1) as r`,
      `select rank_rebucket(gen_random_uuid(), 'fine') as r`,
    ]) {
      await assert.rejects(() => t.sql(call), /suspended/i, `${call} was not guarded`);
    }
  });

  it('lets the account write again once restored', async () => {
    await t.sql(`update profiles set status = 'active' where id = $1`, [suspended]);
    await t.actAs(suspended);
    const r = await rpc(`select rank_start($1, 'loved') as r`, [film]);
    assert.equal(r.done, true, 'an empty band places directly');
  });
});

describe('the guard is wired in, not merely present', () => {
  /**
   * The first draft of this migration defined assert_can_write and never called
   * it, so suspension stopped nothing while the documentation said otherwise.
   * Asserting the wiring structurally is what stops that returning: a new write
   * RPC that forgets the guard fails here rather than in production.
   */
  /**
   * Two earlier versions of this assertion tried to identify which functions write,
   * and both were defeated on inspection.
   *
   * The first matched the name prefix `rank\_%` against a `prosrc` substring, so the
   * first write RPC not called `rank_something` — `follow`, `block`, `react`, all on
   * the roadmap — went unchecked, and a bare comment mentioning the guard satisfied
   * it. The second detected writes by regex, and a review broke it three ways in a
   * few minutes: `INSERT INTO` in uppercase slipped past a case-sensitive operator;
   * a read-only function returning the string `'please update your app'` was flagged
   * as a write; and a wrapper that writes only by calling an internal function was
   * missed entirely, which matters because delegating to a `_*_unguarded` body is
   * this schema's own architecture.
   *
   * So this no longer tries to detect writes. Every function a client can execute
   * must either call the guard or be named below as read-only. A new function is
   * therefore a test failure by default, and the author has to say which it is. That
   * is immune to letter case, to dynamic SQL, and to delegation, because it does not
   * inspect the body for anything except the guard call.
   */
  const READ_ONLY = [
    // 20261229030000. These stable reads respect profile visibility. Award
    // progress is only returned to its owner. Discovery aggregates visible activity.
    'award_book_v2',
    'discovery_v2',
    // 20261203000100. One film's release facts for its title page: `language sql stable`,
    // writes nothing; the only personal fact is the caller's own region.
    'title_release_status',
    /**
     * 20261020000100. The titles behind one grouped ranking post — `language sql stable`,
     * writes nothing, and gated on `can_view_profile` for the post's actor. A suspended
     * *caller* reading it learns nothing they could not read from the feed row itself,
     * and the act it belongs to, `rank_batch_note`, does call the guard.
     */
    'ranking_batch_titles',
    /**
     * 20261125000100. The titles in one grouped watchlist post — the same shape as the
     * ranking reader above: `language sql stable`, writes nothing, gated on
     * `can_view_profile` for the post's actor; its act, `set_watchlist`, calls the guard.
     */
    'watchlist_group_titles',
    /**
     * 20261127000100. The Feed's poster-rail preview: the two readers above, a page of
     * posts at once and capped — `language sql stable`, writes nothing, gated per post on
     * `can_view_profile`.
     */
    'feed_group_previews',
    /**
     * 20261128000100. Where a hidden member is shown: `language sql stable`, writes nothing,
     * and returns a group id only when `can_view_profile` allows the group's actor.
     */
    'feed_event_presentation',
    'can_i_view',
    'watch_tag_visible',
    'list_by_id',
    'list_items_by_list',
    /**
     * 20261010000100. The seven list readers.
     *
     * Every one is `language sql stable` and writes nothing, and every one is gated on
     * `_list_readable`, which refuses a list whose **owner** is suspended — that is the
     * direction suspension is for, and it is already covered. A suspended *caller*
     * reading a list learns nothing it could not have read while active, and every act a
     * list leads to goes through a function that does call the guard: `create_list`,
     * `update_list`, `delete_list`, `add_list_item`, `remove_list_item`,
     * `move_list_item`, `add_list_to_watchlist` and `record_list_open` are all absent
     * from this array for exactly that reason.
     *
     * `my_lists` and `my_lists_for_title` answer only for `auth.uid()`, so a suspended
     * account reads its own lists — which suspension has never hidden from the person it
     * was applied to.
     */
    'list_view',
    'list_items_page',
    'list_viewer_progress',
    'list_preview',
    'my_lists',
    'my_lists_for_title',
    'profile_lists',
    /**
     * 20261019000100 (T5). `stable`, writes nothing, answers only for `auth.uid()`: a
     * suspended account can see which of its own titles Refine would offer, and nothing
     * more. Every act it leads to — `refine_start`, `refine_snooze`, and the `rank_*` steps —
     * calls the guard, which is why none of them is here.
     */
    'refine_candidates',
    // Same migration, same reasoning: the backlog read writes nothing and answers only for
    // `auth.uid()`. `rank_backlog_start` calls the guard, so it is not here.
    'ranking_backlog',
    'my_capabilities',
    'unranked_queue',
    // 20260917000100. Two counts over the caller's own collection, SECURITY INVOKER, so
    // RLS decides whose rows they are and a suspended account reads exactly what it could
    // already read row by row. It exists so the Collection header does not wait on a
    // serial keyset traversal of the whole collection, and it writes nothing.
    'collection_counts',
    // 20260917000300. One job's progress, for the screen drawing it. SECURITY INVOKER over
    // import_jobs_own, so a suspended account sees its own job and nobody else's — and
    // watching an import it can no longer advance changes nothing. The three write RPCs
    // beside it (import_create, import_stage, import_ready) all call the guard.
    'import_status',
    // 20260917001600. Counts a profile's watched and ranked titles through the two
    // can_i_view-gated sources. Invoker, and writes nothing.
    'profile_title_counts',
    'username_available',
    'search_titles',
    // Reachable only because search_titles runs as the caller and folds the query through
    // it. Pure, and writes nothing.
    'media_fold',
    // 20260816000000. Both are stable reads that apply AD-5 from the caller's own
    // perspective. A suspended account calling either changes nothing and learns
    // nothing it could not learn while active — can_view_profile already refuses a
    // suspended *subject*, which is the direction that matters.
    'public_notes',
    'community_score',
    // 20261002000100. The live score behind a feed card, for a set of (person, title)
    // pairs. A stable read that writes nothing and takes no subject beyond the pairs
    // being asked about, filtered by `can_view_profile` from the caller's own side —
    // `public_notes`' predicate verbatim, and therefore the same answer to suspension:
    // a suspended *subject* is already absent from everybody's results, which is the
    // direction that matters, and a suspended *caller* can read the scores behind
    // activity they could already read. Every act a score leads to (`rank_start`,
    // `rank_again`, `set_bucket`) calls the guard itself.
    'public_scores',
    // 20261014000100. A feed card's own viewing's score and watch number: a stable read
    // that writes nothing, filtered by can_i_view(actor) exactly as the feed is, so a
    // suspended caller learns nothing about activity it could not already read.
    'feed_watch_scores',
    // 20260913000100. The same read as community_score over the whole catalogue: a
    // stable aggregate that writes nothing and takes no subject, so a suspended caller
    // learns nothing it could not learn by asking community_score title by title — and
    // a suspended *rater* is already outside the population, which is the direction
    // that matters.
    'top_rated_titles',
    // 20260915000100. The first-run picker's supply: the same aggregate again, with a
    // different eligibility rule and the caller's own rankings removed. It writes
    // nothing, and it takes no subject — the only viewer it reads is `auth.uid()`'s own
    // rankings, so a suspended caller learns one fact about themselves they already
    // know. The population excludes suspended raters by `p.status = 'active'`, which is
    // the direction that matters, and every act a pick leads to (`set_bucket`,
    // `rank_start`) calls the guard itself.
    'starter_movies',
    // 20260816001100. A stable read whose entire population is the caller's own
    // approved followees, filtered by can_view_profile from the caller's side. A
    // suspended account calling it learns nothing new: can_view_profile already
    // refuses a suspended *subject*, so a suspended followee is absent from anybody's
    // number, and a suspended *caller* only ever sees their own following list — which
    // suspension does not hide from the person it was applied to.
    'following_score',
    // 20260817000300, widened by 20260819000100. A stable read filtered through
    // can_discover_profile from the caller's own side. A suspended account calling it
    // learns nothing new — and a suspended *subject* is still absent from everybody's
    // results, which is the direction that matters and which the new predicate keeps.
    'search_users',
    // 20260819000100. Identity only — handle, display name, avatar, visibility — for an
    // account the caller may find. It exists so a private account discovered in search
    // leads somewhere a follow request can be made from. Same predicate, same silence
    // for a blocked or suspended account.
    'profile_identity',
    // 20260817000200. security invoker, so it reads only the caller's own edges
    // through follows_read and blocks_read. Suspension does not hide a person's own
    // follow list from them, and this reports nothing else.
    'follow_state_with',
    // 20260817000200. Reads the caller's own block rows and projects the handle. A
    // suspended account can still see who it blocked, which is its own data.
    'my_blocks',
    // 20260817000400. A stable pairwise read, filtered by can_view_profile from the
    // caller's own side. A suspended *subject* is already absent from it.
    'taste_match',
    // 20260827000800. The rows behind following_score, under that aggregate's own
    // predicate — approved follows, can_view_profile from the caller's side. The
    // same argument as following_score: a suspended caller sees only their own
    // follow list, and a suspended subject is absent from everybody's rows.
    'following_ratings',
    // 20260827000900. The identities behind a comment's reaction aggregate, under
    // activity_comments' own three gates. Stable read; a suspended subject is
    // refused by can_view_profile in every one of them.
    'comment_reactors',
    // 20260827001100. One integer behind can_i_view. A suspended subject is
    // already refused by that oracle, and a suspended caller learns nothing a
    // viewable profile was not already telling them.
    'invited_signup_count',
    // 20260817000600. The caller's own inbox and nothing else. Suspension is about
    // what an account may do *to other people*; it does not make somebody unable to
    // read what was sent to them, and hiding a pending follow request from a
    // suspended account would leave it unanswerable if the suspension is lifted.
    'my_notifications',
    // The caller's own notification resolves only to a still-visible feed post.
    // Viewing its ID writes nothing. Commenting still goes through the write guard.
    'watchlist_social_post',
    // 20260817001300. security invoker, so it can only ever return rows
    // title_recommendations_recipient already admits — which is the caller's own
    // delivered inbox. Suspension is about what an account may do to other people; it
    // does not make somebody unable to read what was sent to them.
    'recommendations_to_me',
    // 20261121000400. The same read, unread first and paged: security invoker, read state
    // only through the recipient-only helpers below.
    'recommendations_to_me_page',
    // 20260929000100. The same read for one title, for the title page: security invoker,
    // filtered on recipient_id = auth.uid(), and admitting only what
    // title_recommendations_recipient admits. Reading what was sent to you is not
    // something suspension takes away.
    'title_recommendations_for_me',
    // 20261121000100. One timestamp of the caller's own delivered row (when they saw it
    // listed), read through definer only because the column is granted to nobody so the
    // sender cannot read it. Filtered on recipient_id = auth.uid(), not a parameter, and
    // null for anything else. recommendations_to_me calls it per row, so guarding it would
    // take Sent to You away from a suspended reader. Its writer, mark_recommendations_seen,
    // calls the guard.
    'recommendation_seen_at',
    // 20261121000100 (O2). The same recipient-only read for opened_at, whose column grant is
    // revoked so the sender cannot read it. Called per row by recommendations_to_me and
    // title_recommendations_for_me; its writer, mark_recommendation_opened, calls the guard.
    'recommendation_opened_at',
    // 20260826000400. The same read, one state along: the caller's own pending
    // requests, filtered on recipient_id = auth.uid() which is not a parameter. Its
    // three writers — add_recommendation, dismiss_recommendation and
    // dismiss_all_recommendation_requests — all call the guard, and this being a read
    // is what makes that the right split: a suspended account should still be able to
    // *see* what is waiting for it without being able to act on it.
    'recommendation_requests',
    // 20260817000800. A stable read of public notes on one title, filtered through
    // can_view_profile from the caller's own side. A suspended *author* is already
    // absent from it, which is the direction that matters.
    'title_reviews',
    // 20260911000100. The second version of the same read and the count behind the tab
    // label, filtered through the same `can_view_profile` from the caller's own side --
    // so a suspended *author* is absent from both, which is the direction that matters.
    // Their writer is `set_review_helpful`, which calls the guard: a suspended account
    // may still read what people wrote and may not tell anyone it helped.
    'title_reviews_v2',
    'title_review_count',
    // 20261218000100. A review for each watch: the same reads one kind wider, behind the
    // same can_view_profile from the caller's side, so a suspended *author* is absent from
    // all three. Their writers, set_watch_sharing and set_watch_review_helpful, call the
    // guard.
    'title_reviews_v3',
    'public_reviews_v2',
    'watch_reviews_for_posts',
    // 20260826000600. The two comment reads, and they are the same shape as
    // `title_reviews` above: stable, definer, taking no viewer, and applying
    // can_view_profile from the caller's own side to the event's actor and to each
    // author. A suspended *author* is already absent from both, which is the direction
    // that matters — and a suspended *caller* reading a conversation changes nothing and
    // learns nothing they could not have read while active. The four writers beside them
    // (add_comment, edit_comment, delete_comment, set_comment_reaction) all call the
    // guard, which is the split that matters: suspension stops you saying things, not
    // reading them.
    'activity_comments',
    'activity_comment_counts',
    // 20260830000100. The comment composer's @-mention suggestions, and it belongs here
    // for exactly `activity_comments`' reason plus one of its own: it is a stable read
    // whose whole population is the caller's own follow list and the participants of a
    // conversation the caller can already see, each passed through `_can_mention` — which
    // itself refuses a suspended subject. A suspended *caller* can therefore see who they
    // could name and cannot name anybody, because `add_comment` calls the guard.
    'mention_candidates',
    // 20260826000600. security invoker, so these can only ever return rows follows_read
    // already admits — the caller's own visible slice of one person's follow graph.
    // Exactly `follow_state_with`'s reasoning: suspension does not hide a follow list
    // from the person looking at it, and a suspended *subject* is already excluded by
    // can_view_profile, which is the direction that matters.
    'followers_of',
    'following_of',
    // 20260817000800. The caller's own two switches, defaulted on. Suspension does not
    // hide somebody's own settings from them.
    'my_notification_preferences',
    // 20260826000100. Returns one of two strings — `prod` or `nonprod` — and takes no
    // argument, so there is nothing for a suspended account to point it at and nothing it
    // could learn that the project ref in the URL does not already tell it. Pure read.
    //
    // `set_environment_name` is emphatically not here: it is service_role only and is
    // therefore not client-callable at all, which is why this sweep never sees it.
    'environment_name',
    // 20260817000600, and the one entry here that is not a read.
    //
    // `delete_account` skips the guard **deliberately**, which is why it is declared
    // here rather than fixed. Suspension is a moderation state about what somebody may
    // do to other people; erasure is not that. Refusing it would mean the accounts
    // most likely to want out are precisely the ones that cannot leave, and it would
    // make a suspension into an indefinite hold on somebody's data.
    //
    // It is the only writer in the schema that skips it, and it is safe to: it takes
    // no target, acts only on auth.uid(), and its effect is to remove the account
    // rather than to reach anybody else.
    'delete_account',
    // 20260825000300, and the second writer to skip the guard deliberately — for
    // `delete_account`'s reason applied to a smaller act.
    //
    // This is what sign-out calls. Refusing it for a suspended account would mean the
    // account most likely to be signed out of in a hurry, or handed to somebody else,
    // is the one whose device **stays registered** — and the next notification for them
    // would land, with a name and a film title, on a lock screen somebody else is
    // holding. The guard would be protecting nobody while causing exactly the thing it
    // exists to prevent.
    //
    // Safe on the same three counts: it takes no target, acts only on
    // `user_id = auth.uid()`, and its effect is to remove a capability rather than to
    // reach anybody. `register_device_token` — the half that *grants* one — does call
    // the guard, and that asymmetry is the point.
    'revoke_device_token',
    // 20261028000100. Telemetry about the caller's OWN notification being opened. It takes
    // a notification id and records nothing unless that row's recipient is `auth.uid()`,
    // so it reaches nobody; it must never fail the tap it rides on, which the guard would
    // do for a suspended reader opening their own inbox (which suspension has never hidden).
    'record_notification_open',
    // 20260826000500, both of them. Suggestion lists for the People segment of For You:
    // pure reads, no argument but a limit, and every row filtered through
    // `can_discover_profile` and `can_view_profile` from the caller's own side. A
    // suspended *subject* is already absent from both — `can_discover_profile` requires
    // `status = 'active'` — which is the direction that matters, and a suspended
    // *caller* being able to look at a list of people is not a way to reach anybody:
    // `follow`, which is the act these rows lead to, calls the guard.
    'people_mutuals',
    'people_taste_matches',
    // 20260827000100. The list behind people_mutuals' count, same argument as the
    // pair above: a pure read filtered through both oracles from the caller's side.
    'mutuals_with',
    // 20260914000100. The onboarding People step's organic list, and the same argument
    // again with one clause more: a `stable sql` select taking nothing but a limit, every
    // candidate filtered through `can_discover_profile` from the caller's own side, and
    // additionally required to be `visibility = 'public'` and `status = 'active'`. So a
    // suspended subject is absent twice over. A suspended *caller* reading a list of
    // people reaches nobody: `follow`, which is the act these rows lead to, calls the
    // guard.
    'people_starter_suggestions',

    // 20260828000300. The monthly leaderboard and the caller's own standing on it.
    //
    // Pure reads, and the suspension question resolves in the direction that matters
    // without the guard: a suspended *subject* is already absent from every board,
    // because the population is filtered by `can_view_profile`, which refuses a
    // suspended account. A suspended *caller* seeing a list of counts reaches nobody —
    // the row leads to a profile, and every act available from there calls the guard.
    'monthly_leaderboard',
    'my_leaderboard_standing',

    // 20260829000100. The same board with a timeframe argument, under a name that does
    // not claim to be monthly. Pure reads, and the suspension question resolves without
    // the guard for the reason the pair above records: a suspended *subject* is already
    // absent from every board because the population is filtered by `can_view_profile`,
    // and a suspended *caller* reading a list of counts reaches nobody — the row leads to
    // a profile, and every act available from there calls the guard.
    'leaderboard',

    // 20260828000500. The two read halves of For You rotation.
    //
    // `recommendation_exposure` takes no arguments and aggregates the caller's own
    // impressions; there is no other account it could describe. `social_candidates`
    // returns media item ids and a count, never a person, and drops any endorser
    // `can_view_profile` refuses — which includes a suspended one.
    //
    // Their *writer* is deliberately not here: `note_recommendations_shown` calls
    // `assert_can_write()` like every other write path, so a suspended account cannot
    // add rows to `recommendation_impressions`.
    'recommendation_exposure',
    // Its For You V2 twin (20260918000100): the same own-rows aggregate with a caller-chosen,
    // server-capped window. A read, so a suspended account may still see its own history.
    'recommendation_exposure_within',
    'social_candidates',
    // 20261122000100, Engine V2 A1. Both read and write nothing: which engine the caller
    // gets, and public catalogue rows minus the caller's own collection. A suspended
    // account reaches no other person through either.
    'recommendation_engine',
    'catalogue_candidates',
    // 20261122000200. Writes only `taste_neighbours`, a server-side cache about the caller,
    // and returns ids and aggregates. A suspended account reaches nobody through it, and a
    // suspended *neighbour* is dropped by `can_discover_profile` at read time.
    'collaborative_candidates',

    // 20260907000100. Group Picks, a pure read and security invoker: the caller's own
    // RLS is the whole reach it has. The suspension question resolves in both
    // directions without the guard — a suspended *member* fails `can_i_view` and
    // contributes nothing, and a suspended *caller* reading a list of ids and counts
    // reaches nobody: every act a pick leads to (log, rank, save, recommend) calls
    // the guard itself.
    'group_picks',

    // 20260912000100. Who a follow story is about, resolved per viewer.
    //
    // A pure read, and the suspension question resolves in both directions inside the
    // function rather than needing the guard. A suspended *member* is excluded by
    // `p.status = 'active'` and by `can_identify_profile`, so a suspended account is
    // absent from every story. A suspended *caller* reads a list of handles they could
    // already reach one at a time — `can_view_profile` on the actor and
    // `can_identify_profile` on each name are the same two predicates `followers_of`
    // applies — and every act a name leads to (open the profile, follow, request) calls
    // the guard itself.
    'follow_activity_people',

    // 20261024000100. Whose invitation this is, before anything is granted. A pure read,
    // and accepting it calls the guard.
    'invite_preview',

    // 20261024000400. One public account's name and picture, for the website. A pure read
    // gated on can_view_profile, which already refuses a suspended account.
    'public_profile_card',
  ];

  /** Client-executable functions whose body does not call the guard. */
  const unguarded = async () => {
    const { rows } = await t.sql(
      `
      select p.proname
        from pg_proc p
        join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public'
         -- prokind is not filtered: a procedure is just as callable as a function.
         and (has_function_privilege('authenticated', p.oid, 'execute')
              or has_function_privilege('anon', p.oid, 'execute'))
         and not exists (
           select 1 from pg_depend d
            where d.objid = p.oid
              and d.classid = 'pg_proc'::regclass
              and d.deptype = 'e'
         )
         -- Comments stripped, so prose mentioning the guard cannot stand in for
         -- calling it.
         and regexp_replace(
               regexp_replace(p.prosrc, '/\\*.*?\\*/', ' ', 'gs'),
               '--[^\\n]*', ' ', 'g'
             ) !~* 'assert_can_write\\s*\\('
         and not (p.proname = any ($1))
       order by p.proname
    `,
      [READ_ONLY],
    );
    return rows.map((r) => r.proname);
  };

  it('keeps the watchlist notification lookup a stable SQL read', async () => {
    const { rows } = await t.sql(`
      select p.provolatile = 's' and l.lanname = 'sql' as read_only
        from pg_proc p join pg_language l on l.oid = p.prolang
       where p.oid = 'public.watchlist_social_post(uuid)'::regprocedure
    `);
    assert.deepEqual(rows, [{ read_only: true }]);
  });

  it('has every client-callable function either guarded or declared read-only', async () => {
    assert.deepEqual(
      await unguarded(),
      [],
      'these are reachable by a suspended account and do not call the guard. Either ' +
        'call assert_can_write() or add the name to READ_ONLY above, deliberately.',
    );
  });

  it('would notice a new client-callable function that skips the guard', async () => {
    // Guards the guard. If the assertion above ever stops testing anything — which
    // is how both previous versions failed — this fails too.
    //
    // Deliberately shaped like the cases that defeated the old regex: it writes in
    // uppercase, and only by delegating to another function.
    await t.sql(`
      create function _probe_writer(p_note text)
      returns void language plpgsql security definer set search_path = public as $fn$
      begin
        INSERT INTO app_config (key, value) VALUES ('probe', to_jsonb(p_note))
          ON CONFLICT (key) DO UPDATE SET value = to_jsonb(p_note);
      end; $fn$;
    `);
    await t.sql(`
      create function _probe_delegating_rpc(p_note text)
      returns void language plpgsql security definer set search_path = public as $fn$
      begin
        -- assert_can_write(auth.uid()) is emphatically not called here
        perform _probe_writer(p_note);
      end; $fn$;
    `);
    await t.sql(`grant execute on function _probe_delegating_rpc(text) to authenticated`);

    try {
      assert.deepEqual(
        await unguarded(),
        ['_probe_delegating_rpc'],
        'an unguarded client-callable function must be caught even when it writes ' +
          'in uppercase through another function',
      );
    } finally {
      await t.sql(`drop function _probe_delegating_rpc(text)`);
      await t.sql(`drop function _probe_writer(text)`);
    }
  });

  it('does not expose the unguarded implementations to clients', async () => {
    const { rows } = await t.sql(`
      select p.proname, r.rolname
        from pg_proc p
        join pg_namespace n on n.oid = p.pronamespace
        cross join unnest(array['anon','authenticated']) as r(rolname)
       where n.nspname = 'public'
         and p.proname like '%\\_unguarded'
         and has_function_privilege(r.rolname, p.oid, 'EXECUTE')
    `);
    assert.deepEqual(
      rows.map((r) => `${r.rolname} can call ${r.proname}`),
      [],
      'the unguarded implementation is directly reachable, which defeats the guard',
    );
  });
});
