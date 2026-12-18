-- Rollback for 20261218000100_a_review_for_each_watch.sql (B403R).
--
-- Restores the readers the installed clients use, exactly as they were, and takes away the
-- functions only the new client calls. **Keeps every review and vote**: the watch_events
-- note columns, user_media.note_watch_event_id and watch_review_helpful_votes stay, with
-- their rows, so re-applying the migration brings every shared review back as it was. No
-- reader left after this exposes a watch note.
--
-- Purging the new columns and table is a separate, deliberate step that is NOT in this
-- script.

begin;

drop function if exists title_reviews_v3(uuid, text, integer);
drop function if exists public_reviews_v2(uuid[], uuid[], integer);
drop function if exists watch_reviews_for_posts(uuid[]);
drop function if exists set_watch_sharing(uuid, uuid, note_visibility, boolean, text);
drop function if exists set_watch_review_helpful(uuid, uuid, boolean);

-- title_reviews_v2 as 20260911000200 left it (live score, latest post).
create or replace function title_reviews_v2(
  p_media_item_id uuid,
  /**
   * `top_desc` | `top_asc` | `following` | `recent_desc` | `recent_asc`.
   *
   * `top` and `recent` are accepted as their descending senses. **Anything else --
   * including null -- is `top_desc`**, decided once below rather than six times.
   */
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
             -- Unknown, empty, and null all land here.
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
         (select score_for(r.bucket, (r.position - bb.lo + 1)::integer, bb.size)
            from rankings r
            join lateral band_bounds(r.user_id, r.category, r.bucket) bb on true
           where r.user_id = um.user_id
             and r.media_item_id = um.media_item_id),
         reacted.n,
         helpful.n,
         helpful.mine
    from resolved s
    cross join user_media um
    join profiles p on p.id = um.user_id
    left join lateral (
      select fe.id
        from feed_events fe
       where fe.actor_id = um.user_id
         and fe.media_item_id = um.media_item_id
         and fe.type = 'title_ranked'
       order by fe.created_at desc, fe.id desc
       limit 1
    ) latest on true
    left join lateral (
      select count(*)::integer as n
        from reactions re
       where re.feed_event_id = latest.id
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
     -- `s.sort` is never null, so this disjunction can no longer collapse to null and
     -- filter the list nobody asked to filter.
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

drop function if exists _public_reviews(uuid[], uuid[]);
drop function if exists _watch_helpful_target(uuid);
drop function if exists _title_review_post(uuid);
drop function if exists _title_review_score(uuid);
drop function if exists _review_watch_score(uuid);
drop function if exists _live_score(uuid, uuid);
drop function if exists _watch_number(uuid);
drop function if exists _watch_post(uuid);
drop function if exists _watch_score(uuid);
drop function if exists _first_watch(uuid, uuid);

drop trigger if exists watch_events_anchor_review on watch_events;
drop function if exists _anchor_review_to_first_watch();
drop trigger if exists user_media_anchor_review on user_media;
drop function if exists _anchor_title_review();
drop function if exists _sole_unshared_watch(uuid, uuid);
drop trigger if exists watch_events_review_state on watch_events;
drop function if exists _watch_note_review_state();

notify pgrst, 'reload schema';

commit;
