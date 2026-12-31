# bingd — Product Requirements Document

## Current behavior

**Maintainer edition · 2026-12-30.** Use this section for the current product contract. The older v0.6 document retains detailed rationale and section numbers. Consult the [decision log](decision-log.md), [screen map](../design/screens.md#current-route-map), [architecture](../architecture/README.md) and [release evidence](../release/production-state.md). This describes intended behavior for the refreshed client. Operational switches and permissions still apply.

### First use and access

A signed-out user chooses an available identity provider, email verification or the existing password route. Resolve account state before fetching private data. Onboarding establishes a profile, taste through initial rankings, optional imports, people and notification choices. Declining a permission must preserve use of the rest of the app. The signed-in shell exposes Feed, Collection, Search, For You and Profile. The internal log route is Search. Settings offers replay of What’s New. An older appearance link returns safely to settings.

### Library, ranking and history

Movies and TV maintain separate browsing contexts. Keep series and seasons distinguishable. Watchlist is future intent, watched is history and unranked is a legitimate state. A title's presence in a watchlist, list, import or group does not create a personal score. Rank through a reaction band and pairwise choices. Display the derived 0–10 score to one decimal. Imported ratings cannot silently assign positions. Confirm ranking mutations online and reconcile failed or concurrent writes before retrying. Changing order does not create a new watch.

A watch can carry its own date, companions, review with spoiler state or private note. A rewatch is another occurrence. Editing an earlier entry must preserve later edits and correctly reconcile associated activity. Only share a review with the audience allowed by the profile. A private note never becomes feed copy. Title detail distinguishes personal, community and following scores and supports relevant history, recommendations, credits, reviews, provider availability and episode or season navigation when available.

Collection supports sorting, filters, grid or list, watched and saved states and user lists. Distinguish imported archive failures, unmatched records, duplicates and pending enrichment. Review a source import against [Letterboxd](letterboxd-import.md), [lists](letterboxd-lists-import.md) or [IMDb](imdb-import.md) before changing mappings. An invite or share link provides routing and attribution only.

### Finding the next watch

Search lets people find titles, people and accounts, revisit recent searches, browse genre choices and open rotating [categories](../maintenance/categories.md). Preserve a session's order. Show a partially available curated shelf. Do not reveal a thin activity shelf to fill space.

For You supports personal suggestions, incoming recommendations and finding a title with friends. User-initiated refresh remembers the last eight **featured** IDs per viewer and medium. Choose the highest eligible fresh choice among the first 20. If all have appeared, use the least recent. Ordinary poster appearances do not consume a featured turn. This is a display rule, not a change to underlying affinity. Group matches and save counts can explain a shared pick. Show a score only from the current viewer’s own ranked record. Keep unseen picks free of an inherited number or score placeholder.

### Community and notifications

Feed activity can group related events for presentation. Preserve the individual event, access rules, reactions and discussion. Comments support replies, mentions and spoilers. Revalidate visibility on entry, including from pushes. Report and block are available where relevant. A private account restricts activity to allowed viewers.

A friend's watch can prompt conversation if the recipient still has the title saved and qualifies through the recent-save or opening window. Respect preference, consent, deduplication, eligibility and caps. Use an accessible event for the conversation. If it is unavailable, use the title fallback. Don't promise immediate delivery or expose a hidden participant. See [notification rules](notifications.md).

### Identity and progress

Profiles show a cover, avatar, relevant counts, permitted activity, goals, streaks and awards. The award book distinguishes earned state from current progress. Up to five earned families can be pinned in the chosen order. Cancel leaves stored choices alone. Threshold changes preserve supported existing achievements. A subsequent removal uses the original unlock rules. [Award lifecycle](../maintenance/awards.md) describes server and display responsibilities.

### Boundaries and acceptance

Predicted-score display, broadcasting a future watch, new marketing imagery and a website refresh remain deferred. Old aspirational sections do not authorize these changes. Before accepting a change, check permissions, empty or unavailable data, retries, cross-account isolation, older clients, mobile layouts and the impacted tests in the screen map. Report what was actually tested separately from what shipped.

## Historical requirements and dated amendments

The original assumptions and dated snapshots below support existing cross-references. They do not supersede the current section.

**Version:** v0.6 (public-alpha final), with **as-built corrections through 2026-08-19** and a **current-product block of 2026-11-20** (below)
**Status:** Historical requirements. The v0.6 specification below is kept as written; the [November product block](#current-product--2026-11-20-production-client-1c24b5cd-database-208) and the As-built blocks say where the product has moved. *(Original status line: "Build-ready for public-alpha architecture. Product scope re-frozen 2026-08-19." The freeze is historical.)*
**Date:** 2026-08-12, corrected 2026-08-13 after independent review — see [`change-log-v0.6.md`](./change-log-v0.6.md) §7
**Supersedes:** `Bingd_PRD_v0.5_Finalization_Draft_20260812.pdf`

**Companion documents:** [`decision-log.md`](./decision-log.md) · [`open-questions.md`](./open-questions.md) · [`change-log-v0.6.md`](./change-log-v0.6.md) · [`analytics.md`](./analytics.md) · [`deferred-roadmap.md`](./deferred-roadmap.md) · [`growth-instrumentation.md`](./growth-instrumentation.md)

---

> **Precedence.** If this document and the decision log disagree, the **decision log wins** and this document must be corrected. If this document and any source PDF in `docs/reference/` disagree, **this document wins**.
>
> **For implementation agents.** Items marked `Open`, `Provisional`, or listed in `open-questions.md` may **not** be resolved by choosing a plausible answer. Stop and ask. Items marked `Required` are not preferences and may not be traded away for simplicity.

> ### As-built corrections, and how to read them
>
> This document was written before implementation and has since been overtaken in places. Blocks headed **As built** carry a date and describe **what the reviewed code actually does**. Where an As-built block and the surrounding v0.6 specification disagree, **the As-built block wins and the specification text around it is stale** — it is left in place only where it still records the reasoning behind a decision.
>
> A section with no As-built block is either unchanged from the specification or **not built at all**. The one document that says which is [`deferred-roadmap.md`](./deferred-roadmap.md), and the release-blocking half of that list lives in `.agent-workflow/continuation.md` rather than in any roadmap.
>
> **Product scope is re-frozen as of 2026-08-19.** *(Historical: the freezes of 2026-08-19 and 2026-09-26 have both been lifted by founder-authorised releases; see the 2026-11-20 current-product block.)* No further product feature ships before the friend beta unless a Preview test exposes a blocker, a hardening requirement forces a product behaviour change, or the founder breaks the freeze deliberately.

> ### As built 2026-09-23 — the stopping point
>
> The founder broke the freeze deliberately for one release, and it is now in production
> (168 migrations, head `20261019000100`; the client in the OTA from `a17880d`). The
> decisions are recorded in [`decision-log.md`](./decision-log.md) §15.
>
> **Shipping core:**
>
> - **Watch History** (#196): multiple watches and rewatches, the Watch History screen,
>   per-watch date and watched-with (the note is the title's one note; see below). A **rewatch** (*Log another watch*) is a new watch.
>   A **rerank** (*Edit ranking*, labelled *Update your rating* until 2026-11-11) is a correction that writes no watch and no post. Each
>   watch's feed post keeps the score held at that watch; a correction moves only the latest
>   watch's post. Design: [`watch-history-and-ranking-calibration.md`](./watch-history-and-ranking-calibration.md).
> - **Native Lists v1** (#196): mixed media, privacy (Only you / Anyone with the link /
>   Public), custom order, share, Add to list, public web page. [`lists-prd.md`](./lists-prd.md) §R.
> - **Unified Backlog + Refine** (#203): one ranking flow for everything seen and unranked,
>   imports included. It **supersedes the separate post-import "anchor session"** in §12 and
>   any standalone "Rank your imports" flow. Refine Rankings recalibrates what is already
>   ranked from **evidence gaps, newer contradictions and explicit rerank crossings**, with
>   **no age-based staleness**. Refine is built and in production, and `ranking.refine_enabled`
>   stays off until the backlog smoke passes. [`refine-rankings-t5.md`](./refine-rankings-t5.md).
> - **Exact ordinal ranking is canonical truth.** Approximate placement happens only after
>   repeated **Can't decide** or exhausted opponents, and is marked `adjustable` in the ledger.
>   The comparison controls are **Can't decide** and **Skip title (left)**.
> - **A Letterboxd star is never a bucket, position or score** (2026-09-21). §12's star
>   mapping is superseded. Larger archives import since #200. **Android** is publicly
>   distributed (#192).
>
> **Deferred:** Letterboxd **Lists** import (T6c, a post-freeze acquisition feature:
> [`letterboxd-lists-import.md`](./letterboxd-lists-import.md)); predicted score;
> unmatched-import repair; *add what I've already seen* bulk entry; stats / Wrapped; real
> release notifications; Watch Next; post-ranking share cards; further Awards. **Still out of scope:**
> episode-level tracking and whole-series ranking. *(Whole-series ranking has since shipped, 2026-11-12: see the 2026-11-20 block.)*

> ### Current state — 2026-09-26, `9d9683a` (the frozen production source)
>
> The product is frozen at `9d9683a`. Since the stopping point, #206–#210 changed behaviour in
> these ways and no others:
>
> - **An Unranked sitting ends in a summary and is one Feed post.** Done in the session header
>   shows `RankedSummary`, which lists only what that sitting completed. The sitting posts one
>   grouped `ranking_batch` activity, hidden until the sitting ends, and it names the last title
>   completed. A one-title sitting reads as an ordinary ranking with its score. Refine posts
>   nothing. Details: §10 and §14 below, and [`refine-rankings-t5.md`](./refine-rankings-t5.md).
> - **Recently watched** (latest real watch date) replaces Recently added on Watched and Unranked.
>   The Watchlist keeps Recently added (§11).
> - **One note per title, one composer (#210).** Every surface that writes about a watch writes
>   `user_media.note` through `save_note`, with *Share as a review* and *Contains spoilers*.
>   The default visibility rules are in §22 and in `../architecture/api.md` §1.
> - **Comments:** a post author's own top-level comment notifies everyone who had already
>   commented. A third party's comment still notifies only the author (§15).
> - **Performance (#206):** For You no longer waits for anchor fills when any anchor list is
>   cached, and the first comparison of a ranking session no longer waits on a second read.
>
> The deferred list above is unchanged, and none of it is planned next.

> ### Current product — 2026-11-20 (production client `1c24b5cd`, database 208)
>
> **This block supersedes the two above wherever they disagree.** It was first written
> 2026-11-19 and rebuilt on 2026-11-20 from the code on `main` (`ecd03517`), the migrations,
> and read-only production reads. The freeze of 2026-09-26 was lifted by founder-authorised
> releases from 2026-11-07 on. Eight production OTAs between 2026-11-12 and 2026-11-20 changed
> behaviour. Three releases with no OTA followed: #328 and #331 (database) and #329 (the Welcome
> email template).
> [`../release/production-state.md`](../release/production-state.md) is the authority on what is
> live, with flags, record links and rollback targets.
>
> **Labels:**
> - **Live**: in production.
> - **Dark**: in production, switched off.
> - **Staging only**: on staging or in a Preview, not released.
> - **Proposed**: a design or a draft.
>
> The acceptance baseline for all of this is [§26.0](#260-current-production-acceptance-baseline-2026-11-20).
> Architecture diagrams: [`../architecture/diagrams.md`](../architecture/diagrams.md).
>
> **Onboarding and activation (live).**
> - Sign-in is by email code, Apple or Google. A review-only password screen exists for store
>   reviewers.
> - Then the profile: handle, display name and date of birth. Under 13 is refused and the
>   account deleted. The account also chooses a public or private profile.
> - Onboarding 2.0 (2026-11-15) then walks four device-tracked steps: **taste**, **import**,
>   **people** and **notifications**.
>   - *Taste* means picks, head-to-head, and *Your First Five*.
>   - *Import* is optional Letterboxd or IMDb.
>   - *People* is search, suggested people and invite.
>   - *Notifications* is the push permission.
>   - A resumed account continues at its step.
> - Each step emits the OB-1 events ([`onboarding-observability.md`](./onboarding-observability.md)).
> - **Activation**, the metric, is ten ranked titles (§28). **Invite activation** is five
>   (`invite.activation_rankings`).
>
> **Ranking models (live).**
> - Three independent pools, each its own ordinal ladder with bucket bands: **Movies**,
>   **TV shows** and **TV seasons**.
> - A ranking is a bucket (*I liked it*, *It was fine*, *I didn't like it*) followed by
>   binary-search comparisons. Exact position is the truth, and the 0–10 score is derived from
>   position and band size.
> - Ranking a season offers *Update Show* or *Keep Show* for its parent.
> - The TV Collection shows one poster per show. It carries the explicit show score, or else
>   the season average (`SN AVG`).
> - Episodes are shown, never logged or ranked.
> - This **supersedes** every statement below that a series is never rankable (§1, §8, §10,
>   §14, §26.2). [`../architecture/ranking.md`](../architecture/ranking.md) §14.
> - Unranked sittings (the Unified Backlog) rank seen-but-unranked titles, imports included.
> - Refine is built and **dark** (`ranking.refine_enabled` false, read 2026-11-20).
>
> **Collection drag-to-rerank and TV promotion (live 2026-11-20, #319).**
> - On Watched, sorted by rating with no filters, a ranked title is long-pressed and dropped
>   anywhere in its own ladder. That includes across rating categories: the title takes that
>   place's category and score.
> - The TV wall is dragged directly:
>   - an explicit show moves among explicit shows;
>   - a season-average show dropped on the wall becomes an explicit show ranking there
>     (`rank_promote_show`). Its seasons are untouched.
> - Each move has Undo and is guarded against a stale list. The TV Reorder control is gone.
> - [`../architecture/collection-rerank.md`](../architecture/collection-rerank.md).
>
> **Silent ranking corrections (live 2026-11-20).**
> - These post nothing new to the Feed: an update, a drag move, a change of category, a
>   correction, Refine, and a TV correction that moves its title.
> - The latest watch's existing post takes the new score.
> - Only a **first ranking** and a **rewatch** post.
>
> **Watch History, rewatches and companions (live).**
> - A title has many watches, dated or undated.
> - *Log another watch* is a rewatch: a new watch and a post.
> - *Edit ranking* is a correction: no watch, no post.
> - Each watch has its own owner-only note. *Share as a review* publishes a copy as the
>   title's review.
> - ***Who I watched with*** (2026-11-20, #321) is a searchable picker of up to ten mutual
>   follows, with removable chips. A follow-back is taggable at once.
> - A tagged person can hide a tag.
>
> **Feed (live).**
> - Fan-out on read, chronological.
> - These collapse into one post with a **poster rail**:
>   - a watchlist session;
>   - an Unranked sitting;
>   - two or more **first rankings in one 30-minute window**, whatever the watch date
>     (#328, 2026-11-20). Earlier standalone posts were not regrouped under this rule.
> - Grouped members are hidden through `presented_in`, never deleted. The one-time
>   consolidation of 2026-11-17 (115 groups) is reversible.
> - Every post has labelled **Like · Comment**.
> - Comments support replies, mentions, edits, deletion and comment reactions.
> - Follow stories (*X followed Y and N others*) are shown **without** Like or Comment.
> - [`../feed/expanded-grouping.md`](../feed/expanded-grouping.md).
>
> **Follow-story reactions and comments (#322): staging only, not released.**
> - Built and on staging (migration `20261201000100`) and Preview `5e5f55df`, awaiting
>   founder device QA.
> - Nothing about it is in production.
> - Plan: [`../plans/follow-activity-engagement.md`](../plans/follow-activity-engagement.md).
>
> **Lists (live).**
> - Native lists of movies, shows and seasons.
> - Visibility is Only you, Anyone with the link, or Public. Custom order, Add to list, a
>   share link and a public web page.
> - Up to 100 lists per person and 500 titles per list. The three-list free cap is
>   hypothetical: measured, not enforced.
> - [`lists-prd.md`](./lists-prd.md).
>
> **Imports (live).**
> - **Letterboxd** (ZIP or CSV: films and diary dates) and **IMDb** (CSV: movies), from
>   Settings → *Import from* and from onboarding.
> - A star or an IMDb rating is never a bucket, position or score. Imported titles wait in
>   Unranked.
> - **Limitations:**
>   - IMDb whole TV shows are matched and reported, not added.
>   - Letterboxd **Lists**, TV Time and unmatched-title repair are not built.
>   - Imports are capped at 50,000 rows and 32 MB per job.
> - [`imdb-import.md`](./imdb-import.md), [`letterboxd-import.md`](./letterboxd-import.md).
>
> **Recommendations, Taste Match and social.**
> - **For You runs engine V1 on the device** for every reader (live). Engine V2 is in
>   production **dark**: `v2_engine "v1"`, 0%, empty allowlist, read 2026-11-20.
>   [`../architecture/recommendations-v2.md`](../architecture/recommendations-v2.md).
> - **Sent to You** and **Group Picks** are live:
>   - recommend a title to a friend;
>   - read state, unread first;
>   - the sender cannot see when you opened one.
> - **Taste Match** is computed live per pair and shrunk toward a baseline by evidence. It is
>   shown from five shared titles.
> - **Community score**: a person counts from ten rankings. A show is one effective score per
>   person.
> - Reviews, with cards, sort and **Helpful**. A first-ever review opens private.
> - Social features: follows (approval for private accounts), Discover People, the
>   Feed ↔ Leaderboard toggle, yearly goals, Awards, invites and share links.
>
> **Notifications (live).**
> - An inbox row for every notification whose category is on, and push delivered through
>   `push-sender`.
> - Per-category preferences cover reactions, comments, follows, follow accepted, watch tags
>   and awards.
> - Mentions, recommendations, goals, invites and imports also notify.
> - **Dark:**
>   - proactive notifications (generation and push off; the tick is not scheduled);
>   - release pushes (shadow only).
> - `push.delivery_enabled` is inert. #119 would make it a switch.
> - The **Welcome email** is sent about 48 hours after sign-up. Its trigger:
>   - GitHub's schedule today;
>   - #331's hourly `pg_cron` dispatch once the founder stores its token;
>   - #329 replaced the photo with the bingd. logo.
>
> **Privacy, safety and account (live).**
> - Profiles are public or private. Private needs follow approval.
> - Blocks act everywhere through `can_view_profile`.
> - Reports cover profiles, names, lists, tags, comments, reviews and recommendations.
>   Suspension is an operator action.
> - Owner-only at every visibility: notes while private, per-watch notes and watch dates.
> - Settings has:
>   - Edit Profile: handle changes have a 30-day cooldown and a 90-day redirect;
>   - Privacy, with blocked accounts and follow requests;
>   - Notification Settings;
>   - Import from;
>   - **Account & Data**, with **Delete my account**: typed-handle confirmation, removes the
>     auth user and everything that cascades from it;
>   - Sign out, which clears the cache.
> - A deleted username is never reusable.
> - **Not built:** adding a second sign-in method from Settings, and username sign-in (#300,
>   draft).
>
> **Still deferred** (unchanged):
> - Letterboxd Lists import;
> - predicted score;
> - unmatched-import repair;
> - Stats/Wrapped;
> - Watch Next;
> - further share cards and Awards;
> - episode-level tracking;
> - the offline outbox (§18 is specification; every write is online).

---

## Table of contents

| § | Section |
|---|---|
| 1 | [Executive summary](#1-executive-summary) |
| 2 | [Target user and jobs to be done](#2-target-user-and-jobs-to-be-done) |
| 3 | [Product principles](#3-product-principles) |
| 4 | [Reference model and evidence boundary](#4-reference-model-and-evidence-boundary) |
| 5 | [Brand, visual identity, and design direction](#5-brand-visual-identity-and-design-direction) |
| 6 | [Core product loops](#6-core-product-loops) |
| 7 | [Information architecture and navigation](#7-information-architecture-and-navigation) |
| 8 | [Scope by product stage](#8-scope-by-product-stage) |
| 9 | [Key user flows](#9-key-user-flows) |
| 10 | [Ranking system](#10-ranking-system) |
| 11 | [Collection model: Logged and Ranked](#11-collection-model-logged-and-ranked) |
| 12 | [Letterboxd import](#12-letterboxd-import) |
| 13 | [Taste match and recommendations](#13-taste-match-and-recommendations) |
| 14 | [Social interaction: feed, reactions, and tagging](#14-social-interaction-feed-reactions-and-tagging) |
| 15 | [Notifications and activity awareness](#15-notifications-and-activity-awareness) |
| 16 | [Sharing, deep links, and web fallback](#16-sharing-deep-links-and-web-fallback) |
| 17 | [Direct friend invitations](#17-direct-friend-invitations) |
| 18 | [Offline and synchronization behavior](#18-offline-and-synchronization-behavior) |
| 19 | [Media metadata: live, cached, and cost model](#19-media-metadata-live-cached-and-cost-model) |
| 20 | [Capabilities, Early Access, and future monetization](#20-capabilities-early-access-and-future-monetization) |
| 21 | [Future paid-beta payments and entitlements](#21-future-paid-beta-payments-and-entitlements) |
| 22 | [Privacy, safety, and moderation](#22-privacy-safety-and-moderation) |
| 23 | [Data and technical architecture](#23-data-and-technical-architecture) |
| 24 | [Environments, builds, and release model](#24-environments-builds-and-release-model) |
| 25 | [Testing and quality gates](#25-testing-and-quality-gates) |
| 26 | [Acceptance criteria](#26-acceptance-criteria): [current production baseline](#260-current-production-acceptance-baseline-2026-11-20); public-alpha criteria (superseded) |
| 27 | [Public-release requirements](#27-public-release-requirements) |
| 28 | [Success metrics](#28-success-metrics) |
| 29 | [Key risks and mitigations](#29-key-risks-and-mitigations) |
| 30 | [Staged implementation plan](#30-staged-implementation-plan) |
| 31 | [Readiness assessment and go/no-go gates](#31-readiness-assessment-and-gono-go-gates) |
| A | [Founder technical primer](#appendix-a--founder-technical-primer) |
| B | [Source documents and evidence boundary](#appendix-b--source-documents-and-evidence-boundary) |

---

## 1. Executive summary

**bingd** is a social collection and discovery app for movies and TV seasons. Users record what they have watched, sort it into three broad buckets, and then build an exact personal ordering through head-to-head comparisons. That ordering becomes the data layer for taste matching, people discovery, a social feed, recommendations, and shareable identity.

| Status | Statement |
|---|---|
| **Decided** | The rankable units are movies and TV seasons. Episodes are never ranked. Whole-series ranking is not the primary TV unit. *As built 2026-11-14: a whole TV show is also rankable, in its own pool beside seasons (live since 2026-11-12, [`../architecture/ranking.md`](../architecture/ranking.md) §14). Episodes are still never ranked.* |
| **Decided 2026-09-03 (narrows the wording, not the rule)** | **No episode tracking or ranking.** An episode is never a unit: no episode logging, ranking, rating, watched state, progress, notes or feed activity, and no `media_items` row. Episode **metadata** is in scope as reference material — the Episodes tab on a season page shows names, air dates, runtimes, stills and synopses so a reader can recognise which season they watched. Nothing about it commits the product to episode tracking later. |
| **Decided** | Rating happens in two steps: a three-bucket reaction (**I liked it / It was fine / I didn’t like it**), then pairwise comparison within that bucket. |
| **Decided 2026-08-15 (supersedes the ordinal-only rule)** | The ranking output shown to users is a **0–10 score with one decimal**, derived from the title's position inside its bucket band. The exact ordinal remains the stored ground truth and is shown as secondary detail on a title page. There is still no 0–100 score and no percentile. |
| **Decided** | A title is either **Logged** (watched, optionally bucketed) or **Ranked** (has an exact position from comparisons). Positions are never derived from an imported rating. |
| **Decided** | The product is social: profiles, one-way follows, a chronological feed, people discovery, match scores, recommendations, reactions, watch tagging, outward sharing, and direct invitations. |
| **Decided for public alpha** | Public alpha is free. There is no billing code, no store products, no purchase UI, and nobody is displayed as "Pro". |
| **Required** | Recommendation quality is governed by explicit eligibility, repetition, popularity, diversity, explanation, feedback, and evaluation guardrails. Clicks and global popularity alone do not define quality. |
| **Recommended** | The app is offline-resilient, not offline-first. Own collection is readable offline; a narrow set of writes queue; all ranking mutations require connectivity. |
| **Provisional** | TMDB is the media provider, behind a Bingd-owned adapter and cache. Supabase is the application data layer. |
| **Hard Gate** | An external dependency requiring a manual founder action before the gated activity may proceed — Android developer verification, trademark clearance, the legal pack. |

### Product thesis

People can reliably say which of two films they preferred. They cannot reliably calibrate an abstract star score. Comparison turns watching into a durable, ordered personal collection, and that structured taste data becomes far more useful when it can be matched, followed, recommended from, and shared.

### Value proposition

Keep what you watch. Know what you love. Find what's next.

### Business model

Bingd is intended to become a subscription product. The public alpha is free to build the network. Growth behaviors — ranking, following, sharing, inviting, importing, and core recommendations — remain permanently free, because paywalling them would strangle the network the business depends on. A future Pro bundle serves engaged collectors who want deeper insight, unlimited organization, richer recommendation control, recurring recaps, and enhanced presentation.

---

## 2. Target user and jobs to be done

### Beachhead user — Provisional

A frequent movie and TV watcher who enjoys logging, collecting, ranking, and exploring, without needing to write reviews or identify as a cinephile. They already use Letterboxd, IMDb, a notes app, a watchlist, or informal recommendations from friends, but a fixed five-star scale does not capture a true ordered preference. They are interested in what friends and credible high-volume watchers are seeing, and will follow strangers when taste overlap is high. They enjoy the light game of ranking and the identity of a well-developed collection, and they already share taste in group chats and stories.

### Likely paying user — Provisional

Has built a meaningful collection, roughly 25–50+ ranked titles, and returns to maintain it. Creates multiple lists, compares taste with friends, and wants richer statistics or recaps. Wants recommendations tuned for novelty, obscurity, runtime, era, language, or social source rather than a generic popular-title loop. Should never need to pay merely to rank, follow, receive useful core recommendations, or create a standard share.

### Jobs to be done

| Job | User need |
|---|---|
| Remember | Keep a durable record of what I watched and where it sits relative to everything else. |
| Express taste | Show what I actually prefer without writing a review or calibrating a star rating. |
| Discover people | Find active watchers whose taste is meaningfully similar to mine. |
| Decide what to watch | Get immediate recommendations grounded in compatible human taste. |
| Stay socially current | See what people I follow are watching and ranking. |
| Acknowledge | React to a friend's activity without writing a review. |
| Record who I watched with | Capture the social fact of a viewing, not just the title. |
| Share identity | Send a ranking, list, or milestone in a format that makes sense outside the app. |
| Invite friends | Send a direct invitation carrying my identity, without uploading contacts. |
| Bring my history | Move an existing Letterboxd library in without re-entering it. |
| Use it anywhere | See my collection and capture basic changes when connectivity is weak. |
| Understand my taste | See patterns, eras, genres, and changes without doing the analysis myself. |

---

## 3. Product principles

1. **Comparison over calibration.** Relative choices beat arbitrary numeric self-rating.
2. **Structured signals over writing burden.** Logging and ranking are fast. Long reviews are not the product.
3. **A position must be earned.** An exact ordinal position is only ever produced by comparisons. It is never inferred, estimated, or imported. The displayed score is a function of that position and inherits the same rule.
4. **Taste compatibility must be legible.** Match scores show confidence and overlap rather than pretending sparse data is precise.
5. **The social graph improves recommendations.** Following changes discovery value, not just a follower count.
6. **Movies and TV should feel coherent but not identical.** TV is ranked by season.
7. **Recommendations should feel immediate.** Users see useful suggestions, not an algorithm configuration panel.
8. **Sharing and invitation are product loops, not decorative buttons.** Every share leads somewhere useful.
9. **Use the operating system before custom integrations.** The native share sheet is cheaper, more private, and broader than one-off social SDKs.
10. **Offline behavior is explicit and intentionally narrow.** Queued edits never appear safely stored on the server until sync succeeds.
11. **Cache for speed and resilience, not to build an unlicensed mirror.**
12. **The growth loop stays free.** Ranking, following, sharing, inviting, importing, and core recommendations are never paywalled.
13. **Charge for depth only after the product earns it.** Pro makes an already-useful product richer.
14. **Human-derived recommendations first.** No language model is required for the core engine.
15. **Quality over engagement loops.** Repetition, novelty, diversity, and catalog coverage are first-class outcomes, not click-through alone.
16. **Capabilities before billing.** Screens ask whether a user has a named capability. Store-product logic never leaks into feature code.
17. **Honest state over implied success.** Local save, server sync, share-sheet open, invite acceptance, cached recommendations, and completed purchase are distinct states and are never presented as equivalent.
18. **A large unranked library is a normal state, not a backlog.** The interface never implies the collection is incomplete.
19. **Notifications must earn the interruption.** If there is nothing true to say, send nothing.

---

### The doctrine pass — 2026-09-05

Settled after a competitive review across Beli, Letterboxd, Rotten Tomatoes and TV Time /
Bingers, plus current store-review patterns. Nineteen principles above are unchanged; this
records the strategic decisions that sit on top of them, because each was previously an
instinct rather than a written position. Everything deferred here has an entry in
[`deferred-roadmap.md`](./deferred-roadmap.md) with its own revisit trigger.

**1. Ranking-first, and the reflex is the product.** The intended sequence after a fresh
watch is `WATCH → bingd → rank → score reveal → ordinal placement → neighbouring titles`,
and the emotional question it answers is *"what score am I going to get, and where is it
going to land?"* bingd is not repositioned as a generic tracker with ranking as an
optional extra. Every surface that follows a watch should push toward the comparison.

**Unranked remains a legitimate exception rather than an equal path.** The distinction is
between *"I watched this years ago and do not remember it well enough to rank"* — a real
limit on what somebody can honestly say — and *"I do not feel like ranking"*, which is the
friction the product exists to make worth pushing through. The state already exists in the
schema (`user_media` without a `rankings` row) and already behaves correctly: an unranked
title contributes nothing to the bingd community score, nothing to Match, and nothing to
anybody else's view. No explicit *record it without ranking it* affordance is being built;
roadmap §49 holds it, gated on real users hitting the memory problem independently.

**2. The Collection is an identity artifact first and a utility second.** It has two jobs
and the order matters: it is the thing somebody browses, shows a friend, identifies with
and wants preserved — and it is *also* what powers recommendations and Match. When the two
conflict, the first wins. Future identity extensions (profile taste summaries, Awards,
recaps) belong to that first job; none is being built now.

**3. Friend scores stay behind the Following drill-down.** Beli's evidence that people care
intensely about a specific friend's opinion is taken seriously, and the response is to test
whether the existing Following unit and its sheet already do that job before promoting
every followee's score into the title hero. Clutter above the fold is the cost being
avoided. **Revisit when** readers repeatedly open the Following sheet or ask for faster
access to a named friend's take.

**4. Lists are the highest-priority deferred feature, and they are public as well as
private.** Private organisation is the obvious half; the strategically important half is
public, shareable curation — Oscar predictions, Best Horror of the 2010s, Favourite Anime,
a group's candidates. That is creator surface, discovery surface and an artifact that is
useful to somebody with no friends on the app yet, which nothing else in the product is.
`Group Picks → Save as List` is one plausible entry point and must not become the
definition of the feature. Roadmap §50.

**5. Discovery is secondary, on a stated hypothesis rather than on principle.** Mainstream
viewers already receive candidates from streaming home screens, friends, TikTok, advertising,
general cultural awareness and search. What bingd can own is **evaluation, history, ranking
and social taste**. For You, Group Picks, Watchlist and the existing recommendation surfaces
stay useful and stay secondary; no Engine V2 until behaviour shows real decision pain.
Roadmap §18 already holds the engine-scale version.

**6. Where to watch closes the last gap in the loop.** `save or discover → know where it is
→ watch → rank`. Built 2026-09-05; see [`../design/screens.md`](../design/screens.md) §6.

**7. History matters; diary-first does not.** The hierarchy is the ranked Collection first,
chronological diary second. Deep diary and statistics work disproportionately serves
enthusiasts. Recaps are the exception — a monthly or annual Wrapped-style artifact has broad
consumer and sharing value even where deep analysis does not. Roadmap §13 and §51.

**8. The audience is mainstream, closer to Beli's breadth than to Letterboxd's enthusiast
identity.** Power users matter — they create catalogue density, they create content, they are
the likely paying cohort, and they drive acquisition — but the product must not become
intimidating for the ordinary watcher. **Progressive disclosure is the governing rule:**
power-user depth must never raise the cognitive cost of ordinary ranking, Collection, Feed,
title detail or Watchlist. Nobody logging a film should have to walk past complex filters, a
stats dashboard, creator controls, a large metadata block, or a writing prompt.

**9. No public long-form review culture.** Letterboxd owns that and it is not what this
product is for. Social expression here is rankings, short notes, comments, reactions, direct
recommendations, and eventually Lists. No review infrastructure is being built. Principle 2
above already says why.

**10. Ship and learn.** The interface is good enough. The bar before launch is the absence
of *objective* roughness — dated components, inconsistent tokens, clutter, confusing
interaction — not a speculative redesign. After the current no-regret corrections, launch.

---

## 4. Reference model and evidence boundary

### Beli as a product-mechanics reference

Beli is the closest product-mechanics and go-to-market reference: log an experience, comparatively rank it, build a collection, see friend activity, inspect match scores, discover high-activity users, receive recommendations, and share output. Bingd borrows the logic of that flywheel and its approachable consumer posture **without copying Beli's visual identity, copy, proprietary data, or interface**.

Publicly documented Beli mechanics that informed this PRD: three-bucket classification before comparison; binary-search comparison within the chosen classification; skip and back affordances during comparison; tagging friends in a log; match scores between users; separate ranking categories by type.

**Score display — reversed 2026-08-15.** This section previously recorded a deliberate divergence: Beli produces a calibrated 0–10 score, and Bingd would show ordinal position only, on the reasoning that Beli's own store reviews cite the automatic score as a recurring complaint — that it makes places "seem worse than they are, or sometimes better."

The founder has decided Bingd shows a 0–10 score, because an ordinal fails at the thing a collection app is for: `#18 in Movies` is unreadable without knowing how long the list is, it changes for reasons the user did not cause, and it cannot be compared between two people at all. A score answers "how much did I like this" in one glance, which is the question a row in a list is actually being asked.

The complaint in those reviews is real and is answered by construction rather than by omission. It is a complaint about *calibration* — a score that claims to measure the film. Bingd's score claims nothing about the film. It is a restatement of where the title sits among the ones this user has already compared it against, so its meaning is bounded by the user's own list, and §10 keeps it honest: the score is derived from comparisons and from nothing else, never from an imported rating, and it is never aggregated across users into a public average.

Mechanically nothing diverges from what this document already specified. Comparisons still produce a position; the score is a presentation of that position.

### Evidence boundary — Required

> Public Beli materials do not establish what works offline, how conflicts are synchronized, which media provider is used, whether images are cached or rehosted, or what any of it costs. The offline, metadata, and infrastructure requirements in this document are **recommended early-stage architecture, not Beli implementation claims**.
>
> Beli's notification set is **not** systematically documented. Two examples are publicly reported: a friend-ranked-something alert and a someone-you-know-joined alert. The notification design in §15 is derived from Bingd's own event list, not from observed Beli behavior.

### Competitive distinction — working hypothesis

| Existing behavior | Gap Bingd targets |
|---|---|
| Letterboxd and star ratings | Strong logging and social culture, but users self-calibrate against a fixed scale rather than build an explicit total ordering. |
| Pairwise-ranking apps | The mechanic exists; the opportunity is combining it with polished social discovery, match confidence, feed, recommendations, and shareable identity. |
| Streaming recommendations | Opaque and platform-constrained. Bingd can recommend across the catalog with transparent taste similarity and social evidence. |
| Friend recommendations | High trust, unstructured, easily forgotten. Ranking and share data make them persistent. |
| Generic premium tiers | Most subscriptions remove ads or hide basics. Bingd Pro should add ongoing insight, control, and presentation. |

---

## 5. Brand, visual identity, and design direction

### Position and name

**Decided.** bingd is a social entertainment collection for people who love watching things, not analyzing them. The wordmark is lowercase with a period; in plain text the name is written lowercase without it, as **bingd** (founder, 2026-09-13; see design-system.md, *How the product name is written*). The clipped spelling should feel deliberate and adjacent to *binge* without forcing branded verb usage.

### Color system

| Color | Hex | Role |
|---|---|---|
| Paper | `#FBF8F4` | Primary background, from 2026-08-15. A warm near-white: same hue family as Parchment, most of the saturation removed |
| Parchment | `#F5EBDD` | Warm accent surface: grouped wells, inputs, chips, selected tabs, poster placeholders, standard share cards. Was the primary background until 2026-08-15 |
| Bingd Maroon | `#773744` | Primary identity and action: wordmark, selected states, rank emphasis |
| Ink | `#242326` | Primary text and structural contrast |
| Antique Amber | `#D4A64C` | Awards, milestones, reveals, exploration prompts, special share moments |
| Muted Sage | `#92A895` | Completion, watched and progress states, calm utility indicators |
| Midnight | `#19242D` | Reserved. Future dark companion for poster-heavy surfaces. **Not built in v1.** |

### Typography

**DM Serif Display** for the wordmark, display moments, ranking reveals, editorial headers, and high-value share cards. **Inter** for navigation, buttons, metadata, feeds, settings, and functional UI.

### Voice

Primary voice **Curious Collector**: warm, simple, observant, personal, lightly playful. Secondary voice **Playful Explorer**, used only for awards, milestones, notifications, recaps, discovery prompts, and share moments where the product has earned more energy.

| Surface | Preferred | Avoid |
|---|---|---|
| Bucket prompt | "How was it?" | "Rate this film" |
| Comparison | "Which did you like more?" | "Which film is objectively better?" |
| Ranking result | "Where does it land?" / "8.7." | Calibration language, and any claim the number describes the film rather than the user's ordering |
| Match | "92% match · 143 shared" | Similarity coefficients |
| Recommendation | "Try this next." | Algorithm terminology |
| Unranked library | "142 ranked · 380 logged" | "380 remaining", progress bars toward 100% |
| Share prompt | "Share your top 10." | "Spam your friends" |
| Offline state | "Saved on this device. We'll sync when you're online." | Silent failure, or implying server completion |
| Coming soon | "Go deeper into your taste." | Any price, urgency, or implication that payment is available |

### Design direction — Recommended

Derived from the brand system above at founder instruction. See decision log §12.

| Area | Direction |
|---|---|
| Density | Airy on onboarding, comparison, reveal, and share surfaces. Efficient rows on Rankings and Search. |
| Emphasis | Poster-dominant on content surfaces; typographic on reveals, milestones, and share cards. |
| Tone | Restrained by default. Playful only where Antique Amber appears. |
| Data display | Minimal in v1. One modest stats block on Profile. |
| Theme | Light only. **Amended 2026-08-15:** the base surface is Paper `#FBF8F4` and Parchment is the warm accent above it, because Parchment is chromatic and left artwork no headroom on a poster-heavy screen. Tokens structured so a Midnight dark theme is purely additive later. |
| Corner radius | 12px cards, 8px inputs, full-round for avatars only. No pill buttons. |
| Motion | Minimal, with one exception: the ranking reveal earns real animation. |

### Reference discipline — Required

**Apple TV, Apple Wallet, and Open** inform visual and design language. **Beli, Spotify, Cash App, Strava, and Letterboxd** inform interaction flows only; their visual language is explicitly not a model. Reference material lives in a git-ignored `design-references/` directory; only the specific screens being designed against are committed, resized, under `docs/design/references/`.

### Brand production — Required

The twelve existing SVGs match the color system but are **not production-ready**: they use live text with a remote Google Fonts `@import`, which fails silently in an app bundle, a locally rendered share card, and a server-rendered Open Graph image. Before any store submission or share-card work: outline the type, remove the font import, and produce a square icon-safe mark. The two-overlapping-film-frames device is the correct starting point.

### Brand clearance — Hard Gate

Domain secured. Before public launch: App Store and Google Play name availability, plus a knockout trademark search. See `open-questions.md` HG-3.

---

## 6. Core product loops

### A. Ranking loop

1. User searches for a movie or TV series.
2. For TV, the user selects a season. The season is the rankable unit.
3. User marks it watched or completed.
4. User chooses a bucket: **I liked it**, **It was fine**, or **I didn’t like it**.
5. The app asks a small number of pairwise comparisons **against already-ranked titles in that same bucket**.
6. The title is inserted at an exact position and the placement is revealed.
7. The activity becomes eligible for the feed and updates match and recommendation inputs.

> A title may stop at step 4. Bucketing without comparing produces a **Logged** title. See §11.

### B. Social discovery loop

1. User opens People or the leaderboard.
2. The app highlights prolific rankers with match score and overlap count.
3. User opens a high-match profile and inspects top titles, recent activity, and unseen favorites.
4. User follows.
5. Future activity appears in the feed and improves recommendation coverage.

### C. Recommendation loop

1. The system identifies users and titles with meaningful overlap.
2. It combines social similarity, content similarity, bucket signal, freshness, and confidence.
3. It filters out watched, dismissed, repetitive, and overly dominant popular titles.
4. Recommendations appear with concise evidence such as "3 high-match users loved this."
5. Watchlist additions, dismissals, and later rankings feed back in.

### D. Social acknowledgment loop

1. A user ranks a title, completes a milestone, or adds to a list.
2. The activity appears in followers' chronological feeds.
3. A follower reacts.
4. The original user is notified that someone reacted.
5. Recognition drives return visits without requiring anyone to write anything.

### E. Watch-tagging loop

1. While logging a watch, the user taps to tag who they watched with.
2. Tagging is limited to people they follow or who follow them.
3. If the person is not on Bingd, the flow offers **Invite them** and drops into the invitation flow.
4. Tagged users are notified and may remove the tag.
5. The social fact of the viewing is captured, and every movie night becomes an invitation moment.

### F. Outward sharing loop

1. A user reaches a meaningful artifact: a rank, top set, list, profile, or milestone.
2. The app shows a branded preview with a privacy check and optional handle visibility.
3. The native share sheet sends an image, a canonical HTTPS link, or both.
4. The recipient opens the installed app through a verified link, or reaches a useful web page.
5. Bingd measures link opens and downstream activation, never claiming a post was published.

> **As built — 2026-09-02. A content share carries one link, and it is the content's.**
>
> Sharing a title off Bingd used to mint the sharer's reusable invitation link and append
> `Join me on bingd. https://bingd.app/i/<token>` underneath the title URL. It was two
> loops in one message: F above, with G stapled to it.
>
> **That is removed, and the rule is now explicit: loop F and loop G never share a
> payload.** A title share sends `https://bingd.app/title/<id>` and a profile share sends
> `https://bingd.app/u/<handle>`, each on its own, with no invitation URL, no referral
> token, no second call to action and no sender identity. An invitation link appears in
> exactly one place — a deliberate tap on **Invite friends** (loop G, `InviteFriendsButton`).
>
> The reasoning is a product principle rather than a tidiness one. Somebody sending a
> friend a film is vouching for the film; a recruitment link they did not choose to attach
> turns their recommendation into an advertisement sent in their name, and the person who
> notices that is the person who stops sharing. Trust in the sender **is** the loop.
>
> The acquisition step is not lost — it moves one step later and to the person it is
> actually for. A recipient without the app taps the title link, `bingd.app` serves the
> generic install page, and they install and tap the same link again. See
> [`../architecture/web-deployment.md`](../architecture/web-deployment.md).
>
> **What this costs, stated plainly:** an ordinary title or profile share is not
> attributable to its sender. That is accepted. No first-party referral token is attached
> to content links and no attribution model exists for them.

### G. Direct invitation loop

1. User taps Invite Friends from onboarding completion, People, Profile, Settings, or the tagging flow.
2. Bingd creates or reuses the user's personal invitation token and prepares a short branded message plus a canonical link.
3. The user opens the share sheet or copies the link or code.
4. An installed recipient opens an invitation screen. A recipient without the app reaches a lightweight web page with public-safe inviter context, store actions, and the short code.
5. After sign-up, the recipient explicitly accepts, which creates a follow to the inviter — and, since 2026-09-08, a follow from the inviter back to them (§17, §A7).
6. The inviter is notified that they joined — unless the recipient already followed them and no request of the inviter's was answered, in which case nothing new is filed (§26.13 clause 7).

### H. Monetization loop — Provisional, not active in v1

1. The user builds a meaningful free collection and experiences real value.
2. The user reaches a context where a Pro capability is relevant.
3. **During public alpha**, a clearly labeled non-paid *Coming soon* note may appear, only after core value and never with a price.
4. **During paid beta only**, the same trigger may open a real contextual paywall.

---

## 7. Information architecture and navigation

### Primary areas

| Area | Purpose | Key elements |
|---|---|---|
| Feed | Social activity and lightweight discovery | Ranks, watches, list adds, milestones; chronological; reactions; tags visible |
| Collection | The user's own working surface | Ranked (Movies / TV Seasons), Logged, Watchlist, Lists; title search in the header |
| **+** (center action) | Log and rank | Search, mark watched, choose bucket, tag people, compare |
| Recommendations | Instant personalized suggestions | Guarded slate, explanations, add to watchlist, dismiss |
| Profile | Public identity and social standing | Basic stats, top of the ranking, **Watchlist**, match, leaderboard, followers and following, people search, invite entry point, settings |
| Settings | Account, privacy, notifications, offline state | Invite Friends, privacy toggle, notification preferences, data export, cache and sync status, account deletion |

> **Decided 2026-08-13, superseding Provisional INF-4.** Five tabs: **Feed, Collection, +, Recommendations, Profile.** The collection gets a top-level tab rather than sitting inside Profile, because it is the surface a user returns to daily and the artifact the product exists to produce; Profile stays the public-facing identity page. There is no Search tab — searching for a title is how you log one, so the center **+** and title search are the same entry point, with a header affordance on Feed and Collection. People search lives in Profile and the invite flow. Sharing appears contextually on artifacts, never as a tab. Reasoning and evidence in `../design/screens.md` §2.
>
> **Renamed from v0.5.** The area formerly called "Settings / Subscription" is now **Settings**. Plan management and restore are paid-beta-only and do not exist in v1.

> ### As built — 2026-08-19: the centre tab is **Search**
>
> **Five tabs: Feed · Collection · Search · For you · Profile.** The founder renamed the centre tab from **+** to **Search**, and the sentence above beginning "There is no Search tab" is stale.
>
> The reasoning is that the surface is where you *find* something — a title **or a member** — and logging is what happens after you have chosen one. Calling it Log named the second step and hid the first, which is also why member discovery had been sitting behind a chip nobody had a reason to press. The icon moved with the label: a `+` under the word Search describes neither. The route is still `log`; renaming a file to match a label is a deep-link and history change bought for nothing.
>
> **Search returns Titles and Members as grouped sections, not as a filtered list.**
>
> - The three filter chips — **All · Movies · TV** — narrow **titles only**. Members are a different kind of thing and were never narrowed by them, so a fourth "Users" chip made one control mean two things.
> - **Titles stay dominant** (founder addendum, 2026-08-16). Members appear when somebody's handle or display name is actually *started* by the query, three at a time, with **See all** lifting the display cap in place. See all is not a route and cannot fail: everything it reveals is already in hand.
> - **`@` raises Members without suppressing Titles.** Typing `@suraj` means "the member suraj" and passes the relevance gate outright — it is a hint, not a mode, and the title results stay on screen.
>
> **Private accounts are discoverable by identity; their collections stay gated.** `20260819000100` built an identity-only profile surface for exactly this: somebody can be found by handle or name, and can be sent a follow request, without any of their ratings, collection, notes or activity being readable. Being unfindable is not what "private" was ever supposed to mean, and an account nobody can find cannot be followed.
>
> **People and actor search is deferred** — see [`deferred-roadmap.md`](./deferred-roadmap.md) §1. The person detail page exists and is reached only from a cast strip.

> ### As built — 2026-08-26: **For you** holds titles *and* people
>
> Still five tabs. What changed is inside one of them: For you's category selector — the
> dropdown that already chose between Movies and TV shows — offers a third option.
>
> > **Revised the same day, and this is the shipping shape.** People arrived first as a
> > separate **`[ Titles ] [ People ]`** segmented control *above* the category selector,
> > which left the header carrying two stacked controls: the reader had to work out that
> > the top one chose a kind of thing and the bottom one chose a category of whatever the
> > top one had chosen. It is one question — what am I looking at — so it is one control.
> > The segmented control is removed; **no second selector, and no extra tab row.**
>
> **The For you selector, in full: `Movies` · `TV shows` · `People`.** "TV shows" rather
> than Collection's "TV seasons" because this wall holds series — TMDB answers "similar"
> about a show and never about one of its seasons — and it is a label override on the
> shared control rather than a second control. Collection keeps its own two options, its
> own label, and its own remembered preference; For You's selection is per-visit and is
> deliberately not persisted.
>
> Everything the tab already was — the wall, the filters, Sent to you, the
> recommendation-requests alert — is what Movies and TV shows show, unchanged. Those
> controls are title-only and are not drawn under People, where they would mean nothing.
>
> **People is not a sixth tab and not a Feed insertion.** It is the same question the tab
> already asks — what next — whose honest answer is sometimes a film and sometimes a
> person. Five tabs is the width of the bar, and a "people you may know" card interleaved
> with real activity turns the Feed into a place where the app talks about strangers.
>
> This is also where member discovery finally has somewhere to *lead*. Search finds a
> member you can already name; People is for the ones you cannot. The specification is
> PRD §13 As-built; the row is an avatar, a name, a handle, one line of context and a
> Follow control, and nothing else.
>
> **And, since 2026-09-07, somewhere to lead *from*.** Two surfaces send an isolated
> account here directly: the end of onboarding (its second action, **Find people**) and the
> empty Feed (its one action). Both arrive on the For You tab with `show=people`
> (`PEOPLE_DISCOVERY` in `lib/routes.ts`), which the screen consumes on arrival the way the
> profile tab consumes its `awards` parameter — so a mounted tab opens on People too, and
> choosing Movies afterwards is not undone by a value still in the URL. People remains a
> state of this tab, not a screen; nothing was duplicated.

> ### As built — 2026-08-27: Search compacts into its header, **People** is a chip, and profile stats open
>
> Three navigation changes from the external-beta polish tranche, all founder-requested
> from physical device use.
>
> **The search field lives in the brand header row.** Search had spent two rows of chrome
> — the bingd header, then a separate full-width field — above every result. The field
> now sits beside the wordmark in the same compact header treatment the other tabs give
> their controls. Nothing below it changes.
>
> **The filter row is `All · Movies · TV · People`.** The 2026-08-19 block above rules out
> a fourth chip, and the chip it ruled out is not this one: `users` sat among three
> *title* filters while members were interleaved into the same list, so one control meant
> two things. People is not a narrowing of titles — choosing it shows the member section
> alone, and because the press itself is the statement of intent the relevance gate exists
> to infer, the gate is lifted there: every display-name and @handle match shows, no
> three-at-a-time cap. **All** still interleaves as before, members above titles, gate and
> cap intact, so a plain title search looks exactly as it did.
>
> **The section is titled "People", no longer "Members".** The founder spent the word on
> accounts — it is already the For You category — and one surface using it differently
> was the inconsistency. The future actor-and-director search will need its own label;
> recorded against [`deferred-roadmap.md`](./deferred-roadmap.md) §1.
>
> **A profile's Movies and TV seasons counts are controls.** On somebody's profile the two
> collection stats were claims the reader could not check — Top Ranked shows six titles
> and the counts assert the rest. Tapping either opens a sheet listing every title that
> person has **ranked** in that category, most recently added first (`created_at`, not
> rank position). The read is `rankings` under `rankings_read`, the same policy that
> produced the counts, so the sheet can never show a title the counts did not admit;
> logged-but-unranked titles, notes and watch dates stay owner-only (§22).
>
> *(Superseded in part on 2026-08-29: the sheet is still what the counts open, and the
> privacy sentence stands, but it lists **rank order** rather than newest-first and is
> also reached from a **See all** beside Top ranked. See the block below.)*

> ### As built — 2026-08-29: **See all**, and browsing somebody's ranking in their order
>
> A profile showed the best of a collection — Top ranked's wall of six — and nothing
> beyond it. Browsing the rest of somebody's ranking is the social use that wall implies,
> and the founder's decision is to answer it in the app: an authenticated, **read-only**
> ranked list. It is not a public web page, not an SEO route, not a second Collection, and
> not access to anybody's watchlist, notes, reviews, companions or watch dates.
>
> **One surface, not a new one.** The ranked-count sheet above already listed a person's
> whole ranked collection with the right privacy; what it had wrong for this purpose was
> the order. So See all opens **that** sheet rather than a parallel screen, and the sheet
> now lists in **canonical rank order within the category**, with the ordinal drawn —
> without it a rank-ordered list is indistinguishable from an arbitrary one — and the
> owner's score in the badge every other list uses. Recency ordering is gone rather than
> kept beside it.
>
> **See all appears only where there is more to see**, which is more ranked titles in that
> category than the wall of six already shows; otherwise no control is drawn, because one
> that opens a list of exactly the titles above it is a dead end. It follows the wall's own
> Movies / TV filter, and under **All** — which is deliberately not one ordered list,
> since a position only means anything inside its category (§11) — it opens whichever half
> has more to show, Movies first.
>
> **On the reader's own profile tab, See all goes to the Collection**, which is the
> editable screen and already exists. A read-only sheet over their own ranking could only
> ever do less, and two self-collection surfaces is the outcome this decision exists to
> avoid. The ranked *stat* still opens the sheet there, because that control is explaining
> a number rather than offering somewhere to go.
>
> **It costs no new request while the profile's own read is fresh.** The sheet reads
> `useRankedCollection` — the query the profile behind it already ran to build the wall,
> same key and same cache entry — and the second, sheet-only read of `rankings` it
> replaced is gone rather than left beside it. It is not free for ever: the global
> `staleTime` is 60s, so a reader who spends a minute on a profile before opening the list
> pays one refetch. Only the category actually on screen is enabled, so that is one and
> not two; the other loads when it is switched to.
>
> **The render is capped at 200 rows** and says so when it cuts. *(2026-08-29: the sentence it says is "Showing 200 of N." rather than "their top 200", which stopped being true when the sheet gained orders that are not rank.)* The read is not capped —
> the whole category is what the bands and the scores are computed from — but this is a
> `ScrollView` and every row it holds is mounted at once, which is what the 200-row server
> page it replaced was already bounding. A virtualised list is not available here:
> `FollowListSheet` records that a `FlatList` inside a `maxHeight: 90%` container measures
> to zero.
> That query is keyset-paginated on `media_item_id` rather than on `position`, because
> inserting a ranking shifts every position below it and a position cursor can be moved
> out from under the read by a concurrent ranking session; pages therefore cannot
> duplicate or drop a row, and rank order is applied to the assembled list. Scores are the
> profile owner's, computed against their whole band rather than the slice on screen, and
> nothing on the screen reads the viewer's own collection — so one person's number can
> never be drawn beside another person's name. Seasons carry the canonical compact name.
>
> **Privacy is the reading, unchanged**: `rankings_read` decides, the profile above refuses
> first for an unapproved viewer of a private account, and a block overrides everything.
> No filters beyond Movies / TV were added — no genre, language, decade, score range,
> sorting or search — because rank order is the point of the screen.

> ### As built — 2026-08-27 (second pass): Search is one list under its own header row, and the visible category is **TV**
>
> The final visual-polish tranche before the external beta, all founder-requested from
> physical device use. Two of the three paragraphs in the block above are superseded by
> it; the People-chip paragraph stands.
>
> **The search field sits on its own row under the brand row.** The compaction into the
> brand header row crowded the bingd lockup; the correction is the cross-tab header
> rhythm — row one is the brand, row two is the screen's acting control, the same
> position the category selector holds on For You and Collection. Results begin
> normally underneath.
>
> **Search returns one continuous list, not grouped sections.** The 2026-08-19 "grouped
> sections" shape sectioned People while leaving Movies and TV unsectioned, which was
> the inconsistency. The contract is now: **query → one list → chips narrow it.** Under
> `All` the two sources merge deterministically — people first in the member search's
> own order, then titles in the catalogue's — with no "People", "Movies" or "TV"
> headings anywhere; `Movies` and `TV` are the same surface narrowed to those titles,
> and `People` is the same surface narrowed to members (gate lifted, no cap, as the
> block above decided). The relevance gate, the three-person preview and See all
> survive under `All`; See all is now a row in the list rather than a section action,
> and still is not a route. A row states its own kind — round avatar and @handle
> against poster and metadata — rather than a heading stating it for a block. People
> search continues to match display name and @handle.
>
> **The user-facing category label is "TV", no longer "TV seasons".** Everywhere the
> app names the category — the Collection selector, profile stat and its sheet, Top
> Ranked filter, goals, award breakdown headings, `#N in TV` placements, the Search
> chip that already said it — the word is **TV**. This is display terminology only:
> **individual seasons remain the canonical watched/ranked objects** (§1, §9, §11 are
> unchanged and still govern), `tv_seasons` remains the schema/RPC/analytics word, and
> sentences that *count* the unit still say seasons — "12 of 52 seasons" under a goal,
> "Watch 15 TV seasons" on an award — because seasons are what is being counted. For
> You's selector alone still says "TV shows", for the reason the 2026-08-26 block
> gives: that wall genuinely holds series.

---

## 8. Scope by product stage

### Must have for public alpha (v1)

- Account creation and sign-in: email one-time code, **Sign in with Apple (required on iOS)**, and Google.
- TMDB-backed movie, series, and season search and detail through the Bingd backend.
- Watched and completed state, watchlist, and separate Movies and TV Seasons rankings.
- **Three-bucket rating** followed by pairwise comparison within the bucket.
- **Logged and Ranked collection states**, with a quiet path from one to the other.
- **Letterboxd import** from uploaded export files, with matching preview, bucket auto-mapping, and a post-import anchor session. *(**As built 2026-09-23:** no bucket auto-mapping, since a star is never a bucket, and no separate anchor session: imported titles are ranked in the Unified Backlog. Lists are not imported (T6c, deferred).)*
- User profiles, one-way follow and unfollow, chronological feed, people discovery and leaderboard, match score.
- **Reactions** on feed activity.
- **Watch tagging** of Bingd users, with the invite hand-off for non-users.
- **Notification system**: events, in-app inbox, per-category preferences. Push built and credentialed but **delivery flagged off**. *(As built: there is no delivery flag. Push was built on 2026-08-24 and is gated on a production binary and founder credentials — §15 As-built, §27 items 5–7.)*
- Automatic recommendations from collaborative, content, and bucket signals with cold-start fallback and the full guardrail set.
- Custom lists. *(**Corrected 2026-09-20.** This read "with the **three-list limit enforced**". It is not, and was decided not to be before a line of Lists was written: the three-list cap is hypothetical — measured on every creation and never enforced, shown or branched on — and the only enforced count is a 100-list sanity ceiling. See `lists-prd.md` §P.1 and §M, and the same correction at §20's tier matrix.)*
- A central capability resolver supporting `base_free` and `alpha_early_access`, with backend enforcement and no billing code.
- Recommendation impression history, feedback events, and quality-guardrail tests.
- Native sharing for title rank, top set, profile, and public list, with canonical links and a working web fallback. **Top 10 is the polished artifact.**
- A dedicated Invite Friends flow with a reusable personal token, short code, deep link, no-app landing page, explicit acceptance, and abuse controls.
- Offline read access to own collection plus the narrow queued-write set.
- Privacy controls, blocking, reporting, and account deletion.
- Separate non-production and production environments, source control, automated checks, product analytics, and crash monitoring.

### Should have for early traction

Shareable match cards, recommendation cards, milestone and recap cards. Full share-to-activation attribution reporting. Public web pages for profiles, lists, and titles. Ranking filters and search within personal rankings. Simple taste statistics and richer recommendation explanations. Friend-activity push notifications. The scheduled nudge, once push delivery is enabled. Metadata-cache dashboards.

### Defined now, activated at paid beta

RevenueCat, real store products, contextual paywalls, purchase, restore, manage plan, webhook entitlement sync, backend enforcement of paid capabilities. Monthly and annual products mapping to one logical Pro bundle.

### Mass market

Final pricing and localization. Staged store rollouts. Destination-specific sharing SDKs only where measured usage justifies them. Distribution scaling gated on Free-tier health.

### Deferred

Comments, DMs, discussion boards, and long-form reviews. Destination-specific social SDKs and inbound share extensions. Contact-book and social-network importing. Full offline-first sync and offline ranking replay. Full catalog mirror or image rehosting. LLM-generated recommendations or explanations. Algorithmic feed ranking, collaborative lists, episode-level ratings, whole-series ranking *(shipped 2026-11-12; see the current-product block)*. Lifetime access, multiple tiers, family plans, gifting, web checkout. Dark mode. Invite rewards. Tagging users who are not on Bingd.

> ### As built — 2026-08-19: three corrections to the staging above
>
> - **Comments shipped.** They are on feed activity, rate-limited, with their own notification type and category. The Deferred line is stale on that one word; DMs, discussion boards and long-form reviews remain deferred.
> - **Achievements shipped as Bingd Awards** (2026-08-18) and are no longer a backlog item. See §14's As-built block.
> - **An invite is referral and attribution, never permission to create an account.** Recorded here 2026-08-25 because the opposite is a natural thing to assume from a beta whose whole shape is invitations, and assuming it produces engineering work that should not exist. There is **no app-level invite-admission gate today** — `create_profile` requires no token, and nothing in the schema conditions account creation on an invitation. What limits who can sign up during the beta is entirely **distribution**: TestFlight and a Play closed test. Public store availability therefore opens ordinary account creation on its own, with no "remove the invite gate" task to do, because there is no gate to remove. What an invite carries is the connection: who brought you, and the follow that follows from it.
> - *(Superseded: the Letterboxd importer was built and has been in production since 2026-09-14, and IMDb import since 2026-11-12; see the 2026-11-20 current-product block. The bullet is kept as the 2026-08-19 record.)* **Letterboxd import was listed as a v1 must-have, has not been built, and is no longer a release gate.** No import screen, no CSV parser, no matching pipeline. **Deprioritized 2026-08-23**: it gates neither the friend beta nor either initial store release. The cohort is building collections by hand, which is the behaviour the beta exists to observe and which an importer would erase. §12 keeps the full specification; `deferred-roadmap.md` §20 holds the staging decision.
>
> Everything else this document calls Deferred is still deferred. The canonical register, with the reasoning and the revisit trigger for each, is [`deferred-roadmap.md`](./deferred-roadmap.md).

---

## 9. Key user flows

### Onboarding

1. Create an account and choose a username and display name. Date of birth is captured for the 13+ gate.
2. One sentence of explanation: "Keep what you watch. Rank what you love. Find what's next."
3. Seed taste by one of three paths, presented without preference:
   - Tap 8–15 titles you have seen from a guided set of ~40.
   - Search directly.
   - **Import a Letterboxd export.**
4. Run enough comparisons to produce a first ranking and demonstrate the payoff. For import, this is the anchor session in §12.
5. Reveal the first ranking. **Only then** prompt the user to inspect a match, follow someone, or invite a friend.
6. Request notification permission only after the first successful invite or follow — never at first launch.

> **Required.** No Early Access label, *Coming soon* note, or premium message may appear before the first ranking reveal.

> ### As built — 2026-09-07: the first minute says what a score is, and where the people are
>
> Two comprehension gaps from the pre-GTM product audit, closed with copy and one
> parameter rather than a redesign. Neither touches ranking math, score derivation or the
> five-film mechanic.
>
> **The score is explained before the first one appears, and once more under it.** A
> stranger's first liked film reveals `10.0` and `#1 in Movies`, and their second ranking
> moves it — which §10's "a score moves when the list moves" has always required and
> nothing on screen had ever said. Build your taste now reads *"…not from stars. Each one
> gets a score from where it lands, and that score can move as you rank more."*, and
> onboarding's reveals carry one quiet line, *"Your score comes from where this lands in
> your rankings. It can move as you rank more."* The reveal condition is the surface the
> sheet already carries for analytics (`onboarding`), not a persisted first-reveal flag;
> an established reader's reveals are unchanged. [`screens.md`](../design/screens.md)
> §3–§4.
>
> **Amended 2026-09-09 (physical build 9).** The first-run flow no longer draws a reveal
> per title — it is one loop of pick and rank, five times, and *Your First Five* is where
> a score is first seen. So the quiet line has one fewer surface, and the sentence it says
> is now made by *Your First Five*'s own copy instead. Everything above still holds for
> every reveal outside onboarding, which is every reveal in the app.
>
> **Step 5's "follow someone" has a door.** The summary's second action is **Find
> people** (replacing *See my collection*, which the bar already offers permanently), and
> it lands on For You opened on People — the existing discovery surface, reached by a
> parameter on the existing tab (`PEOPLE_DISCOVERY`). The empty Feed offers the same
> action to the same place. No Everyone feed, no contacts import, no sixth tab; §13
> As-built still holds.
>
> **A brand-new account is not stranded on the Feed by a slow first-run check.** The
> check is bounded at four seconds and a timeout answers "not needed", which is right for
> the population and wrong for the one account that `create_profile` has just answered
> `created` for. That screen now seeds the check's cache with `needed: true` on `created`
> only — the same answer two counts would give, without the round trips or the deadline.
> The residual: a new account signing in on a *second* device whose counts time out still
> lands on the Feed for that session and is asked again on the next launch, exactly as
> before ([`deferred-roadmap.md`](./deferred-roadmap.md) §58).

### Log and rank a title

1. Search and select. Global search requires connectivity; the cached own collection remains searchable offline.
2. Tap Watched.
3. Choose a bucket: I liked it / It was fine / I didn’t like it.
4. Optionally capture the watch date, a lightweight note, and **who you watched with**.
5. Either compare now, or stop here and leave the title **Logged**.
6. If comparing: a short sequence of comparisons within the bucket, then the placement reveal.
7. Optionally share the placement.

### Log and rank TV

1. Search and select the series.
2. The series page lists seasons with progress.
3. Rank the season. **Ranking a season is the claim that it was watched** — the "How was it?" that opens the flow says so, and there is no separate Completed step (decided 2026-08-24, superseding an earlier rule that was never enforced anywhere in the build).
4. Bucket and compare the season against other ranked TV seasons in the same bucket.
5. The series page aggregates progress and all ranked seasons.

### Import from Letterboxd

See §12 for the full specification.

### Invite a friend

1. Tap Invite Friends, or attempt to tag someone who is not on Bingd.
2. Bingd creates or reuses the user's personal invitation token. Creating or refreshing requires connectivity.
3. Preview the message and the public-safe inviter context. Private data is never included.
4. Open the share sheet, or copy the invite link or short code.
5. The recipient opens the installed app or a no-install web page. After account creation they explicitly accept.
6. Acceptance creates a follow to the inviter, or a follow request if the inviter is private, **and a follow from the inviter back to the recipient** (§A7, 2026-09-08).
7. The inviter is notified that they joined, and there is no Follow back to press: the relationship already exists. The one acceptance that files them nothing is a recipient who already followed them, where the news was delivered at the time (§26.13 clause 7).

### Share a ranking or list

1. Tap Share from a rank result, ranking view, list, or profile.
2. Choose an allowed card format and preview exactly what will leave the app.
3. Confirm privacy: include or hide handle; private notes excluded; sharing blocked when the underlying artifact is private.
4. Bingd renders the card locally and attaches a canonical link when the content is synced and permitted.
5. The share sheet opens.
6. On return, Bingd records that the sheet was opened. It does not claim a post was published.

### Open a shared link

1. Recipient taps a `bingd.app` link.
2. If Bingd is installed, a Universal Link or App Link opens the exact destination.
3. If not, a lightweight web page shows permitted content and store actions.
4. A first-party referral token records the origin without exposing private data.
5. After install, the recipient reopens the link or enters the short code.

> **As built — 2026-09-02.** Steps 1, 2, 3 and 5 are what happens. **Step 4 is not built
> and is not planned**, and the specification text above is stale rather than pending.
>
> Only `/i/<token>` carries an origin, because only an invitation *is* an origin: the
> token is in the path the sender chose to send, `record_invite_open` counts the page view,
> and redemption inside the app writes the attribution. Title and profile links carry no
> referral token at all — see the As-built block at §6F for why that is a decision and not
> an omission.
>
> Step 3 is one page, reused by every route: the bingd wordmark, an *Open in bingd.*
> button, the install action for the visitor's platform, and two app screenshots.
>
> **Revised 2026-09-03: it now shows the permitted content, and "permitted" is the whole
> of the rule.** A `/title/<id>` page names the film or season, its year and its poster. A
> `/u/<handle>` page names a public account, its display name, handle and avatar. Both are
> read in the browser under the same RLS the app obeys: `media_items` is world readable and
> always has been, and `profiles` answers a signed-out reader with `visibility = 'public'
> and status = 'active'` accounts only. A private account returns zero rows and the page
> keeps its generic line, without ever learning which case it was.
>
> The paragraph this replaces said a page resolving a profile "would be a way to read an
> account from outside every visibility rule in the app". That was the right instinct and
> the wrong fact: the visibility rule *is* what answers, and it answers the web exactly as
> it answers a signed-out reader in the app.
>
> What the page still does not show is anything anybody **did**: no ranking, no score, no
> watch history, no bio, and never the sender. Those are `can_i_view`-bounded reads that
> correctly return nothing here, and showing them would need a privileged path this page
> does not have.
>
> Step 5 is the manual continuation, and it is the only one there is: the token does not
> survive a store install. See `deferred-roadmap.md` §7.

---

## 10. Ranking system

### Objective

Produce a stable personal ordering with as few comparisons as practical, while keeping the interaction satisfying rather than computational.

### Two-step rating — Decided

Every rating begins with a bucket.

| Bucket | Band |
|---|---|
| **I liked it** | Top band |
| **It was fine** | Middle band |
| **I didn’t like it** | Bottom band |

**Buckets partition the ranking.** All *I liked it* titles rank above all *It was fine* titles, which rank above all *I didn’t like it* titles. A title cannot cross a band boundary without changing its bucket. Changing a bucket moves the title into the new band and re-runs comparisons there.

**Re-selecting the bucket a title already has re-ranks it inside that band.** It is not a no-op, and the founder's device test on 2026-08-21 is the record of why: a reader who re-opens a rating they have already given is saying the *position* is wrong, and the bucket is the only control they have to say it with. The bucket does not move; the position is discarded and comparisons run again within the same band, so the ordinal and the derived score may both change. Like a bucket change, it is destructive and is confirmed first.

This is the mechanism that keeps ranking cheap: comparisons only ever search within one band.

### Insertion — Recommended

- Binary insertion within the chosen bucket: compare against a midpoint title, move higher or lower, repeat.
- A band of *k* ranked titles resolves in at most `ceil(log2(k + 1))` comparisons. **A bucket of 64 needs at most 7; 256 needs at most 9.** *(Corrected 2026-08-13: this read "about 6" and "about 8", which were the figures for bands of 63 and 255. Inserting into a list of k items chooses between k + 1 gaps, not k. AC 26.3.4 already said 7 for a bucket of 64, so the two documents disagreed and the acceptance criterion was the one that was right.)*
- Manual reranking and recalibration remain available later without deleting viewing history.
- **Required:** pairwise insertion, manual reranking, and recalculation all require connectivity. No ranking mutation is ever placed in the offline outbox.

### Uncertainty policy — Decided for public alpha

- **Skip** re-anchors the comparison to a different title in the same bucket.
- **Back** returns to the previous comparison and lets the user change the answer.
- After **3 skips** on a single insertion, the title is placed at the midpoint of the remaining uncertainty range, and the user is told the position is adjustable from Rankings.
- **No ties.** Two titles never share a position. They may round to the same displayed score, which is fine and expected in a long band — but the underlying order is always total, because ties would contaminate match calculation, share cards, and every ranking query.

> ### Corrected 2026-08-30: **"Too tough" is the label on every comparison surface**
>
> Onboarding took the words "Too tough" back on 2026-08-28 while every other surface said
> "Skip", on the reasoning that the two readers are different people. The founder met the
> result on the device: onboarding said one thing, the Log tab said another, and the same
> control under the same two posters had two names.
>
> **The per-surface argument assumed something that is not true.** It held that a reader
> who has ranked two hundred titles *learnt* the button from the shorter word — but they
> learnt it in onboarding, under the other one, and every Rank again and every
> re-bucketing puts them back in front of it. A control the app cannot name consistently
> is one whose meaning the reader re-derives each time, and "Too tough" is the half that
> survives alone: it says why you are pressing it, which "Skip" never did.
>
> So the word is **Too tough** on onboarding, a first ranking, the normal Log ranking,
> Rank again, and every re-bucketing path that shows a comparison. All of them are the
> one `RankingSheet`, so this is one label rather than five. The longer word costs
> nothing: the control row divides into equal halves rather than hugging its labels, so
> Undo and Too tough are the same physical size either way.
>
> **One control, one call, one `rank_skip`.** The mechanism, the accessibility hint, the
> three-skip midpoint fallback, the session and the server-owned no-repeat guarantee are
> identical from every surface, and onboarding has no placement algorithm of its own —
> its comparisons are the real `RankingSheet` driving the real
> `rank_start`/`rank_answer` session. The RPC keeps the name `rank_skip`: this is a copy
> contract, not a reason to rename a function an un-relaunched build still calls.
>
> It was **not** implemented as a second control. Beli offers "Too tough" and "Skip"
> separately and both call the same thing; two buttons with one effect is a decision the
> reader has to make for no reason.
>
> **Nothing is said about it at the end.** The reveal drew "You skipped a few, so this is
> an estimate. You can move it from Rankings." whenever the placement came back
> `adjustable`. That sentence appeared only for the people who used the affordance,
> turning the one control that keeps a ranking honest into something the reward screen
> apologised for — and it landed on somebody who had just finished their first ranking.
> It is removed and not replaced.
>
> The placement itself is unchanged: `adjustable` still comes back, the uncertainty-safe
> midpoint still produces it, the three-skip cap still fires first, and nothing invents a
> comparison, a tie or a winner to fill the gap. The reveal claims no more precision than
> it did — it states the score and the placement, as it does for every other ranking, and
> the title is as movable from Rankings as any other.
>
> **A pair is never offered twice in one session**, which is the server's guarantee and
> not the label's: `_rank_offer` refuses every title the session has already shown
> (`ranking_sessions.seen_items`, `20260901000100`), so Too tough removes an opponent for
> the rest of that session from either surface. Back may re-display the comparison it is
> explicitly undoing, and a resume restores the one question that was on screen — both are
> the reader asking rather than being asked. A new session may reconsider the pair, which
> is what makes Rank again a real second opinion.

> ### As built 2026-09-22: **"Can't decide"** replaces "Too tough", and **Skip title** is a separate act
>
> Founder QA of the Unified Backlog. Beside the session's own skip, "Too tough" read as a
> second way to skip, so the label changed on every comparison surface. The mechanics above
> did not: it is the same `rank_skip`, the same three-skip midpoint, the same `adjustable`
> mark, and nothing invented. The session's **Skip title (left)** on a comparison (**Skip
> title** on *How was it?*) is a genuinely different act. It drops that title for the sitting
> and leaves it unranked, where Can't decide keeps placing the same title. The comparison
> view itself is the shared, spacious one that sizes its cards from the window.

### Display — Decided 2026-08-15

Show a **0–10 score with one decimal**, for example `8.7`. It is the primary ranking output everywhere a title appears: collection rows, the title page, the feed, the ranking reveal, and share cards.

The score is **derived, not stored**. Each bucket owns a fixed range, and a title's score is its position interpolated across the range of the band it sits in:

| Bucket | Range |
|---|---|
| I liked it | 10.0 → 7.0 |
| It was fine | 6.9 → 3.5 |
| I didn’t like it | 3.4 → 0.0 |

```
score = high - (rankInBand - 1) × (high - low) / max(bandSize - 1, 1)
```

A title alone in its band scores that band's high. Ranges do not overlap, so a bucket can always be read back off a score — which is what makes the number mean the same thing to the person who set it and the friend who sees it in a feed.

Three properties this is required to keep:

- **Comparisons are still the only source.** The score is a function of `rankings.position` and the band sizes, and a position is only ever written by a comparison session (§11). No rating, import, or estimate can produce one.
- **A score moves when the list moves.** Ranking a new title reflows the scores around it, because the number was always a statement about relative position. The interface never presents a score as a fixed property of the film. **Said to the reader since 2026-09-07:** the first reveal a reader meets states it under the score, and *Your First Five* says it in its own words at the end of onboarding (§9 As-built, amended 2026-09-09).
- **Scores are never aggregated across users.** There is no public average, no community score, and no per-title score on any surface that is not scoped to one person's list. Averaging would turn a personal ordering into the calibrated rating this product exists to avoid.

> **Required.** Do **not** display a 0–100 score or a percentile anywhere. The exact ordinal remains available as secondary detail on a title page, in the form `#18 of 142 in Movies` — with the denominator, because a bare ordinal is unreadable without it.
>
> **History.** Public alpha was specified as ordinal-only, and this section forbade a 0–10 score outright. Reversed by the founder on 2026-08-15; the reasoning is in §4.

> ### As built — 2026-08-29: the hero shows **at most one** rank line, and only for a top ten
>
> The founder's device showed `#17 in English`, and it was two mistakes in one line.
>
> **Language competed as a ranking dimension.** `heroRankFor` treated it as one more facet
> — "where does this sit among the titles sharing the attribute" — which is a true
> sentence and a useless one: the reader's own language is shared by almost everything
> they rank, so the line was a restatement of the overall ranking wearing a different
> noun. **Language is now not a dimension of this label at all**, and neither is release
> year, decade, runtime, certification or country. Genre is the only fallback.
>
> **And a placement outside the top ten was printed anyway.** The old third rule fell back
> to the bare overall position on the reasoning that hiding a real number was worse than
> showing it. That is what put a 17 on a hero: seventeenth out of everything is a
> statement about how much somebody has used the app, not about the film.
>
> The canonical rule, which is the founder's:
>
> 1. **Top ten overall** — `#4 in Movies`, `#2 in TV`. Movies and TV are separate rankings
>    (§11) and the label follows the one the title is actually in.
> 2. Otherwise the **best top-ten genre** — `#3 in Drama`.
> 3. Otherwise **nothing**, and no reserved gap: `PersonalState` draws no row for a null
>    ordinal.
>
> **Overall always beats genre, even when the genre number is smaller** — `#4 in Movies`
> wins over `#1 in Drama`, because the two are not comparable claims and a rule preferring
> the smaller number would show the narrower fact exactly when the broader one is
> strongest. Between genres the plain ordinal decides rather than the proportional
> strength the reveal's genre lines sort by, and ties break on the genre name ascending —
> the order `CANONICAL_GENRES` is already written in — so the label cannot flicker between
> two true answers across renders. `MIN_GENRE_SIZE` still applies underneath, so
> "#1 of 2 Westerns" never reaches the hero.
>
> This is a **display** rule and changes no ranking arithmetic: nothing here touches
> `rankings.position`, the score, the bands or the comparison session. The Collection's
> language filter is untouched — the reader asked for that slice — as are the reveal's
> genre lines, the leaderboard and analytics.

> ### As built — 2026-08-26: **Rank again** is another watch; **Change your rating** is a correction
>
> The Ranked menu offers two controls that both re-open comparisons, and until this pass
> the product had never said what distinguishes them. It does now, and the distinction is
> load-bearing rather than editorial: one of them is a viewing and the other is not.
>
> | | What the reader is saying | Feed activity |
> |---|---|---|
> | **Log another watch** (was *Rank again*, then *I watched it again*; renamed 2026-09-07) | I watched it again and I am placing it again | **one new** `title_ranked`, at completion |
> | **Edit ranking** (*Update your rating* until 2026-11-11; see the 2026-09-08 note below) | the opinion I recorded was wrong, or it is in the wrong place | **none** — the original activity stands |
>
> A **band change** — loved to fine — is an Update your rating and writes no activity
> either. Moving a title between bands is a correction to a rating, not a second viewing.
>
> > **As built — 2026-09-08: two rows, not three.** The menu carried *Rank it again*
> > (`rerank`), *Log another watch* (`again`) and *Change your rating* (`rebucket` or
> > `rerank`, decided by the band chooser). The first and third were **two doors into one
> > act**: both correct a rating already given, both leave `p_new_watch` false, both write
> > no activity, and they were separated only by whether the band chooser was skipped —
> > a mechanism, which is what the 2026-09-07 rename had already decided this menu must
> > stop exposing. The founder consolidated them into **Update your rating**.
> >
> > **The capability is intact.** *Update your rating* opens the log sheet's band chooser,
> > and a **different** band is `rank_rebucket` while the **same** band is
> > `rankAgain(newWatch: false)` — precisely the call *Rank it again* made directly. So a
> > reader can still change their band, and can still re-establish the placement of the
> > same watch, without logging a viewing they did not have. `rerank` is not removed; it
> > has one entry point instead of two.
> >
> > Nothing under the menu moved: no RPC, no argument, no migration, no ranking maths, and
> > no historical activity rewritten or de-duplicated.
>
> **Starting either one changes nothing anybody can see.** This is the founder's device
> finding and the contract that replaces the behaviour it found: until the new placement
> completes, the title keeps its score, its position, its band, its collection row, its
> review and its private note. Closing the sheet, navigating away, cancelling, losing the
> connection or killing the app leaves the ranking exactly as it was, and no temporary
> unranked state is ever visible in Collection, on a profile or on a title page.
>
> Before `20260826000500` both controls destroyed the old position the instant the sheet
> opened — the server unranked and then opened a session, in one committed transaction —
> so a reader who opened Rank again and changed their mind lost the ranking they had.
>
> **What a second watch does not create, in v1.** One current note per title, for good
> — shown as a review while it is shared. Ranking a title again does not clear it and
> does not create a second review object; the post-rank *Add more details* (renamed from
> *Finish your log*, 2026-08-27 — the ranking is already complete, and everything behind
> the button is optional enrichment) reopens the same note where writing already exists.
> Historical review objects — a review per watch — are deferred, not built
> ([`deferred-roadmap.md`](./deferred-roadmap.md) §19 for the schema, §22 for the
> reading surface).
>
> **Retries cannot duplicate.** Every ranking RPC carries an operation id
> (`20260825000200`), so a completion whose reply is lost and is pressed again is
> answered from the ledger: the same position, the same score, and no second activity.

> **A ranking activity is a snapshot — founder decision 2026-09-07.** The score a
> `title_ranked` activity shows is the score that was announced for *that* watch, written
> into the event's payload at completion, and it is never rewritten. An *Update your rating*
> later can move the title to a different score in the
> Collection and on the title page — 8.3 in the feed, 8.6 on the title — and that is
> correct, not drift: the feed says what was announced, the Collection says what is held
> now. Two invariants carry it. **A correction never creates a feed post**, which is what
> makes the snapshot honest (a post per correction would be a duplicate of an act that did
> not happen); **an explicit rewatch may**, because it is a new watch with its own score.
> Both are `watch-again.test.mjs`. No migration rewrites historic feed scores, deliberately.
>
> **As built 2026-09-23.** `20261002000100` (#189) briefly made every card read the live
> score. #196 restored the snapshot with one canonical refinement (`20261015000100`,
> `20261016000100`): **earlier watches' posts are frozen**, and a pure correction updates
> **only the most recently logged watch's** post. See `behavioural-contract.md` §1.2–1.3.

> ### Current state — 2026-09-26, `9d9683a`: how a ranking session ends
>
> - **Ordinal is canonical.** `rankings.position` within a category is the truth, and the score
>   is derived from it (Display, above). Nothing changed here.
> - **Unranked (backlog) sittings** (`ranking.backlog_enabled`, on in production). Each sitting
>   deals seen-but-unranked titles one at a time, and a placement left mid-comparison resumes
>   with its answers. **Done** in the header shows a summary (`RankedSummary`) of only the
>   titles that sitting completed: poster, title, `#N in Movies` and score. *Keep ranking*
>   continues the same sitting; the summary's own Done (or the queue running out, or Close)
>   ends it. If nothing was completed, header Done exits silently. The sitting posts **one**
>   grouped Feed activity when it ends, described in §14.
> - **Refine** (`ranking.refine_enabled`: **off in production**, on in staging) ends on the same
>   summary and posts nothing to the Feed.
> - **Ranking an already-seen title creates no watch event**, on any path. A ranking date is
>   never a watch date.

### Open and provisional

| Status | Item |
|---|---|
| Provisional | Whether the three bucket labels read correctly to real users |
| **Decided 2026-08-26** | ~~How rewatches and changed opinions trigger recalibration~~ — Rank again re-runs comparisons and counts as a watch; Change your rating re-runs them and does not. See the As-built block above. |
| Provisional | Anchor-selection strategy within a bucket |
| Deferred | Offline ranking edits and multi-device ranking conflict resolution |

---

### As built — 2026-08-29: a pair you are not asked to call twice (`20260901000100`)

**The invariant: within one ranking session, the app never *asks* the same unordered pair twice.** The subject is fixed for the life of a session, so "this opponent, ever again" *is* the pair rule; `ranking_sessions.seen_items` is every title the session has offered and `_rank_offer` refuses all of them.

**Two paths return a pair already shown, both because the reader asked for it.** *Back* restores the previous frame and re-displays the comparison just answered — a Back that refused to show you what you are undoing would not be an undo — and a resume returns the comparison that was on screen when the reader left, which is one unanswered question restored rather than a second asking of it. Neither weakens the rule: answering a restored pivot goes through `rank_answer`, which offers through the same walk, so the next comparison *the app* picks still excludes everything seen. (Independent review 74 found this stated as an unqualified "never shown twice", which it is not.)

**What the founder found.** In onboarding: A versus B, *Too tough*, a different comparison, one answer, and A versus B again. It reproduces on a band of three, which is roughly what onboarding hands a new account.

**Why.** `rank_skip` walked outward from the midpoint skipping the first `band_skips` candidates, and reset `band_skips` whenever `[lo, hi)` changed — on the reasoning that a different band is a different set of candidates. Answering the substitute narrows the range, which resets the counter, and the new midpoint is the title that was skipped. The counter was per band; the reader's memory is per session, and so is the rule now. `band_skips`, `skip_lo` and `skip_hi` remain on the table, unwritten, with a comment saying why.

**Too tough means no evidence, and still does.** It has never written a comparison and it does not write one now — not a win, not a loss, and not a tie. The founder restated it in this pass because the alternative reading ("the titles are equal") is the one a fix could quietly introduce.

**When the walk runs dry**, which is a genuinely sparse band where every remaining opponent has been declined, the title is placed at the midpoint of the range its real answers established and the reveal says it is an estimate — the same resolution, and the same sentence, as the three-skip cap. **The cap is unchanged and still fires first.**

**Per session, deliberately.** A new session may reconsider a pair the last one skipped, which is what makes *Rank again* a second opinion rather than a replay.

**The narrowing is unaffected.** `rank_answer` narrows against the *stored* pivot rather than a recomputed midpoint, so comparing against the nearest unseen index instead of the exact midpoint costs a comparison or two on a skipped session and no correctness. In a session with no skips the midpoint is always unseen and the search is bit-for-bit what it was.

## 11. Collection model: Logged and Ranked

**Decided.** This section is new in v0.6 and resolves the central tension created by importing large libraries.

### The two states

| State | Means | Has a position? |
|---|---|---|
| **Logged** | The user has watched it. It may have a bucket, a watch date, a note, and tags. | No |
| **Ranked** | The user has compared it against other titles in its bucket. | Yes — an exact ordinal position, displayed as a 0–10 score (§10) |

A title moves from Logged to Ranked only by comparison. **There is no other path.**

### Why positions are never inferred

A star rating contains no ordering information. Twelve titles rated 4.0 have no order among themselves. Deriving positions from ratings would:

- Corrupt the match score, which is the product's differentiator. Matching people on fabricated orderings produces fabricated compatibility.
- Arbitrarily choose someone's `#1` from among their highest-rated titles — the single most emotionally loaded slot in the product.
- Put that guess on the Top 10 share card, which is the artifact chosen to optimize for recipient activation.

This is Principle 3 and it is not negotiable.

### What a bucket gives you without a position

A bucket is real partial ordering, not a placeholder. A *I liked it* title is known to rank above everything in *It was fine*. That is directly usable:

- **Recommendations use buckets as preference signal.** A user who imports 400 titles and ranks zero still receives meaningfully personalized recommendations on day one. This is the main reason imported ratings are mapped rather than discarded.
- **Exclusion works regardless of state.** Every Logged title is ineligible for recommendation, ranked or not.
- **Bucket agreement is a candidate match signal.** *Provisional* — not part of the v1 headline match number.

### Display rules — Required

- A Logged title displays its **bucket**, not a position and not `#—`.
- The profile and Rankings header read **"142 ranked · 380 logged"**.
- **Never** show a progress bar toward ranking everything, a "remaining" count, or any copy implying the collection is incomplete. A large Logged library is a normal resting state.

### The path from Logged to Ranked

- A quiet, dismissible card at the top of Rankings offering **"Rank 5 more"** with the count.
- The queue is ordered **highest bucket first**, so the part of the list the user cares about gets built first.
- The card goes quiet once the user has roughly **50 ranked titles**. It remains available but stops prompting.
- Any Logged title can be ranked directly from its detail page, in `ceil(log2(k + 1))` comparisons against its own band — five or six for the band sizes a real collection produces.

> **Current state (2026-09-26, `9d9683a`).** The card and queue above are replaced by the
> **Unified Backlog** (founder, 2026-09-21; [`refine-rankings-t5.md`](./refine-rankings-t5.md) §0).
> The Watched card reads *You have titles left to rank* and shows no count. Collection ▸ Unranked
> carries *Start ranking* with the exact count, and a sitting shows *7 of 18 ranked*. That count
> is deliberate and belongs to a job the reader chose to start. It is not a completeness meter on
> the collection. The ~50-ranked quieting rule is dropped while the backlog is on. The collection
> half of the watch model:
>
> - **Multiple watches.** Each viewing is a `watch_events` row, and *Log another watch* adds one.
>   The **Watch History** screen is pushed from the title page's personal line.
> - **Undated watches are first-class.** No date is ever inferred. One undated watch shows **no**
>   watch line on the title page (only the rank, when there is one). One dated watch shows
>   *Watched Aug 17, 2026*. From the second watch the line reads *Watched N times*, never
>   *Watched 1 time*.
> - **Watched-with.** Title-level tags are social. Each watch can also carry private companions.
> - **Removing the only watch** in Watch History is *Remove from collection*: it unranks if the
>   title is ranked, then unlogs, and returns to the title page.

### Expected effort — informational

| Outcome | Titles ranked | Comparisons | Realistic time |
|---|---|---|---|
| A real Top 20 | 20 | ~60 | 4–5 minutes, at import |
| A credible Top 50 | 50 | ~230 | A week or two, casually |
| A fully ranked 400-title library | 400 | ~3,450 | Never, and that is correct |

The value of a position decays sharply down the list. Users care intensely about the top 20 and not at all whether a title is `#287` or `#291`. The product is designed around that fact.

### Deferred optimization

Once a user has a ranked spine, a single bonus comparison offered after each new ranking could gradually position imported titles as a by-product of normal use. Noted for post-v1; explicitly out of scope now.

### As built — 2026-08-28: Poster is the default, and the choice is remembered

The view control reads **Poster | List**, in that order, and the leftmost cell is the one
a device with no stored preference opens on — so the control reads as its own default
rather than asking the reader to discover that it does. Poster is the founder's aesthetic
default: a collection is a wall of artwork before it is a table of scores.

Choosing List persists it locally, per account, through the same `readPref`/`writePref`
store the Movies/TV side already uses — no new native dependency and no column. Reopening
Collection, and relaunching the app, then opens in List; choosing Poster persists Poster.

Two details that are decisions rather than mechanics:

- **Nothing is written until the reader chooses.** The default lives in the code, not in
  the store, so it can be changed again for everybody who has opened Collection without
  ever picking a side.
- **The stored value is `poster`, not `wall`.** The internal name was `wall` while it
  never left the process; a stored string that disagreed with the label on the control
  would have outlived every rename anybody would think to make.

This is deliberately **not** the same contract as the Feed's Leaderboard toggle, which is
not persisted — see §14. The two controls look alike because they are the same component;
they differ because one chooses how to draw a list and the other chooses which surface to
show.

---

### As built — 2026-08-29: the See all sheet sorts, and what it will not sort by

The static subtitle *In rank order.* is replaced by a control, because a subtitle stating the order is one nobody can act on. Two axes and no more — **Rank** (the default, highest first) and **Recently ranked** (newest first). No filters, no third axis. It is the chip-and-menu the Collection tab uses, and since 2026-08-30 it is literally the same component.

> **Restated 2026-08-30 in the shared sort contract.** It listed four rows — *Highest first*, *Lowest first*, *Newest first*, *Oldest first* — one per direction, and the chip named the whole order (*Rank · Highest first*). It now lists one row per axis and the direction lives on an arrow, which is [the contract below](#as-built--2026-08-30-one-sort-contract-for-every-list). Which orders exist did not change; what changed is that the label names the axis, so it cannot drift away from the direction beside it.

**The recency axis is "Recently ranked" and not "Recently watched", and that is a privacy decision rather than a naming one.** The founder asked for recency on somebody else's collection. [§22](#22-privacy-safety-and-moderation) makes watch dates private *on any profile, at any visibility, to anybody*, and `logged_collection` — the projection a visitor's read of a collection goes through — omits the column deliberately. A control labelled *Recently watched* over another person's list would either sort by something else while claiming otherwise, or reverse that rule in passing. So the axis is `rankings.created_at`: the moment the title entered their ranking, which is the same instant their public *ranked X* activity already carries. Nothing private crosses a boundary and the label says what it sorts by.

**The comparators are total.** `position` is unique per category, so the rank orders have no ties; the id tiebreak is there anyway, because a comparator that is total only by accident of a constraint elsewhere is one schema change from reordering itself between renders. A title with no date sorts **last in both directions** — the date test comes before the direction rather than inside it — which can only arise for a bundle reading a response without the column, and is the answer that does not put an unknown at the top of a list claiming to be newest.

**Sorted before the cap, never after.** A cap applied first would make each order a rearrangement of the same two hundred titles rather than the first two hundred of that order, so *oldest first* would silently mean "oldest of their most recent two hundred". Changing the order returns the list to the top, because a `ScrollView` keeps its offset when its children are replaced and a reader two hundred rows down would otherwise be dropped into the middle of an order they have not seen the start of. The Movies / TV selection is a different question and is untouched by sorting. Scores and the `#N` ordinal are computed over the whole category, so no order re-scores anybody.

**The fixed Close button stays, and the comparison is the reason.** The founder asked whether it could go. Of the comparable read-only sheets, `GoalTitlesSheet` and `AwardBreakdownSheet` have exactly this shape — a bounded list over a fixed footer action — and `AwardsSheet` ends on *Done*; only `FollowListSheet` puts Close in its header, and it has a reason this sheet does not share (a search field directly under the heading, and a footer that would sit under a keyboard). `Sheet` also records that its backdrop is hidden from the accessibility tree *because* every sheet carries its own labelled Close, so removing this one would leave a screen-reader user on iOS with no accessible dismissal at all. The canonical pattern requires it; the view is unchanged.

---

### As built — 2026-08-30: one sort contract for every list

The Collection's sort chip said **Recently watched** over a wall that was plainly in rating order. It was not a rendering bug and it was not one mistake:

- `watchedItems` looked a ranked title's collection facts up in a map built from its second argument, and the only caller passed the **unranked** list — from which every ranked title is absent by construction. So every ranked row arrived with a null watch date.
- The recency comparator therefore answered *equal* for every pair, and `Array.prototype.sort` left the rows in the order they arrived in — which is **score order**, because that is how the ranked half comes back from the position query.
- The label was truthful about its intent and false about the rows, and nothing could see the difference: the control, the comparator, the query and the list were each defensible alone.

**The data half.** `CollectionItem` now carries `addedAt` — `user_media.created_at` for a watched row, `watchlist.created_at` for a saved one — and `watchedItems` takes the whole logged collection rather than the unranked slice of it. Membership time is written by the database on every row of both tables and cannot be absent, which is the difference from the watch date: that is a nullable calendar date the reader may decline to give.

**The contract**, in `src/ui/sort.ts`, and both surfaces draw the same control:

1. **A label names its axis and nothing else** — Rating, Rank, Recently added, Recently ranked, Release year, Title. Never a direction, never a fact the surface does not order by.
2. **Choosing a new axis starts in that axis's intuitive direction** — best first, newest first, A–Z. It never inherits the previous axis's direction.
3. **Choosing the axis already in use flips its direction.** One row per axis, two states behind it — not *Highest Rated* and *Lowest Rated* as separate choices.
4. **The label does not change when the direction does.** The arrow changes.
5. **The arrow is the ordering of the underlying value**: down is descending (10 → 1, newest → oldest, Z → A), up is ascending. Every control also carries a spoken label that says it in words — *Sort. Rating, highest first*.

**The axes, and the one that is gone.**

| Surface | Axes | Default |
| --- | --- | --- |
| Collection · Watched | Rating, **Recently watched**, Release year, Runtime†, Title, Shuffle | Rating, highest first |
| Collection · Unranked | **Recently watched**, Release year, Runtime†, Title, Shuffle | Recently watched, newest first |
| Collection · Watchlist | Recently added, Release year, Runtime†, Title, Shuffle | Recently added, newest first |
| Profile · See all | Rank, Recently ranked | Rank, highest first |

† **Runtime and the Shuffle UX (approved spec, 2026-11-10).** Runtime orders on
`media_items.runtime_minutes`, numerically. Its first press is **Shortest first ↑** and the
second **Longest first ↓**, alternating after that. It is the one axis besides Title whose
first press is ascending. Null, missing, non-numeric, zero and negative runtimes sink in both
directions. A tie breaks A–Z on the row's name, in both directions, then on the id. **What
the number means depends on the kind:** a film's own length; for a **series** (Watchlist
only), one typical episode (`episode_run_time[0]`); and **none for a season**, which carries
no runtime by construction (`20260820000400`) and is never given a borrowed or totalled one.
So Runtime is offered only on a list that holds a film or a series. It is not offered on TV
Watched or TV Unranked, which are seasons only. No column or migration was added.
**Shuffle**: every press deals a new seed, whether Shuffle is chosen from another axis or
pressed again while selected. The seed walks forward until the visible order differs from the
one on screen. Shuffle applies at once and closes the sheet; it never waits for Filter Apply
and never applies an unapplied filter draft. The toolbar reshuffle glyph is gone with no
replacement. The selected Shuffle row stays enabled, with the accessibility hint *Tap again
to reshuffle*. Each title's place is drawn from the existing seeded generator (`mulberry32`), seeded
by the shuffle seed mixed with a hash of the title's id. So the order depends only on the
seed and the titles themselves. Scrolling, re-renders, refetches (in any arrival order),
filter changes and Grid ↔ List switches never reorder it. A title that joins or leaves the
list (ranked out of Unranked, taken off the Watchlist) moves nobody else.

> **Current state (2026-09-24, #208; frozen at `9d9683a`).** The table above is the current one.
> On Watched and Unranked, **Recently watched replaced Recently added**: seven hundred titles
> imported in one minute share an added time, while their watch dates span years. It sorts on
> `user_media.watched_on`, which is now the maintained `max(watch_events.watched_on)`: the
> latest real watch. A rewatch moves a title, and a ranking cannot move it, because ranking
> writes no watch event. Undated titles sink below every dated one in both directions, with an
> id tiebreak. The Watchlist keeps Recently added, because nothing on it has been watched. The
> two are never offered together. The two bullets below that say otherwise are the 2026-08-30
> reasoning, kept for history.

- **Recently added** is collection *membership* time. Since #208 it is offered on the Watchlist only (see above).
- **Recently ranked** is `rankings.created_at`, and it is the See-all sheet's axis for the privacy reason above.
- ~~**A watch date is neither**, and there is **no watch-date axis anywhere**.~~ *(Superseded by #208: see the note above.)* A title logged today and watched in 2011 is a recent *addition* and an old *watch*; conflating them is what produced the photograph. Sorting a collection by watch date is a real thing to want and is on the deferred roadmap — what it needs first is a date on every row, which is a product decision about the Log sheet rather than a comparator.
- **Release year** was two rows reading *Newest* and *Oldest*, sitting directly under a recency axis, with nothing to say whether they meant the film or the library.
- **Rating is Watched's alone**: nothing on a watchlist has been ranked, so a rating order there would sort by a column that is null on every row. Carrying Rating into the watchlist falls back to Recently added *in its own default direction*, so the chip, the arrow and the rows agree the moment the tab changes.

**Every comparator is total.** A comparator that answers *equal* leaves the incoming order standing, and the incoming order is the one that told the lie — so every axis ends at a media-item-id tiebreaker. Missing values sink in **both** directions: an unranked title has no rating and an undated one has no year, and putting either at the top of a list claiming to show the highest or the newest is answering a question with a blank.

**Nothing about persistence changed.** The view mode is the only stored preference; filters and sort live in the Collection screen's state, so they survive Watched ↔ Watchlist, Movies ↔ TV and grid ↔ list, and reset on relaunch — exactly as before.

---

### As built, 2026-09-03: the watchlist lets go of a finished series (`20260906000100`)

The settled rules stand and are restated first, because this block refines one of them rather than replacing any:

- TV seasons are rankable; a whole series never is. *(Superseded 2026-11-14: a whole show is rankable in its own `tv_shows` pool. The watchlist rule in this block is unchanged.)*
- A series is a grouping and watchlist object. It is the one thing `set_watchlist` accepts that can never be logged.
- Watched or ranked content leaves the watchlist, because a watchlist entry is an intention to watch and watching ends it (`20260815040000`).
- Unlogging or unranking never re-adds a watchlist entry. The user re-adds by hand.

What was missing was the end of a show. The 2026-08-15 invariant is exact-object by design: watching Season 2 removes Season 2's entry and never reaches the series, because "I want to watch this show" stays true after one season. True, until the last season. A user who ranked every released season kept the series on their watchlist forever, with nothing left on it to intend.

**The terminating rule, founder decision 2026-09-03.** A series stays on the watchlist while a currently released normal season remains unmet. Once all currently released normal seasons are met, the series leaves, automatically and server-side.

The words in that sentence carry the decisions:

- **Normal season**: season number 1 and up. Season 0 / Specials never blocks removal and never causes it.
- **Currently released**: has a release date, and that date is today or earlier. A season announced without an air date, or dated in the future, does not block removal. Finishing everything that has aired is finishing the show as it exists today; when the next season arrives, re-adding it is the same deliberate act it always was.
- **Met**: watched or ranked under the exact signals the 2026-08-15 invariant already recognises (a ranking, a bucket, a watch date, or completed season progress). There is no second definition of watched.
- **Known to the catalogue**: the rule reads the seasons the catalogue holds. A series with no released normal season rows at all is never removed, so an unhydrated series cannot be swept on a technicality.

**What this does not change.** A specific season's own watchlist entry is still governed by the exact-object rule. Unranking or unlogging a season does not re-add the series. A finished series deliberately re-added for a rewatch stays put until a season transitions to watched again. There is no Settings toggle: this is the canonical behavior, not a preference.

**Existing stuck rows were corrected.** The migration backfills away series entries whose released normal seasons were all already met, per account, and reports the count as it runs. Because the whole rule lives in database triggers, every installed binary inherits it the moment the migration deploys, with no client change and no OTA.

## 12. Letterboxd import

> **Stage changed 2026-08-23 — deprioritized.** Import is **not** a requirement for the
> friend beta, for the initial App Store release, or for the initial Google Play production
> release. **The specification below is unchanged and still canonical**; only the stage
> moved. The reasoning, the surviving policy and the revisit trigger are in
> [`deferred-roadmap.md`](./deferred-roadmap.md) §20. Free, permanently, whenever it ships.

> **As built 2026-09-23.** The watched-title importer is in production (since 2026-09-14;
> [`letterboxd-import.md`](./letterboxd-import.md)). Four steps of the flow below are
> **superseded**:
>
> - **Step 3, bucket mapping:** a star is **never** a bucket, position or score
>   (2026-09-21, `20261018000100`). It is provenance only, and every imported film arrives
>   unranked with no bucket.
> - **Step 6, rewatch flags:** diary rows, and their Rewatch flag, become watch events (Watch
>   History T1, R3).
> - **Step 7, lists:** not imported. Letterboxd **Lists** import is T6c, a deferred post-freeze
>   feature ([`letterboxd-lists-import.md`](./letterboxd-lists-import.md)).
> - **Step 9, anchor session:** replaced by the **Unified Backlog**. The summary's *Rank imported
>   movies* opens Collection ▸ Unranked, where *Start ranking* is. There is no separate "Rank
>   your imports" flow.
>
> Archives up to 1,000 members are accepted (#200).

### Method — Required by policy

User-uploaded export files only. **No scraping, no live account connection, no credential collection.** Letterboxd's terms prohibit unauthorized automated extraction, and its API is not granted for recommendation or data-analysis projects. The user requests their own export from Letterboxd and uploads the ZIP.

### What the export contains

Separate CSV files for watched titles, ratings, diary entries with watch dates, watchlist, reviews, likes, and each custom list. Ratings are 0.5 to 5.0 in half-star steps.

> **Important technical reality.** The CSVs identify films by title, year, and a Letterboxd URL slug — **not** by TMDB ID. Matching is a fuzzy title-plus-year lookup and will produce ambiguous and unmatched rows on any sizable library. This is why the preview step is mandatory rather than optional.

### Flow

1. **Upload.** The user uploads the ZIP. Limits: 5,000 titles, 25 MB. Processing runs as a background job with visible progress.
2. **Preview — Required.** Before any write, show: cleanly matched count, ambiguous rows needing a tap to resolve, unmatched rows, and duplicates of titles already in Bingd.
3. **Bucket mapping.** Star ratings map to buckets automatically. **No cut-line UI.** One summary line: *"We sorted your 320 rated films into I liked it (118), It was fine (140), I didn’t like it (62). Change any of these anytime."*

   | Letterboxd rating | Bucket |
   |---|---|
   | 4.0 – 5.0 | I liked it |
   | 2.5 – 3.5 | It was fine |
   | 0.5 – 2.0 | I didn’t like it |

   Thresholds are **Provisional** and tunable after observing real imports. Every bucket is editable per title afterward.

4. **Unrated watched titles** import as Logged with no bucket, and are bucketed lazily by the user later.
5. **Watchlist** imports directly.
6. **Watch dates** come from the diary. **Rewatch flags are ignored in v1** — the most recent watch date is used.
7. **Lists import in full.** All lists are created regardless of the three-list limit. See the over-limit rule below.
8. **Confirm and write.** Idempotent — the same file can be re-uploaded safely without duplicating records.
9. **Anchor session.** Immediately after the write, run a guided comparison session over roughly 20 titles from the top of the *I liked it* bucket, so the user finishes onboarding with a genuine Top 20. Skippable at any point and resumable later.
10. **Cleanup.** Source files are deleted after processing completes.

### Import and the list limit — Decided

**All lists import. Nothing is ever deleted or hidden because of a limit.** A user who imports 15 lists keeps all 15. They simply cannot create new ones until they are under the limit or hold `unlimited_custom_lists`.

This is a specific application of the universal over-limit rule in §20.

**Required analytics distinction:** record whether each list was imported or created in-app. The "did users reach the three-list ceiling" metric counts **in-app creation only**, so heavy importers do not wash out the monetization signal.

### What import does not do

- It does not produce ranking positions. See §11.
- It does not import reviews as public content. Review text, if imported at all, is private.
- It does not connect to Letterboxd, sync continuously, or store Letterboxd credentials.

---

## 13. Taste match and recommendations

> **The For You product doctrine is [`recommendations.md`](./recommendations.md)** (2026-09-06), and it is the source of truth for the candidate sources, the freshness rules, dismissal, diversity, the low-pool fallback and the measurement. This section states the requirement; that document states how the wall is actually built and what has been measured about it.
>
> **The doctrine, in three sentences.** Relevance is primary — freshness is a preference over *ordering*, never a licence to show something worse. Novelty means "something else I have not seen", not "anything else". And repetition is honest when the candidate pool is genuinely small: padding a wall with titles the engine does not believe in is worse than admitting there are only twelve.
>
> The 2026-09-06 pass found and fixed one real defect — an exemption that protected the two strongest candidates from every freshness penalty and never expired, which is why the same two films recurred for weeks — and identified one remaining lever that is a configuration value rather than code (`foryou.impression_window_hours`). Both are written up there.

### Match score — Decided for public alpha

Match compares the **relative ordering of titles both users have Ranked**. The user-facing output always pairs compatibility with evidence volume.

| Display | Interpretation |
|---|---|
| `94% match · 8 shared` | Interesting but low confidence; visually downweighted |
| `88% match · 126 shared` | Strong, credible signal |
| `71% match · 410 shared` | High confidence that tastes genuinely diverge |

- Computed on **pairwise-ranked overlap only**. Logged-but-unranked titles do not contribute to the headline number.
- Bucket agreement across Logged overlap is a **Provisional** candidate secondary signal, to be tested after alpha.
- Exact mathematics — rank correlation or pairwise agreement, transformed to 0–100 — is an architecture-stage decision.
- A match involving a private user is only displayed to that user's approved followers.

> ### As built — 2026-08-19: two scores on a title, named **Bingd** and **Following**
>
> A title page carries the reader's own position and, beside it, exactly **two** aggregate scores. There is no third and no carousel.
>
> | Score | What it averages |
> |---|---|
> | **Bingd** | every rating on Bingd that the reader is allowed to see |
> | **Following** | ratings from **accounts the reader follows** |
>
> **"Following" means followees, not followers**, and the direction is asserted by test rather than by the label: `following_score` joins `f.follower_id = auth.uid()` and `r.user_id = f.followee_id`. Approved follows only, and `can_view_profile` applied from the caller's own perspective — a private followee's rating counts only where the reader may see it. Audited on 2026-08-19 and found correct, so nothing was changed.
>
> **Bingd**, not "Community". The old label described a population where the new one names the product, and it excludes raters who have blocked the reader in either direction — a mean that included them made a blocked rater's score recoverable by subtraction.
>
> **A Followers score is deferred** — see [`deferred-roadmap.md`](./deferred-roadmap.md) §3. In a cohort where almost every follow is mutual, the two numbers would be nearly identical.
>
> **An absent score is not a zero.** A title nobody has ranked, a Following mean with no followee who has seen it, and a read that failed are three different states, and the badge distinguishes them.

> ### As built — 2026-08-27: the people behind the Following score
>
> **The Following score unit on a title page is a button when it has members.** Tapping
> it opens a sheet of the people it averages: avatar, name, handle, the live derived
> score each of them gave the title, and `taste_match`'s verdict for the pair — `87%
> Match`, or **Match TBD** below the evidence threshold. Rows open profiles. With no
> members there is nothing to open and the unit stays inert.
>
> `following_ratings` (`20260827000800`) uses `following_score`'s own population
> predicate **verbatim** — approved follow, viewable profile — so every row it names is
> one the caller could already select individually, and the list can never disagree with
> the number it explains. Scores are derived live through the same functions the
> aggregate derives them with, for the same reason. Match comes from calling
> `taste_match` per row — one taste algorithm, everywhere — inheriting its refusals and
> its below-threshold null. Ordering is match descending with nulls last, then their
> rating, then username, capped at 50: the person whose recommendation you would weight
> most is at the top, and the list never reshuffles between refetches.

> ### As built — 2026-08-26: where Match appears, and what it says when it cannot
>
> **Match sits directly under the handle**, in the identity block of every profile that is
> not the reader's own:
>
> ```
> [avatar]   Anna
>            @anna
>            87% Match
> ```
>
> It was under the avatar, in a column about sixty points wide — room for a figure and a
> word, and none for a sentence. So the states *without* a figure had to render as nothing
> at all, and on a friend beta, where the minimum is five titles **both** accounts have
> ranked, that is almost every profile. The founder's report was simply that Match is
> missing. It was wired, authorised and tested, and had nowhere to explain itself.
>
> Four states, and the two that are not a number are the ones the placement bought:
>
> | State | What the profile shows |
> |---|---|
> | A score | `87% Match` |
> | The **viewer** has ranked too little, and the other account has not | `Rank more to see Match` |
> | The **other account** has too little, or both have plenty and simply have not overlapped | `Not enough shared taste yet` |
> | The reader's own profile, or an answer still in flight | nothing |
>
> **The nudge is only shown where it is true.** Telling somebody to rank more when the
> shortfall is on the other side would be advice that cannot work, so the two insufficient
> states are separated by comparing each account's ranked total against the minimum. And
> **no count is invented**: "rank 3 more titles" would be a lie in every branch, because
> the gap is in *shared* titles and three arbitrary films may share none of them.
>
> **`TBD` and `0%` appear nowhere.** An absence of evidence is not a low score, and a
> placeholder percentage is worse than either.
>
> **Privacy is unchanged.** Match is computed server-side by `taste_match`, which refuses
> any pair `can_view_profile` does not admit — so a private account the reader has not been
> approved for shows no Match at all, and neither the shared titles nor any comparison
> input is ever returned. Whether a private profile should carry a Match while its
> collection stays hidden is **not widened here**; the existing aggregate contract stands.

> ### As built — 2026-08-27: Match knows how much evidence it has
>
> The founder's audit question was whether Match answers what its label claims — *how
> much weight might I give this person's recommendation*. The formula survived the
> audit: score proximity over exactly-shared titles, blended with midrank-Spearman rank
> agreement above eight shared titles. The one confirmed defect was **false precision at
> low evidence**: at the `min_common` gate of five the blend weight is still zero, so
> the score was pure proximity stated flat — five near-identical ratings printed **90%
> Match** with nothing anywhere saying how thin that evidence was. The gate was the only
> brake, and it was a cliff: nothing between "no number" and "a number stated with full
> confidence".
>
> The fix (`20260827001000`) shrinks the blend toward the 50 stranger baseline by
> `n / (n + taste.shrink_prior)`, prior seeded at 5. Identical evaluations now read
> **~75 at five shared titles, ~81 at eight, ~90 at twenty, ~95 at fifty**; disagreement
> shrinks symmetrically, because five titles of opposition is also thin evidence; and
> 100 is asymptotic, which is honest — no finite catalogue proves two people identical.
> The transform is monotone in the blend, so the ordering of the founder's fixtures —
> identical > mostly > mixed > inverted — is preserved at every overlap. Same signature
> and columns, so the People suggestions (`people_taste_matches`) and both display
> surfaces inherit the semantics unchanged.
>
> Below the threshold the answer is still null, the profile labels above are unchanged
> (*Not enough shared taste yet* / *Rank more to see Match*), and the Following
> drilldown says **Match TBD**.
>
> **Deferred, deliberately: Match v2.** Content-based taste profiles and collaborative
> filtering were both researched in the audit, and neither survives the current
> constraints — the population is small and sparse, which is cold-start territory for
> collaborative filtering, and a genre-profile similarity would put confident-looking
> numbers on pairs with **no shared evidence at all**, the exact failure this fix
> removes. The founder's intent is recorded with the deferral rather than lost to it:
> Match should eventually capture broader taste similarity, not only exact shared
> titles. [`deferred-roadmap.md`](./deferred-roadmap.md) §23.

> ### As built — 2026-08-26: **People**, the discovery surface inside For You
>
> For You's category selector gains a third option — **`Movies` · `TV shows` · `People`**,
> one dropdown and not a second control — and everything the screen already was lives
> under the two title categories, in the same order: the recommendation-requests alert,
> the filters, Sent to you, and the wall. See §5 As-built for why the separate
> `[ Titles ] [ People ]` switch this shipped with for a few hours was withdrawn.
>
> **People** is two sections, drawn only when they have somebody in them:
>
> | Section | Candidate | Shown as |
> |---|---|---|
> | **Mutuals** | people followed by people the reader follows | `3 mutuals` |
> | **Taste matches** | people whose rankings agree, scored by `taste_match` itself | `87% Match` |
>
> Mutuals lead when there are any; with none, taste matches lead rather than sitting under
> an empty heading. Nobody appears in both. A row is an avatar, a name, a handle, one line
> of context and one Follow control — not a second profile page.
>
> **There is one taste algorithm.** The suggestion rows call `taste_match`, the same
> function the profile calls, so a suggestion showing 87% and a profile showing 87% cannot
> disagree. Below the shared-title minimum there is no score and therefore no row.
>
> **~~Mutuals are counted, never named.~~ Superseded 2026-08-27 — the mutuals have names;
> the reversal is recorded in the As-built block below.** The original reasoning, kept for
> the record: every edge counted is one the reader could already select individually —
> both parties must pass `can_view_profile` — so the count discloses nothing new, and
> naming was declined on a fall-back-if-in-doubt instruction. The part that stands: a
> private account the reader cannot view is still not suggested here even though it is
> *findable* by name; surfacing it would mean disclosing who follows it.
>
> **Suggestions exclude** the reader, anyone already followed, anyone already **asked**,
> blocks in either direction, and suspended accounts.
>
> **Not in Feed, and not a sixth tab.** A "people you may know" card interleaved with real
> activity turns the timeline into a place where the app talks about strangers, and five
> tabs is the width of the bar. People is a *mode of the question For You already asks* —
> what next — whose honest answer is sometimes a film and sometimes a person.
>
> **Recommendation requests stay with the titles.** A held recommendation is a title
> recommendation; drawing it under People would make one surface mean two things.
>
> **Contacts are deferred, not built** — see [`deferred-roadmap.md`](./deferred-roadmap.md)
> §21. No permission is requested, no address book is read, and nothing is uploaded.

> ### As built — 2026-08-27: **Mutuals · Matches** are chips, and the mutuals have names
>
> Two revisions to the People surface from the external-beta polish tranche.
>
> **The two stacked sections became two filter chips** — `Mutuals` and `Matches` — the
> same compact selector treatment the title categories already use, because two lists
> answering different questions read better chosen than scrolled. Each mode has its own
> empty state naming its own cure (follow people / rank more titles); with both sources
> empty the chips are not drawn at all and the single quiet sentence remains. The
> taste-match scoring and the shared-title minimum are untouched: `taste_match` is still
> the one algorithm, and below the minimum there is no score and no row.
>
> **The founder reversed the count-only decision** (`20260827000100`): a card saying
> "1 mutual" without saying *who* asks the reader to follow a stranger on the strength of
> a number, and on the physical device that read as broken rather than careful. The
> privacy argument is completed rather than changed — every edge counted was always one
> the reader could select individually (both parties pass `can_view_profile`, blocks and
> suspension excluded by `can_discover_profile` on both ends); what had been withheld was
> only the aggregation.
>
> - The card's context line names the connection: **`Mutual: Abisola`** for one,
>   **`Abisola + 2 more`** for several. The server caps the inline list at three names;
>   the line stays one line.
> - The line is its own press target and opens a lightweight sheet listing the full set —
>   `mutuals_with`, the same predicates as the count, so the sheet can never show a name
>   the count did not include. Rows are informational (no follow control) and open the
>   person's profile.
> - The suggestion cards keep their shape: avatar, name, handle, one line, one control.

> ### As built — 2026-08-26: who a recommendation may be sent to
>
> **Following somebody is enough to recommend a title to them.** The rule is one-way and
> outbound: `sender → recipient, approved` authorises the send. Being followed *by*
> somebody grants nothing, because that is the direction an unwanted sender controls.
>
> | Relationship | Outcome |
> |---|---|
> | The sender follows the recipient, who follows back | delivered to their list |
> | The sender follows the recipient, who does not follow back | held as a **pending request** — never lost |
> | The recipient's follow is still pending (a private account) | not eligible until approved |
> | A block in either direction | refused, and nothing is stored |
>
> The sender is deliberately not told which of the first two happened, and never learns
> whether a request was added or thrown away.
>
> **A new follow is recommendable immediately.** The founder followed a public account on
> the device and the person was absent from *Send to* — the server would have accepted them
> and the picker was answering from a list it had assembled before the follow existed. The
> recipient list is now invalidated by every follow, unfollow, block, unblock and request
> response, so it is current by the time the sheet next opens. Caching is unchanged
> otherwise; nothing was globally disabled to fix it.
>
> **Added 2026-08-27: the picker is searchable.** *Send to* had a search field only past a
> hidden list-length threshold, which on the device read as a missing feature; the field
> now appears whenever there is anybody to filter, matching display name and @handle.
> Search narrows the list and nothing else — eligibility, the one-way follow rule, the
> delivered-versus-pending split and the pending cap of 5 per sender→recipient pair are
> exactly as specified above.

> ### As built — 2026-08-27: choose your people, then send once
>
> **Send to is a multi-select picker.** Each person row is a checkbox — the mark sits at
> the far right, exactly where the per-row send icon used to be, and tapping anywhere on
> the row toggles it. The sheet ends in two actions pinned under the list: **Recommend**
> (filled Maroon, the primary act, disabled at zero) beside **Share off bingd**
> (outlined — the same native share carrying the reader's invite link, which needs no
> selection because whether the somebody has the app is a detail of the address).
>
> **The Recommend label is static, and the footer stacks rather than crushes** (founder
> device pass, 2026-08-27). It read `Recommend to N` and renamed itself on every tap,
> which made the widest control on the sheet a moving target; how many people are chosen
> is already said by the checkboxes above, so the button says what pressing it does and
> nothing else. The two actions take **equal halves** where the viewport has room for
> both at their natural width, and become **two full-width rows — Recommend first —**
> where it does not. Neither label may wrap or shrink to fit a column: the founder's
> Android screenshot showed `Share off bi / ngd.`, a word broken in half by a button
> squeezed below its own content width.
>
> **Multi-select changes the interface, not the semantics.** Each chosen person is their
> own `recommend_title` call under their own held operation id, so everything specified
> above is asked per recipient exactly as it was when every tap sent alone: eligibility,
> the delivered-versus-pending split, the pending cap of 5 per sender→recipient pair,
> and the rate ceilings. A retry replays an unanswered send under the id the first
> attempt spent, so one intent cannot become two recommendations however many times the
> button is pressed.
>
> **A batch that half-succeeds says so in full and loses nothing.** The people whose
> sends stored leave the selection — a retry must not spend another attempt on them —
> while the refused stay selected under a line naming them and the reason, so "try
> again" means exactly the failed half. The sheet closes only when everybody chosen has
> been sent, and the confirmation underneath then names the whole batch.

### Recommendation engine — public-alpha design

- Runs behind the scenes. The Recommendations surface opens directly to useful suggestions.
- **Candidate sources:** compatible users, followed users, title and content similarity, directors, cast, genres, keywords, fresh catalog additions, curated cold-start sets.
- **Signals:** user-match strength, overlap confidence, where the candidate sits in an endorsing user's ranking, independent endorsers, **bucket signal**, content fit, freshness, novelty, calibrated popularity. Weights are tunable and versioned. These are internal scoring inputs and are never displayed as a number to users.
- **Exclusions:** watched, already-seen, dismissed, blocked, unavailable, duplicate, privacy-ineligible. Cooldowns on recently shown and repeatedly ignored titles.
- **Cold start:** provider metadata, onboarding selections, and imported bucket signal until meaningful collaborative overlap exists.
- **Feedback:** *Not interested*, *Already seen*, save to watchlist, and later watch or rank outcomes all feed back.
- **Degradation:** the most recent successful set is served from cache during an outage, always labeled as cached, never implying live recalculation.

### Quality guardrails — Required

These apply identically to Free, Early Access, and any future Pro recommendations. Pro may add controls, history, and richer explanations. It never receives permission to repeat watched titles, invent reasons, or ignore diversity and popularity protections.

| Guardrail | Required behavior | Primary signal |
|---|---|---|
| Eligibility | Remove watched, already-seen, dismissed, blocked, duplicate, unavailable, and privacy-ineligible candidates before ranking | Ineligible-title escape rate |
| Impression history | Log every served title. Cooldown after display, stronger cooldown after repeated non-engagement. Ignored is not a permanent dislike | Repeated-impression rate |
| Popularity balance | Popularity may support cold start but cannot dominate. Include credible long-tail candidates when supply exists | Popularity concentration; long-tail exposure |
| Candidate-source diversity | Draw from compatible users, followed users, content similarity, fresh catalog, and curated sources | Source mix and coverage |
| Slate diversity | No screen dominated by one franchise, creator, genre, era, language, or popularity band unless requested | Slate concentration |
| Exploration | Reserve a small configurable portion for plausible less-obvious candidates | Exploration save/watch/rank rate |
| Explanation integrity | Every "why" comes from actual stored signals. **Never invent social proof, similarity, availability, or certainty** | Explanation audit failures |
| Feedback learning | *Already seen* and *Not interested* act immediately; save, detail view, watch, and later rank are progressively stronger | Feedback-to-slate change |
| Quality evaluation | Optimize for later watch, save, and positive personal rank alongside novelty, diversity, coverage, and low repetition. **Not click-through alone** | Later satisfaction dashboard |
| Graceful degradation | When data is sparse, label the result as popular, content-similar, friend-driven, or curated rather than pretending deep personalization | Reason and source accuracy |

> ### As built — 2026-08-20: what **Refresh** promises, and what it does not
>
> For You ships with an explicit **Refresh** control in the filter row. It is the only thing that rearranges the wall: not a bookmark, not a reaction, not a navigation, not a cache invalidation. The founder's Preview pass found it failing its own promise — two consecutive presses kept **eight of the nine visible posters** and changed their order — so the semantics are stated here rather than left to the algorithm.
>
> **Refresh changes membership, not arrangement.** With a candidate pool deep enough to support it, roughly **65–80% of the first visible nine change**; measured, it is seven of nine. Up to **two** posters may survive, and only ones that are genuinely the two strongest candidates the engine has for this reader — relevance stays primary, and a Refresh that discarded the single best recommendation would be a reset rather than a refresh. A wall whose head is weak keeps nothing.
>
> **Session exposure, in memory, with no schema behind it.** The app remembers which titles it has already put on screen this session and prefers ones it has not. There is no exposure ledger in the database, no analytics dependency, and **no persistence across launches** — a genuinely fresh process starts with a clean slate. Durable cross-session impression history is the *Impression history* guardrail above and remains deferred: [`deferred-roadmap.md`](./deferred-roadmap.md).
>
> **Replacements stay inside the bounded, relevant pool.** Rotation reorders within the best `3 × slate` candidates by score and cannot promote anything from below it. Novelty never buys a weak title: where the pool genuinely runs out of strong unseen candidates, **overlap increases gracefully** and the wall stays full, rather than the wall getting shorter or the engine reaching further down to hit a turnover number. That target is a UX goal conditional on candidate depth, not an invariant.
>
> **Repeated Refresh keeps working.** #2 and #3 keep introducing session-unseen titles; the pool is three walls deep, so by the third press novelty is exhausted and the exposure penalty relaxes progressively. Even fully exhausted, the visible wall still turns over rather than settling into two alternating arrangements.
>
> **It costs no network request and produces no loading state.** Which titles are good is cached for half an hour; which arrangement is on screen is derived from that cache. So a Refresh is a sort: no skeleton, no white flash, no scroll jump, no new cache key. The same split is what stops a watchlist change from disturbing the wall at all.

> ### As built — 2026-08-27: **Not interested**, on the tile
>
> Every For You tile carries a restrained ✕ beneath the bookmark, with the spoken label
> "Not interested in *title*". Dismissal is **optimistic** — the card goes on the tap,
> with no wall reload — and **durable**: `dismiss_for_you` (`20260827000700`) writes
> `recommendation_feedback` with kind `dismiss`, the first writer that table has had
> since it was created dormant in `20260813001000`. The write is idempotent under
> replay (the operation ledger) and under repetition (the conflict target), and
> rate-limited by `recommendation_feedback.max_per_day` (200). It touches nothing else:
> not rankings, not the watchlist, not the collection — and it is a different act from
> dismissing a *person's* recommendation, which stays on its own surface with its own
> semantics.
>
> The dismissed set is subtracted in the slate's `select`, deliberately **not** in the
> query key — the bookmark-flash lesson: a key change is a refetch, and a refetch is a
> white wall for a one-row subtraction. The rows are stored as the feedback signal the
> *Feedback learning* guardrail above always intended `dismiss` to be, but **no engine
> consumes them today** — there is no ML built, and nothing pretends otherwise.
>
> The same pass gave **Sent to you** rows the `spacious` TitleRow treatment: three
> lines of sender, title and message were cramped against the divider at the standard
> row rhythm, and the fix is air rather than smaller type.

### Delivery pipeline

| Stage | Requirement |
|---|---|
| 1. Candidate generation | Broad set from all named sources |
| 2. Eligibility filter | Remove ineligible titles **before** scoring |
| 3. Scoring | Estimate fit and confidence from social, collaborative, content, bucket, freshness, novelty, and calibrated popularity signals |
| 4. Re-ranking | Apply repetition, diversity, source-mix, franchise, creator, popularity, and exploration constraints to the final slate |
| 5. Explanation | Attach one concise truthful reason generated from stored evidence |
| 6. Delivery and cache | Serve a versioned set with a generation timestamp. Offline and outage views are labeled cached |
| 7. Feedback | Record impressions, already-seen, dismiss, save, click, watched, and later rank |

### Provisional tuning targets

Recently shown titles receive at least a 7-day cooldown. In the first 20 results: at most 2 titles from the same franchise or primary creator; no single primary genre above roughly 40%; the most-popular bucket no more than roughly half; at least 3 distinct candidate-source families when data allows. All configurable and versioned.

### Filtered discovery — separate behavior

Filtered search is intentional exploration, not recommendation. It supports combinations such as "90 minutes or less," "1980s," "Korean thriller," "highly ranked by people I follow," or "available on a selected provider." Global discovery requires connectivity.

> ### As built — 2026-08-27: **Anime** is a filter, defined by the metadata the catalogue has
>
> Anime is a first-class option in the shared filter sheet, on Collection and For You
> alike — a facet over Movies and TV, never a third medium. **It sits in the Genre
> section**, and it sat under a section headed *Type* until 2026-08-29; see the correction
> below. The v1
> definition (`src/features/collection/filters.ts`): **Japanese original language**
> (`media_items.original_language = 'ja'`) **and an animation genre** (`/anim/i`, which
> covers both TMDB's "Animation" and Wikidata's "animated film"). The known error cases
> are documented beside the predicate rather than discovered later: it **misses**
> international co-productions whose `original_language` is not `ja`, **over-includes**
> Japanese children's animation few people would call anime, and **excludes Western
> animation by construction** — Pixar and Disney are not Anime, and that is the
> definition working rather than failing. The stated upgrade path is TMDB's own `anime`
> keyword (210024), which is definitive but requires caching keywords the adapter does
> not fetch today. There is **no TMDB `/discover` integration**: filters narrow the
> already-fetched candidate pool client-side, here as everywhere in filtered discovery.
>
> #### Corrected 2026-08-29: Anime is a genre, not a type
>
> **Movies and TV are the only media-type filters, and Anime was the only thing in a
> section headed Type.** *Type* is the word this product uses for what a title *is* —
> a movie or a TV season — and `rankable_category` maps a media kind to `movies` or
> `tv_seasons` and to nothing else. A section by that name holding Anime implied a third
> medium that no selector in the app offers: `MediumSelector` and every `SegmentedTabs`
> pair are Movies and TV (For You adds *People*, which is a category kind and not a
> medium), and the Anime option never appeared in any of them.
>
> So Anime moved into the **Genre** list, where it reads as what it is: a kind of thing
> to watch, beside Horror and Documentary. The medium still comes from the tab or the
> selector *outside* the sheet, so **Movies + Anime returns anime films and TV + Anime
> returns anime seasons** — `applyFilters` does not know which of the two it is looking
> at, which is what makes the pair work without a case for it.
>
> **The classification is unchanged.** `isAnime` is the same predicate the paragraph
> above describes and was deliberately *not* widened to all Animation, which would sweep
> in every Pixar and Disney film. It is a synthetic option rather than a catalogue
> string — TMDB has no genre named Anime, it has Animation — and its count comes from
> the predicate, never from a label on a row, so the number beside the option and what
> selecting it returns cannot disagree.
>
> **One behaviour changed, deliberately.** As a facet of its own it was AND-ed with the
> genres: Anime + Comedy meant anime comedies. Inside the Genre facet it is OR-ed like
> every other entry — anime *or* comedies. Within-facet OR and between-facet AND is the
> model the sheet has always documented, and one checkbox behaving as an intersection
> while its neighbours behave as a union is a rule nobody can see and nobody would guess.
>
> **Other-profile collections are consistent by construction**: the See-all sheet has no
> filter sheet at all — Movies / TV and the four sort orders — so there is no third
> medium to remove there and none to add.
>
> #### Corrected 2026-08-30: Anime **replaces** Animation on the titles it applies to
>
> The 2026-08-29 correction made Anime a genre in the filter and left the title page
> printing TMDB's raw `Animation`. So one title was two things depending on the screen:
> a reader who filtered to Anime and opened a result was told it was Animation, and a row
> could read `Animation · Anime` at once.
>
> **For a title satisfying the existing Anime predicate, Anime is the product genre and
> Animation is not.** Its other genres are untouched, and **Anime is drawn first**:
>
> ```
> Anime · Action · Adventure          and never   Animation · Anime
> ```
>
> *Position amended 2026-08-30, second pass.* It was appended, and the founder's decision
> after seeing it on a device is that it leads. Most surfaces draw two genres and no more
> — the collection's metadata line, a feed card's subheading, a recommendation row — so a
> label at the end of a five-genre list is one that is usually not drawn at all, and the
> single thing this normalisation exists to say was invisible on exactly the screens that
> report it. Leading also makes the two labels read as the partition they are: `Anime ·
> Action` and `Animation · Adventure` are answers to the same question. Every other genre
> keeps the order the provider published it in, so the only thing that moves is the one
> label whose position is a product decision.
>
> **This is about a title's own genre list and not about the filter sheet.** The Genre
> options in the Collection filter stay alphabetical: that list is a control rather than a
> description, and a reader looking for Anime among eleven options wants it where the
> alphabet says it is.
>
> **The provider half of search is normalised too**, as of the same date. Founder
> acceptance photographed a title page reading Anime beside a search row reading Animation
> for the same film. Search runs two passes — a local one over `media_items` and a provider
> one through the adapter — and only the local one resolved product genres; the merge
> prefers the remote copy for a title in both, because the adapter has just refreshed it,
> so the moment a search reached TMDB every row on screen reverted to raw labels.
> `searchProvider` now normalises at the adapter boundary rather than at the screen, which
> is the one place every present and future caller passes through.
>
> Animation is kept for animated content that is **not** anime — every Pixar and Disney
> film, every Western cartoon — so the two labels now partition the drawn shelf instead of
> overlapping across part of it. Japanese live action is untouched by both, because the
> predicate needs an animation label as well as the language.
>
> **The predicate is unchanged**: Japanese original language *and* an animation genre.
> Not all Animation, not all Japanese-language titles, not everything made in Japan.
> Those are three different sets and one of them is anime.
>
> **It is a read-time normalisation layer, not a rewrite of the catalogue.**
> `productGenres` in `src/lib/media-metadata.ts` resolves it, `resolveMetadata` returns
> it, and `media_items.genres` keeps exactly what the provider published. The catalogue
> is a cache: `tmdb_upsert_titles` overwrites it on re-enrichment, so a product opinion
> written into a provider column is one `catalogue:enrich` away from being silently
> reverted. Resolving at read time cannot drift, needs no backfill, and leaves the raw
> metadata intact for the day TMDB's `anime` keyword (210024) becomes cacheable.
>
> **It applies everywhere the app names, filters, counts or ranks by genre**: the title
> page's pills and its Genres detail row, the collection wall's metadata line, the
> Collection filter's results *and* its counts, the genre filter options, genre ranks on
> the reveal, the title page's top-ten hero line, the feed's activity metadata, search
> results, the recall sheet, the recommendation lists, and the For You taste vector —
> which is the load-bearing one, since the vector is built from ranked entries and a
> candidate still labelled Animation would score against a genre it has never heard of.
>
> **The awards vocabulary is deliberately not this list, and does not move.**
> `src/features/awards/genres.ts` is a *counting* vocabulary of eighteen canonical genres
> whose Animation pattern already matches `anime`, `animated` and `cartoon` — Toon Bloom
> is a track about drawn things and anime is drawn. So award counts are unchanged in both
> directions by this correction, no earned tier is revoked and none is newly minted. That
> boundary is stated rather than left implicit: an award that *claimed* to count product
> genres would have to follow this rule, and Genre Gremlin claims its own eighteen.

### As built — 2026-08-28: Match and its evidence, side by side

The profile line is now a verdict **and** the evidence it was measured over:

```
89% Match · 42 shared          a score, and how much agreement it rests on
Match TBD · 3 shared           no score yet, and how close the pair is to one
```

**"Shared" is the exact Match evidence population and cannot be anything else.** It is
`common_count` from the same `taste_match` row the percentage came from — the count of
media items *both accounts have ranked* — so there is one query, one definition, and no
way for the two halves of the line to disagree. It is deliberately **not** titles both
have merely watched, watchlist overlap, or any content-similarity estimate. No new
server function was needed: `taste_match` has returned the count since its first
migration, and only the client was discarding it.

Putting the two together is what makes the score legible. Since `20260827001000` the
blend is shrunk toward the 50 stranger baseline by `n / (n + prior)`, so the count beside
the percentage is the thing that explains why five identical opinions read as 75 rather
than 95.

**`Match TBD` is permitted and a placeholder percentage still is not.** The earlier rule
forbade `0% Match` on a pair with no evidence — a lie told in the units of the answer.
`TBD` is in different units: it says there is no number yet, which is true, and keeps the
line's shape stable so the row does not reflow when a number arrives.

**The line is tappable** and opens a short sheet. Plain English only — no formula, no
Spearman, no shrinkage, no "rank agreement":

> **MATCH** — How similarly you and *[Name]* rate titles you've both ranked. More shared
> titles makes the Match more reliable.
>
> **SHARED** — Titles you and *[Name]* have both ranked.

A third line appears in the sheet only in the one case where it is true: the other
account has ranked plenty and the reader has not, so ranking more can genuinely close the
gap. When the *subject* is the short side, nothing the reader ranks reaches the
threshold, and the app says nothing rather than sending them to do work that will not
change the screen.

**Where Match appears, and where it deliberately does not.** Full Match + Shared is the
other-user profile only. A Match percentage alone may remain on For You → People and the
Following ratings sheet, which is where it already was. It is **not** added to search
results, feed rows, the leaderboard, follower/following lists, Collection, or title
cards.

### As built — 2026-08-28: For You rotation V1.5

The founder's report — opening For You repeatedly produces substantially the same slate —
was half-fixed on 2026-08-27 and half-fixed here. That pass separated *which titles are
good* from *which arrangement this session is showing*; what it could not do is survive a
relaunch, because exposure was process memory. So the **first** slate after every launch
was drawn from an un-penalised pool and was therefore the same first slate.

**The candidate pool, unchanged plus one.** Anchors' `similar` lists, the trending
fallback, and — new — `social_candidates`: titles the reader's approved followees put in
their top band and the reader has not watched, ranked, saved or dismissed. The RPC
returns **media item ids and a count, never a person**, so no social sentence can be
composed from it; the pool is wider and the no-fabricated-social-proof rule is intact.
Match-weighted endorsement is deferred — one `taste_match` per followee per slate is the
N×M cost the founder said to defer.

**Rotation.** `recommendation_impressions` gains its first writer. A title counts as
shown when it is included in a slate the client rendered; `shown_at` is truncated to the
hour, so the primary key makes the write idempotent and a render loop cannot inflate it.
The ranker demotes what has been shown, in tiers, merging the durable count with the
session's by `max` rather than by sum — a tier is a staleness band, not a tally.
Impressions **expire** from the penalty after `foryou.impression_window_hours` (72), so a
strong candidate returns by itself. A dismissal remains a separate, permanent veto.

**Loading.** The wall grows a diversified page at a time as the reader scrolls, to five
pages. Paging rather than a growing limit, because the genre ceiling is a share of the
limit — so raising it would reshuffle the part already read. The diversity contract
therefore holds per screenful, which is its honest reading.

**The Refresh chip is gone.** It existed only because the wall could not rotate by
itself; that is no longer true. Pull-to-refresh on the wall remains the explicit way to
ask for a new slate, so the control was replaced rather than merely deleted. When the
pool is exhausted the wall stops and says so once — *"Rank a few more titles to sharpen
your recommendations."* — instead of recycling its weakest tail.

**For You gets no poster/list toggle.** The current presentation is canonical; the
complexity budget went to freshness.

### As built — 2026-09-03: Group Picks (`20260907000100`)

**The question it answers: what should this group of people watch together.** The reader
taps the **Group Picks** action chip in For You's chip row — a chip, deliberately not a
fourth `MediumSelector` segment, not a tab, and not a navigation item — picks up to five
people from their approved follows, and gets a ranked list for the whole group. The chip
belongs to the title categories; People has no medium for a group to pick over.

**The group is ephemeral, and that is the entire lifecycle.** No named groups, no saved
or recent groups, no invitations, no voting, no shared session. The member selection is
the sheet's own state; closing the sheet discards it. Selection is the reader plus up to
five, through the same picker `RecommendSheet` uses — extracted to
`features/people/PeoplePicker` rather than cloned — with the reader pinned into seat one
and the unselected rows disabling at the cap of six. Six is a product cap, not a capacity
claim.

**Scoring is server-side, which §13's own rule requires.** The moment a recommendation
family reads other people's data, the client can no longer be trusted to hold the inputs
(`docs/architecture/recommendations.md` §0). One new RPC, `group_picks`, **security
invoker**: every cross-member read is one the caller's own RLS already admits row by row
— visible watchlists, visible rankings — so the privacy model is the policy layer rather
than a definer body's discipline. Membership is re-checked per member at query time
through `can_i_view`; a block, a suspension, or a flip to private silently removes the
member and shrinks the effective count the arithmetic runs over. The answer is
aggregates only: `saved_count`, `watched_count`, a rewatch flag, an internal group
score, the community score, the effective member count. Never which member saved or
watched anything, never an anchor title, never anybody's ranking.

**Candidate families, strongest first.** The union of members' visible watchlists
(explicit intent); novel titles near each member's strongest loved rankings, through the
same `media_cache` facet `similar` rows For You reads (discovery — the anchors stay
server-side); titles some members already loved that others have not met (the rewatch
family); and the trending week list as a capped last-resort fill that can never outrank
anything group-derived. One accepted asymmetry, recorded rather than worked around:
another member's unranked logs live in owner-only `user_media`, so a title they merely
logged cannot be excluded on their behalf — their rankings are the watch evidence the
engine can see.

**The scoring principles, in order.** Explicit saves dominate (a title saved by several
members gets a major boost). Consensus beats a high mean: the score carries the group's
*minimum* predicted fit as well as its average, so an 8-for-everybody outranks a
10-for-two-4-for-the-rest, and one member's evidenced poor fit cannot be hidden by the
average. A member with little history contributes a neutral prior, not a drag, and is
never named or singled out. Popularity is an ordering tie-break only — Group Picks must
not decay into Trending.

**Rewatches clear a positive floor or do not appear.** Using the app's own buckets:
every known watcher in `loved` keeps a title eligible, flagged and penalised behind an
equally good first watch; one `fine`, one `not_for_me`, or a caller log with no bucket
excludes it — "it was fine" is not a reason to watch it again, and an unknown opinion
does not clear a floor. A title every effective member has met is excluded outright,
even loved by all. No "include rewatches" toggle in v1.

**TV answers are series.** Season rankings and season watchlist rows roll up to their
parent — the same rollup `anchorsFrom` performs — and a season row can never appear as a
pick. A row reads *The Last of Us*, never *The Last of Us, S2*; opening it lands on the
existing title page.

**The results are a list, not a wall**, because the reason is the row's second fact.
Each row gives exactly one: `4 people saved this`, `Someone here saved this`, `Worth a
rewatch`, `Fits the group`, `Trending now`. Counts are real counts; nothing claims
social proof that was not measured, and "Match" stays out of the vocabulary because it
already means Taste Match. The trailing number is the community bingd score, or the
same empty circle the title page shows below its sample floor — never the internal
group score, and never a fabricated "group match" percentage.

**Up to twenty, honestly.** The server returns a scored pool (~200); the client shows up
to twenty above a quality floor, fills only toward ten with credible fallback and then
trending, and pads with nothing. Thirteen strong picks show as thirteen. The franchise
(≤2) and leading-genre (≤40%) ceilings from the For You wall apply here through the same
`franchiseKey` / `maxPerGenre` rules.

**Filters are the collection sheet with its own state.** Genre (Anime included, as a
genre), decade, language — whatever the shared sheet offers — over the returned pool,
client-side, so changing filters never re-runs the multi-user RPC. Group Picks' filters
are deliberately not the For You wall's: tonight's group deciding on comedy is not the
reader's standing mood. Filters that leave four picks show four; the existing
nothing-matches empty state and Clear all apply.

**Caching is React Query only**: five minutes, keyed by viewer, sorted member selection
and medium. Nothing persisted, no new table, no new policy, no caching infrastructure.

**Analytics**: `group_picks_opened`, `group_picks_generated` (effective group size,
result count, a source tally string, filter count), `group_picks_result_opened`
(position), and `watchlist_added` with `surface: 'group_picks'` for saves made from a
pick. No member, no title, no filter value travels (§28, `analytics.md` §2).

**Deferred, with the feature's name on it** (`deferred-roadmap.md` §48): selecting
people beyond approved follows, saved and recent groups, voting and shared sessions,
deep-link integration, and collaborative learning from group outcomes.

### As built — 2026-09-19: a recommendation may say why (`20260929000100`)

**One optional note, up to 140 characters, and nothing else.** A sender may attach a short
line to a direct recommendation — *"The second half is insane."* — in a field directly
above the Recommend button. Sending without one takes exactly the taps it always did, and
a send with no note still calls the three-argument `recommend_title`, so the common path
is unchanged down to its arguments. One note goes to everybody chosen in that send, and
the field says so once more than one person is picked.

**Stored on the one row per (sender, recipient, title).** A resend with a note replaces it;
a resend without one keeps it. Every rule of the 2026-08-26 tranche still holds: no second
notification, `opened_at` never cleared, `recommended_at` moves. The server normalises a
note to one trimmed paragraph and refuses a longer one — or one carrying control
characters — before the operation claim, so a malformed note costs no quota.

**A pending request's note is not shown.** The recipient policy admits only delivered rows
and `recommendation_requests` does not return the column, so text from somebody who has not
been followed back waits until the recommendation is added or released. That is the trust
boundary the request state exists for, enforced by RLS rather than by a screen.

**The recipient sees it in two places.** In Sent to you the note is the row's third line,
quoted, wrapping to at most two — it takes the place of the metadata line rather than
adding a fourth. On the title page it is a card **below the title and its actions**
(founder decision F1, 2026-09-19) and never over the hero: a note is somebody's words and
must not depend on being readable over a backdrop nobody chose. The card replaces the pill
that used to sit on the artwork, and the no-artwork variant with it — one treatment for
every title.

**The context no longer rides in the link.** The page asks `title_recommendations_for_me`,
so a recommendation is on screen however the reader arrived — a push, the inbox, search,
the Feed — and the page marks what it shows as opened, which is the first time an open
outside Sent to you has been recorded at all. It disappears once the reader ranks the
title, the rule Sent to you already applied.

**Several recommenders:** the card leads with the newest note, attributed *"Ada and 2
others"*, and tapping it opens a short list of everybody with what each of them said. It is
a list of context and not a conversation: no reply, no reaction, no read receipt, and the
sender is still told nothing about what became of what they sent.

**Reportable, per §22.** Pressing and holding a note — or its accessibility action —
reports it: a new `report_subject` value whose owner resolves to the sender, accepted only
from the recipient, and only while the recommendation is delivered and carries a note.
Blocking the sender does not take the ability to report them away.

**Push and the inbox are untouched.** The lock screen still says "recommended {title}" and
never quotes the note, which is the rule the push copy has followed since mentions.

---

## 14. Social interaction: feed, reactions, and tagging

**New in v0.6.**

### Feed

Chronological, structured activity from people the user follows. No algorithmic ranking in v1.

**Eligible events:** a title was ranked (with its position), a title was logged with a bucket, a season was completed, **a title was added to a watchlist**, a list was created or added to, a milestone was reached, a user joined from an invitation.

**Privacy:** feed events inherit the actor's profile visibility. A private account's activity reaches only approved followers. Blocked users never appear in each other's feeds.

### As built — 2026-08-20: the activity sentence, watchlist activity, and the metadata line

Three founder decisions from the physical Android preview, taken together because they are one row.

#### An activity is one sentence

The row set the actor on one line and the title on the next, unconditionally:

```
[avatar] Suraj Kandukuri ranked
         21 (2008)
```

which made the title read as a *field of the row* rather than as the object of the verb — and on a short title it left half a line empty to do it. **The actor, the verb and the title are now one text block that the layout wraps where the width runs out.** There is no explicit line break anywhere in the row.

```
[avatar] Suraj Kandukuri ranked 21 (2008)
[avatar] Suraj Kandukuri ranked INVINCIBLE, S1 (2021)
[avatar] Suraj Kandukuri added Dune (2021) to their watchlist
```

- **Weight carries the structure, not size.** One type size for the whole sentence, the actor and the title in semibold Ink, the connective words muted, the year lighter still. Not every word is bold.
- **The year lives inside the title's run**, so a wrap can never orphan `(2008)` onto a line away from what it dates.
- **A sentence may need words after the title.** "Added Dune (2021) **to their watchlist**" does; forcing every type through one template gives "added to their watchlist Dune (2021)". Grammatical beats uniform.
- **Companions moved after the title** for the same reason: "Suraj watched Dune (2021) with Anna", not "Suraj watched with Anna Dune (2021)".
- Three lines is where truncation starts, and it truncates the tail rather than breaking the row. The score circle, the poster and the action row keep their positions.

The vocabulary is shared by the Feed tab, your own profile and somebody else's. It previously was not: the profile read `type === 'title_logged' ? 'watched' : 'ranked'`, so a finished season said "ranked" there and "finished" in the feed.

#### Adding to a watchlist is activity — founder decision, 2026-08-20

This is the active half of the [§22](#22-privacy-safety-and-moderation) decision that made the watchlist profile content. A shelf somebody has to go looking for is passive; **"Suraj added Dune to their watchlist" arriving in a follower's feed is an opening for "I want to watch that too"**, which is the product's core virality metric ([§28](#28-success-metrics)).

- **Server-owned, in the same transaction as the watchlist row.** The event is written inside `set_watchlist`, not by the client. `feed_events` has no insert policy and never has; every event in the schema is written by a `security definer` function that has already authorised the caller. Migration `20260820000300`.
- **One durable event per person and title**, enforced by a partial unique index rather than by convention. A retry of the same operation is absorbed by the operation ledger; a *second genuine call* — a double tap on two devices, a reconciliation that re-issues — is refused by the index.
- **The event outlives the row.** Removing the title from the watchlist, watching it, ranking it, or unlogging it all leave the activity in place. "Added" is a past-tense fact and stays true; deleting it would take other people's reactions and comments with it through the cascade, destroying a conversation because its subject changed their mind. This is deliberately the opposite rule from `title_ranked`, which *is* a claim about current collection state and is deleted on removal (`20260818000100`).
- **A re-add after a remove restores the row and inherits the original activity.** One event per pair for beta.
- **Privacy is inherited, not restated.** Nothing was added to the read path: `feed_events_read` is `can_view_profile(auth.uid(), actor_id)`, which resolves the same visibility as the `watchlist` table's own `can_i_view(user_id)`. A blocked, private-and-unapproved, suspended or deleted actor discloses nothing new. *The one asymmetry:* after a remove or a watch the event outlives the row, so a viewer may learn somebody once added a title whose entry is now gone — a past-tense fact about an act, disclosed only to the audience already entitled to that person's activity.
- **Reactions and comments work on it generically.** Neither `add_comment` nor `set_reaction` reads `feed_events.type`; both resolve existence and visibility from the event id alone. Recommend is offered except on a whole series, which cannot be ranked ([§10](#10-ranking-system)) *(superseded 2026-11-14: a show is rankable, and `recommend_title` resolves it through `rankable_category`)* — a guard that used to be theoretical and is now load-bearing, because `set_watchlist` is the one collection write that accepts a series.
- **A watchlist add carries no note and no companions.** Both are matched on (actor, title) rather than on the event, so without an explicit gate a watchlist row for a film its actor later watched would render "added Dune to their watchlist with Anna" under a verdict on the film. An intention is not a viewing.

#### The metadata line is standardised

```
movie    PG-13 · 148m · Science Fiction · Adventure
season   TV-MA · 8 episodes · Action · Animation
series   TV-MA · Drama · Thriller
```

- **Rating first**, which is what somebody scans before deciding whether to put a thing on, and the order the title page already prints.
- **A season is counted in episodes and never in minutes.** A season has no runtime, and the only minutes near it are the parent series' `episode_run_time[0]` — *one episode*. Rendered where a reader scans for "how long is this", `50m` for a twenty-hour season is worse than a blank. A series shows no length for the same reason.
- **A series-level episode total is never shown for a season.** The exact ranked or logged season is the canonical unit.
- **Two genres maximum.** The line is the subordinate element on a row whose sentence column is about 192pt on the narrowest supported device.
- **A season inherits its rating and genres from its series**, which is where TMDB publishes both — the same own-then-parent rule the genre resolution already used. Without it half the catalogue's feed rows carry a bare episode count.
- **Absent parts vanish with their separator.** No `Unknown · 148m`, no leading or trailing `·`, no `· ·`. A row with nothing to say renders no line at all rather than holding space open.
- **Sources.** The rating is `media_items.certification`, the US content certification TMDB publishes, stored since `20260817000900` and never fabricated. The episode count is `media_items.episode_count`, added by `20260820000400` from the per-season `episode_count` TMDB already returns on the series detail the adapter already fetches; a season enriched through its own route counts the episodes that route returns. Both are null until a title is next enriched, and both degrade to an omitted segment.

> **Corrected 2026-08-13.** This section said unfollowing "removes future events; it does not retroactively rewrite history the user already saw." That describes an inbox written per follower, and the feed is assembled on read (AD-6), so it was not true of the system being built.
>
> **Unfollowing removes that person's events from your feed entirely, past ones included.** The feed is a live query against your current follow set, not a record of what you have seen. Nothing is deleted, and a re-follow restores visibility. This is also the behaviour a user expects: someone who unfollows wants that person gone, not their last three weeks kept in place.

> ### As built — 2026-08-27: Profile → Recent activity is *their* most recent, however old
>
> **The contract.** Recent activity on a profile shows the target user's most recent
> eligible activities — five of them, newest first — **regardless of how old they are**.
> "Recent" means *their* most recent, not "recent enough for the feed": a person whose
> last ranking is years old still shows it, and an account with history never reads
> "Nothing here yet" merely because its owner has been quiet. The same target user shows
> the same Recent activity to themselves and to any authorised viewer, subject only to
> visibility — `feed_events_read` authorises the read on both paths, so a private
> account's activity still reaches only approved followers, and deleted events are
> simply absent.
>
> **The defect this names.** The own profile derived the section by filtering the
> viewer's *feed* — the newest ~30 events across the whole follow set — down to the
> viewer's own rows. Anybody who follows people more active than themselves had their
> history pushed out of that window before the filter ran, so the founder's own profile
> said "Nothing here yet" over a substantial collection on both platforms, while the
> same profile viewed by somebody else (which always asked about the actor directly)
> rendered fine — and ranking one new title "fixed" it, because the new event sat
> inside the window. Both profile screens now run the same one-actor query, newest
> first, limit applied *after* the actor filter. The Feed's own windowing is unchanged:
> it is a different surface making a different claim.

> ### As built — 2026-09-24/25 (#209, `20261020000100`–`20261023000100`): an Unranked sitting is one post
>
> **Current at `9d9683a`.** Working through an imported library used to post nothing, by design,
> because forty `title_ranked` rows in four minutes make a feed nobody can read. The founder's
> correction is to post **the sitting**, not each title:
>
> - **One post per sitting**, `ranking_batch`, on the Feed **and** on the author's profile
>   Recent activity. It is ranking activity and never a watch: it writes no watch event and moves
>   no watch date.
> - **Invisible until the sitting ends.** While the sitting runs, the post is a draft that no
>   activity read fetches, including the author's own. It is published when the reader ends the
>   sitting: Done on the summary, the queue running out, Close, or the Refine hand-off. It is dated
>   at that moment. A force-quit, or the system back gesture, never publishes it. The placements
>   themselves are already saved.
> - **The representative is the last title completed.** The row is the ordinary title-activity
>   row: poster, the actor's avatar in its corner, the same sentence.
>   - **One title:** it is indistinguishable from an ordinary ranking post, including the score
>     badge, which comes from the live score (2026-09-25 production QA).
>   - **Several titles:** *ranked <title> **and** N more*, with no score badge (one title's score
>     would read as the sitting's). The count opens the full list in placement order, each with
>     its current position and score.
> - **Refine, reranks and the ordinary single-title flow never create one.** They keep the feed
>   rules they always had (Refine and corrections post nothing).
> - **No historical backfill.** Sittings from before this shipped were silent and stay silent. *(Superseded 2026-11-17: grouping extends to backlog half hours, cross-ladder groups and historical title-page rankings, and a one-time reversible consolidation grouped earlier posts. See the 2026-11-20 current-product block.)*
>   Older grouped posts keep their first title as representative. An old event renders in the same
>   row as a new one.
>
> Mechanics: [`../architecture/data-model.md`](../architecture/data-model.md) §6, [`../architecture/ranking.md`](../architecture/ranking.md) §7.

### Reactions — Decided for public alpha

A fixed reaction set of six on feed activity items. One reaction per user per item, changeable and removable.

**The set — founder decision, 2026-08-13** (supersedes INF-6):

| Stored value | Meaning | Working glyph |
|---|---|---|
| `love` | Loved this | Heart |
| `agree` | Good take | Thumbs up |
| `disagree` | Bad take | Thumbs down |
| `funny` | Funny | Laughing face |
| `wow` | Impressive or surprising | Astonished face |
| `moved` | This moved me | Single tear |

**Values are stored as meanings, not as glyph names.** `agree` rather than `thumbs_up`, for the same reason `taste_bucket` stores `loved` rather than "I liked it". Which symbol renders is a design decision, so swapping a thumb for a flame, or replacing the hands with faces entirely, is a copy change and never a data migration.

**A disagree reaction is included, against the earlier inference.** The reasoning that ruled it out — that a downvote is a pile-on mechanic — holds for a public network of strangers. It does not hold here: arguing about a friend's ranking is the point of the product, and the launch cohort is people who know each other. The pile-on risk lives in the *display*, not in the reaction existing, which is what the rule below addresses.

- **No free text.** This is deliberate: reactions carry zero moderation surface.
- Reacting notifies the activity owner.
- **Display.** ~~An activity item shows the distinct glyphs present and at most two names ("Jerry and Beth"), with a residual count. Press and hold opens the full list grouped by reaction.~~ *Superseded 2026-08-27 — the second As-built block below: the glyphs and count live inline in the reaction control itself, and the full list grouped by reaction sits behind a tap on the cluster.* The aim stands unchanged: the feed stays uncluttered, and the grouped list is still the pattern Messenger uses ([`../design/reference-notes.md`](../design/reference-notes.md)).
- **No reaction is ever aggregated onto a profile.** `disagree` in particular never becomes a running total attached to a person or to their Top 10. It is visible on the activity item it belongs to and nowhere else, which is the difference between banter and a scoreboard.
- Skin-tone variants are **not** in v1. They are a per-reactor rendering preference rather than part of the reaction, so adding one later is an additive profile column and touches no reaction data. See [`open-questions.md`](./open-questions.md) §2.
- Rate-limited to prevent notification flooding.

> **Comments are Deferred.** Comments would make Bingd a public user-generated-content platform, requiring a comment-specific report flow, hide and delete tooling, blocked-user filtering, and a stated response commitment. Reactions deliver the acknowledgment loop — which is what drives return visits — at a small fraction of the cost. Revisit when moderation capacity exists.

> ### As built — 2026-08-27: one reaction, wherever it is attached
>
> **A reaction is the same interaction on an activity and on a comment.** The six
> meanings above, the same glyphs, the same gestures: a plain tap toggles the default
> `love` on or off, and a **long press opens the same picker** — the six as one row,
> anchored inside the row it belongs to. A tap on a row already carrying some *other*
> reaction replaces it with `love` rather than clearing it: the gesture means "react",
> and the way to remove a reaction you can see is to tap the one you chose.
>
> **Display is the same grammar at a comment's scale.** The distinct meanings present,
> most common first and capped at three, beside the total. No count at all at zero. The
> control itself stays a heart — filled Maroon when the reaction is mine, outline when
> it is not — rather than showing my own glyph, because the cluster beside it already
> does: one emoji twice in one row reads as a duplicate rather than as two statements.
>
> **This overturns a narrower decision, deliberately.** Comments shipped (2026-08-26)
> with a boolean like, on the reasoning that the six meanings were about a whole activity
> and a single remark deserved a toggle and a count. The founder overturned it on a
> device: holding the control offered six on a feed row and nothing on a comment one
> swipe away, and the same gesture doing different things in two places is the
> inconsistency, whatever the smaller surface deserved on its own. **Every like that
> already existed is preserved as `love`.**
>
> **Replies take reactions exactly as roots do.** A retracted comment takes none — a
> tombstone is a place in the conversation, not a comment.
>
> **What is deliberately *not* shared: notifications.** Reacting to an **activity**
> notifies its actor (above). Reacting to a **comment** notifies nobody, and that
> difference is intentional rather than pending. A remark on somebody's remark is the
> densest thing in the product, and six meanings on it would multiply an inbox that has
> not been asked to grow. The interaction is unified; the notification volume is not.
>
> **Privacy is unchanged and is resolved once.** The count, the glyphs and "mine" all
> come from a single visibility-filtered set, so a reaction from an account the reader
> may not see is absent from all three — never counted anonymously.

> ### As built — 2026-08-27, second pass: one control, and the cluster opens its people
>
> **The comment grammar was promoted, and the feed's summary band is gone.** Both
> surfaces now render the same component (`src/ui/components/ReactionControl.tsx`): the
> heart first — filled Maroon when the viewer has an active reaction, outline when not —
> then the distinct glyphs present, most common first and capped at three, with the
> total beside them and no count at all at zero. The feed's separate summary band above
> the action row said the same thing as the control a line apart, and it is removed
> rather than reconciled. The six-glyph picker is anchored inside the row, directly
> above the heart, on both surfaces — no floating treatment.
>
> **Who reacted is one tap away, and the list can never disagree with the count.**
> Tapping or long-pressing the cluster or its count opens the reactor list — each
> person, and which reaction — which is the feed's existing `ReactionDetail` sheet, now
> shared. For feed activities it reads from the already-authorised `reactions` rows the
> row itself renders. For comments — top-level and replies alike — it fetches on open
> through `comment_reactors` (`20260827000900`), a definer function that restates
> `activity_comments`' three visibility gates verbatim: the event's actor viewable, the
> comment's author viewable, each reactor viewable. The identities it returns are
> precisely the set the count already counted for this reader, so the number on the row
> and the people behind it cannot disagree. A reactor the viewer may not see — blocked
> in either direction, private and unapproved, suspended — is **absent, never
> anonymised**: no "1 hidden reaction" placeholder, because a placeholder is a statement
> about an account the reader is not entitled to.
>
> **Unchanged, and deliberately**: the six kinds, `love` as the tap default, the
> tap/long-press semantics, the replacement and removal rules, compatibility with rows
> the earlier boolean like-writer wrote, and the notification split — a comment reaction
> still writes no notification.

> ### As built — 2026-08-30: @mentions in comments and replies (`20260830000100`)
>
> The founder asked for the smallest natural version: typing `@` inside the existing
> comment box surfaces a compact list, choosing somebody inserts their handle, and the
> person named gets told. No People picker, no separate field, no mentions in reviews or
> feed bodies, and no mention privacy settings.
>
> **Who may be named, and the half that is not about the author.** ~~Two populations,
> union~~ — **the two-population rule was replaced on 2026-09-09**; see that section
> below. The second condition, about the mentioned party rather than the author, is
> unchanged and now carries the whole bound:
>
> | Source | Rule |
> |---|---|
> | Followed | Anybody the commenter follows, approved. **One direction is enough** — deliberately weaker than the mutual rule watch tagging uses, because a comment mention makes no claim about anybody's evening |
> | Participants | The activity's actor, and anybody who has commented on the activity — whether or not the author follows them |
>
> and then the condition that is about the *mentioned* party rather than the author:
> **they must be able to see the activity themselves.** Without it a mention would be a
> way to tell somebody that a private account ranked a particular title — the
> notification names the actor and the title, and would arrive for a person who could
> read neither. `_can_mention` therefore asks `can_view_profile(mentioned, actor)`, from
> their side.
>
> Excluded by construction: yourself, blocked in either direction, suspended and deleted
> accounts, and anybody the two rules above do not admit. **An arbitrary Bingd user is not
> a low-ranked suggestion — they are not a row.** `mention_candidates` builds the list
> from the two populations rather than filtering a user search down to them, and returns
> nothing at all to a caller who cannot see the activity. Matching is prefix-only, on the
> handle or on any word of the display name, because an infix match over a follow list is
> a way to enumerate it with a two-letter probe. Ten per comment, capped in `app_config`.
>
> **A mention is a row, not a substring**, and that is the whole design.
> `comment_mentions (comment_id, mentioned_id)` stores ids, because handles move: a body
> re-parsed after a rename resolves to somebody else or to nobody, and the notification
> was delivered long before. Two columns carry the rest:
>
> - `active` — whether the comment's *current* text still names them. The composer reads
>   it back when an edit begins, which is what keeps the association alive through a text
>   field that only knows handles.
> - `handle` — what the body *spells*, frozen when the mention was applied. Never
>   authority; the id is. It exists because a body written before a rename still says
>   `@ravi` while Ravi is now `ravinder`, and a composer matching only against current
>   handles would resolve nothing on the next typo fix and quietly deactivate a mention
>   plainly still in the text. Both spellings are returned and both are seeded.
> - `notified_at` — set once, by the writer that files the inbox row, and **never cleared
>   by anything**.
>
> **Rows are never deleted.** Removing a mention sets `active = false` and leaves the
> stamp standing. That single decision is the anti-farming rule, and it is what makes the
> founder's edit matrix hold:
>
> | Action | Ravi | Abisola |
> |---|---|---|
> | Post `@ravi great film` | **1** | — |
> | Edit to `@ravi great film actually` | 1 | — |
> | Edit to `@ravi @abisola great film` | 1 | **1** |
> | Edit to `@abisola great film` (Ravi removed) | 1 — his delivered notification survives | 1 |
> | Edit back to `@ravi @abisola` | 1 — **for ever** | 1 |
>
> The claim is one statement — `update comment_mentions set notified_at = now() where
> notified_at is null returning` — so it takes a row lock and yields exactly the pairs
> *this* transaction moved from unstamped to stamped. Two concurrent saves, a replayed
> outbox, a double-tapped Save: the second blocks, sees the stamp, and files nothing.
> Self-mentions notify nobody. **At most one mention notification per (comment, person),
> ever.**
>
> **The client sends ids, and only ids it was given.** ~~A mention is a handle the author
> *picked from the suggestions* which is *still present in the text* when they post.~~
> **Superseded on 2026-09-08** — see the section below. Still-present is unchanged and is
> what makes deleting the name the way to remove a mention, with no second gesture; what
> has gone is the requirement that the author reached the person through the suggestion
> list. The clause it was protecting — no arbitrary-user lookup — is now enforced on the
> server, where it cannot be got wrong by a modified client.
>
> **The activity's visibility is re-checked every time the row is read**, not only when
> the mention was written. A mention lands on somebody else's post, so that post's owner
> is a *third party* to the notification — the actor is the commenter — and neither the
> discoverability filter (about the actor) nor a block between owner and recipient (which
> deletes rows between that pair, not rows about them) would catch it. Without the gate,
> a reader keeps the title of an activity whose owner has since blocked them or gone
> private, on the row and on the lock screen alike. The row survives with no title rather
> than disappearing: the mention itself was legitimate and is still theirs to know about.
>
> **Copy and routing.** "Suraj mentioned you in a comment", or "…in a reply" where the
> comment was one — the flag is the server's, recorded when the mention was filed. Tapping
> opens the activity's conversation, the same chain a comment notification takes, with the
> title as the surviving parent and the ordinary unavailable state at the end. Scrolling
> to the exact comment is deliberately not built: the founder's minimum was the correct
> thread, and the alternative is anchor plumbing through two surfaces for a thread that is
> usually a screenful.
>
> **Preference and push.** A mention shares the existing **Comments** category rather than
> adding a ninth — a mention *is* somebody talking to you in a comment, and a second switch
> beside that row would ask a reader to hold a distinction the product does not make. It is
> push-eligible, and its push is **generic**: "Suraj mentioned you in a comment — Sinners",
> never the comment's text. That is the one place this diverges from the comment push
> shipped on 2026-08-27, which quotes: a comment is addressed at somebody who posted the
> thing being answered, and a mention reaches somebody who has not asked to be in the
> conversation at all. `claim_push_batch` resolves an excerpt for `comment` jobs only, so
> the server agrees rather than trusting the copy layer to remember.
>
> **A retracted comment takes its mentions with it.** `delete_comment` sweeps `mention`
> rows alongside `comment` rows, and deactivates the mention relation on a tombstone —
> but never deletes it, because the ledger is what stops a re-mention ringing again.
>
> **Deliberately not built**: mentions in reviews or feed bodies, mention mute settings,
> mention notification grouping, and any form of tagging a person who is not already a
> follow or a participant.

> ### As built — 2026-09-08: a mention you can see, and one you can type (`20260908000100`)
>
> The 2026-08-30 tranche built everything about mentions except the two things a reader
> can perceive, and the founder reported exactly those two: `@silky thoughts?` looked
> like ordinary text, and Silky was not told. Both were true, for different reasons, and
> this section is the settled behaviour. **Everything not restated here is unchanged** —
> the eligibility rule, the ledger, the once-ever stamp, the candidate population, the
> spoiler-safe inbox previews, the push copy and the routing.
>
> **1. A mention is now visibly a link.** Comment bodies render through `SpoilerNote`,
> which drew one string, so a mention that worked and a mention that did not were the same
> glyphs. A confirmed `@handle` is now drawn in the brand maroon (`tone="action"`, the
> same accent every other inline action uses) at semibold, with **no underline** — this
> design language does not underline anything, and the accent is the affordance. The
> sentence around it is untouched, it wraps mid-paragraph like the words either side of
> it, and it is a nested `Text` rather than a touchable view so that a drag beginning on a
> name still scrolls the thread.
>
> Tapping it opens that person's existing profile route — the same one their name in the
> row header goes to. It is announced to a screen reader as a link labelled
> "{handle}, open profile"; the `@` is punctuation and is not read out as "at".
>
> **What lights up is decided by the server, never by re-parsing the body.** The spans are
> built from `activity_comments.mentions`, which is already filtered through
> `can_view_profile` for this reader. So a handle that is not a confirmed mention — nobody
> holds it, the reader has blocked them, the comment is a tombstone — stays ordinary text
> and is not tappable. Highlighting a handle the server did not confirm would offer a
> route to an account out of a string the author controls.
>
> Where the body spells an old handle and the person has renamed, **the old spelling is
> what lights up and the tap goes to the person**: the ledger carries both, and the text
> is not rewritten under a reader.
>
> **2. A handle you typed is a mention.** The client used to be the only thing that
> decided, and it could only send an id the suggestion list had handed it — so typing a
> friend's handle, which is what anybody who knows the handle does, posted a comment that
> read like a mention and notified nobody.
>
> `_resolve_comment_mentions` now parses the body server-side and resolves each handle,
> so **the server is authoritative about who is notified**. The parse is
> `username_format`'s charset and nothing else, which settles the cases the founder
> listed:
>
> | Typed | Names |
> |---|---|
> | `@silky thoughts?` | silky — a space is not a handle character |
> | `hey @silky, what do you think` | silky |
> | `@silky.` | silky — a comment can end on a name and still read as a sentence |
> | `@silky @silky` | silky, once |
> | `@Silky` | silky — handles are stored lowercase |
> | `email@example.com` | nobody — an `@` inside a word is not a mention |
>
> **Eligibility is not weakened by one account.** A typed handle goes through the same
> `_can_mention` a picked id always faced, so a stranger, a blocked account, a suspended
> one, or somebody who cannot see the activity resolves to nothing. What changed is the
> *route* to a person the author was always allowed to name.
>
> The two sources fail differently, deliberately. An id in the array is a claim about a
> control the author used, so an ineligible one still refuses the whole write. A handle in
> prose is prose: an unresolvable one is quietly not a mention, because a comment
> *about* somebody's handle must not become unpostable.
>
> The client still sends the ids it was offered, and they still matter — they let the
> server prefer a person the author explicitly chose, and they are what carries a mention
> across a rename. They are simply no longer the only source.
>
> **Handle recycling** is the one hazard reading the body introduces, and it is closed by
> the order of resolution: this comment's own frozen `handle` is consulted first, then a
> picked id, then whoever holds the name today. So a body written before a rename goes on
> meaning the person it always meant, and somebody who later takes the freed handle
> inherits neither the mention nor a notification.
>
> **3. One action, one notification.** This reverses 2026-08-30, which filed both a
> `comment` row and a `mention` row for somebody who owned the activity *and* was named
> in it, on the argument that they are two different statements. They are, but one action
> by one person may put at most one line in somebody's Bell. Where the two collide the
> **mention wins**, because "mentioned you in a comment" already implies a new remark on
> your post and the reverse is not true. The same holds for a reply that names its own
> recipient. The suppression is per person: a reply that names a third party still tells
> the person being replied to.
>
> This is safe against the preference switch rather than merely lucky — `comment` and
> `mention` are both the **Comments** category, so a reader who has silenced comments
> loses both either way, and one who has not keeps exactly one.
>
> **Edit semantics**, unchanged in effect and now measured from the typed side too:
> adding a name by editing tells that person once; leaving it there tells nobody again;
> removing it sends nothing and retracts nothing already delivered; and removing then
> re-adding files nothing, for ever. The ledger is what makes that hold, and this change
> does not touch it.
>
> **A tapped notification whose comment has gone** degrades as the comment chain always
> has: the conversation if it survives, the title if the activity has gone, and the
> ordinary unavailable state if the title has left the catalogue too. Nothing is recalled
> and no invalid profile route is offered.
>
> **No new settings, no new analytics, no new notification category.** Mentions remain on
> the existing **Comments** toggle. In-app rows still appear when push is off, as
> everywhere else in the app.
>
> **Autocomplete already exists** and is unchanged: typing `@` still opens
> `MentionSuggestions` over the people this reader may name here. What 2026-09-08 removes
> is the requirement to *use* it.
>
> ### As built — 2026-09-09: anybody you could already look up (`20260909000100`)
>
> The 2026-08-30 rule was "somebody you follow, or somebody already in this thread".
> Once the body became the source of mentions (2026-09-08) that narrowness turned into
> something a reader trips over: you type a handle you know is real, because you searched
> for it five minutes ago, and nothing happens — no error, no suggestion, no
> notification. The founder has widened it.
>
> **The new rule is one that already existed.** A user may mention anybody they are
> legitimately allowed to *discover*, and bingd has exactly one predicate for that
> question: `can_discover_profile` (`20260819000100`), which is what People search
> filters on. It is reused, not restated — a second copy of a privacy rule is a second
> thing to forget to update.
>
> | Case | Eligible |
> |---|---|
> | Approved follow | yes |
> | Already a participant in the thread | yes |
> | Any other profile you could find in People search | **yes — new** |
> | Private account you do not follow | **yes — findable is not viewable, see below** |
> | Blocked, either direction | no |
> | Suspended or deleted | no |
> | Yourself | no notification, and no link |
> | Anybody who cannot see the activity | no |
>
> Self, blocks and suspension are kept by **deleting** their open-coded copies from
> `_can_mention`, because `can_discover_profile` already answers false for all three.
>
> **Private is not unreachable**, and that is `20260819000100`'s decision rather than a
> new one: private means "my activity is private", not "nobody can find me". A private
> account is findable by name so somebody who knows them can ask to follow, while
> everything they wrote stays behind `can_view_profile`. A mention carries *identity* —
> an id, a handle, the spelling the body uses — so it follows discovery, not content.
>
> **What stops this being "everybody, everywhere"** is the second clause of
> `_can_mention`, which is untouched: **the mentioned person must be able to see the
> activity themselves.** So in practice — on a public activity, anybody you could find in
> People search; on a private actor's activity, only that actor's own followers, which is
> the same set that can see the post being commented on. The ceiling of ten mentions per
> comment is unchanged and now does the anti-abuse work it used to share with the follow
> graph.
>
> **The composer follows the rule, with one restraint kept.** A bare `@` still offers only
> participants and follows: that list appears mid-word under a moving thumb, and what
> belongs there is the people you are likely to mean, not a slice of the user table. Once
> a fragment is typed, `mention_candidates` additionally searches discoverable profiles by
> prefix, on the same columns and the same predicate People search uses. You have to type
> a name to be shown a stranger, which is what typing a name means. Every offered row
> still passes `_can_mention`, so the list and the write cannot disagree — asserted as a
> property, not case by case.
>
> **The read had to move with it.** `activity_comments` filtered mentioned identities
> through `can_view_profile`, which was invisible while every mention was a follow or a
> participant. Left alone it would have been a visible regression: a valid mention of a
> discoverable private account would fire a notification and then render as plain text.
> It now uses `can_discover_profile`, the same identity-versus-content line, plus the
> reader themselves — you must be able to see your own name light up in a comment that
> names you.
>
> **Nothing else changes.** `can_discover_profile`, `can_view_profile`, `search_users`,
> every RLS policy, the `comment_mentions` ledger, the once-ever stamp, the edit matrix,
> the reply dedupe, the rendering, the push copy and the routing are all as they were.
>
> **Self mentions** notify nobody, which is the requirement, and as a consequence do not
> render as a link either — `can_discover_profile` answers false for yourself, so no
> ledger row exists to draw from. Letting one in to fix the cosmetics would put a row
> whose only purpose is to notify into the table that records who was notified. Left as
> it is, deliberately.
>
> **Deliberately not built**: hashtags, arbitrary URLs, any other rich text in a comment,
> mentions in reviews or feed bodies, mention mute settings, mention notification
> grouping, scrolling to the exact comment on a notification tap, and any form of naming a
> person who is not already a follow or a participant.


### Watch tagging — Decided for public alpha

While logging a watch, the user may tag who they watched with.

| Rule | Behavior |
|---|---|
| Who can be tagged | Bingd users the tagger follows or who follow the tagger |
| Non-users | Not taggable. The flow offers **Invite them** and enters the invitation flow |
| Maximum | 10 tags per watch |
| Effect on the tagged user | **None to their collection.** Tagging does not mark them as having watched anything |
| Notification | The tagged user is notified |
| Removal | The tagged user may remove the tag from their side. This hides the tag; it does not alter the tagger's log |
| Privacy | Tags inherit the tagger's profile visibility. A private account's tags are visible only to approved followers |
| Blocking | A block in either direction makes tagging impossible and hides any existing tag |

The invite hand-off is the point of this feature as a growth mechanism: it places an invitation prompt at the exact moment of social context.

---


> ### As built — 2026-08-30: the watched-with notice, and a Rank beside it
>
> **The eligibility row above is out of date and has been since 2026-08-17.** "Follows or
> is followed by" was narrowed to an **approved mutual follow** (`_can_tag` is
> `_is_mutual_follow` and nothing else), so that tagging and recommending obey one social
> rule. That narrowing is confirmed rather than revisited here: naming somebody in "Who I
> watched with" is a claim about their evening, and it takes a relationship both people
> agreed to. A one-way follow is refused; free-text companions, where the flow supports
> them, are unaffected and notify nobody, because they are not accounts.
>
> **Exactly once, and it already was.** `20260816000700` made the notice one per
> (tagger, tagged, title) **for good**, and this tranche is what made the row visible
> enough for anybody to notice it firing twice. The behaviour, restated because it is now
> load-bearing on a surface people read:
>
> | What happens | What is sent |
> |---|---|
> | Log with Abisola | Abisola: **one** |
> | The list saved again — autosave, a re-save, a lost reply retried | nothing |
> | The note or the date edited on the same log | nothing |
> | Ravi added later | Ravi: **one**. Abisola: nothing |
> | Abisola removed, then added back | nothing, ever |
>
> Removal is a soft delete (`removed_by_tagger`), the notice is guarded by a permanent
> partial unique index on `(recipient_id, actor_id, subject_id, type)`, and `_can_tag` is
> re-checked under the pair lock immediately before the insert — so a block or an unfollow
> between opening the picker and saving refuses the whole call rather than notifying
> somebody the relationship no longer permits.
>
> **The row says what it is about.** "Suraj **watched 100 Meters with you**" — the title
> inside the sentence rather than on a line beneath it, in the compact form that names a
> season through its show. A title that has left the catalogue falls back to "watched
> something with you". The notification carries the actor, the title and nothing else: no
> note, no review body, no score, and no other companion.
>
> **And it offers Rank, conditionally.** Somebody has just said they watched this with
> you; the useful next act is to place it, and the row previously had none. The control is
> a small secondary button in the row's action slot — the same grammar as *Follow back* —
> shown only when the reader has **not** ranked the title. `viewer_ranked` is resolved
> server-side in the read that draws the row, so there is no local state that could
> disagree — and a collection change now invalidates the inbox, so the control disappears
> the moment they rank it rather than whenever the cache next happens to age out. Without
> that line the obvious sequence — tap Rank, rank it, come straight back — left the
> control still offered, pointing at a state the reader had already reached.
>
> **Rank opens the title page. It does not open the ranking sheet.** A notification is a
> claim about something that may have happened days ago, and dropping the reader into a
> comparison session from a Bell tap is a modal state entered by accident. The title page
> already carries a Rank button, it is where every ranking in the app begins, and it shows
> the poster and the existing score before anything is committed. The row itself leads to
> the same place, so this is a second door onto one destination rather than a second
> behaviour.
>
> **Deliberately not built**: a "remove me from this watch" dispute workflow (the tagged
> person can already hide the tag from their side; a disputed *claim* is a different
> feature and wants beta evidence first — recorded in [`deferred-roadmap.md`](./deferred-roadmap.md)),
> watched-with approval requests, and any notification for a companion who is not a Bingd
> account.


### As built — 2026-08-29: Who I watched with, without going through the rating

The Ranked menu gains one row, directly under the writing row: **Who I watched with**. It opens the canonical log sheet on the log occurrence that already exists, with the companion picker expanded and the note composer closed, so the keyboard stays down.

Companions were reachable only through *Change your rating*, which opens the bucket chooser — so the way to correct who you watched something with ran through a control that offers to re-rate it. The founder's device pass called that hidden, and it is: the row somebody looks for is named "Who I watched with" and the row they had to press was named something else.

**It edits; it does not create.** No ranking session starts, no bucket is written, no second `user_media` row and no second activity. `useSetCompanions` remains the only writer, so watched-with notification stays exactly as once-only as it is from every other door, and the note, its spoiler and visibility state, the watch date and the existing companions are untouched. Opening the row writes nothing at all: a row that is opened is not a row that is edited.

### As built — Bingd Awards, shipped 2026-08-18

v0.6 listed Achievements under §8 **Deferred** and specified them in [`backlog.md`](./backlog.md) §1. They shipped. This block is the record of what shipped, and the specification in the backlog is now historical.

**Twenty tracks, thirty badges, and no table behind any of it.**

- Reached from **Profile → Awards**, as a sheet. A grid where locked and unlocked sit together, because the locked slots are the reason to come back and they only read that way beside the unlocked ones.
- **Every award is derived from canonical tables** — `user_media`, `rankings`, `watchlist`, `follows`, `title_recommendations`, `invite_attributions`, notes. There is no award table, no event log and no stored progress. An achievement system with its own event log is a second source of truth about somebody's collection, free to disagree with the first. *(2026-08-28: one table now exists — `award_unlocks`, the crossing ledger behind the social loop. It stores no progress and the sheet never reads it; the sheet stays derived.)* *(2026-08-30: and where the two could disagree, they no longer do — a **collection**-derived tier is revoked when the collection stops supporting it, so the ledger and the derived sheet agree about the fifteen tracks that count what is in the collection right now. The five **history** tracks are permanent, and there the ledger can honestly stand while a count falls. See the As-built block for `20260904000100`.)*
- Tiered, with progress shown on anything countable, and each track states what earns it.
- **No social surface**: no comparison, no leaderboard, and nothing is told to anybody else. *(Since the profile unification, another person's sheet is viewable from their profile — see the visibility note below — which is still not a comparison: it is their sheet, read under the viewer's ordinary visibility. And since 2026-08-28 "nothing is told to anybody else" is no longer the whole truth: crossing a tier is announced, once — see the As-built block dated 2026-08-28 below. Still no comparison and no leaderboard.)*
- **Ten of the twenty tracks still render an emoji placeholder** rather than drawn art, asserted by test so the number cannot drift silently. [`deferred-roadmap.md`](./deferred-roadmap.md) §14.

**What a watch-based award counts, and what a visitor sees (clarified 2026-08-27).** "Watch 50 movies" counts **unique logged titles** — rows of `user_media`, one per `(account, title)`, which ranking also writes because ranking is the watch claim ([§10](#10-ranking-system), decided 2026-08-24). A rewatch or a corrected date never mints a second unit. Opening somebody else's Awards computes **their** progress from the same canonical rows: the collection-based tracks read the `logged_collection` projection (20260827000400), which is §22 applied — the logged *titles* inherit profile visibility exactly as rankings do, while the watch date and note text stay private at every visibility level, so a visitor's Movie Muncher equals the owner's own and their drill-down simply carries no dates. One two-party fact remains with no cross-user read by design — Hype Courier's sent recommendations — and it is shown as **withheld** ("Only they can see this one"), never as a zero the database did not assert. Activated invites were withheld on the same reasoning until later the same day, when the founder reversed it for that aggregate alone — the Invite Instigator paragraph below. This paragraph exists because a real device showed `Movie Muncher 0 / 50` on a profile whose header said 34 movies: the award was reading a table whose policy answers a visitor with zero rows and no error.

**Genre Gremlin is 14 / 16 / 17 distinct genres, rebalanced 2026-08-20.** It was 12 / 14 / 16, and the founder's Preview verdict was that the whole ladder was too easy and too compressed rather than that one number was wrong. Measured over the loggable catalogue by `scripts/awards/genre-ladder-report.mjs` — which is reproducible, unlike the calibration the previous thresholds rested on — the old ladder cost a median of **15 / 27 / 62** logged titles, against 250–300 for every other Gold in the set. The new one costs **27 / 62 / 116**, roughly doubling at each step.

**Gold is 17 of 18 and deliberately not 18.** Seventeen lets a reader miss any one genre; eighteen names the rarest row in the catalogue and demands it. Documentary is carried by 6 of 1,814 loggable rows and Animation by 10, and the last genre costs a median of **126** further titles against 45 for the seventeenth — so 18 would convert breadth into a scavenger hunt, which is the one thing the award is not for.

**Moving a threshold un-earns a tier, and that was accepted rather than mitigated.** Awards are derived live with no unlock ledger, so a tier is recomputed rather than held: Dabbler goes back from anybody on 12 or 13 genres, Mixer from 14 or 15, Chaos Collector from exactly 16. The population that can affect is the founder's account and test users — there is no external tester — and grandfathering would need the durable ledger that award *notifications* are already waiting on. **This is the last threshold change that can be made for free.** *(2026-08-28: that ledger now exists — `award_unlocks`, the announcement spine of the social loop below — but the sheet stays derived live, so a threshold move still recomputes what the grid shows. What the ledger fixes is the record: a crossing that happened is never un-announced and never re-announced, even when the count later falls below the bar.)*

**Invite Instigator counts activated invitees, and the count is public (updated 2026-08-27).** It counts `invite_attributions.activated_at is not null` — a column that read zero for everyone when this block was written, because nothing wrote it until `20260819000500` gave it its writer (§17's As-built block; "which nothing writes" is history now, not the present). It previously counted link creations, which made it a badge for pressing a button, and the founder's instruction was that the award is for bringing people to Bingd. So the metric was moved to the honest one immediately and the number left at zero rather than the semantic left wrong until the backend caught up.

**The founder reversed the withheld classification on 2026-08-27**: the *count* of activated invites is public achievement data. A visitor entitled to the profile sees the same Invite Instigator progress the owner does — `2 / 3`, `Next: Bring 3 people to bingd` — through `invited_signup_count` (`20260827001100`), a definer scalar gated on `can_i_view` over the owner's own predicate (attributed **and** activated), which is what makes the two numbers equal by construction rather than by synchronisation. Public: the count and the milestone state. Private, unchanged: invitee identities, tokens, timestamps and the raw `invite_attributions` rows, which stay two-party under the same RLS — a visitor's drill-down shows one aggregate row naming nobody: *N people brought to bingd / Who they are is theirs to share.* **Hype Courier remains withheld**, explicitly scoped: one aggregate becoming public is a founder decision about that aggregate, not a precedent that widens every two-party fact.

~~**Award notifications are deferred**, and this is a disposition rather than an oversight. Tiers are computed entirely on the device from raw reads, so **no durable state records which tier an account has reached** — and notifying only on a *crossing* needs exactly that. The `award_earned` type, the `awards` category defaulting off, its preference row and its route to this sheet all exist; only the writer is missing.~~ **Superseded 2026-08-28**: the ledger the deferral was waiting on was built, and the writer with it — the As-built block below. The Invite Instigator constraint recorded with the deferral on 2026-08-27 — *earned Invite Instigator* may carry the award name and the badge and may never name an invitee — was honored in the shipped payload.

### As built — 2026-08-28: the award loop — a crossing is announced exactly once (`20260828000100`)

The canonical contract: **an award milestone newly earned produces exactly one social feed event, exactly one personal congratulations notification, and a push when the account is eligible for one.** Everything below is the mechanism and the two deliberate exceptions.

**The ledger.** `award_unlocks` — primary key `(user_id, award, tier)` — is the durable record of "this account newly earned this tier", written by `_maybe_award_unlocks` from row-level `AFTER` triggers on the eight source tables (`user_media`, `rankings`, `watchlist`, `comments`, `title_recommendations`, `reactions`, `follows`, `invite_attributions`). The trigger fires on the qualifying *action*, whoever performed it: a reaction moves the event **actor's** Heart Magnet, a follow approval moves **both** parties' Mutual Mania, and an invitee finishing their first five moves the **inviter's** Invite Instigator (five since 2026-09-11; §28's product-activation metric is a different number and still ten). Exactly-once is insert-wins on the primary key; replays never reach the triggers at all (the operation ledger answers them first); partial unique indexes on `feed_events` and `notifications` stand behind it as backstops. Proven by 22 PGlite tests, 3 real-Postgres races, and a mutation check.

**Announcement is for post-rollout crossings only.** The migration backfilled every existing account's already-earned tiers quietly (`announced = false`) — nobody's inbox filled with history the morning after. From then on, the **highest** newly crossed tier per award per action gets one feed event (`type = 'award_earned'`, actor = the earner, `media_item_id` null, payload `{award, tier, award_name, tier_label}` and nothing else) and one congratulations notification (recipient = the earner, actorless, same payload). Tiers skipped past in one leap are recorded quietly.

**Two exceptions, both from the visibility contract above.** **Hype Courier** is the one `social = false` track — its progress is withheld from visitors — so it earns the private congratulations and **no feed post**: a public post would disclose the crossing of a count the product refuses to show. **Invite Instigator** participates fully — its count became public achievement data on `20260827001100` — and its payload names no invitee, token, or timestamp.

**The server counts for itself, and the sheet stays the client's.** The trigger metrics are owner-truth reproductions of `tracks.ts` — `award_tiers` seeds 60 threshold rows and `award_genre_patterns` 18 POSIX patterns, both held to the TypeScript by `src/features/awards/awards-server-parity.test.ts`. Two deliberate divergences from the client's viewer-relative counts (`comments_read` filtering; Mutual Mania's `can_i_view`) are documented in the migration header. The Awards **sheet** remains purely client-derived; the ledger drives only the social loop.

> **Amended 2026-08-30.** The sentence that stood here said a falling count leaves the achievement standing while the sheet honestly shows lower progress. That is now true of the five **history** tracks only. For the fifteen **collection** tracks the tier is revoked when the collection stops supporting it, precisely so the ledger and the derived sheet cannot disagree about a claim the app can see is false. `20260904000100`, below.

**In the feed**, `award_earned` renders through the ordinary grammar — "Abisola **earned the** Movie Muncher **award**", award name in the title slot, tier label as the metadata line — with the real award badge (`AwardActivityLead`, `AwardBadge` at 40pt in the poster's 40×60 box) where the poster would be. Comments and reactions work on it because the writers are type-agnostic; `feed_events_read` applies unchanged (`can_i_view(actor)`); `remove_from_collection` and `unlog` never touch award events. Tapping the row opens the earner's Awards — `/profile?awards=1` for your own, `/u/[username]?awards=1` for anybody else's (the public profile gained that param).

**In the inbox**, the row reads "You earned Movie Muncher 🎉" with the award badge in place of the avatar, and a tap routes to the reader's own Awards through the existing chain. **As a push**: `award_earned` joined `_push_eligible` (ten of the twelve types), `claim_push_batch` was rebuilt to let actorless jobs through and to carry `award_name`, and the copy is title "bingd. Awards", body "You earned Movie Muncher" — no emoji in the notification centre, `invite_welcome`'s rule. The `awards` category default flipped **on** by the `20260820000100` mechanism — no data migration, explicit choices preserved — and the settings screen's `pending` badge and its "not being sent yet" explainer are gone. When push is off, or the category is, the inbox row still exists and no push sends: the `BEFORE`-trigger preference gate and the `AFTER`-trigger enqueue make that structural rather than checked.

**Analytics `award_earned` stays deferred**, with a new reason replacing the old one: the crossing is now a server-side fact, and the client has no honest emission point for it. [`analytics.md`](./analytics.md) §4.

### As built — 2026-08-29: the tier is the name, comments are not reviews, and an award says what it was for (`20260901000100`)

**One name, on every surface.** The founder's device showed a notification reading *You earned Comment Gremlin* over an Awards row reading *Whisper*. Neither was wrong alone — "Comment Gremlin" is the track's family name and "Whisper" is the tier that was earned — and that is the defect: the sheet read the earned tier and the feed and the inbox read `payload.award_name`. **The name is the tier that was earned**, everywhere, resolved by one function (`awardAnnouncement`) from the same canonical table `progress.ts` reads. A track whose tiers are metals keeps its family name — a row headed "Bronze" says nothing about what was done and three of them say less — which is the rule the sheet has always applied and the reason the founder's own example copy reads *earned the Movie Muncher award*.

**Before the first tier the row is the family name and the badge is dim**, never the next tier's name: handing over the reward before it is earned leaves nothing to arrive later. After a tier, the row is titled by it and its badge is drawn earned, in colour.

> **Amended 2026-08-30: the title is muted too, until a tier is earned.** The badge
> dimmed and the title stayed full ink, so a locked row read as an earned one that
> happened to have a grey picture beside it — and a sheet of twenty is scanned for exactly
> one thing, which of them have been won. Both halves of the row's identity now move
> together: muted while the track is at zero, ink from the first tier onward and at every
> tier after it.
>
> The muted tone is the palette's `text.secondary`, from the tokens rather than a hex, and
> deliberately not `text.tertiary` — the lighter of the two greys is what the detail line
> beneath would then outweigh, and a title fainter than its own subtitle reads as broken
> rather than as locked. **The progress and the next-tier requirement stay fully
> readable**, which is the whole point of a locked row: it has to say what would earn it.

**The second line explains the achievement.** A feed row's subtitle was the metal — *Bronze* — which is not product copy. It is now the threshold sentence `tracks.ts` already holds for a finished track: *Watched 50 movies*, *Wrote 20 comments*, *Brought 3 people to bingd*. The inbox row gains the same line under *You earned … 🎉*. Derived in one place from the award and tier keys, so the feed and the inbox cannot quote different numbers for one event; a track a bundle has never heard of falls back to the payload's names and drops the second line rather than guessing a number.

**Comment Gremlin counts comments, and nothing else.** It counted comments *plus* published reviews and said so — "Write 100 comments or reviews". The founder's ruling is that a review is a considered thing you publish about a title you ranked, a comment is talking to somebody under their activity, and one counter rewards neither. The track keeps its names, its artwork and its thresholds; the copy is now *Write 20 comments*. The client fact and the server metric both dropped the note term in the same change, held together by the parity test, and the `award_on_note` trigger is gone with the reason it existed.

**Review awards are deferred to their own pass**, deliberately and not invented here. [`deferred-roadmap.md`](./deferred-roadmap.md) carries it.

**The historical treatment, which is the founder's explicit call.** A tier already on the ledger that the comments-only count no longer supports is **revoked**, along with the feed post and the congratulations that hang off it — so the ledger tells the truth about the rule in force, and no surface goes on claiming an award the Awards sheet no longer shows. It is narrow (one track, and only tiers that fail the new metric), deterministic (the metric is a pure function of `comments`), and it leaves every legitimately-earned tier alone. A revoked tier can be earned again later and announces then, once, through the ordinary ledger. This is the one place this schema has taken an achievement back, and the reason is that the achievement was measuring something the product no longer counts.

### As built — 2026-08-30: an award the collection still supports (`20260904000100`)

The founder earned a Softie Hours tier, removed the titles that earned it, and the badge stayed — over an Awards sheet that was, correctly, showing a count below the bar. The ledger and the sheet were each telling the truth and the pair was incoherent.

**The founder's decision: a tier whose requirement is a claim about the CURRENT collection is held only while the current collection satisfies it.** The distinction is not a matter of taste, it is what the requirement *says*:

- *Watch 25 dramas* is a claim about a collection. Delete the dramas and there is nothing it is true of; the badge is then asserting a state the app itself can see is absent, on a screen listing the very titles it counted.
- *You invited three people who joined* is a claim about events. Nothing later makes it untrue — and neither does deleting a comment un-write it, nor does somebody removing their reaction un-react it.

**The classification is a table, not a list somebody typed.** `award_tracks (award_key, metric_kind)` is seeded from `AwardTrack.needs` in `tracks.ts`, the field that already names the fact each track counts: `needs` in `watched`, `watchlist` or `rankings` is a **collection** metric, and the other five are **histories**. `awards-server-parity.test.ts` holds the seed to the TypeScript exactly as it already holds the thresholds, and `award_tiers_track_fk` means a twenty-first track cannot be seeded without being classified — it fails the migration rather than defaulting quietly to permanent.

| Kind | Tracks | Behaviour |
| --- | --- | --- |
| **collection** (15) | Movie Muncher, Season Snacker, the seven genre tracks, Passport Mode, Time Hopper, Genre Gremlin, Two-Screen Life, Queue Dragon, Rating Rascal | Held while the threshold is met; revoked and re-earnable |
| **history** (5) | Invite Instigator, Comment Gremlin, Hype Courier, Heart Magnet, Mutual Mania | Permanent, whatever any count later does |

**Mutual Mania is the one argued rather than derived.** Its count *can* fall — an unfollow, a block — so the shape of the metric would allow revocation. It is deliberately not made reversible: it is a claim about other people's standing relationships, and revoking on it would mean one person's unfollow silently deletes another person's badge, feed post and notification with no act of their own involved. That is a different product decision; it is on the [deferred roadmap](./deferred-roadmap.md), not in this migration, and the parity test pins the boundary so widening it is a deliberate edit in two files rather than a slip in one.

**What revoking takes, and the one thing it cannot.** The tier's ledger row, its `award_earned` feed event and its `award_earned` notification, keyed on `(award, tier)` exactly as the partial unique indexes that guarantee one of each are. `push_outbox` cascades from the notification, so a push still queued never leaves the server; `feed_event_causes`, reactions and comments cascade from the event. **A push already delivered to a phone cannot be retracted** — the platforms have no such call — so a reader told about Sob Lord ten minutes before deleting the titles keeps that lock-screen line until they clear it. Everything the server owns is removed; the notification centre is the operating system's.

**Only the unsupported tier.** Each tier is measured against its own threshold, which is also what makes Two-Screen Life's per-tier cap correct: losing Chaos Collector at 17 genres leaves Mixer at 16 and Dabbler at 14 standing, and their announcements — which are true statements about tiers still held — stand with them.

**Re-earning is a fresh attainment cycle, and exactly one of each.** Crossing again writes a new ledger row with a new `value_at_unlock` and `earned_at`, one new feed announcement, one new congratulations, and one push if the account is eligible. That is only possible because the revocation took the old announcement out of those permanent partial unique indexes with it — an announcement outliving its unlock would refuse the next one in silence.

**Every destructive path reaches it, by construction.** Deferred constraint triggers on `delete` from `user_media`, `watchlist` and `rankings` — the three tables — so *Remove from collection* (which is `rank_unrank` then `unlog`), `unlog`, `set_watchlist(false)`, the watchlist invariant that clears a saved title when it is logged, `rank_unrank`, and the next writer somebody adds all arrive at the same place.

**Deferred, and that is the load-bearing word.** `rank_rebucket` and `rank_again` end at `_rank_finalize`, which deletes the old `rankings` row and inserts the new one in one transaction. An immediate trigger fires between those two statements, sees one ranking fewer, revokes Rating Rascal and deletes its post — and the insert that follows re-earns it and posts again. **Moving a title between bands would have announced an award the reader already had, every time.** `deferrable initially deferred` moves the check to COMMIT, where the transaction's final state is the only state there is; a removal and a re-addition in one transaction likewise revoke nothing. Both properties are pinned, and both fail if the deferral is removed.

**Concurrency, stated rather than overclaimed.** Two removals landing together serialise on `_award_lock`, the account's advisory lock, taken by the revocation at commit and by nothing else — so a tier is revoked once and no orphan post or notification survives. The unlock detector deliberately does **not** take that lock: it runs from `AFTER INSERT` triggers on `user_media`, so taking it there put it ahead of the ranking band lock and turned one account's award lock into a coarse write lock over every collection write it makes — which two of this repo's own race suites caught within a single run. One window is therefore left open and named: an addition whose detector has already run, followed by a removal that commits before it does, revokes a tier the final count supports. That is a **missing** unlock, never a stale one — nothing unsupported survives and nothing is duplicated — and the account's next collection write earns it back with exactly one announcement.

**The reconciliation.** Existing unsupported collection-derived unlocks are removed by the same rule at the bottom of the migration, the shape `20260901000100` used for Comment Gremlin: the set is frozen into a temporary table so the three deletes cannot disagree, and only tiers whose metric is below their own threshold are touched. Supported tiers and every history track are untouched.

**Two push corrections came out of the same work.**

*The claim-to-send window* (independent review 78, MAJOR; narrowed again by 78b). `push_outbox` cascading from the notification stops a *queued* push leaving the server, and the migration header originally claimed an already-**delivered** push was the only thing that could not be stopped. That was wrong by one step: `claim_push_batch` hands the sender a payload and leases the row for five minutes, so a revocation committing while the sender is still working deletes a row nobody is reading any more, and the push goes out for a tier that no longer exists.

The sender now asks `live_push_jobs` which of its claimed ids still have a queue row and drops the rest — **after** it has built every message, which is where 78b insisted it belong: a check run earlier leaves the whole of the message-building phase inside the window it is meant to be closing. It also **fails closed**: if the database cannot answer, nothing is sent and nothing is settled, the lease expires, and the batch is claimed again. Sending is the direction that cannot be taken back.

**What is honestly left is the dispatch itself** — the milliseconds between that answer and the request leaving. A database read and a network send cannot be made one atomic act and no platform offers a recall, so the boundary is stated at its true width rather than at "already in flight".

*An award push that had never been sent.* Writing the test above found something older. `claim_push_batch` ends with a filter on the actor's profile that was `p.id is not null` — which reads as "the actor has gone" and behaves as "there is no actor". The award congratulations is the only actorless notification in the schema, and `20260828000100` added the escape (`or n.actor_id is null`) for exactly that reason. The `20260830000100` rebuild, which added a `mention` branch to the join two lines above it, was assembled from an ancestor that predated the escape and reverted it. **Every award congratulations since then was claimed, dropped from the returned batch, and then reaped** — no failure count, no `last_error`, no backlog, nothing to notice. It is the same `create or replace`-from-the-wrong-ancestor trap that cost `add_comment` its pair lock on PR #48, and the same one `20260828000100`'s own header warns about. Restored, with a test on the whole path rather than on the enqueue, and its counterpart pinning that a job whose actor genuinely has gone is still reaped.

### As built — 2026-08-30: the Awards sheet has one order, and it never changes

**Twenty rows, in one fixed sequence: the three that say what Bingd is for — Movie
Muncher, Season Snacker, Invite Instigator — and then the other seventeen in their three
category runs (activity, genres, exploration).** Position is a property of the track and
of nothing else: not of what has been earned, not of how close a tier is, not of what was
unlocked most recently, and not of whether a number could be read this time.

What this replaces: earned rows were promoted above locked ones within their own area,
and a row whose count could not be read sank to the bottom. Both are defensible in
isolation and both do the same thing in the hand — **the sheet a reader closes is not the
sheet they reopen**. Crossing a tier moved the row that crossed it *and* every row it
passed, so the reward for an unlock was a list to re-learn; a transient read failure did
the same for no reason at all. A fixed order is what lets somebody find Space Brain where
Space Brain was.

The earned state is not lost by this — it is said, loudly, by the badge and by the tier
name on the row itself, which is where a state belongs. **No separator and no category
heading** in this pass: the three runs read as grouped without a rule drawn across the
sheet to say so. Locked/earned styling and tier naming are unchanged. The reader's own
sheet and a permitted other-profile sheet are ordered identically, because both call the
same comparator over the same twenty keys.

### As built — 2026-08-30: every legitimate season, and a recommendation audit that changed nothing

**Seasons.** Acceptance reported a series showing fewer seasons than it has. Three things
came out of tracing it and they are different in kind, so they are stated separately.

1. **The show in the report is the provider's own doing.** TMDB models JUJUTSU KAISEN as a
   single 59-episode Season 1 under `/tv/95479` and publishes no Season 2 there. Bingd
   shows Specials and Season 1 because that is the season list TMDB serves, and no
   ingestion rule can produce a season the provider does not have. Recorded rather than
   worked around: inventing a season boundary the provider does not publish would put a
   claim in the catalogue that nothing backs.
2. **A season list was written once and never revisited** — a real defect and the generic
   version of the report. The client only re-read a series that had *no* seasons at all,
   and `media_refresh_due`, which exists for exactly this, is drained by no schedule. A
   show that gained a season after somebody first opened it stayed short of it for good.
   The season list now has its own seven-day freshness window, separate from the 150-day
   descriptive one, because the season list is the one field on a series that grows.
3. **No season row had an episode count**, because the running edge function predated the
   payload that sends one. That is a deployment gap, not a code defect, and the lesson is
   recorded in [`api.md`](../architecture/api.md): an edge function is covered by neither
   the OTA, CI, nor the release gate. A scoped `hydrate-seasons` backfill repairs the
   existing rows.

Nothing here can lose data: `tmdb_upsert_seasons` upserts on `(parent, season number)` and
has no delete in it, so a re-read keeps season ids stable — rankings, watch state and
progress stay attached — and a short or failed provider answer cannot replace a more
complete cached set. Episode-level tracking is **not** part of this and remains where it
was: [`deferred-roadmap.md`](./deferred-roadmap.md) §22.

**Recommendations: audited, unchanged.** "Jobs and Creed keep appearing" was measured
against deployed data rather than reasoned about — 154 distinct titles across 621
impressions in three days, a ceiling of 6 for any one title, and both named films
reachable from two of the reader's top-ranked anchors each. Every hypothesis worth having
was checked and each came back negative: invalidation, refresh completeness, fallback
pinning, consumed titles, deterministic order. So **no code changed**, and the experiment
that would answer the question properly is written down at
[`recommendations.md`](../architecture/recommendations.md) §9 and
[`deferred-roadmap.md`](./deferred-roadmap.md) §30. Tuning taste weights or adding
randomness on one account's impression would have been guessing with a straight face.

### As built — 2026-08-28: the Feed ↔ Leaderboard toggle

A compact two-state control sits in the Feed header, immediately beside the notification
bell, using the **same component** as Collection's Poster/List toggle rather than merely
the same styling. Feed glyph on the left, trophy on the right.

**The two toggles behave differently on purpose.** Collection persists its choice across
launches; this one does not. Leaderboard is an alternate social surface, not another way
of drawing the homepage, so a launch that opened on it would have replaced the homepage.
Within a mounted session the choice survives, which falls out of the tab staying mounted
and is not worked for.

Toggling the trophy replaces the Feed's whole content area — Trending included. Returning
leaves the feed exactly as it was.

### As built — 2026-08-29: the toggle moved out of the app bar

The Feed/Leaderboard control spent one day beside the notification bell. The founder's
physical review moved it, and the reasoning is worth keeping: **the app bar is the one
row that is identical on every tab**, so a control appearing on exactly one of them makes
the app's most stable landmark move — and it put a *content* decision in the chrome,
next to a control about something else.

It now sits in a **content header row**, opposite the heading of whatever is directly
below it:

```
TRENDING NOW                         [Feed] [Trophy]
THIS MONTH ▼                         [Feed] [Trophy]
```

The app bar is the wordmark and the bell again, with the bell's position and hit area
untouched. In Feed mode the left side is drawn only when the Trending shelf will actually
render — the shelf returns nothing when it has nothing, and a heading over an absent
shelf is a label for nothing.

### The leaderboard — new 2026-08-28, timeframes added 2026-08-29

A subsection of Social interaction rather than a section of its own: it is a second view
of the same tab, reached from the toggle above, and numbering it separately would have
renumbered every section after it for a surface that shares the Feed's screen.

#### Why monthly

Films and TV seasons are low-frequency. A weekly board is mostly zeroes and is decided by
whoever had a free Saturday; an all-time board is decided once, by whoever joined first,
and then never moves. A month is the shortest window that produces a number worth
comparing and the shortest that resets often enough for second place to be worth playing
for.

The window is the first day of the current month to the same day next month, half-open,
in **UTC** — stated rather than inherited, because `current_date` reads the connection's
timezone and PostgREST does not pin it. A per-viewer timezone would make two people
disagree about who is winning, which is worse than a boundary that moves at UTC midnight
for somebody in Auckland.

#### Which month a watch belongs to — corrected 2026-08-30

**The watch date, or failing that the day the title entered the collection.**

The monthly metrics used to require `user_media.watched_on`, and that column is optional
by design: `set_bucket` creates a collection row without one, the Log sheet stamps a date
in a second call the reader may never make, and "I watched this and I do not remember
when" has been a first-class state since 2026-08-24. Founder acceptance found a followed
public account with two ranked films absent from a board that was listing accounts with
one and two — and on nonprod five of twelve accounts had no dated row at all, so five
people could not appear on the monthly board whatever they did.

That is not a stricter metric. It is a board that excludes a class of user for using an
affordance the product offers them, and — the half that is invisible in the app — it
misreports where everybody below them stands.

So `coalesce(watched_on, created_at)`, UTC on both halves so the fallback cannot disagree
with the month boundary. It is a **fallback and never an override**: a dated row counts
exactly where it counted before, a film logged in March with no date counts in March, and
one dated later moves to the month it was actually watched. `created_at` is written once
by the writer and no later edit moves it, so nothing here can be gamed by re-touching a
row.

Rejected: stamping a date at write time (it puts a claim in the column that the reader
declined to make, and repairs nothing already written) and counting an undated row in
every month (one row, twelve points).

**What is not promised, and it is not new.** A row is attributed to one month at a time
and counts once on any board — `user_media` is keyed by title, so there is nothing to
double — but that month can **move**, because a watch date is editable and correcting one
is the point of having it. A title logged undated in March and dated to April in April
scores on March's board and then on April's. `log_watched` has always upserted
`watched_on`, so a March-dated row re-dated to April did exactly this before today.
Pinning a row to the first month it ever scored in needs a ledger of "already counted
in", which is a real mechanism against a marginal vector: the boards are consecutive, the
earlier one is no longer readable by anybody, and the alternative is a product that
refuses to believe a reader who corrects a date. Recorded rather than left to be
discovered.

All time is unchanged — it has no date test, because there is no month to get wrong. The
Reviews metric is unchanged: `note_first_published_at` is stamped whenever a review
becomes public, so it has no gap of this kind.

#### This month and All time — added 2026-08-29

The heading is a **dropdown**, using the same interaction as the Movies/TV/People
selector, at section-header weight so it sits properly opposite the toggle:

```
THIS MONTH ▼        ALL TIME ▼
```

Two values only. **This month is the default and stays the primary competitive
mechanic** — it resets incumbent advantage, which is what makes second place worth
playing for. All time is curiosity, historical standing, and a way of finding the people
who are actually active; it is decided once and then barely moves. Week and year are not
built and are on the deferred roadmap. There are no separate tabs: the dropdown is the
whole navigation, and the timeframe is named in exactly one place on the screen.

**The timeframe is remembered; the mode is not.** These are one line apart in the code
and conflating them is the easy mistake:

| | Persisted? | Why |
| --- | --- | --- |
| Feed vs Leaderboard **mode** | **No** | Leaderboard is an alternate surface. A launch that opened on it would have replaced the homepage with a scoreboard. |
| Leaderboard **timeframe** | **Yes**, per account, locally | Once the reader is *in* the board, which timeframe they read it in is a preference about the same surface — the Collection Poster/List argument exactly. |

So a fresh launch opens Feed, and tapping the trophy opens the board on the timeframe
they last chose.

#### As built — 2026-11-23: one control row, and a title counted once

Founder brief "Leaderboard UI & Counting Refinement". It supersedes the 2026-08-29
dropdown heading, the 2026-08-30 month fallback above, and the 2026-11-22 filter sheet.

**Layout.** The mode toggle keeps its row; in Leaderboard mode nothing sits opposite it.
Under it, one control row: the category as the browsing pages' marquee dropdown (All
Titles, Movies, TV Shows, Reviews) on the left, and `All time | This month` as the compact
switch on the right, wrapping onto its own line when the two do not fit. Then LEADERBOARD,
the Feed tab's one section heading, then the rows. No filter icon, badge or summary line.

**Defaults and memory.** All Titles and **All time** by default; a reader's stored
timeframe (This month included) is kept. Category and timeframe are both remembered per
account, locally (`leaderboard.metric`, `leaderboard.timeframe`); the mode still is not.

**Counting** (`20261130001300`, `_leaderboard_counts`, shared by `leaderboard` and
`my_leaderboard_standing`). A point is a **distinct watched title**, never a ranking
operation. Movies, whole shows and seasons are separate units: All Titles counts all three,
TV Shows counts shows and seasons, Movies counts films; a show and its first season are
two. Watched means a collection row not marked in progress with a watch event of its own
that is not show-promotion bookkeeping, so placing a show from its seasons' average (and
its Undo) counts nothing. **All time** counts each such title once, dated or not, and still
excludes rows whose provenance is `imported` (a ranked or rewatched import is native). **This
month** counts titles with a native-dated viewing (`today_default`, `reader`,
`unattributed`) in the UTC month: no fallback to a recording time, no credit for diary
dates, rankings, corrections or a backlog entry logged as "Earlier". Reviews are unchanged.
The one limit: a title logged today with the sheet's Today kept is believed to have been
watched today; the board never supplies a date nobody gave.

#### The leaderboard is not an exception to discoverability — amended 2026-08-30

A private account the reader has not been approved by **is on the board**, as a minimal
row. It used to be absent, count and all.

The reversal is the 2026-08-19 reasoning applied one surface further on: privacy is about
what somebody wrote, not about whether they can be found. And a board that silently omits
people does a second thing — it **lies about where the reader stands**. Fourth of ten is
reported as third of nine, and the account the reader cannot see is often the one they
would most want to ask to follow.

**What an unapproved viewer gets for that row, and nothing else:**

| Shown | Withheld |
| --- | --- |
| Leaderboard position | Match percentage |
| Display name, `@handle`, avatar | Shared-title count |
| A restrained private marker (a lock beside the handle; the word to a screen reader) | Which titles are ranked, and their scores |
| The selected metric's count — Titles, Movies, TV or Reviews | Collection, reviews, feed activity, awards, watch dates, goals |

**The metric count is the disclosure, and it is a deliberate decision.** A leaderboard is
a ranking, and a ranking with the number removed is not one — the position alone already
implies a band. So one aggregate becomes visible: how many titles, films, seasons or
reviews. It names nothing and dates nothing, and it is the same order of disclosure as
the follower count a private profile shell has always shown.

**The projection is the privacy rule.** `leaderboard` returns `viewable` alongside
`visibility` and nulls `match_percent` and `shared_count` at the server for a row the
caller may not read. The client is not trusted to conceal anything, because a client that
is handed a private field is one modified build away from showing it. `viewable` and
`visibility` are two questions and both are needed: an approved follower of a private
account is private *and* viewable and gets the ordinary row.

**Tapping is unchanged.** It opens the same profile route as any other row, which is the
existing locked shell with its Follow / Requested control. Nothing here decides privacy;
a special case would be a second place for it to be wrong.

**Blocks, suspension and deletion still remove the row entirely**, in both directions.
Eligibility is `can_view_profile OR can_discover_profile`, and the second is
`20260819000100`'s identity gate: it refuses a block either way, refuses a non-active
account, and refuses the caller themselves — whom the first admits. A deleted account has
no `profiles` row to be found. `entrants` comes from the same population, so the pinned
standing's denominator and the list agree.

**There is no leaderboard opt-out**, and the founder deferred one rather than the
implementation arguing for it: the row is the identity `search_users` and the follower
lists have returned since 2026-08-19, plus one number.

### The four metrics

Chips read **Titles | Movies | TV | Reviews**, defaulting to Titles. Titles is the total
and Movies and TV are its two halves, so they sit beside it and the different question
comes last. Four metrics, and no more.

| Metric | This month | All time |
| --- | --- | --- |
| **Titles** | unique rankable titles with a watch date in this calendar month | unique rankable titles watched, ever |
| **Movies** | the same, films only | the same, films only |
| **TV** | the same, seasons only | the same, seasons only |
| **Reviews** | reviews **first published** this month | titles the account **currently has** a public review on |

**Watch-date semantics, not logging-date.** Logging a July film in August is not an
August watch. The cost is that a row with no date counts in no *month*, which is right: a
memory without a date cannot be attributed to one without inventing it. **All time drops
the date test**, because there is no month to misattribute to and an onboarding
collection of undated favourites would otherwise count for nothing. That makes it the
same count `_award_metric` uses for Movie Muncher and the same number a profile's
Movies/TV stats already show an authorised viewer — one definition of "watched", three
surfaces.

**Reviews differs in kind between the two timeframes, deliberately.** Monthly is an
*event* (first publication, stamped once); all-time is a *state* (what is public now).
Both are uninflatable, by different mechanisms: the monthly stamp never moves, and the
all-time count cannot exceed the number of titles actually carrying a public review
however many times they are toggled.

**Rewatches cannot double-count structurally.** `user_media` is keyed `(user, title)`, so
a rewatch updates the row in place — there is no shape in which one title appears twice
in one person's count.

**Reviews cannot be farmed.** `note_first_published_at` is a new column, stamped **once**
when a note first becomes public, never cleared, and never moved by an edit. So editing a
review does not mint a second one, and un-sharing then re-sharing does not either.

**Not counted:** the watchlist, private notes, comments, recommendations sent or
received, awards, reactions, and series rows (a series is not loggable, PRD §10).

### Scope and privacy

Global for the friend beta, and **viewer-relative under the privacy contract**. The
population is filtered by `can_view_profile`, so a private account the viewer has not been
approved by never appears — count and all. The same call is a different list for every
caller by construction rather than by a post-filter. Blocks in either direction and
suspended accounts are absent; the caller always sees themselves.

This is the boundary the 2026-08-19 discoverability change does **not** cross: identity is
discoverable, monthly totals are content.

**One deliberate narrowing of §22.** `watched_on` is classified always-private per title
and remains so — the board publishes *how many* fell in a month and never which, never a
date, and never a title, and only to viewers who could already read that account's
collection and timestamped activity.

### Design

The top three carry the app's accent on their rank — no medals, no podium, no confetti,
no XP, no points economy, no streaks. Ties share a rank and sort by handle, so the list is
deterministic; people with zero are absent rather than listed as noughts.

#### The row — revised 2026-08-29

```
1   ◯  Abisola  @abisolaleye                        64
       91% Match · 37 shared
```

Name and handle share the **first** line — the name primary, the handle muted and the
first to shrink — which frees the second line for the thing a leaderboard is actually
useful for. The count is never crushed by a long name.

The second line is **Match and its evidence**, the same two forms the profile shows and
from the same `taste_match` row: `91% Match · 37 shared`, or `Match TBD · 3 shared`.
Visually secondary: this is a leaderboard, and what must read first is who the person is
and what they scored. Match is the reason to tap, not the reason the row exists.

**The reader's own row shows "You" and no Match.** A 100% match with your own catalogue is
a tautology, `taste_match` refuses the case, and an empty placeholder on the row somebody
looks at first would be the feature appearing broken.

All existing Match privacy rules hold unchanged: an unapproved private account is not on
the board at all, so there is nothing of theirs to leak; an account the viewer may read
gets the ordinary treatment.

**The whole row is one tap target**, opening that profile under the ordinary privacy
rules — the locked shell for a private identity, the reader's own profile for their own
row. No chevrons, no second Profile button, no card around each person: the row stays
shaped like the app's other people lists.

When the reader's own rank is past the end of the page, a pinned "You" row shows their
position and the number of entrants; it is drawn only when no visible row is already
theirs, so they can never see themselves twice.

Empty states say what is true and invite: *"No watches yet this month." / "You could take
the first spot."* The all-time wording drops the "yet", where it would read oddly.

### Annual goal completion — new 2026-08-29

Bingd has supported annual Movies and TV goals since 2026-08-16. **Crossing one now
produces a celebration**, in the two halves an achievement has: a social Feed event and a
personal congratulation.

Documented here rather than beside the goal *setting* surface because it is the same
mechanic as `award_earned` — a server-owned crossing, a durable ledger, a feed post and an
actorless notification — and the two should be read together.

#### What counts as completing a goal

A **transition caused by a watch**:

```
count before this watch  <  target
count after  this watch  >= target
```

The count is the one the profile already shows: titles with a `watched_on` in that year,
of that medium, counted once each. Undated rows count for nothing, a series belongs to no
goal, and a rewatch is one title.

Everything the founder ruled out falls out of that shape rather than needing its own
guard:

| | Result |
| --- | --- |
| Opening Profile, a query recalculating, a relaunch | Nothing. These are reads; the trigger is on the write. |
| A goal edited **downward** below a count already reached | Nothing. Setting a goal never checks for completion — a goal is not finished by moving the finish line. |
| An account already past its goal when this shipped | Nothing. There is no backfill, and their next watch has `before >= target`. |
| A goal edited **upward** after a completion, then crossed again | Nothing. One celebration per account, per year, per medium. |
| The next calendar year | Independently eligible. |

`goal_completions` is keyed `(user, year, category)`, and that key is the whole
exactly-once mechanism: a replay, a two-device race and a re-crossing all resolve to the
same row. The target is recorded as it stood at the crossing, so editing the goal
afterwards does not rewrite what was achieved.

#### The two halves

**Feed** — *"Abisola hit their 2026 Movies goal 🎉"*, with the target as a secondary line
("25 movies"). No poster: a film's artwork on a row about a year would attribute the
achievement to whichever title happened to be last. It is an ordinary feed row otherwise —
reactions, comments, the reactor list — and tapping it opens the earner's profile, where
their goals are. It obeys the normal actor visibility contract, so a private account's
completion is seen only by approved followers.

**Inbox** — *"You hit your 2026 Movies goal 🎉"*, actorless, opening the reader's own
profile rather than the social post about them. **Push-eligible** through the existing
notification → outbox → push-sender pipeline; with push off the inbox row still exists and
nothing is sent.

It rides the **Awards** notification category rather than growing one of its own: they are
the same thing to a reader — "you achieved something" — and a switch labelled Awards that
left goal congratulations arriving would be the more confusing outcome.

---

### As built — 2026-08-29: a finished goal is congratulated, and a causal group reads in the order it happened (`20260901000100`)

**The goal's second line.** It was `25 movies` — a fragment under a sentence that had already said *hit their 2026 Movies goal*, and nothing at all in the inbox. It is now *Congrats on 25 movies*, from one function, in the feed and in the earner's own notification alike. The medium travels with the noun (*Congrats on 25 TV seasons*) because a completion says its own sentence in a feed of unrelated activity, where a bare "25 seasons" does not say seasons of what. The year, the medium and the threshold are the configured ones, and the threshold is the value `goal_completions` froze at the crossing, so editing a goal afterwards does not rewrite what was celebrated.

**Top to bottom, one action reads: the awards it earned, then the goal it completed, then the ranking that caused both.** *(This block originally specified the opposite order and was corrected on 2026-08-30 — see the amendment below it.)* The rows one action writes were reading in no fixed order at all. There were two reasons and one key could not fix both.

- **An award is written in the ranking's own transaction.** `feed_events.created_at` defaults to `now()`, which is transaction time, so the rows carry the same timestamp to the microsecond and `order by created_at desc` alone returns them in whatever order the plan chooses — unstable across a refetch and across a page boundary. A serial column would have been worse than nothing: `_rank_finalize` writes `rankings` and `user_media` *before* it posts `title_ranked`, and the award and goal triggers fire at the end of those statements, so insertion order puts the derived events first. **`causal_step`** is the writers stating the order instead: 0 the act, 1 the goal, 2 and up the awards, one step per announced track in the detector's own argument order.
- **A goal completion is not.** A goal is completed by a watch *date*, `log_watched` posts no activity of its own, and the celebration commits seconds after the ranking — a real later timestamp that no tiebreak can reach. So a completion carries **`causal_at`**: its own instant, except that it inherits the timestamp of the reader's newest activity when that activity is about one of the titles that carried the count over. The guard is a fact rather than an interval — *is this the post it would sit directly under* — so correcting the date on a film ranked last year completes the goal at its own moment, at the top, alone, instead of being buried a year down the feed. `created_at` is untouched and is still what a row's relative time is drawn from.

The feed reads `causal_at desc, causal_step desc, id asc`. The third key makes the sort **total** — `id` is a primary key — which is what pagination and refetch need: two rows the first two keys cannot separate would otherwise be free to swap between pages and drop or duplicate an activity. Unrelated activity is unaffected, because different transactions have different timestamps; a causal group sits together because its members share one.

> #### Corrected 2026-08-30: the consequence sits **above** its cause (`20260902000100`)
>
> The mechanism above is right and is untouched. **The direction it was read in was
> wrong.** `causal_step` was specified ascending, on "cause before consequence" — which
> is the right order for a sentence and the wrong one for a list read newest downwards.
>
> This feed is reverse chronological. Earning the award happened *after* the ranking that
> earned it, and every other pair of rows in the feed puts the later one higher. The
> causal group was the one place where an older event outranked a newer one:
>
> ```
> Suraj earned the Hitchhiker award            causal_step 2   the later event
> Watched 15 non-English titles
> Suraj ranked Fullmetal Alchemist, S1         causal_step 0   the act that caused it
> ```
>
> **A higher step is a later event**, which is what the column always recorded and is now
> what the sort says. Two awards earned by one action keep the fixed order
> `_maybe_award_unlocks` assigned walking `p_awards`, read back last-announced-first — the
> same "later above" rule applied inside the group rather than a second convention. The
> clause is stated in one place per reader: the PostgREST order in
> `src/features/feed/use-feed.ts`, which serves the feed, a profile's activity and the
> comment-thread page alike, so live insertion, a fresh launch, a refetch and a page
> boundary all produce the same list. It is emphatically **not** a reversal of the array
> the hook returns: a client-side reverse would fix the screen and break pagination at the
> seam between two server-ordered pages.
>
> #### When a congratulations is allowed to exist
>
> The founder's requirement is that nothing congratulates an act that has not finished.
> The schema meets it **structurally rather than by timing**: every award and goal
> announcement is written by an AFTER-ROW trigger on `user_media` inside the writer's own
> transaction, so the feed event, the inbox row and its `push_outbox` job commit exactly
> when the writer commits, or not at all. There is no queue and no deferred job that could
> land early, and a transaction that rolls back takes all three with it.
>
> Two flows, both correct:
>
> - **Ranking a title that was not already logged.** `_rank_finalize` writes `rankings`
>   and `user_media` and then posts `title_ranked`; the award trigger fires at the end of
>   the `user_media` statement, which is why the order is *declared* by `causal_step`
>   rather than taken from insertion order. An abandoned session never reaches
>   `_rank_finalize`, writes no collection row, and announces nothing.
> - **Logging a watch and then ranking it.** `log_watched` creates the `user_media` row,
>   so the award is earned and announced by **the log** — a completed act with its own
>   `title_logged` activity to sit above. A ranking that follows is a second act, and
>   abandoning it changes nothing that was already true. **This is the canonical cause for
>   an award earned on a watch-only path**, stated rather than left to be guessed at:
>   watch-only logging is a first-class state (2026-08-24) and its awards are the log's.
>
> A goal is the one derived event whose cause is a watch *date* rather than a write, which
> is what `causal_at` exists for; the correction above is what puts it at the top of its
> group instead of the bottom.

> #### And the half `causal_step` cannot reach: the Log sheet buckets before it ranks
>
> `causal_step` orders rows that **share** a `causal_at`. Ranking a title straight from
> search produces exactly that: `_rank_finalize` writes the collection row and posts the
> activity in one transaction, and the award trigger fires in between.
>
> **The Log sheet does not.** Its first tap is `set_bucket` — "bucketing implies logging",
> so it creates the `user_media` row — and the collection award triggers fire *there*. The
> sheet then stamps the watch date in a second call, where a goal crossing announces. Only
> after that do the comparisons run and `title_ranked` post, a minute later. So the award
> is genuinely the older row, by a real timestamp no tiebreak can reach, and the feed read:
>
> ```
> Suraj ranked Whiplash                  the later row, on top
> Suraj earned Movie Muncher             the award it looks like it earned
> ```
>
> which is founder acceptance A failing through the commonest path in the app. Found by
> independent review 76.
>
> **The fix is the goal's own instrument, pointed the other way.** A goal commits *after*
> its cause and looks backwards to adopt its timestamp; an award earned at log time commits
> *before* its cause, so the cause reaches back and adopts the award. `_rank_finalize`
> does it when it posts the activity, under two facts and no interval:
>
> - **the announcement names this title.** `feed_event_causes` — one row per derived
>   event a single title caused — is written by the collection award trigger and by a
>   single-title goal crossing, so the writer says which title announced it rather than a
>   reader guessing from a clock; and
> - **nothing of the reader's happened in between**, which is the guard
>   `_maybe_goal_completion` already applies from the other side, and what keeps a film
>   logged in March and ranked today from hauling a five-month-old award to the top of the
>   feed.
>
> **The title link is recorded because no timestamp could do it**, and independent review
> 76b is why. The first version bounded the adoption by time — at or after this title's
> `user_media.created_at`, before this activity, with nothing in between — and every one
> of those bounds is satisfied by a *different* title's award: log A, log B, have B cross a
> tier, rank A, and B's award was adopted into A's group and shown to A's followers as the
> consequence of ranking A. Two writes seconds apart in one sitting, neither producing
> activity, are indistinguishable by *when*. So the writer says *which*, which is the same
> move `causal_step` is.
>
> **The cause lasts exactly as long as the title's tenure in that collection.**
> `feed_event_causes` is keyed to the `user_media` row, and `unlog` and
> `remove_from_collection` both delete that row, so the cascade takes the cause with it.
> Without it, logging a title, earning an award, unlogging, then logging and ranking the
> same title months later would let the old award be adopted into the new ranking's group —
> the row acting as a reusable adoption token across collection lifetimes (independent
> review 76d). The announcement itself is never taken back: it is a past-tense fact about
> an act, and only the link that would let a later act claim it goes.
>
> **A missing row means "no ranking may adopt this", and that is the right default** — for
> the eight award call sites that are about a comment, a reaction, a follow or an invite and
> have no title; for a goal crossed by several titles at once, which has no single cause;
> and for every announcement written before the table existed. In each case it stands at its
> own moment, which is where it stood before.
>
> **It is a side table and not a column on `feed_events`, and independent review 76c is
> why.** `feed_events_read` authorises **whole rows** on `can_i_view(actor_id)` — there is
> no column-level projection anywhere in this schema — so a column would have been readable
> by any client allowed to see the award. That is a disclosure the award row exists to
> refuse: `media_item_id` is left null on `award_earned` precisely so the row does not name
> a title, and its payload is exactly `{award, tier, award_name, tier_label}`. The sharpest
> case: earn an award on a title and then remove it from the collection — the award event
> survives, deliberately, so the link would have named a title the collection itself no
> longer shows. `feed_event_causes` has **no client surface at all**: RLS on with no policy,
> and the grants revoked, which is `push_outbox`'s pattern and its reasoning.
>
> Both the award and the goal are reached, though they land at different instants: the
> bucket tap creates the collection row and the award announces there, then the sheet stamps
> the watch date and a goal crossing announces at that moment. When the ranking wrote the
> collection row itself the award shares a `causal_at` with the activity already, the
> strict inequality is false, nothing is adopted, and `causal_step` does the work as before.
>
> **Only `causal_at` moves.** `created_at`, the id, the payload, the reactions and the
> comments are untouched, so a feed that has already shown the award re-sorts it rather
> than being handed a second one, and the row still says how long ago it happened.
>
> #### Logging posts no feed activity, and that is why this was needed
>
> `title_logged` is a permitted event type and **nothing has ever written one**; only a
> ranking, a season completion and a watchlist add become activity. So an award earned at
> log time has no activity of its own to sit above, and when a ranking follows, that
> ranking is the activity the act produced.
>
> **The announcement is not withheld and must not be.** The canonical cause of an award
> earned at log time is the log, which is a completed, durable act: the title is in the
> collection with a bucket and a watch date, it counts toward every collection metric, and
> it stays counted whether or not a ranking follows. Withholding would mean somebody who
> logs without ever ranking earns awards they are never told about — the watch-only
> semantics the founder's brief explicitly forbids breaking.


## 15. Notifications and activity awareness

**New in v0.6.** This resolves a structural absence in v0.5, where the brand system referenced notifications but no notification feature existed anywhere in scope, information architecture, entities, tests, or metrics.

> **The canonical strategy is [`notifications.md`](./notifications.md)** (2026-09-06), and it is the source of truth for every type: what is live, what is implemented-disabled, what is deferred and what has been rejected, with the trigger, the deep link, the dedupe rule, the settings group and the conversion metric for each. This section states the requirement; that document states the whole matrix and is deliberately more granular than the Settings screen.
>
> **The doctrine, in four sentences.** A notification must help somebody act on something relevant — never "open bingd." It earns the interruption in one of four ways: another person interacted with you, something you explicitly saved became actionable, a friend created a timely conversation, or a meaningful progress state is about to expire. Every one deep-links to the object it promised; a proactive push whose only destination is the feed should not have been sent. And there must be **both** a per-type dedupe *and* a global cap across every proactive type — initially two per rolling seven days with about 36 hours between them — from which direct person-to-person notifications are exempt, because suppressing "somebody replied to you" to protect an engagement budget is the wrong trade in every direction.
>
> That is the rule in item 19 of §2 ("if there is nothing true to say, send nothing") given a shape that can be checked.

### Build posture — Decided for public alpha

Build the **entire** system in v1: event generation, in-app inbox, per-category preferences, and a delivery abstraction that can route to inbox, push, or both.

**Push is installed but off.** `expo-notifications` and the Apple and Google push credentials are configured in the **first** development build. Push **delivery** is flagged off at launch. *(As built: the module shipped, the credentials and the native configuration did not, and no delivery flag was ever built. See the two notes below.)*

> **As built:** the module is in every build and the credentials are not. See the As-built block at the end of this section.
>
> **Corrected 2026-08-24.** This note previously ended "the distinction decides whether enabling push needs a new binary, and it does not." That was wrong. The module being present decides whether a new native *dependency* is needed, which is a smaller thing. Push notifications ship in `public/push-v1`, and turning them on **does** require a new production binary and a store submission — because the production *native configuration* changes: the iOS APNs environment and the Android `googleServicesFile`. See [`deferred-roadmap.md`](./deferred-roadmap.md) §4 and [`docs/architecture/push.md`](../architecture/push.md).

> **Why this specific arrangement.** Push requires native configuration. If the module is absent when the app reaches the stores, enabling push later requires a new native build *and* a new store submission — plus a dependency change, autolinking and a native module graph that all move together.
>
> **What this actually bought, stated correctly (2026-08-24).** Having `expo-notifications` present from v1 removed the *dependency* half, not the *binary* half. The native configuration it needs — `aps-environment: production` on iOS, `googleServicesFile` on Android — was never declared, and neither can be changed over the air. So enabling push is three lines of native configuration and a new production binary, not "a server-side flag plus an over-the-air JavaScript update" as this paragraph originally claimed. That is still meaningfully cheaper than adding the dependency late, and it is not an afternoon.

### v1 event set

| Event | Inbox | Push (when enabled) |
|---|---|---|
| Someone joined from your invite | Yes | Yes |
| You joined from someone's invite | Yes *(added 2026-08-23)* | Yes |
| New follower | Yes | Yes |
| Follow request received | Yes | Yes |
| Follow request approved | Yes | No |
| You were tagged in a watch | Yes | Yes |
| Someone reacted to your activity | Yes | Yes |
| A queued change needs attention | Yes | **Never** |
| You earned an award *(row added 2026-08-28; no writer existed before `20260828000100`)* | Yes | Yes |

### Deliberately excluded from v1

**Friend-activity notifications** ("someone you follow ranked something"). This is publicly reported as one of Beli's strongest retention notifications and is the obvious early-traction addition. It is held back because the launch cohort is small and concentrated: with 30–60 people all ranking heavily in the same two weeks, it would fire constantly and read as spam.

### Scheduled nudge — Decided, ships with push

Maximum twice weekly. **Friday ~18:30 and Sunday ~16:30, local time.**

**Required: conditional on real content.** The nudge reports something true — "3 films landed in your friends' top 20 this week," or "someone you follow ranked something on your watchlist." **If there is nothing to say, it sends nothing.** A static "come back" reminder is not acceptable; it is the notification most likely to cost the push permission that the invite and tag notifications depend on.

**Evidence note.** The 7–10 PM peak-viewing window is evidenced by Nielsen streaming data. The choice of Friday and Sunday specifically is **inference, not data** — Friday catches the "what are we watching tonight" decision before it is made, Sunday catches weekend planning with an evening left. Both slots sit just ahead of the peak window. Days and times are Provisional and should be revised from open-rate data.

### Preferences — Required

A **Notifications** sub-page under Settings with:

- Per-category toggles for every event class.
- A master **Turn all off**.
- Honest reflection of OS-level permission state. If the operating system permission is denied or revoked, the screen must say so and offer a link to system settings rather than showing enabled toggles that do nothing.

### Permission timing — Recommended

Never request push permission at first launch. Request after the user's first successful invite or first follow, when the value is concrete.

---

### As built — 2026-08-19: taxonomy, categories, and what a preference actually governs

Reviewed at 23f PASS. Where this block and the v1 event set above disagree, this block is what ships.

**Twelve notification types**, at the time this paragraph was written. The canonical names are `follow`, `follow_request`, `follow_approved`, `comment`, `reaction`, `watch_tag`, `recommendation`, `recommendation_ranked`, `invite_activated`, `invite_welcome`, `friendship`, `award_earned` — since joined by `goal_completed` (2026-08-29), `mention` (2026-08-30) and `invite_joined` (2026-08-31), each recorded in its own block below. `_push_eligible` is the list of which may reach a lock screen and is the one place a new type has to be added deliberately.

> **`recommendation_ranked` added 2026-08-27** (`20260827000600`). The other end of a recommendation: when the recipient first reaches a completed **ranking** for the title, each outstanding delivered recommendation is fulfilled and its sender is told — "Suraj ranked The Martian from your recommendation" — with the notification pointing at the recipient's exact `title_ranked` feed event. See the second 2026-08-27 As-built block below for the lifecycle and the once-only semantics.

> **`friendship` added 2026-08-27** (`20260827000200`). The accepter's own durable record of approving a follow request — see the 2026-08-27 As-built block below. Deliberately in **no category** (the unmapped-type rule delivers it unconditionally: a record of your own action is not a preference axis) and **not push-eligible** (a phone buzzing about the reader's own tap is noise).

> **`invite_welcome` added 2026-08-23** (`20260823000100`). The only type whose recipient is a *brand-new* account: it is filed for the **invitee** by `redeem_invite`, names the inviter, and is the first thing anybody sees in Bingd. It exists because the invitee was the one party to an invitation being told nothing — §17 already creates their follow and already notifies the inviter, so a person who joined through a friend's link arrived to a follow they never watched happen and an empty inbox. A beta tester reported it as a Feed that starts empty.
>
> **Exempt from the category gate, like `follow_request`**, and for a related reason: it fires once, at account creation, for somebody who has never opened the settings screen and has nothing there to have chosen. A preference that could silence it could only ever be silenced by accident.
>
> **Exactly one per account, for ever.** The mechanism is the insert's position inside `redeem_invite` — it is reachable only when the `invite_attributions` row was genuinely new, and `invitee_id` is that table's primary key. A partial unique index backs it up. **It is an inbox row.** As of 2026-08-24 it is also a push: `invite_welcome` is one of the eight eligible types, and like every other it is pushed only because the inbox row was written first.

> **`invite_joined` added 2026-08-31** (`20260831000100`), and it is the inviter's half of
> the row above. It **replaces** the generic `follow` notification acceptance used to
> file rather than arriving beside it — one act, one row — and it says the thing that
> was previously only said at activation, days later or never. It shares the `invites`
> category with `invite_activated`, is push-eligible because the row it replaced already
> was, and survives the invitee unfollowing because joining stayed true. A **private**
> inviter keeps `follow_request` instead, since that row is the only Approve and Decline
> in the app. §17 carries the full reasoning and the relationship-state table.

**Eight categories, one per kind, each with its own default.** `recommendation` had been in no category at all, so the trigger's `case` returned null, the unmapped-type rule delivered the row unconditionally, and **a recommendation could not be switched off** — by accident rather than by decision. That is the defect the settings screen would otherwise have shipped on top of.

| Category | Types | Default |
|---|---|---|
| `follows` | `follow` | **on** |
| `follow_accepted` | `follow_approved` | **on** |
| `comments` | `comment` | **on** |
| `reactions` | `reaction` | **off** |
| `watch_tags` | `watch_tag` | **on** |
| `recommendations` | `recommendation`, `recommendation_ranked` | **on** |
| `invites` | `invite_activated` | **on** |
| `awards` | `award_earned` | **on** *(off until 2026-08-28)* |

`reactions` defaults off because it is the only event whose median notification carries nothing beyond "somebody saw this". `awards` defaulted off because **nothing wrote one**; `20260828000100` gave `award_earned` its writer and flipped the default to **on** through the `20260820000100` mechanism — no data migration, and an explicit choice already made in settings is preserved.

**Absence means the default, not "enabled".** There is no preference row per category per signup and no backfill when a category is added; absence resolves to the category's own default. The data migration therefore expanded only `enabled = false` rows — under the old semantics a `true` row was indistinguishable from no row, so expanding one would have manufactured a deliberate opt-in out of silence.

**A preference governs creation, not delivery.** The gate is a **before-insert trigger that returns null**: off means the row was never written.

> **Decided 2026-08-24, when push arrived: one axis, and it is structural.** These switches govern push too, and not because anything consults them a second time. `_apply_notification_preference` is a `BEFORE INSERT` trigger returning null, and a row skipped by a before-row trigger fires no after-row trigger — so the `AFTER INSERT` trigger that writes `push_outbox` is unreachable for a suppressed notification. **No notification row, no push**, by construction rather than by a check that could be forgotten. No per-channel settings were added. See [`docs/architecture/push.md`](../architecture/push.md) and [`deferred-roadmap.md`](./deferred-roadmap.md) §4.

**`follow_request` is unsilenceable**, stated as its own condition in the trigger. It is a task rather than news: somebody is waiting on an answer.

**Settings offers a switch per category plus two master groups** — everything social, and everything about you — over a **Turn all off**, and it reflects the OS permission state honestly.

#### Routing

Each type has an ordered chain whose last link always resolves. Staleness is read from the holes `my_notifications` already leaves — a null actor handle, a null media item — rather than from a second existence query, which would be a second authorisation surface and the one most likely to get it wrong.

| Type | Target | Fallback |
|---|---|---|
| `follow_request` | requester's profile | unavailable notice |
| `follow` | follower's profile | unavailable notice |
| `follow_approved` | approver's profile | unavailable notice |
| `friendship` | requester's profile | unavailable notice |
| `comment` | the exact feed activity | the title, then unavailable |
| `reaction` | the exact feed activity | the title, then unavailable |
| `watch_tag` | the Movie or Season | unavailable notice |
| `recommendation` | the Movie or Season | recommender's profile, then unavailable |
| `recommendation_ranked` | the recipient's exact ranking activity | the title, then unavailable |
| `invite_activated` | the joined user's profile | unavailable notice |
| `invite_welcome` | the inviter's profile | unavailable notice |
| `award_earned` | the reader's own Awards sheet | — |

~~**Comment and reaction route to the title rather than to the exact feed event, deliberately.**~~ **Superseded 2026-08-26**: the per-event route exists (`app/activity/[id].tsx`, reading one event by id through `feed_events_read`), and comment, reaction and — since `20260827000600` — `recommendation_ranked` all open the exact activity, with the title as the surviving parent when the event is gone. The deferral in [`deferred-roadmap.md`](./deferred-roadmap.md) §6 is closed.

> **One rule between the post and the conversation** (founder, 2026-08-30). The physical
> report was "a small bar of empty space between the activity and the comments", opening a
> comment notification — and it reproduced from a direct Feed tap too, which is the fact
> that named the cause: both routes render the same subtree, so it was never
> route-specific, never a loading state, and never platform-specific.
>
> It was **two rules with a band of empty page trapped between them**. `ActivityRow` ends
> in a `borderBottomWidth` of its own — the separator the Feed draws between cards — and
> this screen added a second `View` carrying a `borderTopWidth` and a `marginTop`
> beneath it. That gap is the bar.
>
> The second rule is removed. The row's own is kept, because it is the divider that
> belongs there and every other card in the app has it. No negative margin was used to
> close the gap, no touch target was collapsed, and the thread's own rhythm is untouched:
> the first comment sits the same distance below the rule as every later one sits below
> its neighbour. One post, one rule, one conversation.
>
> **The post on that screen shows its reactions** (founder, 2026-08-29). It did not, and
> the cause was neither caching nor a slow query: the screen fetched no reaction data at
> all and drew no control, deliberately, alongside the comment, watchlist and recommend
> controls it still omits — "a row of actions at the top turns a message into a post to be
> worked on".
>
> That reasoning holds for the other three and they remain absent. It does not hold for
> reactions, because a count is not an action offered — it is part of what the post *is*,
> the way the score and the note are, and the same post reading "6" in the Feed and blank
> here is the app disagreeing with itself about a fact.
>
> **Parity, through the shared implementation rather than a second one.** The same
> `useReactions` (against one id instead of a page), the same `ReactionPill` picker, the
> same `ReactionDetail` reactor list, and the same `ActivityRow` control — so the viewer's
> own reaction sits in the action slot and is subtracted from the cluster beside it, the
> tap toggles the default, the long press opens the picker and the cluster opens the
> people, all by the Feed's rules and not a copy of them. No count is ever computed on
> this screen. Privacy needs no separate argument: `reactions_read` gates every row on
> `can_i_view` for the event *and* for the reactor, which is the policy the Feed's
> identical query already meets, and the id list stays empty until the event resolves so a
> hidden activity is never probed.

#### What is **not** built

- ~~**Push is dark.**~~ **Built 2026-08-24 (`public/push-v1`); delivery is pending a production binary.** Registration, delivery, permission timing and deep-link routing all exist: `register_device_token` / `revoke_device_token`, a `push_outbox` fed by an `AFTER INSERT` trigger on `notifications`, and a `push-sender` Edge Function that talks to Expo Push. What is **not** yet true is delivery to a phone, and the reason is native rather than server-side — the production APNs environment and the Android `googleServicesFile` are new native configuration, so a **new production binary** is required. The friend-beta binary is deliberately unaffected: its fingerprint does not move and it keeps receiving over-the-air updates. See [`deferred-roadmap.md`](./deferred-roadmap.md) §4 and [`docs/architecture/push.md`](../architecture/push.md).
- **Re-verified 2026-08-23**, after a real follow produced an inbox row and no phone notification. Every stage after the native module is absent: zero calls to `requestPermissionsAsync`, `getExpoPushTokenAsync` or any notification listener; no import of `expo-notifications` anywhere in `src/` or `app/`; `device_tokens` present with no writer and no `register_device_token` RPC; `tmdb-adapter` the only Edge Function; nothing anywhere calls Expo Push, FCM or APNs. **The founder received no push because nothing in this repository has ever been able to send one.** That is an unbuilt feature behaving as expected rather than a defect — but §15's build posture above and the §27 checklist both read as though push credentials were configured, and both now carry corrections. **Superseded 2026-08-24:** every stage listed here now exists. The paragraph is kept because it is the record of how the gap was found, and because the conclusion drawn from it at the time — that no new binary would be needed — was itself wrong and is corrected above.
- **The scheduled nudge** does not exist. It was deferred with push and stays deferred: nothing drains `push_outbox` on a timer, so it is the scheduler that is missing rather than the delivery path. [`deferred-roadmap.md`](./deferred-roadmap.md) §4.
- **`invite_activated` gained its writer on 2026-08-19** (`20260819000500`) and is no longer in this list. It is filed by `_maybe_activate_invite` at the activation transition — server-side, once, and not from a client observing a column. It respects the `invites` category, is not written across a block, and is not written when the inviter has gone. §17 As built.
- ~~**`award_earned` has no writer**, and this is a disposition rather than an omission. Award tiers are computed entirely on the device from raw table reads; **no durable state records which tier an account has reached**, so a *crossing* cannot be distinguished from a *state*, and exactly-once delivery is impossible without an unlock ledger. An award notification that fires twice is worse than one that never fires.~~ **Superseded 2026-08-28**: `award_unlocks` is that ledger, `20260828000100` is the writer, and the exactly-once demand the deferral insisted on is met by insert-wins on its primary key. §14's As-built block dated 2026-08-28, and the closed [`deferred-roadmap.md`](./deferred-roadmap.md) §5.

### As built — 2026-08-27: acceptance leaves a record, and a comment push carries the comment

Two founder corrections from physical beta use, shipped in the external-beta polish tranche.

**Accepting a follow request files a durable `friendship` record** (`20260827000200`). Before this, approval deleted the actionable `follow_request` row and nothing replaced it — the Bell kept every social fact except the one where two people connected. The shape chosen is **resolve-and-create**, not transform:

- The `follow_request` row is still cleared exactly as before; an Accept control must never be drawable twice. The requester's own `follow_approved` notification is untouched.
- Approval additionally inserts one `friendship` row to the **accepter**, actor the requester, born **pre-read** — it reports the reader's own tap, and a row born unread would badge an action they just took.
- **Exactly once, with no new machinery**: the insert rides the same operation-id claim and consumption of the pending `follows` row, under the same pair lock, that has always made approval single-shot. A retried operation returns `already_applied` before touching anything; a second approval finds no pending row and raises before the insert commits.
- `payload.mutual` freezes whether the accepter also followed the requester **at the moment of acceptance** — a later unfollow does not rewrite what the row said. The Bell renders the mutual case as **"You and Abisola are now friends"** and the one-way case as the ordinary "Abisola now follows you", with a follow-back control offered exactly when the relationship gate would show one.
- Routing: the requester's profile, same chain as the follow family.

**A comment push leads with the comment** (`20260827000300`). The founder's report: the visible line was all metadata — who, that they commented, a long title — and the thing the person wrote was nowhere. Comment pushes are now **title: "Abisola commented" · body: "“That ending was wild” · Spider-Man: Far From Home"**.

This deliberately relaxes exactly one cell of the no-free-text-in-push rule, on three conditions enforced server-side in `claim_push_batch`:

1. **Already authorised** — the recipient is the activity's owner or a replied-to commenter; the comment is content written *to* them, readable in full one tap away.
2. **Never a spoiler** — a spoiler-marked comment ships no excerpt (the author asked for a tap between reader and text; a lock screen has no tap) and falls back to the metadata sentence.
3. **Resolved at claim time** — a comment deleted before the drain yields no excerpt and the copy falls back rather than quoting something retracted.

The server carries at most 180 characters; the sender tidies to one line and elides at 120. Reviews, notes, bios and search terms remain structurally excluded — `claim_push_batch` has no column for them.

### As built — 2026-08-27, second tranche: a recommendation that hears back, and an inbox with rhythm

Two founder requests, shipped together (`20260827000600`).

**The recommendation lifecycle now closes.**

> recommendation sent → recipient **ranks** the title → recommender receives **one** fulfilment notification → the notification opens the recipient's **exact ranking Feed activity**.

- **What fulfils**: the recipient's *first* completed ranking of the title — the `rankings` insert inside `_rank_finalize`, the one place a ranking is created. It is the same `not v_replaced` fact that gates the `title_ranked` feed event, so a fulfilling rank always has a post to point at. Opening the sheet, picking a bucket, logging, watchlisting or abandoning a session fulfils nothing.
- **Once, ever, per recommendation**: `title_recommendations.fulfilled_at`, written in the ranking's own transaction and guarded by `is null`. A Rank Again, a bucket change, a lost-response retry (the operation ledger returns the prior answer without re-entering the body) and a concurrent second device (serialised by the media lock; raced in `concurrency/races/recommendation.mjs` C5) all notify nobody twice. A partial unique index on `payload.recommendation_id` backs the guard the way the welcome's index backs `redeem_invite`. The column is granted to **no client role** — the sender hears through the notification or not at all.
- **Several recommenders**: each outstanding delivered recommendation is its own row, so each sender receives their own single notification, all pointing at the same event.
- **Only delivered recommendations that preceded the rank**: a *pending* (held) request does not fulfil, and accepting one after the title was ranked delivers a recommendation that simply never fulfils. Recommending an already-ranked title remains allowed — the current contract has never prevented it — and earns no retroactive credit; the row can only fulfil if the recipient unranks and later ranks afresh, at which point the recommendation did precede the qualifying rank. Nothing was backfilled at migration time.
- **Privacy is the feed's own rule**: fulfilment and notification are decided separately. Every matching row is consumed; only senders passing `can_view_profile(sender, ranker)` — no block either way, sender active, ranker public or followed — are told. A sender refused at rank time is refused for ever, so lifting a block later cannot fire a stale notification. `pending`-state rows, the recommendation's own privacy posture, and the note-free payload are all unchanged.
- **Copy**: inbox and push both say **"Suraj ranked The Martian from your recommendation"** (seasons through the standard compact form: "…ranked The Legend of Vox Machina, S1 from your recommendation"). Push rides the existing pipeline — `recommendation_ranked` is push-eligible, shares the `recommendations` preference category (two ends of one exchange, one switch), and carries the same five-field tap payload every push carries; the tap lands where the inbox tap lands.

**The inbox gained hierarchy without furniture.** The founder's screenshot: every kind of event running together as one undifferentiated column. What shipped, deliberately short of a redesign:

- A hairline rule between rows, inset to the text edge so the avatar column stays unbroken — the house divider (`border.hairline`, double hairline width), never a card per row.
- Three age shelves in the existing small-caps maroon heading voice — **Today**, **This week**, **Earlier** — using the same rounding as the relative timestamps so a row never sits under a heading its label contradicts. Headings render only when they separate something: at least two shelves, or a Follow-requests section above. No tabs, no per-type categories, no filters.
- Everything else held: parchment ground, unread as tint + maroon dot + spoken "Unread", timestamps secondary, row actions (Approve / Decline / Follow back) inset to their row's own text edge, the bell + gear settings control untouched.

### As built — 2026-08-30: an inbox row that says what was said

The founder's report, holding a phone: **"Ravi commented on your activity" is not enough
to know whether to open it.** One line is.

**A comment, reply or mention row carries a compact preview** under the sentence, at the
row's ordinary secondary-text density, one line, elided. Nothing else about the inbox
moves: the Today / This week / Earlier shelves, the hairline dividers, the avatars, the
unread tint and dot, and the row actions are all as they were. A long comment does not
grow a row — 140 characters from the server, one line from the renderer.

**Spoiler safety is the server's, and that is a deliberate exception.** Everywhere else in
Bingd, spoiler masking is viewer-relative and decided on the client (`shouldMask`), because
a masked body is readable by exactly the accounts an unmasked one is and a server-side
filter would be a claim a modified client walks past. The inbox is the one surface where
that reasoning does not hold: the row appears without being opened, the reader did not ask
to look, and the same string goes to a lock screen. So `my_notifications` withholds the
text and the client is never handed it.

| The comment is | Second line | Push body |
|---|---|---|
| Ordinary | its first line | the comment, as since 2026-08-27 |
| Marked as containing spoilers | **"Contains spoilers"** — never the text | generic; no excerpt, as since 2026-08-27 |
| Retracted, or by somebody this reader may not see | nothing at all | no push exists |
| A **mention** | its first line | **generic — never the comment's text** |

"Contains spoilers" rather than an empty second line: an absent line reads as a rendering
bug, and knowing there is something behind a tap is useful. The preview is spoken as part
of the row's label, because a label on a pressable replaces its children rather than
joining them.

**A row whose comment has been deleted degrades quietly.** No text, no explanation, no
crash: the sentence stands and the tap resolves through the ordinary chain — the
conversation, then the title, then the existing unavailable state. In practice such a row
is usually gone, because `delete_comment` sweeps the notifications it wrote.

---

### As built — 2026-08-29: the row names the activity, and the welcome stays in the app (`20260901000100`)

**The title moves into the sentence.** The inbox drew three disconnected lines — *bingd. founder commented on your activity* / *Marty Supreme* / the comment — and "your activity" is the vaguest possible noun for the one thing on the row that says which activity. The clause carries it now:

| | |
| --- | --- |
| Comment on a watch | *[Commenter] commented on your Marty Supreme watch* |
| Reaction | *[Reactor] reacted to your Marty Supreme watch* |
| Reply to your comment | *[Replier] replied to your comment on Marty Supreme* |
| Mention | *[Mentioner] mentioned you in a comment on Marty Supreme* |

Every placeholder there is the **bingd member who did it**, never a cast member of the title — see [§23](#23-data-and-technical-architecture)'s note on the two domains.

**The noun comes from the activity, not from the title.** *Watch* is a claim about what the activity was, and a comment under a watchlist addition is not a watch — so `my_notifications` returns the subject event's own type and the client reads the noun off it, falling back to the neutral *activity* for anything that is not a watch claim and for a bundle older than the column. A reply is distinguished from a remark by `payload.reply_to`, which `add_comment` has always written and nothing read.

The compact title form is the app's canonical one, so a TV season says which show it belongs to; the standalone subject line is suppressed exactly when the title is already in the clause, so no row says a name twice. The comment preview, its one-line bound, the server-side withholding of spoiler and retracted text, the *Contains spoilers* line, grouping, unread styling, routing and the accessible label are all unchanged — the label is now built from the same three parts the visible row draws, which is what stops the two disagreeing. Push copy is untouched and still carries no comment body.

**The invitee's welcome is an inbox row and not a push.** `invite_welcome` leaves `_push_eligible`. The founder's reason: it fires the moment somebody opens Bingd for the first time, so the lock-screen copy arrives while they are already looking at the app that sent it. **Everything else about it is deliberately untouched** — `redeem_invite` still writes exactly one persistent row, it is still exempt from the category gate (like a follow request), it still names the inviter, still routes to their profile, and still carries the Follow / Follow back / Requested / Following control that reports the edge `redeem_invite` created. The inviter's own notifications, the later activation notification, redemption and attribution are all unchanged.

### As built — 2026-09-25 (`20261021000100`): the author answering without tapping Reply

`_add_comment` filed two kinds of `comment` notification. One told the post's owner, and could not fire when the owner was the commenter. The other told a parent comment's author, and needed a parent. So when the **post author** answered with a new **top-level** comment, nobody was told. Now the author's own top-level comment notifies everyone who had already commented on the post. A **third party's** comment still notifies the author alone, plus the parent's author on a reply. "Everyone who once commented hears every later remark" is the thread spam this rule avoids. There is no new type or preference: it is a `comment` row, push-eligible and covered by the Comments preference, and `payload.participant` lets the inbox word it differently. A mention still suppresses the duplicate row, and there is never more than one notification per person per comment.

## 16. Sharing, deep links, and web fallback

### Objective

Make personal taste legible outside Bingd, convert private enthusiasm into distribution, and give every recipient a useful destination. **Standard sharing is permanently Free.**

### Priority artifact — Decided for public alpha

**The Top 10.** Its card, its `bingd.app/u/<username>/top` web page, and its Open Graph preview are built to a high standard. Other artifacts are functional but basic in v1.

Rationale: a Top 10 is self-explanatory to someone who has never heard of Bingd, it is personal enough to be worth posting, it invites disagreement, and it demonstrates the entire product in one image. A single rank placement generates more share events at a far lower conversion rate.

### Shareable artifacts

| Artifact | v1 output | Visibility and tier |
|---|---|---|
| **Top 10 / Top 5** | Ordered poster set, ranking title, profile link | Free; **polished**; configurable handle visibility |
| Single title placement | Poster, title and year, "#18 in my movies", optional handle, link | Free; owner's data only |
| Public custom list | List title, cover grid, item count, owner, link | Free; list must be Public or Link-accessible |
| Profile snapshot | Top titles, basic stats, profile link | Free; public fields only |
| Friend invitation | Short branded message, optional inviter preview, link, short code | Free; never exposes private data or auto-follows |
| Match card | Match %, shared count, comparison link | **Early traction**; both users' visibility rules apply |
| Milestone / recap | Milestone or period summary | Early traction; basic Free, richer templates Pro |

### Card formats — Decided 2026-08-13

Two canvases, because the destinations are shaped differently. Both are **poster-forward**; posters are what make a shared image stop someone mid-scroll, and TMDB's terms permit them (§19).

| Format | Ratio | Destination |
|---|---|---|
| **Feed card** | 4:5 portrait | Instagram and Facebook feed posts, iMessage, WhatsApp, anywhere an image is attached to a message |
| **Story card** | 9:16 full-bleed | Instagram and Facebook Stories, TikTok, Snapchat, Threads |

The story card is the one users will reach for most, and it needs its own layout rather than a scaled feed card. Two constraints specific to it:

- **Content stays inside the middle 80% vertically.** Every story platform overlays its own chrome at the top and bottom, and a Top 10 whose tenth title sits under a reply bar is a broken card.
- **A 9:16 canvas suits a Top 10 well** — a two-column, five-row poster grid, or a single ordered column. It is a better fit for ten ranked items than a square is.

**Sharing route for v1: the operating system share sheet.** The user taps Share, previews the card, and picks Instagram Stories, TikTok, or anything else themselves. This works from the first build, needs no third-party SDK, and needs no Meta app registration.

**Required native declaration.** Direct "share to Instagram Stories" buttons — which skip the share sheet and open the destination composer straight away — require the destination URL schemes to be declared in the native build (`LSApplicationQueriesSchemes` on iOS, `<queries>` intents on Android). **Those declarations ship in the first development build even though v1 does not use them.** Omitting them means a later addition needs a new binary and a store submission, which is the same trap that AD-10 avoids for push notifications. Direct integration also needs a Meta app ID, which is a deferred external dependency and not required for the share-sheet route.

### Share experience — Required

- Show a preview before the share sheet. Never use a raw screenshot as the default artifact.
- Let the user include or hide their handle and choose from a small set of approved formats.
- Render cards locally to PNG or JPEG so sharing works under weak connectivity.
- Attach a canonical HTTPS link when the content is synced and permitted. Always offer Copy Link.
- Expect destination variation: some apps accept an image, some text and a link, some both. The output must remain understandable if either is stripped.
- Use a text-first branded fallback when artwork is unavailable, uncached, or not contractually permitted.
- Do not require an account to view a public title, list, or basic profile. Require one for follow, save, or match.

### Canonical routes

| Object | Route | No-app web behavior |
|---|---|---|
| Invitation | `https://bingd.app/i/<token>` | Public-safe inviter context, store actions, short code, resume instructions |
| Top set | `https://bingd.app/u/<username>/top` | Ordered public top set with Open Graph preview |
| Profile | `https://bingd.app/u/<username>` | Public top titles, lists, basic profile; private profile returns an access-safe page |
| Title | `https://bingd.app/title/movie/<id>` | Poster, metadata permitted by licence, open-or-install actions |
| List | `https://bingd.app/lists/<id>` | Public or link-accessible list; private or deleted returns unavailable |
| Share artifact | `https://bingd.app/s/<token>` | Stable landing page with Open Graph metadata |

### Token semantics — Required, clarified in v0.6

A share or invite token is a **routing and attribution identifier, never authorization**. Every request re-checks the current visibility of the underlying object.

**Link-accessible** is a named visibility level meaning "any bearer of the link may view this object." When a request arrives, the server still authorizes it — against a visibility level that happens to permit link bearers. The token identifies the object; it does not bypass the check. Changing an object to Private or deleting it invalidates public rendering immediately, and old links return a safe unavailable state.

### Sharing privacy — Required

- Private profiles and private lists cannot produce public web pages.
- Private notes, watch dates, import history, email, account identifiers, tags of private users, and capability state never appear in a share payload.
- The owner controls handle display. A neutral "a Bingd ranking" attribution is available.
- Another user's taste data never appears in a share card unless it is already public and the feature has passed privacy review.
- Artwork in share cards is served from the provider CDN and composited on the user's device under the terms in §19, never rehosted. **Open Graph link previews are typographic in v1 and carry no artwork**, because a server-rendered preview image is served from Bingd's own infrastructure and that is rehosting (§19, item 3).
- Initial public pages are `noindex`.

### Analytics — Required

`share_preview_opened`, `share_sheet_opened`, `share_returned`, `share_link_copied`, `share_link_opened`, `share_app_opened`, `share_install_clicked`, `share_signup_attributed`, `share_activated_attributed`.

> **Measurement rule.** `share_sheet_opened` and `share_returned` are **never** recorded as "share completed." Destination feedback is inconsistent across platforms. The meaningful signals are link opens, app opens, attributed signups, and attributed activation.

> ### As built — 2026-08-19: none of those nine events exists
>
> The measurement rule above is right and has been kept; the event list is a specification for a share funnel that was never instrumented, and **six of the nine describe states this app cannot observe at all** — there is no web property, so a link open, an app open from a link, an install click, an attributed signup and an attributed activation have nothing to record them.
>
> The friend-beta event set is thirteen events and is defined in [`analytics.md`](./analytics.md). The growth events are **`invite_link_created`**, which follows the `invite_link_creations` row rather than the tap, and — since 2026-08-19 — **`invite_redeemed`** and **`invite_activated`**, which follow the attribution row and the activation transition. Sharing is otherwise uninstrumented, deliberately: **opening an OS share sheet is not a share completed**, which is the same rule this section already states.

---


## 17. Direct friend invitations

**Decided for public alpha.** A dedicated flow, not generic content sharing.

### Entry points

Onboarding completion, People, Profile, Settings, and **the tagging flow when a tagged person is not on Bingd**.

### Token model — Decided, resolves v0.5 ambiguity

**One reusable personal invitation link per user**, plus a matching short code.

| Property | Behavior |
|---|---|
| Form | `https://bingd.app/i/<token>` plus a short human-typable code |
| Reuse | Reusable indefinitely by any number of recipients. This is a personal link, not a per-recipient link |
| Expiry | None by default |
| Revocation | The user may revoke and regenerate from Settings. Revoked links show a safe unavailable state |
| Rate limits | On creation, regeneration, and suspicious open volume |
| Scope | Environment-scoped. A non-production token never resolves in production |

Rationale: a reusable personal link matches how people actually invite — pasted once into a group chat. Per-recipient links give cleaner attribution but require knowing the recipient before generating the link, which conflicts directly with the no-contact-upload, use-the-share-sheet decision.

### Acceptance semantics — Decided, resolves v0.5 ambiguity

v0.5 said "accepts or follows" in three places without ever defining the result. The defined behavior is:

1. The recipient must have an account. Acceptance is an **explicit tap**, never automatic.
2. ~~Acceptance **creates a one-way follow from recipient to inviter**.~~ **Reversed 2026-09-08 (§A7, `20260912000100`): a redeemed *personal* invite creates both edges.** A `referral` token still creates this one-way follow and nothing else.
3. ~~If the inviter's account is **private**, acceptance creates a **follow request** instead, subject to normal approval.~~ **Superseded 2026-09-08 (founder, `20260912000200`): a personal invite connects a private inviter too**, because minting a personal link and handing it to a named person is that approval, given in advance. A `referral` token still yields a request into a private owner.
4. ~~The inviter is then **notified and prompted to follow back**. The inviter is never auto-followed.~~ **Reversed 2026-09-08 (§A7): a redeemed personal invite connects both parties.** The follow *back* is created automatically in the same transaction, and the inviter is told at most once — see §26.13 clause 7 and the As-built block at the end of this section.
5. The recipient's identity is **not revealed to the inviter before acceptance**.
6. An active **block** in either direction voids the invitation entirely.
7. Acceptance also records referral attribution, independent of the follow.

**Amended 2026-11-01 (security audit, B-1, `20261024000100`).** Clause 1 was stated and not enforced: the app stored every token it opened and redeemed it in the background, so opening a link and leaving connected two accounts. Now only `accept_invite`, sent by the Accept button, connects anybody. The screen names the inviter first, through `invite_preview`, and says what accepting grants. A token is held only while there is no account to show it to, a new account sees the invitation straight after the profile form, and *Not now* leaves nothing behind. `redeem_invite` remains for installed builds and does nothing, attribution included: it cannot tell a tap from a background call, and an attribution is permanent.

### Recipient paths

| Situation | Behavior |
|---|---|
| App installed, signed in | Verified link opens the invitation screen with inviter context and an explicit Accept action |
| App installed, signed out | Sign-in first, then the invitation screen |
| App installed, different account signed in | Clear disclosure of which account will accept, with an option to switch |
| No app | Lightweight web page: public-safe inviter context, store actions, short code |
| After install | Reopen the same link or enter the short code. **No promise of automatic post-install routing** |

A deferred-deep-link vendor is optional later, only if measured install-to-resume drop-off justifies the cost, SDK, privacy review, and QA burden. It is **not** a v1 dependency.

### Rewards — Decided for public alpha

**No rewards in v1.** Track total invites sent and attributed activations only.

However — **Required** — record `invited_by` and `founding_member` on every account from day one. These cost nothing now and are impossible to reconstruct later, and they preserve the option of granting retroactive recognition or capability grants at any future point.

Any future reward must count **activated** invitees only, so it cannot be farmed with throwaway accounts.

> **Corrected 2026-08-19.** This clause read "recipient ranked at least one title", which contradicts §28's canonical definition — **activation is ten ranked titles** — and would have handed the future resolver two incompatible contracts to write `invite_attributions.activated_at` against. §28 wins, here and everywhere: one ranked title is a tap, and the whole point of gating a reward on activation is that it is not farmable.
>
> **Amended 2026-09-11 — invite activation is five, and it is no longer §28's number.** Founder decision, shipped as `20260916000100`. The correction above was right about the thing it was protecting — a tap must not count — and wrong only in assuming the two questions would stay the same question. They have not: onboarding did not exist in August, and it now ends at **Your First Five**, a pick-and-rank loop five times, after which the account has a list, a score and somebody to follow. Ten therefore sat five titles *past* the point the app itself stops asking, and an invitee who did exactly what they were told finished onboarding while their inviter was told nothing. Production on 2026-09-10 held three attributions and **zero** activations, against invitees with five, zero and five rankings.
>
> So the two definitions now part company deliberately, and each keeps its own job:
>
> | | question | number |
> |---|---|---|
> | **§28 activation** | did this new account get going? | ten ranked titles, 24-hour bound for the rate metric |
> | **Invite activation** (this section) | does this attribution count? | **five** ranked titles — completed onboarding |
>
> **The farm-resistance argument is untouched**, because it was never carried by the ranking count. It is carried by Invite Instigator's tiers — 3, 15 and 50 **separate invitees**, each a distinct account with a distinct attribution row, and `invite_attributions` is keyed by `invitee_id` so nobody is counted twice. Five taps instead of ten does not make three fake *people* cheaper in any way that matters. And a redemption alone still never counts: `activated_at` remains a separate column from `accepted_at`, written only by `_maybe_activate_invite`.
>
> The number lives in exactly two places and they are changed together: the `app_config` row `invite.activation_rankings`, and the `coalesce` fallback inside `_maybe_activate_invite` — so an environment that lost the row cannot silently keep the old contract.

### Privacy and abuse — Required

- No address-book permission and no contact upload, at any stage.
- Invitation payloads contain only allowlisted public display name and avatar, or neutral Bingd copy. Email, phone numbers, contacts, private notes, and destination message contents are never stored.
- An invitation never bypasses private-account approval, blocking, or privacy.
- Rate limits on token creation and on suspicious open patterns.
- Block, report, and revocation are all available.
- Revoked, expired, malformed, non-production, and rate-limited tokens all show safe states without leaking private data.

### Analytics

`invite_link_created`, `invite_link_opened`, `invite_install_clicked`, `invite_signup_attributed`, `invite_accepted`, `invite_activated`, `invite_revoked`, plus abuse events. Returning from the share sheet is never treated as delivery.

---

> ### As built — 2026-08-19 (second pass): the resolver exists, deferred install does not
>
> This block replaces "the link exists, the resolver does not". `20260819000500` gave `accepted_at` and `activated_at` their first writers, and `bingd.app` gained a router. What is still missing is named at the bottom, and it is one thing.
>
> **The invitation contract, and it is permanent.** What a person shares is `https://bingd.app/i/<token>` and nothing else. Not a TestFlight URL, not a Play URL, not a `bingd://` URL — those are *destinations behind* the link, configured in `web/distribution.config.json`, and changing them changes no invitation anybody has already sent. The same URL is valid across development, Preview, TestFlight, a Play closed test, an open test, and both public stores.
>
> **What is now built:**
>
> - **`record_invite_open(token, platform)`** — anonymous, and **returns void in every case**, so an unknown, revoked or cross-environment token is indistinguishable from a live one. It is not a token oracle. Capped per token per hour, because an anonymous caller has no identity to rate-limit. Writes to `invite_link_opens`, which no client may read.
> - **`redeem_invite(operation_id, token)`** — authenticated, after profile creation. Writes `invite_attributions (invitee_id, inviter_id, token_id, accepted_at)` and `profiles.invited_by`. Unknown, revoked and cross-environment are **one refusal**. Self-invitation, blocks in either direction, and a suspended or deleted inviter are all refused. The primary key on `invitee_id` is what makes it idempotent: **no replay, no second token and no second device can move an attribution once written.**
> - **Activation** — `_maybe_activate_invite`, called from `_rank_finalize`, the single place a `rankings` row is created. The criterion is **five ranked titles**, across both categories — ~~§28's ten~~, until `20260916000100` moved it to completed onboarding (see the 2026-09-11 amendment above). The transition is once, from the row lock on a guarded `UPDATE ... WHERE activated_at IS NULL` rather than from any ordering assumption.
> - **The `invite_activated` notification** now has its writer. One row, to the inviter, at the activation transition — not from a client observing a column. Respects the `invites` preference category, and is not written across a block or to an account that has gone.
> - **`invite_redeemed` and `invite_activated` analytics**, both emitted from a server outcome. `acquisition_source: 'invite'` has its first honest writer.
> - **The web router at `bingd.app`** — `/i/*`, `/u/*`, `/title/*`, `/lists/*`, plus the two `.well-known` files. Static, no server, no third-party SDK. Platform routing offers iPhone or Android their own destination and offers a desktop browser both, never guessing.
>
> **Acceptance semantics above are implemented in full.** Redemption writes the attribution, creates the follow of clause 2 and notifies the inviter (clause 4). ~~files a **request** instead when the inviter is private (clause 3) … who is never auto-followed.~~ **Clauses 2, 3 and 4 were superseded on 2026-09-08**, and what is implemented is the superseding rule: a **personal** invitation creates both edges, both `approved`, whatever either account's visibility says, and the inviter is told at most once. A **referral** token still does what clauses 2 and 3 describe. See the As-built block at the end of this section. Clauses 1, 5, 6 and 7 were already met: the tap is explicit, the recipient is unnamed until it commits, a block voids the invitation, and the attribution is written independently of the follow.
>
> The screen also carries clause "an option to switch": it names the account that will be attributed *before* the tap and offers to sign out. The switch first makes **the invitation on screen** the pending one, then signs out — so the invitation survives the switch, and it is the invitation the person was actually looking at. Merely *opening* a second link still does not move anything, because a link tapped is not a decision.
>
> **The first version of this run shipped the attribution and no follow**, recorded here as a deliberate narrowing. Independent review 26 rejected that and was right to: a specification is not amended by a note saying it was not implemented. The reasons offered — a smaller concurrency surface, a stricter reading of the privacy clauses — were arguments for an implementation convenience, not authorisation to change what acceptance means.
>
> **Revocation is now real, and it is here rather than in a later run for a specific reason.** The token model above has promised "revoke and regenerate from Settings" since v0.6, and `invite_tokens.revoked_at` has existed since `20260813001300` with no writer. Until this migration a leaked link resolved to nothing, so the gap cost nothing; this migration makes a leaked link a live attribution vector, so the same change owes the control that takes it back. `revoke_invite_link` revokes and mints the replacement in one transaction — `invite_tokens_one_live` permits exactly one live token, and an account with none is a state the Share control cannot answer — and Settings › Privacy has the confirmed control. Attributions already accepted against the old link are untouched: revoking withdraws the invitation, it does not un-invite anybody.
>
> **An invitation refused because the inviter was momentarily unreachable is retried, up to a point.** A block in either direction and a suspended inviter both produce the same refusal, and both get lifted — so the device keeps the invitation and tries again on later launches, with a fresh operation id each time, up to five refusals in total. It gives up after that because the same refusal also covers a *deleted* inviter, which never recovers. Independent review 26 found the first version discarding these permanently, and 26b found the retry inert because it reused a spent operation id.
>
> **Deferred install attribution is NOT built, and this is stated plainly rather than approximated.** Universal Links and App Links carry a token only when the app is **already installed**. There is no Play Install Referrer path and no attribution SDK, and there will not be one built on fingerprinting, probabilistic matching, clipboard reading or any hidden identifier. The honest mechanism is: the landing page keeps the token in the address bar, and after installing, the visitor **returns to the same page** and taps *I already have Bingd*. If they instead launch Bingd from TestFlight or from Play, **attribution is lost** — silently, and permanently for that person. The page says so before they leave it. Analytics under-counts accordingly and no number anywhere is adjusted for it.
>
> **Invite Instigator counts real people now.** The query is unchanged — `count(*) where inviter_id = auth.uid() and activated_at is not null` — and it has stopped being structurally zero. Links created do not count, links opened do not count, and a redemption without activation does not count.
>
> **What is still not built, and it is one thing:** a **live `bingd.app` deployment**. The site builds, its tests pass, and the two `.well-known` files are generated from one config — but nothing is hosted yet, so **Universal Links and App Links cannot verify and have never been tested on a physical device**. Until that happens the invitation link opens a browser that 404s. This is the one remaining gap between the resolver being written and the resolver working, and it is a founder action rather than an engineering one.
>
> The **Required** half of Rewards above still stands: any future reward must count activated invitees only, which is now a number that exists.

> ### As built — 2026-08-29: acceptance says so, at the moment it happens
>
> **The inviter was being told the wrong thing.** Acceptance filed them a plain `follow`
> row — "Ada Lovelace started following you" — with nothing in it saying this person came
> through their invitation. The sentence that *does* say so, "joined bingd from your
> invite", belonged to `invite_activated`, which `_maybe_activate_invite` files only once
> the invitee has ranked ten titles — ten when this was written, five since 2026-09-11. So
> the interesting fact arrived days late or never, and the moment it actually happened was
> reported as something duller.
>
> That is the redemption/activation confusion as a defect rather than a naming problem,
> and the fix keeps both events rather than merging them:
>
> | | when | who is told | row |
> |---|---|---|---|
> | **Acceptance** | the tap on `app/i/[token].tsx` | invitee **and** inviter | `invite_welcome` + `invite_joined` |
> | **Activation** | the invitee's **fifth** ranking — their tenth until 2026-09-11 | inviter | `invite_activated` |
>
> **`invite_joined` replaces the generic follower row rather than joining it.** Two rows
> naming the same person for the same act is the redundancy §15 exists to prevent, and the
> invite framing is strictly the more informative of the two. The follow itself is
> unchanged — clause 2 still creates it — so what moved is the sentence and nothing else.
>
> **A private inviter still receives `follow_request`, and that is deliberate.** Their
> invitee's follow is `pending` under clause 3, and that row is not an announcement: it
> carries Approve and Decline and is the only place in the app they exist. Replacing it
> would strand the request; adding `invite_joined` beside it would be the redundant pair
> the paragraph above refuses. The invite framing reaches that inviter at activation, as
> it always has.
>
> `invite_joined` answers to the **`invites`** preference category — the switch
> `invite_activated` already uses, because the two rows are two halves of one story — and
> is push-eligible, inheriting the eligibility of the `follow` row it replaced so that a
> copy change cannot silently take a push away. It is **not** deleted when the invitee
> later unfollows: `unfollow` clears `follow` and `follow_request` because those announce
> an edge that has stopped existing, where this announces that somebody joined, which
> stays true. A block still removes it in both directions.
>
> **Exactly once, by position.** Both rows sit after the `invite_attributions` insert,
> which `invitee_id`'s primary key allows to succeed once per account for ever: a replay
> stops at the operation ledger, a second inviter stops at `on conflict do nothing`, and
> there is never a third caller. `notifications_one_welcome_per_account` and
> `notifications_one_join_per_pair` are the backstops for a future writer, not the
> mechanism. Concurrent acceptance is covered by the real-PostgreSQL race suite.
>
> #### The relationship action on both rows
>
> **The welcome row's control was hidden on essentially every welcome ever drawn.** It was
> gated on "no edge exists", and `redeem_invite` creates the invitee's follow as part of
> acceptance — so the row that exists to introduce two accounts said nothing about whether
> they were connected. Both invite rows now **state** the relationship instead of offering
> one conditionally, read from `follow_state_with` at draw time:
>
> | state | welcome row (invitee → inviter) | join row (inviter → invitee) |
> |---|---|---|
> | no edge | **Follow** | **Follow back** |
> | pending | **Requested** | **Requested** |
> | approved | **Following** | **Following** |
>
> "Follow back" is wrong on a welcome — the inviter never followed them, so there is
> nothing to return — and right on a join. **Requested keeps its own word**, for
> `FollowControl`'s reason: collapsing it into Following would tell somebody they have
> access they have not been granted. The two settled states are statements rather than
> offers and lead to the profile the row already opens, where unfollowing and withdrawing
> live; ending a relationship from an inbox row is one mis-tap from a follow nobody meant
> to lose. Nothing is drawn until `follow_state_with` has answered, so the row most likely
> to be Following never flashes Follow first.
>
> **The fresh-install limitation is unchanged and is restated here because this block
> makes acceptance more visible, not more reachable.** Universal Links and App Links carry
> a token only when the app is already installed. Somebody who taps an invitation, installs
> from the App Store and launches from there arrives unattributed — no welcome, no join
> row, no follow — and the recovery is the landing page's *I already have Bingd*. Invite
> analytics remain a **floor**.

> ### As built — 2026-09-08: a redeemed invitation is a connection, not a prompt
>
> **Clauses 3 and 4 are reversed** (founder tranche 2026-09-08 §A7, `20260912000100`, then
> `20260912000200`). "The inviter is never auto-followed" was the rule from v0.5 through every
> block above; a redeemed personal invite now creates **both** follow edges, both approved, in
> the same transaction as the attribution.
>
> The two migrations are one change told in two parts, and they are two files for a reason
> that is not editorial: `20260912000100` had already been executed against staging when the
> review of it and the founder's decision arrived. A migration that has run somewhere is
> history, and editing it would leave a file no database ever ran, a history row describing
> statements that no longer exist, and a production apply taking a path staging never
> rehearsed. So `20260912000200` carries every correction, and the rehearsal stays honest.
>
> The reasoning is not that the old rule was badly implemented. It is that the invitation
> itself is bilateral social intent — one person deliberately shared their personal link,
> and another deliberately used it to join — so making either of them go and find the other
> afterwards was the product asking twice for a decision it had already been given. Everything
> social in bingd is worth more once a graph exists, and this is the one mechanism that
> reliably seeds one.
>
> **No asymmetry survives, and clause 3 is superseded with it** (founder, `20260912000200`).
>
> | edge | state | why |
> |---|---|---|
> | inviter → invitee | **approved**, whatever the invitee's visibility says — and a request that was already **pending** is upgraded to approved | The invitee is the caller. Granting the inviter access to the invitee's *own* account is the invitee's decision to make, and redeeming that specific person's link is them making it |
> | invitee → inviter | **approved**, whatever the inviter's visibility says — and a request that was already **pending** is upgraded to approved | The inviter *did* act: they minted a personal link and handed it to this person, which is the same decision an Approve is, taken earlier and about the same person |
>
> `20260912000100` shipped the second row as "approved for a public inviter, **pending** for a
> private one", on the argument that the inviter is not the caller and that approval by
> anybody other than the target is what `respond_follow_request` exists to enforce. The
> founder's reading supersedes it: minting a personal link is that approval, given in advance
> and to a named person, and asking for it again when they walk through the door is the
> product asking twice for a decision it has already been given. **All four combinations of
> the two accounts' visibility now end approved / approved.**
>
> **What that widens, stated rather than left to be discovered.** A personal token is
> reusable and `invite_attributions` is keyed on the invitee, so one link can be redeemed by
> many people. A link that leaks out of the conversation it was sent in used to produce a
> *request* into a private inviter, which the inviter then decided; now whoever holds it
> becomes an approved follower on redemption. The controls are the ones that already exist:
> `revoke_invite_link` ends a link that has travelled too far, `unfollow` and `block` end a
> relationship, and `invite_joined` names every person who uses it as they use it. This is a
> deliberate trade of a leaked-link edge case against the activation of every invitation that
> goes where it was sent.
>
> **Everything else about privacy is unmoved**: a block in either direction still refuses the
> whole redemption, a suspended inviter still refuses it, the caller's own suspension still
> refuses it at `assert_can_write`, `people_taste_matches` still never names a private
> account, and `follow_activity_people` still resolves every named account through
> `can_identify_profile`.
>
> **A pending edge is upgraded rather than left alone, in either direction** — a correction
> independent review found in `20260912000100`. `on conflict do nothing` looked conservative
> and was not: a private invitee whose inviter had already asked to follow them came out of a
> redemption still holding a request — `connected` false, an Approve button in their inbox for
> a decision they had just made by another door, and a Feed story announcing a relationship one
> edge of which was pending. Redemption now does what `respond_follow_request` does on
> approval: it flips the state, keeps the `approved_at` of an edge that was already approved,
> clears the `follow_request` row it answered in **both** directions, and releases what either
> side was holding for the other.
>
> **`referral` keeps clause 3 exactly.** `invite_tokens.kind` is the gate, so the invitee's own
> edge into a private *referral* owner is still a request, there is still no reverse edge, and
> there is still no story. A future public campaign link cannot inherit a rule written for a
> link one friend hands another.
>
> **At most two notifications, and never two to the same person.** The invitee always gets
> `invite_welcome`. The inviter gets `invite_joined` — for a private inviter too since
> `20260912000200`, because a private inviter now gets the same relationship and there is
> nothing left for a `follow_request` to Approve. Both edges are written directly rather than
> through `follow`, precisely so they file no third row.
>
> Two cases `invite_joined` cannot cover, because an invitee who *already* followed their
> inviter announced that at the time and there is no join left to file. If the acceptance
> approved the **inviter's** own pending request into a private invitee, they get the
> `follow_approved` that `respond_follow_request` would have sent them. If it did not, they
> get **nothing** — the follow they were told about at the time still stands, and the only
> edge that moved is the inviter's own outgoing one, which no writer in this schema announces
> to the person who made it. No `follow_approved` ever goes to the invitee: they are reading
> "Suraj invited you" in the same transaction about the same pair.
>
> The relationship-action table above still holds and now resolves differently by itself,
> because it reads `follow_state_with` at draw time: the join row draws **Following** rather
> than **Follow back**, and no CTA had to be removed to make that happen.
>
> **A future referral token will not do this.** `invite_tokens.kind` is the gate —
> `personal` is the only kind `create_invite_link` mints, and `referral` is declared with no
> writer, so introducing a public campaign link later is a writer plus a product decision
> about its social semantics rather than an `if` somebody has to notice inside
> `redeem_invite`.
>
> **`connected` is returned to the client**, true only when both edges came out approved, and
> `invite_auto_follow_succeeded` follows that answer rather than the tap. The ratio between it
> and `invite_redeemed` is the measurement of this change.
>
> **One Feed story, not two** (§A14). Two directed edges are one relationship, and the story
> is authored by the **inviter** because that is the direction with an audience: the Feed reads
> activity by actor, so the inviter's followers are shown the new account. The invitee's own
> edge posts nothing — a second story would be duplication, and it would reach nobody anyway,
> a brand-new account having no followers.
>
> **The concurrency this opened, and the defect it caught.** Two people accepting the same
> link at the same moment are two transactions appending to one inviter's story — the actor is
> not the caller, so nothing the callers already lock serialises them. The first version
> guarded it with `select ... for update`, which locks the rows a query returned and cannot
> lock a row that is not there yet; the real-PostgreSQL race suite failed it on the first run,
> and `_post_follow_activity` now takes an ordered pair lock and a per-actor advisory key
> before it reads anything. `races/follow-activity.mjs` asserts it live and
> `mutation-check.mjs` mutant 15 proves that assertion would notice if the key were removed.
>
> **And the same absence of a per-actor ceiling bounds the story itself.** A story's membership
> stops at `feed.follow_story_max_people` (50 by default) when it is written. Everything above
> the bound is still a follow and still in the graph; it is only not in the sentence, which is
> §A13 applied to the row instead of to the list.
>
> **The reader truncates nothing** (`20260912000400`). `follow_activity_people` takes no limit
> and returns every member the viewer may identify, so "and 49 others" is the truth about what
> they may see rather than a page presented as a total. Two earlier attempts put a bound in the
> reader as well, and a second bound is a second thing to disagree with the first: a literal 50
> disagreed the moment the configured ceiling moved, and reading the configuration disagreed
> across *time*, because a story built at 50 and read at 10 is forty members silently dropped
> from a story that was legitimately that long. Lowering the setting shortens future stories,
> which is what a density lever should do, and hides nobody from one already told.

---

## 18. Offline and synchronization behavior

### Product position — Recommended

Bingd is **offline-resilient**, not offline-first. Users can open the app, see their own collection, and capture a narrow set of low-conflict changes without connectivity. Full offline-first synchronization is deliberately deferred: it introduces conflict resolution, merge semantics, and replay complexity that a pre-product-market-fit app should not carry.

### Capability matrix — Decided for public alpha

| Capability | Offline behavior |
|---|---|
| Own rankings, Movies and TV | **Readable** from device cache |
| Own Logged collection and buckets | **Readable** |
| Own watchlist and lists | **Readable** |
| Own basic profile | **Readable** |
| Recent feed snapshot | **Readable**, labeled as of last sync |
| Recent recommendations snapshot | **Readable**, labeled cached |
| Cached title details and posters | **Readable** for recently viewed titles |
| Mark watched or completed | **Queued** |
| Add or remove from watchlist | **Queued** |
| Add or remove from a list | **Queued** |
| Note drafts | **Queued**, never silently overwritten |
| Bucket an **unranked** title | **Queued** |
| Remove an **unranked** title from the collection | **Queued** |
| **Any ranking mutation** | **Online only** — insertion, comparison, manual move, recalculation |
| Bucket assignment that triggers comparison | Online only |
| **Change the bucket of a ranked title** | **Online only.** It moves the title into another band and renumbers, which is a ranking mutation |
| **Remove a ranked title from the collection** | **Online only.** It deletes a position and closes the gap, which is a ranking mutation — and queuing it would discard ranking work silently on reconnect |
| Global search and discovery | Online only |
| Follow, unfollow, approve request | Online only |
| Block and report | Online only, hidden locally on tap, submitted when connected |
| Reactions | Online only |
| Tagging | Online only |
| Invitation token creation and acceptance | Online only |
| Letterboxd import | Online only |
| Live match and recommendation calculation | Online only |
| Account deletion | Online only |

> **Required.** Ranking mutations are never queued. Ranking is a global ordering; replaying stale insertions against a changed ordering produces incoherent results. Comparison also requires anchor titles the client may not hold.
>
> **Required, added 2026-08-13.** Four rows above split on whether the title is **ranked**, because two operations that are perfectly safe to queue for a Logged title are ranking mutations for a Ranked one. Bucketing a ranked title moves it between bands; removing a ranked title deletes a position and closes the gap. Both were queueable without restriction, which put a ranking mutation in the outbox by a route the "no ranking mutation is ever queued" rule did not visibly cover. **Whether an operation may be queued depends on the state of the row, not only on the operation.** Both now refuse a ranked title, and the client offers the online-only path instead.
>
> **Required.** Block and report are never placed in the outbox. Both are safety actions where a stale queued state is dangerous. The user sees the effect locally on tap, but the action is submitted only when connected.

### Outbox model — Recommended

- A durable local queue of small, explicit, **idempotent** operations, each carrying a client-generated `operation_id`.
- Automatic retry with backoff on reconnect, and a visible manual retry.
- Distinct, honest UI states: `Saved on this device` → `Syncing` → `Synced` → `Needs attention`.
- **Required:** local save is never presented as server confirmation.
- Failures surface in Settings with a plain-language explanation and a retry action, and generate an inbox notification. They never generate a push.

### Conflict rules — Recommended

- Membership-style writes (watchlist, list membership, watched state): latest valid operation wins.
- Note drafts: never silently overwritten. Divergence is surfaced to the user.
- Entitlements, privacy state, moderation state, and ranking order: **the server is always authoritative.**
- Operations for deleted or newly inaccessible objects fail safely and inform the user.

### Device cache retention — Provisional

Own collection, rankings, buckets, watchlist, and lists persist until logout. Recent feed: 100 items or 30 days. Recommendations: 50 items plus a generation timestamp. Visited profiles and lists: LRU, roughly 20–50 objects. Images: bounded LRU disk cache.

> **Conflict resolved 2026-08-13.** "Persist until logout" conflicted with TMDB's six-month restriction on retaining TMDB-derived data. Resolved by complying rather than seeking an exception: **Bingd's own data — positions, buckets, list membership, notes — persists without limit.** The TMDB-derived title metadata attached to it carries a fetch timestamp and refreshes on a rolling basis inside six months, or reduces to a TMDB identifier and re-fetches on demand. The client stores the two separately for exactly this reason. See §19.

### Offline sharing

Locally rendered cards remain shareable offline. Canonical links attach only when the underlying content is synced and permitted; otherwise the card is shared without a link and the user is told why. Invitation tokens cannot be created offline; a previously issued personal link may be re-shared from cache.

---

## 19. Media metadata: live, cached, and cost model

### Canonical source — Provisional

**TMDB**, accessed exclusively through a Bingd-owned adapter and normalized into a Bingd schema. Every internal reference uses Bingd identifiers so the provider can be replaced without rewriting the product.

**Required:** no provider credential ever ships inside the mobile app. All provider calls originate from the backend.

### Licensing — Required, no longer a Hard Gate

**Revised 2026-08-13 after research.** This was recorded as a Hard Gate on the assumption that commercial access needed a negotiated agreement with weeks of latency. It does not.

Bingd connects now on a **free developer key**, because it charges nobody and sells nothing, which is non-commercial under TMDB's operative test. When subscriptions ship, the commercial plan is a **self-serve purchase** — reported by TMDB staff at $149/month under $1M revenue — bought before the first payment lands. No correspondence is required in either direction.

**Required regardless:**

1. **Attribution.** The exact notice "This product uses the TMDB API but is not endorsed or certified by TMDB," an approved TMDB logo kept less prominent than Bingd's own mark, placed in an About or Credits section. Built into the first screens, not retrofitted.
2. **Cache TMDB-derived metadata for under six months**, refreshing on a rolling basis. Bingd's own collection data is retained without limit. This is the conservative reading of the terms and it removes the §18 conflict rather than needing it resolved.
3. **Artwork is served from the TMDB CDN, never rehosted on Bingd infrastructure.** Poster use inside the app is unambiguous under the terms and is central to the design. A text-only share layout exists for titles with no artwork, which is a product requirement rather than a licensing one.
4. **Provider-derived metadata is refreshed on a schedule, not only on access.** Title, overview, poster path, and genres sit in `media_items` and were the one place with no expiry — a title in someone's ranking and untouched for seven months would have been retained provider data with nothing to find it. A scheduled job refreshes referenced rows past 150 days and prunes unreferenced ones. **Its provider quota cost scales with total distinct titles the user base has ever touched**, which is a different curve from the cost model below and needs its own line in cost monitoring.

> **Corrected 2026-08-13, under the approved gate change.** Item 3 previously added that "poster-bearing share cards and link previews follow standard practice in the category," which contradicted the sentence in front of it.
>
> The two share paths are not equivalent. An **on-device share card** fetches artwork from the provider CDN and composites it on the user's phone, then the user shares the result — no Bingd server touches the image, and this stays poster-forward as designed. An **Open Graph link preview** is a PNG generated by Bingd's server and served from Bingd's infrastructure to any crawler that requests it, indefinitely, with no user involved. That is rehosting, whatever the surrounding layout does, so "never rehosted" and "poster-bearing link previews" could not both hold.
>
> **v1 Open Graph cards are typographic** — score, title, wordmark, no artwork. The cost is small and arguably negative: the poster is the one element every competitor's preview also has. Revisit once the commercial plan is active and the question has a definite answer.

Details and the triggers for revisiting: [`docs/reference/tmdb-integration.md`](../reference/tmdb-integration.md).

### Access pattern — Recommended

Live-plus-cache through the backend. **Never** a direct per-screen provider call from the client, and **never** a full catalog mirror.

| Data | TTL — Provisional |
|---|---|
| Search results | Minutes to hours |
| Core title metadata | Days to weeks |
| Credits, keywords, similarity inputs | Weeks |
| Availability and provider data | Hours |
| Trending and popular | Hours |
| Artwork paths | Long-lived, subject to licence |

Cache entries carry a source, fetch timestamp, and version so anything can be invalidated after a licensing or schema change. Refresh is staggered to avoid coordinated expiry. Only titles that users actually touch are cached.

### Image delivery — Provisional, licence-gated

Provider CDN with size variants and a bounded device cache. **No rehosting** on Bingd infrastructure. A text-first branded share layout must always exist for titles the catalog has no artwork for, which is common after a Letterboxd import.

### Cost model and failure behavior

Costs scale with unique titles touched, refresh frequency, image traffic, and social amplification, **not** with total catalog size. Required protections: per-user and global rate limits, request coalescing, backoff, and abuse detection on public routes.

On provider failure: serve cached data with an honest staleness indicator, degrade non-critical enrichment first, protect core collection and ranking reads, and never block a user from viewing their own collection.

---

## 20. Capabilities, Early Access, and future monetization

### Objectives

Ship a genuinely free public alpha; build the capability system now so premium features can be added later without rewriting feature code; measure interest without taking money; keep growth loops permanently free.

### Capability model — Decided for public alpha

Feature screens ask **"does this user hold capability X?"** They never ask about plans, products, or purchases.

| Access source | v1 | Meaning |
|---|---|---|
| `base_free` | **Implemented** | Everyone |
| `alpha_early_access` | **Implemented** | Time-boxed grant to selected testers |
| `paid_entitlement` | Defined only | Paid beta |
| `promotional_grant` | Defined only | Later |
| `founding_member` | **Recorded, confers nothing yet** | Accounts created before paid beta |

**Required:** every Early Access grant carries an expiry timestamp so it cannot silently become permanent. Grants are environment-scoped, auditable, and revocable. **All capability checks are enforced on the backend.** Client-side checks are presentation only.

### The universal over-limit rule — Required

> When a user lacks or loses a capability that governs a limit, **existing data is never deleted, hidden, or degraded. It becomes read-only.** No new items may be created until the user is under the limit or holds the capability.

This governs every current and future limit, and it is the answer to "what happens to alpha users with 15 lists when subscriptions launch." They keep all 15. They simply cannot create a sixteenth.

### Tier matrix — Provisional, nothing purchasable in v1

| Area | Free — permanent | Early Access — v1, no payment | Future Pro — paid beta |
|---|---|---|---|
| Ranking and collection | Unlimited | Same | Same |
| Following and feed | Unlimited | Same | Same |
| Match scores | Yes | Same | Same |
| Core recommendations | Yes, fully guarded | Same | Same, plus controls and history |
| **Standard sharing and invitations** | **Yes, permanently free** | Same | Same, plus enhanced templates |
| Letterboxd import | Yes | Same | Same |
| Reactions and tagging | Yes | Same | Same |
| Custom lists | **3** | **3** | Unlimited |
| Taste statistics | Basic | Basic | Advanced |
| Recommendation control | Standard | Standard | Tunable |
| Recaps | None | None | Recurring |
| Card templates | Standard | Standard | Enhanced |

> **Resolves a v0.5 contradiction.** v0.5 simultaneously deferred lists past public alpha and listed unlimited lists as a v1 Early Access capability. `unlimited_custom_lists` is defined but not granted.
>
> **Superseded 2026-09-19, and corrected here 2026-09-20 when Lists was built.** This paragraph used to continue: *"Lists ship in v1 with the three-list limit enforced for everyone."* They do not. The founder's decision record (`lists-prd.md` §P.1) settled it before any Lists code existed, and `20261010000100` implements that decision:
>
> - **No user-visible list limit, count or upsell**, and no gate component. The three-list cap is **hypothetical**: `create_list` returns `in_app_count_before` so that `list_created.would_have_exceeded_3_lists` can record how many creations *would* have been refused under it. The event is the source of truth — a later SQL snapshot cannot see a list that was created and then deleted — and it is never shown to anybody.
> - **The only enforced count is `lists.max_per_user` at 100**, a sanity ceiling rather than a tier. `lists.base_free_limit = 3` stays in `app_config` purely because the measurement is defined against it.
>
> The reasoning is that the signal being protected here — whether a limit motivates upgrade — is better obtained by measuring who *would* have hit it than by charging the first people to use the feature for the privilege of proving it.

> **Clarified 2026-08-13.** Read down the Free and Early Access columns: they are identical in every row. That is correct and intended — but it means **`alpha_early_access` confers no benefit in v1.** It is a resolver path with a live grant behind it and nothing on the other side, kept so that granting a real capability later exercises code that has already run in production rather than code written for the occasion.
>
> Stated plainly because two things downstream assumed otherwise. AC 26.11.2 tests that the capability "resolves correctly," which is a test of the mechanism and not of any user-visible difference, and §28's *"Early Access engagement vs. control"* metric was unmeasurable as written — there is no treatment to compare against a control. That metric is removed; **gate-hit data is the monetization evidence for the alpha**, and it is better evidence, because a gate hit is someone wanting a thing they cannot have rather than someone using a thing they were given.
>
> Deliberately not fixed by giving Early Access a real benefit. A two-tier tester cohort in a 30–60 person alpha splits an already-small sample and contaminates the gate-hit signal that the paid-beta decision actually rests on.

### Alpha intent surfaces — Required constraints

- Nothing is purchasable. No RevenueCat, no store products, no price display, no purchase, restore, renewal, or manage-plan UI.
- **Nobody is shown as "Pro."** No Pro badge, no plan row, no "you are on the free plan" language.
- One shared **gate component** and one **upgrade-prompt surface**. In v1 the prompt renders a non-paid *Coming soon* note. In paid beta the same call site renders a real paywall. **Feature screens do not change between those two states.**
- Intent surfaces never appear before the first ranking reveal, and never imply that payment is currently possible.
- **Required analytics:** every gate hit is recorded with the capability name, the screen, and the user's collection size. This is the primary evidence for what to actually charge for.
- No urgency, countdowns, or scarcity language.

### Pricing hypothesis — Provisional, not shown to users

$4.99/month and $39.99/year US placeholders. One logical Pro bundle. No free trial initially. Lifetime access is **Deferred** and must never be promised to alpha testers.

---

## 21. Future paid-beta payments and entitlements

Defined now so v1 does not paint the product into a corner. **None of this is built in public alpha.**

### Architecture — Recommended

- **RevenueCat** as the subscription abstraction over App Store and Play Billing.
- Purchases occur through native in-app purchase only. **No Stripe or card form inside the app for digital features** — this is a platform policy constraint, not a preference.
- Server-side webhook receipt, verification, and persistence. **The client never grants access.**
- Entitlement is translated into the same named capabilities the app already uses, so feature code is unchanged.

### Purchase flow

Contextual paywall → native purchase sheet → store confirmation → webhook → entitlement stored → capabilities recomputed → gated features unlock → honest confirmation.

### Subscription states — Required

Active, in grace period, in billing retry, expired, refunded, revoked, and paused must each map to explicit capability behavior. Losing entitlement follows the **universal over-limit rule** in §20: nothing is deleted, everything becomes read-only.

### Required flows

Purchase, **Restore Purchases** (required by Apple), upgrade and downgrade between monthly and annual, cancellation, refund and revocation, grace period and retry, and a manage-plan route to the platform's own subscription management. Purchases are online-only; entitlement is cached for a bounded period with an offline grace window, and never extended indefinitely.

---

## 22. Privacy, safety, and moderation

**New as a consolidated section in v0.6.** Previously scattered across §12, §17, and §24 of v0.5, with the default left Open.

### Default visibility — Decided

**Public by default**, with a Private toggle in Settings.

Rationale: a social discovery product whose core loops are leaderboards, match scores, people discovery, and outward sharing does not function if most accounts start invisible. Private-by-default would make the network appear empty to every new user, which is the fastest way to kill an early cohort.

| Always public (public accounts) | Always private (all accounts) |
|---|---|
| Display name, username, avatar | **Watch dates** |
| Top titles and rankings | **Notes, unless the author shares one as a review** — moved 2026-08-23, see below |
| **The Logged collection and its buckets** | Import history |
| **The watchlist** — moved 2026-08-20, see below | Email and account identifiers |
| Public lists | Capability and Early Access state |
| Feed activity | |
| Reactions given | |
| **Reviews** — notes the author chose to publish | |

**Identity is discoverable at every visibility level, and content is not.** Handle,
display name and avatar are findable by anyone signed in, including for a private
account, so that somebody can be found and sent a follow request — see §8's As-built
note. Being unfindable was never what private was meant to mean. What private gates is
everything in the left column above.

> **As built — 2026-08-23: the Logged collection is stricter than this table says.** The
> left column promises "The Logged collection and its buckets", and the founder decision
> below is what that promise came from — but the view that would implement it,
> `visible_collection`, was never created. `user_media` has one owner-only policy and no
> second path, so what another reader can actually see is **ranked titles, through
> `rankings`**. A title that is logged but not yet ranked is visible to nobody but its
> owner. That is *less* exposure than promised, not more, so it is a gap in the feature
> rather than in the privacy contract — and the copy in Settings says "ranked titles"
> for exactly this reason. Recorded in `architecture/data-model.md`.

> **Founder decision, 2026-08-13.** The **Logged collection inherits profile visibility**, exactly as rankings do. The collection is part of the profile and follows the same rules; it is not a separate privacy domain. This table previously listed neither state for it, so the behaviour was going to be decided by whoever wrote the view.
>
> Three boundaries this does **not** move, all of which stay as they are:
>
> - ~~**Notes and watch dates remain always-private**, even on a public profile and even on a title whose bucket is public. A visible Logged entry is the title and the bucket, nothing else.~~ **Half superseded 2026-08-23 — see the Notes and Reviews block below.** **Watch dates remain always-private and that has not moved**, on any profile, at any visibility, to anybody. **Notes did move**: a note can be published by its author as a Bingd Review. An unpublished note is still exactly as private as this line says.
> - ~~**The watchlist remains always-private at every visibility level.**~~ **Superseded by the founder decision of 2026-08-20 — see the block immediately below.** The original reasoning stands as written: it is intent about things you have not watched, which is a different disclosure from a reaction to something you have, and it was left private pending an explicit decision.
> - **A private profile's Logged collection is visible to approved followers only**, on the same terms as its rankings.

> **Founder decision, 2026-08-20.** **The watchlist now inherits profile visibility**, on the same terms as rankings and the Logged collection. This is the separate decision the 2026-08-13 note invited, and it was taken for a product reason: Top Ranked says what somebody loves, and the watchlist says what they want to watch next. The second is the socially actionable half — "I want to watch that too" is a reason to message somebody, and a private watchlist cannot produce one.
>
> Implemented as one line of RLS. `watchlist_own` (`user_id = auth.uid()`) became `watchlist_read` (`can_i_view(user_id)`), which is the oracle `rankings_read` already uses — migration `20260820000200`. No new table, no new column, no client-side visibility check. So:
>
> - a public account's watchlist is readable;
> - a private account's is readable by **approved followers only**;
> - a block in either direction hides it;
> - an account the viewer may not see returns **zero rows**, and the section renders nothing — no titles, no count, and no "nothing saved yet", because a placeholder is itself a statement about an account the reader is not entitled to.
>
> **Writes were not widened and could not have been.** `watchlist` has never had an insert, update or delete policy; `set_watchlist` is `security definer` and checks the caller. **Watch dates are unaffected** and remain always-private on every profile. This moves one row of the table above and nothing adjacent to it. *(Notes were named here too, and moved separately on 2026-08-23 — see below.)*
>
> `created_at` becomes visible to a viewer who can see the row, which is intended: the shelf is ordered most-recently-added first. It is a *save* time, not a watch date.

Rationale, and the reason this needed deciding rather than defaulting: a public Logged collection is what makes a profile worth visiting before someone has ranked much. A new user with 200 imported titles and 12 ranked ones has a profile that is mostly empty if only rankings show, which is the same cold-start problem private-by-default would have caused, applied to the individual profile instead of the network.

> **Founder decision, 2026-08-23 — Notes and Reviews.** **A note is private until its
> author publishes it as a review.** This supersedes "Notes are always private", which
> the v0.6 table above asserted and which stopped being true when public notes shipped
> as Bingd Reviews (`20260816000000`, and the Reviews tab decision recorded in
> `reference/tmdb-integration.md`). Both statements were in this document at once and
> could not both hold.
>
> The contract, in full:
>
> - **A note has its own visibility**, `private` or `public`, stored per title on the
>   author's own row. It is the author's choice and nothing else sets it.
> - **A public note is a Review.** It appears on the title's Reviews tab and on the
>   author's profile, attributed, beside their score. That is the whole of what
>   publishing means — there is no separate review object and no second piece of text.
> - **A private note is visible to its author and to nobody else**, on either account
>   setting, with no exception for followers.
> - **Account visibility gates a published note as well.** Publishing does not escape
>   the profile: a review by a private account is readable by approved followers only,
>   and a block hides it in both directions. Publishing widens a note as far as the
>   account allows and never further.
> - **Watch dates are not part of this and never become visible.** The read paths that
>   serve reviews (`public_notes`, `title_reviews`) project the note columns alone,
>   deliberately, because the row they come from also carries `watched_on`.
>
> **New notes are private by default** *(client, 2026-08-23)*. They used to open public
> on the reasoning that a new note is the forward-facing social case. The field a reader
> types into is called *Notes*, it saves on blur with no Done button, and free text
> should not be published because somebody did not notice a chip. Writing a review is
> still one tap — the control now names that act, *Share as a review*, rather than
> naming its absence — and the Reviews tab's own "Write a review" opens ready to
> publish, because arriving through that door is the request.
>
> **A note that already exists always opens on the visibility it was saved with**,
> whichever door the reader came through. Nothing about this decision changes a stored
> row: notes written under the private-only promise were force-set private by
> `20260816000000` and stay that way, and published reviews stay published.
>
> **One thing is deliberately left open.** The server's own forward default is still
> `public` when a caller passes no visibility — the app never does, so nothing today
> relies on it, but the client and the server now disagree about what an unspecified
> new note means. Closing that is a migration and a founder decision, recorded in
> `open-questions.md` §8.
>
> **Current state (2026-09-26, `9d9683a`): the client default changed twice after this block.**
> #111 (founder, 2026-09-06) replaced "new notes are private" with a remembered habit, and #210
> (2026-09-25) restored that habit after a brief private-only revision:
>
> - A reader's **first-ever** new note opens with *Share as a review* **on**.
> - After that, a **new** note opens on the reader's last explicit choice for a new note. The
>   choice is stored per account **on the device** (`note-visibility-pref`), is not synced, and is
>   recorded only when a new note saves.
> - A note that **already exists** always opens on its stored visibility and spoiler flag, as above.
> - *Write a review* always opens shared.
>
> The same rules apply on every surface that writes a note: the log/rank sheet, *Log another
> watch*, and Watch History ▸ edit. The "left open" server default above was closed by NR-1
> (`20260825000200`): an unspecified new note is written **private**.
>
> **Founder decision, 2026-08-23 — Ranking, Review and Private note.**
>
> Three things a person can produce about a title, and the app now names them the way
> this section does. **No schema changed to make this true**: the storage was already
> correct and the words were not.
>
> **1. A ranking is the opinion.** It is Bingd's core signal and it needs no writing at
> all. A ranking with nothing written is complete: it sets the bucket, the position, the
> personalized score and the Collection place, and it contributes on the existing terms
> to the aggregate `bingd` score, the Following score, Taste Match, recommendations and
> Feed activity. **A ranking with no writing is never shown as an empty review** — the
> Reviews tab requires `note is not null` and always has.
>
> **2. A Review is optional social writing.** Published deliberately, by the author, and
> visible to whoever may already see that account. It is called a *Review* everywhere a
> reader meets it: the title page tab, the profile section, the compose control.
>
> **3. A Private note is optional personal writing.** Owner-only, with no exception for
> approved followers, and it appears in no social surface at all — not the Reviews tab,
> not a profile, not the Feed, not a notification, not search, not the aggregate score's
> explanation. A private note **does not affect scoring**; the ranking underneath it
> still counts, because the ranking and the writing are separate things.
>
> **One field stores both**, and `note_visibility` is the whole difference. That was
> already true — `20260817001100` says in as many words that *"a review is a public Note,
> which is the same text the Feed shows"*. What changed on 2026-08-23 is that the
> interface stopped using three names for it. The composer row was then headed **Private
> note** or **Review** according to what it currently was *(folded into one **Note** row
> on 2026-08-27 — the decision below)*, the profile section is headed **Reviews** rather
> than Notes, and the spoiler control names what it is revealing.
>
> **Publishing never escapes the account.** A Review by a private account is readable by
> approved followers only; a block hides it both ways; a suspended author's writing
> disappears. `title_reviews` and `public_notes` share one predicate —
> `note_visibility = 'public' and can_view_profile(...)` — so "public" means *social
> within the audience the account already permits* and never more than that.
>
> **Existing content was not touched.** Nothing was migrated, nothing changed visibility
> in either direction, and no second content model was introduced. A note written under
> the private-only promise is still private; a published review is still published.

> **Founder decision, 2026-08-27 — One note, one row.** The log sheet now carries a
> single **Note** row and one composer. The two-row presentation this replaces — *Review*
> above *Private note*, each opening its own copy of the same field — put two doors in
> front of one piece of storage and made the reader choose a visibility before they had
> written a word. Storage is untouched: `user_media` still holds one `note` and one
> `note_visibility`, and this was a UI simplification with no migration.
>
> - **A note is private by default**, exactly as decided on 2026-08-23. **Share as a
>   review** is now a chip beside the text: one explicit tap publishes, and tapping it
>   again unshares while keeping every word. The row's collapsed value states the social
>   fact where there is one — *Shared · 84 words* — so the sheet never has to be opened
>   to know what the world can see.
> - **The Reviews tab's "Write a review" still opens the composer sharing-on for a new
>   note** — arriving through that door is the request — and a stored note always opens
>   on its saved visibility, whichever door the reader came through.
> - **The title page's Ranked menu has one writing row**: *Edit your review*, *Edit your
>   note*, or *Add a note*, according to what exists. Two menu rows for one field was
>   the same double door at a different address.
> - **Typed text persists without a Done button.** A 1200ms debounce, plus an immediate
>   flush on blur, on collapsing the row, on every way the sheet closes (backdrop,
>   hardware back, Close, Done), on app backgrounding and on unmount — never a write per
>   keystroke. A failed save shows the problem in a line under the field and re-arms, so
>   the next flush retries rather than the text being silently at risk.
> - **Chained saves carry the last reply's `note_updated_at`** as the
>   optimistic-concurrency base, so a fast edit-save-edit on one device is never
>   mistaken for a conflict; a *genuine* conflict — another device wrote meanwhile —
>   still refuses with the message and refetches, never silently overwriting either
>   side. Visibility and spoiler claims are judged the same way, against the last
>   acknowledged value, so a share-then-unshare inside a refetch window is not lost.
>
> The post-ranking button is **Add more details** (renamed from *Finish your log* the
> same day — [§10](#10-ranking-system)): the ranking is complete, and everything behind
> the button is optional enrichment.

> **As built — 2026-08-30: what "Add more details" opens.** The founder's finding was
> that it "routes into only the Note/Review portion". All three rows had in fact always
> been rendered — what a phone shows is the thing being described: a sheet that arrives
> with the note composer already expanded, under a keyboard, puts the companions and the
> watch date below the fold. The path is real and narrow: the Ranked menu's writing row
> sets a write-this-now intent that the title screen never cleared, so changing a rating
> from inside that sheet and finishing the comparison returned here with the intent still
> set.
>
> The contract, stated on the sheet rather than at either call site: **the post-rank sheet
> opens on nothing, and offers the whole log.** Who I watched with, the Note with its
> spoiler and share-as-a-review claims, and the Watch date — every field that is already
> part of the canonical editor, and no new ones. The write-this-now intent still lands the
> reader in the composer everywhere else, which is what it is for.
>
> It edits the object that exists. No comparison is restarted, no score is required to
> change, no second `user_media` row and no second ranking feed event: the rows write
> through `log_watched`, which upserts the row the title already has, and nothing in this
> state touches `set_bucket`, `rank_start` or `rank_rebucket`. **The note autosave is
> unchanged** — the debounce, the flush on blur, on collapse, on every close, on
> backgrounding and on unmount, and the chained-save concurrency base all behave exactly
> as above. Who I watched with keeps its own established interaction (an explicit picker,
> saved as a set) rather than being redesigned for consistency.
>
> **2026-08-29: a successful autosave says nothing at all.** There was a *Saving…* line
> above the rows, and then a reserved blank slot holding its height so nothing jumped when
> the line mounted. The reservation fixed the movement and left the noise: the label still
> appeared and disappeared several times per sentence — the lane fires on a 1.2s trailing
> debounce with a 4s cap, so an ordinary paragraph arms it repeatedly — and a status that
> flickers while somebody is typing is not information whether or not it moves the page.
> So the label and the box that reserved room for it are both gone. **Every guarantee
> above is untouched**: same debounce, same max-wait, same flush on blur, on collapse, on
> Done, on close, on backgrounding and on unmount, same in-flight depth counter behind the
> controls that refuse while a write is running. **A failed save is still drawn**, and is
> now the only thing that slot can say — hiding an unresolved failure is the one change
> this must not make, and the message is mounted by a real event rather than by a
> keystroke, so the movement it causes is information.
>
> **Who I watched with is also reachable directly** from the Ranked menu, one row under
> the writing row, which opens this same sheet with the companion picker expanded. See
> §14's As-built block dated the same day.

### Follow model

Instant follow for public accounts. Private accounts require approval. Switching from public to private does **not** retroactively remove existing followers; it gates new ones. Users can remove followers explicitly.

### Blocking — Required

A block is symmetric in effect and takes effect immediately:

- Removes existing follows in **both** directions.
- Hides each user from the other's feed, leaderboard, people discovery, and match surfaces.
- Voids any pending invitation between them.
- Prevents tagging in either direction and hides existing tags.
- Blocks access to each other's public web pages.
- Is online-only, hidden locally on tap, submitted when connected. **Never queued.**

### Reporting — Required

A report flow with a defined reason taxonomy, covering profiles, lists, list titles, usernames, tags, and reactions. Reports are triaged through a documented process with a stated response commitment, both written before public release.

Bingd carries user-generated content — usernames, display names, list titles, tags — which triggers platform obligations for content filtering, reporting, blocking, and published contact information.

> **As built — 2026-08-25: the report path now covers the whole UGC surface.** The two
> free-text surfaces that shipped after the taxonomy above was written are both
> reportable:
>
> - **Feed comments**, readable by anyone who can see the activity they sit on. Subject
>   `comment`; the owner resolves from `comments.author_id`, which is the author rather
>   than the actor whose activity it was written under.
> - **Reviews** — a public note — on a title page and on a profile. Subject `review`; the
>   owner resolves from the `user_media` row named by `user_media.id`, a surrogate added
>   by `20260825000100` because `reports.subject_id` is one uuid and the row's key is a
>   pair. Reporting by title instead would have made two people's reviews of one film
>   collide on `reports_one_open_per_reporter` and silently dropped the second complaint.
>
> **A Private note has no subject and must not get one.** It has exactly one reader, so
> there is nobody it could harm and nobody who could report it; a subject for it would
> exist only to be probed — a way to ask the server whether a row carries private
> writing. `report()` resolves a `review` only while the note is public, which keeps that
> true rather than merely intended.
>
> The client offers Report on a **comment**, a **review** and a **profile**, through one
> compact reason sheet using the existing eight-value taxonomy. Reporting does **not**
> block: they are separate acts and the app keeps them separate, which also means the
> control stays present on a profile the viewer has already blocked — the database
> deliberately checks that a subject *exists* and not that the caller can still see it,
> so that blocking somebody cannot suppress the complaint about them.
>
> The operator half is [`../release/moderation-runbook.md`](../release/moderation-runbook.md):
> queue, inspect, act, record, close, run from the Supabase SQL editor. **No admin
> console, no automated detection, no appeals, no notification on a new report** — all
> four are stated as absent there and none is claimed in the Terms.
>
> **What remains open is legal, not engineering.** A Terms of Use now exists at
> [`/terms`](https://bingd.app/terms) and is acknowledged at account creation, but it is
> a **draft**: as of 2026-09-04 it names its operator (Suraj Kandukuri, using the
> developer name FourwardStudios, with no company involved), but it still states no
> governing law, venue or arbitration clause, and no lawyer has read it. **M1** in
> [`../release/public-launch-risk-register.md`](../release/public-launch-risk-register.md)
> tracks the remainder.
>
> **No acceptance state is stored, deliberately.** A persisted accepted-version stamp is
> what a product needs in order to *re-prompt* on a change, and nothing re-prompts: there
> is no versioned Terms table, no launch gate and no blocking Agree screen, so the column
> would be a legal data model with no reader. The account's creation timestamp already
> records when somebody agreed to the Terms as they stood that day.
>
> **Nothing here implies these surfaces are private.** They are public by the author's own
> choice and are described as such above.

### Minimum age — Required

**13+.** Date-of-birth gate at signup. No accounts below 13, and no COPPA compliance program in scope.

### Username policy — Decided for public alpha (inferred)

One change per 30 days. The previous username redirects for 90 days, then releases. A released username can never be instantly reused, because share and invite routes depend on `bingd.app/u/<username>` and instant reuse is an impersonation vector. See INF-2.

### Account deletion — Required

A user-initiated deletion path that removes personal data, invalidates tokens, removes public web pages, and is reachable from Settings without contacting support.

### As built — 2026-08-28: a private account is discoverable as an identity

**A private account is discoverable as an identity. Its content remains private.** This
does not make private profiles public; it separates two things one setting had collapsed.

`20260819000100` established the split for Search and for the locked profile shell a
search result leads to. This tranche finishes it on the two surfaces the founder's device
pass found still collapsing them.

#### What a viewer may see of an unapproved private account

Only the identity/discovery shell: profile photo, display name, `@handle`, the private
marker, and the Follow / Requested control. Mutual-friend count where the Mutuals product
already supports it.

Everything else stays behind `can_view_profile`, and none of it moved: rankings, the
Movies/TV collection, scores, notes and reviews, watchlist, feed activity, awards and
progress, **Match**, **the shared-title count**, goals, and the underlying taste data.
Approved followers retain full access.

> **Amended 2026-08-30: a private account appears on the leaderboard, as a minimal row.**
> "Monthly leaderboard activity" was in the withheld list above and has moved out of it —
> see *The leaderboard is not an exception to discoverability* below for the row, the
> reasoning and what is still refused. Nothing else in this section changed, and the
> collection, the reviews, the awards and Match all remain withheld.

#### Where private identities appear

- **Search** — by name and handle (unchanged since 2026-08-19).
- **Followers / Following lists** — new. These functions previously omitted a private
  account the viewer had not been approved by, which also meant *your own* private
  follower was missing from your own followers list.
- **For You → People / Mutuals** — new. A private account may be suggested where the
  existing mutual logic has a legitimate social reason. This reverses the 2026-08-26
  decision, and it is coherent rather than a softening: the same change makes
  `following_of` name that edge directly, so withholding it in one place while stating it
  in the other would be an inconsistency, not a protection.

No broad private-account recommendations with no social signal.

#### The one new disclosure, stated plainly

Exactly one fact becomes visible that was not: **that a follow edge exists between an
account the viewer may read and a private account they may not.** Nothing about what that
account watched, ranked, wrote, or earned.

#### Tapping through

An unauthorized private identity opens a limited locked shell — avatar, display name,
handle, Follow/Requested, and a concise "This account is private" treatment. Not empty
versions of every profile section, not fake zeros for hidden stats, and no query is issued
for private content in order to render a placeholder.

#### Safety is not relaxed

Blocked in either direction: the identity stays hidden under the existing block contract.
Suspended or deleted: existing exclusion behaviour. The identity predicate is server-only
— revoked from client roles for the reason `20260819000200` revoked its sibling, since a
definer helper that accepts a viewer is a block-graph oracle.

#### Architecture

Identity discovery and content visibility are separate predicates, not one weakened one.
`can_view_profile` is untouched, and every full-content read still goes through it.
Followers/Following now apply **two** predicates — content visibility on the subject whose
list it is, identity on each account named in it — which is a split `follows_read` has no
column to express, and is why those functions moved into the definer form where the rule
can be read in one place.

---

## 23. Data and technical architecture

### Stack — Recommended

| Layer | Choice |
|---|---|
| Client | Expo, React Native, TypeScript |
| Development client | Expo development build with `expo-dev-client` |
| Backend | Supabase — Postgres, Auth, Edge Functions, Storage |
| Media metadata | TMDB via a Bingd-owned adapter and cache |
| Notifications | `expo-notifications`, delivery behind a feature flag |
| Payments | RevenueCat — **paid beta only** |
| Crash monitoring | Sentry, with release tagging and source maps — **source-map upload is disabled for `development` *and* `preview` in `eas.json`, so a Preview build's stack traces are minified.** Right for a dev client, a decision outstanding for Preview: it needs `SENTRY_AUTH_TOKEN` as an EAS secret, and it is a release-hardening gate rather than a founder nicety |
| Analytics | First-party event schema, PostHog. **Implemented** — [`analytics.md`](./analytics.md) |
| Web surfaces | Static or edge-rendered pages on `bingd.app`; Cloudflare Pages is the working recommendation |
| Source control and CI | GitHub with required checks |
| Builds and OTA | EAS Build, EAS Submit, EAS Update |

### Authentication — Required

**Email one-time code**, **Sign in with Apple**, and Google. Every account resolves to one stable internal user UUID that is independent of the sign-in method.

> **Sign in with Apple is required on iOS, not optional.** Apple's guidelines require it wherever a third-party social login is offered, and Google sign-in is in scope. v0.5 listed it as "recommended"; that is corrected.

#### The final email contract — founder decision, 2026-08-26

An amendment earlier the same day made email-and-password the primary method, on the reasoning that a password is the only email method that sends no mail. It is reverted. Ordinary users do not create or manage passwords in v1, and the sign-in screen is three peers and nothing else.

| | |
| --- | --- |
| **Primary** | *Continue with email* · *Continue with Apple* · *Continue with Google* |
| **Email method** | One field, then a six-digit code typed into Bingd. `signInWithOtp` with `shouldCreateUser: true`, verified with `verifyOtp({ type: 'email' })`. |
| **Account creation** | **The same flow.** No sign-up screen, and nobody is asked to declare whether they are new before typing an address. A verified address with no profile lands on profile creation, exactly as Apple and Google do. |
| **Passwords, ordinary users** | **None.** Not created, not set, not changed, not reset, and never asked for. |
| **Passwords, retained** | `signInWithPassword`, behind *More sign-in options → Sign in with password*, for the store-review account. It cannot create an account. |
| **Email confirmation** | Stays **on**. `mailer_autoconfirm` is `false` and must remain so: possession of the code is the verification. |
| **Never a browser** | Both email templates carry `{{ .Token }}` and no link of any kind. A confirmation URL completes the sign-in in Safari and produces a session the app never sees — the friend-beta bug of 2026-08-25. |

**One flow for both populations.** GoTrue chooses the email by the address — **Confirm signup** for one it has never seen, **Magic Link** for one it has — and both arrive as six digits for the same screen. The app never learns which was sent, which is also the anti-enumeration property: the same success, the same copy, and two templates whose rendered bodies are asserted identical.

**Nobody is locked out by this.** Every account that exists today is passwordless and *Continue with email* is exactly its path; Google accounts keep using Google and Apple accounts keep using Apple. No user is ever required to invent a password.

**No account linking is implied.** Nothing here merges identities, and nothing asks somebody to.

**No password reset is required, because no ordinary user has a password.** There is no forgot-password screen and no password field in Settings, and their absence is the design rather than a deferral. The review account's password is set in the Supabase dashboard by whoever provisions it.

**A dedicated store-review account is a release requirement.** App Review and Play review cannot receive a one-time code, so they are given an account with a fixed password, a completed profile, and enough seeded activity to demonstrate the product. No credential for it lives in this repository. See `docs/release/store-review-access.md`.

**Custom SMTP is a launch prerequisite.** Every sign-in that is not Apple or Google sends mail, so it is a gate rather than a polish step; `docs/release/production-bootstrap.md` carries it as one.

#### The code screen — as built, 2026-08-29

**The keyboard can be put away.** `number-pad` has no return key, so on iOS this screen had no gesture that dismissed it at all, and the pad covered the two tertiary controls under *Continue*. Two answers, because neither alone is enough: tapping anywhere off the field dismisses it — the wrapper is around the content rather than behind it, so a child control still takes the tap and *Continue* keeps working with the keyboard up — and iOS gets a **Done** accessory above the pad, for the case where the content is entirely underneath it. Both call the platform's own dismissal rather than blurring a ref, which is the ornamental version that leaves the pad on screen. Android is unchanged and keeps its own back gesture.

**Resend has a cooldown, and the cooldown is the copy.** The control existed with no bound at all, so an impatient second tap earned `over_email_send_rate_limit` — a dead end the reader cannot act on. It reads **Resend code**, is inert for 30 seconds after a send, and says how long is left in its own label, because a disabled button with no explanation is indistinguishable from a broken one. Arriving on this screen *is* the moment a code was sent, so the cooldown is armed on mount; it is armed **before** the request rather than after it, since the round trip is exactly the window a double-tap lands in and a failed send has still cost an attempt at GoTrue. A second guard refuses two presses inside one frame, which the disabled flag cannot see.

It goes through `sendEmailCode` — the same call, the same `shouldCreateUser`, the same screen — so a resend cannot create a second account or land the reader in a different flow, and the pending invite is device-local and untouched, so attribution survives however many codes are sent. On success: *New code sent*, the stale rejection cleared with the code it was about, the field cleared and refocused. On failure: whatever GoTrue said as `sendEmailCode` maps it — a rate limit, a closed signup — and never anything about whether an address has an account. One failure never disables the screen permanently; the same countdown runs and the control returns. The ten-minute expiry the copy states is the backend's and is unchanged.

### Core entities

`users` · `profiles` (including `status`) · `username_history` · `follows` (including request state) · `blocks` · `reports` · `moderation_actions` · `titles` · `seasons` · `title_cache` · `user_titles` (watched, bucket, state, dates, notes) · `rankings` (per user, per category, ordinal) · `comparisons` · `watch_tags` · `lists` · `list_items` (with `source: imported | in_app`) · `feed_events` · `reactions` · `notifications` · `notification_preferences` · `device_tokens` · `recommendations` · `recommendation_impressions` · `recommendation_feedback` · `match_scores` · `share_tokens` · `invite_tokens` · `invite_attributions` · `import_jobs` · `import_rows` · `capabilities` · `capability_grants` · `outbox_operations` · `analytics_events`

Recorded on every account from day one: `invited_by`, `founding_member`.

#### Two kinds of person, and they never mix — clarified 2026-08-29

A **user** (equivalently *member*, *profile*) is a bingd account: it ranks, logs, comments, reacts, follows, receives notifications and earns awards, and it is identified by `profiles.id`. A **media person** — a cast or crew member — is catalogue metadata from TMDB, identified by a TMDB person id, and is not a bingd user unless somebody separately holds an account.

**`notifications.actor_id` and `feed_events.actor_id` mean the initiating bingd user.** The name is conventional and predates this note; both columns are foreign keys to `profiles`, which is what makes the meaning a fact rather than a convention. It is stated here because "actor" also has an obvious film meaning, and a reader arriving at those columns from the catalogue side would be right to check.

The invariants that follow, all of them enforced by the foreign keys rather than by discipline: a social action, a notification, an award, a goal, a watched-with tag, an invite relationship and every RLS or visibility check reference `profiles.id`; cast and crew reference the canonical media-person identity and nothing else; a notification's avatar and name come from the initiating profile and never from title credits; tapping a member's name opens their profile and tapping a cast member opens the media-person page. Where a local name could be read either way, it is qualified — `initiating_user_id`, `activity_author_user_id`, `cast_person_id`.

### Security and data constraints — Required

- Row Level Security on every user-owned table. Default deny.
- All capability, privacy, and moderation checks enforced server-side.
- No provider or service credential in the client bundle.
- Share and invite tokens are routing identifiers only; every request re-authorizes against current object visibility.
- Analytics events carry no private content — no note text, no watch dates, no email.
- All destructive or schema-changing operations run as reviewed migrations, never as ad-hoc production edits.

---

## 24. Environments, builds, and release model

### One codebase, three variants

| Variant | Bundle ID | Backend | Purpose |
|---|---|---|---|
| Development | `app.bingd.dev` | `bingd-nonprod` | Daily work on a physical device |
| Preview | `app.bingd.preview` | `bingd-nonprod` | TestFlight and Play internal testing |
| Production | `app.bingd` | `bingd-production` | Public alpha |

All three are installable side by side and **visibly distinct** — name, icon, and an on-screen environment indicator on non-production builds.

> **Bundle identifiers are effectively permanent after store submission.** `app.bingd` is reverse-DNS of the owned domain.

### Build and update model

- A **development build** is a private app containing the native modules the project needs. Required because the project uses `expo-notifications`, Sign in with Apple, and Google sign-in, which Expo Go cannot host.
- **Required:** `expo-notifications` and the Apple and Google push credentials are present in the **first** development build, even though delivery is flagged off. Adding them later forces a new native build and a new store submission. *(As built: only the module shipped. The credentials and the production native configuration did not, so this requirement's own warning came true — push needed a new native build after all. §27 item 5.)*
- **EAS Update** ships JavaScript and asset changes over the air without a store submission. Native changes — new native modules, permissions, icons, splash, or SDK upgrades — always require a new build.
- Every build is traceable to an exact commit. Sentry releases are tagged accordingly.

### Auto-update behavior — founder requirement

The founder's prior distribution used manually installed APKs. That ends here. TestFlight and Play internal testing both notify and update testers automatically, and EAS Update pushes JavaScript changes without any tester action. Testers should never sideload a file again.

### Git and release path

- One coherent change, one branch, one pull request. A release may contain many merged pull requests.
- `main` is protected. Automated checks must pass. No direct pushes.

**Sensitive surfaces** are authentication, row-level security, payments, sharing, invitations, offline sync, database migrations, and moderation.

- **Required:** a change touching a sensitive surface gets an independent review by a fresh agent or conversation before merge. **The implementing agent must request that review itself** rather than wait to be asked, and may never review its own work.
- **Reviewer selection:** the latest Fable for foundational or architectural changes; the latest Codex for feature-specific or contained ones.
- **A reviewing agent reviews. It does not patch.** A reviewer that writes the fix becomes an author, and its fix then has no independent review — which defeats the rule. Findings come back as a report; the implementing agent applies them.
- **An agent may merge** documentation and non-sensitive code, and may merge a sensitive change once an independent review has passed — **in every case only after asking the founder.**
- **Required:** no agent may deploy, run a production migration, delete production data, configure payment products, or access production secrets. There is no approval path for these; they are the founder's alone.

---

## 25. Testing and quality gates

### Layers

Typecheck and lint on every change. Unit tests for ranking insertion, bucket-band logic, match calculation, capability resolution, outbox idempotency, and import mapping. Integration tests for auth, RLS, sharing, invitations, notifications, and sync. End-to-end tests for onboarding, log-and-rank, import, invite, and share. Manual QA on the release checklist. Post-release monitoring in Sentry and analytics.

### Required test matrices

**Ranking:** insertion correctness within a bucket; band partitioning is never violated; bucket change re-runs comparisons in the new band; skip re-anchors; 3 skips places at midpoint; back restores prior state; no two titles ever share a position; no ranking mutation is ever enqueued offline; **no 0–100 or percentile value is rendered anywhere**; **the derived score is within its bucket's range for every band size including one, and the ranges never overlap**.

**Collection state:** a Logged title never displays a position; a bucket alone never produces a position; the header reports ranked and logged counts; no progress-toward-complete UI exists.

**Import:** ambiguous and unmatched rows surface in the preview; star-to-bucket mapping matches the table in §12; unrated titles import unbucketed; re-uploading the same file creates no duplicates; **all lists import regardless of the limit**; imported lists are marked `source: imported`; the anchor session is skippable and resumable; source files are deleted after processing.

**Recommendations:** every guardrail in §13 has a corresponding test. Specifically: no watched or dismissed title is ever served; cooldowns hold; slate diversity and popularity caps hold; **every explanation is reproducible from stored signals**; cached results are labeled; sparse-data results are labeled by their actual source.

**Capabilities:** backend enforcement cannot be bypassed by a modified client; the three-list limit holds; **losing a capability makes data read-only and never deletes it**; Early Access grants expire; no purchase, price, restore, or plan UI exists anywhere in the v1 build; no user is displayed as Pro.

**Invitations:** acceptance requires an explicit tap; acceptance of a **personal** token creates **both** follow edges, approved, in all four combinations of the two accounts' visibility (`20260912000200`), upgrading a pending edge in either direction and never downgrading an approved one; a **referral** token creates the one-way recipient→inviter follow only, and a request when its owner is private; recipient identity is hidden before acceptance; a block in either direction voids the invitation; revoked, expired, malformed, cross-environment, and rate-limited tokens all show safe states; a token never grants access to private data.

**Sharing:** previews match output; private artifacts cannot produce public pages; private fields never appear in payloads; links resolve correctly installed and uninstalled; deleted and newly private objects return safe unavailable states; `share_sheet_opened` is never recorded as a completed post.

**Notifications:** each v1 event generates exactly one inbox item; per-category preferences suppress correctly; the master off switch suppresses everything; the preference screen reflects denied OS permission honestly; **the conditional nudge sends nothing when there is no qualifying content**; sync-failure notices never push.

**Privacy and safety:** RLS denies by default; a block removes follows in both directions and hides all surfaces; block and report are never enqueued; private accounts are absent from public web pages; the 13+ gate cannot be bypassed; account deletion removes data and invalidates tokens; **a public profile's Logged collection and watchlist are readable by others while its notes and watch dates are not**; **every view is read from a second user's session and returns exactly what a direct table query would**; a suspended account is invisible everywhere and cannot write; a deleted account's username cannot be re-registered.

**Authentication:** the [`../architecture/auth.md`](../architecture/auth.md) §7 matrix in full. The load-bearing case is a second sign-in method carrying an **unverified** email that matches an existing account — it must be refused, never linked. That is the only test in the suite that fails *open*: a wrong implementation looks entirely correct from the outside, because the user does reach an account.

**Offline and sync:** every row of the §18 matrix is tested in both directions; duplicate `operation_id` values are idempotent; UI states are honest; failures surface with retry; **`set_bucket` and `unlog` against a ranked title are refused in both connectivity states**, since either one queued would be a ranking mutation in the outbox; a queued note edit whose base version is stale surfaces both texts rather than overwriting, tested with a genuine second-device edit between queue and drain.

**Metadata:** no provider credential exists in the client bundle; TTLs behave; degraded mode serves labeled stale data; core collection reads never fail because of a provider outage; **provider-derived rows past the retention window are found and refreshed even when nobody has opened them**; Open Graph images render with embedded fonts and contain no artwork.

### Release gate

No release ships with a known crash-rate regression, a failed privacy or capability test, an unlabeled cached recommendation surface, a broken invitation or share route, a rendering regression on the Top 10 card, or an unresolved sync-failure path.

---

## 26. Acceptance criteria

### 26.0 Current production acceptance baseline (2026-11-20)

**New 2026-11-20. This replaces the public-alpha criteria (§26.1–§26.16) as the bar a
production release is held to.** Those criteria are kept below as the v0.6 record and marked
superseded. Where one still holds, it is restated here.

Each item below is something production does today, and something a release must not break.
- The first-named suites in `supabase/tests/` (PGlite, `npm run test:db`) and the client
  tests (`npm test`) run in CI on every pull request.
- The race suite runs in `db-races.yml` and the release gate.
- *Device* means founder device QA on Preview before release.
- *Remote* means `remote-smoke.mjs` or `two-user-acceptance.mjs` against a deployed project
  ([`../release/production-acceptance.md`](../release/production-acceptance.md)).

Something marked **dark** or **staging only** in the current-product block is out of scope
until it is released, and then it gains criteria here.

**A. Account and onboarding**
1. A new person can sign up by email code, Apple or Google, and set a handle, display name and
   date of birth. Under 13 is refused and the account removed. (`signup.test.mjs`, `account.test.mjs`)
2. Onboarding runs taste, import, people and notifications. A relaunch resumes at the same
   step, and a finished account never re-enters it. (`src/features/onboarding/*.test.*`)
3. *Delete my account* in Settings → Account & Data needs the typed handle. It removes the
   account and everything owned by it, and the handle can never be claimed again.
   (`account.test.mjs`, `username-lifecycle.test.mjs`)
4. Sign-out clears every cached read. (`sign-out-safety.test.tsx`)

**B. Ranking**
5. Movies, TV shows and TV seasons rank in three independent pools. Positions in each pool
   stay dense, and the bucket bands stay ordered after every write, including under
   concurrent writes. (`ranking.test.mjs`, `tv-show-ranking.test.mjs`, races)
6. A title's current score is derived from its position and band size. It is never stored on
   the ranking and never taken from an import. Historical snapshots are kept as records, not
   as the score: the placement ledger's `score` and `from_score`, and a watch's feed-post
   score. (`score.test.mjs`, `feed-score-is-current.test.mjs`, `placement-ledger.test.mjs`)
7. Every ranking has a placement explaining it, and a retried write applies once.
   (`placement-ledger.test.mjs`, `ranking-contract.test.mjs`)
8. Ranking a season offers *Update Show* or *Keep Show*. (`keep-show.test.mjs`, `tv-update-show.test.mjs`)

**C. Collection drag-to-rerank**
9. On Watched, sorted by rating with no filters, a ranked title can be dropped anywhere in its
   own ladder, across categories too. It takes the place's category and score. No other view
   starts a drag. (`collection-rerank.test.mjs`, `CollectionView.rerank.test.tsx`)
10. A move computed from a stale list is refused and rolled back with an explanation. Undo
    restores the original place and category. (`collection-rerank.test.mjs`, `use-rerank.test.tsx`)
11. On the TV wall, dropping a season-average show makes it an explicit show ranking, and its
    seasons are untouched. Undo removes it. (`tv-show-promotion.test.mjs`)
12. A move never creates a comparison, a watch, a feed post or a notification. (`collection-rerank.test.mjs`)

**D. Watch History**
13. A title can have many watches, dated or undated. A rewatch is a new watch. A correction
    is not a watch. (`watch-again.test.mjs`, `rewatch.test.mjs`, `recording-is-not-watching.test.mjs`)
14. Per-watch notes and watch dates are owner-only at every visibility. (`watch-details.test.mjs`, `rls.test.mjs`)
15. *Who I watched with* tags up to ten mutual follows, and the tagged person can hide a tag.
    (`watch-tags.test.mjs`, `CompanionPicker.test.tsx`)

**E. Feed and social**
16. The Feed shows only what the reader may see. A block, an unfollow or a profile going
    private takes effect on the next read. (`rls.test.mjs`, two-user acceptance)
17. Only a first ranking and a rewatch post. An update, a move, a change of category, a
    correction or Refine posts nothing. (`correction-is-not-a-ranking.test.mjs`, `feed-score-is-current.test.mjs`)
18. Grouping:
    - first rankings in one 30-minute window become one post;
    - a watchlist session becomes one post;
    - an Unranked sitting becomes one post.
    Group members are hidden, never deleted. A post already reacted to or commented on stays
    standalone. (`ranking-grouping-window.test.mjs`, `watchlist-grouping.test.mjs`, `ranking-batch-feed.test.mjs`)
19. Likes, comments, replies and mentions notify the right people, and only people who can
    see the post. (`reactions.test.mjs`, `comments.test.mjs`, `comment-mentions.test.mjs`)
20. Follow stories show no Like or Comment in production. *(#322 changes this once released.)*

**F. Lists and import**
21. A list can be private, link-only or public. A public list refuses a private profile.
    Limits are 100 lists and 500 titles. (`lists.test.mjs`, `lists-security.test.mjs`)
22. Letterboxd and IMDb imports add matched movies unranked, with Letterboxd diary dates as
    watches. Imports never set a bucket, a position or a score. IMDb whole shows are
    reported, not added. (`import-pipeline.test.mjs`, `import-imdb.test.mjs`)

**G. Recommendations and taste**
23. For You serves engine V1 to every reader while `v2_engine` is `"v1"`. Any engine failure
    falls back to V1. (`recommendation-engine.test.mjs`, `for-you-engine-rollback.test.tsx`)
24. A reason shown on a recommendation is derived from the reader's own data, or from a
    visible follow's. (`recommendations-social.test.mjs`)
25. Taste Match is computed live from shared rankings and needs five shared titles.
    (`taste-match.test.mjs`)
26. A sender cannot tell when a recipient opened a recommendation. (`recommendation-read-privacy.test.mjs`)

**H. Notifications and email**
27. Every notification writes an inbox row, and push delivers through the drain with no
    duplicate. A category turned off creates neither the inbox row nor the push.
    (`push-drain.test.mjs`, `notification-preferences.test.mjs`, races)
28. Proactive notifications and release pushes stay dark while their switches are off.
    (`proactive-notifications.test.mjs`, `release-awareness.test.mjs`)
29. The Welcome email goes to each eligible account once. The `pg_cron` dispatcher does
    nothing outside production or without its token. (`welcome-email.test.mjs`, `welcome-dispatch.test.mjs`)

**I. Release and operations**
30. An OTA reaches only installed binaries whose runtime it matches, and production is never
    reachable from a Preview build. (`config/*.test.mjs`, `scripts/ota-gate.mjs`)
31. Migrations apply to staging before production, one transaction per file, and both
    projects run the same `pg_cron` jobs (`cron.job` read, [`../architecture/diagrams.md`](../architecture/diagrams.md) §7).
32. CI (*Typecheck, lint, test, database*) is green on the released commit, and the release
    gate passes on it.

### Public-alpha acceptance criteria (v0.6, superseded 2026-11-20)

> **Superseded by [§26.0](#260-current-production-acceptance-baseline-2026-11-20).** Kept as the
> v0.6 record. Some criteria below describe things never built and not planned. Examples are
> adding a second sign-in method from Settings (26.1 item 5), the offline outbox (§26.14) and
> Letterboxd list import. Others were reversed by founder decision: a star never maps to a
> bucket, and a series is rankable. None of them is a release bar any more.

**New in v0.6.** v0.5 contained no acceptance criteria. Every must-have feature in §8 is covered. Each item is objectively verifiable — an implementation is either done or not.

### 26.1 Authentication and account

1. A new user can create an account by email one-time code, Sign in with Apple, or Google, and reach onboarding.
2. Sign in with Apple is present and functional on iOS.
3. All three methods resolve to one stable internal user UUID; signing in again by **the same** method reaches the same account.
4. A second method whose email the provider asserts as **verified** links to the existing account and resolves to the same UUID. A second method whose email is **unverified** is refused, and the refusal names the method the account already has. *(Amended 2026-08-13. Criterion 3 originally read "signing in again by any method reaches the same account," which is only safely achievable for verified emails — linking on an unverified address is an account-takeover vector. See [`../architecture/auth.md`](../architecture/auth.md) §2.)*
5. A signed-in user can add a second sign-in method from Settings, which is the only path available to an Apple private-relay account.
6. Sign in with Apple using **Hide My Email** works on first and subsequent authorizations, and the display name captured at first authorization survives.
7. A date of birth is captured and accounts under 13 are refused, with both the profile attempt and the auth record deleted.
8. A session authenticated but abandoned mid-onboarding returns to onboarding on reopen, not to an empty profile.
9. A username and display name are set during onboarding, with uniqueness enforced and conflicts explained.
10. A user can delete their account from Settings without contacting support, and afterward their public web pages and tokens no longer resolve.
11. **A deleted account's username cannot be claimed by anyone afterward**, and any invite attribution naming that account as inviter survives the deletion without its identity.
12. Signing out clears the local cache and any queued writes.

### 26.2 Search, titles, and seasons

1. A signed-in user can search movies and TV series online and open a detail page with poster, year, and summary.
2. A series page lists seasons, marked *Ranked* or *Not ranked yet*.
3. A season can be bucketed and ranked with no prior step: ranking it is the watch claim (decided 2026-08-24). A whole series still cannot be ranked. *(Superseded 2026-11-14: a whole show can be ranked in its own pool; acceptance for it is [`../architecture/ranking.md`](../architecture/ranking.md) §14.)*
4. Episodes are not rankable anywhere in the product, and nothing about an episode is logged, rated, tracked or stored.
4a. A season page has an **Episodes** tab, first in its row, listing the episodes TMDB publishes for that season: number and title, air date and runtime, still, and a short synopsis. Unaired episodes are shown with their published dates. Specials are treated as any other season. No row is pressable and nothing on it can be acted on — it exists so a reader can recognise which season they watched before ranking it.
5. With no connectivity, global search is disabled with an explanation, and the user's own collection remains searchable.
6. No TMDB credential is present in the client bundle.

### 26.3 Three-bucket rating and ranking

1. Marking a title watched offers exactly three buckets: I liked it, It was fine, I didn’t like it.
2. Choosing a bucket with no prior ranked titles in that bucket places the title without comparisons.
3. Choosing a bucket with existing ranked titles runs pairwise comparisons **only against titles in the same bucket**.
4. A bucket of 64 ranked titles resolves in at most 7 comparisons.
5. On completion, the app reveals a 0–10 score with one decimal, derived from the title's position within its bucket band per §10.
6. No 0–100 score or percentile is rendered on any screen or share artifact. No score is ever aggregated across users.
7. Every *I liked it* title ranks above every *It was fine* title, which ranks above every *I didn’t like it* title, at all times.
8. Changing a title's bucket moves it into the new band and re-runs comparisons there. Re-selecting the bucket it already has keeps the band and re-runs comparisons within it — the ordinal and the score may change, the bucket may not.
9. Skip re-anchors to a different title in the same bucket; Back returns to the previous comparison and permits a changed answer.
10. After 3 skips in one insertion, the title is placed at the midpoint of the remaining range and the user is told the position is adjustable.
11. No two titles in the same category ever hold the same position.
12. Movies and TV Seasons maintain separate orderings.
13. A user can manually move a ranked title within its band from the Rankings screen.
14. With no connectivity, every ranking action is unavailable with a clear explanation, and none is enqueued.

### 26.4 Logged and Ranked states

1. A title can be marked watched and bucketed without running any comparison, and is then displayed as Logged.
2. A Logged title displays no score and no position. Where a score would sit it shows an empty, clearly unfilled affordance labelled with the action that would earn one — never `0.0`, `#—`, or a greyed-out number.
3. The Rankings header reports both counts in the form `142 ranked · 380 logged`.
4. No screen displays a progress bar, percentage, or "remaining" count toward ranking the full collection.
5. A Logged title can be ranked from its detail page, and afterward has a position.
6. A dismissible "Rank 5 more" card appears on Rankings when unranked titles exist, draws from the highest bucket first, and stops appearing once the user has ~50 ranked titles.

### 26.5 Letterboxd import

> **As built (2026-11-19).** The importer is live (since 2026-09-14) and its behaviour is [`letterboxd-import.md`](./letterboxd-import.md), which wins over this list where they differ. Two criteria below were reversed by founder decision: **a star never maps to a bucket** (item 6; 2026-09-21), and **lists do not import** (item 11; Letterboxd Lists import is deferred, [`letterboxd-lists-import.md`](./letterboxd-lists-import.md)). There is no separate anchor session: imported titles are ranked in the Unified Backlog.

1. A user can upload a Letterboxd export ZIP from onboarding and from Settings.
2. Files above 5,000 titles or 25 MB are refused with a clear message.
3. Processing runs in the background with visible progress, and the user can leave the screen.
4. Before any data is written, a preview shows matched, ambiguous, unmatched, and duplicate counts.
5. Ambiguous rows can be resolved or skipped individually.
6. Star ratings map to buckets per the §12 table, and a single summary line states the resulting counts.
7. No cut-line or threshold-selection UI is presented.
8. Every imported bucket can be changed per title afterward.
9. Watched titles without a rating import as Logged with no bucket.
10. The watchlist imports; watch dates come from the diary; rewatch flags are ignored.
11. **All lists import**, regardless of the three-list limit, and none is deleted or hidden.
12. Imported lists are recorded with `source: imported`.
13. No imported title receives a ranking position.
14. Re-uploading the same export creates no duplicate records.
15. After the write, an anchor session offers ~20 comparisons from the top of the I liked it bucket; it can be skipped at any point and resumed later.
16. Uploaded source files are deleted after processing completes.
17. No Letterboxd credential is requested, and no network call is made to Letterboxd.

### 26.6 Social graph, feed, and match

1. A user can follow and unfollow another user; following a public account is instant.
2. Following a private account creates a request the owner can approve or decline.
3. The feed shows chronological activity from followed users and includes ranks, logs, list adds, and milestones.
4. A profile shows top titles, rankings, public lists, follower and following counts, and a basic stats block.
5. People discovery and a leaderboard surface active rankers with match score and shared count.
6. A match score displays as a percentage **and** a shared count, computed only from pairwise-ranked overlap.
7. A match involving a private user is visible only to that user's approved followers.
8. Blocked users never appear in feed, leaderboard, discovery, or match surfaces.

### 26.7 Reactions and tagging

1. A user can add exactly one reaction to a feed activity item, and can change or remove it.
2. Reaction counts are visible on the activity item.
3. Reacting generates a notification for the activity owner.
4. No free-text input exists on any feed item.
5. While logging a watch, a user can tag up to 10 people, limited to those they follow or who follow them.
6. Attempting to tag someone not on Bingd offers Invite them and enters the invitation flow.
7. A tag does not modify the tagged user's collection, watched state, or rankings.
8. A tagged user is notified and can remove the tag from their side, which hides it without altering the tagger's log.
9. A block in either direction prevents tagging and hides existing tags.

### 26.8 Notifications

1. Each of the seven v1 events in §15 generates exactly one in-app inbox item.
2. An inbox is reachable from the app with read and unread states.
3. A Notifications page under Settings offers a toggle per category plus a master Turn all off.
4. Disabling a category stops new items in that category.
5. ~~`expo-notifications` is present in the production build and Apple and Google push credentials are configured.~~ **Restated 2026-08-24.** Three items, not two:
   - **The module** — done, and in every build since the first.
   - **The native configuration** — done in `public/push-v1`, production-only: `aps-environment: production` on iOS and `googleServicesFile` on Android. The 2026-08-23 version of this line said the native side was covered and that enabling push "will not force a new binary". Both halves were wrong: the configuration was absent, and it is native, so it **does** force a new production binary and a store submission.
   - **The credentials** — open, and a founder task. APNs `.p8` / Key ID / Team ID on Apple; a Firebase project, `google-services.json` and an FCM V1 service account on Google. The checklist is in [`push-sender/README.md`](../../supabase/functions/push-sender/README.md).
6. ~~Push **delivery** is disabled by a server-side flag, and no push is delivered in v1.~~ **Restated 2026-08-24.** There is no server-side delivery flag and there never was one. What gates delivery is the absence of a production binary carrying the native push configuration, and — until the founder supplies them — the absence of APNs and FCM credentials. The friend beta is on a binary that predates that configuration, deliberately, so no push is delivered there either.
7. ~~Enabling the flag requires no new native build and no store submission.~~ **False, corrected 2026-08-24.** It requires both. The native configuration — `aps-environment: production` and `googleServicesFile` — cannot be changed over the air. See item 5 above and [`deferred-roadmap.md`](./deferred-roadmap.md) §4.
8. Push permission is never requested at first launch; it is requested after the first invite or follow.
9. If OS permission is denied, the preferences screen states this and links to system settings.
10. Sync-failure notices appear in the inbox and never as push.

### 26.9 Recommendations

1. The Recommendations surface opens directly to suggestions with no configuration step.
2. A user who has only imported and bucketed titles, with zero rankings, receives personalized recommendations.
3. No watched, Logged, dismissed, blocked, or previously-dismissed title appears.
4. A title shown once does not reappear within the cooldown window.
5. Every recommendation carries one concise reason traceable to stored signals.
6. In any slate of 20: at most 2 titles share a franchise or primary creator; no single primary genre exceeds ~40%; the most-popular band does not exceed ~50%; at least 3 candidate-source families are represented when data allows.
7. *Not interested*, *Already seen*, and save-to-watchlist each change subsequent slates.
8. During an outage the last successful set is served and visibly labeled as cached.
9. Cold-start results are labeled by their actual source rather than implied to be personalized.

### 26.10 Lists

1. A user can create a custom list, add and remove titles, and set it Public, Private, or Link-accessible.
2. Creating a fourth in-app list is blocked with an explanation and no price.
3. Lists beyond the limit that arrived via import remain fully visible and readable.
4. No list is ever deleted or hidden because of the limit.
5. A public or link-accessible list resolves at `bingd.app/lists/<id>`; a private one returns a safe unavailable page.

### 26.11 Capabilities

1. Feature access is resolved through named capabilities, not plan or product identifiers.
2. `base_free` and `alpha_early_access` both resolve correctly.
3. Every capability check is enforced server-side, and a modified client cannot bypass a limit.
4. Every Early Access grant carries an expiry and stops resolving after it.
5. Every gate hit records the capability name, the screen, and the user's collection size.
6. The build contains no RevenueCat SDK, no store product, and no purchase, restore, renewal, price, or manage-plan UI.
7. No user is displayed as Pro, and no "free plan" language appears anywhere.
8. Any gate message reads as *Coming soon* with no price and no urgency.
9. No intent surface appears before the user's first ranking reveal.

### 26.12 Sharing

1. Share is available from a rank result, the Top 10, a public list, and a profile.
2. A preview shows exactly what will leave the app before the share sheet opens.
3. The user can include or hide their handle.
4. The Top 10 card renders correctly with 10 titles, with fewer than 10, and with missing artwork.
5. Cards render locally and can be shared with no connectivity.
6. A canonical `bingd.app` link is attached when the content is synced and permitted, and Copy Link is always available.
7. Every route in §16 resolves correctly with the app installed and without it.
8. Opening a link with the app installed lands on the exact destination, not the home screen.
9. Private artifacts cannot produce a public page.
10. No private field appears in any share payload.
11. Deleted or newly private objects return a safe unavailable page.
12. Public pages carry `noindex`.
13. Returning from the share sheet is never recorded as a completed share.

### 26.13 Invitations

1. Invite Friends is reachable from onboarding completion, People, Profile, Settings, and the tagging flow.
2. A user has one reusable personal invite link plus a short code, and can revoke and regenerate both.
3. The invite link opens the app when installed, and a web landing page when not, showing public-safe inviter context, store actions, and the short code.
4. A recipient must create an account and then explicitly tap Accept.
5. Acceptance of a **personal** token creates both follow edges, approved, whatever either account's visibility says — and upgrades a pending edge in either direction rather than leaving it, clearing the `follow_request` it answered. (`20260912000200`; clauses 5–7 as they read before that migration described the one-way rule it reversed.)
6. A **referral** token creates the recipient→inviter follow only — a request when its owner is private — and no reverse edge and no Feed story, so a public campaign link never connects two strangers.
7. The inviter is told at most once per acceptance: `invite_joined` when their invitee's edge was created or upgraded, `follow_approved` when instead it was the inviter's own pending request that the acceptance answered, and nothing when neither moved. Never two rows for one acceptance.
8. The recipient's identity is not visible to the inviter before acceptance.
9. A block in either direction voids the invitation.
10. Revoked, malformed, cross-environment, and rate-limited tokens all render safe states without leaking private data.
11. `invited_by` and `founding_member` are recorded on every account.
12. Total invites sent and attributed activations are both queryable.
13. No reward, credit, or unlock is granted for inviting.
14. The app never requests contacts permission.

### 26.14 Offline behavior

1. With connectivity disabled, the app opens and displays the user's rankings, Logged collection, buckets, watchlist, and lists.
2. Cached feed and recommendation snapshots display with a visible as-of indicator.
3. Marking watched, changing watchlist membership, changing list membership, and editing a note draft all succeed and enter the outbox.
4. Each queued item shows Saved on this device, and never implies server confirmation.
5. On reconnect, queued operations sync automatically and the state advances to Synced.
6. Replaying a duplicate `operation_id` produces no duplicate record.
7. Every online-only action in the §18 matrix is unavailable offline with a clear explanation.
8. Block and report are never enqueued.
9. A failed operation surfaces in Settings with a plain-language reason and a retry action.

### 26.15 Privacy, safety, and moderation

1. New accounts default to public, and a Private toggle exists in Settings.
2. Switching to private gates new followers without removing existing ones.
3. Watch dates, notes, import history, email, and capability state never appear on any public surface. The watchlist does, on the same terms as the rankings — §22, founder decision 2026-08-20.
4. **A public profile's Logged collection, its buckets and its watchlist are visible to other users; a private profile's are visible to approved followers only.** Notes and watch dates stay hidden on both, including on a title whose bucket is visible. An unviewable profile leaks neither the watchlist's titles nor its count: the read returns nothing and the section is absent.
5. **Every view returns the same rows a direct table query would**, asserted from a second user's session rather than from the view definition. A view created without `security_invoker` bypasses RLS while the table policy still reads correctly, which makes this the one privacy test that cannot be replaced by inspection.
6. A block removes follows in both directions and hides both users across feed, leaderboard, discovery, match, tagging, and public web pages immediately.
7. A report flow exists for profiles, display names, lists, list titles, usernames, tags, and reactions, with a reason taxonomy, and a filed report is visible in the operator queue.
8. A second report on the same subject by the same reporter does not create a second open row.
9. **A suspended account is invisible across feed, leaderboard, discovery, match, tagging, and public web pages, can still load its own profile, and cannot write.** Restoring reverses all of it.
10. Every moderation action is recorded with its subject, action, and rationale.
11. RLS denies by default on every user-owned table, verified by test.
12. A username can be changed once per 30 days; the prior username redirects for 90 days and is never reusable afterward.
13. Unfollowing removes that person's events from the feed, past ones included, and re-following restores them.

### 26.16 Platform and operations

1. Development, preview, and production variants install side by side and are visibly distinct.
2. Non-production builds display an environment indicator.
3. Non-production builds never read or write production data.
4. Every build traces to an exact commit, and Sentry releases are tagged with source maps uploaded.
5. Analytics events fire for onboarding, ranking, import, sharing, invitations, gate hits, and recommendation feedback, and contain no private content.
6. `main` is protected, requires passing checks, and rejects direct pushes.
7. An EAS Update reaches an installed preview build without a new store submission.

> ### As built — 2026-08-19: two of these seven are not met, and one is met differently
>
> **4 is not met for Preview.** `eas.json` sets `SENTRY_DISABLE_AUTO_UPLOAD=true` for `development` **and** `preview`, so a Preview build's stack traces are minified. Correct for a dev client, wrong for the build the friend beta will run on, and it needs `SENTRY_AUTH_TOKEN` as an EAS secret. **This is an unmet release-hardening gate**, not a founder nicety, and it is carried as such. Every build does trace to a commit, and Sentry now also carries `environment`, `app_version`, `build_number`, `runtime_version`, `eas_channel`, `eas_update_id` and `build_kind` as tags (see [`analytics.md`](./analytics.md) §6).
>
> **5 is met for four of its seven, and the others describe features that do not exist.** Onboarding, ranking and invitations (link creation only) fire; sharing, import, gate hits and recommendation feedback do not, because there is no share funnel, no import, no capability gate instrumentation and no feedback event. The criterion's second half — **contains no private content** — is met and is enforced three ways rather than asserted: a typed union, a property allowlist, and scalar-only values. See §28's As-built block.
>
> **1, 2, 3, 6 and 7 stand as written.** The three variants install side by side with distinct names, bundle ids and schemes; non-production shows the environment badge; non-production points at `bingd-nonprod` and **there is no production Supabase project to read at all**; and the `fingerprint` runtime policy is what makes 7 safe rather than merely true.

---

## 27. Public-release requirements

Public alpha may not ship until every item is true.

> **Status, 2026-11-20 (historical gate).** This was the public-alpha gate. Bingd is public on
> the App Store and Google Play (1.1.0, listings read 2026-11-08), so the list is kept as the
> record of what the alpha gate was, and its unticked boxes are not maintained. A production release is now
> held to [§26.0](#260-current-production-acceptance-baseline-2026-11-20). What is live is in
> [`../release/production-state.md`](../release/production-state.md). Open launch risks are in
> [`../release/public-launch-risk-register.md`](../release/public-launch-risk-register.md).

- [ ] Reliable account creation and sign-in on both platforms, including Sign in with Apple on iOS.
- [ ] Search, detail, watched state, buckets, and comparison ranking work end to end for movies and TV seasons.
- ~~Letterboxd import completes end to end, including preview, bucket mapping, full list import, and the anchor session.~~ **Struck 2026-08-25. Not a gate on either initial store release.** §11's As-built block deprioritized it on 2026-08-23 and this line was left behind, so §11 and §27 disagreed about whether the same unbuilt feature blocked launch. It does not: the cohort is building collections by hand, which is the behaviour the beta exists to observe. §12 keeps the full specification and `deferred-roadmap.md` §20 holds the staging decision.
- [ ] Profiles, follows, feed, people discovery, match scores, reactions, and tagging are functional.
- [ ] The notification system delivers inbox items for all seven v1 events, with working preferences.
- [ ] Recommendations return useful results for new, imported-only, and established accounts, with every guardrail enforced.
- [ ] Lists work with the three-list limit enforced and the over-limit rule verified.
- [ ] Capability enforcement is server-side and cannot be bypassed.
- [ ] Sharing and invitations work end to end, installed and uninstalled, with the Top 10 card polished.
- [ ] Offline behavior matches the §18 matrix exactly, with honest state labels.
- [x] Privacy defaults, blocking, reporting, and account deletion all function. **Reporting closed 2026-08-25**: `report_subject` gained `comment` and `review`, `report()` resolves both owners server-side, and the app has Report on a comment, a review and a profile. A **Private note** deliberately has no subject and no path — it has one reader, so there is nobody to report it and nothing a subject would be for but probing.
- [x] **The operator can see a filed report, suspend an account, and reverse it**, and every action is recorded. Reporting without a way to act on a report is a checkbox, not a safety feature. The procedure is [`../release/moderation-runbook.md`](../release/moderation-runbook.md), run from the Supabase SQL editor. **No admin console, no automated detection, no appeals, and no notification when a report arrives** — the runbook says so in those words, and the Terms of Use claims none of them.
- [ ] Crash monitoring, analytics, and alerting are live in production.
- [ ] A published contact address reaches the founder, and the data-request path in HG-4 has been exercised once end to end rather than only written down.
- [ ] **HG-2** Android developer verification complete.
- [ ] **HG-3** App Store and Play name availability confirmed; knockout trademark search complete.
- [ ] **HG-4** Privacy policy, terms of use, support contact, 13+ statement, age ratings, and data-request path published. **Terms of Use drafted and routed 2026-08-25** at `/terms`, generated by the same `web/build.mjs` as the privacy, support and deletion pages, linked from Settings and acknowledged at account creation. **It is a draft and this item stays open**: the operator was settled 2026-09-04 (Suraj Kandukuri, using the developer name FourwardStudios; no company), but it states no governing law, venue or arbitration clause, and no lawyer has read it. Age ratings and the data-request path are untouched by that tranche.
- [ ] **HG-5** Google Play production access granted.
- [ ] **HG-6** Brand assets outlined, font import removed, square icon mark produced.
- [ ] Store metadata, screenshots, and review notes prepared for both platforms.
- [ ] A documented rollback path and a triage owner for the first 72 hours.

> **TMDB is not a gate.** Connect on a free developer key; buy the self-serve commercial plan before charging anyone. See §19.

---

## 28. Success metrics

Alpha targets are **Provisional** and exist to detect direction, not to be hit precisely.

### Definition of activation — Required

> **Activation = the user has ranked 10 titles.** The activation *rate* metric adds a 24-hour bound. Attribution reporting uses the unbounded definition.

v0.5 used two near-definitions interchangeably; this is the canonical one. See INF-5.

> **Amended 2026-09-11 — this number no longer decides whether an invitation counts.** The definition above is unchanged and still governs the activation *metric*: ten ranked titles, 24-hour bound for the rate. What moved is **invite activation** — `invite_attributions.activated_at`, written by `_maybe_activate_invite` — which is now **five** ranked titles (`app_config['invite.activation_rankings']`, migration `20260916000100`, founder decision). §17 carries the full reasoning; in one line, onboarding now ends at *Your First Five* and ten sat five titles past the point the app stops asking, so an invitee who completed onboarding was never counted as having arrived.
>
> The two are deliberately separate questions — *did this account get going* against *does this attribution count* — and INF-5's warning about near-definitions is answered by naming each rather than by forcing one number to serve both. **A future pass that moves either must state which it is moving.**

| Area | Metric |
|---|---|
| Activation | % of new users who rank ≥10 titles within 24 hours; onboarding completion by path (starter set / search / import) |
| Import | Import completion rate; anchor-session completion; % of importers with ≥20 ranked within 24 hours |
| Collection | Median ranked and logged counts; ratio of ranked to logged; unranked-card engagement |
| Engagement | Weekly ranking sessions per active user; comparisons per session; return rate at day 7 and day 30 |
| Social | Follows per activated user; % viewing a match score in session one; feed sessions per week; reactions per active user; tags per watch |
| Notifications | Inbox open rate; per-category opt-out rate; (once push is on) open rate by event and by nudge slot |
| Sharing | Shares per active user; link opens per share; attributed signups; attributed activations; share→activation rate by artifact |
| Invitations | Invites sent per activated user; invite link opens; accepted invitations; **invite→activation rate**; median invites per inviter |
| Recommendations | Save, watch, and later-positive-rank rate; repeat-impression rate; long-tail exposure; slate diversity; explanation-audit failures; cached-serve share |
| Offline | Queued operations per user; sync success rate; median time to sync; failed-operation rate |
| Metadata | Cache hit ratio; provider calls per active user; image bandwidth per user; provider error rate |
| Monetization intent | Gate hits by capability and screen; % reaching the three-list ceiling **via in-app creation only**; median collection size at first gate hit |

> ### As built — 2026-08-19: what is actually measured before the friend beta
>
> The table above is the metric practice for a public alpha. **Almost none of it is instrumented, on purpose.** The friend beta is thirty to sixty people on four different builds, and the failure mode there is not too little data — it is a hundred event types nobody has agreed the meaning of, half of them counting taps instead of outcomes.
>
> So the implemented set is **thirteen events**, sized to one question: *do people activate, run the core loop, use the social side — and which build were they on when they did it.* The canonical definitions, the exact once-per semantics of each, the privacy exclusions and the release-identity fields are in **[`analytics.md`](./analytics.md)**, which is the document to read rather than this table.
>
> | Area of the table above | Status |
> |---|---|
> | Activation | **partly** — `signup_completed` → `onboarding_completed` → `ranking_completed`. No 24-hour bound, no funnel infrastructure |
> | Collection, Engagement | **partly** — `title_logged`, `ranking_completed` with its comparison count, `watchlist_added` |
> | Social | **partly** — `follow_created` (approved vs pending), `recommendation_sent`, `recommendation_opened`, `member_search_result_opened` |
> | Invitations | **created, opened, redeemed, activated** — the whole funnel has writers as of `20260819000500`, with one honest gap: a token does not survive a store install, so redemptions from a fresh install are under-counted (§17 As built) |
> | Import | **not measured** — import is not built |
> | Notifications, Recommendations quality, Offline, Metadata, Monetization intent | **not measured** |
> | Retention at day 7 / day 30, cohorts | **not built** — [`deferred-roadmap.md`](./deferred-roadmap.md) §9 |
>
> **Activation stays defined as ten ranked titles.** Nothing about the thin instrumentation changes the definition; `ranking_completed` is what will count toward it. (Still true of *this* metric as of 2026-09-11. **Invite** activation is five — see the amendment at the top of this section.)
>
> Two rules from that document are product decisions rather than implementation details, and belong here:
>
> - **No free text, ever.** No event carries a title, a username, a note, a search query, a bio or a date of birth. Autocapture and session replay are off and stay off, because in a mobile app they record whatever was on screen — which here is somebody's private collection (§22).
> - **An event follows a server outcome, never a tap.** A write that commits and loses its reply is deliberately **under-counted**; a retry is never counted twice. Undercounting a lost reply is a small bias in a known direction, and double-counting a retry is a number that looks like growth and is not.

---

## 29. Key risks and mitigations

| Risk | Mitigation |
|---|---|
| Ranking feels tedious | Buckets cap comparison depth; skip and back; 3-skip midpoint; ranking is optional beyond the top of the list |
| Imported library feels like homework | Logged is a valid resting state; no progress UI; batches of 5, highest bucket first; the prompt goes quiet at ~50 |
| Import produces bad matches | Mandatory preview before any write; per-row resolution; idempotent re-upload |
| Cold start feels empty | Starter set, import, content-based and curated fallback, clearly labeled |
| Recommendations feel generic or repetitive | Impression cooldowns, popularity caps, source and slate diversity, exploration budget, evaluated on later satisfaction rather than clicks |
| Explanations feel fabricated | Explanation integrity is a hard test; reasons derive only from stored signals |
| Sparse graph makes match unreliable | Always display shared count; downweight low-overlap matches |
| Concentrated launch cohort floods notifications | Friend-activity push deliberately excluded from v1; nudge is conditional and capped at twice weekly |
| Notification permission burned early | Never prompt at first launch; prompt after the first invite or follow; nudge sends nothing when there is nothing to say |
| Sharing leaks private data | Preview before share; allowlisted payload fields; server re-authorizes every token request; privacy tests in CI |
| Invitations feel spammy or unsafe | No contact upload; explicit acceptance; no auto-follow; block, report, revoke, and rate limits |
| Offline expectations exceed the design | Explicit capability matrix; honest state labels; ranking clearly online-only |
| Sync conflicts corrupt data | Narrow queueable set; idempotent operations; server authoritative for order, entitlement, privacy, and moderation |
| Metadata licensing blocks revenue | **Largely retired 2026-08-13.** The commercial plan is a self-serve purchase, so revenue is never blocked on a negotiation. Provider-agnostic adapter and Bingd identifiers remain, against a change in TMDB's terms or pricing |
| Six-month cache limit conflicts with offline design | **Resolved 2026-08-13** by complying rather than seeking an exception. Bingd's own collection data persists without limit; TMDB metadata expires and re-fetches inside six months. The two live in separate tables |
| Provider outage breaks the app | Cached reads for own collection always succeed; degrade enrichment first |
| Metadata or image cost scales unexpectedly | Cache only touched titles; staggered TTLs; rate limits; bandwidth monitoring |
| Premium messaging damages a free alpha | No prices, no purchases, no Pro badge; nothing before the first ranking reveal; growth loops permanently free |
| Alpha users lose data when subscriptions launch | Universal over-limit rule: read-only, never destructive; all imports preserved; `founding_member` recorded from day one |
| Early Access silently becomes permanent | Every grant carries an expiry |
| UGC moderation obligations underestimated | Reactions carry no free text; report flow and blocking in v1; comments deferred until moderation capacity exists |
| Name or trademark conflict | HG-3 before public launch |
| Android verification deadline missed | HG-2, deadline 2026-09-30 |
| Agent-built code carries invisible defects | Required independent review on sensitive surfaces; automated checks on `main`; no autonomous deploy. Observed 2026-08-13: a review found four RLS defects that the test suite could not have caught, because the harness ran as the table owner and no policy was ever enforced |
| A reviewing agent patches instead of reporting | Its fix then carries no independent review, defeating the control. §24 makes reporting-not-patching explicit. Observed 2026-08-13 |

---

## 30. Staged implementation plan

| Phase | Scope | Exit condition |
|---|---|---|
| **0. Foundations** | Repo, CI, environments, both Supabase projects, Expo project, **development build including `expo-notifications` and push credentials**, Sentry, analytics, brand tokens | A development build runs on a physical device against nonprod; CI is green; the environment indicator is visible |
| **1. Identity** | Auth (email OTP, Apple, Google), **credential linking per [`../architecture/auth.md`](../architecture/auth.md)**, profiles, usernames, 13+ gate, privacy defaults, RLS foundation, account deletion with username reservation | §26.1 passes, including the unverified-email refusal; RLS default-deny verified |
| **2. Collection** | TMDB adapter and cache, search, title and season detail, watched state, watchlist | §26.2 passes; no credential in the bundle |
| **3. Ranking** | Three buckets, band partitioning, binary insertion, skip/back, reveal, manual reorder, Logged/Ranked states | §26.3 and §26.4 pass |
| **4. Import** | Upload, parse, match, preview, bucket mapping, list import, anchor session, unranked card | §26.5 passes |
| **5. Social** | Follows and requests, feed, people discovery, leaderboard, match score, reactions, tagging, blocking, **reporting and the operator moderation surface** | §26.6, §26.7, §26.15 pass |
| **6. Notifications** | Event generation, inbox, preferences, delivery abstraction with push flagged off *(as built: no delivery flag; push built 2026-08-24 and gated on a production binary)* | §26.8 passes |
| **7. Recommendations** | Candidate generation, eligibility, scoring, re-ranking, explanations, impressions, feedback, guardrail test suite | §26.9 passes; every guardrail has a passing test |
| **8. Lists and capabilities** | Lists with the three-list limit, capability resolver, gate component, *Coming soon* surface, gate analytics | §26.10 and §26.11 pass |
| **9. Sharing and invitations** | Card rendering, canonical routes, web fallback, Open Graph, polished Top 10, invite tokens, acceptance, attribution | §26.12 and §26.13 pass |
| **10. Offline** | Outbox, sync states, conflict handling, failure surfacing, cache retention | §26.14 passes; the full matrix is tested |
| **11. Release readiness** | Store assets, legal pack, Hard Gates, monitoring, rollback plan, manual QA | §27 fully checked |

Phases 0–3 are strictly sequential. Phases 5–9 may overlap once 3 is complete. Phase 10 must not begin before 3 is stable, since the offline matrix depends on final ranking semantics.

### If the plan runs long — Required

Eleven phases is a large v1 for one founder working through agents, and the failure mode to avoid is discovering that in phase 9 and cutting whatever happens to be unfinished. So the order of degradation is decided now, while nothing is at stake:

| Order | What gives | Why it is the cheapest thing to lose |
|---|---|---|
| 1 | The **story card** (9:16), keeping the 4:5 feed card | Two canvases is a doubling of share-card work for a second aspect ratio. One polished card still ships the Top 10 |
| 2 | **Scheduled nudges**, keeping event notifications and the inbox | The nudge is the notification most likely to annoy a 40-person cohort and the least likely to teach anything |
| 3 | **Public web pages**, keeping deep links into the app | An installed-app cohort rarely hits the fallback. This is the largest single scope item with the least alpha signal |
| 4 | **Collaborative-filtering recommendations**, keeping content and bucket signals with cold-start | 40 users produce almost no collaborative signal anyway (§13 acknowledges this) |

Nothing above the line is available: ranking, import, the feed, reporting and its operator surface, capability enforcement, invitations, and the offline matrix all ship. Reporting in particular is a platform obligation rather than a feature, and cutting it is not a scope decision.

---

## 31. Readiness assessment and go/no-go gates

### Architecture readiness

> ## READY FOR ARCHITECTURE: **YES**

> *(2026-11-20: a v0.6 design-stage assessment, kept as history. "Every must-have feature has acceptance criteria in §26" now refers to the superseded public-alpha criteria; the current bar is [§26.0](#260-current-production-acceptance-baseline-2026-11-20).)*

All six product decisions that blocked architecture at v0.5 are resolved (see `open-questions.md` §1). Every must-have feature has acceptance criteria in §26. Every remaining Open item is either an engineering-stage decision an agent may resolve by best practice, a validation question with a stated working default, or an external Hard Gate that does not block design.

**Conditions attached:**

1. **Two inferences (INF-2, INF-5)** are recorded as decisions but were made by the agent, not the founder. Both are cheap to reverse; INF-5 only needs settling before attribution reporting is built. INF-1 and INF-3 — the two expensive ones — were confirmed by the founder on 2026-08-12, INF-4 was revisited during design and confirmed on 2026-08-13, and INF-6 was resolved and amended by the founder on 2026-08-13.
2. **HG-1 (TMDB) is closed as of 2026-08-13, with the gate change approved by the founder** and no longer a Hard Gate. Connect on a free developer key now; buy the self-serve commercial plan when subscriptions ship. **The closure does not rest on Bingd being non-commercial** — it rests on the downside being a published price paid on demand rather than a negotiation. See §19 and `decision-log.md` §10.
3. **HG-6 (brand assets)** blocks Phase 9, not Phase 0. Note that `og-render` needs the same outlined fonts as the app, since the remote `@import` fails server-side too.
4. **The moderation operator surface is part of Phase 5, not a later concern.** Reporting had no schema until 2026-08-13, and a report flow with nowhere to act on a report does not satisfy §22. §27 gates the release on the whole loop working, not on the report button existing.
5. **`docs/architecture/auth.md` governs identity.** AC 26.1.3 was amended because its original wording — "signing in again by any method reaches the same account" — describes an account-takeover vector when the matching email is unverified. Credential linking is not an area for an agent to resolve by plausible default.

### Stage gates

**Continue to early traction when:** activation and day-7 return are healthy; ranking and import completion are healthy; the social graph forms without manual intervention; recommendations meet quality guardrails on real data; sharing and invitations produce measurable attributed activation; offline behavior is stable; metadata cost per active user is predictable.

**Continue to paid beta when:** Free-tier quality and retention are established; premium intent is evidenced by gate-hit data rather than assumption; **the TMDB commercial plan is purchased and active**; recommendation quality is stable enough that a paid tier would not be selling a worse experience.

**Stop and reassess if:** ranking completion is poor even after bucketing; imported libraries correlate with abandonment; match scores do not change behavior; recommendations cannot pass the guardrails on real data; sharing produces no attributed activation; metadata cost or licensing makes the model unviable; premium interest concentrates exclusively in features that must remain free.

---

## Appendix A — Founder technical primer

Plain-language definitions of the terms used in this document.

**Adapter** — Bingd's own layer in front of an outside data provider, so the provider can be swapped without rewriting the product.

**Acceptance criteria** — Objectively checkable statements of what "done" means for a feature. See §26.

**Backend enforcement** — Checking a rule on the server, where a user cannot alter the code. Client-side checks are cosmetic.

**Binary insertion** — Placing an item by repeatedly comparing against the midpoint of the remaining range. Doubling the list adds only one comparison.

**Bucket** — One of three broad reactions (I liked it / It was fine / I didn’t like it) captured before comparison. Buckets partition the ranking into ordered bands.

**Bundle identifier** — The permanent unique name of an app on the stores, such as `app.bingd`.

**Cache** — A stored copy kept for speed and resilience, not a permanent replacement copy.

**Capability** — A named permission such as `unlimited_custom_lists`. Screens ask about capabilities, never about plans or products.

**Cold start** — The period before enough data exists to personalize.

**Deep link** — A link that opens a specific place inside an app rather than its home screen.

**Deferred deep link** — Routing someone to the right place *after* they install. Requires a vendor. Not used in v1.

**Development build** — A private version of the app containing the native pieces the project needs. Required here because of push notifications and native sign-in.

**EAS Update** — Shipping JavaScript and asset changes over the air without a new store submission. Native changes still require a new build.

**Entitlement** — Proof of a paid subscription, translated into capabilities. Paid beta only.

**Feature flag** — A server-side switch that turns behavior on or off without shipping new code. Push delivery uses one.

**Guardrail** — A required constraint on recommendation output, such as diversity or a repetition cooldown.

**Hard Gate** — An external dependency requiring a manual founder action before an activity may proceed.

**Idempotent** — Safe to repeat. Running the same operation twice produces the same result as once.

**Link-accessible** — A visibility level meaning "anyone holding the link may view this." The server still authorizes each request.

**Logged vs. Ranked** — Logged means watched, possibly bucketed, with no position. Ranked means an exact position earned through comparisons.

**Match score** — A percentage describing taste similarity, always shown with the number of shared ranked titles.

**Migration** — A reviewed, version-controlled change to the database structure. Never an ad-hoc production edit.

**Offline-resilient vs. offline-first** — Resilient: reads work offline and a narrow set of writes queue. First: nearly everything works offline, at high complexity cost. Bingd is resilient.

**Open Graph** — The metadata that produces a link preview card in messages and social apps.

**Ordinal position** — Exact placement in an ordered list, such as `#18`. The stored ground truth, written only by a comparison session. Displayed as secondary detail; the primary display is the score.

**Score** — A 0–10 value with one decimal, derived from a title's ordinal position within its bucket band (§10). A statement about where a title sits in one person's list, never a rating of the film and never averaged across users.

**Outbox** — The local queue holding changes made offline until they sync.

**Pairwise comparison** — Choosing between two titles. The core ranking mechanic.

**Provisional** — A working answer expected to change once real data exists.

**Row Level Security (RLS)** — Database rules controlling which rows a user can read or write. Bingd denies by default.

**Token (share / invite)** — An identifier that routes to an object and records attribution. It is never permission.

**TTL** — Time to live. How long cached data stays valid before refresh.

**Universal Links / App Links** — Verified HTTPS links that open the installed app directly on iOS and Android.

---

## Appendix B — Source documents and evidence boundary

### Sources

| Document | Role | Status |
|---|---|---|
| `Bingd_PRD_v0.5_Finalization_Draft_20260812.pdf` | Direct predecessor | **Superseded by this document** |
| `Bingd PRD Finalization Kickoff.pdf` | Process instructions for this finalization | Governs v0.5 → v0.6 only |
| `Building and Operating Bingd: A Nontechnical Founder's Guide` | Engineering practice, stack, workflow, and founder operating model | **Written against PRD v0.4.** Sound on engineering practice; out of date on product scope |
| `Brand SVGs/` (12 files) | Wordmark and film-frame explorations | Match the §5 color system; **not production-ready** — see §5 |

> **Handbook staleness — Required note.** The founder's guide predates v0.5 and therefore v0.6. Where it describes product scope, features, or stage boundaries, **this PRD supersedes it**. Where it describes engineering practice — Git workflow, testing layers, environments, review discipline, agent authority limits — it remains authoritative and is reflected in §24 and §25.

### Evidence boundary — Required

Claims in this document fall into four categories, and they must not be conflated:

1. **Founder decisions.** Recorded in `decision-log.md` with authority `Founder`.
2. **Documented external fact.** Platform policies, provider terms, and publicly reported product mechanics. Includes: Apple's Sign in with Apple requirement; Google Play's closed-testing and production-access rules; TMDB's caching restriction; Letterboxd's prohibition on automated extraction and its export format; Nielsen's peak-viewing window; Beli's three-bucket and binary-search mechanics and its two publicly reported notification types.
3. **Engineering and design best practice.** Marked `Recommended`. An agent may implement without further approval.
4. **Inference.** Marked as such, listed in `open-questions.md` §2. **Never presented as fact or as a founder decision.**

Specifically **not** established by any source: Beli's offline behavior, synchronization model, metadata provider, image caching strategy, infrastructure costs, or complete notification set. Everything this document says about offline behavior, metadata, and infrastructure is recommended early-stage architecture, not observed competitor implementation.
