import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { createTestDb } from './harness.mjs';

test('one New Year invitation per active opted-in profile without a current goal', async () => {
  const t = await createTestDb();
  try {
    const sql = await readFile(new URL('../backfills/goal-reminder-2027.sql', import.meta.url), 'utf8');
    const dry = async (query) => (await t.sql(query)).rows[0];
    const liveFixture = sql.replace('false as approved', 'true as approved')
      .replace('now() as instant', "timestamptz '2027-01-02 15:00Z' as instant");
    const users = [];
    for (const username of ['newreader', 'returning', 'moviegoal', 'seasongoal', 'muted', 'older']) {
      users.push(await t.createUser({ username }));
    }
    const [fresh, returning, movie, season, muted, older] = users;
    await t.sql(`insert into watch_goals(user_id,year,category,target) values
      ($1,2026,'movies',25), ($2,2027,'movies',24), ($3,2027,'tv_seasons',12)`,
      [returning, movie, season]);
    await t.sql("insert into notification_preferences values ($1,'awards',false)", [muted]);
    await t.sql(`insert into device_tokens(user_id,token,platform,proactive_version) values
      ($1,'test-new','android',3), ($1,'test-old','ios',2), ($2,'test-earlier','android',2),
      ($3,'test-muted','ios',3), ($4,'test-return','ios',3)`, [fresh,older,muted,returning]);
    assert.deepEqual(await dry(sql), {eligible:3, reachable:2, filed:0, queued:0});
    assert.equal((await dry(liveFixture.replace('2027-01-02','2027-02-02'))).filed,0);
    assert.deepEqual(await dry(liveFixture), {eligible:3, reachable:2, filed:3, queued:2});
    assert.deepEqual(await dry(liveFixture), {eligible:0, reachable:0, filed:0, queued:0});
    const {rows} = await t.sql("select id,recipient_id from notifications where type='goal_reminder_2027'");
    assert.deepEqual(rows.map(r => r.recipient_id).sort(), [fresh,returning,older].sort());
    const claim = (await t.sql('select claim_push_batch(20) jobs')).rows[0].jobs;
    assert.equal(claim.filter(j => j.type === 'goal_reminder_2027').length,2);
    // Keep the wall clock deterministic in this isolated in-memory database.
    const fn = (await t.sql("select pg_get_functiondef('goal_reminder_devices_2027(uuid[])'::regprocedure) as code")).rows[0].code;
    await t.sql(fn.replaceAll('now()', "timestamptz '2027-01-02 15:00Z'"));
    const allowed = async () => (await t.sql('select token from goal_reminder_devices_2027($1::uuid[])',
      [rows.map(r => r.id)])).rows.map(r=>r.token).sort();
    assert.deepEqual(await allowed(),['test-new','test-return']);
    await t.sql("insert into watch_goals(user_id,year,category,target) values ($1,2027,'movies',12)",[fresh]);
    await t.sql("insert into notification_preferences values ($1,'awards',false)", [returning]);
    assert.deepEqual(await allowed(),[]);
    assert.equal((await t.sql("select has_function_privilege('authenticated','goal_reminder_devices_2027(uuid[])','EXECUTE') ok")).rows[0].ok,false);
  } finally {
    await t.close();
  }
});
