-- ===========================================================================
-- A REVIEW FOR EACH WATCH (B403R, founder screenshots 2026-12-18)
--
-- The one-review rule goes. A title keeps ONE collection ranking, but each viewing may
-- carry its own review: the watch's own note, shared explicitly, with its own spoiler
-- claim, Helpful votes and post. The title's review (`user_media.note`, "A") keeps its
-- row and id, so everything already attached to it stays attached.
--
--   · A watch note is private unless its own viewing is shared (`set_watch_sharing`).
--     Every existing note stays private: nothing is copied or published here.
--   · A text change through any writer un-shares the watch. The installed client's editor
--     knows nothing of sharing, so an edit it makes was meant private; the new client
--     shares again, deliberately, after its edit.
--   · The title review is anchored to a watch only when that is unambiguous: it was
--     written while that was the only viewing. Its card then reads the score recorded
--     for that watch and that watch's post (reactions, discussion). An unanchored review
--     reads as before.
--   · A score is never invented: the placement recorded for the watch, else its own post's
--     frozen score, else (for the first viewing) the first placement. None, no score.
--   · A watch that A belongs to cannot be shared as a second public review.
--
-- Additive and reversible: docs/release/b403r/rollback-20261218000100.sql restores the
-- older readers and keeps every column, row and vote. Older clients' functions keep their
-- shapes; `title_reviews_v2` is corrected in place (A's own score and post).
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 1. Columns
-- ---------------------------------------------------------------------------

alter table watch_events
  add column if not exists note_visibility   note_visibility not null default 'private',
  add column if not exists note_has_spoilers boolean not null default false,
  add column if not exists note_updated_at   timestamptz;

comment on column watch_events.note_visibility is
  'Whether this viewing''s own note is shared as a review (20261218000100). Private by default and after any change to the text; only set_watch_sharing makes it public.';
comment on column watch_events.note_has_spoilers is
  'The author''s spoiler claim for this viewing''s review (20261218000100). Per review, never inherited from the title''s.';
comment on column watch_events.note_updated_at is
  'When this viewing''s note text last changed (20261218000100); the review''s "updated" time.';

update watch_events set note_updated_at = coalesce(updated_at, recorded_at)
 where note is not null and note_updated_at is null;

alter table user_media
  add column if not exists note_watch_event_id uuid references watch_events (id) on delete set null;

comment on column user_media.note_watch_event_id is
  'The viewing the title''s review was written about, when that is unambiguous (20261218000100): the only viewing there was when it was written. Null for a standalone, unranked or ambiguous review, which then reads the live score as before.';

create index if not exists user_media_note_watch_event on user_media (note_watch_event_id)
  where note_watch_event_id is not null;

-- Backfill, unambiguous only: the user's only viewing of the title, or the only viewing
-- recorded at or before the review's last write.
update user_media um
   set note_watch_event_id = pick.id
  from (
    select um2.id as review_id,
           (select w.id from watch_events w
             where w.user_id = um2.user_id and w.media_item_id = um2.media_item_id
               and (w.recorded_at <= um2.note_updated_at
                    or (select count(*) from watch_events w2
                         where w2.user_id = um2.user_id and w2.media_item_id = um2.media_item_id) = 1)
             order by w.recorded_at, w.id
             limit 1) as id,
           (select count(*) from watch_events w
             where w.user_id = um2.user_id and w.media_item_id = um2.media_item_id
               and (w.recorded_at <= um2.note_updated_at
                    or (select count(*) from watch_events w2
                         where w2.user_id = um2.user_id and w2.media_item_id = um2.media_item_id) = 1)) as n
      from user_media um2
     where um2.note is not null and um2.note_watch_event_id is null
  ) pick
 where um.id = pick.review_id and pick.n = 1 and pick.id is not null;

-- ---------------------------------------------------------------------------
-- 2. Helpful on a watch review
-- ---------------------------------------------------------------------------

create table if not exists watch_review_helpful_votes (
  watch_event_id uuid not null references watch_events (id) on delete cascade,
  user_id        uuid not null references profiles (id) on delete cascade,
  created_at     timestamptz not null default now(),
  primary key (watch_event_id, user_id)
);

comment on table watch_review_helpful_votes is
  'One reader saying one viewing''s public review was useful (20261218000100). The watch-review twin of review_helpful_votes. Deny-all; set_watch_review_helpful is the only writer. Kept while a review is private, so re-sharing restores its count.';

create index if not exists watch_review_helpful_votes_by_user on watch_review_helpful_votes (user_id);

alter table watch_review_helpful_votes enable row level security;
revoke all on watch_review_helpful_votes from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. Triggers
-- ---------------------------------------------------------------------------

create or replace function _watch_note_review_state()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.note is null then
    new.note_visibility   := 'private';
    new.note_has_spoilers := false;
  end if;
  if tg_op = 'INSERT' then
    -- A new viewing is never born shared, whatever a writer passes.
    new.note_visibility := 'private';
    new.note_updated_at := case when new.note is null then null else now() end;
  elsif new.note is distinct from old.note then
    new.note_updated_at := case when new.note is null then null else now() end;
    -- Only set_watch_sharing publishes, and it never changes the text: a text change
    -- through any other writer was typed as private.
    new.note_visibility := 'private';
  end if;
  return new;
end;
$$;

revoke execute on function _watch_note_review_state() from public, anon, authenticated;

drop trigger if exists watch_events_review_state on watch_events;
create trigger watch_events_review_state
  before insert or update on watch_events
  for each row execute function _watch_note_review_state();

/** The only viewing of this title, unless that viewing is itself a public review. */
create or replace function _sole_unshared_watch(p_user uuid, p_media_item uuid)
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select case when count(*) = 1 and bool_and(w.note_visibility <> 'public') then (array_agg(w.id))[1] end
    from watch_events w
   where w.user_id = p_user and w.media_item_id = p_media_item;
$$;

revoke execute on function _sole_unshared_watch(uuid, uuid) from public, anon, authenticated;

create or replace function _anchor_title_review()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.note is null then
    new.note_watch_event_id := null;
  elsif tg_op = 'INSERT' or old.note is null then
    -- A new review: the watch it is about, when that is unambiguous.
    new.note_watch_event_id := _sole_unshared_watch(new.user_id, new.media_item_id);
  end if;
  -- An edit keeps what is known: its watch, or (a review the backfill could not place) none.

  -- Never two public reviews on one watch: A cannot go public onto a watch already shared.
  if new.note is not null and new.note_visibility = 'public'
     and new.note_watch_event_id is not null
     and exists (select 1 from watch_events w
                  where w.id = new.note_watch_event_id
                    and w.note is not null and w.note_visibility = 'public') then
    raise exception 'this watch already has your review; edit it from its own card'
      using errcode = '23505';
  end if;
  return new;
end;
$$;

revoke execute on function _anchor_title_review() from public, anon, authenticated;

drop trigger if exists user_media_anchor_review on user_media;
create trigger user_media_anchor_review
  before insert or update of note, note_visibility on user_media
  for each row execute function _anchor_title_review();

/** A review written before (or with) the first viewing belongs to it. */
create or replace function _anchor_review_to_first_watch()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if _sole_unshared_watch(new.user_id, new.media_item_id) = new.id then
    update user_media
       set note_watch_event_id = new.id
     where user_id = new.user_id
       and media_item_id = new.media_item_id
       and note is not null
       and note_watch_event_id is null;
  end if;
  return null;
end;
$$;

revoke execute on function _anchor_review_to_first_watch() from public, anon, authenticated;

drop trigger if exists watch_events_anchor_review on watch_events;
create trigger watch_events_anchor_review
  after insert on watch_events
  for each row execute function _anchor_review_to_first_watch();

-- ---------------------------------------------------------------------------
-- 4. Internal reads: a watch's own score, post and number
-- ---------------------------------------------------------------------------

/**
 * The viewing recorded first: the one the title's first placement and its first post belong to.
 * Viewings recorded in one transaction share recorded_at, and their ids say nothing about
 * which came first. Only a positive anchor settles that tie: the title review's own watch,
 * placed when it was the only viewing. With none the first watch is unknown, and no tied
 * viewing takes the first's score or post. Backdating moves watched_on, never this.
 */
create or replace function _first_watch(p_user uuid, p_media_item uuid)
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  with earliest as (
    select w.id from watch_events w
     where w.user_id = p_user and w.media_item_id = p_media_item
       and w.recorded_at = (select min(w2.recorded_at) from watch_events w2
                             where w2.user_id = p_user and w2.media_item_id = p_media_item)
  )
  select case
           when (select count(*) from earliest) = 1 then (select e.id from earliest e)
           else (select e.id from earliest e
                   join user_media um on um.note_watch_event_id = e.id
                  where um.user_id = p_user and um.media_item_id = p_media_item)
         end;
$$;

create or replace function _watch_score(p_watch_event_id uuid)
returns numeric
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    -- The placement this viewing's own ranking recorded.
    (select rp.score from ranking_placements rp
      where rp.watch_event_id = w.id
        and rp.kind in ('first', 'rewatch', 'import', 'backfill')
      order by rp.created_at desc, rp.id desc
      limit 1),
    -- Its own post's frozen score (feed_watch_scores' source).
    (select case when fe.payload ->> 'score' ~ '^-?[0-9]+(\.[0-9]+)?$'
                 then (fe.payload ->> 'score')::numeric end
       from feed_events fe
      where fe.actor_id = w.user_id and fe.media_item_id = w.media_item_id
        and fe.type = 'title_ranked'
        and fe.payload ->> 'watch_event_id' = w.id::text
      order by fe.created_at desc, fe.id desc
      limit 1),
    -- The first viewing: the title's first placement. Never one made before this viewing
    -- was recorded: after the real first watch is deleted, the next one is not it.
    (select rp.score from ranking_placements rp
      where rp.user_id = w.user_id and rp.media_item_id = w.media_item_id
        and rp.kind in ('first', 'import', 'backfill')
        and rp.created_at >= w.recorded_at
        and w.id = _first_watch(w.user_id, w.media_item_id)
      order by rp.created_at, rp.id
      limit 1)
  )
  from watch_events w
  where w.id = p_watch_event_id;
$$;

create or replace function _watch_post(p_watch_event_id uuid)
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select fe.id from feed_events fe
      where fe.actor_id = w.user_id and fe.media_item_id = w.media_item_id
        and fe.type = 'title_ranked'
        and fe.payload ->> 'watch_event_id' = w.id::text
      order by fe.created_at desc, fe.id desc
      limit 1),
    (select fe.id from feed_events fe
      where fe.actor_id = w.user_id and fe.media_item_id = w.media_item_id
        and fe.type = 'title_ranked'
        and not (fe.payload ? 'watch_event_id')
        and fe.created_at >= w.recorded_at
        and w.id = _first_watch(w.user_id, w.media_item_id)
      order by fe.created_at, fe.id
      limit 1)
  )
  from watch_events w
  where w.id = p_watch_event_id;
$$;

/** Watch History's own order: undated first, then by date, then by recording (the first watch first in a tie). */
create or replace function _watch_number(p_watch_event_id uuid)
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select o.n from (
    select w2.id,
           row_number() over (order by w2.watched_on nulls first, w2.recorded_at,
                                       (w2.id = f.id) is not true, w2.id)::integer as n
      from watch_events w
      cross join lateral (select _first_watch(w.user_id, w.media_item_id) as id) f
      join watch_events w2 on w2.user_id = w.user_id and w2.media_item_id = w.media_item_id
     where w.id = p_watch_event_id
  ) o
  where o.id = p_watch_event_id;
$$;

/** The title's current score for this reader: what the title page and Collection show. */
create or replace function _live_score(p_user uuid, p_media_item uuid)
returns numeric
language sql
stable
security definer
set search_path = public
as $$
  select score_for(r.bucket, (r.position - bb.lo + 1)::integer, bb.size)
    from rankings r
    join lateral band_bounds(r.user_id, r.category, r.bucket) bb on true
   where r.user_id = p_user and r.media_item_id = p_media_item;
$$;

/**
 * The score a review card shows for a watch. feed_watch_scores' own threshold: with one
 * viewing there is one opinion, and "Update your rating" moves it (the live score); from
 * the second viewing on, each watch keeps the score recorded for it.
 */
create or replace function _review_watch_score(p_watch_event_id uuid)
returns numeric
language sql
stable
security definer
set search_path = public
as $$
  select case
           when (select count(*) from watch_events w2
                  where w2.user_id = w.user_id and w2.media_item_id = w.media_item_id) >= 2
             then _watch_score(w.id)
           else _live_score(w.user_id, w.media_item_id)
         end
    from watch_events w
   where w.id = p_watch_event_id;
$$;

/** The title review's own score: its watch's when anchored, the live one when not. */
create or replace function _title_review_score(p_review_id uuid)
returns numeric
language sql
stable
security definer
set search_path = public
as $$
  select case
           when um.note_watch_event_id is not null then _review_watch_score(um.note_watch_event_id)
           else _live_score(um.user_id, um.media_item_id)
         end
    from user_media um
   where um.id = p_review_id;
$$;

/** The title review's own post: its watch's when anchored, else the latest that is not a rewatch's. */
create or replace function _title_review_post(p_review_id uuid)
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select case
           when um.note_watch_event_id is not null then _watch_post(um.note_watch_event_id)
           else (select fe.id from feed_events fe
                  where fe.actor_id = um.user_id and fe.media_item_id = um.media_item_id
                    and fe.type = 'title_ranked'
                    and not (fe.payload ? 'watch_event_id')
                  order by fe.created_at desc, fe.id desc
                  limit 1)
         end
    from user_media um
   where um.id = p_review_id;
$$;

revoke execute on function _first_watch(uuid, uuid) from public, anon, authenticated;
revoke execute on function _watch_score(uuid) from public, anon, authenticated;
revoke execute on function _watch_post(uuid) from public, anon, authenticated;
revoke execute on function _watch_number(uuid) from public, anon, authenticated;
revoke execute on function _live_score(uuid, uuid) from public, anon, authenticated;
revoke execute on function _review_watch_score(uuid) from public, anon, authenticated;
revoke execute on function _title_review_score(uuid) from public, anon, authenticated;
revoke execute on function _title_review_post(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 5. Writers
-- ---------------------------------------------------------------------------

create or replace function set_watch_sharing(
  p_operation_id   uuid,
  p_watch_event_id uuid,
  p_visibility     note_visibility,
  p_spoilers       boolean default false,
  /**
   * The text the caller means to publish, as it last read or wrote it. Required to share:
   * compared with the stored note under the row lock, so a device holding an older version
   * can never publish text written since, privately, somewhere else. Not needed to take a
   * review back.
   */
  p_expected_note  text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_caller uuid := auth.uid();
  v_watch  watch_events%rowtype;
begin
  if v_caller is null then
    raise exception 'not signed in' using errcode = '28000';
  end if;
  perform assert_can_write();
  if p_visibility is null then
    raise exception 'set_watch_sharing requires a visibility' using errcode = '22023';
  end if;

  select * into v_watch from watch_events
   where id = p_watch_event_id and user_id = v_caller
   for update;
  -- Another account's watch and no watch at all are the same answer.
  if not found then
    raise exception 'no such watch' using errcode = 'P0002';
  end if;

  if _claim_operation(p_operation_id, 'set_watch_sharing') then
    if p_visibility = 'public' then
      if v_watch.note is null then
        raise exception 'an empty note cannot be shared as a review' using errcode = '22023';
      end if;
      if v_watch.note is distinct from nullif(btrim(coalesce(p_expected_note, '')), '') then
        raise exception 'this note changed since it was last read; nothing was shared'
          using errcode = '55000';
      end if;
      if exists (
        select 1 from user_media um
         where um.user_id = v_caller and um.media_item_id = v_watch.media_item_id
           and um.note_watch_event_id = v_watch.id
           and um.note is not null and um.note_visibility = 'public'
      ) then
        raise exception 'this watch already has your review; edit it from its own card'
          using errcode = '23505';
      end if;
    end if;
    update watch_events
       set note_visibility   = p_visibility,
           note_has_spoilers = coalesce(p_spoilers, false)
     where id = v_watch.id;
  end if;

  return (
    select jsonb_build_object(
      'watch_event_id', w.id,
      'visibility', w.note_visibility,
      'has_spoilers', w.note_has_spoilers)
      from watch_events w where w.id = v_watch.id
  );
end;
$$;

comment on function set_watch_sharing(uuid, uuid, note_visibility, boolean, text) is
  'Shares one viewing''s own note as a review, or takes it back (20261218000100). Owner only; another account''s watch reads as a missing one. Sharing states the text it means to publish (p_expected_note), checked under the row lock: a stale device gets 55000 and the watch stays as it is. Refuses an empty note, and a watch the title''s public review already belongs to. Never writes the text, so it can never publish an edit. Replays of the operation id do not re-apply. Returns the watch''s sharing state.';

revoke execute on function set_watch_sharing(uuid, uuid, note_visibility, boolean, text) from public, anon;
grant  execute on function set_watch_sharing(uuid, uuid, note_visibility, boolean, text) to authenticated;

create or replace function _watch_helpful_target(p_watch_event_id uuid)
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select w.user_id
    from watch_events w
   where w.id = p_watch_event_id
     and w.note is not null
     and w.note_visibility = 'public'
     and can_view_profile(auth.uid(), w.user_id);
$$;

revoke execute on function _watch_helpful_target(uuid) from public, anon, authenticated;

create or replace function set_watch_review_helpful(
  p_operation_id   uuid,
  p_watch_event_id uuid,
  p_helpful        boolean
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_author uuid;
  v_caller uuid := auth.uid();
  v_count  integer;
  v_mine   boolean;
begin
  if v_caller is null then
    raise exception 'not signed in' using errcode = '28000';
  end if;
  perform assert_can_write();
  v_author := _watch_helpful_target(p_watch_event_id);
  -- The same sentence as set_review_helpful for private, blocked, suspended and missing.
  if v_author is null then
    raise exception 'no such review' using errcode = 'P0002';
  end if;
  if v_author = v_caller then
    raise exception 'you cannot mark your own review helpful' using errcode = '42501';
  end if;

  if _claim_operation(p_operation_id, 'set_watch_review_helpful') then
    if coalesce(p_helpful, false) then
      insert into watch_review_helpful_votes (watch_event_id, user_id)
      values (p_watch_event_id, v_caller)
      on conflict (watch_event_id, user_id) do nothing;
    else
      delete from watch_review_helpful_votes
       where watch_event_id = p_watch_event_id and user_id = v_caller;
    end if;
  end if;

  select count(*)::integer into v_count
    from watch_review_helpful_votes where watch_event_id = p_watch_event_id;
  select exists(
    select 1 from watch_review_helpful_votes
     where watch_event_id = p_watch_event_id and user_id = v_caller) into v_mine;
  return jsonb_build_object('helpful_count', v_count, 'viewer_helpful', v_mine);
end;
$$;

comment on function set_watch_review_helpful(uuid, uuid, boolean) is
  'Helpful on one viewing''s public review, or taken back (20261218000100). The twin of set_review_helpful: the same refusal for private, blocked, suspended and missing, your own refused separately, guarded, idempotent by key and by operation.';

revoke execute on function set_watch_review_helpful(uuid, uuid, boolean) from public, anon;
grant  execute on function set_watch_review_helpful(uuid, uuid, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- 6. Readers
-- ---------------------------------------------------------------------------

/**
 * Every public review readable by the caller, of both kinds, with each one's own score,
 * post, watch number and Helpful. Internal: the three readers below filter and order it.
 */
create or replace function _public_reviews(p_user_ids uuid[], p_media_item_ids uuid[])
returns table (
  id             uuid,
  kind           text,
  watch_event_id uuid,
  user_id        uuid,
  media_item_id  uuid,
  note           text,
  has_spoilers   boolean,
  updated_at     timestamptz,
  helpful_count  integer,
  viewer_helpful boolean
)
language sql
stable
security definer
set search_path = public
as $$
  select um.id, 'title', um.note_watch_event_id, um.user_id, um.media_item_id,
         um.note, um.note_has_spoilers, um.note_updated_at,
         (select count(*)::integer from review_helpful_votes v where v.review_id = um.id),
         exists (select 1 from review_helpful_votes v where v.review_id = um.id and v.user_id = auth.uid())
    from user_media um
   where um.note is not null
     and um.note_visibility = 'public'
     and (p_user_ids is null or um.user_id = any (p_user_ids))
     and (p_media_item_ids is null or um.media_item_id = any (p_media_item_ids))
     and can_view_profile(auth.uid(), um.user_id)
  union all
  select w.id, 'watch', w.id, w.user_id, w.media_item_id,
         w.note, w.note_has_spoilers, w.note_updated_at,
         (select count(*)::integer from watch_review_helpful_votes v where v.watch_event_id = w.id),
         exists (select 1 from watch_review_helpful_votes v where v.watch_event_id = w.id and v.user_id = auth.uid())
    from watch_events w
   where w.note is not null
     and w.note_visibility = 'public'
     and (p_user_ids is null or w.user_id = any (p_user_ids))
     and (p_media_item_ids is null or w.media_item_id = any (p_media_item_ids))
     and can_view_profile(auth.uid(), w.user_id);
$$;

revoke execute on function _public_reviews(uuid[], uuid[]) from public, anon, authenticated;

create or replace function title_reviews_v3(
  p_media_item_id uuid,
  p_sort          text default 'top_desc',
  p_limit         integer default 25
)
returns table (
  id             uuid,
  kind           text,
  watch_event_id uuid,
  watch_number   integer,
  user_id        uuid,
  username       text,
  display_name   text,
  avatar_path    text,
  note           text,
  has_spoilers   boolean,
  updated_at     timestamptz,
  score          numeric,
  reaction_count integer,
  helpful_count  integer,
  viewer_helpful boolean,
  feed_event_id  uuid
)
language sql
stable
security definer
set search_path = public
as $$
  with resolved as (
    select case
             when p_sort in ('top_desc', 'top_asc', 'following', 'recent_desc', 'recent_asc')
               then p_sort
             when p_sort = 'top'    then 'top_desc'
             when p_sort = 'recent' then 'recent_desc'
             else 'top_desc'
           end as sort
  ),
  rows as (
    select r.*,
           case when r.kind = 'title' then _title_review_score(r.id) else _review_watch_score(r.id) end as score,
           case when r.kind = 'title' then _title_review_post(r.id) else _watch_post(r.id) end as post
      from _public_reviews(null, array[p_media_item_id]) r
  )
  select r.id, r.kind, r.watch_event_id,
         case when r.watch_event_id is not null then _watch_number(r.watch_event_id) end,
         r.user_id, p.username::text, p.display_name, p.avatar_path,
         r.note, r.has_spoilers, r.updated_at, r.score,
         (select count(*)::integer from reactions re where re.feed_event_id = r.post),
         r.helpful_count, r.viewer_helpful, r.post
    from resolved s
    cross join rows r
    join profiles p on p.id = r.user_id
   where s.sort <> 'following' or exists (
           select 1 from follows f
            where f.follower_id = auth.uid()
              and f.followee_id = r.user_id
              and f.state = 'approved')
   order by
     case when s.sort in ('top_desc', 'following') then r.helpful_count end desc nulls last,
     case when s.sort = 'top_asc' then r.helpful_count end asc nulls last,
     case when s.sort in ('top_desc', 'following', 'recent_desc') then r.updated_at end desc nulls last,
     case when s.sort in ('top_asc', 'recent_asc') then r.updated_at end asc nulls last,
     r.user_id, r.kind, r.id
   limit least(greatest(coalesce(p_limit, 25), 1), 100);
$$;

comment on function title_reviews_v3(uuid, text, integer) is
  'The Reviews tab with a review for each watch (20261218000100): the title review (kind title, id user_media.id) and each viewing''s shared review (kind watch, id watch_events.id), each with its own score (the one recorded for its watch; live only for an unanchored title review), its own post''s reactions (feed_event_id), its own Helpful and its watch number. The same sorts and the same can_view_profile predicate as title_reviews_v2. Private reviews are not reachable from here, the author''s included.';

revoke execute on function title_reviews_v3(uuid, text, integer) from public, anon;
grant  execute on function title_reviews_v3(uuid, text, integer) to authenticated;

create or replace function public_reviews_v2(
  p_user_ids       uuid[] default null,
  p_media_item_ids uuid[] default null,
  p_limit          integer default 50
)
returns table (
  id             uuid,
  kind           text,
  watch_event_id uuid,
  watch_number   integer,
  user_id        uuid,
  media_item_id  uuid,
  note           text,
  has_spoilers   boolean,
  updated_at     timestamptz,
  score          numeric,
  helpful_count  integer,
  viewer_helpful boolean,
  feed_event_id  uuid
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if p_user_ids is null and p_media_item_ids is null then
    raise exception 'public_reviews_v2 requires a user or a title filter' using errcode = '22023';
  end if;
  if coalesce(array_length(p_user_ids, 1), 0) > 50
     or coalesce(array_length(p_media_item_ids, 1), 0) > 50 then
    raise exception 'public_reviews_v2 accepts at most 50 ids per filter' using errcode = '22023';
  end if;
  return query
    select r.id, r.kind, r.watch_event_id,
           case when r.watch_event_id is not null then _watch_number(r.watch_event_id) end,
           r.user_id, r.media_item_id, r.note, r.has_spoilers, r.updated_at,
           case when r.kind = 'title' then _title_review_score(r.id) else _review_watch_score(r.id) end,
           r.helpful_count, r.viewer_helpful,
           case when r.kind = 'title' then _title_review_post(r.id) else _watch_post(r.id) end
      from _public_reviews(p_user_ids, p_media_item_ids) r
     order by r.updated_at desc nulls last, r.id
     limit least(greatest(coalesce(p_limit, 50), 1), 100);
end;
$$;

comment on function public_reviews_v2(uuid[], uuid[], integer) is
  'public_notes with a review for each watch (20261218000100): both kinds, each with its own score, post, watch number and Helpful. Same filters, bounds and visibility as public_notes; nothing private, the author''s included.';

revoke execute on function public_reviews_v2(uuid[], uuid[], integer) from public, anon;
grant  execute on function public_reviews_v2(uuid[], uuid[], integer) to authenticated;

create or replace function watch_reviews_for_posts(p_event_ids uuid[])
returns table (
  event_id       uuid,
  watch_event_id uuid,
  note           text,
  has_spoilers   boolean,
  helpful_count  integer,
  viewer_helpful boolean
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if p_event_ids is null then
    raise exception 'watch_reviews_for_posts requires event ids' using errcode = '22023';
  end if;
  if coalesce(array_length(p_event_ids, 1), 0) > 50 then
    raise exception 'watch_reviews_for_posts accepts at most 50 ids' using errcode = '22023';
  end if;
  return query
    select fe.id, w.id, w.note, w.note_has_spoilers,
           (select count(*)::integer from watch_review_helpful_votes v where v.watch_event_id = w.id),
           exists (select 1 from watch_review_helpful_votes v where v.watch_event_id = w.id and v.user_id = auth.uid())
      from feed_events fe
      join watch_events w
        on w.user_id = fe.actor_id
       and w.media_item_id = fe.media_item_id
       and (w.id::text = fe.payload ->> 'watch_event_id'
            -- The first ranking's post names no watch: it is the first watch's own post
            -- (`_watch_post`), so a shared first viewing's review reaches it.
            or (fe.payload ->> 'watch_event_id' is null
                and w.id = _first_watch(fe.actor_id, fe.media_item_id)
                and _watch_post(w.id) = fe.id))
     where fe.id = any (p_event_ids)
       and fe.type = 'title_ranked'
       and w.note is not null
       and w.note_visibility = 'public'
       and can_i_view(fe.actor_id)
       and can_view_profile(auth.uid(), fe.actor_id);
end;
$$;

comment on function watch_reviews_for_posts(uuid[]) is
  'For a post of one viewing: that viewing''s own shared review (20261218000100), so a card shows the review written at that watch, never the title''s. A rewatch post names its watch; the first ranking''s post, which names none, is the first watch''s. Public only, the author''s included; the feed''s can_i_view and can_view_profile. At most 50 ids.';

revoke execute on function watch_reviews_for_posts(uuid[]) from public, anon;
grant  execute on function watch_reviews_for_posts(uuid[]) to authenticated;

-- ---------------------------------------------------------------------------
-- 6b. Reporting a watch review: report() from 20260929000100, verbatim but for the
--     'review' branch, which now also resolves a public watch review's author.
-- ---------------------------------------------------------------------------

create or replace function report(
  p_subject_type report_subject,
  p_subject_id   uuid,
  p_reason       text,
  p_note         text default null
) returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
  v_user  uuid := auth.uid();
  v_owner uuid;
  v_today integer;
  v_cap   integer;
begin
  perform assert_can_write();

  v_cap := coalesce(
    (select (value)::integer from app_config where key = 'report.max_per_day'),
    20
  );

  select count(*) into v_today from reports
   where reporter_id = v_user and created_at > now() - interval '1 day';

  -- Advisory, not enforced: the count is taken before the insert and without a
  -- lock, so simultaneous calls from one reporter can both pass it. Idempotency is
  -- the guarantee that does hold, and it holds because the database holds it —
  -- reports_one_open_per_reporter, not this arithmetic.
  if v_today >= v_cap then
    raise exception 'report limit reached for today' using errcode = '53400';
  end if;

  -- Resolve the owner from the subject rather than trusting the caller, which is
  -- what stops a report being attributed to an account of the reporter's choosing.
  --
  -- Existence is checked; visibility deliberately is not. Requiring the caller to
  -- be able to see the subject would make an abuser unreportable the moment they
  -- blocked the person they abused, turning the block into a way to suppress the
  -- complaint. The cost is that a caller can confirm a UUID names a real row.
  v_owner := case p_subject_type
    when 'profile'      then p_subject_id
    when 'display_name' then p_subject_id
    when 'username'     then p_subject_id
    when 'list'         then (select owner_id  from lists      where id = p_subject_id)
    when 'list_title'   then (select owner_id  from lists      where id = p_subject_id)
    when 'watch_tag'    then (select tagger_id from watch_tags where id = p_subject_id)
    -- The comment's author, from the column that defines authorship. Never a
    -- client-supplied id, and never the event's actor: a comment belongs to whoever
    -- wrote it, not to whoever it was written under.
    when 'comment'      then (select author_id from comments   where id = p_subject_id)
    -- The review's author. Qualified on the note still being public, so a private
    -- note stays unreportable and this branch cannot be used to detect one.
    when 'review'       then coalesce(
      (select user_id from user_media
        where id = p_subject_id
          and note is not null
          and note_visibility = 'public'),
      -- NEW (20261218000100). A watch review, named by its watch_events id, on the same
      -- terms: only while that viewing's note is public, so a private one answers like a
      -- missing one.
      (select user_id from watch_events
        where id = p_subject_id
          and note is not null
          and note_visibility = 'public')
    )
    -- NEW (20260929000100). The note's sender, reported by its recipient, while there is
    -- a note and the recipient has been shown it. See §6's header.
    when 'recommendation' then (
      select sender_id from title_recommendations
       where id = p_subject_id
         and recipient_id = v_user
         and message is not null
         and state = 'delivered'
    )
  end;

  if v_owner is null then
    raise exception 'no such subject' using errcode = 'P0002';
  end if;

  if p_subject_type in ('profile', 'display_name', 'username')
     and not exists (select 1 from profiles where id = p_subject_id) then
    raise exception 'no such subject' using errcode = 'P0002';
  end if;

  if v_owner = v_user then
    raise exception 'cannot report your own content' using errcode = '22023';
  end if;

  insert into reports (reporter_id, subject_type, subject_id, subject_owner, reason, note)
  values (v_user, p_subject_type, p_subject_id, v_owner, p_reason, p_note)
  on conflict (reporter_id, subject_type, subject_id) where state = 'open'
    do nothing;

  -- Reported twice is reported. Saying so would tell the reporter which of their
  -- earlier complaints is still open, which is not their business.
  return jsonb_build_object('done', true, 'received', true);
end;
$$;

comment on function report(report_subject, uuid, text, text) is
  'Files a report. The subject''s owner is resolved server-side — a comment from comments.author_id, a review from the user_media row named by user_media.id or, for a watch review (20261218000100), the watch_events row named by its id, a recommendation note from title_recommendations.sender_id — because a client-supplied owner would let anyone attribute a report to an account of their choosing. Checks that the subject exists but deliberately NOT that the caller can currently see it, so that blocking someone does not make them unable to report you. A review resolves only while its note is public; a recommendation only for its recipient, while it carries a note and is delivered (20260929000100). The per-day cap is advisory: it is counted before insert without a lock, so concurrent calls can exceed it slightly. Idempotency is not advisory — it rests on the reports_one_open_per_reporter index.';

-- ---------------------------------------------------------------------------
-- 6c. The review count counts what the list shows: title reviews and shared watch
--     reviews, through the same source and the same visibility. Same signature.
-- ---------------------------------------------------------------------------

create or replace function title_review_count(p_media_item_id uuid)
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select count(*)::integer from _public_reviews(null, array[p_media_item_id]);
$$;

comment on function title_review_count(uuid) is
  'How many reviews of this title the caller may read (20261218000100): public title reviews and shared watch reviews, through _public_reviews, the source title_reviews_v3 lists. Same visibility as the list.';

-- ---------------------------------------------------------------------------
-- 6d. set_watch_details checks the note it was opened on (a stale device's details
--     must not overwrite a newer private note, then share it). An installed client
--     sends no expectation and is applied as before; the new client sends the note its
--     editor opened on ('' for none), compared under the row's lock.
-- ---------------------------------------------------------------------------

drop function if exists set_watch_details(uuid, uuid, text, uuid[]);

create function set_watch_details(
  p_operation_id   uuid,
  p_watch_event_id uuid,
  p_note           text,
  p_companion_ids  uuid[] default null,
  p_expected_note  text   default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_note text;
begin
  perform assert_can_write();

  if not _claim_operation(p_operation_id, 'set_watch_details') then
    return jsonb_build_object('status', 'already_applied');
  end if;

  select we.note into v_note from watch_events we
   where we.id = p_watch_event_id and we.user_id = auth.uid()
     for update;
  if not found then
    raise exception 'no such watch' using errcode = 'P0002';
  end if;

  -- Raised inside the claim, so the claim rolls back with it and a retry is judged again.
  if p_expected_note is not null
     and coalesce(v_note, '') is distinct from btrim(p_expected_note) then
    raise exception 'this note changed since it was last read; nothing was saved'
      using errcode = '55000';
  end if;

  perform _apply_watch_details(p_watch_event_id, p_note, p_companion_ids);
  return jsonb_build_object('status', 'ok');
end;
$$;

revoke execute on function set_watch_details(uuid, uuid, text, uuid[], text) from public, anon;
grant  execute on function set_watch_details(uuid, uuid, text, uuid[], text) to authenticated;

-- ---------------------------------------------------------------------------
-- 7. title_reviews_v2, corrected in place: A keeps its own score and its own post.
--    Shape, sorts, grants and visibility unchanged, for the installed clients.
-- ---------------------------------------------------------------------------

create or replace function title_reviews_v2(
  p_media_item_id uuid,
  p_sort          text default 'top_desc',
  p_limit         integer default 25
)
returns table (
  id             uuid,
  user_id        uuid,
  username       text,
  display_name   text,
  avatar_path    text,
  note           text,
  has_spoilers   boolean,
  updated_at     timestamptz,
  score          numeric,
  reaction_count integer,
  helpful_count  integer,
  viewer_helpful boolean
)
language sql
stable
security definer
set search_path = public
as $$
  with resolved as (
    select case
             when p_sort in ('top_desc', 'top_asc', 'following', 'recent_desc', 'recent_asc')
               then p_sort
             when p_sort = 'top'    then 'top_desc'
             when p_sort = 'recent' then 'recent_desc'
             else 'top_desc'
           end as sort
  )
  select um.id,
         um.user_id,
         p.username::text,
         p.display_name,
         p.avatar_path,
         um.note,
         um.note_has_spoilers,
         um.note_updated_at,
         _title_review_score(um.id),
         reacted.n,
         helpful.n,
         helpful.mine
    from resolved s
    cross join user_media um
    join profiles p on p.id = um.user_id
    left join lateral (
      select count(*)::integer as n
        from reactions re
       where re.feed_event_id = _title_review_post(um.id)
    ) reacted on true
    left join lateral (
      select count(*)::integer as n,
             bool_or(v.user_id = auth.uid()) as mine
        from review_helpful_votes v
       where v.review_id = um.id
    ) helpful on true
   where um.media_item_id = p_media_item_id
     and um.note is not null
     and um.note_visibility = 'public'
     and can_view_profile(auth.uid(), um.user_id)
     and (s.sort <> 'following' or exists (
           select 1 from follows f
            where f.follower_id = auth.uid()
              and f.followee_id = um.user_id
              and f.state = 'approved'))
   order by
     case when s.sort in ('top_desc', 'following') then coalesce(helpful.n, 0) end desc nulls last,
     case when s.sort = 'top_asc' then coalesce(helpful.n, 0) end asc nulls last,
     case when s.sort in ('top_desc', 'following', 'recent_desc') then um.note_updated_at end desc nulls last,
     case when s.sort in ('top_asc', 'recent_asc') then um.note_updated_at end asc nulls last,
     um.user_id
   limit least(greatest(coalesce(p_limit, 25), 1), 100);
$$;

notify pgrst, 'reload schema';
