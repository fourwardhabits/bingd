import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { after, before, describe, it } from 'node:test';

import { createTestDb } from './harness.mjs';

/**
 * **Rolling back B1225 W** (`supabase/rollback/20261225000100_...down.sql`).
 *
 * Forward first, with real corrections in place (one shortened post, one emptied), then the
 * rollback as the one statement it is. Every withdrawn title must be a member again, every
 * post must keep its id and its time, and a removal inside the window must follow the old
 * rule again. Its own database, because it puts the old functions back.
 */
const ROLLBACK = new URL(
  '../rollback/20261225000100_watchlist_removal_corrects_open_window.down.sql',
  import.meta.url,
);

describe('rolling back 20261225000100', () => {
  let t;
  let follower;
  let tmdb = 97500;

  before(async () => {
    t = await createTestDb();
    follower = await t.createUser({ username: 'wcr_follower' });
  });

  after(async () => t.close());

  const uuid = async () => (await t.sql(`select gen_random_uuid() as id`)).rows[0].id;
  const film = async (title) => t.createMovie(title, (tmdb += 1));
  let n = 0;
  const actor = async () => {
    n += 1;
    const id = await t.createUser({ username: `wcr_actor_${n}` });
    await t.actAs(id);
    return id;
  };
  const call = async (sql, params) => {
    const { rows } = await t.sql(`select ${sql} as result`, params);
    return rows[0].result;
  };
  const add = async (mediaItemId) =>
    call(`set_watchlist($1, $2, true)`, [await uuid(), mediaItemId]);
  const remove = async (mediaItemId) =>
    call(`set_watchlist($1, $2, false)`, [await uuid(), mediaItemId]);
  const postOf = async (actorId) =>
    (
      await t.sql(
        `select id, type, media_item_id, payload from feed_events
          where actor_id = $1 and type in ('watchlist_added', 'ranking_batch')
          order by causal_at, id`,
        [actorId],
      )
    ).rows;
  const row = async (eventId) =>
    (
      await t.sql(`select id, type, media_item_id, payload from feed_events where id = $1`, [
        eventId,
      ])
    ).rows[0];
  const stamp = async (eventId) =>
    (
      await t.sql(
        `select id, causal_at::text as causal_at, causal_step, created_at::text as created_at,
                payload ->> 'started_at' as started_at,
                payload ->> 'last_activity_at' as last_activity_at
           from feed_events where id = $1`,
        [eventId],
      )
    ).rows[0];
  const viewAll = async (viewer, me, eventId) => {
    try {
      return await t.asUser(viewer, async () => {
        await t.actAs(viewer);
        const { rows } = await t.sql(
          `select media_item_id from watchlist_group_titles($1) order by ordinal`,
          [eventId],
        );
        return rows.map((r) => r.media_item_id);
      });
    } finally {
      await t.actAs(me);
    }
  };
  const exists = async (signature) =>
    (await t.sql(`select to_regprocedure($1) is not null as present`, [signature])).rows[0].present;

  it('puts every withdrawn title back, keeps every post and its time, and restores the old rule', async () => {
    const me = await actor();
    const [a, b, c] = [
      await film('Rollback A'),
      await film('Rollback B'),
      await film('Rollback C'),
    ];
    await add(a);
    await add(b);
    await add(c);
    const [post] = await postOf(me);
    await remove(c);
    assert.equal((await row(post.id)).payload.count, 2, 'forward: corrected');

    const other = await actor();
    const x = await film('Rollback X');
    await add(x);
    const [emptied] = await postOf(other);
    await remove(x);
    assert.equal((await row(emptied.id)).payload.empty, true, 'forward: emptied');

    await t.actAs(me);
    const stamps = { post: await stamp(post.id), emptied: await stamp(emptied.id) };

    await t.sql(readFileSync(ROLLBACK, 'utf8'));

    const back = await row(post.id);
    assert.equal(back.payload.count, 3);
    assert.equal(back.media_item_id, c, 'the leader it had before the correction');
    assert.deepEqual(await stamp(post.id), stamps.post, 'no bump');
    assert.deepEqual(await viewAll(follower, me, post.id), [c, b, a]);

    const drawn = await row(emptied.id);
    assert.equal(drawn.payload.count, 1);
    assert.equal(drawn.payload.empty, undefined, 'drawn again by every client');
    assert.equal(drawn.media_item_id, x);
    assert.deepEqual(await stamp(emptied.id), stamps.emptied);

    const { rows } = await t.sql(
      `select count(*)::integer as n from feed_watchlist_titles where withdrawn_at is not null`,
    );
    assert.equal(Number(rows[0].n), 0, 'no save is withdrawn');
    for (const signature of [
      'public._watchlist_withdraw_save(uuid, uuid)',
      'public._watchlist_restore_save(uuid, uuid)',
      'public._watchlist_recount(uuid)',
      'public._watchlist_window_open(uuid)',
      'public._watchlist_visible_post(uuid)',
      'public._watchlist_corrections_enabled()',
      'public._watchlist_keep_emptied_post(uuid, uuid, uuid)',
    ]) {
      assert.equal(await exists(signature), false, `${signature} is dropped`);
    }

    // The old rule: a removal inside the window keeps the title in the post.
    await remove(b);
    assert.equal((await row(post.id)).payload.count, 3);
    assert.deepEqual(await viewAll(follower, me, post.id), [c, b, a]);

    // And the rollback is safe to run again.
    await t.sql(readFileSync(ROLLBACK, 'utf8'));
    assert.equal((await row(post.id)).payload.count, 3);
    assert.deepEqual(await stamp(post.id), stamps.post);
  });
});
