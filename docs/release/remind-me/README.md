# Remind me: release plan (one-tap upcoming movie reminders)

Branch `notifications/remind-me`, stacked on `app-experience/five-then-rank` (it fills that
branch's `ReleaseStatusCard` action slot; merge the app-experience branch first).

## What ships

| Piece | Where | Production effect when applied |
|---|---|---|
| `20261203000300_a_reminder_somebody_asked_for.sql` | DB | **None by itself.** New table and RPC; the theatrical collector is rebuilt to read reminders only, behind the unchanged `proactive.generation_enabled` + `proactive.theatrical_enabled` (false) + `proactive.push_enabled` switches. |
| Remind me button (`src/features/reminders/*`, title page) | OTA (JS only) | Drawn only when the reminders table answers, so an OTA before the migration shows no button. |

No new native module, no push-sender change (the `theatrical_release` copy and deep link are
reused), no new cron job (`bingd-proactive-tick` already runs every 15 minutes in production
for the founder-only social pilot).

## Production switches today (docs/release/production-2026-11-23-370-373.md)

`generation_enabled` true, `push_enabled` true, `social_enabled` true,
`pilot_recipients` = one account (the founder), `theatrical_enabled`, `season_enabled`,
`resurface_enabled` false. **Turning `theatrical_enabled` on therefore reaches only the pilot
allowlist**, and only accounts that tapped Remind me.

## Canary (requires approval)

1. Apply `20261203000300` (after `20261203000100` / `20261203000200` from the app-experience
   branch) through the normal migration gate.
2. Ship the OTA. On the founder's test account, tap Remind me on a film whose US date is 8–14
   days out (`select * from release_status()` lists armed films; or pick from
   `release_events where state = 'scheduled' and scheduled_date between current_date + 8 and current_date + 14`).
3. Confirm `pilot_recipients` is still exactly the test account, then
   `update app_config set value = 'true' where key = 'proactive.theatrical_enabled';`
4. At T-7: one `theatrical_release` candidate and inbox row for the test account only
   (`select type, state, count(*) from proactive_candidates group by 1, 2`), the push at
   17:00–20:00 local, opening the film's page.

Widening beyond the pilot (emptying `pilot_recipients`) is a separate decision, because the
allowlist also gates the social pilot.

## Rollback

1. Kill switch, immediate: `proactive.theatrical_enabled = false` (checked at collection,
   selection and the claim).
2. Code: republish the previous OTA (the button disappears; reminders stay stored).
3. Schema, only if needed: `rollback-20261203000300.sql` (rehearsed by
   `supabase/tests/release-reminders-rollback.test.mjs`). It restores the pre-reminder
   collector, which would notify **every** US watchlister if `theatrical_enabled` were later
   turned on, so leave that switch off after a schema rollback.
