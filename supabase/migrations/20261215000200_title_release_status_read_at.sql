-- Preserve the applied 20261203000100 definition and advance both new and existing databases.
-- observed_at dates ingestion. An old provider read ingested today can look fresh, so the
-- client now also checks the original read_at before displaying an exact day.
--
-- Roll back this change in a forward migration by restoring the function definition from
-- 20261203000100. The previous read remains usable with year precision. On databases that
-- previously had no release read, a full rollback can drop title_release_status(uuid)
-- after the client has been reverted.

create or replace function title_release_status(p_media_item_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with viewer as (
    select (select ac.region from account_context ac where ac.user_id = auth.uid()) as region
  ),
  ev as (
    select e.state, e.scheduled_date, e.region, e.last_observed_at
      from release_events e, viewer v
     where e.media_item_id = p_media_item_id
       and e.event_kind = 'theatrical_release'
       and e.region = coalesce(v.region, 'US')
     limit 1
  )
  select case when auth.uid() is null then null else jsonb_build_object(
    'state',          (select state from ev),
    'scheduled_date', (select scheduled_date from ev),
    'region',         coalesce((select region from ev), (select coalesce(region, 'US') from viewer)),
    'viewer_region',  (select region from viewer),
    'observed_at',    (select last_observed_at from ev),
    'read_at',        (select rs.facts->>'read_at' from release_subjects rs
                        where rs.media_item_id = p_media_item_id),
    'tmdb_status',    (select rs.tmdb_status from release_subjects rs
                        where rs.media_item_id = p_media_item_id)
  ) end;
$$;

comment on function title_release_status(uuid) is
  'The release-awareness facts for one film, for its title page (20261203000100): the wide-theatrical event for the caller''s reported region (or US when none is reported) with its state, date and last confirmation, the caller''s own region, and TMDB''s status word. Read-only; null for an anonymous caller.';

revoke execute on function title_release_status(uuid) from public, anon;
grant execute on function title_release_status(uuid) to authenticated;
