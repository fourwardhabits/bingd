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
-- Kept (B1225): watch_events_review_state and _watch_note_review_state(). The rows keep their
-- sharing, so an installed client's edit must still take a shared note private, or
-- re-applying the migration would publish text that was written as private.

-- report(): back to 20260929000100's body, verbatim. A report already filed on a watch
-- review keeps its row; only new reports of watch reviews are refused again.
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
    when 'review'       then (
      select user_id from user_media
       where id = p_subject_id
         and note is not null
         and note_visibility = 'public'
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
  'Files a report. The subject''s owner is resolved server-side — a comment from comments.author_id, a review from the user_media row named by user_media.id, a recommendation note from title_recommendations.sender_id — because a client-supplied owner would let anyone attribute a report to an account of their choosing. Checks that the subject exists but deliberately NOT that the caller can currently see it, so that blocking someone does not make them unable to report you. A review resolves only while its note is public; a recommendation only for its recipient, while it carries a note and is delivered (20260929000100). The per-day cap is advisory: it is counted before insert without a lock, so concurrent calls can exceed it slightly. Idempotency is not advisory — it rests on the reports_one_open_per_reporter index.';

-- set_watch_details: back to 20261014000100's four arguments, verbatim.
drop function if exists set_watch_details(uuid, uuid, text, uuid[], text);
create or replace function set_watch_details(
  p_operation_id   uuid,
  p_watch_event_id uuid,
  p_note           text,
  p_companion_ids  uuid[] default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform assert_can_write();

  if not _claim_operation(p_operation_id, 'set_watch_details') then
    return jsonb_build_object('status', 'already_applied');
  end if;

  if not exists (select 1 from watch_events we
                  where we.id = p_watch_event_id and we.user_id = auth.uid()) then
    raise exception 'no such watch' using errcode = 'P0002';
  end if;

  perform _apply_watch_details(p_watch_event_id, p_note, p_companion_ids);
  return jsonb_build_object('status', 'ok');
end;
$$;
revoke execute on function set_watch_details(uuid, uuid, text, uuid[]) from public, anon;
grant execute on function set_watch_details(uuid, uuid, text, uuid[]) to authenticated;

-- title_review_count: back to 20260911000100's, verbatim (title reviews only).
create or replace function title_review_count(p_media_item_id uuid)
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select count(*)::integer
    from user_media um
   where um.media_item_id = p_media_item_id
     and um.note is not null
     and um.note_visibility = 'public'
     and can_view_profile(auth.uid(), um.user_id);
$$;

-- One transaction (B1225): the schema reloads, and the rollback commits, only once every
-- function above is restored.
notify pgrst, 'reload schema';

commit;
