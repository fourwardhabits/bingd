import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import { call, fire, newOp, raceContext, visibleInbox } from './_shared.mjs';

/**
 * Remind me, withdrawn while a tick is collecting it (Codex review of #394, P1;
 * 20261203000400).
 *
 * `_proactive_theatrical_collect` reads consenting reminders through one cursor and writes
 * each notice afterwards. Before 20261203000400 nothing serialised that write with a
 * cancellation, so a reader who turned Remind me off (or took the film off the Watchlist)
 * between the cursor's read and the write still got the inbox row. These races pin every
 * interleaving to "no notice the reader had already declined", on real PostgreSQL:
 *
 * **RR1.** The tick is writing the notice; the cancellation waits on the (reader, film)
 * lock, then withdraws the candidate and its inbox row.
 * **RR2.** The interleaving Codex described: the cursor has read the reminder, the
 * cancellation commits while the tick is mid-loop, and the collector, re-reading consent
 * under the lock, writes nothing for that reader. Another reader in the same tick is
 * unaffected.
 * **RR3.** A cancellation still open holds the lock: the tick does not wait for it, skips
 * the reader, and a later tick reads the committed cancellation.
 * **RR4.** RR1 through the Watchlist instead of the toggle (the delete trigger path).
 *
 * Every fixture lives in 2031 with its own release date and its own tick, so a test's tick
 * cannot reach another test's reminder.
 */
export default function suite() {
  const rc = raceContext();
  const { ctx } = rc;

  describe('release reminder races', () => {
    before(async () => {
      await rc.open();
      // Off everywhere real; on in this disposable database, because the race is in
      // what the collector does once it runs.
      await ctx.db.sql(
        `insert into app_config (key, value) values
           ('proactive.generation_enabled', 'true'::jsonb),
           ('proactive.theatrical_enabled', 'true'::jsonb),
           ('proactive.push_enabled', 'true'::jsonb),
           ('proactive.social_enabled', 'false'::jsonb),
           ('proactive.season_enabled', 'false'::jsonb),
           ('proactive.resurface_enabled', 'false'::jsonb),
           ('proactive.pilot_recipients', '[]'::jsonb)
         on conflict (key) do update set value = excluded.value`,
      );
    });
    after(() => rc.close());

    /** Resolves as `p` does, or fails if it takes longer than `ms`: "it did not wait". */
    const within = async (p, ms, label) => {
      let timer;
      try {
        return await Promise.race([
          p,
          new Promise((_, reject) => {
            timer = setTimeout(
              () => reject(new Error(`${label}: still waiting after ${ms}ms`)),
              ms,
            );
          }),
        ]);
      } finally {
        clearTimeout(timer);
      }
    };

    /** A US reader in UTC. */
    const reader = async () => {
      const { db, fx } = ctx;
      const r = await fx.createUser();
      await db.sql(
        `insert into account_context (user_id, timezone, region) values ($1, 'UTC', 'US')`,
        [r],
      );
      return r;
    };

    /** A film whose US wide-theatrical date is `opens`, observed fresh at `now`. */
    const film = async (opens, now) => {
      const { db, fx } = ctx;
      const m = await fx.createMovie(`Opening ${opens}`);
      await db.sql(`update media_items set release_date = $2 where id = $1`, [m, opens]);
      await db.sql(
        `insert into release_subjects (media_item_id, subject_kind, next_check_at) values ($1, 'movie', $2)`,
        [m, now],
      );
      await db.sql(`select release_observe($1::jsonb, $2::timestamptz)`, [
        JSON.stringify({
          media_item_id: m,
          kind: 'movie',
          status: 'Post Production',
          read_at: now,
          regions: [
            { region: 'US', theatrical: opens, limited: null, digital: null, premiere: null },
          ],
        }),
        now,
      ]);
      return m;
    };

    /** Remind me, as the reader sends it. */
    const remind = async (r, m) => {
      const s = await ctx.db.session('remind');
      try {
        await s.actAs(r);
        const res = await call(s, `set_release_reminder($1, $2, true)`, [
          await newOp(ctx.db),
          m,
        ]);
        assert.equal(res.status, 'ok');
      } finally {
        await s.end();
      }
    };

    /**
     * `_release_reminder_lock_key`'s expression, recomputed rather than called, as
     * `pairKey` does for `_lock_pair`: the tests must still run, and fail on "never
     * blocked", against a schema without 20261203000400. That the two agree is proved by
     * RR1 and RR4, whose cancellations are observed waiting on exactly this key.
     */
    const lockKey = async (r, m) =>
      (
        await ctx.db.rows(
          `select hashtextextended('bingd.release_reminder:' || $1::text || ':' || $2::text, 0)::text as k`,
          [r, m],
        )
      )[0].k;

    const candidates = (r, m) =>
      ctx.db.rows(
        `select state, suppression_reason, notification_id from proactive_candidates
          where recipient_id = $1 and media_item_id = $2 and type = 'theatrical_release'`,
        [r, m],
      );

    const inboxRows = (r, m) =>
      ctx.db.rows(
        `select id from notifications
          where recipient_id = $1 and subject_id = $2 and type = 'theatrical_release'`,
        [r, m],
      );

    const shown = async (r) =>
      (await visibleInbox(ctx.db, r)).filter((n) => n.kind === 'theatrical_release');

    const cancelled = async (r, m) =>
      (
        await ctx.db.rows(
          `select cancelled_at from release_reminders where user_id = $1 and media_item_id = $2`,
          [r, m],
        )
      )[0].cancelled_at !== null;

    /**
     * The tick paused at its first candidate insert, i.e. after it has taken that row's
     * (reader, film) lock and re-read consent. Returns the pending tick and its session.
     */
    const pausedTick = async (barrier, at) => {
      const { db } = ctx;
      await db.armBarrier('proactive_candidates', barrier);
      const ctl = await db.controller();
      await ctl.hold(barrier);
      const t = await db.session('tick');
      await t.begin();
      await t.pauseAt(barrier);
      const p = fire(t, `_proactive_tick($1::timestamptz)`, [at]);
      await t.awaitBlocked({ on: 'advisory', advisoryKey: await db.barrierKey(barrier) });
      return { t, p, ctl };
    };

    it('RR1: Remind me off while the tick writes the notice waits, then withdraws it', async () => {
      const { db } = ctx;
      const NOW = '2031-01-04T12:00:00Z';
      const r = await reader();
      const m = await film('2031-01-10', NOW);
      await remind(r, m);

      const { t, p, ctl } = await pausedTick('rr1', NOW);
      const c = await db.session('cancel');
      try {
        await c.actAs(r);
        await c.begin();
        const pc = fire(c, `set_release_reminder($1, $2, false)`, [await newOp(db), m]);
        // The proof the two are serialised, on the very key both sides compute. Without
        // 20261203000400 the cancellation does not wait here, finds nothing to withdraw,
        // and the tick then writes the inbox row anyway.
        await c.awaitBlocked({ on: 'advisory', advisoryKey: await lockKey(r, m) });

        await ctl.release('rr1');
        // It wrote the notice while holding the lock; the cancellation is still waiting.
        assert.equal((await p).rows[0].r.theatrical_candidates, 1);
        await t.commit();
        assert.equal((await pc).rows[0].r.on, false);
        await c.commit();
      } finally {
        await t.end();
        await c.end();
        await ctl.end();
        await db.disarmBarrier('proactive_candidates');
      }

      assert.equal(await cancelled(r, m), true);
      const rows = await candidates(r, m);
      assert.equal(rows.length, 1, 'the tick did write a candidate');
      assert.equal(rows[0].state, 'suppressed');
      assert.equal(rows[0].suppression_reason, 'reminder_cancelled');
      assert.deepEqual(await inboxRows(r, m), [], 'and the withdrawal removed its inbox row');
      assert.deepEqual(await shown(r), []);
    });

    it('RR2: a cancellation committed after the cursor read it leaves no notice (Codex)', async () => {
      const { db } = ctx;
      const NOW = '2031-02-04T12:00:00Z';
      // Two readers of one film: the cursor orders them by id, so the tick pauses at the
      // first one's insert having already read the second one's reminder.
      const [first, second] = [await reader(), await reader()].sort();
      const m = await film('2031-02-10', NOW);
      await remind(first, m);
      await remind(second, m);

      const { t, p, ctl } = await pausedTick('rr2', NOW);
      const c = await db.session('cancel');
      try {
        await c.actAs(second);
        // Not serialised with the paused tick: it holds `first`'s lock, not `second`'s.
        const res = await within(
          call(c, `set_release_reminder($1, $2, false)`, [await newOp(db), m]),
          3000,
          'the cancellation',
        );
        assert.equal(res.on, false);
        assert.equal(await cancelled(second, m), true, 'committed while the tick is mid-loop');

        await ctl.release('rr2');
        await p;
        await t.commit();
      } finally {
        await t.end();
        await c.end();
        await ctl.end();
        await db.disarmBarrier('proactive_candidates');
      }

      assert.equal((await candidates(first, m)).length, 1, 'the reader still asking is told');
      assert.equal((await inboxRows(first, m)).length, 1);
      // Before 20261203000400: one candidate (suppressed later at selection) and one inbox
      // row, drawn by my_notifications, for a reminder the reader had cancelled.
      assert.deepEqual(await candidates(second, m), []);
      assert.deepEqual(await inboxRows(second, m), []);
      assert.deepEqual(await shown(second), []);
    });

    it('RR3: a tick does not wait for a cancellation in flight, and never writes its notice', async () => {
      const { db } = ctx;
      const NOW = '2031-03-04T12:00:00Z';
      const r = await reader();
      const m = await film('2031-03-10', NOW);
      await remind(r, m);

      const c = await db.session('cancel');
      const t = await db.session('tick');
      try {
        await c.actAs(r);
        await c.begin();
        assert.equal(
          (await call(c, `set_release_reminder($1, $2, false)`, [await newOp(db), m])).on,
          false,
        );
        // Open: it holds (reader, film), and its cancellation is invisible to the tick's
        // cursor, which therefore reads the reminder as live.
        await within(call(t, `_proactive_tick($1::timestamptz)`, [NOW]), 3000, 'the tick');
        assert.deepEqual(await candidates(r, m), [], 'the busy row was skipped, not written');
        await c.commit();

        await call(t, `_proactive_tick($1::timestamptz)`, ['2031-03-04T12:15:00Z']);
      } finally {
        await t.end();
        await c.end();
      }

      assert.deepEqual(await candidates(r, m), []);
      assert.deepEqual(await inboxRows(r, m), []);
      assert.deepEqual(await shown(r), []);
    });

    it('RR4: taking the film off the Watchlist while the tick writes the notice withdraws it', async () => {
      const { db } = ctx;
      const NOW = '2031-04-04T12:00:00Z';
      const r = await reader();
      const m = await film('2031-04-10', NOW);
      await remind(r, m);

      const { t, p, ctl } = await pausedTick('rr4', NOW);
      const c = await db.session('unsave');
      try {
        await c.actAs(r);
        await c.begin();
        const pc = fire(c, `set_watchlist($1, $2, false)`, [await newOp(db), m]);
        await c.awaitBlocked({ on: 'advisory', advisoryKey: await lockKey(r, m) });

        await ctl.release('rr4');
        await p;
        await t.commit();
        await pc;
        await c.commit();
      } finally {
        await t.end();
        await c.end();
        await ctl.end();
        await db.disarmBarrier('proactive_candidates');
      }

      assert.equal(await cancelled(r, m), true);
      const rows = await candidates(r, m);
      assert.equal(rows.length, 1);
      assert.equal(rows[0].state, 'suppressed');
      assert.equal(rows[0].suppression_reason, 'reminder_cancelled');
      assert.deepEqual(await inboxRows(r, m), []);
      assert.deepEqual(await shown(r), []);
    });
  });
}
