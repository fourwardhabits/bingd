-- A group that counts what it shows (founder report, 2026-11-29: Abisola's post read
-- "ranked Baby Driver + 1 more", and opening it listed Baby Driver alone).
--
-- ---------------------------------------------------------------------------
-- THE DEFECT, REPRODUCED
-- ---------------------------------------------------------------------------
--
-- Two first rankings inside one half hour are one post (20261130000200): the later one's
-- note makes a `ranking_batch` and hides both `title_ranked` events behind it
-- (`presented_in`). The headline's "+ N more" is `payload.count`, a number written when the
-- post grows. The sheet's list is `ranking_batch_titles`, which reads the members *live*
-- through `_group_members`.
--
-- Removing a title from the collection (`rank_unrank`, then `unlog`) deletes the actor's
-- `title_ranked` event for it, and that event is a hidden member of the group. Nothing
-- recounted the group, so the headline kept promising a title the list no longer had. The
-- "+ 9 more" post that expanded correctly was simply one nobody had removed anything from.
-- The 30-minute window, pagination, filters, visibility and caching all agree with each
-- other here; the stored count is the one value that does not follow the members.
--
-- ---------------------------------------------------------------------------
-- THE FIX: THE COUNT FOLLOWS THE MEMBERS
-- ---------------------------------------------------------------------------
--
-- The business rule is that a group shows its members, so the count is corrected rather
-- than the list padded with a title the author removed.
--
--   * `_group_recount(post)`: recounts a ranking or watchlist group from `_group_members`,
--     the same reader the sheet and the rail use. It writes `count`, and for a session post
--     `ranked` and `saved`; a ranking group whose named title has gone is renamed to its
--     newest surviving title. It never moves `causal_at`, so a deletion cannot lift a post
--     up anybody's Feed, and it never notifies. A group left with no member at all and
--     nothing referencing it is deleted, as its standalone card would have been; one with a
--     conversation is kept.
--   * Triggers: after a hidden member event is deleted, and after a membership row
--     (`feed_ranking_titles`, `feed_watchlist_titles`) is deleted, the post that showed it
--     is recounted.
--   * A one-time repair of every existing group whose stored count disagrees with its
--     members. Bounded (only disagreeing rows), idempotent, and it moves nothing.
--
-- Locking: the trigger runs inside the deleting statement and takes the group row with
-- FOR UPDATE, without the activity-session advisory locks the grouping writers take first.
-- Taking those after a row lock would invert their order; not taking them leaves one
-- narrow race (a writer recounting from a snapshot that predates the delete) whose effect
-- is a stale count until the group's next write, the state before this migration.
--
-- Not changed: grouping, the window, `ranking_batch_titles`, `feed_group_previews`, the
-- client, scores, notifications.
--
-- Rollback: docs/release/group-count/rollback-20261203000200.sql (drops the two triggers
-- and the function; repaired counts are correct and are left as they are).

create or replace function _group_recount(p_event_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_g      record;
  v_count  integer;
  v_ranked integer;
  v_saved  integer;
  v_lead   uuid;
begin
  select fe.id, fe.type, fe.media_item_id, fe.payload
    into v_g
    from feed_events fe
   where fe.id = p_event_id
     for update;
  if v_g.id is null or v_g.type not in ('ranking_batch', 'watchlist_added') then
    return;
  end if;

  select count(*)::integer,
         (count(*) filter (where m.action = 'ranked'))::integer,
         (count(*) filter (where m.action = 'saved'))::integer
    into v_count, v_ranked, v_saved
    from _group_members(p_event_id) m
   where exists (select 1 from media_items mi where mi.id = m.media_item_id);

  -- Only a post that was a group (it said two or more, or this function has recounted it
  -- before): a single save or ranking post has no membership of its own to count, and is
  -- never this function's business.
  -- Guarded casts: a malformed payload must never abort the unrank or unlog this rides on.
  if (case when jsonb_typeof(v_g.payload -> 'count') = 'number'
           then (v_g.payload ->> 'count')::numeric else 0 end) < 2
     and coalesce(v_g.payload -> 'recounted', 'false'::jsonb) <> 'true'::jsonb then
    return;
  end if;

  if coalesce(v_count, 0) = 0 then
    -- Nothing left to show. A post with no conversation goes, as a standalone card does
    -- when its title is removed; one somebody engaged with stays where it is.
    if not _feed_event_referenced(p_event_id) then
      delete from feed_events where id = p_event_id;
    end if;
    return;
  end if;

  -- The named title, when it is no longer a member: the newest one that is. Ranking groups
  -- only; a watchlist post's title is unique per actor and is left to `_session_refresh`.
  if v_g.type = 'ranking_batch'
     and not exists (select 1 from _group_members(p_event_id) m
                      where m.media_item_id = v_g.media_item_id) then
    select m.media_item_id into v_lead
      from _group_members(p_event_id) m
     where exists (select 1 from media_items mi where mi.id = m.media_item_id)
     order by m.acted_at desc, m.last_tiebreak desc, m.media_item_id
     limit 1;
  end if;

  if v_g.payload -> 'count' = to_jsonb(v_count)
     and (coalesce(v_g.payload ->> 'session', '') <> 'true'
          or (v_g.payload -> 'ranked' = to_jsonb(v_ranked)
              and v_g.payload -> 'saved' = to_jsonb(v_saved)))
     and v_lead is null then
    return;
  end if;

  update feed_events
     set media_item_id = coalesce(v_lead, media_item_id),
         payload = payload
                   || jsonb_build_object('count', v_count, 'recounted', true)
                   || case when coalesce(payload ->> 'session', '') = 'true'
                           then jsonb_build_object('ranked', v_ranked, 'saved', v_saved)
                           else '{}'::jsonb end
   where id = p_event_id;
end;
$$;

comment on function _group_recount(uuid) is
  'Rewrites a ranking or watchlist group''s payload.count (and a session''s ranked/saved) from _group_members, the reader its sheet uses, and renames a ranking group whose named title has gone (20261203000200). Never moves causal_at, never notifies. Deletes a group left with no members and no references. Internal.';

revoke execute on function _group_recount(uuid) from public, anon, authenticated;

-- A hidden member deleted: its presenter recounts.
create or replace function _group_member_gone()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_table_name = 'feed_events' then
    if old.presented_in is not null then
      perform _group_recount(old.presented_in);
    end if;
  else
    -- A membership row: its own post, and the post presenting that one, if any.
    perform _group_recount(old.event_id);
    perform _group_recount(fe.presented_in)
       from feed_events fe
      where fe.id = old.event_id and fe.presented_in is not null;
  end if;
  return null;
end;
$$;

revoke execute on function _group_member_gone() from public, anon, authenticated;

drop trigger if exists feed_events_group_member_gone on feed_events;
create trigger feed_events_group_member_gone
  after delete on feed_events
  for each row
  when (old.presented_in is not null)
  execute function _group_member_gone();

drop trigger if exists feed_ranking_titles_group_member_gone on feed_ranking_titles;
create trigger feed_ranking_titles_group_member_gone
  after delete on feed_ranking_titles
  for each row
  execute function _group_member_gone();

drop trigger if exists feed_watchlist_titles_group_member_gone on feed_watchlist_titles;
create trigger feed_watchlist_titles_group_member_gone
  after delete on feed_watchlist_titles
  for each row
  execute function _group_member_gone();

-- The one-time repair: every visible group whose stored count is not what it shows.
do $$
declare
  r record;
begin
  for r in
    select fe.id
      from feed_events fe
     where fe.type in ('ranking_batch', 'watchlist_added')
       and fe.presented_in is null
       and jsonb_typeof(fe.payload -> 'count') = 'number'
       and (fe.payload ->> 'count')::integer >= 2
       and (fe.payload ->> 'count')::integer is distinct from (
             select count(*)::integer from _group_members(fe.id) m
              where exists (select 1 from media_items mi where mi.id = m.media_item_id))
     order by fe.id
  loop
    perform _group_recount(r.id);
  end loop;
end;
$$;
