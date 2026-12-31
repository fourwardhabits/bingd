-- Both base tables have owner-only SELECT policies. No social view or feed payload
-- includes private_memory. Existing single texts and their visibility are unchanged.
alter table public.user_media add column private_memory text
  check (char_length(private_memory) between 1 and 2000);
alter table public.watch_events add column private_memory text
  check (char_length(private_memory) between 1 and 1000);

-- One transaction when adding a second text, editing a pair or clearing either side.
-- A single remaining text keeps the legacy representation (private by default).
-- Compare BOTH texts and their claims under lock. Never derive public text from
-- stored private writing. Only an explicit p_review may be shared.
create function public.save_watch_writing(
  p_operation_id uuid, p_media_item_id uuid, p_watch_event_id uuid,
  p_review text, p_private_note text, p_spoilers boolean,
  p_expected_note text, p_expected_memory text, p_expected_public boolean,
  p_expected_spoilers boolean, p_companion_ids uuid[] default null
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := auth.uid();
  review_text text := nullif(btrim(p_review), '');
  personal text := nullif(btrim(p_private_note), '');
  shared boolean := review_text is not null;
  primary_text text := coalesce(review_text, personal);
  extra text := case when shared then personal end;
  visibility note_visibility := case when shared then 'public' else 'private' end;
  spoiler boolean := shared and coalesce(p_spoilers, false);
  old_text text;
  old_memory text;
  old_public boolean;
  old_spoilers boolean;
  version timestamptz;
begin
  perform assert_can_write();
  if num_nonnulls(p_media_item_id, p_watch_event_id) <> 1 then
    raise exception 'Choose a single log or viewing' using errcode='22023';
  end if;
  if not _claim_operation(p_operation_id, 'save_watch_writing') then
    return jsonb_build_object('status','already_applied');
  end if;
  if p_watch_event_id is null then
    select u.note, u.private_memory, u.note_visibility='public', u.note_has_spoilers, u.note_updated_at
      into old_text, old_memory, old_public, old_spoilers, version
      from user_media u where u.user_id=uid and u.media_item_id=p_media_item_id for update;
  else
    select w.note, w.private_memory, w.note_visibility='public', w.note_has_spoilers
      into old_text, old_memory, old_public, old_spoilers
      from watch_events w where w.user_id=uid and w.id=p_watch_event_id for update;
  end if;
  if not found then
    raise exception 'No such watch' using errcode='P0002';
  end if;
  if old_text is distinct from p_expected_note or old_memory is distinct from p_expected_memory
     or (old_text is not null and (old_public is distinct from p_expected_public
                                 or old_spoilers is distinct from p_expected_spoilers)) then
    raise exception 'Writing changed. Reopen this watch.' using errcode='55000';
  end if;
  if old_memory is not null and old_text is not null and not old_public then
    raise exception 'Two private entries exist. Neither was changed.' using errcode='55000';
  end if;
  if p_watch_event_id is null then
    if old_text is distinct from primary_text or old_public <> shared or old_spoilers <> spoiler then
      perform save_note(gen_random_uuid(),p_media_item_id,primary_text,version,visibility,spoiler);
    end if;
    update user_media set private_memory=extra where user_id=uid and media_item_id=p_media_item_id
      returning note_updated_at into version;
  else
    if old_text is distinct from primary_text or p_companion_ids is not null then
      perform set_watch_details(gen_random_uuid(),p_watch_event_id,primary_text,p_companion_ids,coalesce(old_text,''));
    end if;
    if old_text is distinct from primary_text or old_public <> shared or old_spoilers <> spoiler then
      perform set_watch_sharing(gen_random_uuid(),p_watch_event_id,visibility,spoiler,review_text);
    end if;
    update watch_events set private_memory=extra where user_id=uid and id=p_watch_event_id;
  end if;
  return jsonb_build_object('status','ok','note_version',version);
end;
$$;
revoke all on function public.save_watch_writing(uuid,uuid,uuid,text,text,boolean,text,text,boolean,boolean,uuid[]) from public,anon;
grant execute on function public.save_watch_writing(uuid,uuid,uuid,text,text,boolean,text,text,boolean,boolean,uuid[]) to authenticated;

-- Save both pieces with the new viewing. Never attach a retry to a different
-- viewing or replay its original writing over a later edit.
create function public.log_rewatch_with_writing(
  p_operation_id uuid, p_media_item_id uuid, p_watched_on date, p_basis watch_date_basis,
  p_review text, p_private_note text, p_spoilers boolean, p_companion_ids uuid[]
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  result jsonb;
  event_id uuid;
  claim record;
begin
  perform assert_can_write();
  if p_operation_id is null or nullif(btrim(p_review),'') is null or nullif(btrim(p_private_note),'') is null then
    raise exception 'Both texts and an operation are required' using errcode='22023';
  end if;
  select * into claim from _claim_operation_result(p_operation_id,'log_rewatch_with_writing');
  if not claim.claimed then return claim.prior; end if;
  result := log_rewatch_with_details(gen_random_uuid(),p_media_item_id,p_watched_on,p_basis,null,p_companion_ids);
  event_id := (result->>'watch_event_id')::uuid;
  perform save_watch_writing(gen_random_uuid(),null,event_id,p_review,p_private_note,p_spoilers,null,null,false,false);
  return _record_operation_result(p_operation_id,result);
end;
$$;
revoke all on function public.log_rewatch_with_writing(uuid,uuid,date,watch_date_basis,text,text,boolean,uuid[]) from public,anon;
grant execute on function public.log_rewatch_with_writing(uuid,uuid,date,watch_date_basis,text,text,boolean,uuid[]) to authenticated;
notify pgrst, 'reload schema';
