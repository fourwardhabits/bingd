import { strict as assert } from 'node:assert';
import { after, before, beforeEach, describe, it } from 'node:test';

import { createTestDb } from './harness.mjs';

/**
 * **A grouped post never promises titles its reader cannot open** (founder report,
 * 2026-11-29; 20261203000200).
 *
 * "Abisola ranked Baby Driver + 1 more" listed Baby Driver alone: the other title had been
 * removed from her collection, which deletes its hidden `title_ranked`, and the stored
 * `payload.count` was never recounted. Each case here asserts the invariant directly: the
 * headline's count (what `sessionOf` reads) equals the rows `ranking_batch_titles` gives a
 * follower, for one-, two- and ten-title groups and at the window's edge.
 */
let t;
let user;
let friend;
let seq = 0;
let tmdb = 9_300_000;

before(async () => {
  t = await createTestDb();
  friend = await t.createUser({ username: 'gca_friend' });
});
after(async () => t?.close());

beforeEach(async () => {
  seq += 1;
  user = await t.createUser({ username: `gca_user_${seq}` });
  await t.sql(`insert into follows (follower_id, followee_id, state) values ($1, $2, 'approved')`, [
    friend,
    user,
  ]);
  await t.actAs(user);
});

const uuid = async () => (await t.sql(`select gen_random_uuid() as id`)).rows[0].id;
const call = async (sql, params) => (await t.sql(`select ${sql} as r`, params)).rows[0].r;

async function rank(name) {
  const id = await t.createMovie(`${name} ${seq}`, (tmdb += 1));
  await call(`log_title($1, $2, 'loved', $3::date, 'today_default'::watch_date_basis)`, [
    await uuid(),
    id,
    new Date().toISOString().slice(0, 10),
  ]);
  await t.rankToCompletion(id, 'loved', (pivot, subject) => subject);
  await call(`rank_group_note($1, $2)`, [await uuid(), id]);
  return id;
}

/** Removing a title from the collection, as the app does it: unrank, then unlog. */
async function remove(id) {
  await call(`rank_unrank($1, $2)`, [id, await uuid()]);
  await call(`unlog($1, $2)`, [await uuid(), id]);
}

/** Moves the actor's posts `minutes` into the past, window anchors included. */
async function age(minutes) {
  await t.sql(
    `update feed_events
        set created_at = created_at - make_interval(mins => $2::int),
            causal_at  = causal_at  - make_interval(mins => $2::int),
            payload = case when payload ? 'started_at'
                           then jsonb_set(payload, '{started_at}',
                                  to_jsonb((payload ->> 'started_at')::timestamptz - make_interval(mins => $2::int)))
                           else payload end
      where actor_id = $1`,
    [user, minutes],
  );
}

/** Every visible post, as a follower's Feed and sheet see it. */
async function posts() {
  const rows = await t.asUser(friend, async () => {
    const { rows: visible } = await t.sql(
      `select id, type, media_item_id, payload from feed_events where actor_id = $1 order by causal_at, id`,
      [user],
    );
    const out = [];
    for (const p of visible) {
      const sheet =
        p.type === 'ranking_batch'
          ? (await t.sql(`select media_item_id from ranking_batch_titles($1)`, [p.id])).rows.map((r) => r.media_item_id)
          : [];
      out.push({ ...p, sheet });
    }
    return out;
  });
  await t.actAs(user);
  return rows;
}

/** The headline's count as the client derives it: payload.count on a group, else one. */
const headlineCount = (p) => (typeof p.payload?.count === 'number' ? p.payload.count : 1);

function assertAgrees(list) {
  for (const p of list.filter((x) => x.type === 'ranking_batch')) {
    assert.equal(headlineCount(p), p.sheet.length, `post ${p.id} promises ${headlineCount(p)}, shows ${p.sheet.length}`);
    assert.ok(p.sheet.includes(p.media_item_id), 'the named title is one of the listed ones');
  }
}

describe('a grouped post and its expanded list agree', () => {
  it('the reported case: a two-title group after one title is removed reads as one', async () => {
    const baby = await rank('Baby Driver');
    const other = await rank('Other');
    let list = await posts();
    assert.equal(list.length, 1);
    assert.equal(headlineCount(list[0]), 2);

    await remove(other);
    list = await posts();
    assert.equal(list.length, 1);
    assert.equal(headlineCount(list[0]), 1, 'no "+ 1 more" over a list of one');
    assert.deepEqual(list[0].sheet, [baby]);
    assertAgrees(list);
  });

  it('renames the group when the title it named is the one removed', async () => {
    const baby = await rank('Baby Driver');
    const other = await rank('Other');
    let list = await posts();
    const named = list[0].media_item_id;
    await remove(named);
    list = await posts();
    assert.equal(headlineCount(list[0]), 1);
    assert.equal(list[0].media_item_id, named === baby ? other : baby);
    assertAgrees(list);
  });

  it('a one-title post is untouched by the recount', async () => {
    await rank('Alone');
    const list = await posts();
    assert.equal(list.length, 1);
    assert.equal(list[0].type, 'title_ranked');
    assert.equal(list[0].payload.count, undefined);
  });

  it('a ten-title group counts nine after one removal and ten before', async () => {
    const ids = [];
    for (let i = 0; i < 10; i += 1) ids.push(await rank(`Ten ${i}`));
    let list = await posts();
    assert.equal(list.length, 1);
    assert.equal(headlineCount(list[0]), 10);
    assertAgrees(list);

    await remove(ids[4]);
    list = await posts();
    assert.equal(headlineCount(list[0]), 9);
    assertAgrees(list);
  });

  it('at the window’s edge: a title at 30 minutes starts its own post, and removals stay local', async () => {
    const a = await rank('Edge A');
    await age(29);
    const b = await rank('Edge B'); // 29 minutes after A: joins
    let list = await posts();
    assert.equal(list.length, 1);
    assert.equal(headlineCount(list[0]), 2);
    await age(1);
    const c = await rank('Edge C'); // 30 minutes after A: a new post
    list = await posts();
    assert.equal(list.length, 2);
    assertAgrees(list);

    await remove(b);
    list = await posts();
    const group = list.find((p) => p.sheet.includes(a));
    assert.equal(headlineCount(group), 1);
    assert.ok(list.some((p) => p.media_item_id === c));
    assertAgrees(list);
  });

  it('a group emptied of every title is removed, like its standalone cards would be', async () => {
    const a = await rank('Gone A');
    const b = await rank('Gone B');
    await remove(a);
    await remove(b);
    assert.deepEqual(await posts(), []);
  });

  it('a group somebody reacted to keeps its card when emptied', async () => {
    const a = await rank('Kept A');
    const b = await rank('Kept B');
    const [group] = await posts();
    await t.sql(`insert into reactions (feed_event_id, user_id, kind) values ($1, $2, 'love')`, [
      group.id,
      friend,
    ]);
    await t.actAs(user);
    await remove(a);
    await remove(b);
    const rows = (await t.sql(`select id from feed_events where id = $1`, [group.id])).rows;
    assert.equal(rows.length, 1);
  });

  it('the one-time repair fixes a post that already disagrees, and moves nothing', async () => {
    await rank('Old A');
    const b = await rank('Old B');
    const [group] = await posts();
    // The state production is in: a member gone, the count never recounted.
    await t.sql(`alter table feed_events disable trigger feed_events_group_member_gone`);
    await t.sql(`delete from feed_events where presented_in = $1 and media_item_id = $2`, [group.id, b]);
    await t.sql(`alter table feed_events enable trigger feed_events_group_member_gone`);
    let [stale] = await posts();
    assert.equal(headlineCount(stale), 2);
    assert.equal(stale.sheet.length, 1);
    const causal = (await t.sql(`select causal_at from feed_events where id = $1`, [group.id])).rows[0].causal_at;

    await call(`_group_recount($1)`, [group.id]);
    [stale] = await posts();
    assert.equal(headlineCount(stale), 1);
    const causalAfter = (await t.sql(`select causal_at from feed_events where id = $1`, [group.id])).rows[0].causal_at;
    assert.equal(causalAfter.getTime(), causal.getTime());
  });
});

describe('the migration itself, as production will run it', () => {
  it('repairs a post that already disagrees when the migration file is applied', async () => {
    const { readFile } = await import('node:fs/promises');
    const { join, dirname } = await import('node:path');
    const { fileURLToPath } = await import('node:url');
    const dir = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');
    const migration = await readFile(join(dir, '20261203000200_a_group_that_counts_what_it_shows.sql'), 'utf8');

    // The production state before the fix: Abisola's "Baby Driver + 1 more" with one member gone.
    const baby = await rank('Baby Driver');
    const other = await rank('Other');
    const [group] = await posts();
    await t.sql(`alter table feed_events disable trigger feed_events_group_member_gone`);
    await t.sql(`delete from feed_events where presented_in = $1 and media_item_id = $2`, [group.id, other]);
    await t.sql(`alter table feed_events enable trigger feed_events_group_member_gone`);
    let [stale] = await posts();
    assert.equal(headlineCount(stale), 2);
    assert.deepEqual(stale.sheet, [baby]);
    const causal = (await t.sql(`select causal_at from feed_events where id = $1`, [group.id])).rows[0].causal_at;

    // Applying the migration (it is re-runnable) runs its one-time repair.
    await t.actAs(null);
    await t.exec(migration);
    await t.actAs(user);

    [stale] = await posts();
    assert.equal(headlineCount(stale), 1);
    assert.deepEqual(stale.sheet, [baby]);
    assertAgrees([stale]);
    const after = (await t.sql(`select causal_at from feed_events where id = $1`, [group.id])).rows[0].causal_at;
    assert.equal(after.getTime(), causal.getTime(), 'the repair moves no post');
  });

  it('rolls back cleanly with the rollback script', async () => {
    const { readFile } = await import('node:fs/promises');
    const { join, dirname } = await import('node:path');
    const { fileURLToPath } = await import('node:url');
    const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
    const sql = await readFile(join(root, 'docs', 'release', 'group-count', 'rollback-20261203000200.sql'), 'utf8');
    await t.actAs(null);
    await t.exec(sql);
    const fns = (await t.sql(`select proname from pg_proc where proname in ('_group_recount', '_group_member_gone')`)).rows;
    assert.equal(fns.length, 0);
    const triggers = (await t.sql(`select tgname from pg_trigger where tgname like '%group_member_gone'`)).rows;
    assert.equal(triggers.length, 0);
    // Grouping still works without it, exactly as before the fix.
    await t.actAs(user);
    await rank('After rollback A');
    await rank('After rollback B');
    const list = await posts();
    assert.equal(headlineCount(list.at(-1)), 2);
  });
});
