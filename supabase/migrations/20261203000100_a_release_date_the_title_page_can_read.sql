-- A release date the title page can read (founder brief, 2026-11-29: release status on
-- an upcoming movie's page).
--
-- Read-only and additive. One function, `title_release_status(media_item_id)`, gives a
-- signed-in reader the release-awareness facts for one film that the client needs to say
-- "Coming December 19, 2026", "Coming in 2027" or "Release date to be announced" without
-- guessing:
--
--   * the wide-theatrical event (`release_events`, event_kind 'theatrical_release') for the
--     reader's own market: their reported `account_context.region`, or the default market
--     (US) when they have reported none. Another country's date is never returned as theirs;
--   * when that event was last confirmed against TMDB, so a stale date can be shown as a
--     year rather than a day;
--   * TMDB's status word for the film from `release_subjects` ('Post Production',
--     'Released', 'Canceled', ...), so a film with no date at all can still be called
--     upcoming, or not.
--
-- Nothing here writes, schedules, notifies or changes a policy. `release_events`,
-- `release_subjects` and `account_context` keep their grants (service_role only); this
-- function is the one narrow read of them, for one title, and the only personal fact it
-- returns is the caller's own region. Anonymous callers get null.
--
-- Rollback: `drop function if exists title_release_status(uuid);` The client treats a
-- missing function as "no event" and falls back to `media_items.release_date`.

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
