import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createTestDbBefore } from './harness.mjs';
const read = (name) =>
  JSON.parse(
    readFileSync(
      new URL('../../src/features/awards/v2/' + name + '.json', import.meta.url),
      'utf8',
    ),
  );
const goals = read('goals');
const tracks = read('awards');
const migration = readdirSync(new URL('../migrations/', import.meta.url)).find((f) =>
  f.endsWith('_award_goal_families.sql'),
);
let t, fan, guest, baseline, saved;
const q = async (sql, ...args) => (await t.sql(sql, args)).rows;
const book = async (who, viewer = who) =>
  t.asRole(
    'authenticated',
    viewer,
    async () => (await q('select award_book_v2($1) b', who))[0].b,
  );
const ledger = async () =>
  q(
    'select award_key,tier_key,announced from award_unlocks where user_id=$1 order by 1,2',
    fan,
  );
const posts = async () =>
  q(
    "select id from feed_events where type='award_earned' and actor_id=$1 union all select id from notifications where type='award_earned' and recipient_id=$1 order by id",
    fan,
  );
let seq = 710000;
async function movie(who, genre = 'Comedy', date = '2022-01-01') {
  const id = await t.createMovie('goals' + seq, seq++);
  await q(
    'update media_items set genres=array[$1::text],release_date=$2 where id=$3',
    genre,
    date,
    id,
  );
  await q(
    "insert into user_media(user_id,media_item_id,bucket) values ($1,$2,'loved')",
    who,
    id,
  );
  return id;
}
before(async () => {
  t = await createTestDbBefore(migration);
  fan = await t.createUser({ username: 'awardsfan' });
  guest = await t.createUser({ username: 'newcomer' });
  for (let i = 0; i < 5; i++) await movie(fan);
  await t.asRole('authenticated', fan, () => q("select save_award_pins_v2(array['lol-mode'])"));
  baseline = await ledger();
  saved = await posts();
  await t.applyMigration(migration);
});
after(async () => t?.close());
test('upgrade is silent, retains pins and checks old wins by their original goals', async () => {
  assert.deepEqual(await ledger(), baseline);
  assert.deepEqual(await posts(), saved);
  await q("select _award_revoke_unsupported($1,array['movie-muncher','lol-mode'])", fan);
  const b = await book(fan);
  assert.equal(b.goalVersion, 3);
  assert.equal(b.legacy['lol-mode'], 1);
  assert.equal(b.earned['lol-mode'], 1);
  assert.deepEqual(b.pins, ['lol-mode']);
  assert.deepEqual((await book(fan, guest)).counts, {});
  assert.equal(Object.keys(b.counts).length, 100);
});
test('all 300 app goals agree with database and preserve tier identities', async () => {
  const rows = await q('select * from award_tiers');
  assert.equal(rows.length, 300);
  assert.equal(Object.keys(goals).length, 100);
  for (const a of tracks)
    for (const [i, k] of a.tierKeys.entries()) {
      const row = rows.find((r) => r.award_key === a.key && r.tier_key === k);
      assert.deepEqual(
        [row.prior_threshold, row.threshold],
        [a.targets[i], goals[a.key].targets[i]],
      );
    }
  const result = await q(
    `select count(*)::int n from award_tiers t cross join generate_series(-1,1) d
 where (_award_value_v3($1,award_key,tier_index,threshold,
  jsonb_build_object(award_key,threshold+d,award_key||':'||tier_index,threshold+d) ||
  case when award_key='two-screen-life' then jsonb_build_object('movie-muncher',300,'season-snacker',threshold+d) else '{}'::jsonb end)
  >=threshold)=(d>=0)`,
    fan,
  );
  assert.equal(result[0].n, 900);
  for (const [i, m] of goals['two-screen-life'].movieTargets.entries()) {
    const n = goals['two-screen-life'].targets[i];
    for (const delta of [-1, 0, 1]) {
      const [r] = await q(
        "select _award_value_v3($1,'two-screen-life',$2,$3,$4::jsonb) v",
        fan,
        i + 1,
        n,
        JSON.stringify({ 'movie-muncher': m + delta, 'season-snacker': n }),
      );
      assert.equal(Number(r.v), delta < 0 ? 0 : n);
    }
  }
});
test('fresh awards only at the new threshold, repeated processing stays quiet', async () => {
  for (let i = 0; i < 9; i++) await movie(guest, 'Horror');
  assert.equal((await book(guest)).earned['scream-snack'], undefined);
  const id = await movie(guest, 'Horror');
  assert.equal((await book(guest)).earned['scream-snack'], 1);
  await q("select _maybe_award_unlocks($1,array['movie-muncher','scream-snack'])", guest);
  const rows = await q(
    "select payload from notifications where recipient_id=$1 and payload->>'award'='scream-snack'",
    guest,
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0].payload.goal_version, 3);
  await q('delete from user_media where user_id=$1 and media_item_id=$2', guest, id);
  assert.equal((await book(guest)).earned['scream-snack'], undefined);
});
test('decade and genre totals measure depth, series counted once', async () => {
  const id = await t.createSeries('series', seq++);
  await q("update media_items set genres=array['Crime'] where id=$1", id);
  for (let i = 1; i <= 5; i++) {
    const m = await t.createSeason(id, i, 'part' + i);
    await q("update media_items set release_date='2014-03-01' where id=$1", m);
    await q(
      "insert into user_media(user_id,media_item_id,bucket) values ($1,$2,'loved')",
      guest,
      m,
    );
  }
  const [row] = await q('select _award_counts_v2($1) b', guest);
  assert.equal(row.b['genre-gremlin:1'], 2);
  assert.equal(row.b['genre-gremlin:2'], 1);
  assert.equal(row.b['genre-gremlin:3'], 0);
  assert.equal(row.b['decade-dipper:3'], 1);
  assert.equal(row.b['decade-depth:1'], 1);
  assert.equal(row.b['decade-depth:2'], 0);
});
