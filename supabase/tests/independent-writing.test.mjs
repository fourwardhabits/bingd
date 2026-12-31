import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, it } from 'node:test';
import { createTestDb } from './harness.mjs';

let db, owner, other, movie;
before(async () => {
  db = await createTestDb();
});
after(async () => {
  await db?.close();
});
let n = 0;
beforeEach(async () => {
  ++n;
  owner = await db.createUser({ username: 'memory_owner_' + n });
  other = await db.createUser({ username: 'memory_reader_' + n });
  movie = await db.createMovie('Memory ' + n, 7650100 + n);
  await db.actAs(owner);
  await db.rankToCompletion(movie, 'loved', async (pivot) => pivot);
});
const sql = async (query, params) => (await db.sql(query, params)).rows;
const pair = (event, review, memory, was, extra, shared, spoilers = false, op = randomUUID()) =>
  sql('select save_watch_writing($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)', [
    op,
    event ? null : movie,
    event,
    review,
    memory,
    spoilers,
    was,
    extra,
    shared,
    shared,
  ]);
const read = async (event) =>
  (
    await sql(
      'select note, private_memory, note_visibility, note_has_spoilers from ' +
        (event ? 'watch_events where id=$1' : 'user_media where media_item_id=$1'),
      [event || movie],
    )
  )[0];
const log = async (op) =>
  (
    await sql(
      "select log_rewatch_with_writing($1,$2,current_date,'today_default','Film','Birthday',true,'{}') as r",
      [op, movie],
    )
  )[0].r.watch_event_id;

for (const kind of ['title', 'rewatch']) {
  it(
    kind + ' keeps the private memory owner-only and clears only the selected text',
    async () => {
      const id = kind === 'rewatch' ? await log(randomUUID()) : null;
      if (!id) {
        await sql("select save_note($1,$2,'Birthday',null,'private',false)", [
          randomUUID(),
          movie,
        ]);
        await pair(null, 'Film', 'Birthday', 'Birthday', null, false, true);
      }
      const first = await read(id);
      assert.equal(first.note, 'Film');
      assert.equal(first.note_visibility, 'public');
      assert.equal(first.private_memory, 'Birthday');
      assert.equal(first.note_has_spoilers, true);
      await db.asRole('authenticated', other, async () => {
        assert.equal(await read(id), undefined);
        const rows = await sql('select * from title_reviews_v3($1)', [movie]);
        assert.match(JSON.stringify(rows), /Film/);
        assert.doesNotMatch(JSON.stringify(rows), /Birthday/);
      });
      await db.actAs(other);
      await assert.rejects(pair(id, 'Bad', 'Bad', 'Film', 'Birthday', true), { code: 'P0002' });
      await db.actAs(owner);
      const op = randomUUID();
      await pair(id, 'Film', 'Dinner', 'Film', 'Birthday', true, true, op);
      await assert.rejects(pair(id, 'Stale', 'Overwritten', 'Film', 'Birthday', true), {
        code: '55000',
      });
      await pair(id, 'New', 'Dinner', 'Film', 'Dinner', true, true);
      await pair(id, 'Film', 'Dinner', 'Film', 'Birthday', true, true, op);
      assert.equal((await read(id)).note, 'New');
      await pair(id, null, 'Dinner', 'New', 'Dinner', true);
      assert.deepEqual(await read(id), {
        note: 'Dinner',
        private_memory: null,
        note_visibility: 'private',
        note_has_spoilers: false,
      });
      await pair(id, 'Film', 'Dinner', 'Dinner', null, false, true);
      await pair(id, 'Film', null, 'Film', 'Dinner', true, true);
      assert.deepEqual(await read(id), {
        note: 'Film',
        private_memory: null,
        note_visibility: 'public',
        note_has_spoilers: true,
      });
    },
  );
}
it('replaying a rewatch returns its original event and preserves later writing', async () => {
  const op = randomUUID();
  const id = await log(op);
  await pair(id, 'Edited', 'Trip', 'Film', 'Birthday', true, true);
  assert.equal(await log(op), id);
  assert.equal((await read(id)).private_memory, 'Trip');
  assert.equal((await read(id)).note, 'Edited');
  assert.equal((await read(null)).note, null);
  assert.equal(
    (await sql('select count(*)::int n from watch_events where media_item_id=$1', [movie]))[0]
      .n,
    2,
  );
});

it('rolls back the entire rewatch on a failed private save', async () => {
  const op = randomUUID();
  await assert.rejects(
    sql(
      "select log_rewatch_with_writing($1,$2,current_date,'today_default','Film',$3,true,'{}')",
      [op, movie, 'x'.repeat(1001)],
    ),
    { code: '23514' },
  );
  assert.equal(
    (await sql('select count(*)::int n from watch_events where media_item_id=$1', [movie]))[0]
      .n,
    1,
  );
  const id = await log(op);
  assert.equal((await read(id)).private_memory, 'Birthday');
});

it('removing an identical review still makes the remaining note private', async () => {
  const id = await log(randomUUID());
  await pair(id, 'Film', 'Film', 'Film', 'Birthday', true, true);
  await pair(id, null, 'Film', 'Film', 'Film', true);
  assert.deepEqual(await read(id), {
    note: 'Film',
    private_memory: null,
    note_visibility: 'private',
    note_has_spoilers: false,
  });
  await db.asRole('authenticated', other, async () => {
    assert.deepEqual(await sql('select * from title_reviews_v3($1)', [movie]), []);
  });
});
