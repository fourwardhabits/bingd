# Maintenance and incident triage

Start with [deployment evidence](../release/production-state.md) and [lane identity](../README.md#environments-and-terms). Use read-only observations authorized for that environment. Record UTC time, build, runtime, platform, first affected release, scope and a sanitized symptom. Avoid names, account identifiers, request bodies and raw logs in reports. Reproduce with synthetic data in staging. Escalate privacy, missing data, repeated sends or signing problems immediately to the owner. Preserve evidence before recovery.

## Where to look first

| Symptom | Check and expected result | Safe next step |
| --- | --- | --- |
| Some categories fail while others load | Compare the ID and kind pairs with the [coverage report](../maintenance/categories.md). Distinguish a query error from incomplete posters. | Repair supply through reviewed ingestion. Inspect the partial catalogue path before blaming device connectivity. |
| Featured title repeats | Inspect [rotation](../../src/features/recommendations/featured-rotation.ts). Track eligible first-page IDs, medium, refresh and featured history separately from poster grid impressions. | Check a large pool and an exhausted pool. A high score alone must not skip a fresh eligible choice. |
| Group score on an unseen title | Check viewer-specific rank lookup, media identity and account-scoped cache. Another member’s rating must not fill a blank. | Compare viewer A with ranked viewer B in a synthetic group. Keep community scores separately labeled on detail. |
| Alert opens a title | Confirm notification type, recipient, resolved event and current access. A removed or unavailable post may fall back. | Compare inbox and push using [routing tests](../../src/features/notifications/routing.test.ts). Never route to an inaccessible post. |
| Award changed after edit | Compare earned version, current counters, prior threshold and sender. | Use [award procedure](../maintenance/awards.md). Do not replay unlocks or manually delete pins. |
| Missing, repeated or delayed push | Compare generation, notification preference, eligibility, outbox age and provider receipts separately. | Inspect [push operations](../release/push-operations.md) before dispatch. Stop sends on repeated delivery. |
| Update appears missing | Verify channel, branch, runtime, receipt and first foreground. A map-upload failure can follow publication. | Check both platforms. Never blindly retry. See [cloud OTA](../release/cloud-ota.md). |
| Import stalls | Check pending age, drain runs, matching, provider errors, enrichment and maintenance separately. | Preserve import state. Check [matching](letterboxd-match-audit.md) before a retry. |
| Auth email bounces | Distinguish Supabase Auth mail from the separate welcome sender. Check provider feedback, restrictions and test address provenance. | Stop invalid tests, suppress bounced destinations and involve the owner before changing SMTP. |

**Rollback.** For a bad JS-only update, first identify the affected channel and both runtime matches, previous healthy update group and database compatibility. The owner chooses an authorized republish, embedded rollback or new binary per [safe update §4](../release/safe-update-runbook.md). Recheck the manifest and a device after recovery. A native fault or irreversible server-side change needs a separate recovery plan. For data loss, stop writers, define the recovery point and confirm the available backup window and separately check non-database assets. Use [workstation recovery](disaster-recovery.md) for local dependencies and treat [the old backup plan](../release/backup-and-recovery.md) as history. Validate schema versions, row counts, permissions, private file access and a synthetic read in an isolated restore with outbound jobs disabled. Record elapsed time and any gap since the backup before an owner decides on cutover. Never test a restore against production.

## Schedules and controls

These are code-defined schedules in UTC. Installed jobs, actual switches and vendor status require a fresh authorized read. Owner-only controls are listed for incident planning. Before any change capture the previous state, current jobs and queued work. Pausing a job need not stop work already claimed. After resumption verify healthy runs and duplicate handling. See [job diagnostics and resume procedures](background-jobs.md) and [pilot controls](../product/proactive-notifications.md).

| Schedule or switch | Pause action for the authorized operator | Verification |
| --- | --- | --- |
| `bingd-import-drain` every 10 s, fallback every minute | Use [`unschedule_import_drain()`](../../supabase/migrations/20260917001700_an_import_that_keeps_up.sql) for both jobs. | Drain absent or inactive, no fresh claims. |
| `bingd-import-maintenance` each minute | Check the paired uninstaller also stops maintenance. | Check this job separately and watch abandoned jobs. |
| `bingd-push-drain` each minute | Use `unschedule_push_drain()`. Do not depend on an unverified flag. | No fresh sender calls. Assess backlog before resume. |
| `bingd-release-refresh` hourly at :07 and `bingd-release-evaluate` every 15 min | Use `unschedule_release_awareness()` for both schedules. | Check both job rows, status freshness and held evaluations. |
| `bingd-proactive-tick` optional at :04, :19, :34, :49 | Use `unschedule_proactive_notifications()` for the tick if installed. Gate pushes, generation and each relevant social, theatrical, season or resurface path independently. | Confirm tick state and no new candidates or deliveries. Event-driven work may run independently. |
| `bingd-ops-health` every 10 min starting :03 | Pause only with an alternate observer. | Confirm alert recording status. Silence alone does not establish health. |
| `bingd-welcome-dispatch` hourly at :41 and [welcome workflow](../../.github/workflows/welcome-email.yml) every 10 min starting :03 | Stop delivery via `welcome.delivery_enabled`. For a complete stop pause both triggers and review running jobs. | No new provider accepts. Do not send a test message to prove a pause. |
| [Trending workflow](../../.github/workflows/trending-refresh.yml) 04:17 daily | Disable scheduled production via `BINGD_PRODUCTION_TRENDING`. Manual targets remain possible. Disable workflow for a complete stop. | Verify skipped production run and last successful cache time. |
| Native feature variant and update lanes | Stop new dispatches for the affected lane. Flags compiled into a client require the appropriate new build or update. | Confirm app identity and runtime before resuming. |

## Recovery assumptions and renewals

Owner reviews monthly, again 30 days before a recorded renewal and before each signed build. Record confirmed dates and responsible role in private operations records. Do not store sensitive values here. The following resolves the status of each VERIFY item in [disaster recovery](disaster-recovery.md) as of 2026-12-30.

| Item | Status and next check | Owner |
| --- | --- | --- |
| GitHub second-factor recovery | Open. Confirm independent off-device recovery with the account holder. | Account owner |
| Apple distribution certificate and provisioning profile | Historical record says 2027-04-22 for both. Actual current pair and dates open. Check Apple developer portal and EAS signing inventory before 2027-03-23 or the next build. | Signing owner |
| Android upload keystore | Open. Confirm EAS custody and independent recoverable backup. Verify the registered upload certificate match before building. | Signing owner |
| Play App Signing | Reported enabled in the 2026-12-29 console handoff. Current readback open. Verify app signing and upload identities separately. | Store owner |
| Domain and DNS | Open. Verify expiry, automatic renewal and renewal method at registrar. Check DNS, mail, deep links and TLS after change. | Domain owner |
| Apple push authorization, Firebase and store API access | Dates and current account roles unknown. Review active status, revocations, scope and any dated credentials in vendor portals. | Signing owner |
| Apple and Play memberships, agreements and regional notices | Open. Record renewal or action deadlines from the consoles. Recheck reported China declaration and Play verification notices before deadlines. No automatic filing. | Store owner |
| CI, EAS, database, email and telemetry integrations | Verify access, expiry, vendor terms and responsible backup operator. Use least privilege. Plan rotation with overlap, staging verification and revocation by owner. | Operations owner |

## Quotas and safe use

Do not infer available budget from an earlier invoice. Plans, balances and numeric limits below require live account verification. Before running a paid or high-volume job, record current allowances, projected use and the stop point privately. New spend requires owner approval.

| Service | Where to check | Monitor or stop |
| --- | --- | --- |
| Expo | Usage, builds, workflow and update dashboards | Build credit, workflow time and delivery bandwidth separately. Stop on unexpected charges. |
| Supabase | Project usage, database and Auth logs | Storage, egress, compute, function calls and bounced mail. Prefer local mail capture or a controlled verified mailbox. No disposable live test destinations. |
| Welcome provider | Send dashboard, suppressions, [automation](../../emails/welcome/automation/README.md) | Delivery volume, rejects and complaints. Keep welcome and transactional troubleshooting separate. |
| TMDB | Provider account and adapter telemetry | Request budget, throttling and cache expiry. Back off before replay. |
| GitHub and Cloudflare | Actions usage, build and Pages dashboards | Minutes, artifacts, build quotas, deployment failures and domain renewal. |
| PostHog and Sentry | Usage, ingestion and release dashboards | Event volume, retention, dropped events, crash trends and source-map coverage. No private content in telemetry. |
| AI and creative services | Tool usage and original batch register | Model access, credits and generation retries. Reuse originals before incurring cost. |

For any future vendor or privacy change reconcile [store inventory](../release/store-privacy-inventory.md), [decision matrix](../release/privacy-decision-matrix.md), [moderation](../release/moderation-runbook.md) and actual consent. A documentation change never submits a declaration.
