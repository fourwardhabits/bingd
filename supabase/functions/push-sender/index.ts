/**
 * push-sender — the only thing that delivers a Bingd notification to a phone.
 *
 * ===========================================================================
 * WHAT IT WILL NOT DO, WHICH IS MOST OF THE DESIGN
 *
 * **It takes no input.** Not a recipient, not a title, not a body, not a batch size. The
 * request body is ignored entirely. Everything sent is read from `push_outbox`, whose
 * primary key is a notification id with `on delete cascade` — so a push exists only where
 * a notification row exists, and a caller has nothing to point anywhere.
 *
 * That is worth stating as the *first* thing, because the obvious shape for this function
 * is `POST { userId, title, body }`, and that shape is a way for any signed-in account to
 * send any other account anything.
 *
 * **It cannot bypass a preference.** Not because it checks one, but because a suppressed
 * notification was never written: `_apply_notification_preference` is a before-insert
 * trigger returning null, and the enqueue is an after-insert trigger. There is no second
 * axis and nothing here consults one. See `20260825000300`.
 *
 * ===========================================================================
 * WHO MAY INVOKE IT, AND WHY THAT IS A WEAK GATE ON PURPOSE
 *
 * Any signed-in account, or `service_role`.
 *
 * The gate is weak because it does not need to be strong: the caller chooses nothing.
 * What an invocation *is* is a nudge — "there may be work" — and the reason a signed-in
 * user is allowed to give it is that the person who caused a notification is holding a
 * phone at that moment, which makes their client the cheapest scheduler available. See
 * `src/features/notifications/push.ts`.
 *
 * The cost of the weak gate is that a determined signed-in caller can invoke it in a
 * loop. That buys them a bounded query against an empty queue and nothing else — no
 * output about anybody, no way to cause a send that was not already due. Deliberately not
 * defended against beyond the batch ceiling.
 *
 * Which of the two a caller is decides one thing: whether the answer carries the queue's
 * counts (see `counts`). Since IQA round 2 (2026-12-19) `service_role` is decided by
 * `_shared/auth.ts`, as it is for `tmdb-adapter`: the injected key, or a service-role JWT
 * PostgREST itself authenticates. It used to be any token whose payload *said*
 * `service_role`, which was safe only while `verify_jwt = true` held; with that flag off, a
 * hand-made token would have been an operator, and a caller with no account at all could
 * have started the drain.
 *
 * ===========================================================================
 * DELIVERY GUARANTEE
 *
 * At least once, bounded at three attempts. `claim_push_batch` leases rows for five
 * minutes with `skip locked`, so a sender that dies between sending and settling will
 * send again when the lease expires. That is the right side to fail on for a
 * notification, and it is stated rather than implied.
 *
 * **Receipts are deliberately not polled.** Expo answers a send with a *ticket*, and the
 * final outcome is a *receipt* fetched later from `/push/getReceipts`. Polling them needs
 * a second scheduled process and a table of ticket ids, which is a queue-processing
 * platform for the one thing receipts add over tickets: catching a token that died
 * between the send and the delivery. Send-time `DeviceNotRegistered` already catches the
 * ordinary case — an uninstall the service already knows about — and the rest is a token
 * that will be caught on its next send instead. Recorded in `deferred-roadmap.md`.
 */

import { createClient, type SupabaseClient } from '@supabase/supabase-js';

import {
  type Addressed,
  type GoalDevice,
  lateResults,
  messagesFor,
  partitionByDeadline,
  stillQueued,
  summarise,
} from './batch.ts';
import type { PushJob } from './copy.ts';
import { chunk, isDeadToken, isRetryable, redactTokens, sendChunk } from './expo.ts';
import { bearerToken, projectRefOf, serviceRoleResolverFromEnv, serviceRoleShapeProblem } from '../_shared/auth.ts';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

/**
 * One invocation's ceiling, and it is not a tuning knob a caller can turn.
 *
 * Fifty notifications is comfortably inside Expo's hundred-message request limit even
 * where several people have two devices, and it bounds what one invocation costs. A
 * backlog larger than this drains over successive invocations, which is what an outbox is
 * for.
 */
const BATCH = 50;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json' },
  });

function adminClient(): SupabaseClient {
  const url = Deno.env.get('SUPABASE_URL');
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !key) throw new Error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set');

  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

/**
 * The service-role decision, shared with `tmdb-adapter` and `letterboxd-import`
 * (`_shared/auth.ts`, IQA round 2, 2026-12-19).
 *
 * It replaced `claimsServiceRole`, which read the `role` claim without verifying a
 * signature and was safe **only** while `verify_jwt = true`. Now the token must be the
 * injected `SUPABASE_SERVICE_ROLE_KEY` (constant-time), which is what the pg_cron drain
 * sends from the vault, or a service-role JWT that PostgREST authenticates.
 *
 * One per isolate, so a confirmed token is not re-confirmed on every tick.
 */
const isServiceRole = serviceRoleResolverFromEnv();

/**
 * What an invocation answers with.
 *
 * **A signed-in caller is told only that the drain ran.** The counts are global — this
 * function drains one queue for everybody — so returning them to any authenticated caller
 * makes the endpoint an oracle over other people's activity: poll it, and the numbers move
 * when somebody else is followed, commented on or recommended a title. Nobody is *named*
 * by that, which is why it is a side channel rather than a disclosure — but the header of
 * this file claims an invocation buys "no output about anybody", and this is what makes
 * that true rather than nearly true.
 *
 * `service_role` still gets the numbers. It operates the queue, it can already read the
 * table directly, and a scheduled drain with no way to say what it did is not operable.
 */
function counts(
  caller: Caller,
  body: { claimed: number; sent: number; failed: number; revoked: number; expired?: number },
) {
  return caller === 'service_role' ? body : { ok: true };
}

/**
 * Which kind of caller this is, or null for nobody.
 *
 * This used to answer only "is this somebody real", because the identity was never used
 * for anything but the gate. It is used for one more thing now — see `counts` above — and
 * the distinction it draws is between a caller that *operates* this system and one that
 * merely nudged it.
 */
type Caller = 'service_role' | 'user';

async function resolveCaller(db: SupabaseClient, req: Request): Promise<Caller | null> {
  const token = bearerToken(req.headers.get('Authorization'));
  if (!token) return null;

  if (await isServiceRole(token)) return 'service_role';
  // Said out loud, without the token: a drain tick that starts answering 401 after this
  // change needs an operator to know it was the service-role check that refused.
  if (serviceRoleShapeProblem(token, { projectRef: projectRefOf(Deno.env.get('SUPABASE_URL')) }) === null) {
    console.warn('push-sender: a token claiming service_role was not confirmed by the platform');
  }

  // The anon key is itself a valid JWT and resolves to no user, which is what this
  // rejects. `verify_jwt` alone would have let it through.
  const { data, error } = await db.auth.getUser(token);
  return !error && data.user ? 'user' : null;
}

// ---------------------------------------------------------------------------


// ---------------------------------------------------------------------------

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405);

  let db: SupabaseClient;
  try {
    db = adminClient();
  } catch (e) {
    console.error('push-sender misconfigured:', (e as Error).message);
    return json({ error: 'not configured' }, 500);
  }

  const caller = await resolveCaller(db, req);
  if (!caller) return json({ error: 'unauthorized' }, 401);

  const { data: claimed, error: claimError } = await db.rpc('claim_push_batch', { p_limit: BATCH });
  if (claimError) {
    console.error('claim_push_batch failed:', claimError.message);
    return json({ error: 'could not claim' }, 500);
  }

  const allClaimed = (claimed ?? []) as PushJob[];
  if (allClaimed.length === 0) {
    return json(counts(caller, { claimed: 0, sent: 0, failed: 0, revoked: 0 }));
  }

  const reminders = allClaimed.filter((job) => job.type === 'goal_reminder_2027');
  let devices: GoalDevice[] = [];
  let retryReminders = false;
  if (reminders.length) {
    const { data, error } = await db.rpc('goal_reminder_devices_2027', {
      p_ids: reminders.map((job) => job.notification_id),
    });
    // Fail closed only for this campaign. Do not hold unrelated notifications.
    if (error) {
      // Keep these leases unsettled for the normal bounded retry.
      retryReminders = true;
      console.error('Annual goal device eligibility unavailable');
    } else devices = data ?? [];
  }
  const built = messagesFor(allClaimed, devices);
  // Settle suppressed invitations even when unrelated jobs share this batch.
  const suppressed = (built.length === 0 ? allClaimed : reminders).filter((job) =>
    !(retryReminders && job.type === 'goal_reminder_2027') &&
    !built.some((entry) => entry.notificationId === job.notification_id)
  );
  if (suppressed.length) {
    await db.rpc('settle_push_batch', {
      p_results: suppressed.map((job) => ({
        notification_id: job.notification_id,
        attempt: job.attempt,
        delivered: true,
      })),
      p_invalid_tokens: null,
    });
  }
  if (built.length === 0) {
    return json(counts(caller, { claimed: allClaimed.length, sent: 0, failed: 0, revoked: 0 }));
  }

  /**
   * **The last look, and it is the last thing before the first send** (reviews 78, 78b).
   *
   * A claimed job's notification can be deleted inside the five-minute lease — award
   * revocation does exactly that (`20260904000100`) — and the payload this function is
   * holding would otherwise still go out. `live_push_jobs` answers which claimed ids
   * still have a queue row; `stillQueued` drops the rest.
   *
   * **It sits here, after the messages are built**, because 78b was right that a check
   * run earlier leaves the whole of `messagesFor` inside the window it is supposed to be
   * closing. `batch.ts` records what is honestly left after this: the milliseconds
   * between this answer and the request leaving, which no database read and network send
   * can be made atomic across.
   *
   * **It fails CLOSED**, which is the other half of 78b. If the database cannot say what
   * is still queued, sending is the unrecoverable direction — a push for a tier that no
   * longer exists cannot be taken back — and not sending is the recoverable one: nothing
   * is settled, the five-minute lease expires, and the batch is claimed again. That is
   * the same reasoning the `settle_push_batch` failure below already follows, and the
   * at-least-once guarantee doing its job.
   */
  const { data: live, error: liveError } = await db.rpc('live_push_jobs', {
    p_notification_ids: allClaimed.map((job) => job.notification_id),
  });
  if (liveError) {
    console.error('live_push_jobs failed, sending nothing:', liveError.message);
    return json({ error: 'could not verify the batch' }, 500);
  }

  const addressed = stillQueued(
    built,
    ((live ?? []) as ({ live_push_jobs: string } | string)[]).map((row) =>
      typeof row === 'string' ? row : row.live_push_jobs,
    ),
  );

  if (addressed.length === 0) {
    // Every claimed notification went away inside the lease. Nothing to send and nothing
    // to settle: those queue rows are already deleted.
    return json(counts(caller, { claimed: allClaimed.length, sent: 0, failed: 0, revoked: 0 }));
  }

  /**
   * Tickets, indexed in step with `addressed`.
   *
   * A chunk that fails as a whole contributes one synthetic retryable outcome per message
   * it contained, so the index alignment holds whatever happened — which is what lets the
   * summary below be written without knowing about chunking at all.
   */
  const outcomes: { retryable: boolean; dead: boolean; message: string | null }[] = [];
  // What was actually handed to Expo, in step with `outcomes`, and what missed its
  // deadline before it could be.
  const submitted: Addressed[] = [];
  const late: Addressed[] = [];

  for (const all of chunk(addressed)) {
    /**
     * The deadline, checked on each chunk immediately before it is submitted (Codex
     * re-review, MAJOR). A proactive message whose `expiration` has passed is dropped
     * here rather than handed to a provider that would refuse it or deliver it late. A
     * reactive message has no `expiration` and is always due.
     */
    const { due: batch, late: past } = partitionByDeadline(all, Date.now());
    late.push(...past);
    if (batch.length === 0) continue;

    const { tickets, failure } = await sendChunk(batch.map((entry) => entry.message));
    submitted.push(...batch);

    if (failure) {
      // One log line per failed chunk, not per message. It names no token: a token is an
      // operational secret and a function log is not the place for one.
      console.error(`push chunk of ${batch.length} failed: ${failure}`);
      for (let i = 0; i < batch.length; i += 1) {
        outcomes.push({ retryable: true, dead: false, message: failure });
      }
      continue;
    }

    for (const ticket of tickets) {
      outcomes.push({
        retryable: isRetryable(ticket),
        dead: isDeadToken(ticket),
        // Redacted for the same reason the chunk failure is, and by the same function.
        // This one does not reach a log — `summarise` carries it into `last_error` — but
        // Expo names the token it is rejecting, and `push_outbox` is a queue rather than
        // somewhere to keep a device address.
        message: ticket.status === 'error' ? redactTokens(ticket.message ?? '') : null,
      });
    }
  }

  const { results: sentResults, deadTokens } = summarise(submitted, (index) => outcomes[index]);
  const expired = lateResults(late, sentResults);
  const results = [...sentResults, ...expired];

  const { data: settled, error: settleError } = await db.rpc('settle_push_batch', {
    p_results: results,
    p_invalid_tokens: deadTokens.length ? deadTokens : null,
  });

  if (settleError) {
    // The sends happened. Not settling means the lease expires and they are attempted
    // again, which is the at-least-once guarantee doing its job rather than a data loss.
    console.error('settle_push_batch failed:', settleError.message);
    return json({ error: 'sent but not settled' }, 500);
  }

  const failed = sentResults.filter((r) => !r.delivered).length;
  return json(
    counts(caller, {
      // What the claim took, not what survived the last look before dispatch. A drop is
      // visible as claimed > sent + failed rather than by pretending it was never leased.
      claimed: allClaimed.length,
      sent: sentResults.length - failed,
      failed,
      revoked: (settled as { revoked?: number } | null)?.revoked ?? 0,
      // Proactive notifications whose deadline passed before submission. Not sent.
      expired: expired.length,
    }),
  );
});