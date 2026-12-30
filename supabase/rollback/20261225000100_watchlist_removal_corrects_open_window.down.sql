-- Rollback of 20261225000100_watchlist_removal_corrects_open_window (B1225 W).
--
-- One statement (a DO block), so it runs the same from psql, the SQL editor or a test,
-- and commits or fails as one transaction. Run it as the migration owner.
--
--   1. Notes every post a correction touched (hidden posts first, as the cascade does).
--   2. Restores the five functions exactly as they were at edecfd69 + 23aa71d4 + 1e22f0ec
--      (verbatim from the B1225 W snapshot).
--   3. Makes every withdrawn save a member again (withdrawn_at back to null).
--   4. Recounts those posts under the old rule. Each keeps its id, created_at, causal_at,
--      causal_step and last_activity_at: no bump, no new row, no notification. An emptied
--      post gets its titles back and is drawn again.
--   5. Drops the functions this migration added.
--
-- Kept on purpose: the nullable column feed_watchlist_titles.withdrawn_at, now all null and
-- read by nothing, and the inert app_config row feed.watchlist_corrections_enabled. Dropping
-- the column is a separate, deliberate contract step.
--
-- Softer alternative, no rollback: set feed.watchlist_corrections_enabled to false. New
-- corrections and undos stop, and the ones already made stay.
do $rollback$
declare
  v_affected uuid[] := '{}'::uuid[];
  v_column   boolean;
  v_post     record;
begin
  -- Safe to run twice, or where the forward migration never ran.
  v_column := exists (select 1 from information_schema.columns
                       where table_schema = 'public' and table_name = 'feed_watchlist_titles'
                         and column_name = 'withdrawn_at');

  if v_column then
    select coalesce(array_agg(distinct x.id), '{}'::uuid[])
      into v_affected
      from (
        select wt.event_id as id
          from feed_watchlist_titles wt
         where wt.withdrawn_at is not null
        union
        select fe.presented_in
          from feed_watchlist_titles wt
          join feed_events fe on fe.id = wt.event_id
         where wt.withdrawn_at is not null
           and fe.presented_in is not null
        union
        select fe.id
          from feed_events fe
         where fe.payload ? 'empty'
      ) x
     where x.id is not null;
  end if;

  -- _group_members, verbatim.
  execute $ddl$
CREATE OR REPLACE FUNCTION public._group_members(p_event_id uuid)
 RETURNS TABLE(media_item_id uuid, first_at timestamp with time zone, first_tiebreak bigint, acted_at timestamp with time zone, last_tiebreak bigint, action text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with raw as (
    select frt.media_item_id, frt.placed_at as at, frt.id as tiebreak, true as ranked
      from feed_ranking_titles frt
     where frt.event_id = p_event_id
    union all
    select wt.media_item_id, wt.added_at, wt.id, false
      from feed_watchlist_titles wt
     where wt.event_id = p_event_id
    union all
    select fe.media_item_id, fe.created_at, 0, true
      from feed_events fe
     where fe.presented_in = p_event_id
       and fe.type = 'title_ranked'
       and fe.media_item_id is not null
    union all
    select frt.media_item_id, frt.placed_at, frt.id, true
      from feed_events fe
      join feed_ranking_titles frt on frt.event_id = fe.id
     where fe.presented_in = p_event_id
    union all
    select wt.media_item_id, wt.added_at, wt.id, false
      from feed_events fe
      join feed_watchlist_titles wt on wt.event_id = fe.id
     where fe.presented_in = p_event_id
  ),
  ordered as (
    select r.*,
           row_number() over (partition by r.media_item_id order by r.at, r.tiebreak) as first_rn
      from raw r
  )
  select o.media_item_id,
         min(o.at),
         min(o.tiebreak) filter (where o.first_rn = 1),
         coalesce(max(o.at) filter (where o.ranked), max(o.at)),
         max(o.tiebreak),
         case when bool_or(o.ranked) then 'ranked' else 'saved' end
    from ordered o
   group by o.media_item_id;
$function$

$ddl$;

  -- _session_refresh, verbatim.
  execute $ddl$
CREATE OR REPLACE FUNCTION public._session_refresh(p_event_id uuid, p_excluding uuid DEFAULT NULL::uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_g        record;
  v_count    integer;
  v_ranked   integer;
  v_saved    integer;
  v_last     timestamptz;
  v_lead     uuid;
  v_action   text;
  v_type     text;
  v_media    uuid;
  v_bump     boolean;
begin
  select fe.id, fe.actor_id, fe.type, fe.media_item_id, fe.payload, fe.causal_at, fe.created_at
    into v_g
    from feed_events fe
   where fe.id = p_event_id;
  if v_g.id is null or v_g.type not in ('ranking_batch', 'watchlist_added') then
    return;
  end if;

  select count(*)::integer,
         (count(*) filter (where m.action = 'ranked'))::integer,
         (count(*) filter (where m.action = 'saved'))::integer,
         max(m.acted_at)
    into v_count, v_ranked, v_saved, v_last
    from _group_members(p_event_id) m
   where m.media_item_id is distinct from p_excluding
     and exists (select 1 from media_items mi where mi.id = m.media_item_id);

  if coalesce(v_count, 0) = 0 then
    return;
  end if;

  select m.media_item_id, m.action
    into v_lead, v_action
    from _group_members(p_event_id) m
   where m.media_item_id is distinct from p_excluding
     and exists (select 1 from media_items mi where mi.id = m.media_item_id)
   order by m.acted_at desc, m.last_tiebreak desc, m.media_item_id
   limit 1;

  v_type := case when v_ranked > 0 then 'ranking_batch' else 'watchlist_added' end;
  v_media := v_lead;
  /**
   * `feed_events_watchlist_once`: one watchlist_added row per (actor, title), hidden or not.
   * A post of saves alone is named by its newest surviving title that no other watchlist
   * post carries (a hidden post presented by this one may carry its own). If none can, the
   * post is a ranking group, whose title is not unique (Codex, PR 354): never the departing
   * title, so a catalogue delete never cascades the post away.
   */
  if v_type = 'watchlist_added' then
    select m.media_item_id
      into v_media
      from _group_members(p_event_id) m
     where m.media_item_id is distinct from p_excluding
       and exists (select 1 from media_items mi where mi.id = m.media_item_id)
       and not exists (
         select 1 from feed_events o
          where o.actor_id = v_g.actor_id and o.type = 'watchlist_added'
            and o.media_item_id = m.media_item_id and o.id <> p_event_id)
     order by m.acted_at desc, m.last_tiebreak desc, m.media_item_id
     limit 1;
    if v_media is null then
      v_type := 'ranking_batch';
      v_media := v_lead;
    end if;
  end if;

  v_bump := _activity_sessions_enabled() and v_last > v_g.causal_at;

  update feed_events
     set type = v_type,
         media_item_id = v_media,
         causal_at = case when v_bump then v_last else causal_at end,
         causal_step = case when v_bump then 0 else causal_step end,
         payload = payload || jsonb_build_object(
           'session', true,
           'count', v_count,
           'ranked', v_ranked,
           'saved', v_saved,
           'lead_action', v_action,
           'last_activity_at', greatest(
             coalesce((payload ->> 'last_activity_at')::timestamptz, v_last), v_last),
           -- A watchlist post written before this migration was windowed from its creation.
           'started_at', coalesce(payload -> 'started_at', to_jsonb(v_g.created_at)))
   where id = p_event_id;
end;
$function$

$ddl$;

  -- _post_watchlist_activity, verbatim.
  execute $ddl$
CREATE OR REPLACE FUNCTION public._post_watchlist_activity(p_actor uuid, p_media_item_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_grouping boolean;
  v_anchor   timestamptz;
  v_event    uuid;
begin
  if p_actor is null or p_media_item_id is null then
    return null;
  end if;

  perform _lock_activity_session(p_actor);

  if exists (
       select 1 from feed_watchlist_titles
        where actor_id = p_actor and media_item_id = p_media_item_id
     )
     or exists (
       select 1 from feed_events
        where actor_id = p_actor and media_item_id = p_media_item_id
          and type = 'watchlist_added'
     ) then
    return null;
  end if;

  v_grouping := not exists (
    select 1 from app_config
     where key = 'feed.watchlist_grouping_enabled' and value = 'false'::jsonb
  );

  if v_grouping then
    /**
     * Claimed, not merely read: `now()` is this transaction's start, so a save that began
     * before another writer's but took the actor's keys after it has a time earlier than
     * the window that writer committed. That window is then this save's, its start moving
     * back to it, exactly as for a late ranking note (WG5, RS5).
     */
    v_anchor := _claim_window_start(p_actor, now(), 'watchlist');
    v_event := _window_post(p_actor, v_anchor, 'watchlist');
  end if;

  if v_event is null then
    insert into feed_events (actor_id, type, media_item_id, payload, causal_at, causal_step)
    values (
      p_actor, 'watchlist_added', p_media_item_id,
      case when v_grouping
           then jsonb_build_object('count', 1, 'started_at', coalesce(v_anchor, now()),
                                   'session', true)
           else '{}'::jsonb end,
      now(), 0
    )
    returning id into v_event;
    if v_event is null then
      return null; -- silenced during an import
    end if;
  end if;

  insert into feed_watchlist_titles (event_id, actor_id, media_item_id)
  values (v_event, p_actor, p_media_item_id);

  if v_grouping then
    perform _session_refresh(v_event);
  end if;

  return v_event;
end;
$function$

$ddl$;

  -- set_watchlist, verbatim.
  execute $ddl$
CREATE OR REPLACE FUNCTION public.set_watchlist(p_operation_id uuid, p_media_item_id uuid, p_present boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  perform assert_can_write();

  if not _claim_operation(p_operation_id, 'set_watchlist') then
    return jsonb_build_object('status', 'already_applied');
  end if;

  if p_present is null then
    raise exception 'present is required' using errcode = '22023';
  end if;

  -- Refuses an id that is not a title, before anything is written.
  perform _media_kind(p_media_item_id);

  if p_present then
    insert into watchlist (user_id, media_item_id)
    values (auth.uid(), p_media_item_id)
    on conflict (user_id, media_item_id) do nothing;

    -- Same transaction: the post and the row commit together or not at all, and no
    -- temporary post is ever written to be deleted later.
    perform _post_watchlist_activity(auth.uid(), p_media_item_id);
  else
    -- The post outlives the row: "added" is a past-tense fact, and deleting it would take
    -- other people's reactions and comments with it.
    delete from watchlist
     where user_id = auth.uid() and media_item_id = p_media_item_id;
  end if;

  return jsonb_build_object('status', 'ok');
end;
$function$

$ddl$;

  -- _watchlist_group_keeps_its_post, verbatim.
  execute $ddl$
CREATE OR REPLACE FUNCTION public._watchlist_group_keeps_its_post()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_group record;
  v_next  uuid;
begin
  for v_group in
    with touched as (
      select wt.event_id from feed_watchlist_titles wt where wt.media_item_id = old.id
      union
      select frt.event_id from feed_ranking_titles frt where frt.media_item_id = old.id
      union
      select fe.id from feed_events fe where fe.media_item_id = old.id
      union
      -- A presented post (or ranking) holding the title: its group.
      select fe.presented_in from feed_events fe
       where fe.presented_in is not null
         and (fe.media_item_id = old.id
              or exists (select 1 from feed_watchlist_titles wt
                          where wt.event_id = fe.id and wt.media_item_id = old.id)
              or exists (select 1 from feed_ranking_titles frt
                          where frt.event_id = fe.id and frt.media_item_id = old.id))
    )
    select g.id as event_id, g.actor_id
      from touched t
      join feed_events g on g.id = t.event_id
     where g.type in ('ranking_batch', 'watchlist_added')
     -- Hidden posts first (Codex, PR 354): a post presented by a session owns its own
     -- membership, so it keeps its surviving members (and its row) through the cascade, and
     -- its visible session is then refreshed over them.
     order by (g.presented_in is null), g.id
  loop
    perform _lock_activity_session(v_group.actor_id);
    perform 1 from feed_events where id = v_group.event_id for update;

    select gm.media_item_id
      into v_next
      from _group_members(v_group.event_id) gm
      join media_items mi on mi.id = gm.media_item_id
     where gm.media_item_id <> old.id
     order by gm.acted_at desc, gm.last_tiebreak desc
     limit 1;

    if v_next is null then
      continue;
    end if;

    -- A session post's whole summary (Codex, PR 354): newest title, its action, the split,
    -- the kind, from the surviving members.
    if exists (select 1 from feed_events
                where id = v_group.event_id and coalesce((payload ->> 'session')::boolean, false)) then
      perform _session_refresh(v_group.event_id, old.id);
      continue;
    end if;

    update feed_events fe
       set media_item_id = case when fe.media_item_id = old.id then v_next
                                else fe.media_item_id end,
           payload = case when fe.payload ? 'count'
                          then fe.payload || jsonb_build_object('count', (
                                 select count(*)
                                   from _group_members(v_group.event_id) gm
                                   join media_items mi on mi.id = gm.media_item_id
                                  where gm.media_item_id <> old.id))
                          else fe.payload end
     where fe.id = v_group.event_id;
  end loop;

  return old;
end;
$function$

$ddl$;

  if v_column then
    update feed_watchlist_titles set withdrawn_at = null where withdrawn_at is not null;
  end if;

  for v_post in
    select fe.id, fe.actor_id, fe.payload, fe.causal_at, fe.causal_step
      from feed_events fe
     where fe.id = any (v_affected)
     order by (fe.presented_in is null), fe.id
  loop
    perform _lock_activity_session(v_post.actor_id);
    if coalesce((v_post.payload ->> 'session')::boolean, false) then
      perform _session_refresh(v_post.id);
    elsif v_post.payload ? 'count' then
      update feed_events
         set payload = payload || jsonb_build_object('count', (
               select count(*)
                 from _group_members(v_post.id) gm
                 join media_items mi on mi.id = gm.media_item_id))
       where id = v_post.id;
    end if;
    update feed_events
       set causal_at = v_post.causal_at,
           causal_step = v_post.causal_step,
           payload = case when v_post.payload ? 'last_activity_at'
                          then jsonb_set(payload - 'empty', '{last_activity_at}',
                                         v_post.payload -> 'last_activity_at')
                          else payload - 'empty' end
     where id = v_post.id;
  end loop;

  drop function if exists public._watchlist_keep_emptied_post(uuid, uuid, uuid);
  drop function if exists public._watchlist_restore_save(uuid, uuid);
  drop function if exists public._watchlist_withdraw_save(uuid, uuid);
  drop function if exists public._watchlist_recount(uuid);
  drop function if exists public._watchlist_window_open(uuid);
  drop function if exists public._watchlist_visible_post(uuid);
  drop function if exists public._watchlist_corrections_enabled();
end
$rollback$;
