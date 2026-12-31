-- Undated history uses the importer's activity gate. Only titles actually
-- inserted receive a watch, so the deferred backstop has nothing to add.
create table public.quick_add_receipts (
 user_id uuid references public.profiles(id) on delete cascade,
 operation_id uuid not null,
 kind text not null,
 requested uuid[] not null,
 added uuid[] not null,
 created_at timestamptz not null default now(),
 primary key(user_id,operation_id)
);
alter table public.quick_add_receipts enable row level security;
revoke all on public.quick_add_receipts from public, anon, authenticated;

create function public.quick_add(p_operation uuid,p_kind text,p_ids uuid[],p_viewer uuid)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
 viewer uuid := auth.uid();
 ids uuid[];
 fresh uuid[];
 item uuid;
 receipt public.quick_add_receipts;
 previous_marker text := coalesce(current_setting('bingd.import_running',true),'');
begin
 perform public.assert_can_write();
 if viewer is null or viewer is distinct from p_viewer or p_operation is null or p_kind is null or p_kind not in ('movie','series')
    or coalesce(cardinality(p_ids),0) not between 1 and 200 or array_position(p_ids,null) is not null
 then raise exception 'Invalid Quick Add request' using errcode='22023'; end if;
 ids := array(select distinct unnest(p_ids) order by 1);
 perform pg_advisory_xact_lock(hashtextextended(viewer::text||p_operation::text,0));
 select * into receipt from public.quick_add_receipts where user_id=viewer and operation_id=p_operation;
 if found then
   if receipt.kind<>p_kind or receipt.requested<>ids then raise exception 'Different batch' using errcode='22023'; end if;
   return jsonb_build_object('added',receipt.added);
 end if;
 if exists(select 1 from unnest(ids) i left join public.media_items m on m.id=i
    where m.id is null or m.kind::text<>p_kind or m.release_date is null or m.release_date>current_date)
 then raise exception 'Unavailable Quick Add title' using errcode='22023'; end if;
 foreach item in array ids loop
   perform public._lock_media(viewer,item);
 end loop;
 perform set_config('bingd.import_running',txid_current()::text,true);
 with saved as (
   insert into public.user_media(user_id,media_item_id)
   select viewer,i from unnest(ids) i
   where p_kind='movie' or not exists(
     select 1 from public.media_items child join public.user_media u on u.media_item_id=child.id
     where child.parent_id=i and u.user_id=viewer)
   on conflict (user_id,media_item_id) do nothing returning media_item_id
 )
 select array(select media_item_id from saved order by 1) into fresh;
 if cardinality(fresh)>0 then
   insert into public.watch_events(user_id,media_item_id,watched_on,basis)
     select viewer,i,null,'none' from unnest(fresh) i;
   delete from public.watchlist where user_id=viewer and media_item_id=any(fresh);
   perform _maybe_award_unlocks(viewer,
     array['movie-muncher','season-snacker','scream-snack','lol-mode',
           'softie-hours','space-brain','boom-club','toon-bloom',
           'truth-worm','passport-mode','time-hopper','genre-gremlin',
           'two-screen-life']);
 end if;
 perform set_config('bingd.import_running',previous_marker,true);
 insert into public.quick_add_receipts(user_id,operation_id,kind,requested,added)
 values(viewer,p_operation,p_kind,ids,fresh);
 return jsonb_build_object('added',fresh);
end $$;
revoke all on function public.quick_add(uuid,text,uuid[],uuid) from public,anon;
grant execute on function public.quick_add(uuid,text,uuid[],uuid) to authenticated;

-- Snapshot eligibility at rollout. No new account receives a second introduction.
create table public.quick_add_returning(user_id uuid primary key references public.profiles(id) on delete cascade);
alter table public.quick_add_returning enable row level security;
revoke all on public.quick_add_returning from public,anon,authenticated;
insert into public.quick_add_returning select id from public.profiles where status='active';
create function public.claim_quick_add(p_viewer uuid,p_dismiss boolean default false)
returns boolean language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if auth.uid() is null or p_viewer is distinct from auth.uid() then return false; end if;
 perform public.assert_can_write();
 if not p_dismiss and exists(select 1 from public.refresh21_returning where user_id=auth.uid() and opened_at is null)
 then return false; end if;
 delete from public.quick_add_returning where user_id=auth.uid();
 return found and not p_dismiss;
end $$;
revoke all on function public.claim_quick_add(uuid,boolean) from public,anon;
grant execute on function public.claim_quick_add(uuid,boolean) to authenticated;
