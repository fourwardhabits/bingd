# Production state

**Snapshot as of 2026-12-30.** Release operator updates this page at each delivery. [Previous snapshot and operating history](https://github.com/fourwardhabits/bingd/blob/f71b42cdc08384c0d636d35437403b896a333bcc/docs/release/production-state.md) · [Records](release-records-index.md) · [Environment map](../README.md#environments-and-terms).

## Mobile delivery

The December 30 handoff reports both stores on 1.2.0 (18), with subsequent iOS and Android OTA deliveries to preview and production. The production delivery was reported at 2026-12-30T12:13:00-05:00 (minute precision). This audit verified source and release records offline. It did not re-query stores or Expo, or verify uptake on a phone. Do not republish on this basis.

| Target | Signed binary · recorded source | Last reported OTA source |
| --- | --- | --- |
| Production iOS and Android | 1.2.0 (18) · `7d245829bee1284eb3b76b61e3c8426152cfcfad` | `2cd5483938bfe371edd9b2a75c3e0e5f1c72b1db` |
| Preview on staging | iOS 1.1.0 (10), Android 1.1.0 (17) | `a6fc07cd4fee6c42cc648b8a6a2d736ac7d771c3` |

Use [live-runtimes.json](../../config/live-runtimes.json) for the four exact build IDs and runtime hashes. These are compatibility targets. For a fresh verification record the platform update ID, group, lane, commit, time, backend and installed runtime from the delivery receipt. The original group IDs are absent from this snapshot. A previous OTA from another runtime cannot fill that gap.

**Verified Git relationship.** [PR 406](https://github.com/fourwardhabits/bingd/pull/406) merged as `193ea856ba2e44d64bcd79bee2b2ba7bf40569eb`. Its second parent is the production OTA source. Both have tree `46a534dbfdec5dd45e0874f0550066e4d8e9c003`. The preview source branched at `5ffa464850f461679c2fb5cd38c1478142c88e7c`. The two OTA revisions differ only in `eas.json`, production migration inventory, award migration, its record and the physical QA test. The app sources agree. Their build inputs differ. Check with `git merge-base`, `git diff --name-only` and `git rev-parse HEAD^{tree}` at the pinned revision. No additional app change identified on that main tree.

## Database and sender

- [Pre-release upgrade](production-2026-12-30-preview-29.md) records 217 → 227 versions, including the separate watchlist conversation rule. [Award recalibration](production-2026-12-30-award-goals.md) records 228 production versions as of 2026-12-30T16:44:27Z. Cross-check [the ledger](../../config/production-migrations.json).
- **Known exception.** Production `20261230164417` and reported staging `20261230160218` identify the same award change. The dated release record confirms SQL equivalence. This pass had only the production file. Do not replay or renumber it to make identifiers match. Compare stored bodies and record digests before any proposed reconciliation. Staging retains its separate reminder-consent safeguard.
- The release record confirms matching award notification copy. The handoff reports push sender production v8 and staging v13. Version numbers are per project. Reconfirm behavior and deployed source before another change. No current flag values inferred from migration defaults.

## Scope of the latest changes

The store build includes the Honey redesign, awards, discovery, review and profile work and watchlist conversation routing. The subsequent compatible updates improve shelf resilience, rotate highlighted picks, limit Group Picks scores to the viewer’s own rankings, and adjust notification alignment, review controls and streak display. Goal changes span SQL, messaging and client code. See [product contracts](../product/PRD.md#current-behavior).

## What needs fresh readback

The [last flag table](https://github.com/fourwardhabits/bingd/blob/193ea856ba2e44d64bcd79bee2b2ba7bf40569eb/docs/release/production-state.md#feature-flags-production) records November observations only. Treat all values as unknown until verified for the target lane.

| Area | Evidence to obtain in a separately authorized check |
| --- | --- |
| Ranking, goals and feeds | Backlog, refine, event counting, grouping and score thresholds. Confirm behavior against the current client. |
| Recommendations | Effective engine, rollout fraction and override status. Omit identifiers. Verify presentation separately from eligibility. |
| Messaging | Welcome, release, social and proactive schedules and effective switches. Check for real consumers before relying on a flag. Use [controls](../ops/maintenance.md#schedules-and-controls). |

Build each preview from current main plus the intended change, targeting staging. Preserve the installed preview runtime boundary. At handoff note any remaining preview-only differences, the date of each check, responsible role and the next rollback target. Preserve full release receipts separately and update this snapshot, including flags and changed behavior, at the next delivery.

## Next release

Capture fresh evidence before choosing a rollback target. Verify [acceptance](production-acceptance.md) and [both runtime lanes](cloud-ota.md). Separate database, sender, native and OTA approvals. Prepare store fields in draft, preserve manual release and managed publishing, and stop for owner inspection before submission. Approval alone does not mean availability. Record first public availability separately.
