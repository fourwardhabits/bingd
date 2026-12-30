-- Only friend activity on saved titles. Do not change the other reminder types.
set local lock_timeout = '3s';
set local statement_timeout = '45s';
set local search_path = public, pg_temp;

-- A recent save OR the first 14 calendar days of a release. Respect regional
-- dates, including postponements and withdrawals, before the catalogue fallback.
create function public._social_interest_until(p_reader uuid, p_title uuid, p_saved timestamptz, p_now timestamptz)
returns timestamptz language sql stable security definer set search_path=public,pg_temp as $$
  with dates as (
    select case when e.id is null then m.release_date
                when e.state = 'withdrawn' then null
                else coalesce(e.released_on, e.scheduled_date) end as opening,
           coalesce(ac.timezone,'UTC') as zone
    from media_items m
    left join account_context ac on ac.user_id=p_reader
    left join release_events e on e.media_item_id=m.id
       and e.event_kind=case when m.kind='season' then 'season_premiere' else 'theatrical_release' end
       and e.region=case when m.kind='season' then '' else coalesce(ac.region,'US') end
    where m.id=p_title
  )
  select greatest(p_saved + interval '336 hours',
                  case when opening <= (p_now at time zone zone)::date
                       then (opening+14)::timestamp at time zone zone end)
    from dates where p_saved <= p_now;
$$;
revoke all on function public._social_interest_until(uuid,uuid,timestamptz,timestamptz) from public, anon, authenticated;

-- Preserve the existing friend, pilot, preference, deduplication and transaction rules.
create or replace function _proactive_social_on_activity()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_reader uuid;
  v_saved timestamptz;
  v_until timestamptz;
  v_first  text;
  v_pilot  uuid[];
begin
  if new.type not in ('title_ranked', 'title_logged') or new.media_item_id is null then
    return null;
  end if;
  if _importing() then
    return null;
  end if;
  if new.created_at < now() - interval '1 day' then
    return null;
  end if;
  -- Fail closed: only an explicit true generates anything (seeded false).
  if not _proactive_generation_enabled() then
    return null;
  end if;
  -- 20261130001100. The type's own switch, also seeded false.
  if not _proactive_social_enabled() then
    return null;
  end if;

  -- 20261031000100. ONE QUALIFYING EVENT PER TRANSACTION (section 9's header). The
  -- setting is transaction-local, so it is unset ('' or null) at the start of every
  -- transaction; the first qualifying event claims it and any other is skipped.
  v_first := nullif(current_setting('bingd.proactive.social_event_id', true), '');
  if v_first is not null and v_first <> new.id::text then
    raise warning 'watchlist_social: skipped (second_qualifying_event_in_transaction)';
    return null;
  end if;
  perform set_config('bingd.proactive.social_event_id', new.id::text, true);

  -- 20261130001100. Null: no pilot restriction. Empty: nobody (a malformed list).
  v_pilot := _proactive_pilot_recipients();

  for v_reader, v_saved in
    select w.user_id, w.created_at
      from watchlist w
      join profiles rp on rp.id = w.user_id and rp.status = 'active'
     where w.media_item_id = new.media_item_id
       and w.user_id <> new.actor_id
       and (v_pilot is null or w.user_id = any (v_pilot))
       and exists (select 1 from follows f
                    where f.follower_id = w.user_id and f.followee_id = new.actor_id and f.state = 'approved')
       and exists (select 1 from follows f
                    where f.follower_id = new.actor_id and f.followee_id = w.user_id and f.state = 'approved')
       and can_view_profile(w.user_id, new.actor_id)
       and not _proactive_title_watched(w.user_id, new.media_item_id)
     order by w.user_id
  loop
    begin
      v_until := _social_interest_until(v_reader,new.media_item_id,v_saved,now());
      if v_until is null or v_until <= now() then continue; end if;
      -- 20261130001100. Meaningful affinity, asked last because it is the dearest check.
      if not _proactive_friend_qualifies(v_reader, new.actor_id, now()) then
        continue;
      end if;
      perform _proactive_social_add(v_reader, new.actor_id, new.media_item_id, new.id, now());
      -- The arbiter, push claim and Expo delivery deadline all use expires_at.
      -- Never extend a previous deadline or revive a closed cluster.
      update proactive_candidates
         set expires_at = least(expires_at, v_until),
             metadata = metadata || jsonb_build_object('social_interest_until',v_until)
       where recipient_id = v_reader and type = 'watchlist_social'
         and media_item_id = new.media_item_id and state in ('pending','selected')
         and window_ends_at > now()
         and (expires_at > v_until or not metadata ? 'social_interest_until');
    exception when others then
      raise warning 'watchlist_social: % (%)', sqlerrm, sqlstate;
    end;
  end loop;

  return null;
end;
$$;


-- Cap existing queued or pending alerts once, without rewriting any inbox rows.
with deadlines as (
  select c.id, _social_interest_until(c.recipient_id,c.media_item_id,w.created_at,now()) as cutoff
    from proactive_candidates c
    join watchlist w on w.user_id=c.recipient_id and w.media_item_id=c.media_item_id
   where c.type='watchlist_social' and c.state in ('pending','selected')
)
update proactive_candidates c set expires_at=least(c.expires_at,greatest(c.created_at, d.cutoff)),
 metadata=c.metadata || jsonb_build_object('social_interest_until',d.cutoff)
 from deadlines d where c.id=d.id and d.cutoff is not null
 and c.type='watchlist_social' and c.state in ('pending','selected');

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
    -- The deadline handles elapsed time. Recheck a moved or withdrawn
    -- release for clusters governed by the new window, including queued ones.
    if c.metadata ? 'social_interest_until' and not exists (
      select 1 from watchlist w
       where w.user_id=c.recipient_id and w.media_item_id=c.media_item_id
         and _social_interest_until(w.user_id,w.media_item_id,w.created_at,p_now)>p_now
    ) then
      return 'release_changed';
    end if;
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

-- Resolve the caller's own notification only. Rank friends in the same order
-- as the inbox. Prefer a rating over a log by the same person. Check visibility
-- again at tap time, including the presentation rule from feed_events_read.
create function public.watchlist_social_post(p_notification_id uuid)
returns uuid language sql stable security definer set search_path=public,pg_temp as $$
  select e.id
  from notifications n
  join proactive_candidates c on c.notification_id=n.id and c.recipient_id=n.recipient_id
    and c.type='watchlist_social' and c.media_item_id=n.subject_id
  cross join lateral _proactive_ranked_social_actors(c.id,n.recipient_id,now()) a
  join proactive_cluster_actors ca on ca.candidate_id=c.id and ca.actor_id=a.actor_id
  join feed_events e on e.id=ca.feed_event_id and e.actor_id=a.actor_id and e.media_item_id=c.media_item_id
  where n.id=p_notification_id and n.recipient_id=auth.uid()
    and n.type='watchlist_social' and n.subject_type='media_item'
    and e.type in ('title_ranked','title_logged') and e.presented_in is null and can_i_view(e.actor_id)
  order by a.rn, (e.type='title_ranked') desc, e.created_at desc, e.id
  limit 1;
$$;
revoke all on function public.watchlist_social_post(uuid) from public,anon;
grant execute on function public.watchlist_social_post(uuid) to authenticated;
