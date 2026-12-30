# Maintaining bingd

Baseline for this audit, 2026-12-30 · [pinned source](https://github.com/fourwardhabits/bingd/tree/193ea856ba2e44d64bcd79bee2b2ba7bf40569eb). For a new change, first compare the target commit with [release state](release/production-state.md). Historical guides record past decisions. Check the [root working agreement](../README.md#working-agreement) before touching any shared system.

| I need to… | Start here |
| --- | --- |
| Run the app or check a contribution | [Setup](../README.md#running-it), [agent rules](../README.md#for-implementation-agents), [QA](qa/FOUNDER-QA-CHECKLIST-RC.md) |
| Understand a feature or follow a user journey | [Current product](product/PRD.md#current-behavior), [screens](design/screens.md#current-route-map), [brand](design/bingd-ui-and-brand.md), [architecture](architecture/README.md) |
| Extend an existing system | [Categories](maintenance/categories.md), [awards](maintenance/awards.md), [store screenshots](maintenance/store-screenshots.md) |
| Diagnose an incident | [Symptoms, switches and quotas](ops/maintenance.md), [background jobs](ops/background-jobs.md), [recovery](ops/disaster-recovery.md) |
| Prepare a change or undo an update | [OTA](release/cloud-ota.md), [rollback](release/safe-update-runbook.md), [native release](release/next-binary-checklist.md), [store access](release/store-review-access.md) |
| Audit decisions or documentation ownership | [Decision log](product/decision-log.md), [inventory](maintenance/inventory.md), [open questions](product/open-questions.md) |

## Authority

For intent, follow the latest explicit owner decision, then the decision log, PRD, architecture and design, then reference material. Escalate unresolved Required constraints. For actual behavior, trace the versioned code, schema and tests. For delivery, use the dated release evidence for that lane. A decision, a Git merge, a delivered update and a phone observation each establish different facts. Record a contradiction and its owner instead of silently treating proposed behavior as shipped.

## Environments and terms

[Profiles](../eas.json), [backend routing](../config/backends.cjs) and [native identities](../app.config.ts) take precedence for a specific build. Refer to the symbolic project mapping in the configuration. Historical project names predate the promotion of the original project to production. Never choose a database by an old nickname.

| Profile and channel | EAS environment · backend | Variant · app name · identifier | Icon and operator |
| --- | --- | --- | --- |
| development | development · staging | development · bingd dev · `app.bingd.dev` | Preview fallback. Developer for local use. |
| preview | preview · staging | preview · bingd preview · `app.bingd.preview` | Honey preview cream with maroon mark. Authorized preview operator. |
| beta | production · **production** | production · bingd · `app.bingd` | Production variant, legacy fallback unless Honey enabled. Founder controls distribution. |
| production | production · **production** | production · bingd · `app.bingd` | Honey maroon with cream mark. Founder controls release. |

A **lane** groups build and delivery rules. A **variant** selects native identity. A **channel** on the installed binary resolves to an update branch. The **runtime** is the compatibility boundary for an over-the-air (OTA) bundle. A **build** includes native code. Staging is a backend, preview is the usual client for it. The Honey flag selects the refreshed interface. An award track is a family, a tier is a level and an unlock is an earned record. A discovery category is a rule, a shelf its returned titles. Group Picks means Find for a Group.

## Evidence

The owner keeps `bingd-Maintenance-Evidence-2026-12-30.zip` in the private ChatGPT Library. Request a scoped, sanitized extract from the owner by EV ID. The register lists each source name, retrieval path, date, custodian and SHA-256. Obtain the authorized original by its exact filename, verify its digest before use and record any new edition separately. This repository is public. Keep original capture files and user-level data private. Do not publish private links or credentials.

- **Verified** means an inspected primary file, receipt or reproducible check. **Reported** means an attributed statement without the primary run. **Reconstructed** identifies an inference or new replacement procedure with its basis. **Unknown** records what was searched without success. **Not exposed** requires evidence that the tool did not show that field.
- **D** means deterministic. Pin the inputs and script revision, rerun offline and compare SHA-256. **R** means rendering. Pin the renderer, fonts and platform libraries. Default to zero changed pixels for unchanged material, accounting separately for metadata. Require explicit human review of differences. **G** means generation or editorial assistance. Use a human rubric and record rejected outputs. Do not promise identical bytes.
- For each batch preserve inputs, template or exact instructions and corrections, model as shown, effort label, settings, tool versions, human edits, rejects, approval and output hashes. Mark redactions and use ISO 8601 with an offset for actual timestamps. Timing, token and cost counters are optional. If a model is retired, compare a replacement on three accepted examples. Require all three to pass the guide rubric and human review. Give the substitute its own batch ID.

## Maintenance checklist

At each release the release operator reconciles evidence, channel mapping, compatibility, exceptions and rollback. The feature maintainer updates the PRD, route table, affected contracts, tests and analytics for changed behavior. The design owner records approved visual changes and source lineage. The operations owner reviews dependencies, expiry and alert paths monthly and after incidents. Record disposition in the inventory. In the release record list each guide changed or confirmed unchanged, the reason, reviewing role, check time with offset, evidence and unresolved follow-up. Preserve evidence rather than overwriting dated records.

Before requesting review, verify relative links, reconcile non-layout routes with `git ls-files 'app/*.tsx'`, check `git diff --check` and inspect every changed path and added line for sensitive data. For a docs-only change leave manifests, workflows, scripts, runtime inputs, website, app and images untouched. Obtain explicit merge approval. Owner inspection comes before store submission and publication is a separate action.
