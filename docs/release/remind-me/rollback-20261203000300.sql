-- Rollback for 20261203000300_a_reminder_somebody_asked_for.sql.
--
-- Turn the feature off first, without this script: proactive.theatrical_enabled = false stops
-- every reminder at collection, selection and the claim. This script then restores the
-- previous collector (with one added guard against a second notice) and selection bodies and removes the reminder table. The
-- reasons vocabulary keeps `reminder_cancelled` (rows may already carry it, and the check
-- constraints read the list); an extra word is inert.
--
-- WARNING: the restored collector is the pre-reminder one, which would tell EVERY US
-- watchlister of a film once proactive.theatrical_enabled is true. Leave that switch false
-- after a rollback.
begin;

drop trigger if exists watchlist_release_reminder_off on watchlist;
drop function if exists _release_reminder_off_watchlist();
drop function if exists set_release_reminder(uuid, uuid, boolean);
drop function if exists _proactive_withdraw_unsent_theatrical(uuid, uuid);

create or replace function _proactive_theatrical_collect(p_now timestamptz default now())
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  e        record;
  r        record;
  c        proactive_candidates%rowtype;
  v_note   uuid;
  v_made   integer := 0;
  v_age    interval := make_interval(hours => _proactive_int('proactive.theatrical_max_read_age_hours', 36));
begin
  for e in
    select ev.*
      from release_events ev
     where ev.event_kind = 'theatrical_release'
       and ev.region = 'US'
       and ev.state = 'scheduled'
       and ev.evaluation = 'done'
       and ev.evaluated_at > p_now - interval '48 hours'
       and ev.scheduled_date > (p_now at time zone 'UTC')::date
       and ev.last_observed_at >= p_now - v_age
     order by ev.scheduled_date, ev.id
  loop
    for r in
      select w.user_id, ac.region, ac.timezone
        from watchlist w
        join profiles p on p.id = w.user_id and p.status = 'active'
        left join account_context ac on ac.user_id = w.user_id
       where w.media_item_id = e.media_item_id
         -- Added by this rollback: never a second notice for a release a reader was already
         -- told about under the reminder model, whose dedupe key was `event:date`.
         and not exists (select 1 from proactive_candidates pc
                          where pc.recipient_id = w.user_id and pc.type = 'theatrical_release'
                            and pc.metadata ->> 'release_event_id' = e.id::text
                            and pc.state in ('pending', 'selected', 'sent'))
         and (ac.region is null or ac.region = e.region)
         and not _proactive_title_watched(w.user_id, e.media_item_id)
         -- Muted means untouched, as for social: nothing is recorded for a reader with
         -- Watchlist & discovery off, so turning it back on inside the two days still
         -- lets this release reach them, once.
         and _notifies(w.user_id, 'watchlist_discovery')
       order by w.user_id
    loop
      c := null;
      insert into proactive_candidates (
        recipient_id, type, dedupe_key, media_item_id, priority, state, metadata,
        created_at, eligible_at, expires_at
      ) values (
        r.user_id, 'theatrical_release', e.id::text, e.media_item_id,
        _proactive_priority('theatrical_release'), 'pending',
        jsonb_build_object('release_event_id', e.id, 'opens_on', e.scheduled_date, 'region', e.region),
        p_now, p_now,
        -- Timely until the day before it opens, and never longer than three days: a
        -- week's notice that arrives with one day left is not what was promised.
        least(p_now + interval '72 hours',
              (e.scheduled_date::timestamp) at time zone coalesce(r.timezone, 'UTC'))
      )
      on conflict (recipient_id, type, dedupe_key) do nothing
      returning * into c;

      -- Somebody already decided this reader and this release. Once, ever.
      if c.id is null then
        continue;
      end if;
      v_made := v_made + 1;

      insert into notifications (recipient_id, type, subject_type, subject_id, payload, created_at)
      values (r.user_id, 'theatrical_release', 'media_item', e.media_item_id,
              jsonb_build_object('candidate_id', c.id, 'opens_on', e.scheduled_date, 'region', e.region),
              p_now)
      returning id into v_note;

      update proactive_candidates
         set notification_id    = v_note,
             state              = case when r.region is null then 'suppressed' else 'pending' end,
             suppression_reason = case when r.region is null then 'region_unknown' end,
             decided_at         = case when r.region is null then p_now end
       where id = c.id;
    end loop;
  end loop;

  return v_made;
end;
$$;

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

drop function if exists _release_reminder_active(uuid, uuid);
drop table if exists release_reminders;

commit;
