import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { createTestDb } from './harness.mjs';
test('Quick Add • replay, isolation, quiet history and independent rankings', async () => {
  const t = await createTestDb();
  try {
    const val = async (sql, args = []) =>
      (
        await t.sql(
          'select (' + sql.replace(/^count\(\*\)/, 'select count(*)') + ') as x',
          args,
        )
      ).rows[0].x;
    await t.sql(
      "insert into app_config(key,value) values ('ranking.backlog_enabled','true') on conflict(key) do update set value='true'",
    );
    const u = await t.createUser({ username: 'quicknew' });
    await t.actAs(u);
    const save = (k, ids, op) => val('quick_add($1,$2,$3::uuid[],auth.uid())', [op, k, ids]);
    const uuid = () => val('gen_random_uuid()');
    const film = await t.createMovie('Fargo', 850001);
    const show = await t.createSeries('Fargo', 850002);
    const s2 = await t.createSeries('History', 850003);
    const season = await t.createSeason(s2, 1, 'History 1');
    await t.sql("update media_items set release_date='2001-01-01' where id=any($1::uuid[])", [
      [film, show, s2],
    ]);
    await t.sql('insert into user_media(user_id,media_item_id) values($1,$2)', [u, season]);
    const op = await uuid();
    const result = await save('series', [show, show, s2], op);
    assert.deepEqual(result.added, [show]);
    assert.deepEqual(await save('series', [show, show, s2], op), result);
    assert.deepEqual((await save('series', [show], await uuid())).added, []);
    assert.deepEqual((await save('movie', [film], await uuid())).added, [film]);
    assert.equal(
      await val('count(*)::int from watch_events where user_id=$1 and watched_on is null', [u]),
      3,
    );
    assert.equal(await val('count(*)::int from feed_events where actor_id=$1', [u]), 0);
    assert.equal(await val("ranking_backlog('tv_shows')->'targets'->0->>'kind'"), 'series');
    await val("rank_backlog_start($1,'loved',$2)", [show, await uuid()]);
    assert.equal(await val("ranking_backlog('tv_shows')->>'total'"), '0');
    for (const cat of ['movies', 'tv_seasons'])
      assert.equal(await val("ranking_backlog($1)->>'total'", [cat]), '1');
    assert.equal(await val('count(*)::int from watch_events where user_id=$1', [u]), 3);
    const other = await t.createUser({ username: 'quicksecond' });
    await t.actAs(other);
    assert.deepEqual((await save('series', [show], op)).added, [show]);
    assert.equal(await val('claim_quick_add(auth.uid(),false)'), false);
    await assert.rejects(
      t.sql("select quick_add(gen_random_uuid(),'movie',$1::uuid[],$2)", [[film], u]),
    );
    await assert.rejects(save('movie', [show], await uuid()));
    await assert.rejects(save('series', [s2], op));
    for (const [kind, category] of [
      ['movie', 'movies'],
      ['series', 'tv_shows'],
    ]) {
      const account = await t.createUser({ username: 'bulk' + kind });
      await t.actAs(account);
      const batch = (
        await t.sql(`insert into media_items(kind,title,tmdb_id,provenance,release_date)
      select '${kind}', 'Sample '||n,-900000-n,'manual','2000-01-01' from generate_series(1,50)n returning id`)
      ).rows.map((r) => r.id);
      await t.sql('insert into watchlist(user_id,media_item_id) values ($1,$2)', [
        account,
        batch[5],
      ]);
      const place = async (id) => {
        let step = await val("rank_backlog_start($1,'loved',$2)", [id, await uuid()]);
        for (let i = 0; !step.done && i < 10; i++)
          step = await val('rank_answer($1,$2,$3)', [step.session_id, id, await uuid()]);
        assert.equal(step.done, true);
      };
      await save(kind, batch.slice(0, 3), await uuid());
      for (const id of batch.slice(0, 3)) await place(id);
      const posts = () => val('count(*)::int from feed_events where actor_id=auth.uid()');
      const ranks = () =>
        t.sql('select * from rankings where user_id=auth.uid() order by media_item_id');
      const pre = await posts(),
        before = (await ranks()).rows;
      assert.equal(before.length, 3);
      const request = await uuid();
      const receipt = await save(kind, batch, request);
      assert.equal(receipt.added.length, 47);
      assert.deepEqual(await save(kind, batch, request), receipt);
      assert.deepEqual((await ranks()).rows, before);
      assert.equal(await posts(), pre);
      assert.equal(await val('count(*)::int from watchlist where user_id=auth.uid()'), 0);
      assert.equal(await val("ranking_backlog($1)->>'total'", [category]), '47');
      await place(batch[3]);
      assert.equal(await val("ranking_backlog($1)->>'total'", [category]), '46');
      assert.equal(
        await val(
          'count(*)::int from watch_events where user_id=auth.uid() and watched_on is null',
        ),
        50,
      );
      assert.equal(await val('count(*)::int from watch_events where user_id=auth.uid()'), 50);
    }
  } finally {
    await t.close();
  }
});
