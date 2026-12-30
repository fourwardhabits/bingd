-- A retried save returns its original result and preserves any subsequent edits.
-- Revert by restoring log_rewatch_with_details from 20261014000100.
create or replace function log_rewatch_with_details(
  p_operation_id  uuid,
  p_media_item_id uuid,
  p_watched_on    date,
  p_basis         watch_date_basis,
  p_note          text default null,
  p_companion_ids uuid[] default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_result jsonb;
  v_event  uuid;
  v_replay boolean := false;
begin
  perform assert_can_write();
  -- Serialize concurrent calls before checking the ledger. A null operation stays untracked.
  if p_operation_id is not null then
    perform pg_advisory_xact_lock(hashtextextended('log_rewatch_with_details:' || p_operation_id::text, 0));
    v_replay := exists (
      select 1 from processed_operations po
       where po.user_id = auth.uid() and po.operation_id = p_operation_id and po.kind = 'log_rewatch');
  end if;

  v_result := log_rewatch(p_operation_id, p_media_item_id, p_watched_on, p_basis);
  if v_replay then
    return v_result;
  end if;

  v_event := nullif(v_result ->> 'watch_event_id', '')::uuid;
  if v_event is not null
     and exists (select 1 from watch_events we
                  where we.id = v_event and we.user_id = auth.uid()) then
    perform _apply_watch_details(v_event, p_note, p_companion_ids);
  end if;
  return v_result;
end;
$$;

grant execute on function log_rewatch_with_details(uuid, uuid, date, watch_date_basis, text, uuid[])
  to authenticated;

notify pgrst, 'reload schema';
