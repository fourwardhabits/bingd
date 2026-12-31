# Maintenance inventory

Baseline 2026-12-30 · `193ea856ba2e44d64bcd79bee2b2ba7bf40569eb` plus this documentation change. Each section names a responsible role, when to review and where to verify current behavior. The register tracks paths and treatment. Inclusion does not certify the contents of a historical file.

Use `git ls-files` from the root. Include every `.md`, `.mdx` and `.mdc` file, all paths below `docs/` (including security and GTM), `.agents/`, `.cursor/`, `.eas/workflows/`, `.github/workflows/`, `scripts/`, `config/`, `02 Screenshots/`, `00 Brand SVGs/`, `store-assets/` and `emails/`. Add `.env.example`, `app.config.ts`, `eas.json`, `package.json`, `supabase/config.toml`, `web/shots.mjs` and `skills-lock.json` where tracked. Deduplicate by complete path. Runtime files outside this scope are traced from the [route map](../design/screens.md#current-route-map), feature guides and migration ledger.

**Add** and **Update** identify this change. **Retain** keeps a specialist reference within its stated scope. Check current guidance first. **Freeze** keeps a past plan, draft or receipt for its original date. **Source** identifies operative code, comments, configuration or assets. Inspect the pinned headers and actual implementation together before acting. **Hold** means no reuse pending private review. Do not copy identifiers or raw captures into another record.

Unique paths **612** · Add 6 · Freeze 143 · Hold 9 · Retain 63 · Source 358 · Update 33.

## Guides (6)

Maintainer · each feature, evidence batch or handoff · [start here](../README.md)

| Repository path | Treatment |
| --- | --- |
| `README.md` | Update |
| `docs/README.md` | Add |
| `docs/maintenance/awards.md` | Add |
| `docs/maintenance/categories.md` | Add |
| `docs/maintenance/inventory.md` | Add |
| `docs/maintenance/store-screenshots.md` | Add |

## Product (38)

Product owner · changed behavior, metric or audience · [PRD](../product/PRD.md#current-behavior)

| Repository path | Treatment |
| --- | --- |
| `docs/feed/activity-sessions.md` | Retain |
| `docs/feed/consolidation-candidates.sql` | Source |
| `docs/feed/expanded-grouping.md` | Retain |
| `docs/feed/session-consolidation-candidates.sql` | Source |
| `docs/feed/session-split-candidates.sql` | Source |
| `docs/feed/session-split.md` | Retain |
| `docs/plans/follow-activity-engagement-requirements.md` | Freeze |
| `docs/plans/follow-activity-engagement.md` | Freeze |
| `docs/product/PRD.md` | Update |
| `docs/product/analytics.md` | Update |
| `docs/product/backlog.md` | Retain |
| `docs/product/change-log-v0.6.md` | Freeze |
| `docs/product/combined-qa-watch-history-and-lists.md` | Retain |
| `docs/product/decision-log.md` | Update |
| `docs/product/deferred-roadmap.md` | Update |
| `docs/product/delta-qa-2026-09-21-final.md` | Freeze |
| `docs/product/delta-qa-2026-09-21-signoff.md` | Freeze |
| `docs/product/delta-qa-2026-09-21.md` | Freeze |
| `docs/product/device-acceptance.md` | Retain |
| `docs/product/founder-roadmap.md` | Freeze |
| `docs/product/founder-todo.md` | Freeze |
| `docs/product/growth-instrumentation.md` | Retain |
| `docs/product/imdb-import.md` | Retain |
| `docs/product/letterboxd-import.md` | Retain |
| `docs/product/letterboxd-lists-import.md` | Retain |
| `docs/product/lists-prd.md` | Retain |
| `docs/product/notifications.md` | Update |
| `docs/product/onboarding-observability.md` | Retain |
| `docs/product/open-questions.md` | Update |
| `docs/product/proactive-notifications.md` | Update |
| `docs/product/proactive-pilot-2026-11-22.md` | Freeze |
| `docs/product/qa-follow-ups-2026-09-20.md` | Freeze |
| `docs/product/recommendation-note-and-watch-next.md` | Retain |
| `docs/product/recommendations.md` | Update |
| `docs/product/refine-rankings-t5.md` | Retain |
| `docs/product/release-awareness.md` | Retain |
| `docs/product/watch-history-and-ranking-calibration.md` | Retain |
| `docs/product/watch-history-manual-qa.md` | Retain |

## Engineering (29)

Feature maintainer · changed data, interface or failure path · [architecture](../architecture/README.md)

| Repository path | Treatment |
| --- | --- |
| `docs/architecture/README.md` | Update |
| `docs/architecture/api.md` | Update |
| `docs/architecture/auth.md` | Retain |
| `docs/architecture/client.md` | Update |
| `docs/architecture/collection-rerank.md` | Retain |
| `docs/architecture/data-model.md` | Update |
| `docs/architecture/diagrams.md` | Update |
| `docs/architecture/offline-sync.md` | Retain |
| `docs/architecture/push.md` | Update |
| `docs/architecture/ranking.md` | Retain |
| `docs/architecture/recommendation-benchmark-synthetic-2026-11-17.md` | Freeze |
| `docs/architecture/recommendations-v2-evaluation-results-2026-11-10.md` | Freeze |
| `docs/architecture/recommendations-v2-evaluation-results-2026-11-11.md` | Freeze |
| `docs/architecture/recommendations-v2-evaluation-results-2026-11-13.md` | Freeze |
| `docs/architecture/recommendations-v2-evaluation-results-2026-11-13b.md` | Freeze |
| `docs/architecture/recommendations-v2-evaluation.md` | Retain |
| `docs/architecture/recommendations-v2-reconcile-2026-11-13.md` | Freeze |
| `docs/architecture/recommendations-v2-scale-benchmark.md` | Retain |
| `docs/architecture/recommendations-v2.md` | Update |
| `docs/architecture/recommendations.md` | Retain |
| `docs/architecture/taste-affinity-v2-gap-analysis.md` | Retain |
| `docs/architecture/web-deployment.md` | Retain |
| `docs/perf/preview-slowdown-2026-11-24.md` | Freeze |
| `docs/reference/README.md` | Retain |
| `docs/reference/tmdb-integration.md` | Retain |
| `supabase/auth-templates/README.md` | Retain |
| `supabase/config.toml` | Source |
| `supabase/functions/README.md` | Retain |
| `supabase/functions/push-sender/README.md` | Retain |

## Design (68)

Design owner · each visual change or campaign · [brand](../design/bingd-ui-and-brand.md) and [store guide](store-screenshots.md)

| Repository path | Treatment |
| --- | --- |
| `00 Brand SVGs/gemini-svg (1) icon.svg` | Source |
| `00 Brand SVGs/gemini-svg (1).svg` | Source |
| `00 Brand SVGs/gemini-svg (10).svg` | Source |
| `00 Brand SVGs/gemini-svg (11).svg` | Source |
| `00 Brand SVGs/gemini-svg (2).svg` | Source |
| `00 Brand SVGs/gemini-svg (3).svg` | Source |
| `00 Brand SVGs/gemini-svg (4).svg` | Source |
| `00 Brand SVGs/gemini-svg (5).svg` | Source |
| `00 Brand SVGs/gemini-svg (6).svg` | Source |
| `00 Brand SVGs/gemini-svg (7).svg` | Source |
| `00 Brand SVGs/gemini-svg (8).svg` | Source |
| `00 Brand SVGs/gemini-svg (9).svg` | Source |
| `00 Brand SVGs/gemini-svg icon.svg` | Source |
| `00 Brand SVGs/gemini-svg.svg` | Source |
| `02 Screenshots/Screenshot_20260814_223158_bingd dev.jpg` | Hold |
| `02 Screenshots/Screenshot_20260814_223202_bingd dev.jpg` | Hold |
| `02 Screenshots/Screenshot_20260814_223212_bingd dev.jpg` | Hold |
| `02 Screenshots/Screenshot_20260814_223332_bingd dev.jpg` | Hold |
| `02 Screenshots/Screenshot_20260814_223342_bingd dev.jpg` | Hold |
| `02 Screenshots/Screenshot_20260814_223353_bingd dev.jpg` | Hold |
| `02 Screenshots/Screenshot_20260814_223407_bingd dev.jpg` | Hold |
| `02 Screenshots/Screenshot_20260814_223435_bingd dev.jpg` | Hold |
| `02 Screenshots/Screenshot_20260814_224036_bingd dev.jpg` | Hold |
| `docs/design/README.md` | Update |
| `docs/design/bingd-ui-and-brand.md` | Update |
| `docs/design/design-system.md` | Update |
| `docs/design/heading-system.md` | Update |
| `docs/design/reference-notes.md` | Retain |
| `docs/design/references/apple-tv-5-shelves.jpg` | Freeze |
| `docs/design/references/apple-tv-95-information.jpg` | Freeze |
| `docs/design/references/apple-wallet-1-cards-on-light.jpg` | Freeze |
| `docs/design/references/apple-wallet-33-numeric-emphasis.jpg` | Freeze |
| `docs/design/references/beli-110-invite-perks.jpg` | Freeze |
| `docs/design/references/beli-20-onboarding-dislikes.jpg` | Freeze |
| `docs/design/references/beli-224-bucket-prompt.jpg` | Freeze |
| `docs/design/references/beli-229-first-rank-celebration.jpg` | Freeze |
| `docs/design/references/beli-252-comparison.jpg` | Freeze |
| `docs/design/references/beli-30-collection-progress.jpg` | Freeze |
| `docs/design/references/beli-370-activity-item.jpg` | Freeze |
| `docs/design/references/beli-374-activity-item-full.jpg` | Freeze |
| `docs/design/references/beli-405-leaderboard.jpg` | Freeze |
| `docs/design/references/beli-446-notification-settings.jpg` | Freeze |
| `docs/design/references/beli-60-list-header.jpg` | Freeze |
| `docs/design/references/beli-66-import-lists.jpg` | Freeze |
| `docs/design/references/letterboxd-21-poster-grid.jpg` | Freeze |
| `docs/design/references/letterboxd-33-log-sheet.jpg` | Freeze |
| `docs/design/references/letterboxd-34-title-detail.jpg` | Freeze |
| `docs/design/references/letterboxd-55-diary.jpg` | Freeze |
| `docs/design/references/luma-84-collective-header.jpg` | Freeze |
| `docs/design/references/open-3-single-question.jpg` | Freeze |
| `docs/design/references/open-45-celebration.jpg` | Freeze |
| `docs/design/screens.md` | Update |
| `docs/design/ui-pass-handoff.md` | Freeze |
| `docs/design/ui-pass-plan.md` | Freeze |
| `docs/gtm/launch-outreach.md` | Freeze |
| `docs/launch/readiness-2026-11-25.md` | Freeze |
| `store-assets/social/README.md` | Retain |
| `store-assets/social/archive/profile-ring-1024.png` | Source |
| `store-assets/social/contact-sheet.png` | Source |
| `store-assets/social/launch-post-1080x1350.png` | Source |
| `store-assets/social/profile-lockup-1024.png` | Source |
| `store-assets/social/profile-lockup.svg` | Source |
| `store-assets/social/profile-mark-1024.png` | Source |
| `store-assets/social/profile-mark.svg` | Source |
| `store-assets/social/render.mjs` | Source |
| `store-assets/social/social-banner-master.png` | Source |
| `store-assets/social/story-master-1080x1920.png` | Source |
| `web/shots.mjs` | Source |

## Operations (32)

Operations owner · monthly, incident, processor or access change · [triage](../ops/maintenance.md)

| Repository path | Treatment |
| --- | --- |
| `docs/ops/background-jobs.md` | Update |
| `docs/ops/disaster-recovery.md` | Retain |
| `docs/ops/feed-latency-2026-11-20.md` | Freeze |
| `docs/ops/letterboxd-match-audit.md` | Retain |
| `docs/ops/maintenance.md` | Add |
| `docs/ops/reliability-2026-11-20.md` | Freeze |
| `docs/release/backup-and-recovery.md` | Freeze |
| `docs/release/moderation-runbook.md` | Retain |
| `docs/release/privacy-decision-matrix.md` | Update |
| `docs/release/production-environment.md` | Freeze |
| `docs/release/public-launch-risk-register.md` | Retain |
| `docs/release/push-operations.md` | Retain |
| `docs/release/store-privacy-inventory.md` | Update |
| `docs/release/store-review-access.md` | Update |
| `docs/security/beta-security-review.md` | Freeze |
| `docs/security/findings-register-2026-11-20.md` | Freeze |
| `docs/security/security-closeout-2026-11-17.md` | Freeze |
| `emails/README.md` | Retain |
| `emails/welcome/automation/README.md` | Retain |
| `emails/welcome/automation/send-welcome.mjs` | Source |
| `emails/welcome/build.mjs` | Source |
| `emails/welcome/copy.json` | Source |
| `emails/welcome/dist/artifact.html` | Source |
| `emails/welcome/dist/manifest.json` | Source |
| `emails/welcome/dist/preview.html` | Source |
| `emails/welcome/dist/welcome-dark.html` | Source |
| `emails/welcome/dist/welcome.html` | Source |
| `emails/welcome/dist/welcome.txt` | Source |
| `emails/welcome/email.test.mjs` | Source |
| `emails/welcome/envelope.mjs` | Source |
| `emails/welcome/send-test.mjs` | Source |
| `emails/welcome/targets.json` | Source |

## Release (123)

Release operator · every candidate, rollback or delivery · [state](../release/production-state.md)

| Repository path | Treatment |
| --- | --- |
| `docs/qa/FOUNDER-QA-CHECKLIST-RC.md` | Update |
| `docs/qa/STAGING-OPS-RC.md` | Freeze |
| `docs/release/activity-sessions/rollback-20261130000900.sql` | Freeze |
| `docs/release/android-preview-acceptance.md` | Freeze |
| `docs/release/b403r/README.md` | Freeze |
| `docs/release/b403r/rollback-20261218000100.sql` | Freeze |
| `docs/release/behavioural-contract.md` | Retain |
| `docs/release/beta-distribution-readiness.md` | Freeze |
| `docs/release/cinematic-feed.md` | Retain |
| `docs/release/claim-push-batch-reconciliation.md` | Retain |
| `docs/release/cloud-ota.md` | Update |
| `docs/release/feed-grouping-production-reconciliation-2026-11-19.md` | Freeze |
| `docs/release/h2-preregistration-takeover.md` | Retain |
| `docs/release/handoff-2026-11-16-overnight.md` | Freeze |
| `docs/release/handoff-2026-11-17-engineering-closeout.md` | Freeze |
| `docs/release/handoff-2026-11-17-feed-closeout.md` | Freeze |
| `docs/release/handoff-2026-11-20-final-qa.md` | Freeze |
| `docs/release/handoff-2026-11-20-morning.md` | Freeze |
| `docs/release/immersive-title-experiment.md` | Retain |
| `docs/release/ios-preview-acceptance.md` | Freeze |
| `docs/release/launch-closeout-2026-11-19.md` | Freeze |
| `docs/release/leaderboard-counting/rollback-20261130001300.sql` | Freeze |
| `docs/release/letterboxd-preview-qa.md` | Retain |
| `docs/release/letterboxd-production-promotion.md` | Retain |
| `docs/release/manifests/preview-2026-11-14-pass4.json` | Freeze |
| `docs/release/manifests/production-2026-11-15-1115.json` | Freeze |
| `docs/release/manifests/production-2026-11-15-polish-a.json` | Freeze |
| `docs/release/manifests/production-2026-11-16-feed-grouping.json` | Freeze |
| `docs/release/manifests/production-2026-11-16-pr308.json` | Freeze |
| `docs/release/manifests/production-2026-11-17-feed-rails.json` | Freeze |
| `docs/release/marquee-cohesion.md` | Retain |
| `docs/release/nav-cohesion.md` | Retain |
| `docs/release/next-binary-checklist.md` | Update |
| `docs/release/ops-health/rollback-20261130000500.sql` | Freeze |
| `docs/release/parity-audit-2026-11-15.md` | Freeze |
| `docs/release/person-page.md` | Retain |
| `docs/release/person-page/01-pitt-top-popular.jpg` | Freeze |
| `docs/release/person-page/02-pitt-biography-open-shortened.jpg` | Freeze |
| `docs/release/person-page/03-pitt-sort-menu.jpg` | Freeze |
| `docs/release/person-page/04-pitt-movies-newest-coverage-note.jpg` | Freeze |
| `docs/release/person-page/05-pitt-movies-oldest.jpg` | Freeze |
| `docs/release/person-page/06-pitt-movies-highest-rated.jpg` | Freeze |
| `docs/release/person-page/07-pitt-scrolled-compact-header.jpg` | Freeze |
| `docs/release/person-page/08-pitt-legacy-cache-caveat.jpg` | Freeze |
| `docs/release/person-page/09-cranston-tv-newest.jpg` | Freeze |
| `docs/release/person-page/10-nolan-crew-only.jpg` | Freeze |
| `docs/release/person-page/11-newcomer-limited.jpg` | Freeze |
| `docs/release/post-qa-sprint-2.md` | Freeze |
| `docs/release/pr239-thumbnail-privacy-review.md` | Freeze |
| `docs/release/pr319/execution-2026-11-19.md` | Freeze |
| `docs/release/pr319/rollback-20261129000100.sql` | Freeze |
| `docs/release/pr319/rollback-20261129000200.sql` | Freeze |
| `docs/release/pr319/rollback-20261129000300.sql` | Freeze |
| `docs/release/pr319/runbook-staging-preview-f010b51f.md` | Freeze |
| `docs/release/pr334/rollback-20261130000400.sql` | Freeze |
| `docs/release/preview-2026-11-19-morning-qa.md` | Freeze |
| `docs/release/preview-2026-11-20-drag-fix.md` | Freeze |
| `docs/release/preview-2026-11-20b-final-qa.md` | Freeze |
| `docs/release/preview-2026-11-21-wsc.md` | Freeze |
| `docs/release/preview-2026-11-21b.md` | Freeze |
| `docs/release/preview-combined-candidate.md` | Freeze |
| `docs/release/preview-qa-round-2.md` | Freeze |
| `docs/release/preview-qa-round-3.md` | Freeze |
| `docs/release/proactive-pilot/rollback-20261130001100.sql` | Freeze |
| `docs/release/proactive-pilot/staging-e2e-20261122.sql` | Freeze |
| `docs/release/production-2026-11-20-319-321.md` | Freeze |
| `docs/release/production-2026-11-20-328.md` | Freeze |
| `docs/release/production-2026-11-20-333-334-336.md` | Freeze |
| `docs/release/production-2026-11-20-340-341-342.md` | Freeze |
| `docs/release/production-2026-11-21-347-352.md` | Freeze |
| `docs/release/production-2026-11-21-350.md` | Freeze |
| `docs/release/production-2026-11-21-354.md` | Freeze |
| `docs/release/production-2026-11-22-357.md` | Freeze |
| `docs/release/production-2026-11-22-364-368.md` | Freeze |
| `docs/release/production-2026-11-23-370-373.md` | Freeze |
| `docs/release/production-2026-11-24-376.md` | Freeze |
| `docs/release/production-2026-11-25-ota9.md` | Freeze |
| `docs/release/production-2026-11-25-overnight.md` | Freeze |
| `docs/release/production-2026-12-30-award-goals.md` | Freeze |
| `docs/release/production-2026-12-30-preview-29.md` | Freeze |
| `docs/release/production-acceptance.md` | Update |
| `docs/release/production-bootstrap.md` | Freeze |
| `docs/release/production-state.md` | Update |
| `docs/release/qa-corrections.md` | Retain |
| `docs/release/qa/2026-11-16-consolidation-dryrun-production.json` | Freeze |
| `docs/release/qa/2026-11-16-feed-rails-and-grouping.md` | Freeze |
| `docs/release/qa/2026-11-16-pr308-closure.md` | Freeze |
| `docs/release/qa/2026-11-17-consolidation-apply-production.txt` | Freeze |
| `docs/release/qa/2026-11-17-consolidation-dryrun-full-history.json` | Freeze |
| `docs/release/qa/2026-11-17-consolidation-plan-production.txt` | Freeze |
| `docs/release/qa/2026-11-17-consolidation-precheck-production.txt` | Freeze |
| `docs/release/qa/production-2026-11-17-feed-consolidation.json` | Freeze |
| `docs/release/ranking-grouping-window/rollback-20261130000200.sql` | Freeze |
| `docs/release/recs-dismiss/rollback-20261130001200.sql` | Freeze |
| `docs/release/recs-dismiss/staging-smoke-20261130001200.sql` | Freeze |
| `docs/release/release-lanes.md` | Update |
| `docs/release/release-records-index.md` | Update |
| `docs/release/release-shadow-observation.md` | Retain |
| `docs/release/reviewed-rankings-group/rollback-20261130000800.sql` | Freeze |
| `docs/release/runtime-shuffle.md` | Retain |
| `docs/release/runtime-shuffle/01-sheet-runtime-shortest-first.jpg` | Freeze |
| `docs/release/runtime-shuffle/02-sheet-runtime-longest-first.jpg` | Freeze |
| `docs/release/runtime-shuffle/03-list-runtime-shortest-first.jpg` | Freeze |
| `docs/release/runtime-shuffle/04-grid-runtime-longest-first.jpg` | Freeze |
| `docs/release/runtime-shuffle/05-after-shuffle-sheet-closed-no-toolbar-button.jpg` | Freeze |
| `docs/release/runtime-shuffle/06-sheet-shuffle-selected.jpg` | Freeze |
| `docs/release/runtime-shuffle/07-tv-watchlist-runtime-per-episode.jpg` | Freeze |
| `docs/release/safe-update-runbook.md` | Update |
| `docs/release/security-remediation-2026-11-01.md` | Freeze |
| `docs/release/series-watchlist-preflight.md` | Retain |
| `docs/release/session-split/rollback-20261130001000.sql` | Freeze |
| `docs/release/similar-title/README.md` | Retain |
| `docs/release/similar-title/rollback-20261212000100.sql` | Freeze |
| `docs/release/staging-qa-inventory.md` | Retain |
| `docs/release/stopping-point-cutover.md` | Retain |
| `docs/release/title-cinematic.md` | Retain |
| `docs/release/title-final-refinement.md` | Retain |
| `docs/release/trending-operations.md` | Retain |
| `docs/release/ui-cohesion-pass.md` | Retain |
| `docs/release/vc12-qa-triage.md` | Retain |
| `docs/release/version-bisection.md` | Retain |
| `docs/release/welcome-dispatch/rollback-20261130000300.sql` | Freeze |
| `docs/release/welcome-email-diagnosis-2026-11-17.md` | Freeze |

## Automation (82)

Release engineer · configuration, dependencies, scheduling or runner change · [release gates](../release/cloud-ota.md)

| Repository path | Treatment |
| --- | --- |
| `.eas/workflows/ota-preview.yml` | Source |
| `.eas/workflows/ota-production-check.yml` | Source |
| `.eas/workflows/ota-production.yml` | Source |
| `.eas/workflows/store-build.yml` | Source |
| `.env.example` | Source |
| `.github/workflows/ci.yml` | Source |
| `.github/workflows/db-races.yml` | Source |
| `.github/workflows/release-gate.yml` | Source |
| `.github/workflows/trending-refresh.yml` | Source |
| `.github/workflows/welcome-email.yml` | Source |
| `app.config.ts` | Source |
| `assets/brand/e1/README.md` | Source |
| `config/auth-templates.test.mjs` | Source |
| `config/backends.cjs` | Source |
| `config/backends.test.mjs` | Source |
| `config/e1-native.test.mjs` | Source |
| `config/edge-functions.test.mjs` | Source |
| `config/live-runtimes.json` | Source |
| `config/ota-workflows.test.mjs` | Source |
| `config/production-lane.cjs` | Source |
| `config/production-lane.test.mjs` | Source |
| `config/production-migrations.json` | Source |
| `config/production-migrations.test.mjs` | Source |
| `config/push.cjs` | Source |
| `config/push.test.mjs` | Source |
| `config/release-manifest.test.mjs` | Source |
| `config/runtimes-2026-11.json` | Source |
| `config/variants.test.mjs` | Source |
| `config/with-launch-bars.cjs` | Source |
| `config/with-optimized-r8.cjs` | Source |
| `config/workflows.test.mjs` | Source |
| `eas.json` | Source |
| `eval/predicted-score/README.md` | Source |
| `eval/rec-benchmark/README.md` | Source |
| `eval/rec-v2-replay/README.md` | Source |
| `package.json` | Source |
| `scripts/auth-config-contract.mjs` | Source |
| `scripts/awards/build-badges.mjs` | Source |
| `scripts/awards/contact-sheet.mjs` | Source |
| `scripts/awards/genre-ladder-report.mjs` | Source |
| `scripts/awards/genre-ladder-report.test.mjs` | Source |
| `scripts/backfill-invite-activation.mjs` | Source |
| `scripts/bootstrap-production.mjs` | Source |
| `scripts/check-auth-config.mjs` | Source |
| `scripts/check-curated-catalogue.mjs` | Source |
| `scripts/check-oauth-redirects.mjs` | Source |
| `scripts/migration-generators/extract.mjs` | Source |
| `scripts/migration-generators/imdb-import.mjs` | Source |
| `scripts/migration-generators/imdb-shared-id-gate.mjs` | Source |
| `scripts/migration-generators/imdb-verified-id.mjs` | Source |
| `scripts/ops/apply-staging-migrations.mjs` | Source |
| `scripts/ops/auth-identity-audit.mjs` | Source |
| `scripts/ops/split-sql.mjs` | Source |
| `scripts/ops/verify-splitter.mjs` | Source |
| `scripts/ops/watch-history-cutover.mjs` | Source |
| `scripts/ops/watch-history-diff.mjs` | Source |
| `scripts/ota-gate.mjs` | Source |
| `scripts/ota-log-scan.mjs` | Source |
| `scripts/production-migrations.mjs` | Source |
| `scripts/qa-fixtures/comments/README.md` | Source |
| `scripts/qa-fixtures/comments/comments-fixtures.sql` | Source |
| `scripts/qa-fixtures/comments/comments-smoke.sql` | Source |
| `scripts/qa-fixtures/social/.gitignore` | Source |
| `scripts/qa-fixtures/social/README.md` | Source |
| `scripts/qa-fixtures/social/client.mjs` | Source |
| `scripts/qa-fixtures/social/fake-backend.mjs` | Source |
| `scripts/qa-fixtures/social/fixture.mjs` | Source |
| `scripts/qa-fixtures/social/fixture.test.mjs` | Source |
| `scripts/qa-fixtures/social/guard.mjs` | Source |
| `scripts/qa-fixtures/social/mutation-log.mjs` | Source |
| `scripts/qa-fixtures/social/plan.mjs` | Source |
| `scripts/rec-eval/collaborative.mjs` | Source |
| `scripts/rec-eval/scale-bench.mjs` | Source |
| `scripts/rec-eval/similar-eval.mjs` | Source |
| `scripts/rec-eval/similar-eval.test.mjs` | Source |
| `scripts/recommendation-report.mjs` | Source |
| `scripts/release-manifest.mjs` | Source |
| `scripts/release.mjs` | Source |
| `scripts/sim/rerank.mjs` | Source |
| `scripts/telemetry-smoke.mjs` | Source |
| `skills-lock.json` | Source |
| `src/features/import/__fixtures__/README.md` | Source |

## Tooling (234)

Repository maintainer · tooling upgrade or instructions change · [working agreement](../../README.md#working-agreement)

| Repository path | Treatment |
| --- | --- |
| `.agents/skills/argent-react-native-profiler/SKILL.md` | Source |
| `.agents/skills/argent-react-native-profiler/references/diagnostic-tools.md` | Source |
| `.agents/skills/expo-data-fetching/SKILL.md` | Source |
| `.agents/skills/expo-data-fetching/agents/openai.yaml` | Source |
| `.agents/skills/expo-data-fetching/references/expo-router-loaders.md` | Source |
| `.agents/skills/expo-data-fetching/references/offline-and-cancellation.md` | Source |
| `.agents/skills/expo-design-system/SKILL.md` | Source |
| `.agents/skills/expo-design-system/agents/openai.yaml` | Source |
| `.agents/skills/expo-design-system/references/audit.md` | Source |
| `.agents/skills/expo-dev-client/SKILL.md` | Source |
| `.agents/skills/expo-dev-client/agents/openai.yaml` | Source |
| `.agents/skills/expo-native-ui/SKILL.md` | Source |
| `.agents/skills/expo-native-ui/agents/openai.yaml` | Source |
| `.agents/skills/expo-native-ui/references/animations.md` | Source |
| `.agents/skills/expo-native-ui/references/controls.md` | Source |
| `.agents/skills/expo-native-ui/references/gradients.md` | Source |
| `.agents/skills/expo-native-ui/references/icons.md` | Source |
| `.agents/skills/expo-native-ui/references/media.md` | Source |
| `.agents/skills/expo-native-ui/references/storage.md` | Source |
| `.agents/skills/expo-native-ui/references/visual-effects.md` | Source |
| `.agents/skills/expo-native-ui/references/webgpu-three.md` | Source |
| `.agents/skills/expo-router/SKILL.md` | Source |
| `.agents/skills/expo-router/agents/openai.yaml` | Source |
| `.agents/skills/expo-router/references/form-sheet.md` | Source |
| `.agents/skills/expo-router/references/route-structure.md` | Source |
| `.agents/skills/expo-router/references/search.md` | Source |
| `.agents/skills/expo-router/references/tabs.md` | Source |
| `.agents/skills/expo-router/references/toolbar-and-headers.md` | Source |
| `.agents/skills/expo-router/references/zoom-transitions.md` | Source |
| `.agents/skills/humanizer/.claude-plugin/marketplace.json` | Source |
| `.agents/skills/humanizer/.claude-plugin/plugin.json` | Source |
| `.agents/skills/humanizer/.github/workflows/validate.yml` | Source |
| `.agents/skills/humanizer/AGENTS.md` | Source |
| `.agents/skills/humanizer/LICENSE` | Source |
| `.agents/skills/humanizer/README.md` | Source |
| `.agents/skills/humanizer/SKILL.md` | Source |
| `.agents/skills/humanizer/agents/openai.yaml` | Source |
| `.agents/skills/humanizer/scripts/validate-package.py` | Source |
| `.agents/skills/vercel-react-native-skills/AGENTS.md` | Source |
| `.agents/skills/vercel-react-native-skills/README.md` | Source |
| `.agents/skills/vercel-react-native-skills/SKILL.md` | Source |
| `.agents/skills/vercel-react-native-skills/metadata.json` | Source |
| `.agents/skills/vercel-react-native-skills/rules/_sections.md` | Source |
| `.agents/skills/vercel-react-native-skills/rules/_template.md` | Source |
| `.agents/skills/vercel-react-native-skills/rules/animation-derived-value.md` | Source |
| `.agents/skills/vercel-react-native-skills/rules/animation-gesture-detector-press.md` | Source |
| `.agents/skills/vercel-react-native-skills/rules/animation-gpu-properties.md` | Source |
| `.agents/skills/vercel-react-native-skills/rules/design-system-compound-components.md` | Source |
| `.agents/skills/vercel-react-native-skills/rules/fonts-config-plugin.md` | Source |
| `.agents/skills/vercel-react-native-skills/rules/imports-design-system-folder.md` | Source |
| `.agents/skills/vercel-react-native-skills/rules/js-hoist-intl.md` | Source |
| `.agents/skills/vercel-react-native-skills/rules/list-performance-callbacks.md` | Source |
| `.agents/skills/vercel-react-native-skills/rules/list-performance-function-references.md` | Source |
| `.agents/skills/vercel-react-native-skills/rules/list-performance-images.md` | Source |
| `.agents/skills/vercel-react-native-skills/rules/list-performance-inline-objects.md` | Source |
| `.agents/skills/vercel-react-native-skills/rules/list-performance-item-expensive.md` | Source |
| `.agents/skills/vercel-react-native-skills/rules/list-performance-item-memo.md` | Source |
| `.agents/skills/vercel-react-native-skills/rules/list-performance-item-types.md` | Source |
| `.agents/skills/vercel-react-native-skills/rules/list-performance-virtualize.md` | Source |
| `.agents/skills/vercel-react-native-skills/rules/monorepo-native-deps-in-app.md` | Source |
| `.agents/skills/vercel-react-native-skills/rules/monorepo-single-dependency-versions.md` | Source |
| `.agents/skills/vercel-react-native-skills/rules/navigation-native-navigators.md` | Source |
| `.agents/skills/vercel-react-native-skills/rules/react-compiler-destructure-functions.md` | Source |
| `.agents/skills/vercel-react-native-skills/rules/react-compiler-reanimated-shared-values.md` | Source |
| `.agents/skills/vercel-react-native-skills/rules/react-state-dispatcher.md` | Source |
| `.agents/skills/vercel-react-native-skills/rules/react-state-fallback.md` | Source |
| `.agents/skills/vercel-react-native-skills/rules/react-state-minimize.md` | Source |
| `.agents/skills/vercel-react-native-skills/rules/rendering-no-falsy-and.md` | Source |
| `.agents/skills/vercel-react-native-skills/rules/rendering-text-in-text-component.md` | Source |
| `.agents/skills/vercel-react-native-skills/rules/scroll-position-no-state.md` | Source |
| `.agents/skills/vercel-react-native-skills/rules/state-ground-truth.md` | Source |
| `.agents/skills/vercel-react-native-skills/rules/ui-expo-image.md` | Source |
| `.agents/skills/vercel-react-native-skills/rules/ui-image-gallery.md` | Source |
| `.agents/skills/vercel-react-native-skills/rules/ui-measure-views.md` | Source |
| `.agents/skills/vercel-react-native-skills/rules/ui-menus.md` | Source |
| `.agents/skills/vercel-react-native-skills/rules/ui-native-modals.md` | Source |
| `.agents/skills/vercel-react-native-skills/rules/ui-pressable.md` | Source |
| `.agents/skills/vercel-react-native-skills/rules/ui-safe-area-scroll.md` | Source |
| `.agents/skills/vercel-react-native-skills/rules/ui-scrollview-content-inset.md` | Source |
| `.agents/skills/vercel-react-native-skills/rules/ui-styling.md` | Source |
| `.cursor/agents/impeccable-asset-producer.md` | Source |
| `.cursor/agents/impeccable-documenter.md` | Source |
| `.cursor/agents/impeccable-finish-reviewer.md` | Source |
| `.cursor/agents/impeccable-manual-edit-applier.md` | Source |
| `.cursor/hooks.json` | Source |
| `.cursor/mcp.json` | Source |
| `.cursor/skills/impeccable/SKILL.md` | Source |
| `.cursor/skills/impeccable/reference/adapt.md` | Source |
| `.cursor/skills/impeccable/reference/adapt.native.md` | Source |
| `.cursor/skills/impeccable/reference/android.md` | Source |
| `.cursor/skills/impeccable/reference/animate.md` | Source |
| `.cursor/skills/impeccable/reference/audit.md` | Source |
| `.cursor/skills/impeccable/reference/audit.native.md` | Source |
| `.cursor/skills/impeccable/reference/bolder.md` | Source |
| `.cursor/skills/impeccable/reference/clarify.md` | Source |
| `.cursor/skills/impeccable/reference/colorize.md` | Source |
| `.cursor/skills/impeccable/reference/craft-floor.md` | Source |
| `.cursor/skills/impeccable/reference/craft.md` | Source |
| `.cursor/skills/impeccable/reference/critique.md` | Source |
| `.cursor/skills/impeccable/reference/degraded/asset-producer.md` | Source |
| `.cursor/skills/impeccable/reference/degraded/documenter.md` | Source |
| `.cursor/skills/impeccable/reference/degraded/finish-reviewer.md` | Source |
| `.cursor/skills/impeccable/reference/degraded/manual-edit-applier.md` | Source |
| `.cursor/skills/impeccable/reference/delight.md` | Source |
| `.cursor/skills/impeccable/reference/distill.md` | Source |
| `.cursor/skills/impeccable/reference/doctor.md` | Source |
| `.cursor/skills/impeccable/reference/document.md` | Source |
| `.cursor/skills/impeccable/reference/extract.md` | Source |
| `.cursor/skills/impeccable/reference/harden.md` | Source |
| `.cursor/skills/impeccable/reference/hooks.md` | Source |
| `.cursor/skills/impeccable/reference/init.md` | Source |
| `.cursor/skills/impeccable/reference/ios.md` | Source |
| `.cursor/skills/impeccable/reference/layout.md` | Source |
| `.cursor/skills/impeccable/reference/live-setup.md` | Source |
| `.cursor/skills/impeccable/reference/live.md` | Source |
| `.cursor/skills/impeccable/reference/new-work.md` | Source |
| `.cursor/skills/impeccable/reference/onboard.md` | Source |
| `.cursor/skills/impeccable/reference/operate.md` | Source |
| `.cursor/skills/impeccable/reference/optimize.md` | Source |
| `.cursor/skills/impeccable/reference/overdrive.md` | Source |
| `.cursor/skills/impeccable/reference/polish.md` | Source |
| `.cursor/skills/impeccable/reference/quieter.md` | Source |
| `.cursor/skills/impeccable/reference/routing.md` | Source |
| `.cursor/skills/impeccable/reference/shape.md` | Source |
| `.cursor/skills/impeccable/reference/typeset.md` | Source |
| `.cursor/skills/impeccable/reference/visualize.md` | Source |
| `.cursor/skills/impeccable/scripts/command-metadata.json` | Source |
| `.cursor/skills/impeccable/scripts/concept-seed.mjs` | Source |
| `.cursor/skills/impeccable/scripts/context-signals.mjs` | Source |
| `.cursor/skills/impeccable/scripts/context.mjs` | Source |
| `.cursor/skills/impeccable/scripts/critique-storage.mjs` | Source |
| `.cursor/skills/impeccable/scripts/detect-csp.mjs` | Source |
| `.cursor/skills/impeccable/scripts/detect.mjs` | Source |
| `.cursor/skills/impeccable/scripts/detector/browser/injected/index.mjs` | Source |
| `.cursor/skills/impeccable/scripts/detector/cli/main.mjs` | Source |
| `.cursor/skills/impeccable/scripts/detector/design-system.mjs` | Source |
| `.cursor/skills/impeccable/scripts/detector/detect-antipatterns-browser.js` | Source |
| `.cursor/skills/impeccable/scripts/detector/detect-antipatterns.mjs` | Source |
| `.cursor/skills/impeccable/scripts/detector/engines/browser/detect-url.mjs` | Source |
| `.cursor/skills/impeccable/scripts/detector/engines/regex/detect-text.mjs` | Source |
| `.cursor/skills/impeccable/scripts/detector/engines/static-html/css-cascade.mjs` | Source |
| `.cursor/skills/impeccable/scripts/detector/engines/static-html/detect-html.mjs` | Source |
| `.cursor/skills/impeccable/scripts/detector/engines/visual/screenshot-contrast.mjs` | Source |
| `.cursor/skills/impeccable/scripts/detector/findings.mjs` | Source |
| `.cursor/skills/impeccable/scripts/detector/node/file-system.mjs` | Source |
| `.cursor/skills/impeccable/scripts/detector/profile/profiler.mjs` | Source |
| `.cursor/skills/impeccable/scripts/detector/registry/antipatterns.mjs` | Source |
| `.cursor/skills/impeccable/scripts/detector/rules/checks.mjs` | Source |
| `.cursor/skills/impeccable/scripts/detector/shared/color.mjs` | Source |
| `.cursor/skills/impeccable/scripts/detector/shared/constants.mjs` | Source |
| `.cursor/skills/impeccable/scripts/detector/shared/fonts.mjs` | Source |
| `.cursor/skills/impeccable/scripts/detector/shared/inline-ignores.mjs` | Source |
| `.cursor/skills/impeccable/scripts/detector/shared/page.mjs` | Source |
| `.cursor/skills/impeccable/scripts/doctor.mjs` | Source |
| `.cursor/skills/impeccable/scripts/embed-prompt.mjs` | Source |
| `.cursor/skills/impeccable/scripts/generate-image.mjs` | Source |
| `.cursor/skills/impeccable/scripts/hook-admin.mjs` | Source |
| `.cursor/skills/impeccable/scripts/hook-before-edit.mjs` | Source |
| `.cursor/skills/impeccable/scripts/hook-lib.mjs` | Source |
| `.cursor/skills/impeccable/scripts/hook.mjs` | Source |
| `.cursor/skills/impeccable/scripts/lib/artifact-schema.mjs` | Source |
| `.cursor/skills/impeccable/scripts/lib/composition-catalog.mjs` | Source |
| `.cursor/skills/impeccable/scripts/lib/concept-catalog.mjs` | Source |
| `.cursor/skills/impeccable/scripts/lib/design-parser.mjs` | Source |
| `.cursor/skills/impeccable/scripts/lib/impeccable-config.mjs` | Source |
| `.cursor/skills/impeccable/scripts/lib/impeccable-paths.mjs` | Source |
| `.cursor/skills/impeccable/scripts/lib/is-generated.mjs` | Source |
| `.cursor/skills/impeccable/scripts/lib/open-system-browser.mjs` | Source |
| `.cursor/skills/impeccable/scripts/lib/provider.mjs` | Source |
| `.cursor/skills/impeccable/scripts/lib/roll-selection.mjs` | Source |
| `.cursor/skills/impeccable/scripts/lib/staleness-deep.mjs` | Source |
| `.cursor/skills/impeccable/scripts/lib/staleness-notice.mjs` | Source |
| `.cursor/skills/impeccable/scripts/lib/staleness.mjs` | Source |
| `.cursor/skills/impeccable/scripts/lib/surface-briefs.mjs` | Source |
| `.cursor/skills/impeccable/scripts/lib/target-args.mjs` | Source |
| `.cursor/skills/impeccable/scripts/lib/target-slug.mjs` | Source |
| `.cursor/skills/impeccable/scripts/lib/template-extensions.mjs` | Source |
| `.cursor/skills/impeccable/scripts/live-accept.mjs` | Source |
| `.cursor/skills/impeccable/scripts/live-browser-dom.js` | Source |
| `.cursor/skills/impeccable/scripts/live-browser-session.js` | Source |
| `.cursor/skills/impeccable/scripts/live-browser.js` | Source |
| `.cursor/skills/impeccable/scripts/live-commit-manual-edits.mjs` | Source |
| `.cursor/skills/impeccable/scripts/live-complete.mjs` | Source |
| `.cursor/skills/impeccable/scripts/live-copy-edit-agent.mjs` | Source |
| `.cursor/skills/impeccable/scripts/live-discard-manual-edits.mjs` | Source |
| `.cursor/skills/impeccable/scripts/live-inject.mjs` | Source |
| `.cursor/skills/impeccable/scripts/live-insert.mjs` | Source |
| `.cursor/skills/impeccable/scripts/live-manual-edit-evidence.mjs` | Source |
| `.cursor/skills/impeccable/scripts/live-poll.mjs` | Source |
| `.cursor/skills/impeccable/scripts/live-resume.mjs` | Source |
| `.cursor/skills/impeccable/scripts/live-server.mjs` | Source |
| `.cursor/skills/impeccable/scripts/live-status.mjs` | Source |
| `.cursor/skills/impeccable/scripts/live-target.mjs` | Source |
| `.cursor/skills/impeccable/scripts/live-wrap.mjs` | Source |
| `.cursor/skills/impeccable/scripts/live.mjs` | Source |
| `.cursor/skills/impeccable/scripts/live/accept-css.mjs` | Source |
| `.cursor/skills/impeccable/scripts/live/accept-verify.mjs` | Source |
| `.cursor/skills/impeccable/scripts/live/browser-script-parts.mjs` | Source |
| `.cursor/skills/impeccable/scripts/live/completion.mjs` | Source |
| `.cursor/skills/impeccable/scripts/live/event-validation.mjs` | Source |
| `.cursor/skills/impeccable/scripts/live/frameworks/astro.mjs` | Source |
| `.cursor/skills/impeccable/scripts/live/frameworks/detect-utils.mjs` | Source |
| `.cursor/skills/impeccable/scripts/live/frameworks/index.mjs` | Source |
| `.cursor/skills/impeccable/scripts/live/frameworks/journal.mjs` | Source |
| `.cursor/skills/impeccable/scripts/live/frameworks/nextjs.mjs` | Source |
| `.cursor/skills/impeccable/scripts/live/frameworks/nuxt.mjs` | Source |
| `.cursor/skills/impeccable/scripts/live/frameworks/script-src.mjs` | Source |
| `.cursor/skills/impeccable/scripts/live/frameworks/static-html.mjs` | Source |
| `.cursor/skills/impeccable/scripts/live/frameworks/sveltekit.mjs` | Source |
| `.cursor/skills/impeccable/scripts/live/frameworks/tag-strategy.mjs` | Source |
| `.cursor/skills/impeccable/scripts/live/frameworks/tanstack-start.mjs` | Source |
| `.cursor/skills/impeccable/scripts/live/frameworks/vite-generic.mjs` | Source |
| `.cursor/skills/impeccable/scripts/live/generation-preflight.mjs` | Source |
| `.cursor/skills/impeccable/scripts/live/insert-ui.mjs` | Source |
| `.cursor/skills/impeccable/scripts/live/instructions.mjs` | Source |
| `.cursor/skills/impeccable/scripts/live/manual-apply.mjs` | Source |
| `.cursor/skills/impeccable/scripts/live/manual-edit-routes.mjs` | Source |
| `.cursor/skills/impeccable/scripts/live/manual-edits-buffer.mjs` | Source |
| `.cursor/skills/impeccable/scripts/live/poll-lanes.mjs` | Source |
| `.cursor/skills/impeccable/scripts/live/roots.mjs` | Source |
| `.cursor/skills/impeccable/scripts/live/session-store.mjs` | Source |
| `.cursor/skills/impeccable/scripts/live/source-lock.mjs` | Source |
| `.cursor/skills/impeccable/scripts/live/source-search.mjs` | Source |
| `.cursor/skills/impeccable/scripts/live/svelte-ast.mjs` | Source |
| `.cursor/skills/impeccable/scripts/live/svelte-component.mjs` | Source |
| `.cursor/skills/impeccable/scripts/live/sveltekit-adapter.mjs` | Source |
| `.cursor/skills/impeccable/scripts/live/tanstack-adapter.mjs` | Source |
| `.cursor/skills/impeccable/scripts/live/ui-surfaces.mjs` | Source |
| `.cursor/skills/impeccable/scripts/live/vocabulary.mjs` | Source |
| `.cursor/skills/impeccable/scripts/modern-screenshot.umd.js` | Source |
| `.cursor/skills/impeccable/scripts/palette.mjs` | Source |
| `.cursor/skills/impeccable/scripts/pin.mjs` | Source |
| `.cursor/skills/impeccable/scripts/serve-question.mjs` | Source |
| `.cursor/skills/impeccable/scripts/surface-brief.mjs` | Source |
