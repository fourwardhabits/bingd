import { strict as assert } from 'node:assert';
import { after, before, beforeEach, describe, it } from 'node:test';

import { createTestDb, one } from './harness.mjs';

/**
 * `20261014000100` — the #196 founder-QA pass.
 *
 *   1. Goals load on the new client (the relationship the goal read embeds across).
 *   2. A viewing carries its own note and companions, privately.
 *   3. A historical feed post keeps its own viewing's score.
 */

let t;
let user;
let friend;
let stranger;
let seq = 0;

before(async () => {
  t = await createTestDb();
});

after(async () => {
  await t?.close();
});

beforeEach(async () => {
  seq += 1;
  user = await t.createUser({ username: `wd_user_${seq}` });
  friend = await t.createUser({ username: `wd_friend_${seq}` });
  stranger = await t.createUser({ username: `wd_stranger_${seq}` });
  // A mutual follow is the tagging rule's precondition.
  await t.sql(
    `insert into follows (follower_id, followee_id, state) values ($1, $2, 'approved'), ($2, $1, 'approved')`,
    [user, friend],
  );
  await t.actAs(user);
});

const movie = (title) => t.createMovie(title, (seq += 1) + 7_300_000);
const op = async () => (await t.sql(`select gen_random_uuid() as id`)).rows[0].id;
const call = async (sql, params) => (await t.sql(`select ${sql} as r`, params)).rows[0].r;

const finish = async (step, subject) => {
  let current = step;
  let guard = 0;
  while (!current.done) {
    current = await one(t.db, `select rank_answer($1, $2, $3) as r`, [
      current.session_id,
      subject,
      await op(),
    ]);
    if ((guard += 1) > 32) throw new Error('did not converge');
  }
  return current;
};

const anchors = async (n, bucket) => {
  for (let i = 0; i < n; i += 1) {
    const film = await movie(`Anchor ${bucket} ${i} ${seq}`);
    await t.rankToCompletion(film, bucket, async (pivot) => pivot);
  }
};

// ---------------------------------------------------------------------------
// 1. The goal read's embed
// ---------------------------------------------------------------------------

describe('the relationship the goal read embeds across', () => {
  it('exists: watch_events has a foreign key to media_items', async () => {
    const { rows } = await t.sql(
      `select 1 from pg_constraint c
        where c.contype = 'f'
          and c.conrelid = 'public.watch_events'::regclass
          and c.confrelid = 'public.media_items'::regclass`,
    );
    // Without it PostgREST answers `watch_events?select=…,media_items!inner(…)` with
    // PGRST200, and the new client's goals read "Could not load your goals".
    assert.equal(rows.length, 1);
  });

  it('is indexed on the referencing side, so deleting a title does not scan every viewing', async () => {
    const { rows } = await t.sql(
      `select indexdef from pg_indexes
        where tablename = 'watch_events' and indexname = 'watch_events_media_item'`,
    );
    assert.equal(rows.length, 1);
  });
});

// ---------------------------------------------------------------------------
// 2. A viewing's own details
// ---------------------------------------------------------------------------

describe('a viewing with its own details', () => {
  const logAgain = async (film, note, companions) =>
    call(`log_rewatch_with_details($1, $2, current_date, 'today_default', $3, $4)`, [
      await op(),
      film,
      note,
      companions,
    ]);

  const details = async (eventId) => {
    const note = (await t.sql(`select note from watch_events where id = $1`, [eventId])).rows[0]
      ?.note;
    const companions = (
      await t.sql(
        `select companion_id from watch_event_companions where watch_event_id = $1 order by 1`,
        [eventId],
      )
    ).rows.map((r) => r.companion_id);
    return { note, companions };
  };

  it('saves the note and companions on the new viewing, in one call', async () => {
    const film = await movie('With friends');
    await t.rankToCompletion(film, 'loved', async (pivot) => pivot);

    const result = await logAgain(film, '  Better on the big screen  ', [friend]);
    assert.equal(result.status, 'ok');

    assert.deepEqual(await details(result.watch_event_id), {
      note: 'Better on the big screen',
      companions: [friend],
    });
  });

  it('leaves the title-level note exactly where it was', async () => {
    const film = await movie('A review stays a review');
    await t.rankToCompletion(film, 'loved', async (pivot) => pivot);
    await t.sql(`update user_media set note = 'The review' where user_id = $1 and media_item_id = $2`, [
      user,
      film,
    ]);

    await logAgain(film, 'A diary line', []);

    const um = (
      await t.sql(`select note from user_media where user_id = $1 and media_item_id = $2`, [user, film])
    ).rows[0];
    assert.equal(um.note, 'The review', 'a viewing note overwrote the review');
  });

  it('refuses a companion who is not a mutual follow, and saves nothing', async () => {
    const film = await movie('Not a friend');
    await t.rankToCompletion(film, 'loved', async (pivot) => pivot);
    const before = (
      await t.sql(`select count(*)::int as n from watch_events where user_id = $1 and media_item_id = $2`, [
        user,
        film,
      ])
    ).rows[0].n;

    await assert.rejects(() => logAgain(film, null, [stranger]), /follow you back/);
    const afterCount = (
      await t.sql(`select count(*)::int as n from watch_events where user_id = $1 and media_item_id = $2`, [
        user,
        film,
      ])
    ).rows[0].n;
    // One transaction: a refused companion list does not leave a half-saved viewing.
    assert.equal(afterCount, before);
  });

  it('refuses a note over 1,000 characters', async () => {
    const film = await movie('Long note');
    await t.rankToCompletion(film, 'loved', async (pivot) => pivot);
    await assert.rejects(() => logAgain(film, 'x'.repeat(1001), []));
  });

  it('is private: nobody else can read the note or the companions — not even the companion', async () => {
    const film = await movie('Private diary');
    await t.rankToCompletion(film, 'loved', async (pivot) => pivot);
    const { watch_event_id: eventId } = await logAgain(film, 'Just for me', [friend]);

    for (const other of [friend, stranger]) {
      const events = await t.asUser(other, async () =>
        (await t.sql(`select id from watch_events where id = $1`, [eventId])).rows,
      );
      const companions = await t.asUser(other, async () =>
        (await t.sql(`select 1 from watch_event_companions where watch_event_id = $1`, [eventId]))
          .rows,
      );
      assert.equal(events.length, 0, 'another account read the viewing');
      assert.equal(companions.length, 0, 'another account read the companions');
    }
    const own = await t.asUser(user, async () =>
      (await t.sql(`select companion_id from watch_event_companions where watch_event_id = $1`, [eventId]))
        .rows,
    );
    assert.equal(own.length, 1, 'the owner cannot read their own companions');
  });

  it('answers a replay with the same viewing, and does not duplicate it', async () => {
    const film = await movie('Replayed');
    await t.rankToCompletion(film, 'loved', async (pivot) => pivot);
    const id = await op();

    const first = await call(
      `log_rewatch_with_details($1, $2, current_date, 'today_default', 'Once', $3)`,
      [id, film, [friend]],
    );
    const again = await call(
      `log_rewatch_with_details($1, $2, current_date, 'today_default', 'Once', $3)`,
      [id, film, [friend]],
    );
    assert.equal(again.watch_event_id, first.watch_event_id);
    const count = (
      await t.sql(`select count(*)::int as n from watch_events where user_id = $1 and media_item_id = $2`, [
        user,
        film,
      ])
    ).rows[0].n;
    assert.equal(count, 2, 'the replay logged a third viewing');
  });

  it('edits one viewing from the pencil: replace, clear, or leave the companions', async () => {
    const film = await movie('Edited');
    await t.rankToCompletion(film, 'loved', async (pivot) => pivot);
    const { watch_event_id: eventId } = await logAgain(film, 'First draft', [friend]);

    // Null companions: note changes, companions stay.
    await call(`set_watch_details($1, $2, $3, null)`, [await op(), eventId, 'Second draft']);
    assert.deepEqual(await details(eventId), { note: 'Second draft', companions: [friend] });

    // An empty array clears; a blank note clears.
    await call(`set_watch_details($1, $2, $3, $4)`, [await op(), eventId, '   ', []]);
    assert.deepEqual(await details(eventId), { note: null, companions: [] });
  });

  it('refuses an edit to somebody else’s viewing', async () => {
    const film = await movie('Not yours');
    await t.rankToCompletion(film, 'loved', async (pivot) => pivot);
    const { watch_event_id: eventId } = await logAgain(film, 'Mine', []);

    await t.actAs(stranger);
    const hijack = await op();
    await assert.rejects(
      () => call(`set_watch_details($1, $2, 'hijack', null)`, [hijack, eventId]),
      /no such watch/,
    );
    await t.actAs(user);
    assert.equal((await details(eventId)).note, 'Mine');
  });

  // FU1113-A: Watch History's *Edit watch → Note* now writes through this function.

  it('refuses somebody else’s viewing with P0002, and leaves its note and companions', async () => {
    const film = await movie('Not yours, coded');
    await t.rankToCompletion(film, 'loved', async (pivot) => pivot);
    const { watch_event_id: eventId } = await logAgain(film, 'Mine', [friend]);

    await t.actAs(stranger);
    const error = await call(`set_watch_details($1, $2, 'hijack', $3)`, [await op(), eventId, []]).then(
      () => null,
      (e) => e,
    );
    assert.ok(error, 'another account edited the viewing');
    assert.equal(error.code, 'P0002');
    await t.actAs(user);
    assert.deepEqual(await details(eventId), { note: 'Mine', companions: [friend] });
  });

  it('is idempotent: a repeated operation id is already applied and writes nothing again', async () => {
    const film = await movie('Replayed edit');
    await t.rankToCompletion(film, 'loved', async (pivot) => pivot);
    const { watch_event_id: eventId } = await logAgain(film, 'Before', []);
    const id = await op();

    const first = await call(`set_watch_details($1, $2, $3, null)`, [id, eventId, 'After']);
    assert.equal(first.status, 'ok');
    // A later edit, then the first one replayed (a retry after a lost reply).
    await call(`set_watch_details($1, $2, $3, null)`, [await op(), eventId, 'Later']);
    const replay = await call(`set_watch_details($1, $2, $3, null)`, [id, eventId, 'After']);
    assert.equal(replay.status, 'already_applied');
    assert.equal((await details(eventId)).note, 'Later', 'the replay overwrote a later edit');
  });

  it('writes only the named viewing: other viewings and the title review stay as they were', async () => {
    const film = await movie('Three viewings');
    await t.rankToCompletion(film, 'loved', async (pivot) => pivot);
    const second = (await logAgain(film, 'Second', [])).watch_event_id;
    const third = (await logAgain(film, 'Third time, on the big screen', [friend])).watch_event_id;
    await t.sql(
      `update user_media set note = 'The review', note_visibility = 'public', note_has_spoilers = true
        where user_id = $1 and media_item_id = $2`,
      [user, film],
    );
    const snapshot = async () => ({
      review: (
        await t.sql(
          `select note, note_visibility, note_has_spoilers from user_media
            where user_id = $1 and media_item_id = $2`,
          [user, film],
        )
      ).rows[0],
      events: (
        await t.sql(
          `select id, note from watch_events where user_id = $1 and media_item_id = $2 order by recorded_at, id`,
          [user, film],
        )
      ).rows,
      feed: (await t.sql(`select count(*)::int as n from feed_events where actor_id = $1`, [user])).rows[0].n,
    });
    const before = await snapshot();

    await call(`set_watch_details($1, $2, $3, null)`, [await op(), third, 'Edited third']);

    const afterEdit = await snapshot();
    assert.deepEqual(afterEdit.review, before.review, 'a watch edit touched the title review');
    assert.equal(afterEdit.feed, before.feed, 'a watch edit posted to the feed');
    assert.equal(afterEdit.events.length, before.events.length, 'a watch edit added a viewing');
    for (const row of afterEdit.events) {
      const was = before.events.find((r) => r.id === row.id);
      assert.equal(row.note, row.id === third ? 'Edited third' : was.note);
    }
    assert.equal((await details(second)).note, 'Second');
    assert.deepEqual((await details(third)).companions, [friend]);
  });
});

// ---------------------------------------------------------------------------
// 3. Each post keeps its own viewing's score
// ---------------------------------------------------------------------------

describe('a historical feed post keeps its own viewing’s score', () => {
  const posts = async (item) =>
    (
      await t.sql(
        `select id, payload from feed_events
          where actor_id = $1 and media_item_id = $2 and type = 'title_ranked'
          order by created_at, id`,
        [user, item],
      )
    ).rows;

  const scores = async (ids, viewer = user) =>
    t.asUser(viewer, async () =>
      (await t.sql(`select * from feed_watch_scores($1)`, [ids])).rows,
    );

  const liveScore = async (item) =>
    Number(
      (
        await t.sql(`select score from ranking_placements where user_id = $1 and media_item_id = $2
                      order by created_at desc limit 1`, [user, item])
      ).rows[0].score,
    );

  /** The score written into a watch's own ranking placement — what Watch History reads. */
  const placementScore = async (item, kind, watchId = null) =>
    Number(
      (
        await t.sql(
          `select score from ranking_placements
            where user_id = $1 and media_item_id = $2 and kind = $3::placement_kind
              and ($4::uuid is null or watch_event_id = $4)
            order by created_at limit 1`,
          [user, item, kind, watchId],
        )
      ).rows[0].score,
    );

  const watchCount = async (item) =>
    (
      await t.sql(
        `select count(*)::int as n from watch_events where user_id = $1 and media_item_id = $2`,
        [user, item],
      )
    ).rows[0].n;

  /** Watch 1 ranked `fine`, then a rewatch re-ranked `loved`: two opinions, two posts. */
  const twoWatches = async (title) => {
    await anchors(3, 'loved');
    await anchors(3, 'fine');
    const film = await movie(title);
    await t.rankToCompletion(film, 'fine', async (pivot) => pivot);
    const firstScore = await liveScore(film);
    const logged = await call(`log_rewatch($1, $2, current_date, 'today_default')`, [await op(), film]);
    await finish(
      await one(t.db, `select rank_again($1, 'loved', $2, true, $3) as r`, [
        film,
        await op(),
        logged.watch_event_id,
      ]),
      film,
    );
    const secondScore = await liveScore(film);
    assert.notEqual(secondScore, firstScore, 'the fixture did not move the score');
    return { film, firstScore, secondScore, watch2: logged.watch_event_id };
  };

  it('keeps watch 1 at its score after watch 2 is re-ranked, and watch 2 at its own', async () => {
    const { film, firstScore, secondScore } = await twoWatches('Heat');

    const [firstPost, secondPost] = await posts(film);
    const rows = await scores([firstPost.id, secondPost.id]);
    const byId = new Map(rows.map((r) => [r.event_id, r]));

    assert.equal(Number(byId.get(firstPost.id).score), firstScore, 'watch 1 took the new score');
    assert.equal(Number(byId.get(secondPost.id).score), secondScore, 'watch 2 lost its own score');
    assert.equal(byId.get(secondPost.id).watch_number, 2, 'the rewatch is not the 2nd watch');
    // No position or movement leaves the function.
    assert.deepEqual(Object.keys(rows[0]).sort(), ['bucket', 'event_id', 'score', 'watch_number']);
  });

  const postScores = async (film) =>
    Promise.all(
      (await posts(film)).map(async (p) => {
        const row = (await scores([p.id]))[0];
        return row ? Number(row.score) : Number(p.payload.score);
      }),
    );

  const correct = async (film, bucket) =>
    finish(
      await one(t.db, `select rank_rebucket($1, $2, $3) as r`, [film, bucket, await op()]),
      film,
    );

  const rewatch = async (film, bucket) => {
    const logged = await call(`log_rewatch($1, $2, current_date, 'today_default')`, [await op(), film]);
    await finish(
      await one(t.db, `select rank_again($1, $2, $3, true, $4) as r`, [
        film,
        bucket,
        await op(),
        logged.watch_event_id,
      ]),
      film,
    );
    return logged.watch_event_id;
  };

  /**
   * The founder's canonical rule (2026-09-21), end to end:
   * Watch 1 → Watch 2 → pure rerank → Watch 3 → second pure rerank.
   */
  it('moves only the latest watch on a pure rerank, and freezes it once another is logged', async () => {
    const { film, firstScore, secondScore } = await twoWatches('Latest follows, earlier freezes');

    // Pure rerank 1: the latest watch (2) follows; watch 1 stays; nothing is created.
    await correct(film, 'not_for_me');
    const afterFirstFix = await liveScore(film);
    assert.notEqual(afterFirstFix, secondScore, 'the correction did not move the current score');
    assert.equal(await watchCount(film), 2, 'a correction logged a viewing');
    let scoresNow = await postScores(film);
    assert.equal(scoresNow.length, 2, 'a correction posted');
    assert.equal(scoresNow[0], firstScore, 'watch 1 moved');
    assert.equal(scoresNow[1], afterFirstFix, 'watch 2 did not follow the correction');

    // Watch 3: a real watch, one new post; watch 2 is now frozen at the corrected score.
    await rewatch(film, 'fine');
    const thirdScore = await liveScore(film);
    assert.equal(await watchCount(film), 3);
    scoresNow = await postScores(film);
    assert.equal(scoresNow.length, 3);
    assert.deepEqual(scoresNow.slice(0, 2), [firstScore, afterFirstFix]);
    assert.equal(scoresNow[2], thirdScore);

    // Pure rerank 2: only watch 3 follows.
    await correct(film, 'loved');
    const afterSecondFix = await liveScore(film);
    assert.equal(await watchCount(film), 3, 'the second correction logged a viewing');
    scoresNow = await postScores(film);
    assert.equal(scoresNow.length, 3, 'the second correction posted');
    assert.deepEqual(scoresNow, [firstScore, afterFirstFix, afterSecondFix]);
  });

  it('moves the one post of a single-watch title on a pure rerank', async () => {
    await anchors(3, 'loved');
    await anchors(3, 'fine');
    const film = await movie('Seen once, then corrected');
    await t.rankToCompletion(film, 'fine', async (pivot) => pivot);

    await correct(film, 'loved');
    const [post, ...more] = await posts(film);
    assert.equal(more.length, 0, 'a correction posted');
    assert.equal(Number(post.payload.score), await liveScore(film));
    assert.equal(post.payload.bucket, 'loved');
    assert.equal(await watchCount(film), 1);
  });

  it('agrees with the ledger row Watch History reads for each watch', async () => {
    const { film, watch2 } = await twoWatches('One number per watch');
    const [firstPost, secondPost] = await posts(film);
    const byId = new Map((await scores([firstPost.id, secondPost.id])).map((r) => [r.event_id, r]));

    assert.equal(Number(byId.get(firstPost.id).score), await placementScore(film, 'first'));
    assert.equal(
      Number(byId.get(secondPost.id).score),
      await placementScore(film, 'rewatch', watch2),
    );
  });

  it('returns nothing for a single-viewing title — its live score is its score', async () => {
    const film = await movie('Seen once');
    await t.rankToCompletion(film, 'loved', async (pivot) => pivot);
    const [post] = await posts(film);
    assert.deepEqual(await scores([post.id]), []);
  });

  it('shows another account nothing for a post it cannot see', async () => {
    await t.sql(`update profiles set visibility = 'private' where id = $1`, [user]);
    await anchors(2, 'loved');
    const film = await movie('Private rewatch');
    await t.rankToCompletion(film, 'loved', async (pivot) => pivot);
    await call(`log_rewatch($1, $2, current_date, 'today_default')`, [await op(), film]);

    const ids = (await posts(film)).map((p) => p.id);
    assert.deepEqual(await scores(ids, stranger), []);
    assert.ok((await scores(ids, user)).length > 0, 'the owner lost their own scores');
  });

  it('refuses more than fifty ids', async () => {
    const ids = await Promise.all(Array.from({ length: 51 }, () => op()));
    await assert.rejects(() => scores(ids), /at most 50/);
  });
});

// ---------------------------------------------------------------------------
// B401 R (2026-12-15): another viewing beside a reviewed, discussed original.
//
// Expected GREEN on f71b42c: it pins the server contract the client change relies on (one
// private viewing per operation, its own post, the original untouched). A TARGET red is a
// finding; a SETUP red is a fixture or harness problem, not the behaviour under test.
// Fictional users and titles only.

describe('B401 R: another viewing beside a reviewed, discussed original', () => {
  const REVIEW = 'B401 fixture review: the twist at the end.';
  const PRIVATE_NOTE = 'B401 fixture private note: better the second time.';
  const COMMENT = 'B401 fixture comment.';

  const rows = async (sql, params) => (await t.sql(sql, params)).rows;
  const byId = (list) => [...list].sort((a, b) => String(a.id).localeCompare(String(b.id)));
  const flat = (discussion) => Object.values(discussion).flat();

  const feedEvents = async (film) =>
    byId(
      (
        await rows(
          `select to_jsonb(fe) as r from feed_events fe where fe.actor_id = $1 and fe.media_item_id = $2`,
          [user, film],
        )
      ).map((x) => x.r),
    );

  const viewings = async (film) =>
    byId(
      await rows(
        `select id, note, watched_on::text as watched_on from watch_events where user_id = $1 and media_item_id = $2`,
        [user, film],
      ),
    );

  const companionsOf = async (watchId) =>
    (
      await rows(
        `select companion_id from watch_event_companions where watch_event_id = $1 order by 1`,
        [watchId],
      )
    ).map((x) => x.companion_id);

  /** The review as readers get it, through `public_notes`. */
  const review = async (film) =>
    (await rows(`select * from public_notes($1::uuid[], $2::uuid[], 50)`, [[user], [film]])).map((r) => ({
      user_id: r.user_id,
      media_item_id: r.media_item_id,
      note: r.note,
      has_spoilers: r.has_spoilers,
    }));

  /** Every readable row tied to a post by `feed_event_id`: reactions, comments and the like. */
  const discussion = async (eventId) => {
    const tables = (
      await rows(
        `select distinct table_name::text as name from information_schema.columns
          where table_schema = 'public' and column_name = 'feed_event_id'
            and has_table_privilege(format('%I.%I', table_schema, table_name), 'SELECT')
          order by 1`,
      )
    ).map((x) => x.name);
    const out = {};
    for (const name of tables) {
      const found = await rows(
        `select to_jsonb(x) as r from public."${name.replaceAll('"', '""')}" x where x.feed_event_id = $1`,
        [eventId],
      );
      out[name] = found.map((x) => JSON.stringify(x.r)).sort();
    }
    return out;
  };

  it('saves one private viewing with its own post, and leaves the original post, review, score and discussion as they were', async () => {
    // SETUP: watch 1 logged with a public spoiler review and ranked; a friend loves it and replies.
    await anchors(3, 'loved');
    await anchors(3, 'fine');
    const film = await movie('B401 Fixture Film');
    await call(`log_watched($1, $2, null, $3, 'public'::note_visibility, true)`, [await op(), film, REVIEW]);
    await t.rankToCompletion(film, 'fine', async (pivot) => pivot);

    const firstViewings = await viewings(film);
    assert.equal(firstViewings.length, 1, 'SETUP: the original is not exactly one viewing');
    const [firstWatch] = firstViewings;
    const originalPosts = (await feedEvents(film)).filter((e) => e.type === 'title_ranked');
    assert.equal(originalPosts.length, 1, 'SETUP: the original viewing has no single ranked post');
    const [original] = originalPosts;
    assert.deepEqual(
      (await review(film)).map((r) => [r.note, r.has_spoilers]),
      [[REVIEW, true]],
      'SETUP: the title has no public spoiler review',
    );

    await t.actAs(friend);
    try {
      await call(`set_reaction($1, $2, 'love')`, [await op(), original.id]);
      await call(`add_comment($1, $2, $3, false)`, [await op(), original.id, COMMENT]);
    } finally {
      await t.actAs(user);
    }

    const before = {
      events: await feedEvents(film),
      review: await review(film),
      discussion: await discussion(original.id),
      firstCompanions: await companionsOf(firstWatch.id),
    };
    const said = flat(before.discussion).join('\n');
    assert.ok(
      said.includes('"love"') && said.includes(COMMENT),
      'SETUP: the reaction and comment are not readable by the author',
    );

    // ACT: one band press, retried with the same operation (double submit or network retry),
    // then the comparisons for that viewing.
    const operation = await op();
    const press = () =>
      call(`log_rewatch_with_details($1, $2, current_date, 'today_default', $3, $4)`, [
        operation,
        film,
        PRIVATE_NOTE,
        [friend],
      ]);
    const first = await press();
    let retried;
    try {
      retried = await press();
    } catch (error) {
      assert.fail(`TARGET: retrying the same operation failed: ${error.message}`);
    }
    assert.equal(retried?.watch_event_id, first?.watch_event_id, 'TARGET: the retry saved another viewing');

    const afterLog = await viewings(film);
    assert.equal(afterLog.length, 2, 'TARGET: not exactly one new viewing');
    const second = afterLog.find((w) => w.id !== firstWatch.id);
    assert.equal(second.id, first.watch_event_id, 'TARGET: the new viewing is not the one returned');
    assert.equal(second.note, PRIVATE_NOTE, 'TARGET: the new viewing lost its own note');
    assert.deepEqual(await companionsOf(second.id), [friend], 'TARGET: the new viewing lost its companion');

    await finish(
      await one(t.db, `select rank_again($1, 'loved', $2, true, $3) as r`, [film, await op(), second.id]),
      film,
    );

    // TARGET: the original post, review, score and discussion are exactly as they were.
    const events = await feedEvents(film);
    const known = new Set(before.events.map((e) => e.id));
    assert.deepEqual(events.filter((e) => known.has(e.id)), before.events, 'TARGET: an original post changed');
    const added = events.filter((e) => !known.has(e.id));
    const newPosts = added.filter((e) => e.type === 'title_ranked');
    assert.equal(
      newPosts.length,
      1,
      `TARGET: expected one new ranked post; new events: ${added.map((e) => e.type).join(', ') || 'none'}`,
    );
    const [post] = newPosts;
    assert.equal(post.payload?.watch_event_id, second.id, 'TARGET: the new post does not name the new viewing');
    assert.equal(post.payload?.again, true, 'TARGET: the new post is not marked as a rewatch');
    for (const e of added) {
      const text = JSON.stringify(e);
      assert.ok(
        !text.includes(REVIEW) && !text.includes(PRIVATE_NOTE),
        `TARGET: a new ${e.type} event carries the review or the private note`,
      );
    }
    assert.deepEqual(await review(film), before.review, 'TARGET: the title review changed');
    assert.deepEqual(await discussion(original.id), before.discussion, 'TARGET: the original discussion changed');
    assert.deepEqual(
      flat(await discussion(post.id)).filter((r) => r.includes(COMMENT) || r.includes('"love"')),
      [],
      'TARGET: the original discussion was copied to the new post',
    );
    assert.deepEqual(
      (await viewings(film)).find((w) => w.id === firstWatch.id),
      firstWatch,
      'TARGET: the original viewing changed',
    );
    assert.deepEqual(
      await companionsOf(firstWatch.id),
      before.firstCompanions,
      'TARGET: the original viewing gained or lost companions',
    );

    // TARGET: under RLS (t.asUser; t.actAs only sets claims, with owner bypass) the owner reads
    // the private note and no other reader does, the tagged friend included.
    const noteAs = async (viewer) => {
      let notes = [];
      await t.asUser(viewer, async () => {
        try {
          notes = (await rows(`select note from watch_events where id = $1`, [second.id])).map((r) => r.note);
        } catch (error) {
          if (!/permission denied/i.test(String(error?.message))) throw error;
        }
      });
      return notes;
    };
    assert.deepEqual(await noteAs(user), [PRIVATE_NOTE], 'TARGET: the owner cannot read their own note');
    for (const viewer of [friend, stranger]) {
      assert.ok(!(await noteAs(viewer)).includes(PRIVATE_NOTE), 'TARGET: another reader can read the private note');
    }

    // TARGET: under RLS the friend still sees the original review and each post's own score.
    await t.asUser(friend, async () => {
      assert.deepEqual(await review(film), before.review, 'TARGET: the friend no longer sees the review as it was');
      const scored = new Map(
        (await rows(`select * from feed_watch_scores($1::uuid[])`, [[original.id, post.id]])).map((r) => [
          r.event_id,
          r,
        ]),
      );
      assert.equal(
        Number(scored.get(original.id)?.score),
        Number(original.payload.score),
        'TARGET: the original post lost its frozen score',
      );
      assert.equal(scored.get(post.id)?.watch_number, 2, 'TARGET: the new post is not the 2nd watch');
      assert.notEqual(
        Number(scored.get(post.id)?.score),
        Number(original.payload.score),
        'SETUP: the fixture did not move the score',
      );
    });

    await t.actAs(user);
    await call('set_watch_details($1, $2, $3, $4)', [await op(), second.id, 'Edited later', []]);
    assert.deepEqual(await companionsOf(second.id), []);
    const replay = await press();
    assert.equal(replay.watch_event_id, second.id);
    assert.equal((await viewings(film)).find((w) => w.id === second.id)?.note, 'Edited later');
    assert.deepEqual(await companionsOf(second.id), [], 'retry restored a removed companion');
  });
});
