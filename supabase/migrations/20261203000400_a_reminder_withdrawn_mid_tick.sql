-- A reminder withdrawn while a tick is collecting it (Codex review of #394, P1, 2026-11-30).
--
-- ---------------------------------------------------------------------------
-- THE RACE
-- ---------------------------------------------------------------------------
--
-- `_proactive_theatrical_collect` (20261203000300) reads its consenting rows through one
-- cursor and writes each notice afterwards, without a lock. A cancellation (Remind me off,
-- or the film taken off the Watchlist) that commits between the cursor's read and the
-- write finds nothing to withdraw, because the candidate does not exist yet or is still
-- uncommitted. The collector then writes the candidate and the inbox row anyway. The push
-- is stopped by `_proactive_invalid`, but the inbox row stays, and `my_notifications`
-- draws it: a notice the reader had already said no to.
--
-- ---------------------------------------------------------------------------
-- THE FIX: ONE LOCK PER (READER, FILM), AND CONSENT READ AGAIN UNDER IT
-- ---------------------------------------------------------------------------
--
--   * `_release_reminder_lock_key(reader, film)`: one advisory key per pair.
--   * The withdrawal (`_proactive_withdraw_unsent_theatrical`, reached from
--     `set_release_reminder(..., false)` and from the Watchlist delete trigger) takes that
--     lock, transaction-scoped, before it looks for anything to withdraw. It runs after the
--     cancelling `update release_reminders` in both callers, so by the time the lock is
--     released the cancellation is committed.
--   * The collector TRIES the same lock for each row before writing, and skips the row for
--     this tick when it is held. Then, under the lock and on a fresh read (each statement
--     of this volatile function takes its own snapshot under READ COMMITTED), it checks
--     again that the reminder is live and the film is still on the Watchlist.
--
-- Every interleaving then ends with no unsolicited inbox row:
--
--   * cancellation first, still open:  the collector cannot take the lock and skips; the
--                                      next tick reads the committed cancellation.
--   * cancellation committed mid-tick: the collector takes the lock, reads the cancelled
--                                      row again, and writes nothing.
--   * collector first:                 the cancellation waits for the tick to commit, then
--                                      finds the candidate and its inbox row and removes
--                                      them, as it always has.
--
-- The collector never WAITS on this lock, so it cannot join a deadlock with a transaction
-- that cancels several reminders at once (an account deletion's Watchlist cascade) while
-- holding some of these keys. A row skipped because its lock was busy is collected by the
-- next tick if its consent still holds; the lead is seven days, a tick is fifteen minutes.
-- The cancellation waits only on a tick, which takes no lock a cancellation holds (it
-- takes the global arbiter lock and per-reader arbiter locks; neither withdrawal path
-- does).
--
-- Not changed: what is collected, when, the once-per-release rules, the switches
-- (`proactive.theatrical_enabled` stays false), the client.
--
-- Rollback: docs/release/remind-me/rollback-20261203000400.sql restores both bodies as
-- 20261203000300 wrote them and drops the key function. Run it before
-- rollback-20261203000300.sql.

create or replace function _release_reminder_lock_key(p_user uuid, p_media uuid)
returns bigint
language sql
immutable
set search_path = public
as $$
  select hashtextextended('bingd.release_reminder:' || p_user::text || ':' || p_media::text, 0);
$$;

comment on function _release_reminder_lock_key(uuid, uuid) is
  'The advisory key shared by theatrical reminder collection and withdrawal for one (reader, film) (20261203000400). Internal.';

revoke execute on function _release_reminder_lock_key(uuid, uuid) from public, anon, authenticated;

create or replace function _proactive_withdraw_unsent_theatrical(p_user uuid, p_media uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_notes uuid[];
begin
  -- 20261203000400: serialised with the collector's write for this (reader, film). A tick
  -- that is writing this notice commits it first, so it is found below; a tick that comes
  -- after cannot take the lock until this cancellation has committed.
  perform pg_advisory_xact_lock(_release_reminder_lock_key(p_user, p_media));

  -- End every live candidate first (pending or already selected for tonight): a selected one
  -- whose outbox job goes with its inbox row would otherwise stay `selected` for ever, and be
  -- counted by the daily cap and proactive_status as a push that never happened.
  with ended as (
    update proactive_candidates
       set state = 'suppressed',
           suppression_reason = 'reminder_cancelled',
           decided_at = now(),
           selected_at = null,
           selected_local_date = null
     where recipient_id = p_user
       and media_item_id = p_media
       and type = 'theatrical_release'
       and state in ('pending', 'selected')
    returning notification_id
  )
  select array_agg(notification_id) filter (where notification_id is not null) into v_notes from ended;

  -- Then the unsent inbox rows: those just ended, and any of an already-suppressed notice.
  delete from notifications n
   using proactive_candidates pc
   where pc.recipient_id = p_user
     and pc.media_item_id = p_media
     and pc.type = 'theatrical_release'
     and pc.state <> 'sent'
     and n.id = pc.notification_id;
  if v_notes is not null then
    delete from notifications where id = any (v_notes);
  end if;
end;
$$;

revoke execute on function _proactive_withdraw_unsent_theatrical(uuid, uuid) from public, anon, authenticated;

create or replace function _proactive_theatrical_collect(p_now timestamptz default now())
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  r       record;
  c       proactive_candidates%rowtype;
  v_note  uuid;
  v_made  integer := 0;
  v_age   interval := make_interval(hours => _proactive_int('proactive.theatrical_max_read_age_hours', 36));
  v_lead  integer := coalesce(
            (select case when jsonb_typeof(v) = 'number' then (v #>> '{}')::integer end
               from (select _release_setting('release.movie_lead_days', '7'::jsonb) as v) s), 7);
  v_today date := (p_now at time zone 'UTC')::date;
begin
  for r in
    select rr.user_id, ev.id as event_id, ev.media_item_id, ev.scheduled_date, ev.region,
           ac.region as reader_region, ac.timezone
      from release_reminders rr
      join release_events ev on ev.media_item_id = rr.media_item_id
                            and ev.event_kind = 'theatrical_release'
                            and ev.region = 'US'
      join profiles p  on p.id = rr.user_id and p.status = 'active'
      join watchlist w on w.user_id = rr.user_id and w.media_item_id = rr.media_item_id
      left join account_context ac on ac.user_id = rr.user_id
     where rr.cancelled_at is null
       and ev.state = 'scheduled'
       -- Inside the lead, and never on or after the day.
       and ev.scheduled_date > v_today
       and ev.scheduled_date - v_lead <= v_today
       -- A date is not announced from a stale read.
       and ev.last_observed_at >= p_now - v_age
       -- A US date is a claim about the US: another country hears nothing; unknown keeps
       -- the inbox row and no push (below).
       and (ac.region is null or ac.region = ev.region)
       and not _proactive_title_watched(rr.user_id, ev.media_item_id)
       and _notifies(rr.user_id, 'watchlist_discovery')
       -- Once per release: nothing again after a notice for this release was selected or
       -- sent, or while one is still pending.
       and not exists (
             select 1 from proactive_candidates pc
              where pc.recipient_id = rr.user_id
                and pc.type = 'theatrical_release'
                and pc.metadata ->> 'release_event_id' = ev.id::text
                and pc.state in ('pending', 'selected', 'sent'))
     order by ev.scheduled_date, ev.id, rr.user_id
  loop
    -- 20261203000400: the withdrawal's lock for this (reader, film), tried and never
    -- awaited. Busy means a cancellation is in flight: leave the row to the next tick.
    if not pg_try_advisory_xact_lock(_release_reminder_lock_key(r.user_id, r.media_item_id)) then
      continue;
    end if;
    -- Consent read again under the lock, on this statement's own snapshot rather than the
    -- cursor's: a cancellation that committed after the cursor read the row is seen here.
    if not exists (select 1 from release_reminders rr2
                    where rr2.user_id = r.user_id and rr2.media_item_id = r.media_item_id
                      and rr2.cancelled_at is null)
       or not exists (select 1 from watchlist w2
                       where w2.user_id = r.user_id and w2.media_item_id = r.media_item_id) then
      continue;
    end if;

    c := null;
    insert into proactive_candidates (
      recipient_id, type, dedupe_key, media_item_id, priority, state, metadata,
      created_at, eligible_at, expires_at
    ) values (
      r.user_id, 'theatrical_release', r.event_id::text || ':' || r.scheduled_date::text,
      r.media_item_id, _proactive_priority('theatrical_release'), 'pending',
      jsonb_build_object('release_event_id', r.event_id, 'opens_on', r.scheduled_date,
                         'region', r.region, 'reminder', true),
      p_now, p_now,
      least(p_now + interval '72 hours',
            (r.scheduled_date::timestamp) at time zone coalesce(r.timezone, 'UTC'))
    )
    on conflict (recipient_id, type, dedupe_key) do nothing
    returning * into c;

    -- Already decided for this reader and this date, or outside a non-empty pilot.
    if c.id is null then
      continue;
    end if;
    v_made := v_made + 1;

    /**
     * One inbox row per release, ever. A notice for this release whose date moved before it
     * was sent (suppressed `release_changed`) already has a row, and my_notifications draws
     * it with the current date: that row is handed to the new date's candidate rather than
     * a second one written beside it.
     */
    select pc.notification_id into v_note
      from proactive_candidates pc
     where pc.recipient_id = r.user_id
       and pc.type = 'theatrical_release'
       and pc.metadata ->> 'release_event_id' = r.event_id::text
       and pc.notification_id is not null
       and pc.id <> c.id
     order by pc.created_at desc
     limit 1;
    if v_note is not null then
      update proactive_candidates set notification_id = null
       where notification_id = v_note and id <> c.id;
      update notifications
         set payload = payload || jsonb_build_object('candidate_id', c.id, 'opens_on', r.scheduled_date)
       where id = v_note;
    else
      insert into notifications (recipient_id, type, subject_type, subject_id, payload, created_at)
      values (r.user_id, 'theatrical_release', 'media_item', r.media_item_id,
              jsonb_build_object('candidate_id', c.id, 'opens_on', r.scheduled_date, 'region', r.region),
              p_now)
      returning id into v_note;
    end if;

    update proactive_candidates
       set notification_id    = v_note,
           state              = case when r.reader_region is null then 'suppressed' else 'pending' end,
           suppression_reason = case when r.reader_region is null then 'region_unknown' end,
           decided_at         = case when r.reader_region is null then p_now end
     where id = c.id;
  end loop;

  return v_made;
end;
$$;

comment on function _proactive_theatrical_collect(timestamptz) is
  'Since 20261203000300: turns explicit Remind me requests (release_reminders, not cancelled, film still on the Watchlist) into one theatrical_release inbox row and candidate when the US wide-theatrical date is within release.movie_lead_days (7), still in the future, and read within proactive.theatrical_max_read_age_hours. Watchlist membership alone is never consent. Once per (reader, release event, date); never again after a notice for the release was selected or sent. Unknown region keeps the inbox row and suppresses the push; another region hears nothing. Runs only behind proactive.generation_enabled and proactive.theatrical_enabled. Since 20261203000400: each write tries the (reader, film) lock the withdrawal takes, skips the row for this tick if it is held, and re-reads consent under it. Internal.';

revoke execute on function _proactive_theatrical_collect(timestamptz) from public, anon, authenticated;
