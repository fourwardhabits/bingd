import { strict as assert } from 'node:assert';
import { after, before, describe, it } from 'node:test';

import { createTestDb } from './harness.mjs';

/**
 * **A manual removal inside the open window corrects its post** (B1225 W, 20261225000100).
 *
 * The window is the existing fixed one, from the post's `started_at`, which a ranking and a
 * save share: `[started_at, started_at + _activity_session_window())` on the database clock.
 * Inside it, an explicit `set_watchlist(false)` that removed a row takes the title out of
 * the same post: count, split, leader, the rail (`feed_group_previews`) and View all
 * (`watchlist_group_titles`), read here as other signed-in accounts read them. The post keeps
 * its id, its times and everything that points at it, and nothing is inserted, so nothing
 * can notify. After 30:00 the old rule holds: the post outlives the row.
 *
 * Boundaries are exact: `at()` moves the actor's clock and writes in **one transaction**, so
 * `now()` is a single instant and 29:59 / 30:00 are measured to the microsecond.
 */
const MIGRATION = '20261225000100_watchlist_removal_corrects_open_window.sql';

describe(`a manual removal inside the open window corrects its post (${MIGRATION})`, () => {
  let t;
  let follower;
  let stranger;
  let tmdb = 97000;
  let windowSeconds;

  before(async () => {
    t = await createTestDb();
    follower = await t.createUser({ username: 'wc_follower' });
    stranger = await t.createUser({ username: 'wc_stranger' });
    const { rows } = await t.sql(
      `select extract(epoch from _activity_session_window())::integer as seconds`,
    );
    windowSeconds = Number(rows[0].seconds);
  });

  after(async () => t.close());

  const uuid = async () => (await t.sql(`select gen_random_uuid() as id`)).rows[0].id;
  const film = async (title) => t.createMovie(title, (tmdb += 1));

  /** A fresh actor per case, so no window opened by one case is joined by another. */
  let n = 0;
  const actor = async () => {
    n += 1;
    const id = await t.createUser({ username: `wc_actor_${n}` });
    await t.actAs(id);
    return id;
  };

  const call = async (sql, params) => {
    const { rows } = await t.sql(`select ${sql} as result`, params);
    return rows[0].result;
  };
  const add = async (mediaItemId, operationId) =>
    call(`set_watchlist($1, $2, true)`, [operationId ?? (await uuid()), mediaItemId]);
  const remove = async (mediaItemId, operationId) =>
    call(`set_watchlist($1, $2, false)`, [operationId ?? (await uuid()), mediaItemId]);

  const setConfig = (key, value) =>
    t.sql(
      `insert into app_config (key, value) values ($1, $2::jsonb)
       on conflict (key) do update set value = excluded.value`,
      [key, JSON.stringify(value)],
    );

  /** The actor's grouped-post rows, oldest first. */
  const posts = async (actorId) =>
    (
      await t.sql(
        `select id, type, media_item_id, payload
           from feed_events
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

  /** Where the post sits and the time it prints, as text, to the microsecond. */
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

  /** The same, relative to the post's own anchor: unchanged by `at()` moving the clock. */
  const shape = async (eventId) =>
    (
      await t.sql(
        `select id, type, media_item_id, causal_step, payload - 'started_at' - 'last_activity_at' as payload,
                (causal_at - coalesce((payload ->> 'started_at')::timestamptz, created_at))::text
                  as causal_from_anchor,
                (created_at - coalesce((payload ->> 'started_at')::timestamptz, created_at))::text
                  as created_from_anchor,
                ((payload ->> 'last_activity_at')::timestamptz
                  - coalesce((payload ->> 'started_at')::timestamptz, created_at))::text
                  as last_from_anchor
           from feed_events where id = $1`,
        [eventId],
      )
    ).rows[0];

  /** Physical membership: what dedup and undo read. It is never deleted by a correction. */
  const members = async (eventId) =>
    (
      await t.sql(
        `select media_item_id from feed_watchlist_titles where event_id = $1 order by id`,
        [eventId],
      )
    ).rows.map((r) => r.media_item_id);
  const membershipRows = async (actorId, mediaItemId) =>
    Number(
      (
        await t.sql(
          `select count(*)::integer as n from feed_watchlist_titles
            where actor_id = $1 and media_item_id = $2`,
          [actorId, mediaItemId],
        )
      ).rows[0].n,
    );
  const saved = async (actorId, mediaItemId) =>
    (
      await t.sql(`select 1 from watchlist where user_id = $1 and media_item_id = $2`, [
        actorId,
        mediaItemId,
      ])
    ).rows.length === 1;

  /** Rows that are not award or goal side effects (those belong to Queue Dragon, not W). */
  const activityRows = async (actorId) =>
    Number(
      (
        await t.sql(
          `select count(*)::integer as n from feed_events
            where ($1::uuid is null or actor_id = $1)
              and type not in ('award_earned', 'goal_completed')`,
          [actorId ?? null],
        )
      ).rows[0].n,
    );

  /**
   * Every row anywhere that points at the post by a foreign key: reactions, comments,
   * notifications, presented posts, physical membership. Discovered from the catalogue, so
   * a table added later is covered without this file knowing its name.
   */
  const referencing = async (eventId) => {
    const { rows: keys } = await t.sql(
      `select c.conrelid::regclass::text as tbl, a.attname as col
         from pg_constraint c
         join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
        where c.contype = 'f'
          and c.confrelid = 'public.feed_events'::regclass
          and cardinality(c.conkey) = 1
        order by 1, 2`,
    );
    const counts = {};
    for (const { tbl, col } of keys) {
      const column = `"${String(col).replaceAll('"', '""')}"`;
      const { rows } = await t.sql(
        `select count(*)::integer as n from ${tbl} where ${column} = $1`,
        [eventId],
      );
      counts[`${tbl}.${col}`] = Number(rows[0].n);
    }
    return counts;
  };

  /** A read as another signed-in account, through what the app calls; back to `me` after. */
  const as = async (viewer, me, read) => {
    try {
      return await t.asUser(viewer, async () => {
        await t.actAs(viewer);
        return read();
      });
    } finally {
      await t.actAs(me);
    }
  };
  const viewAll = (viewer, me, eventId) =>
    as(viewer, me, async () =>
      (
        await t.sql(`select media_item_id from watchlist_group_titles($1) order by ordinal`, [
          eventId,
        ])
      ).rows.map((r) => r.media_item_id),
    );
  const rail = (viewer, me, eventId) =>
    as(viewer, me, async () =>
      (
        await t.sql(
          `select media_item_id, action from feed_group_previews(array[$1::uuid])
            order by ordinal`,
          [eventId],
        )
      ).rows.map((r) => `${r.media_item_id}:${r.action}`),
    );
  const readable = (viewer, me, eventId) =>
    as(
      viewer,
      me,
      async () => (await t.sql(`select id from feed_events where id = $1`, [eventId])).rows.length,
    );

  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const lit = (id) => {
    assert.match(String(id), UUID);
    return `'${id}'::uuid`;
  };

  /**
   * **One instant.** Moves every time of the actor's (posts, their payload times, their
   * saves) so that `eventId`'s window opened exactly `seconds` ago, then, in the same
   * transaction, calls `set_watchlist` as the actor. `now()` cannot move in between.
   * Without `mediaItemId` it only moves the clock.
   */
  const at = async ({ actorId, eventId, seconds, mediaItemId, present = false }) => {
    assert.ok(Number.isInteger(seconds) && seconds >= 0);
    const write = mediaItemId
      ? `perform set_watchlist(${lit(await uuid())}, ${lit(mediaItemId)}, ${present ? 'true' : 'false'});`
      : '';
    await t.sql(`do $at$
declare
  v_delta interval;
begin
  select coalesce((e.payload ->> 'started_at')::timestamptz, e.created_at)
           - (now() - make_interval(secs => ${seconds}))
    into strict v_delta
    from feed_events e
   where e.id = ${lit(eventId)};
  update feed_events
     set created_at = created_at - v_delta,
         causal_at = causal_at - v_delta,
         payload = payload
           || case when payload ? 'started_at'
                   then jsonb_build_object('started_at',
                          (payload ->> 'started_at')::timestamptz - v_delta)
                   else '{}'::jsonb end
           || case when payload ? 'last_activity_at'
                   then jsonb_build_object('last_activity_at',
                          (payload ->> 'last_activity_at')::timestamptz - v_delta)
                   else '{}'::jsonb end
   where actor_id = ${lit(actorId)};
  update feed_watchlist_titles set added_at = added_at - v_delta where actor_id = ${lit(actorId)};
  ${write}
end
$at$`);
  };

  describe('the window', () => {
    it('is the existing fixed session window: 30 minutes', () => {
      assert.equal(windowSeconds, 1800);
    });

    it('the migration is applied: the correction is a server function', async () => {
      const { rows } = await t.sql(
        `select to_regprocedure('public._watchlist_withdraw_save(uuid, uuid)') is not null as present,
                exists (select 1 from information_schema.columns
                         where table_schema = 'public' and table_name = 'feed_watchlist_titles'
                           and column_name = 'withdrawn_at') as column_present`,
      );
      assert.equal(rows[0].present, true);
      assert.equal(rows[0].column_present, true);
    });
  });

  describe('inside the window', () => {
    it('takes the title out of the same post: count, split, leader, rail and View all, as others read them', async () => {
      const me = await actor();
      const [a, b, c] = [await film('Arrival W'), await film('Sicario W'), await film('Enemy W')];
      await add(a);
      await add(b);
      await add(c);
      const [post] = await posts(me);
      assert.equal(post.media_item_id, c);
      assert.equal(post.payload.count, 3);
      assert.deepEqual(await viewAll(follower, me, post.id), [c, b, a], 'baseline read');
      const before = await stamp(post.id);
      const visibility = [
        await readable(follower, me, post.id),
        await readable(stranger, me, post.id),
      ];
      const refs = await referencing(post.id);

      assert.deepEqual(await remove(c), { status: 'ok' });

      const all = await posts(me);
      assert.equal(all.length, 1, 'still one post');
      assert.equal(all[0].id, post.id, 'the same post');
      assert.equal(all[0].type, 'watchlist_added');
      assert.equal(all[0].payload.count, 2);
      assert.equal(all[0].payload.saved, 2);
      assert.equal(all[0].payload.ranked, 0);
      assert.equal(all[0].media_item_id, b, 'the newest surviving title leads');
      assert.notEqual(all[0].payload.empty, true);
      assert.deepEqual(await stamp(post.id), before, 'same id, time and place: no bump');
      assert.deepEqual(await members(post.id), [a, b, c], 'physical membership kept');
      assert.equal(await saved(me, c), false);
      assert.deepEqual(await viewAll(follower, me, post.id), [b, a]);
      assert.deepEqual(await rail(follower, me, post.id), [`${b}:saved`, `${a}:saved`]);
      assert.deepEqual(
        [await readable(follower, me, post.id), await readable(stranger, me, post.id)],
        visibility,
        'who can read the post is unchanged',
      );
      assert.deepEqual(await referencing(post.id), refs, 'nothing pointing at it changed');
    });

    it('at 29:59 from the first save the window is open: the removal corrects', async () => {
      const me = await actor();
      const [a, b] = [await film('Heat W'), await film('Ronin W')];
      await add(a);
      await add(b);
      const [post] = await posts(me);

      await at({ actorId: me, eventId: post.id, seconds: windowSeconds - 1, mediaItemId: b });

      const after = await row(post.id);
      assert.equal(await saved(me, b), false);
      assert.equal(after.payload.count, 1);
      assert.equal(after.media_item_id, a);
      assert.deepEqual(await viewAll(follower, me, post.id), [a]);
    });

    it('at 30:00 the window has closed: the post outlives the row, exactly as before', async () => {
      const me = await actor();
      const [a, b] = [await film('Collateral W'), await film('Thief W')];
      await add(a);
      await add(b);
      const [post] = await posts(me);
      const before = await shape(post.id);

      await at({ actorId: me, eventId: post.id, seconds: windowSeconds, mediaItemId: b });

      assert.equal(await saved(me, b), false, 'the row itself is removed');
      assert.deepEqual(await shape(post.id), before, 'the post is history: untouched');
      assert.deepEqual(await viewAll(follower, me, post.id), [b, a]);
    });

    it('the window is fixed at the first save, not at the removed title’s own save', async () => {
      const me = await actor();
      const [a, b] = [await film('Drive W'), await film('Only God W')];
      await add(a);
      const [post] = await posts(me);
      await at({ actorId: me, eventId: post.id, seconds: 20 * 60 });
      await add(b);
      assert.deepEqual(await members(post.id), [a, b], 'b joined the open window');

      // b was saved ten minutes ago; the window it joined opened thirty minutes ago.
      await at({ actorId: me, eventId: post.id, seconds: windowSeconds, mediaItemId: b });

      assert.equal((await row(post.id)).payload.count, 2);
      assert.deepEqual(await viewAll(follower, me, post.id), [b, a]);
    });

    it('shares the window a ranking opened: 29:59 from the ranking corrects, 30:00 does not', async () => {
      const opened = async () => {
        const me = await actor();
        const ranked = await film(`Ranked first W ${n}`);
        const a = await film(`Saved after W ${n}`);
        const {
          rows: [ranking],
        } = await t.sql(
          `insert into feed_events (actor_id, type, media_item_id, payload, created_at, causal_at)
           values ($1, 'title_ranked', $2, '{"groupable": true}'::jsonb,
                   now() - interval '10 minutes', now() - interval '10 minutes')
           returning id`,
          [me, ranked],
        );
        await add(a);
        const [post] = (await posts(me)).filter((p) => p.type === 'watchlist_added');
        const { rows } = await t.sql(
          `select (p.payload ->> 'started_at')::timestamptz = r.created_at as shared
             from feed_events p, feed_events r where p.id = $1 and r.id = $2`,
          [post.id, ranking.id],
        );
        assert.equal(
          rows[0].shared,
          true,
          'activity sessions on: the save takes the window the ranking opened',
        );
        return { me, a, post, ranking: ranking.id };
      };

      const inside = await opened();
      const rankingBefore = await shape(inside.ranking);
      await at({
        actorId: inside.me,
        eventId: inside.post.id,
        seconds: windowSeconds - 1,
        mediaItemId: inside.a,
      });
      assert.equal((await row(inside.post.id)).payload.count, 0);
      assert.equal((await row(inside.post.id)).payload.empty, true);
      assert.deepEqual(await shape(inside.ranking), rankingBefore, 'the ranking is untouched');

      // a was saved twenty minutes ago; the shared window opened thirty minutes ago.
      const closed = await opened();
      await at({
        actorId: closed.me,
        eventId: closed.post.id,
        seconds: windowSeconds,
        mediaItemId: closed.a,
      });
      assert.equal((await row(closed.post.id)).payload.count, 1);
      assert.deepEqual(await viewAll(follower, closed.me, closed.post.id), [closed.a]);
    });
  });

  describe('undo and re-add', () => {
    it('a rapid undo puts the title back exactly: same post, same summary, no bump, no new row', async () => {
      const me = await actor();
      const [a, b, c] = [await film('Carol W'), await film('Brooklyn W'), await film('Room W')];
      await add(a);
      await add(b);
      await add(c);
      const [post] = await posts(me);
      const before = { stamp: await stamp(post.id), row: await row(post.id) };
      const rows = { mine: await activityRows(me), everyone: await activityRows(null) };
      const refs = await referencing(post.id);

      await remove(c);
      assert.equal((await row(post.id)).payload.count, 2, 'removed');
      await add(c);

      const restored = await row(post.id);
      assert.deepEqual(await stamp(post.id), before.stamp, 'no bump');
      assert.equal(restored.media_item_id, before.row.media_item_id);
      assert.deepEqual(restored.payload, before.row.payload, 'the whole summary is back');
      assert.deepEqual(await viewAll(follower, me, post.id), [c, b, a]);
      assert.equal(await saved(me, c), true);
      assert.equal(await activityRows(me), rows.mine, 'no post written');
      assert.equal(await activityRows(null), rows.everyone, 'no row written for anybody');
      assert.deepEqual(await referencing(post.id), refs, 'nothing new points at it');
    });

    it('a restore needs the title on the watchlist now: one removed meanwhile is not put back', async () => {
      const me = await actor();
      const [a, b] = [await film('Lock A W'), await film('Lock B W')];
      await add(a);
      await add(b);
      const [post] = await posts(me);
      await remove(b);

      // What a duplicate save reaches after waiting on the actor's keys while another device
      // removed the title (WG6): the activity writer, with no watchlist row behind it.
      await t.sql(`select _post_watchlist_activity($1, $2)`, [me, b]);

      assert.equal(await saved(me, b), false);
      assert.equal((await row(post.id)).payload.count, 1);
      assert.deepEqual(await viewAll(follower, me, post.id), [a]);
    });

    it('removing and re-adding again and again keeps one membership and one post', async () => {
      const me = await actor();
      const [a, b] = [await film('Moonlight W'), await film('Aftersun W')];
      await add(a);
      await add(b);
      const [post] = await posts(me);
      const before = await stamp(post.id);

      for (let round = 0; round < 3; round += 1) {
        await remove(b);
        assert.deepEqual(await viewAll(follower, me, post.id), [a]);
        await add(b);
        assert.deepEqual(await viewAll(follower, me, post.id), [b, a]);
      }

      assert.equal((await posts(me)).length, 1);
      assert.equal((await row(post.id)).payload.count, 2);
      assert.equal(await membershipRows(me, b), 1, 'announced once');
      assert.deepEqual(await stamp(post.id), before);
    });

    it('a re-add at 29:59 puts the title back; at 30:00 it reopens nothing', async () => {
      const open = await actor();
      const [a, b] = [await film('Past Lives W'), await film('Columbus W')];
      await add(a);
      await add(b);
      const [post] = await posts(open);
      await remove(b);
      await at({
        actorId: open,
        eventId: post.id,
        seconds: windowSeconds - 1,
        mediaItemId: b,
        present: true,
      });
      assert.equal((await row(post.id)).payload.count, 2);
      assert.deepEqual(await viewAll(follower, open, post.id), [b, a]);

      const late = await actor();
      const [c, d] = [await film('Tár W'), await film('Lydia W')];
      await add(c);
      await add(d);
      const [history] = await posts(late);
      await remove(d);
      await at({
        actorId: late,
        eventId: history.id,
        seconds: windowSeconds,
        mediaItemId: d,
        present: true,
      });
      assert.equal(await saved(late, d), true, 'the row is back');
      assert.equal((await posts(late)).length, 1, 'no second post');
      assert.equal((await row(history.id)).payload.count, 1, 'and the old post is not reopened');
      assert.deepEqual(await viewAll(follower, late, history.id), [c]);
    });
  });

  describe('an emptied post', () => {
    it('keeps its row, id, time, title and everything pointing at it; it has no member and count 0', async () => {
      const me = await actor();
      const a = await film('Nope W');
      await add(a);
      const [post] = await posts(me);
      const before = await stamp(post.id);
      const refs = await referencing(post.id);
      const visibility = [
        await readable(follower, me, post.id),
        await readable(stranger, me, post.id),
      ];
      const rows = await activityRows(null);

      await remove(a);

      const emptied = await row(post.id);
      assert.ok(emptied, 'the row survives');
      assert.equal(emptied.payload.count, 0);
      assert.equal(emptied.payload.empty, true);
      assert.equal(emptied.media_item_id, a, 'still about the title its conversation is about');
      assert.deepEqual(await stamp(post.id), before, 'no bump');
      assert.deepEqual(await viewAll(follower, me, post.id), []);
      assert.deepEqual(await rail(follower, me, post.id), []);
      assert.deepEqual(await referencing(post.id), refs, 'reactions, comments and links stay');
      assert.deepEqual(
        [await readable(follower, me, post.id), await readable(stranger, me, post.id)],
        visibility,
        'a deep link reads it exactly as before',
      );
      assert.equal(await activityRows(null), rows, 'nothing written, so nothing notifies');
    });

    it('a new save inside the window brings it back as the session’s post', async () => {
      const me = await actor();
      const [a, d] = [await film('Us W'), await film('Get Out W')];
      await add(a);
      const [post] = await posts(me);
      await remove(a);
      assert.equal((await row(post.id)).payload.empty, true);

      await add(d);

      const back = await row(post.id);
      assert.equal((await posts(me)).length, 1);
      assert.equal(back.payload.count, 1);
      assert.notEqual(back.payload.empty, true);
      assert.equal(back.media_item_id, d);
      assert.deepEqual(await viewAll(follower, me, post.id), [d]);
    });

    it('a catalogue delete of its last visible title keeps the post and its conversation', async () => {
      const me = await actor();
      const [a, x] = [await film('Withdrawn W'), await film('Delisted W')];
      await add(a);
      await add(x);
      const [post] = await posts(me);
      await remove(a);
      assert.equal((await row(post.id)).media_item_id, x);

      await t.sql(`delete from media_items where id = $1`, [x]);

      const kept = await row(post.id);
      assert.ok(kept, 'not cascaded away');
      assert.equal(kept.media_item_id, a);
      assert.equal(kept.payload.count, 0);
      assert.equal(kept.payload.empty, true);
    });
  });

  describe('what stays exactly as it was', () => {
    it('watching a title removes it automatically and leaves the post alone', async () => {
      const me = await actor();
      const [a, b] = [await film('Whiplash W'), await film('La La W')];
      await add(a);
      await add(b);
      const [post] = await posts(me);
      const before = await row(post.id);

      await call(`log_watched($1, $2, '2026-08-01', null)`, [await uuid(), a]);

      assert.equal(await saved(me, a), false);
      assert.deepEqual((await row(post.id)).payload, before.payload);
      assert.deepEqual(await viewAll(follower, me, post.id), [b, a]);

      // A manual removal now removes nothing, so it corrects nothing.
      await remove(a);
      assert.deepEqual(await viewAll(follower, me, post.id), [b, a]);
    });

    it('a removal that removes nothing, and a replayed removal, change nothing more', async () => {
      const me = await actor();
      const [a, b, never] = [
        await film('Zodiac W'),
        await film('Gone Girl W'),
        await film('Never saved W'),
      ];
      await add(a);
      await add(b);
      const [post] = await posts(me);

      await remove(never);
      assert.equal((await row(post.id)).payload.count, 2);

      const op = await uuid();
      assert.deepEqual(await remove(b, op), { status: 'ok' });
      assert.deepEqual(await remove(b, op), { status: 'already_applied' });
      await remove(b);
      assert.equal((await row(post.id)).payload.count, 1);
      assert.deepEqual(await viewAll(follower, me, post.id), [a]);
    });

    it('another account’s removal of the same title never touches this post', async () => {
      const me = await actor();
      const other = await actor();
      await t.actAs(me);
      const [a, b] = [await film('Shared A W'), await film('Shared B W')];
      await add(a);
      await add(b);
      const [mine] = await posts(me);

      await t.actAs(other);
      await add(a);
      const [theirs] = await posts(other);
      await remove(a);
      await t.actAs(me);

      assert.equal((await row(mine.id)).payload.count, 2);
      assert.deepEqual(await viewAll(follower, me, mine.id), [b, a]);
      assert.equal(await saved(me, a), true);
      assert.equal(
        (await row(theirs.id)).payload.empty,
        true,
        'their own post is theirs to correct',
      );
    });

    it('single-title mode keeps the old rule, and leaves a group made while grouping was on', async () => {
      const me = await actor();
      const [a, b, c] = [
        await film('Grouped A W'),
        await film('Grouped B W'),
        await film('Single C W'),
      ];
      await add(a);
      await add(b);
      const [group] = await posts(me);

      await setConfig('feed.watchlist_grouping_enabled', false);
      try {
        await remove(b);
        await add(c);
        await remove(c);
      } finally {
        await setConfig('feed.watchlist_grouping_enabled', true);
      }

      assert.equal((await row(group.id)).payload.count, 2);
      assert.deepEqual(await viewAll(follower, me, group.id), [b, a]);
      const single = (await posts(me)).find((p) => p.media_item_id === c);
      assert.ok(single, 'the single-title post outlives its row');
      assert.equal(single.payload.count, undefined);
      assert.equal(single.payload.empty, undefined);
    });

    it('the corrections switch off stops new corrections and undos, and keeps those made', async () => {
      const me = await actor();
      const [a, b, c] = [
        await film('Switch A W'),
        await film('Switch B W'),
        await film('Switch C W'),
      ];
      await add(a);
      await add(b);
      await add(c);
      const [post] = await posts(me);
      await remove(c);

      await setConfig('feed.watchlist_corrections_enabled', false);
      try {
        await remove(b);
        await add(c);
      } finally {
        await setConfig('feed.watchlist_corrections_enabled', true);
      }

      assert.equal((await row(post.id)).payload.count, 2);
      assert.deepEqual(await viewAll(follower, me, post.id), [b, a]);
      assert.equal(await saved(me, c), true);
    });

    it('no client can call the correction functions', async () => {
      const me = await actor();
      const a = await film('Guarded W');
      await add(a);
      const [post] = await posts(me);
      const calls = [
        [
          'public._watchlist_withdraw_save(uuid, uuid)',
          `select _watchlist_withdraw_save($1, $2)`,
          [me, a],
        ],
        [
          'public._watchlist_restore_save(uuid, uuid)',
          `select _watchlist_restore_save($1, $2)`,
          [me, a],
        ],
        ['public._watchlist_recount(uuid)', `select _watchlist_recount($1)`, [post.id]],
        ['public._watchlist_window_open(uuid)', `select _watchlist_window_open($1)`, [post.id]],
      ];
      for (const [signature, sql, params] of calls) {
        const { rows } = await t.sql(`select to_regprocedure($1) is not null as present`, [
          signature,
        ]);
        assert.equal(rows[0].present, true, `${signature} exists, so a refusal means something`);
        const error = await as(follower, me, () => t.errorFrom(sql, params));
        assert.ok(error, `${signature} must be refused to a signed-in client`);
        assert.match(String(error?.message ?? error), /permission denied/i);
      }
      assert.equal((await row(post.id)).payload.count, 1, 'and nothing was changed');
    });
  });
});
