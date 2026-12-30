import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import { createTestDb } from './harness.mjs';

/**
 * A cover the profile owner chose — 20261226000100 (§65.2 #04, proposed).
 *
 * What is load-bearing: the column is nullable and starts null for every account; only the
 * owner writes it, and only through set_profile_cover; it is published exactly where the
 * bio is (public_profiles, security_invoker) and never through profile_identity; and a
 * private account a viewer may not read does not leak its cover.
 */

let t;
let film;
let show;
let bare;

const coverOf = async (user) => {
  const { rows } = await t.sql(`select cover_media_item_id from profiles where id = $1`, [user]);
  return rows[0].cover_media_item_id;
};

before(async () => {
  t = await createTestDb();
  film = await t.createMovie('Cover Film', 990001);
  show = await t.createSeries('Cover Show', 990002);
  bare = await t.createMovie('No Art Film', 990003);
  await t.sql(`update media_items set backdrop_path = '/b.jpg' where id = $1`, [film]);
  await t.sql(`update media_items set poster_path = '/p.jpg' where id = $1`, [show]);
});

after(async () => {
  await t?.close();
});

describe('the default', () => {
  it('is null — automatic — for an account that never chose', async () => {
    const amy = await t.createUser({ username: 'amy_cover' });
    assert.equal(await coverOf(amy), null);
  });
});

describe('set_profile_cover', () => {
  it('sets, changes and clears the caller’s own cover', async () => {
    const ben = await t.createUser({ username: 'ben_cover' });
    await t.asUser(ben, () => t.sql(`select set_profile_cover($1)`, [film]));
    await t.actAs(null);
    assert.equal(await coverOf(ben), film);

    await t.asUser(ben, () => t.sql(`select set_profile_cover($1)`, [show]));
    await t.actAs(null);
    assert.equal(await coverOf(ben), show);

    await t.asUser(ben, () => t.sql(`select set_profile_cover(null)`));
    await t.actAs(null);
    assert.equal(await coverOf(ben), null);
  });

  it('refuses a title with no artwork and a season', async () => {
    const cleo = await t.createUser({ username: 'cleo_cover' });
    const season = await t.createSeason(show, 1, 'Cover Show S1');
    await t.sql(`update media_items set poster_path = '/s.jpg' where id = $1`, [season]);
    for (const id of [bare, season]) {
      const error = await t.asUser(cleo, () => t.errorFrom(`select set_profile_cover($1)`, [id]));
      await t.actAs(null);
      assert.equal(error?.code, '22023');
    }
    assert.equal(await coverOf(cleo), null);
  });

  it('cannot be called by anon, and writes only the caller', async () => {
    const dev = await t.createUser({ username: 'dev_cover' });
    const eve = await t.createUser({ username: 'eve_cover' });
    const refused = await t.asAnon(() => t.errorFrom(`select set_profile_cover($1)`, [film]));
    await t.actAs(null);
    assert.ok(refused, 'anon must not execute set_profile_cover');
    await t.asUser(dev, () => t.sql(`select set_profile_cover($1)`, [film]));
    await t.actAs(null);
    assert.equal(await coverOf(eve), null);
  });

  it('is cleared, not stranded, when the catalogue row goes', async () => {
    const fay = await t.createUser({ username: 'fay_cover' });
    const gone = await t.createMovie('Gone Film', 990004);
    await t.sql(`update media_items set backdrop_path = '/g.jpg' where id = $1`, [gone]);
    await t.asUser(fay, () => t.sql(`select set_profile_cover($1)`, [gone]));
    await t.actAs(null);
    await t.sql(`delete from media_items where id = $1`, [gone]);
    assert.equal(await coverOf(fay), null);
  });
});

describe('who can read it', () => {
  it('publishes it through public_profiles to a viewer who may read the profile', async () => {
    const gil = await t.createUser({ username: 'gil_cover' });
    const viewer = await t.createUser({ username: 'viewer_cover' });
    await t.asUser(gil, () => t.sql(`select set_profile_cover($1)`, [film]));
    await t.actAs(null);
    const rows = await t.asUser(viewer, async () =>
      (await t.sql(`select cover_media_item_id from public_profiles where id = $1`, [gil])).rows,
    );
    await t.actAs(null);
    assert.equal(rows[0]?.cover_media_item_id, film);
  });

  it('keeps a private account’s cover from a viewer who may not read it', async () => {
    const hal = await t.createUser({ username: 'hal_cover', visibility: 'private' });
    const stranger = await t.createUser({ username: 'stranger_cover' });
    await t.asUser(hal, () => t.sql(`select set_profile_cover($1)`, [film]));
    await t.actAs(null);
    const rows = await t.asUser(stranger, async () =>
      (await t.sql(`select cover_media_item_id from public_profiles where id = $1`, [hal])).rows,
    );
    await t.actAs(null);
    assert.equal(rows.length, 0);
  });

  it('is not part of profile_identity', async () => {
    const { rows } = await t.sql(
      `select pg_get_function_result(oid) as result from pg_proc where proname = 'profile_identity'`,
    );
    for (const row of rows) assert.doesNotMatch(row.result, /cover/);
  });

  it('keeps public_profiles security_invoker and active-only after the replace', async () => {
    const { rows } = await t.sql(
      `select reloptions from pg_class where relname = 'public_profiles'`,
    );
    assert.ok(String(rows[0].reloptions).includes('security_invoker=true'));
    const ivy = await t.createUser({ username: 'ivy_cover' });
    await t.sql(`update profiles set status = 'suspended' where id = $1`, [ivy]);
    const { rows: shown } = await t.sql(`select count(*)::int as n from public_profiles where id = $1`, [ivy]);
    assert.equal(shown[0].n, 0);
  });
});
