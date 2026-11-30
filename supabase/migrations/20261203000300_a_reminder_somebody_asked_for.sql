-- A reminder somebody asked for (founder brief, 2026-11-29: one-tap upcoming movie reminders).
--
-- **Remind me** on an upcoming movie's title page asks for one notice about seven days before
-- its theatrical release. This is the smallest change to the existing release-awareness and
-- proactive pipeline that delivers it, and it turns nothing on.
--
-- ---------------------------------------------------------------------------
-- WHAT IS REUSED, UNCHANGED
-- ---------------------------------------------------------------------------
--
--   * release_events / release_observe / the refresh: the US wide-theatrical date per film,
--     kept current, TBA and delays included (20260930000100 onward). A reminder needs the
--     film polled, and a Watchlist entry is what puts it in release_subjects, so Remind me
--     adds it to the Watchlist.
--   * the `theatrical_release` notification type: its inbox row, push copy ("Opens ...  You
--     saved it to your Watchlist."), title-page deep link, arbiter, caps, 17:00-20:00 local
--     window, timezone rule, client-version gate, claim_push_batch's at-most-once, and the
--     preference category (Watchlist & discovery).
--   * every switch: proactive.generation_enabled, proactive.theatrical_enabled (seeded false,
--     still false), proactive.push_enabled, and proactive.pilot_recipients, which limits who
--     can get any candidate at all. Nothing here writes app_config.
--
-- ---------------------------------------------------------------------------
-- WHAT CHANGES
-- ---------------------------------------------------------------------------
--
-- 1. `release_reminders`: one row per (reader, film) the reader explicitly asked about.
--    `cancelled_at` null is consent; set means taken back. Owner-readable; written only by
--    `set_release_reminder` and by the Watchlist-removal trigger below.
--
-- 2. `set_release_reminder(op, film, on)`: on adds the film to the Watchlist if it is not
--    there (the existing set_watchlist path, so Feed activity is what a Watchlist tap makes)
--    and records consent; off cancels it. Idempotent per operation and per state, so a
--    repeated tap is one Watchlist entry and one request. Refuses a film that is not a
--    movie or is already out.
--
-- 3. Removing the film from the Watchlist cancels its reminder (explicit and simple: the
--    reminder lives on the Watchlist entry). Adding it back does not restore it.
--
-- 4. **The theatrical collector is scoped to reminders.** Before this, it would have told
--    every US watchlister of a film (it never ran in production: theatrical_enabled is
--    false). Now it reads `release_reminders` only, so Watchlist membership is never
--    consent. It arms when the date is within release.movie_lead_days (7) and still in the
--    future, on a fresh read, as before; a date first known inside the week fires on the
--    next tick with less notice (the existing policy); on or after the day, never.
--    Dedupe: one candidate per (reader, release event, date) and one inbox row per (reader,
--    release event), ever. A notice that was selected or sent ends that reminder for the
--    release (a later delay is not announced again, as release-awareness §E2 already
--    decided); a candidate suppressed because the date moved before it was sent lets the
--    new date be announced instead, on the same inbox row.
--
-- 5. `_proactive_invalid` adds `reminder_cancelled`: a candidate whose reminder was
--    cancelled, or whose film left the Watchlist, is dropped at selection and at the claim.
--
-- No backfill: nobody has a reminder until they tap Remind me on a build that has it.
-- Applying this changes nothing anybody receives. Rollback:
-- docs/release/remind-me/rollback-20261203000300.sql.

create table release_reminders (
  user_id        uuid not null references profiles(id) on delete cascade,
  media_item_id  uuid not null references media_items(id) on delete cascade,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  cancelled_at   timestamptz,
  primary key (user_id, media_item_id)
);

create index release_reminders_active on release_reminders (media_item_id) where cancelled_at is null;

comment on table release_reminders is
  'Explicit consent to one theatrical-release reminder (Remind me, 20261203000300). cancelled_at null is consent. The theatrical collector reads only this table; Watchlist membership alone is never consent. Owner-readable; written by set_release_reminder and the Watchlist-removal trigger.';

alter table release_reminders enable row level security;
revoke all on release_reminders from anon, authenticated;
grant select on release_reminders to authenticated;

create policy release_reminders_own on release_reminders
  for select to authenticated
  using (user_id = auth.uid());

create or replace function _release_reminder_active(p_user uuid, p_media uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from release_reminders
                  where user_id = p_user and media_item_id = p_media and cancelled_at is null);
$$;

revoke execute on function _release_reminder_active(uuid, uuid) from public, anon, authenticated;

-- Taking a reminder back also takes back what it has written and not yet delivered: the
-- inbox row of a notice that was collected but not sent. A sent notice stays, as history.
-- Named for the proactive ledger it belongs to, beside the collector that wrote the row:
-- no release-awareness function touches notifications (release-awareness.test.mjs).
create or replace function _proactive_withdraw_unsent_theatrical(p_user uuid, p_media uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_notes uuid[];
begin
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

create or replace function set_release_reminder(
  p_operation_id  uuid,
  p_media_item_id uuid,
  p_on            boolean
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_kind     media_kind;
  v_date     date;
  v_released boolean;
  v_listed   boolean;
  v_us_state text;
  v_us_date  date;
  v_today    date;
begin
  perform assert_can_write();

  if p_on is null then
    raise exception 'on is required' using errcode = '22023';
  end if;

  select kind, release_date into v_kind, v_date from media_items where id = p_media_item_id;
  if v_kind is null then
    raise exception 'unknown media item' using errcode = 'P0002';
  end if;

  if not _claim_operation(p_operation_id, 'set_release_reminder') then
    return jsonb_build_object('status', 'already_applied',
                              'on', _release_reminder_active(auth.uid(), p_media_item_id));
  end if;

  if not p_on then
    update release_reminders
       set cancelled_at = now(), updated_at = now()
     where user_id = auth.uid() and media_item_id = p_media_item_id and cancelled_at is null;
    perform _proactive_withdraw_unsent_theatrical(auth.uid(), p_media_item_id);
    return jsonb_build_object('status', 'ok', 'on', false);
  end if;

  if v_kind <> 'movie' then
    raise exception 'only a movie can have a release reminder' using errcode = '22023';
  end if;

  -- Out already, judged as the title page judges it: the US wide-theatrical event decides
  -- first (a festival or overseas premiere is not the US release), and only without an
  -- upcoming US date does a past primary date mean the film is out.
  -- The reader's calendar day, as the title page counts it: a film opening tomorrow in
  -- Los Angeles is not "already out" because it is already tomorrow in UTC.
  select (now() at time zone coalesce(
            (select ac.timezone from account_context ac
              where ac.user_id = auth.uid()
                and ac.timezone in (select name from pg_timezone_names)), 'UTC'))::date
    into v_today;

  select e.state, e.scheduled_date into v_us_state, v_us_date
    from release_events e
   where e.media_item_id = p_media_item_id
     and e.event_kind = 'theatrical_release'
     and e.region = 'US';
  v_released := v_us_state in ('released', 'withdrawn')
             or (v_us_state = 'scheduled' and v_us_date <= v_today)
             or (not (v_us_state is not distinct from 'scheduled' and v_us_date > v_today)
                 and v_date is not null and v_date <= v_today);
  if v_released then
    return jsonb_build_object('status', 'released', 'on', false);
  end if;

  -- The notice is a US wide-theatrical date. A reader who reports another country would be
  -- told "Reminder set" and never hear anything, so the request is refused instead.
  if exists (select 1 from account_context ac
              where ac.user_id = auth.uid() and ac.region is not null and ac.region <> 'US') then
    return jsonb_build_object('status', 'region_unsupported', 'on', false);
  end if;

  select exists (select 1 from watchlist where user_id = auth.uid() and media_item_id = p_media_item_id)
    into v_listed;
  if not v_listed then
    -- The existing Watchlist path, so the row and its Feed activity are exactly what the
    -- Watchlist button writes. Its own operation id: this request's id is already claimed.
    perform set_watchlist(gen_random_uuid(), p_media_item_id, true);
  end if;

  insert into release_reminders (user_id, media_item_id)
  values (auth.uid(), p_media_item_id)
  on conflict (user_id, media_item_id) do update
    set cancelled_at = null,
        updated_at = case when release_reminders.cancelled_at is null
                          then release_reminders.updated_at else now() end;

  return jsonb_build_object('status', 'ok', 'on', true, 'watchlisted', not v_listed);
end;
$$;

comment on function set_release_reminder(uuid, uuid, boolean) is
  'Remind me (20261203000300). on: adds the movie to the caller''s Watchlist if absent (through set_watchlist) and records explicit consent to one theatrical-release reminder; off: cancels it. Idempotent by the operation ledger and by state. Answers {status: ok|already_applied|released|region_unsupported, on, watchlisted}.';

revoke execute on function set_release_reminder(uuid, uuid, boolean) from public, anon;
grant execute on function set_release_reminder(uuid, uuid, boolean) to authenticated;

-- Removing the film from the Watchlist takes the reminder with it.
create or replace function _release_reminder_off_watchlist()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update release_reminders
     set cancelled_at = now(), updated_at = now()
   where user_id = old.user_id and media_item_id = old.media_item_id and cancelled_at is null;
  perform _proactive_withdraw_unsent_theatrical(old.user_id, old.media_item_id);
  return null;
end;
$$;

revoke execute on function _release_reminder_off_watchlist() from public, anon, authenticated;

drop trigger if exists watchlist_release_reminder_off on watchlist;
create trigger watchlist_release_reminder_off
  after delete on watchlist
  for each row execute function _release_reminder_off_watchlist();


-- ---------------------------------------------------------------------------
-- The reasons vocabulary learns one word
-- ---------------------------------------------------------------------------

create or replace function _proactive_reasons()
returns text[]
language sql immutable
as $$
  select array[
    -- No longer true (suppressed at once).
    'preference_off', 'not_on_watchlist', 'already_watched', 'inactive_recipient',
    'below_threshold', 'release_changed', 'release_stale', 'too_late', 'region_unknown',
    -- Holding it back while it is still timely (recorded as last_block_reason; becomes the
    -- suppression reason if the candidate expires while held).
    'kill_switch', 'no_timezone', 'client_unsupported', 'no_device', 'quiet_window',
    'higher_priority_selected', 'daily_cap', 'weekly_cap', 'type_cooldown', 'title_cooldown',
    -- Expired with nothing in particular holding it.
    'expired',
    -- Selected, but by the time the sender claimed it the reader's evening window (or the
    -- local day it was selected for) had passed: a stalled drain recovering late. Terminal.
    'outside_window',
    -- A US theatrical candidate whose reader no longer reports a US region.
    'region_mismatch',
    -- A claim of a job whose candidate was already handed to the sender: at most once.
    -- Reported by the claim and never written over the `sent` state.
    'already_sent',
    -- 20261031000100, season_premiere: the operator switch is off; no valid operator
    -- verification of US availability; the reader no longer has a saved series or season
    -- or a watch of the season before.
    'season_disabled', 'availability_unverified', 'no_season_interest',
    -- 20261130001100: the type's operator switch is off; the recipient is not on a
    -- non-empty pilot allowlist.
    'social_disabled', 'theatrical_disabled', 'outside_pilot',
    -- 20261203000300: a theatrical reminder the reader cancelled (or whose title left their
    -- Watchlist) before it was sent.
    'reminder_cancelled'
  ]::text[];
$$;


-- ---------------------------------------------------------------------------
-- The theatrical collector, scoped to explicit reminders
-- ---------------------------------------------------------------------------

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
  'Since 20261203000300: turns explicit Remind me requests (release_reminders, not cancelled, film still on the Watchlist) into one theatrical_release inbox row and candidate when the US wide-theatrical date is within release.movie_lead_days (7), still in the future, and read within proactive.theatrical_max_read_age_hours. Watchlist membership alone is never consent. Once per (reader, release event, date); never again after a notice for the release was selected or sent. Unknown region keeps the inbox row and suppresses the push; another region hears nothing. Runs only behind proactive.generation_enabled and proactive.theatrical_enabled. Internal.';

revoke execute on function _proactive_theatrical_collect(timestamptz) from public, anon, authenticated;


-- ---------------------------------------------------------------------------
-- Selection and the claim: a cancelled reminder is dropped
-- ---------------------------------------------------------------------------

create or replace function _proactive_invalid(p_candidate uuid, p_now timestamptz)
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  c        proactive_candidates%rowtype;
  e        release_events%rowtype;
  v_tz     text;
  v_region text;
  v_today  date;
  v_event  uuid;
  v_reason text;
begin
  select * into c from proactive_candidates where id = p_candidate;
  if not found then
    return 'inactive_recipient';
  end if;

  if not exists (select 1 from profiles where id = c.recipient_id and status = 'active') then
    return 'inactive_recipient';
  end if;
  if not _notifies(c.recipient_id, 'watchlist_discovery') then
    return 'preference_off';
  end if;
  -- 20261130001100. A non-empty pilot allowlist that does not list this reader.
  if not _proactive_pilot_allows(c.recipient_id) then
    return 'outside_pilot';
  end if;

  if c.type = 'season_premiere' then
    -- The operator switch first: off means no season reaches anybody, including one
    -- already selected for tonight (Codex final decision).
    if not _proactive_season_enabled() then
      return 'season_disabled';
    end if;
    v_event := (c.metadata ->> 'release_event_id')::uuid;
    if _proactive_season_touched(c.recipient_id, c.media_item_id) then
      return 'already_watched';
    end if;
    if _proactive_season_interest(c.recipient_id, v_event) is null then
      return 'no_season_interest';
    end if;
    v_reason := _proactive_season_release_reason(v_event, p_now);
    if v_reason is not null then
      return v_reason;
    end if;
    -- The reader's CURRENT region, as for a film: availability in the US is a claim about
    -- the US, and a timezone is never taken for a country.
    select region into v_region from account_context where user_id = c.recipient_id;
    if v_region is null then
      return 'region_unknown';
    end if;
    if v_region is distinct from 'US' then
      return 'region_mismatch';
    end if;
    if _proactive_season_verified_on(v_event, 'US', p_now)
         is distinct from (c.metadata ->> 'available_on')::date then
      return 'availability_unverified';
    end if;
    return null;
  end if;

  -- 20261130001100. The type's operator switch, as for seasons above: off means none of
  -- that type reaches anybody, including one already selected for tonight.
  if c.type = 'watchlist_social' and not _proactive_social_enabled() then
    return 'social_disabled';
  end if;
  if c.type = 'theatrical_release' and not _proactive_theatrical_enabled() then
    return 'theatrical_disabled';
  end if;
  -- 20261203000300. A theatrical notice goes only to a reader who asked for it and has not
  -- taken the request back (Remind me). Watchlist membership alone is never consent.
  if c.type = 'theatrical_release' and not _release_reminder_active(c.recipient_id, c.media_item_id) then
    return 'reminder_cancelled';
  end if;

  if not exists (select 1 from watchlist w where w.user_id = c.recipient_id and w.media_item_id = c.media_item_id) then
    return 'not_on_watchlist';
  end if;
  if _proactive_title_watched(c.recipient_id, c.media_item_id) then
    return 'already_watched';
  end if;

  if c.type = 'watchlist_social' then
    if (select count(*) from _proactive_social_actors(c.id, c.recipient_id))
         < _proactive_int('proactive.social_threshold', 2) then
      return 'below_threshold';
    end if;

  elsif c.type = 'theatrical_release' then
    select * into e from release_events where id = (c.metadata ->> 'release_event_id')::uuid;
    if not found
       or e.state <> 'scheduled'
       or e.scheduled_date is distinct from (c.metadata ->> 'opens_on')::date then
      return 'release_changed';
    end if;
    if e.last_observed_at < p_now - make_interval(hours => _proactive_int('proactive.theatrical_max_read_age_hours', 36)) then
      return 'release_stale';
    end if;
    -- The reader's CURRENT region (Codex review): a US date is a claim about the US, so a
    -- reader who has since reported another country, or no country, is not told it.
    select timezone, region into v_tz, v_region from account_context where user_id = c.recipient_id;
    if v_region is null then
      return 'region_unknown';
    end if;
    if v_region is distinct from e.region then
      return 'region_mismatch';
    end if;
    v_today := (p_now at time zone coalesce(v_tz, 'UTC'))::date;
    -- The point is notice. On the day itself it is a day-of push, which v1 never sends.
    if v_today >= e.scheduled_date then
      return 'too_late';
    end if;
  end if;

  return null;
end;
$$;

comment on function _proactive_invalid(uuid, timestamptz) is
  'Null if a proactive candidate is still true, else the permanent reason it is not (see 20261130001100 for the full list). Since 20261203000300: reminder_cancelled, a theatrical_release candidate whose release_reminders row is cancelled or absent. Asked before selection and again at send. Internal.';
