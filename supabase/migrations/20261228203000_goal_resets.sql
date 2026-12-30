-- A reset is per account, year and medium. Do not edit or delete a watch.
create table public.watch_goal_resets (
  user_id uuid not null references public.profiles(id) on delete cascade,
  year integer not null, category public.ranking_category not null,
  reset_at timestamptz not null, primary key(user_id, year, category)
);
alter table public.watch_goal_resets enable row level security;
revoke all on public.watch_goal_resets from public, anon, authenticated;
grant select on public.watch_goal_resets to authenticated;
create policy own_goal_resets on public.watch_goal_resets for select to authenticated
  using (user_id = (select auth.uid()));

-- Keep watch_events RLS. Only the watch date assigns the calendar year.
create view public.goal_watch_events with (security_invoker=true) as
select we.id,we.media_item_id,we.watched_on,
  jsonb_build_object('title',m.title,'kind',m.kind,'poster_path',m.poster_path) as media_items
from public.watch_events we join public.media_items m on m.id=we.media_item_id
left join public.watch_goal_resets r on r.user_id=we.user_id
 and r.year=extract(year from we.watched_on)::int and r.category=case m.kind when 'movie' then 'movies'::public.ranking_category when 'season' then 'tv_seasons'::public.ranking_category end
where we.watched_on is not null and (r.reset_at is null or we.recorded_at > r.reset_at);
revoke all on public.goal_watch_events from public, anon, authenticated;
grant select on public.goal_watch_events to authenticated;

create or replace function set_watch_goal(p_year integer, p_category ranking_category, p_target integer DEFAULT NULL::integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_user uuid := auth.uid();
begin
  perform assert_can_write();

  -- 20261114000200: a goal counts films or seasons. A whole show is ranked in its own
  -- pool, but counting show-level logs beside their seasons' would count one series
  -- twice, so there is no show goal, and the server says so rather than the client.
  if p_category = 'tv_shows' then
    raise exception 'a goal counts movies or seasons' using errcode = '22023';
  end if;

  if p_target is null then
    delete from watch_goals
     where user_id = v_user and year = p_year and category = p_category;

    if found then
      insert into watch_goal_resets(user_id, year, category, reset_at)
      values(v_user,p_year,p_category,clock_timestamp())
      on conflict(user_id,year,category) do update set reset_at=excluded.reset_at;
    end if;

    -- 'cleared' whether or not a row was there. The caller asked for "no goal for
    -- this medium this year" and that is now true; reporting the difference would
    -- only tell them about a race they cannot act on.
    return jsonb_build_object('status', 'cleared', 'year', p_year, 'category', p_category);
  end if;

  -- The check constraint would catch this, as a 23514 the client has to parse. A
  -- named error is what the constraint is for, said where the caller can act on it.
  if p_target < 1 or p_target > 10000 then
    raise exception 'a goal must be between 1 and 10000 titles'
      using errcode = '22023';
  end if;

  insert into watch_goals (user_id, year, category, target)
  values (v_user, p_year, p_category, p_target)
  on conflict (user_id, year, category)
  do update set target = excluded.target;

  return jsonb_build_object(
    'status', 'ok', 'year', p_year, 'category', p_category, 'target', p_target
  );
end;
$function$;
create or replace function _goal_qualifying_count(
  p_user     uuid,
  p_year     integer,
  p_category ranking_category
)
returns integer
language sql stable
set search_path = public
as $$
  select case when _goals_from_events() or exists (select 1 from watch_goal_resets where user_id=p_user and year=p_year and category=p_category) then (
    -- 20261006000100, and the whole point of the tranche: a title counts in EVERY year
    -- it has a dated viewing in, so a 2025 watch and a 2026 rewatch are two true facts
    -- rather than one overwritten one.
    select count(distinct we.media_item_id)::integer
      from watch_events we
      join media_items m on m.id = we.media_item_id
     where we.user_id = p_user
       and not exists (select 1 from watch_goal_resets gr
        where gr.user_id=p_user and gr.category=p_category
        and gr.year=p_year and we.recorded_at <= gr.reset_at)
       and we.watched_on is not null
       and extract(year from we.watched_on) = p_year
       and rankable_category(m.kind) = p_category
  ) else (
    -- 20260829000200, transcribed, and read until the flag is flipped.
    select count(*)::integer
      from user_media um
      join media_items m on m.id = um.media_item_id
     where um.user_id = p_user
       and um.watched_on is not null
       and extract(year from um.watched_on) = p_year
       and rankable_category(m.kind) = p_category
  ) end;
$$;
create or replace function _goal_after_watch_events()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  r record;
begin
  if not _goals_from_events() then
    return null;
  end if;

  -- An import or the T1 backfill writes thousands of dated events, and every one of them
  -- could look like a crossing. The quiet marker is what `_no_activity_while_importing`
  -- already uses; asking here as well means the work is skipped rather than done and
  -- discarded.
  if _importing() then
    return null;
  end if;

  for r in
    select n.user_id                                as who,
           extract(year from n.watched_on)::integer as yr,
           rankable_category(m.kind)                as cat,
           count(distinct n.media_item_id)::integer as added,
           -- The titles that carried it over, so the celebration sorts under the
           -- activity that earned it rather than at its own moment (20260902000100).
           array_agg(distinct n.media_item_id)      as items
      from new_rows n
      join media_items m on m.id = n.media_item_id
     where n.watched_on is not null
       and not exists (select 1 from watch_goal_resets gr
        where gr.user_id=n.user_id and gr.category=rankable_category(m.kind)
        and gr.year=extract(year from n.watched_on)::integer and n.recorded_at <= gr.reset_at)
       and rankable_category(m.kind) is not null
       -- The only event of this title in this year, so the title is new to the year.
       and (
         select count(*) from watch_events we
          where we.user_id = n.user_id
            and not exists (select 1 from watch_goal_resets gr
        where gr.user_id=n.user_id and gr.category=rankable_category(m.kind)
        and gr.year=extract(year from n.watched_on)::integer and we.recorded_at <= gr.reset_at)
            and we.media_item_id = n.media_item_id
            and we.watched_on is not null
            and extract(year from we.watched_on) = extract(year from n.watched_on)
       ) = 1
     group by 1, 2, 3
     -- Deterministic order, for the same deadlock reason 20260829000200 gives.
     order by 1, 2, 3
  loop
    perform _maybe_goal_completion(r.who, r.yr, r.cat, r.added, r.items);
  end loop;
  return null;
end;
$$;
