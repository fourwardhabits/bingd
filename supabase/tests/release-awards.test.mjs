import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createTestDbBefore } from './harness.mjs';
const read = (name) => readFileSync(new URL(name, import.meta.url), 'utf8');
const tracks = JSON.parse(read('../../src/features/awards/v2/awards.json'));
const GENRES = [
  'Action',
  'Adventure',
  'Animation',
  'Comedy',
  'Crime',
  'Documentary',
  'Drama',
  'Family',
  'Fantasy',
  'History',
  'Horror',
  'Music',
  'Mystery',
  'Romance',
  'Science Fiction',
  'Thriller',
  'War',
  'Western',
];
let legacy, t, old, owner, guest, oldMovie, prior, priorAlerts;
const q = async (sql, ...args) => (await t.sql(sql, args)).rows;
const log = (who, id) =>
  q("insert into user_media(user_id,media_item_id,bucket) values ($1,$2,'loved')", who, id);
const book = async (who, viewer = who) =>
  t.asRole(
    'authenticated',
    viewer,
    async () => (await q('select award_book_v2($1) b', who))[0].b,
  );
const wins = async (who) =>
  q('select award_key,tier_key from award_unlocks where user_id=$1 order by 1,2', who);
const alerts = async (who) =>
  q(
    "select id from notifications where type='award_earned' and recipient_id=$1 union all select id from feed_events where type='award_earned' and actor_id=$1 order by id",
    who,
  );
let seq = 721000;
async function film(genres, lang = 'en', date = '2019-01-10', minutes = 100) {
  const id = await t.createMovie('film' + seq, seq++);
  await q(
    'update media_items set genres=$2,original_language=$3,release_date=$4,runtime_minutes=$5 where id=$1',
    id,
    genres,
    lang,
    date,
    minutes,
  );
  return id;
}
before(async () => {
  t = await createTestDbBefore('20261229030000_awards_discovery_inbox_tour.sql');

  old = await t.createUser({ username: 'earlyfan' });
  owner = await t.createUser({ username: 'cineclub' });
  guest = await t.createUser({ username: 'guestfan' });
  for (let i = 0; i < 5; i++) await log(old, await film(['Comedy', 'Romance']));
  oldMovie = await film(['Documentary']);
  await log(old, oldMovie);
  legacy = await t.createUser({ username: 'legacy_genres' });
  for (const g of GENRES.slice(0, 17)) await log(legacy, await film([g]));
  prior = await wins(old);
  priorAlerts = await alerts(old);
  await t.applyMigration('20261229030000_awards_discovery_inbox_tour.sql');
});
after(async () => t?.close());
test('matches the 300 app tiers, including legacy non-metal keys and composite gates', async () => {
  const rows = await q('select * from award_tiers');
  assert.equal(rows.length, 300);
  for (const track of tracks)
    for (const [i, goal] of track.targets.entries()) {
      const tier = rows.find((x) => x.award_key === track.key && x.tier_index === i + 1);
      assert.deepEqual(
        [tier.tier_key, tier.tier_label, tier.threshold],
        [track.tierKeys[i], track.titles[i], goal],
      );
      assert.ok(goal >= 5);
    }
  const empty = await book(owner);
  assert.deepEqual(Object.keys(empty.counts).sort(), tracks.map((x) => x.key).sort());
  assert.ok(Object.values(empty.counts).every((v) => v === 0));
  assert.deepEqual(empty.earned, {});
});
test('silent upgrade preserves earned tiers with no added alerts', async () => {
  assert.deepEqual(await alerts(old), priorAlerts);
  const b = await book(old);
  assert.equal(b.earned['rom-com'], 1);
  const all = await wins(old);
  for (const w of prior)
    assert(all.some((x) => x.award_key === w.award_key && x.tier_key === w.tier_key));
});
test('one new log can post both Short Break and Wheelman once', async () => {
  await t.exec('begin');
  try {
    const fan = await t.createUser({ username: 'doublewin' });
    const count = tracks.find((a) => a.key === 'crime-spree').targets[1];
    const short = tracks.find((a) => a.key === 'quick-flick').targets[0];
    for (let i = 0; i < count; i++)
      await log(fan, await film(['Crime'], 'en', '2020-02-01', i >= count - short ? 84 : 112));
    await q("select _maybe_award_unlocks($1,array['crime-spree','quick-flick'])", fan);
    for (const [key, tier] of [
      ['crime-spree', 'silver'],
      ['quick-flick', 'bronze'],
    ]) {
      for (const [table, col] of [
        ['notifications', 'recipient_id'],
        ['feed_events', 'actor_id'],
      ]) {
        const hits = await q(
          `select id from ${table} where ${col}=$1 and type='award_earned' and payload->>'award'=$2 and payload->>'tier'=$3`,
          fan,
          key,
          tier,
        );
        assert.equal(hits.length, 1, table + ' ' + key);
      }
    }
  } finally {
    await t.exec('rollback');
  }
});
test('new thresholds, a real trigger, replay, privacy, pinning and revocation', async () => {
  for (let i = 0; i < 4; i++) await log(owner, await film(['Action', 'Comedy'], 'ja'));
  assert.deepEqual((await book(owner)).earned, {});
  const fifth = await film(['Action', 'Comedy'], 'ja');
  await log(owner, fifth);
  let b = await book(owner);
  for (const k of ['action-comedy', 'original-ja', 'boom-club', 'lol-mode'])
    assert.equal(b.earned[k], 1, k);
  const before = await alerts(owner);
  await q("select _maybe_award_unlocks($1,array['movie-muncher'])", owner);
  assert.deepEqual(await alerts(owner), before);
  b = await book(owner, guest);
  assert.deepEqual(b.counts, {});
  assert.ok(!b.earned['action-comedy']);
  await t.asRole('authenticated', owner, () =>
    q("select save_award_pins_v2(array['action-comedy'])"),
  );
  assert.equal((await book(owner, guest)).earned['action-comedy'], 1);
  await q('delete from user_media where user_id=$1 and media_item_id=$2', owner, fifth);
  assert.ok(!(await book(owner)).earned['action-comedy']);
  assert.deepEqual((await book(owner, guest)).pins, []);
});
test('season zero excluded, season repeats count once, movie and season goals both required', async () => {
  const who = await t.createUser({ username: 'seasonfan' });
  const s = await t.createSeries('series', seq++);
  await q("update media_items set genres=array['Crime'],original_language='ko' where id=$1", s);
  for (let i = 0; i <= 5; i++) {
    await log(who, await t.createSeason(s, i, 'S' + i));
    if (!i) assert.equal((await book(who)).counts['tv-detective'], 0);
  }
  const b = await book(who);
  for (const key of [
    'original-ko',
    'tv-detective',
    'long-haul',
    'series-variety',
    'pilot-season',
  ])
    assert.equal(b.counts[key], 1, key);
  for (let i = 0; i < 4; i++) await log(who, await film(['Drama']));
  assert.ok(!(await book(who)).earned['two-screen-life']);
  await log(who, await film(['Drama']));
  assert.equal((await book(who)).earned['two-screen-life'], 1);
});
test('every added metric has qualifying data, including date and runtime boundaries', async () => {
  const who = await t.createUser({ username: 'allgenres' });
  const genres = [
    'Romance',
    'Comedy',
    'Action',
    'History',
    'Crime',
    'Mystery',
    'Adventure',
    'Fantasy',
    'Animation',
    'Drama',
    'Horror',
    'Science Fiction',
    'Thriller',
  ];
  const langs = ['ja', 'ko', 'es', 'fr', 'it', 'de', 'hi', 'zh', 'pt', 'sv'];
  await t.exec("begin; select set_config('bingd.import_running',txid_current()::text,true);");
  for (let i = 0; i < 55; i++)
    await log(
      who,
      await film(
        genres,
        langs[i % 10],
        1920 + 10 * Math.floor(i / 5) + '-03-20',
        [90, 99, 150, 179, 180][i % 5],
      ),
    );
  const s = await t.createSeries('many genres', seq++);
  await q(
    "update media_items set genres=array['Crime','Drama','Comedy','Documentary','Action & Adventure','Sci-Fi & Fantasy','Mystery'] where id=$1",
    s,
  );
  for (let i = 1; i <= 5; i++) {
    const season = await t.createSeason(s, i, 'S' + i);
    await q("update media_items set release_date='2005-01-01' where id=$1", season);
    await log(who, season);
  }
  await q("select _maybe_award_unlocks($1,array['movie-muncher'])", who);
  await t.exec('commit');
  const b = await book(who);
  for (const track of tracks.slice(50)) assert.ok(b.counts[track.key] > 0, track.key);
  assert.equal(b.counts['feature-length'], 22);
  assert.equal(b.counts['long-features'], 22);
  assert.equal(b.counts['decade-depth'], 11);
  assert.equal(b.counts['deep-year'], 5);
  assert.equal(b.earned['rom-com'], 3);
  assert.equal(b.earned['deep-year'], 1);
});

test('invite bronze is awarded on the fifth activation, never on acceptance alone', async () => {
  const who = await t.createUser({ username: 'partyhost' });
  for (let i = 0; i < 5; i++) {
    const friend = await t.createUser({ username: 'partyguest' + i });
    await q(
      'insert into invite_attributions (invitee_id, inviter_id, accepted_at) values ($1,$2,now())',
      friend,
      who,
    );
    assert.equal((await book(who)).earned['invite-instigator'], undefined);
    await q('update invite_attributions set activated_at=now() where invitee_id=$1', friend);
  }
  assert.equal((await book(who)).earned['invite-instigator'], 1);
});
test('all 150 new tier boundaries drive the real unlock function without duplicate announcements', async () => {
  // Stub only the aggregate in a rolled-back transaction so every boundary is
  // reachable without generating tens of thousands of rows. The factual SQL is
  // exercised by the preceding fixtures.
  await t.exec('begin');
  try {
    const who = await t.createUser({ username: 'tierboundary' });
    await t.exec(
      `create or replace function public._award_counts_v2(p_user uuid) returns jsonb language sql stable set search_path = public,pg_temp as $$ select current_setting('test.award_counts')::jsonb $$;`,
    );
    const added = tracks.slice(50);
    for (let tier = 0; tier < 3; tier++) {
      for (const offset of [-1, 0]) {
        const counts = Object.fromEntries(added.map((a) => [a.key, a.targets[tier] + offset]));
        await q("select set_config('test.award_counts',$1,true)", JSON.stringify(counts));
        for (let pass = 0; pass < 2; pass++)
          await q('select _maybe_award_unlocks($1,$2::text[])', who, Object.keys(counts));
        const expected = tier + (offset === 0 ? 1 : 0);
        const rows = await wins(who);
        assert.equal(rows.length, expected * 50);
        for (const a of added)
          assert.equal(rows.filter((x) => x.award_key === a.key).length, expected, a.key);
        const messages = await alerts(who);
        assert.equal(messages.length, expected * 100); // One inbox row and one Feed event per win.
      }
    }
  } finally {
    await t.exec('rollback');
  }
});
test('unearned pins and direct metric reads by a signed-in visitor are rejected', async () => {
  await assert.rejects(
    t.asRole('authenticated', guest, () => q("select save_award_pins_v2(array['rom-com'])")),
    /earned awards/,
  );
  await assert.rejects(
    t.asRole('authenticated', guest, () => q('select _award_counts_v2($1)', owner)),
    /permission denied/,
  );
});
test('only a pre-cutover account can claim the tour, just once across devices', async () => {
  const later = await t.createUser({ username: 'newviewer' });
  const claim = (user, who = user) =>
    t.asRole(
      'authenticated',
      user,
      async () => (await q('select claim_refresh21($1) ok', who))[0].ok,
    );
  assert.equal(await claim(later), false);
  assert.equal(await claim(later, old), false);
  assert.equal(await claim(old), true);
  assert.equal(await claim(old), false);
  assert.equal(await claim(owner), true);
});
test('read precisely the rendered inbox items, excluding other recipients and later arrivals', async () => {
  const notify = async (who, tier = 'silver') =>
    (
      await q(
        "insert into notifications(recipient_id,type,payload) values($1,'award_earned',jsonb_build_object('award','boom-club','tier',$2::text)) returning id",
        who,
        tier,
      )
    )[0].id;
  const first = await notify(guest),
    later = await notify(guest, 'gold'),
    foreign = await notify(old);
  const mark = (ids) =>
    t.asRole(
      'authenticated',
      guest,
      async () => (await q('select read_inbox_rows($1::uuid[]) n', ids))[0].n,
    );
  assert.equal(await mark([first, foreign]), 1);
  assert.equal(await mark([first]), 0);
  assert.equal(
    (
      await q('select id from notifications where id=any($1::uuid[]) and read_at is null', [
        later,
        foreign,
      ])
    ).length,
    2,
  );
});
test('season threshold revokes and re-earns exactly one award, inbox, post and pending push', async () => {
  const who = await t.createUser({ username: 'rc_episodes' });
  await q(
    "insert into device_tokens(user_id,token,platform) values ($1,'rc_test_device','ios')",
    who,
  );
  await t.actAs(who);
  const count = async (n) => {
    const [r] = await q(
      `select
      (select count(*)::int from award_unlocks where user_id=$1 and award_key='season-snacker') as wins,
      (select count(*)::int from feed_events where actor_id=$1 and type='award_earned' and payload->>'award'='season-snacker') as posts,
      (select count(*)::int from notifications where recipient_id=$1 and type='award_earned' and payload->>'award'='season-snacker') as inbox,
      (select count(*)::int from push_outbox o join notifications e on e.id=o.notification_id
       where e.recipient_id=$1 and e.type='award_earned' and e.payload->>'award'='season-snacker') as pushes`,
      who,
    );
    assert.deepEqual(r, { wins: n, posts: n, inbox: n, pushes: n });
  };
  const season = async () =>
    t.createSeason(await t.createSeries('rc_series' + seq, seq++), 1, 'Season 1');
  for (let i = 0; i < 4; i++) await log(who, await season());
  await count(0);
  const id = await season();
  for (let i = 0; i < 2; i++) {
    await log(who, id);
    await q("select _maybe_award_unlocks($1,array['season-snacker'])", who);
    await count(1);
    await q('select unlog(gen_random_uuid(),$1)', id);
    await count(0);
  }
});
test('legacy gold survives unrelated edits, then revokes below 17 and requires 18 to re-earn', async () => {
  const level = async () => (await book(legacy)).earned['genre-gremlin'];
  assert.equal(await level(), 3);
  const duplicate = await film([GENRES[0]]);
  await log(legacy, duplicate);
  await t.actAs(legacy);
  await q('select unlog(gen_random_uuid(),$1)', duplicate);
  assert.equal(await level(), 3);
  const [{ id }] = await q(
    'select m.id from media_items m join user_media u on u.media_item_id=m.id where u.user_id=$1 and $2=any(m.genres) limit 1',
    legacy,
    GENRES[0],
  );
  await t.actAs(legacy);
  await q('select unlog(gen_random_uuid(),$1)', id);
  assert.equal(await level(), 2);
  await log(legacy, id);
  assert.equal(await level(), 2);
  await log(legacy, await film([GENRES[17]]));
  assert.equal(await level(), 3);
});

test('suspension prevents even clearing a previously valid pin selection', async () => {
  const who = await t.createUser({ username: 'pinstatus' });
  const clear = () =>
    t.asRole('authenticated', who, () => q('select save_award_pins_v2(array[]::text[])'));
  await clear();
  await q("update profiles set status = 'suspended' where id = $1", who);
  await assert.rejects(clear(), /suspended/i);
});
