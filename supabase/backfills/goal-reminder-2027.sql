-- Operator preview only by default. No schedule. A live enqueue requires separate
-- approval after the compatible client and push sender are verified in production.
with controls as (
  select false as approved, now() as instant
), audience as materialized (
  select p.id, exists(
    select 1 from public.device_tokens d where d.user_id = p.id
      and d.revoked_at is null and d.proactive_version >= 3
  ) as compatible
  from public.profiles p
  where public._needs_goal_2027(p.id)
    and not exists(select 1 from public.notifications n
      where n.recipient_id = p.id and n.type = 'goal_reminder_2027')
), filed as (
  insert into public.notifications(recipient_id, type)
    select a.id, 'goal_reminder_2027' from audience a, controls c
    where c.approved and c.instant >= timestamptz '2027-01-01 00:00 America/Chicago'
      and c.instant < timestamptz '2027-01-08 00:00 America/Chicago'
    on conflict do nothing
    returning id, recipient_id
), queued as (
  insert into public.push_outbox(notification_id, recipient_id)
    select f.id, f.recipient_id from filed f join audience a on a.id = f.recipient_id
    where a.compatible on conflict do nothing returning notification_id
)
select (select count(*)::int from audience) as eligible,
       (select count(*)::int from audience where compatible) as reachable,
       (select count(*)::int from filed) as filed,
       (select count(*)::int from queued) as queued;
