# Production state

## Quick Add release on December 31, 2026

[Production](https://expo.dev/accounts/fourward/projects/bingd/branches/production) runs [`9f9bc29a`](https://github.com/fourwardhabits/bingd/commit/9f9bc29a2ba89b81cdd0ae6d03273ce8f361e9c4) on the two runtimes below. [PR #412](https://github.com/fourwardhabits/bingd/pull/412) merged as `e313d179` with identical files. The [release gate](https://github.com/fourwardhabits/bingd/actions/runs/52912798628) and [production workflow](https://expo.dev/accounts/fourward/projects/bingd/workflows/01a2cac8-0d72-7d82-b810-e995a6ba6ab8) passed.

| Platform | Target build | Runtime | Update | Previous group |
|---|---|---|---|---|
| iOS | 1.2.0 (18) | `7a1da5b9d20fc1b75a51924dd934fa66220b82ed` | [`01a2cacd-1c79-7d31-a304-50876a2453cd`](https://expo.dev/accounts/fourward/projects/bingd/updates/04413ea3-b264-4cc0-a3c0-0e01fd0d2d13/ios) | [`e14db15c`](https://expo.dev/accounts/fourward/projects/bingd/updates/e14db15c-9c12-4387-bf28-d683d0a221c4) |
| Android | 1.2.0 (18) | `7bd60b4c1ee0744538d9f407d0b4c19aa38f9ce9` | [`01a2cacd-1c79-7719-90dc-c4c1fbac1ebf`](https://expo.dev/accounts/fourward/projects/bingd/updates/c7538e64-22ce-4f6c-ae1a-d66d622666e3/android) | [`6c75d97d`](https://expo.dev/accounts/fourward/projects/bingd/updates/6c75d97d-8cff-4e82-b053-e8e287ffa042) |

Both Expo groups match the released commit and the [recorded runtimes](../../config/live-runtimes.json). This OTA left store listings and binaries unchanged. Staging phone QA covered saving titles and entering ranking from Watched. The last alignment change passed automated tests. Physical device checks on this production update are unconfirmed.

Quick Add saves movies and shows separately as watched and unranked. Users can rank directly from Watched or through Unranked. Dismissing the reminder leaves the queue available. The ranking queue was enabled at release.

Production has 230 migrations through [`20261231053703`](./production-2026-12-31-quick-add.md). If a rollback is authorized, restore the previous update for each platform from `2b3207b1` and retain the database migration.

## Historical snapshot through November 26, 2026

The sections below describe earlier builds and backend readings on their stated dates. Use the table above for the December 31 release.

This exists because the release documentation was all *runbooks* — how a cutover was done
on a particular day — and none of it answered "what is production, today". The 2026-09-25
audit found the newest record was `stopping-point-cutover.md`, two days and four migrations
behind. A runbook ages into history the moment it runs; this does not.

`production-acceptance.md` is how production is proved. `safe-update-runbook.md` is how it
is changed. This is what came out the other side. **Old `release/*`, `integration/*` and
`preview/*` branches are history, not production truth.** This page and `main` are.

What is left to do is one list: [`../product/founder-todo.md`](../product/founder-todo.md).

**Labels used on this page and in the living docs that point here.** **Live in production**:
on `main`, published to the production OTA channel and, where it has a switch, switched on.
**Shipped dark**: on `main` and in production, switch off, so no reader sees it. **Staging or
unreleased**: on staging or a Preview build, or merged without a production release. **Proposed**:
a design or a draft PR. A PR's open/draft state on GitHub is not the test: #305 and #301 are
still open drafts, but their heads were integrated into release 1115 (#307) and are on `main`.

> **Where the 2026-11-15 to 2026-11-20 records live.** Each release below was recorded by its
> operator in a manifest, an execution record or a handoff. They were written on the branch
> `ops/preview-1115-records` and imported to `main` on 2026-11-20 (#332), at their original
> paths: [`release-records-index.md`](./release-records-index.md). The branch is kept as
> history. One-off operator scripts and three Preview manifests stayed on it; the index says
> why.

> **Coordination note (2026-11-09, still open):** PR #224 (`docs/release-record-219`) also
> edits this file, recording the 2026-11-03 security OTA. This page supersedes it. If #224 is
> merged first, this file will conflict; resolve in favour of this page and close #224.

---

## The release

| | |
|---|---|
| **Live application source** | `main` `3245b91e` (merge of #388, 2026-11-25): the performance sprint's P3, P8, P4 and the #388 person page, on top of everything below. `main` and the installed client are the same commit. |
| **Production OTA, 1.1.0** | **OTA 9**, published 2026-11-25 21:32Z from `3245b91e` (workflow run `01a2149a-c0b7-79a7-bfab-a1a6cac73a6f`) to backend `abheeqyjzekiowkztfxv`. Android update `01a2149f-9589-7b68-bbfe-7479c0a3b042`, group `5f210e97-b6f1-44c3-b06c-8dcf02e39d06`, runtime `ec79e181`; iOS update `01a2149f-9589-7539-8634-75908a6129f2`, group `295e3e33-4440-49f8-bdfe-93e772804e94`, runtime `8ea562b7`. Both runtimes are the 1.1.0 (15) store builds'. CI, the release gate, the cloud runtime check, the log scan and the Sentry source-map upload all passed. The founder's production smoke test passed. Rollback: republish OTA 8 from `32790c48`, Android group `c400a5a7-093d-4a5b-a8a4-21aecbc4ab0f`, iOS group `cec5a2d0-53db-46b3-809d-9725b76e7b17`, and leave the database as is. Source: [`production-2026-11-25-ota9.md`](./production-2026-11-25-ota9.md). |
| **DB migrations** | **217 applied**, head `20261130001300` (#376, 2026-11-24), equal to `main`'s 217 files and to `config/production-migrations.json`. Read 2026-11-26 with `production-migrations.mjs check` (read-only). Nine have been applied since this page's 2026-11-20 read of 208; each is in the release table below and its own record. |
| **pg_cron** | Six jobs, all active, the same on staging: `bingd-import-drain` (10 s), `bingd-import-maintenance` (1 min), `bingd-push-drain` (1 min), `bingd-release-refresh` (:07 hourly), `bingd-release-evaluate` (every 15 min), `bingd-welcome-dispatch` (:41 hourly, #331). Read 2026-11-20, and not re-read since. The release records add `bingd-ops-health` (#341, 2026-11-20) and `bingd-proactive-tick` (every 15 minutes, for the founder-only `watchlist_social` pilot, 2026-11-22: [`production-2026-11-23-370-373.md`](./production-2026-11-23-370-373.md)). Diagram: [`../architecture/diagrams.md`](../architecture/diagrams.md) §7 |
| **Edge Functions** | `letterboxd-import` v4 (2026-11-15, `verify_jwt` on), `tmdb-adapter` v16, `push-sender` v6 (both 2026-11-12). Read 2026-11-15 (#307 release comment). |
| **Production OTA, 1.0.1** | Unchanged: from `9d9683a`, published 2026-09-26: Android group `ef499cac` on runtime `da3c7f47`, iOS group `b79070c2` on runtime `61efbf17`. Both updates' ids start `01a0db04`, the name used below |
| **Preview OTA (staging backend)** | Android: `80206a18` (#388's final head, app code identical to production's `3245b91e`), group `ce253594`, runtime `2503ffaa`, 2026-11-25; it was released as OTA 9. iOS: unchanged since `646a4021` (group `6786367d`, runtime `ef07f4b8`), because `config/live-runtimes.json` lists no iOS Preview binary. The staging migration count was last read on 2026-11-20 (**209**, head `20261201000100`, #322's, staging only). **Staging only.** |

### Production releases since the last update of this page

Each one is a paired OTA to the 1.1.0 runtimes (`ec79e181` / `8ea562b7`), except the rows marked
database only. None needed a new binary. From 2026-11-22 the operator records number the OTAs
(OTA 1 to OTA 9). Each row's details, gates and rollback are in the record it names.

| Date | `main` | What it shipped | Migrations after | OTA groups (Android / iOS) |
|---|---|---|---|---|
| 2026-11-12 | `a228c6a5` (#267, OTA from `ace7c3fa`) | Founder RC #266: TV show and season rankings, IMDb + Letterboxd import entry, Watch History cards, Discover People, My Lists, proactive-notification plumbing (switches off) | 189, head `20261115000100` | `f97b8534` / `4eded7f4` |
| 2026-11-15 | `b92a3764` (#307, OTA from `357bb126`) | Release 1115: Collection one poster per show, Keep/Update Show, Sent to You read state and paging, review cards and Helpful, import UX and IMDb matching, Onboarding 2.0 (the #305 head), community-score eligibility, the H-2 fix; Rec V2 **dark** | 199, head `20261124000100` | `4de6fcdc` / `f247fd5e` |
| 2026-11-15 | `44f25f9c` (#309, OTA from `979e3c21`) | Polish A: copy, labels and dates | 199 | `46fd8420` / `4c6412a8` |
| 2026-11-16 | `fb44d469` (#308) | Post-QA refinements: Edit watch → Note with *Share as a review*, 85% sheets | 199 | `30bf8eef` / `cacbef1e` |
| 2026-11-16 | `9d11a797` (#310 + #311) | Feed grouping: a watchlist session and a backlog half hour are one post. Flags on 08:26Z | 201, head `20261126000100` | `b82a0376` / `0c141d10` |
| 2026-11-17 | `0170506e` (#312 + #313) | Poster rails on grouped posts; title-page backfill grouping, cross-ladder groups; historical consolidation run (115 groups, 587 fewer visible cards) | 203, head `20261128000100` | `80f10846` / `7d2f3828` |
| 2026-11-19 | `a3300bf0` (#320 + #323) | Feed card spacing; labelled Like · Comment on every post, visible "and others" links | 203 | `e9ea7c27` / `78bc77db` |
| 2026-11-20 | `1c24b5cd` (#321 + #319) | *Who I watched with*: searchable picker, a follow-back taggable at once. Collection drag-to-rerank across rating categories; the TV wall dragged directly (dragging a show scored by its seasons' average ranks it as a show); silent ranking updates in the Feed; the TV Reorder control removed | 206, head `20261129000300` | `0a3f0fcb` / `16309eb2` |
| 2026-11-20 | `68095e99` (#328), database only | Feed: two or more first rankings by one person inside one fixed 30-minute window are one post, whatever the watch date. `_ranking_is_historical` and `feed.ranking_backfill_days` removed. No consolidation run under the new rule | 207, head `20261130000200` | no OTA (client stays `1c24b5cd`) |
| 2026-11-20 | `333c1a79` (#329) | Welcome email: the bingd. logo (served from bingd.app) and no photo; the workflow's schedule raised to six attempts an hour. Released by merging, because every Welcome run renders `main` | 207 | no OTA |
| 2026-11-20 | `ecd03517` (#331), database only | Welcome dispatch: the `pg_cron` job `bingd-welcome-dispatch` asks GitHub to run the Welcome workflow hourly at :41. **Inert until the founder stores the production Vault token** `welcome_dispatch_github_token`: until then it returns `unconfigured` and makes no request, and the workflow's own GitHub schedule (six offsets an hour, `welcome-email.yml`) remains the trigger. Stop: `welcome.delivery_enabled` false, or `cron.unschedule('bingd-welcome-dispatch')` | 208, head `20261130000300` | no OTA |
| 2026-11-20 | `e86596f2` (#333, #334, #336) | Secret-holding jobs only on `main`; hourly cron-history prune (`20261130000400`); title pages skip the whole-cache count. [Record](./production-2026-11-20-333-334-336.md) | 209 | `53f1fb74` / `b53d5847` |
| 2026-11-20 | `d2803274` (#340, #341, #342), database only | The OTA gate refuses an unrecorded migration; job health and `bingd-ops-health` (`20261130000500`); the Feed-order index (`20261130000600`). [Record](./production-2026-11-20-340-341-342.md) | 211, head `20261130000600` | no OTA |
| 2026-11-21 | `1101b029` (#350) | Title page: three actions, the ⋯ menu in the row. [Record](./production-2026-11-21-350.md) | 211 | `444ad1a4` / `acb7dd81` |
| 2026-11-21 | `55db8b2b` (#347, #352) | A reviewed first ranking joins its half hour (`20261130000800`); title-page polish. [Record](./production-2026-11-21-347-352.md) | 212 | `bba85e4d` / `f0f16ddc` |
| 2026-11-22 | `8e66e9ca` (#354) | An activity session is one post (`20261130000900`). [Record](./production-2026-11-21-354.md) | 213 | `e0641761` / `bf63c4e1` |
| 2026-11-22 | `42236e5f` (#357, #358, #359) | Two posts per shared window; the reader's bookmark on every Feed poster (`20261130001000`); historical split. [Record](./production-2026-11-22-357.md) | 214 | `406e19cc` / `2b02f2ba` |
| 2026-11-22 | `f942a716` (#362), then `0aa2677e` (#363) | Profile stats row inside the profile card, then its outline restored. No separate record; the groups are EAS's | 214 | `267291cb` / `638c330c`, then `64a1e28f` / `ddfb3ea8` |
| 2026-11-22 | `ca4e89d2` (#364, #365), OTA 1 | Reviews on every movie, show and season; oldest-first comment threads with one reply composer. [Record](./production-2026-11-22-364-368.md) | 214 | `10d588eb` / `29fbcd9a` |
| 2026-11-22 | `9f9aff68` (#367), database only | Proactive `watchlist_social` with a pilot allowlist (`20261130001100`). [Record](./production-2026-11-22-364-368.md) | 215 | no OTA |
| 2026-11-22 | `41e6fcb5` (#366, #368, #367 client), OTA 2 | Feed tab headings and Leaderboard filter sheet; refined subtle Feed cards. [Record](./production-2026-11-23-370-373.md) | 215 | `c8fefbec` / `45c8e345` |
| 2026-11-23 | `3d950174` (#370, #372, #373), OTA 3 | Feed polish and the app-wide heading system. [Record](./production-2026-11-23-370-373.md) | 215 | `0f356ad5` / `c70e408d` |
| 2026-11-23 | `b11136d5` (#371), OTA 4 | Sent to You: remove a received recommendation, with Undo (`20261130001200`). [Record](./production-2026-11-23-370-373.md) | 216 | `270d468c` / `f9950392` |
| 2026-11-24 | `7877a79a` (#376), OTA 5 | Leaderboard category dropdown, All time \| This month, a title counted once (`20261130001300`). [Record](./production-2026-11-24-376.md) | 217, head `20261130001300` | `a503106e` / `5e8da1f0` |
| 2026-11-24 | `03b4769d` (#374), OTA 6 | Comments: notification reply in a focused thread, Like on the post, swipeable sheet. [Record](./production-2026-11-24-376.md) | 217 | `0ebdff38` / `33534cc6` |
| 2026-11-24 | `0de804e2` (#378), OTA 7 | Performance: ranking opens at once; seasons not re-enriched; title reads leave with the row. [Record](./production-2026-11-25-overnight.md) | 217 | `bc33ed40` / `a1b10c70` |
| 2026-11-24 | `32790c48` (#380, #381), OTA 8 | For You posters at `w342`; title scores and Where to Watch earlier; the first OTA source-map upload. [Record](./production-2026-11-25-overnight.md) | 217 | `c400a5a7` / `cec5a2d0` |
| 2026-11-25 | `3245b91e` (#385, #386, #387, #388), OTA 9 | The performance sprint's combined release: P3 release cadence, P8 smaller Feed and Trending posters, P4 one refresh per ranking, and the person page (critical data first, an instant identity preview, a stable hard-edged hero). [Record](./production-2026-11-25-ota9.md) | 217 | `5f210e97` / `295e3e33` |

Merged to `main` with no app release needed: #314 (Welcome canary workflow), #315
(security register), #316 (recommendation benchmark, `eval/` only), #324 (Welcome email v2,
merged 2026-11-19) and #329 (logo-only Welcome email, 2026-11-20). The Welcome workflow renders
whatever `emails/welcome/dist/` is on `main`, so merging a template is its release. Whether a
scheduled send has run on the current template is the reliability workstream's check: see
`docs/ops/reliability-2026-11-20.md`.

### Store distribution

| | Public today | Previous, still installed on some phones |
|---|---|---|
| **iOS** (App Store, `app.bingd`) | **1.1.0 (15)**, released 2026-09-26, EAS build `e38d94d9`, runtime `8ea562b7` | **1.0.1 (12)**, built from `89a1d8c`, runtime `61efbf17`, receives OTA `01a0db04` |
| **Android** (Google Play, `app.bingd`) | **1.1.0 (vc15)**, EAS build `4d71b121`, runtime `ec79e181`; uploaded by hand (no Play service account exists) | **1.0.1 (vc12)**, built from `6d2f845`, runtime `da3c7f47`, receives OTA `01a0db04` |

Both 1.1.0 binaries are built from release commit `63694c3` = `9d9683a` + the marketing version
(#212). The resolved config differs from `9d9683a` in `version` alone, measured on both lanes.
They **embed** the frozen app, including the fresh-install reload guard (#198), which no OTA can
deliver to a first launch.

Read from the public App Store lookup and Play listing on 2026-11-08. Both show 1.1.0 (15).

**Store refresh 1.2.0 (#326, #330): built, not public.** iOS build 16 is uploaded to App Store
Connect and the Android `.aab` is built. Submission and the store listing steps are the
founder's. Until a 1.2.0 binary is public, the table above stands, and so do the OTA runtimes.
The Play listing shows the current version, not rollout percentage. `config/live-runtimes.json`
holds the same two runtimes for the OTA gate, and changes with this table. A store refresh is
being prepared separately; until a new binary is public, this table stands.

### OTA and binary roles

- **1.0.1 binaries** (runtimes `61efbf17` / `da3c7f47`) reach the frozen app through OTA
  `01a0db04`. A fresh install of one launches its old embedded bundle, downloads `01a0db04` in
  the background, and runs it after the next reload. That older embedded bundle predates #198,
  so its first foreground return can reload mid-sign-in. **Nothing since 2026-09-26 reaches
  them**, including TV show rankings, Feed grouping and drag-to-rerank. The `presented_in`
  read policy hides a group's members from every client, and an old bundle reads a group as
  one single-title post.
- **1.1.0 binaries** (runtimes `8ea562b7` / `ec79e181`) embed `9d9683a` and receive the
  production OTA above (OTA 9, `3245b91e`, 2026-11-25).
- **Launch behaviour, both platforms:** `fallbackToCacheTimeout: 0` and the default
  `checkAutomatically` (on load). The embedded or cached bundle shows immediately, any newer
  update downloads in the background, and it applies at the next safe foreground return
  (outside sign-in and onboarding, #198) or the next cold start. It never applies on the same
  launch. iOS and Android behave the same.
- **A future OTA from `main` targets the 1.1.0 runtimes only.** Reaching 1.0.1 installs as well
  means publishing a second time from a 1.0.1 tree (`release/2026-09-25-prod` is `9d9683a` at
  1.0.1). None is planned.

---

## Feature flags (production)

**Every row was re-read on 2026-11-20** (06:20Z, read-only, production and staging). Earlier
reads are kept in brackets where the value matters to a past decision.

| Flag | Production | Staging |
|---|---|---|
| `ranking.backlog_enabled` | **true** | true |
| `ranking.refine_enabled` | **false**: Refine is shipped dark (unchanged since the 2026-09-26 read) | true |
| `goals.count_watch_events` | true | true |
| `leaderboard.monthly_from_events` | true | true |
| `welcome.delivery_enabled` | **true**. `welcome_emails`: 13 sent, 0 in any other state; the same count as 2026-11-17 ([`welcome-email-diagnosis-2026-11-17.md`](./welcome-email-diagnosis-2026-11-17.md)) | false |
| `release.refresh_enabled` / `release.shadow_enabled` / `release.push_enabled` | true / true / **false**: release awareness runs in shadow, with no push | true / true / false |
| `push.delivery_enabled` | `false`, **but inert**: nothing reads this row, and push delivery runs. #119 would make it a real switch; that is a founder decision | false |
| `proactive.generation_enabled` / `push_enabled` / `resurface_enabled` / `season_enabled` | false / false / false / false: shipped dark, and `bingd-proactive-tick` is not scheduled | the same |
| `recommendations.v2_engine` / `v2_rollout_percent` / `v2_allowlist` | **`"v1"`** / 0 / `[]`: Rec V2 is shipped dark | `"v1"` / 0 / `[]` |
| `score.contributor_min_rankings` | 10 | 10 |
| `feed.watchlist_grouping_enabled` / `feed.ranking_grouping_enabled` | **true** / **true** (30-minute windows) | true / true |
| `feed.ranking_backfill_grouping_enabled` | **true**: the kill switch for grouping first rankings, which kept its name. `feed.ranking_backfill_days` no longer exists (`20261130000200`) | true |

**Security (2026-11-19; unchanged 2026-11-20).** H-2 is fixed in production (`20261124000100`, trigger
`retire_unproven_password`). H-1 is **closed** (2026-11-18): the privileged Actions secrets
live only in the `production` and `nonprod` Environments, restricted to `main`. The evidence is
[#317](https://github.com/fourwardhabits/bingd/pull/317) (merged to `main` 2026-11-20) and
[`../security/security-closeout-2026-11-17.md`](../security/security-closeout-2026-11-17.md#h-1-closure-evidence-2026-11-18).
Still open and founder-only: M-5's Sentry dashboard rule (unverified) and m-3's nine historical
log deletions.

Username-or-email sign-in (#300) is **not in production**: its migration slot
`20261123000100` is unused and none of its functions exist (read 2026-11-15).

---

## What is live

- **Ranking.** Ordinal ranking is canonical: position within its pool is the truth, and the
  score is derived. **Three independent pools: Movies, TV shows and TV seasons** (since
  2026-11-12, `20261114000100`–`000400`). A whole show is ranked in its own pool; ranking a
  season offers *Update Show* / *Keep Show* for the parent (`20261120000100`). Unranked
  (backlog) sittings deal seen-but-unranked titles one at a time; a placement left
  mid-comparison resumes. Header **Done** shows a summary of only what the sitting completed;
  *Keep ranking* continues it. Ranking an already-seen title never creates a watch.
  **Ranking updates are silent** (since 2026-11-20, `20261129000300`): an update, a manual
  move, a change of category, a correction or Refine posts nothing new in the Feed; the latest
  watch's existing post takes the new score. Only a first ranking and a rewatch post.
  Mechanics: [`../architecture/ranking.md`](../architecture/ranking.md) §14.
- **Collection.** Movies / TV / Lists. The TV Collection shows **one poster per show**,
  carrying the explicit show score or else the season average (`SN AVG`).
  **Drag-to-rerank** (since 2026-11-20, #319): on Watched, sorted by rating with no filters, a
  long-press lifts a ranked title and a drop moves it anywhere in the same ranking, across
  rating categories too; it takes that place's category and score, with Undo. The TV wall is
  dragged directly: an explicitly ranked show moves among the ranked shows, and dragging a show
  scored by its seasons' average gives it an explicit show ranking at that place. The TV
  Reorder control is gone. A move writes a `manual` placement and never a comparison, watch,
  post or notification ([`../architecture/collection-rerank.md`](../architecture/collection-rerank.md)).
- **Watch history.** Multiple watches per title, undated watches as first-class, Watch History,
  companions (*Who I watched with*: a searchable picker with removable chips, up to ten mutual
  follows, and a follow-back is taggable at once; since 2026-11-20, #321), per-watch notes
  (Edit watch → Note, private unless *Share as a review* is on), and *Recently watched* sorted
  by the latest real watch date.
- **Notes and reviews.** One title-level review (`user_media.note`), shared or private, with a
  spoiler flag; review cards, review sort and **Helpful**.
- **Feed and social.** Follows, ordinary activity, **grouped posts** (a watchlist session, a
  backlog half hour, and first-time rankings made within one half hour whatever the watch date,
  each one post with a poster rail; see the semantics below), labelled Like · Comment on every
  post, comments with author follow-up notifications, reactions, recommendations and **Sent to You** (read state,
  unread first, Movies/TV filter), invites, the leaderboard, goals and Awards.
- **Lists v1.** Native lists of movies, seasons and series, public/private/link, custom order,
  Add to List, share links, public web page.
- **Import.** **Letterboxd** (ZIP/CSV, films and diary dates) and **IMDb** (CSV; movies are
  added; whole TV shows are matched and reported but not added) into the collection, from
  Settings → *Import from* and from onboarding. An imported rating is never a ranking.
- **Onboarding 2.0.** Profile, picks, head-to-head, *Your First Five*, People search and invite,
  notification step, with the OB-1 analytics events
  ([`../product/onboarding-observability.md`](../product/onboarding-observability.md)).
- **Discovery.** Search (the Search tab), title pages, For You (engine V1), Top Rated,
  Trending, Similar, Cast, person pages, Discover People, Taste Match (computed live per pair).
- **Email.** The Welcome email, 48–168 hours after sign-up, for accounts created after
  2026-09-18, with a logo-only header (#329). It is started by the GitHub schedule in
  `welcome-email.yml`. #331's hourly `pg_cron` dispatch joins it once the founder stores its
  Vault token.
- **Web.** bingd.app: install page, public title, profile and list previews, invite links.

### Shipped dark (in production, switched off)

Recommendation Engine V2 (`v2_engine "v1"`, 0%;
[`../architecture/recommendations-v2.md`](../architecture/recommendations-v2.md)), Refine
(flag off), proactive notifications (every switch off, and the tick not scheduled), proactive
release pushes (shadow only). The Welcome dispatch job (#331) is live but inert until its token
is stored.

**Not a switch:** `push.delivery_enabled` is an inert row that no delivery code reads, so push
cannot be turned off through configuration. The switch that would read it is #119, an open,
unapplied PR; whether to apply it is a founder decision.

### Staging or unreleased (not in production)

| What | Where |
|---|---|
| Reactions and comments on follow stories, Workstream C (#322) | Draft PR. **On staging** (migration `20261201000100`, staging at 209) and in Preview `5e5f55df`, awaiting founder device QA. Not in production ([`preview-2026-11-21-wsc.md`](./preview-2026-11-21-wsc.md)) |
| Store refresh 1.2.0 (#326, #330) | iOS build 16 uploaded to App Store Connect; Android `.aab` built. Not submitted for release; the listing steps are the founder's |
| Username-or-email sign-in (#300) | Draft PR; migration not applied anywhere |
| Design System v3 (#295) | Draft PR |
| A push kill switch that stops delivery (#119) | Open PR, unapplied in production. Until it is, `push.delivery_enabled` is inert |

### Intentionally not live

Letterboxd **Lists** import, IMDb whole-show import, TV Time import, predicted score,
unmatched-import repair, Stats/Wrapped, Watch Next (#183/#184, parked), further share cards
and Awards, a share link for grouped posts and Awards, and episode-level tracking (episode
**metadata** is shown; nothing about an episode is logged or ranked).

---

## The semantics the current release fixes in place

### Grouped Unranked ranking (`20261020000100`, `20261023000100`)

A sitting in the Unranked flow posts **one** `ranking_batch` event, not one per title.

- It is written as `ranking_batch_draft` while the sitting runs and **flipped to
  `ranking_batch` only when the sitting ends**: the summary's Done, the queue running out, or
  Close. A post that grew while you ranked would re-sort the feed under the reader.
- The representative title is the **last one placed** (`do update set media_item_id =
  excluded.media_item_id`). A sitting that placed nothing deletes its draft.
- It renders as `<Name> ranked <Title> and N more`, where *N more* opens the sitting's list.
  Since 2026-11-17 a post of two or more titles is drawn as a poster rail (below).
- **A sitting of exactly one title is an ordinary ranking post**, badge included. It
  borrows the live score, because a batch payload carries none. Above one title there is no
  badge: the representative stands in for a set.
- A force-quit leaves an unfinalised draft, which every reader is blind to. So does leaving
  by iOS swipe-back or Android hardware back: that exit is in the TODO register.
- Refine creates no grouped activity.

**Since 2026-11-16/17 a sitting can share its post** (`20261126000100`, `20261128000100`;
design in [`../feed/expanded-grouping.md`](../feed/expanded-grouping.md)):

- Backlog sittings that begin within **30 minutes** of an open group join it, and the group
  keeps its id, place and conversation (`feed.ranking_grouping_enabled`).
- Movies, shows and seasons share one social group (cross-ladder); each title keeps its own
  ladder and score.
- **First-time rankings in one half hour are one post** (#328, `20261130000200`, founder rule
  of 2026-11-20, live since that day). Two or more eligible first rankings by one person inside
  one fixed 30-minute window are one grouped post, whatever watch date was chosen. That covers
  every surface but Unranked, and an Unranked sitting in the same half hour joins it. A
  rewatch, a review, an update and anything already reacted to, commented on or notified stay
  standalone. Until 2026-11-20 a title-page ranking grouped only when its watch was
  historical, so one logged with the default *Today* stayed standalone. Earlier posts were not
  consolidated under the new rule.
- A grouped post draws its members as a poster rail with the author's scores, and keeps one
  Like and one Comment; Save and Share are not drawn on it.
- Members are hidden by `feed_events.presented_in` under the read policy, never deleted.
  The one-time historical consolidation of 2026-11-17 grouped 702 earlier posts into 115
  groups and is reversible per batch (`revert_feed_consolidation`).
- A watchlist session (saves within 30 minutes) is likewise one `watchlist_added` post
  (`20261125000100`).

**It creates no watch.** No `watch_event`, no watch date set to today, no imported
Letterboxd date replaced, no change to the latest-watch date, and nothing counted for the
monthly leaderboard.

### Collection moves and silent updates (`20261129000100`–`000300`, 2026-11-20)

- `rank_reorder` is granted back to `authenticated`, because every move now writes one `manual`
  placement. It refuses a move computed from a stale list (`55000`) and a position that is
  not a place in the named category (`22023`).
- A move across a category line changes `rankings.bucket` and `user_media.bucket` together,
  and takes the score of its new place. `rankings.created_at` is kept, so a move is not heard
  as a ranking.
- On the TV wall, `rank_promote_show` turns a season-average show into an explicit show
  ranking at the dropped place; `rank_unpromote_show` is its Undo. Its seasons' rankings are
  not read or written, and a show still on the watchlist stays there.
- A TV correction that moved its title used to post a `title_ranked` marked `update: true`.
  It now posts nothing, like a film's. Earlier `update: true` posts are left as they are.

### Review visibility and the remembered default

The review is always `user_media.note` with `note_visibility` and `note_has_spoilers`,
written by Log/Rank, Another watch and Title → Write a review. `watch_events.note` is the
**per-watch** note, owner-only by schema (`20261014000100`).

- **Watch History → Edit watch → Note** (since 2026-11-16, #308) writes the watch's own note
  (`set_watch_details`). *Contains spoilers* and *Share as a review* sit in that editor, both
  off when it opens. With Share on, Save then publishes a copy as the title's review
  (`save_note`), asking first before replacing a different stored review. The two notes are
  never linked afterwards.
- A reader's **first-ever** new review opens **private** (founder, 2026-11-04; live since the
  2026-11-07 OTA). An earlier version of this page said it opened shared.
- Only an explicit tap on *Share as a review* is remembered as the default for the next
  **new** note (`note-visibility-pref`: per account, **stored on the device**, not synced).
  Saving or ranking never changes it.
- **A note that already exists always opens on its stored visibility and spoiler flag.** No
  default and no habit may move it.
- Title → **Write a review** opens shared whatever the habit is. That is an act, not a
  default.

### Review count

`title_review_count` and `title_reviews_v2` share one predicate (`note is not null and
note_visibility = 'public'` under `can_view_profile`), so the tab's number and its rows answer
the same question. Both are invalidated together in `invalidateAfterCollectionChange`:
public → private decrements immediately, and private → public increments.

### Recently watched

The Collection's `watched` sort axis orders by the **latest real watch date**, with unknown
dates sunk in both directions. It applies on Watched and Unranked; the Watchlist keeps
*Recently added*. Ranking never moves a title in it.

### Watch metadata on a title page (§J.2, founder-locked)

| | |
|---|---|
| 1 watch, dated | `#2 in Movies · Watched Aug 17, 2026 ›` |
| 1 watch, **undated** | `#2 in Movies ›`, **no watch line by design** |
| 2+ watches | `#2 in Movies · Watched 2 times ›` |

Never `Watched 1 time`. A title ranked without a dated watch shows no date, and none is
inferred: a ranking is not a viewing. A title with a single watch offers *Remove from
collection*, which unranks and unlogs it.

---

## The two lanes

**Production** is `main` against the production Supabase project (`abheeqyjzekiowkztfxv`).

**Preview** is the *same* application against the **staging** backend (`fjxhcbowoxuzulwirzyr`),
installed beside the shipped app. `config/backends.cjs` refuses any other backend for the
preview lane. **Preview never points at production data.**

**Preview is not a long-lived product branch.** A preview candidate is always:

1. current `origin/main`, the production application,
2. the preview/staging environment,
3. the staging backend and data,
4. only the explicitly unreleased fix being tested.

Preview never accumulates its own history that later has to be reconciled. Its last recorded
candidate (2026-11-21, `5e5f55df`) is `main` `68095e99` plus #322 only. The one before it
(2026-11-20b, `219e2953`, #319 and #321) was released to production on 2026-11-20. Staging QA accounts and the states they cover are
in [`staging-qa-inventory.md`](./staging-qa-inventory.md).

---

## Updating this page

At every production release, change: the release table and store table, any semantics the
release moved, and the flag table. If a release changes none of those, it does not need an
entry. This is a statement of the current state, not a changelog.
