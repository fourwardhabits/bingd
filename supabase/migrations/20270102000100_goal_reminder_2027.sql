-- Installs eligibility checks only. No recipients are selected or queued here.
create unique index if not exists one_goal_reminder_2027
  on public.notifications(recipient_id) where type = 'goal_reminder_2027';

-- The existing annual goal category is controlled by the Achievements switch.
create function public._needs_goal_2027(p_user uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from profiles where id = p_user and status = 'active')
     and _notifies(p_user, 'awards')
     and not exists(select 1 from watch_goals where user_id = p_user and year = 2027);
$$;
revoke all on function public._needs_goal_2027(uuid) from public, anon, authenticated;

-- Recheck after claim. A new goal, changed preference, or stale device can
-- disqualify a delivery even if the recipient was eligible at enqueue time.
create function public.goal_reminder_devices_2027(p_ids uuid[])
returns table(notification_id uuid, token text)
language sql stable security definer set search_path = public as $$
  select n.id, d.token from notifications n
  join push_outbox o on o.notification_id = n.id and o.recipient_id = n.recipient_id
  join device_tokens d on d.user_id = n.recipient_id
  where n.id = any(p_ids) and n.type = 'goal_reminder_2027'
    and _needs_goal_2027(n.recipient_id) and n.read_at is null
    and d.revoked_at is null and d.proactive_version >= 3
    and now() >= timestamptz '2027-01-01 00:00 America/Chicago'
    and now() < timestamptz '2027-01-08 00:00 America/Chicago';
$$;
revoke all on function public.goal_reminder_devices_2027(uuid[]) from public, anon, authenticated;
grant execute on function public.goal_reminder_devices_2027(uuid[]) to service_role;
