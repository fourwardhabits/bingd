import assert from 'node:assert/strict';
import { it } from 'node:test';
import { createTestDb } from './harness.mjs';

it('resets one goal, preserves history, then counts the first new rewatch exactly once', async () => {
  const t = await createTestDb();
  try {
    const a = await t.createUser({ username: 'resetviewer' });
    const b = await t.createUser({ username: 'otherviewer' });
    const movie = await t.createMovie('Movie', 995873);
    await t.sql(
      "update app_config set value='true'::jsonb where key='goals.count_watch_events'",
    );
    const set = (target) =>
      t.asUser(a, () => t.sql("select set_watch_goal(2026,'movies',$1)", [target]));
    const log = () =>
      t.sql(
        "insert into watch_events(user_id,media_item_id,watched_on,basis) values($1,$2,'2026-12-28','reader')",
        [a, movie],
      );
    const list = (user) =>
      t.asUser(
        user,
        async () =>
          (await t.sql("select * from goal_watch_events where watched_on='2026-12-28'")).rows,
      );
    const count = async () =>
      (await t.sql("select _goal_qualifying_count($1,2026,'movies') n", [a])).rows[0].n;
    await set(10);
    await t.sql("insert into user_media(user_id,media_item_id,bucket) values($1,$2,'loved')", [
      a,
      movie,
    ]);
    await log();
    await set(7);
    assert.equal((await list(a)).length, 1);
    assert.equal((await list(b)).length, 0);
    await set(null);
    assert.equal((await list(a)).length, 0);
    await set(1);
    assert.equal(await count(), 0);
    await log();
    assert.equal(await count(), 1);
    assert.equal((await list(a)).length, 1);
    assert.equal(
      (await t.sql('select * from goal_completions where user_id=$1', [a])).rows.length,
      1,
    );
    await log();
    assert.equal(await count(), 1);
    assert.equal(
      (
        await t.sql('select * from watch_events where user_id=$1 and watched_on is not null', [
          a,
        ])
      ).rows.length,
      3,
    );
  } finally {
    await t.close();
  }
});

it('a movie reset leaves other years and TV alone and a retried clear preserves new logs', async () => {
  const t = await createTestDb();
  try {
    const a = await t.createUser({ username: 'twogoals' });
    const movie = await t.createMovie('Movie', 995875);
    const season = await t.createSeason(await t.createSeries('Show', 995876), 1, 'S1');
    await t.sql(
      "update app_config set value='true'::jsonb where key='goals.count_watch_events'",
    );
    const set = (category, target) =>
      t.asUser(a, () =>
        t.sql('select set_watch_goal(2026,$1::ranking_category,$2)', [category, target]),
      );
    const log = (item, on) =>
      t.sql(
        "insert into watch_events(user_id,media_item_id,watched_on,basis) values($1,$2,$3::date,'reader')",
        [a, item, on],
      );
    const count = async (year, category) =>
      (
        await t.sql('select _goal_qualifying_count($1,$2,$3::ranking_category) n', [
          a,
          year,
          category,
        ])
      ).rows[0].n;
    await set('tv_seasons', 40);
    await set('movies', 30);
    for (const id of [movie, season])
      await t.sql(
        "insert into user_media(user_id,media_item_id,bucket) values($1,$2,'loved')",
        [a, id],
      );
    await log(movie, '2025-10-18');
    await log(movie, '2026-12-28');
    await log(season, '2026-12-28');
    await set('movies', null);
    assert.equal(await count(2025, 'movies'), 1);
    assert.equal(await count(2026, 'movies'), 0);
    assert.equal(await count(2026, 'tv_seasons'), 1);
    await log(movie, '2026-12-28');
    await set('movies', null);
    await set('movies', 4);
    assert.equal(await count(2026, 'movies'), 1);
    await set('tv_seasons', null);
    assert.equal(await count(2026, 'tv_seasons'), 0);
    assert.equal(await count(2026, 'movies'), 1);
  } finally {
    await t.close();
  }
});
