/**
 * **A manual removal inside the open window corrects its post** (B1225 W).
 *
 * Until now `set_watchlist(false)` deleted the row and left the post alone ("the post
 * outlives the row", 20260820000300). That stays the rule once the window has closed, and
 * for everything written before this migration: nothing is rewritten or backfilled.
 *
 * Inside the window, an explicit removal that actually deletes a row now takes the title
 * out of the same post: its count and split, its leader, the rails, View all, and every
 * read that goes through `_group_members`. The window is the existing fixed one, from
 * the post's `started_at`, which a ranking and a save share: `[started_at, started_at +
 * _activity_session_window())`, on the database clock. So 29:59 is inside and 30:00 is not.
 *
 *   - **Physical membership is kept**, marked `withdrawn_at`. It is still the
 *     "announced once" key (`feed_watchlist_titles` UNIQUE (actor_id, media_item_id)),
 *     and a re-add inside the window clears the mark. That is the undo, and it does not bump.
 *   - **No bump and no new row.** Correcting the post keeps its id, `created_at`,
 *     `causal_at`, `causal_step` and `last_activity_at`. Nothing is inserted, so
 *     `feed_events_watchlist_social` (AFTER INSERT) cannot fire: no notification.
 *   - **An emptied post keeps its row**, its reactions, comments and links. It is marked
 *     `empty` with `count` 0, and the Feed and the profile's Recent activity skip it. A new
 *     save inside the window brings it back as the session's post.
 *   - **Untouched:** automatic removals (`_leave_watchlist` on logging does not go through
 *     `set_watchlist`), single-title mode (`feed.watchlist_grouping_enabled` false), ranking
 *     members, and a removal of a title that was not on the watchlist.
 *   - **Kill switch:** `feed.watchlist_corrections_enabled` false stops new corrections and
 *     undos and keeps the ones already made. Full rollback:
 *     `supabase/rollback/20261225000100_watchlist_removal_corrects_open_window.down.sql`.
 */

alter table public.feed_watchlist_titles
  add column if not exists withdrawn_at timestamptz;

comment on column public.feed_watchlist_titles.withdrawn_at is
  'B1225 W: set when the actor removed this title from their watchlist inside its post''s '
  'open window. The row stays as the announced-once key; membership reads skip it.';

insert into app_config (key, value)
values ('feed.watchlist_corrections_enabled', 'true'::jsonb)
on conflict (key) do nothing;

CREATE OR REPLACE FUNCTION public._watchlist_corrections_enabled()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  -- Corrections are a grouped-post rule: single-title mode keeps the old one.
  select not exists (select 1 from app_config
                      where key = 'feed.watchlist_corrections_enabled' and value = 'false'::jsonb)
     and not exists (select 1 from app_config
                      where key = 'feed.watchlist_grouping_enabled' and value = 'false'::jsonb);
$function$
;

CREATE OR REPLACE FUNCTION public._watchlist_visible_post(p_event_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_id   uuid := p_event_id;
  v_up   uuid;
  v_hops integer := 0;
begin
  -- The post a reader sees: a hidden post presented by a session is read through it.
  loop
    select fe.presented_in into v_up from feed_events fe where fe.id = v_id;
    if not found then
      return null;
    end if;
    exit when v_up is null;
    v_id := v_up;
    v_hops := v_hops + 1;
    if v_hops > 8 then
      return null;
    end if;
  end loop;
  return v_id;
end;
$function$
;

CREATE OR REPLACE FUNCTION public._watchlist_window_open(p_event_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  -- The same post shape `_window_post` joins, and the same half-open window as
  -- `_window_anchor`: `now()` is the database's transaction time.
  select exists (
    select 1
      from feed_events e
     where e.id = p_event_id
       and e.presented_in is null
       and not (e.payload ? 'consolidation_batch')
       and not coalesce((e.payload ->> 'dissolved')::boolean, false)
       and ((e.type = 'watchlist_added' and e.payload ? 'count')
            or (e.type = 'ranking_batch'
                and (e.payload ? 'started_at'
                     or coalesce((e.payload ->> 'session')::boolean, false))))
       and now() < coalesce((e.payload ->> 'started_at')::timestamptz, e.created_at)
                   + _activity_session_window());
$function$
;

CREATE OR REPLACE FUNCTION public._group_members(p_event_id uuid)
 RETURNS TABLE(media_item_id uuid, first_at timestamp with time zone, first_tiebreak bigint, acted_at timestamp with time zone, last_tiebreak bigint, action text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  -- B1225 W: a save withdrawn inside its window is no longer a member. Its row stays.
  with raw as (
    select frt.media_item_id, frt.placed_at as at, frt.id as tiebreak, true as ranked
      from feed_ranking_titles frt
     where frt.event_id = p_event_id
    union all
    select wt.media_item_id, wt.added_at, wt.id, false
      from feed_watchlist_titles wt
     where wt.event_id = p_event_id
       and wt.withdrawn_at is null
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
       and wt.withdrawn_at is null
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
;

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
         -- B1225 W: a post with a member again is no longer an emptied one.
         payload = (payload - 'empty') || jsonb_build_object(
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
;

CREATE OR REPLACE FUNCTION public._watchlist_recount(p_event_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_post record;
  v_left integer;
begin
  select fe.id, fe.type, fe.payload, fe.causal_at, fe.causal_step
    into v_post
    from feed_events fe
   where fe.id = p_event_id;
  -- A grouped post only. A single-title post keeps the old rule: it outlives the row.
  if not found
     or v_post.type not in ('watchlist_added', 'ranking_batch')
     or not (v_post.payload ? 'count'
             or coalesce((v_post.payload ->> 'session')::boolean, false)) then
    return;
  end if;

  select count(*)::integer
    into v_left
    from _group_members(p_event_id) m
   where exists (select 1 from media_items mi where mi.id = m.media_item_id);

  if v_left = 0 then
    -- Nothing left to draw. The row, its title, its time and its conversation stay.
    update feed_events
       set payload = payload
             || jsonb_build_object('count', 0, 'empty', true)
             || case when coalesce((payload ->> 'session')::boolean, false)
                     then jsonb_build_object('ranked', 0, 'saved', 0)
                     else '{}'::jsonb end
     where id = p_event_id;
    return;
  end if;

  perform _session_refresh(p_event_id);

  -- A correction is not activity: the post keeps its place and the time it prints.
  update feed_events
     set causal_at = v_post.causal_at,
         causal_step = v_post.causal_step,
         payload = case when v_post.payload ? 'last_activity_at'
                        then jsonb_set(payload - 'empty', '{last_activity_at}',
                                       v_post.payload -> 'last_activity_at')
                        else payload - 'empty' end
   where id = p_event_id;
end;
$function$
;

CREATE OR REPLACE FUNCTION public._watchlist_withdraw_save(p_actor uuid, p_media_item_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_row     record;
  v_visible uuid;
begin
  if p_actor is null or p_media_item_id is null or not _watchlist_corrections_enabled() then
    return null;
  end if;

  perform _lock_activity_session(p_actor);

  select wt.id, wt.event_id
    into v_row
    from feed_watchlist_titles wt
   where wt.actor_id = p_actor
     and wt.media_item_id = p_media_item_id
     and wt.withdrawn_at is null
     for update;
  if not found then
    return null;
  end if;

  v_visible := _watchlist_visible_post(v_row.event_id);
  if v_visible is null then
    return null;
  end if;
  perform 1 from feed_events where id = v_visible for update;
  -- After 30:00 the post is history: the old rule, the post outlives the row.
  if not _watchlist_window_open(v_visible) then
    return null;
  end if;

  update feed_watchlist_titles set withdrawn_at = now() where id = v_row.id;

  -- Hidden first, as the catalogue cascade does: it owns its own membership.
  if v_row.event_id <> v_visible then
    perform _watchlist_recount(v_row.event_id);
  end if;
  perform _watchlist_recount(v_visible);
  return v_visible;
end;
$function$
;

CREATE OR REPLACE FUNCTION public._watchlist_restore_save(p_actor uuid, p_media_item_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_row     record;
  v_visible uuid;
begin
  if p_actor is null or p_media_item_id is null or not _watchlist_corrections_enabled() then
    return null;
  end if;

  perform _lock_activity_session(p_actor);

  -- The title must be on the watchlist now, read after the actor's keys (B1225 WX2, WG6): a
  -- duplicate save that found the row, then waited on the keys while another device removed
  -- it, must not put the title back. A plain read takes no row lock: nothing new to wait on.
  if not exists (select 1 from watchlist w
                  where w.user_id = p_actor and w.media_item_id = p_media_item_id) then
    return null;
  end if;

  select wt.id, wt.event_id
    into v_row
    from feed_watchlist_titles wt
   where wt.actor_id = p_actor
     and wt.media_item_id = p_media_item_id
     and wt.withdrawn_at is not null
     for update;
  if not found then
    return null;
  end if;

  v_visible := _watchlist_visible_post(v_row.event_id);
  if v_visible is null then
    return null;
  end if;
  perform 1 from feed_events where id = v_visible for update;
  -- A re-add after 30:00 announces nothing new and reopens nothing.
  if not _watchlist_window_open(v_visible) then
    return null;
  end if;

  update feed_watchlist_titles set withdrawn_at = null where id = v_row.id;

  if v_row.event_id <> v_visible then
    perform _watchlist_recount(v_row.event_id);
  end if;
  perform _watchlist_recount(v_visible);
  return v_row.event_id;
end;
$function$
;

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

  -- B1225 W: the undo. A title withdrawn inside a window that is still open goes back into
  -- its own post, where it was, without a bump. Otherwise the once-ever rule below holds.
  v_event := _watchlist_restore_save(p_actor, p_media_item_id);
  if v_event is not null then
    return v_event;
  end if;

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
;

CREATE OR REPLACE FUNCTION public.set_watchlist(p_operation_id uuid, p_media_item_id uuid, p_present boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_removed integer := 0;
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
    get diagnostics v_removed = row_count;

    -- B1225 W: except inside the post's open window, where an explicit removal that
    -- removed something takes the title out of the post (never the post itself).
    if v_removed > 0 then
      perform _watchlist_withdraw_save(auth.uid(), p_media_item_id);
    end if;
  end if;

  return jsonb_build_object('status', 'ok');
end;
$function$
;

CREATE OR REPLACE FUNCTION public._watchlist_keep_emptied_post(p_event_id uuid, p_actor uuid, p_departing uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_post record;
  v_name uuid;
  v_type text;
begin
  /**
   * A catalogue delete of a grouped post's last member, when the only others were withdrawn
   * inside the window. Before B1225 W those others were members and kept the post; they
   * still do, as an emptied post, so the delete never cascades its conversation away.
   */
  select fe.id, fe.type, fe.media_item_id, fe.payload
    into v_post
    from feed_events fe
   where fe.id = p_event_id;
  if not found
     or not (v_post.payload ? 'count'
             or coalesce((v_post.payload ->> 'session')::boolean, false)) then
    return;
  end if;

  if not exists (
       select 1
         from feed_watchlist_titles wt
         join media_items mi on mi.id = wt.media_item_id
        where wt.withdrawn_at is not null
          and wt.media_item_id <> p_departing
          and (wt.event_id = p_event_id
               or wt.event_id in (select fe.id from feed_events fe
                                   where fe.presented_in = p_event_id))) then
    return; -- nothing withdrawn survives the delete: exactly the old path
  end if;

  v_type := v_post.type;
  v_name := v_post.media_item_id;
  if v_post.media_item_id = p_departing then
    -- Named as `_session_refresh` names a post: a title no other watchlist post carries.
    select wt.media_item_id
      into v_name
      from feed_watchlist_titles wt
      join media_items mi on mi.id = wt.media_item_id
     where wt.withdrawn_at is not null
       and wt.media_item_id <> p_departing
       and (wt.event_id = p_event_id
            or wt.event_id in (select fe.id from feed_events fe
                                where fe.presented_in = p_event_id))
       and (v_post.type <> 'watchlist_added'
            or not exists (select 1 from feed_events o
                            where o.actor_id = p_actor and o.type = 'watchlist_added'
                              and o.media_item_id = wt.media_item_id
                              and o.id <> p_event_id))
     order by wt.added_at desc, wt.id desc
     limit 1;
    if v_name is null then
      select wt.media_item_id
        into v_name
        from feed_watchlist_titles wt
        join media_items mi on mi.id = wt.media_item_id
       where wt.withdrawn_at is not null
         and wt.media_item_id <> p_departing
         and (wt.event_id = p_event_id
              or wt.event_id in (select fe.id from feed_events fe
                                  where fe.presented_in = p_event_id))
       order by wt.added_at desc, wt.id desc
       limit 1;
      v_type := 'ranking_batch';
    end if;
  end if;

  update feed_events
     set type = v_type,
         media_item_id = v_name,
         payload = payload
           || jsonb_build_object('count', 0, 'empty', true)
           || case when coalesce((payload ->> 'session')::boolean, false)
                   then jsonb_build_object('ranked', 0, 'saved', 0)
                   else '{}'::jsonb end
   where id = p_event_id;
end;
$function$
;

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
      -- B1225 W: only saves withdrawn inside the window are left; they keep the post.
      perform _watchlist_keep_emptied_post(v_group.event_id, v_group.actor_id, old.id);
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
;

-- Internal: never a client RPC. Supabase's default privileges grant EXECUTE on new
-- functions to anon and authenticated, so both are revoked by name where they exist.
do $$
declare
  v_fn   text;
  v_role text;
begin
  foreach v_fn in array array[
    'public._watchlist_corrections_enabled()',
    'public._watchlist_visible_post(uuid)',
    'public._watchlist_window_open(uuid)',
    'public._watchlist_recount(uuid)',
    'public._watchlist_withdraw_save(uuid, uuid)',
    'public._watchlist_restore_save(uuid, uuid)',
    'public._watchlist_keep_emptied_post(uuid, uuid, uuid)'
  ] loop
    execute format('revoke all on function %s from public', v_fn);
    foreach v_role in array array['anon', 'authenticated'] loop
      if exists (select 1 from pg_roles where rolname = v_role) then
        execute format('revoke all on function %s from %I', v_fn, v_role);
      end if;
    end loop;
  end loop;
end
$$;
