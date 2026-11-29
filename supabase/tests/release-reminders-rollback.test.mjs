import { strict as assert } from 'node:assert';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { after, before, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { createTestDb } from './harness.mjs';

/**
 * The rollback of 20261203000300, rehearsed: it runs on a database at head, removes the
 * reminder table and functions, and restores the collector and selection bodies the
 * migration replaced, byte for byte.
 */
const here = dirname(fileURLToPath(import.meta.url));
const ROLLBACK = join(here, '..', '..', 'docs', 'release', 'remind-me', 'rollback-20261203000300.sql');
let t;

before(async () => {
  t = await createTestDb();
});
after(async () => t?.close());

const src = async (name) =>
  (await t.sql(`select prosrc from pg_proc where proname = $1`, [name])).rows[0]?.prosrc ?? null;

it('restores the pre-reminder collector and selection, and removes the reminder objects', async () => {
  const migrations = join(here, '..', 'migrations');
  const before0200 = await readFile(join(migrations, '20261028000200_a_watchlist_worth_hearing_about.sql'), 'utf8');
  const marker = 'create or replace function _proactive_theatrical_collect(';
  const body = before0200.slice(before0200.indexOf(marker));
  const expectedCollect = body.slice(body.indexOf('$$') + 2, body.indexOf('$$', body.indexOf('$$') + 2));

  assert.match(await src('_proactive_theatrical_collect'), /release_reminders/);
  await t.exec(await readFile(ROLLBACK, 'utf8'));

  // The pre-reminder body, plus the one guard the rollback adds against a second notice.
  const restored = await src('_proactive_theatrical_collect');
  assert.doesNotMatch(restored, /release_reminders/);
  assert.match(restored, /pc\.state in \('pending', 'selected', 'sent'\)/);
  assert.equal(restored.replace(/\n\s*-- Added by this rollback[\s\S]*?'sent'\)\)/, ''), expectedCollect);
  assert.doesNotMatch(await src('_proactive_invalid'), /reminder_cancelled/);
  assert.equal(await src('set_release_reminder'), null);
  assert.equal(await src('_proactive_withdraw_unsent_theatrical'), null);
  assert.equal(await src('_release_reminder_active'), null);
  assert.equal((await t.sql(`select to_regclass('release_reminders') as r`)).rows[0].r, null);
  const triggers = (await t.sql(`select tgname from pg_trigger where tgname = 'watchlist_release_reminder_off'`)).rows;
  assert.equal(triggers.length, 0);
});
