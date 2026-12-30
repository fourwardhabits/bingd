begin;
-- Capture the cohort at deployment. No insert trigger for later registrations.
create table public.refresh21_returning (
 user_id uuid primary key references public.profiles(id) on delete cascade,
 opened_at timestamptz
);
alter table public.refresh21_returning enable row level security;
revoke all on public.refresh21_returning from public,anon,authenticated;
insert into public.refresh21_returning(user_id) select id from public.profiles where status='active';

create function public.claim_refresh21(p_viewer uuid) returns boolean
language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if auth.uid() is null or p_viewer is distinct from auth.uid() then return false; end if;
 perform public.assert_can_write();
 update public.refresh21_returning set opened_at=now()
 where user_id=auth.uid() and opened_at is null;
 return found;
end $$;
revoke all on function public.claim_refresh21(uuid) from public,anon;
grant execute on function public.claim_refresh21(uuid) to authenticated;

-- Never acknowledge new messages that arrived after this inbox was rendered.
create function public.read_inbox_rows(p_ids uuid[]) returns integer
language plpgsql security definer set search_path=public,pg_temp as $$
declare affected integer;
begin
 perform public.assert_can_write();
 if cardinality(p_ids)>100 then raise exception 'Expected one inbox page'; end if;
 update public.notifications set read_at=now()
 where recipient_id=auth.uid() and id=any(p_ids) and read_at is null;
 get diagnostics affected=row_count;
 return affected;
end $$;
revoke all on function public.read_inbox_rows(uuid[]) from public,anon;
grant execute on function public.read_inbox_rows(uuid[]) to authenticated;
commit;
