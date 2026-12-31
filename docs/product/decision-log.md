# Bingd — Decision Log

## Current decisions · 2026-12-30

Use the [authority rule](../README.md#authority). The historical decisions below retain their original dates. This entry reconciles the approved release and the subsequent owner feedback. The implementation references are in [current requirements](PRD.md#current-behavior).

| Decision | Reason and boundary |
| --- | --- |
| One maroon and cream mobile look, different preview and production icons | Keep navigation predictable and make installed lanes recognizable. Retire the appearance picker while preserving old links. |
| Preserve usable category results and rotate featured picks | Missing metadata must not hide all posters. Repeat control applies to the lead placement, not taste ranking. |
| Show only the viewer's own score in Group Picks | Shared interest is not evidence the viewer watched a title. |
| Open an eligible conversation from friend watch alerts | Recent saves and release windows both matter. Recheck visibility at open and fall back safely. |
| Normalize comparable award families and protect existing wins | Genre popularity alone must not change a target. Long formats may justify lower thresholds. |
| Compact review controls, align inbox images and protect streak art | Keep actions usable above the keyboard and preserve legibility. |
| Hold predictive score UI and watch broadcasts | No implied release date. Keep production and staging behavior aligned while respecting safeguards. |
| Future store release | Prepare binary and draft metadata. Stop before review for founder inspection. Retain manual release and Play managed publishing unless separately directed. An earlier one-off approval is not reusable. |

## Historical register

**Version:** v0.6
**Historical updates:** 2026-10-31 (§6, proactive notifications, second tranche); 2026-10-28 (§6, proactive notifications; §10, Trending Now shelf); 2026-09-26 (current-state amendments against `9d9683a`; §15, the stopping point, 2026-09-23)
**Companion documents:** [`PRD.md`](./PRD.md) · [`open-questions.md`](./open-questions.md) · [`change-log-v0.6.md`](./change-log-v0.6.md)

---

## How to read this document

This is the authoritative register of what has been decided, what has not, and on whose authority. If the PRD and this log ever disagree, **this log wins** and the PRD must be corrected.

### Status labels

| Label | Meaning |
|---|---|
| **Decided** | Settled for all stages. Changing it is a product pivot. |
| **Decided for public alpha** | Settled for v1. May legitimately change at a later stage. |
| **Required** | Not a preference. Driven by safety, privacy, platform policy, or law. |
| **Recommended** | Engineering or product best practice. An agent may implement without further approval. |
| **Provisional** | Working answer. Expected to change once real usage data exists. |
| **Open** | Not decided. Must not be silently resolved by an implementation agent. |
| **Deferred** | Deliberately out of scope until a named condition is met. |
| **Hard Gate** | External dependency. Requires a manual founder action and evidence before the gated activity may proceed. |

### Authority labels

| Label | Meaning |
|---|---|
| **Founder** | Explicit founder decision, given directly. |
| **Inferred** | The agent chose this because the founder did not answer. **Flagged for review.** |
| **Best practice** | Resolved by documented engineering or design practice; founder confirmation not required. |
| **Policy** | Imposed by Apple, Google, a provider, or law. Not a preference. |

---

## 1. Inferences requiring founder review

These were **not** explicitly decided by the founder. They are recorded here so they cannot be mistaken for founder decisions. Each should be confirmed or overturned.

| # | Decision | What was inferred | Why it was inferred |
|---|---|---|---|
| ~~INF-1~~ | ~~Letterboxd star ratings auto-map to buckets~~ | **Confirmed by the founder on 2026-08-12.** Now a founder decision — see §4 | — |
| INF-2 | Usernames may be changed once per 30 days; the previous username redirects for 90 days and then **never returns to the available pool** | Question A6 was left blank | Share and invite routes depend on `bingd.app/u/<username>`; reuse is an impersonation vector |
| ~~INF-3~~ | ~~Bucket bands partition the ranking~~ | **Confirmed by the founder on 2026-08-12.** Now a founder decision — see §2 | — |
| ~~INF-4~~ | ~~Five-tab navigation with Rankings and Lists inside Profile~~ | **Revisited during design and changed. Confirmed by the founder on 2026-08-13** — see §12 | — |
| ~~INF-5~~ **SETTLED 2026-09-11** | Activation is defined as "ranked 10 titles" with no time bound for attribution, and "ranked 10 titles within 24 hours" for the activation-rate metric. **Split by the founder on 2026-09-11:** the *metric* keeps both numbers; **invite** activation is now "ranked 5 titles", the completed *Your First Five* | v0.5 used two near-definitions; neither was chosen by the founder. The split is a founder decision, not an inference | One canonical definition is needed for invite and share attribution to be reportable — and the two questions turned out to be different questions once onboarding existed |
| ~~INF-6~~ | ~~The reaction set is `love`, `like`, `laugh`, `wow`, `agree` — five, all positive~~ | **Resolved by the founder on 2026-08-13, and changed.** Six values including a negative one — see §2 | — |

**INF-2 tightened, 2026-08-13.** The original wording said a released name "can never be *instantly* reused," which left the eventual behaviour undefined. The schema makes reuse **permanent**, and a `before delete` trigger extends that to deleted accounts — previously, deleting an account released its username immediately, which reached the impersonation outcome INF-2 exists to prevent by a shorter route than a username change. Permanent reservation is the safe direction and costs nothing at alpha scale, but it is a divergence from the recorded wording rather than an implementation of it, so it stays flagged.

---

## 2. Core product

| Area | Status | Authority | Direction | Revisit when |
|---|---|---|---|---|
| Core mechanic | Decided | Founder | Pairwise "this or that" comparison produces an ordered personal ranking | Never, without a product pivot |
| Rating entry | **Decided (new in v0.6)** | Founder | Three buckets first — **Loved it / It was fine / Not for me** — then pairwise comparison within that bucket | Bucket labels may be reworded after user testing; the three-bucket structure is fixed |
| Bucket display copy | **Decided 2026-08-23 — the rewording the row above anticipated** | Founder | The three buckets now read **I liked it / It was fine / I didn't like it**. **Display copy only.** The stored `taste_bucket` values stay `loved` / `fine` / `not_for_me`, as do the RPC arguments, band ordering, score thresholds, recommendation and Taste Match semantics, and the analytics `bucket` property. One source of truth, `BUCKET_LABEL` in `features/collection/score.ts`; nothing branches on the strings | If the first cohort reads them wrong |
| Bucket semantics | Decided | Founder | Buckets partition the ranking into three ordered bands. A title cannot rank above a title in a higher band. Comparisons therefore only ever run within one band, which is how Beli avoids asking users to compare across reaction levels | If users report the partition feels wrong |
| Media scope | Decided | Founder | Movies and TV seasons. Episodes are never ranked. Whole-series ranking is not the primary TV unit | Never for public alpha |
| TV progress | **Decided 2026-08-24, superseding the 2026-08-13 rule** | Founder | **Ranking a TV season is the completion claim.** The "How was it? — I liked it / It was fine / I didn't like it" that opens the flow already says the reader watched the season, so there is no Completed prerequisite, no Watching/Completed control, and no episode tracking. The season list stays *Ranked / Not ranked yet*. `progress` is left dormant and is **not** written when a season is ranked: its only consumers are a `clear_watch_date` check a ranked title already satisfies through its bucket, and a `season_completed` feed event with no writer — and a second partial record of "watched" is precisely what `deferred-roadmap.md` §19 needs to avoid. The superseded rule ("a season becomes rankable only when marked completed") was unenforced at every layer and depended on a state no user could enter, so this resolves the contradiction on the documents' side rather than by building a gate. Fenced by `ranking-contract.test.mjs` §TV-1 | Closed. Revisit only with repeat-watch history (`deferred-roadmap.md` §19) |
| Ranking output | **Decided 2026-08-15 — reverses the ordinal-only decision** | Founder | A **0–10 score with one decimal**, derived from the title's position inside its bucket band. Bands own non-overlapping ranges: Loved it 10.0–7.0, It was fine 6.9–3.5, Not for me 3.4–0.0. The ordinal stays the stored ground truth and appears as secondary detail on a title page, with its denominator. **Still no 0–100 score, no percentile, and no score aggregated across users** | If users read the number as a rating of the film rather than of their own ordering |
| Ranking separation | Decided | Founder | Separate ordered rankings for Movies and TV Seasons | — |
| Collection model | **Decided (new in v0.6)** | Founder | Two states: **Logged** (watched, optionally bucketed, no position) and **Ranked** (exact position from comparisons). Positions come only from comparisons and are never derived from an imported rating | Never — this protects match-score integrity and the shareable Top 10 |
| Comparison uncertainty | Decided for public alpha | Founder | Skip re-anchors to a different title. After 3 skips on one insertion, place at the midpoint of the remaining range and tell the user it is adjustable | If completion rates suffer |
| Ties | Decided for public alpha | Founder | **No ties.** Two titles never share a position | Would require a tier model; not a v1 change |
| Ranking connectivity | Decided for public alpha | Founder | Pairwise insertion, manual reranking, and recalculation require internet | After alpha, only if offline ranking demand is evidenced |
| Social graph | Decided | Founder | One-way follow. Mutual follow is a state, not a separate connection type | — |
| Feed | Decided | Founder | Chronological structured activity. No algorithmic ranking in v1 | Post-alpha, with volume |
| Feed interaction | **Decided for public alpha (new in v0.6)** | Founder | **Reactions only.** A fixed reaction set on activity items | — |
| Reaction set | **Decided 2026-08-13** | Founder | Six: `love`, `agree`, `disagree`, `funny`, `wow`, `moved`. Stored as meanings, not glyph names, so the symbols stay a copy decision. Supersedes INF-6, which proposed five and no negative | If `disagree` is used to needle rather than to argue |
| Reaction display | **Decided 2026-08-13** | Founder | Distinct glyphs plus at most two names, residual count, press and hold for the full list — the Messenger pattern. **No reaction is ever aggregated onto a profile**, which is what keeps `disagree` banter rather than a scoreboard | — |
| Reaction skin tones | Deferred | Founder | Not in v1. A reactor-level rendering preference, so adding it later is one additive column and no data migration | When the reaction bar is designed, or if asked |
| Comments | **Deferred (reaffirmed in v0.6)** | Founder | Not in v1. Requires moderation tooling, a report-comment flow, and a stated response commitment before it can ship | When moderation capacity exists and reactions prove insufficient |
| Watch tagging | **Decided for public alpha (new in v0.6)** | Founder | Tag Bingd users in a watch. Limited to people you follow or who follow you. Max 10 per watch. Tagging does not modify the tagged user's collection. The tagged user is notified and may remove the tag | — |
| Tagging non-users | Decided for public alpha | Founder | Not supported. Attempting to tag someone not on Bingd offers the invite flow instead | Post-alpha if demand appears |
| Leaderboard | Decided | Founder | Prolific rankers plus match score and overlap count | — |
| AI / LLM | Decided | Founder | Not required for ranking, recommendations, explanations, or sharing in v1 | Only for natural-language query, post-alpha |

---

## 3. Privacy, safety, and moderation

| Area | Status | Authority | Direction | Revisit when |
|---|---|---|---|---|
| Default profile visibility | **Decided (resolves v0.5 Open)** | Founder | **Public by default**, with a Private toggle in Settings | If abuse or discomfort appears in alpha |
| Always-public fields | Decided | Founder | Display name, username, avatar, top titles, rankings, public lists, feed activity | — |
| **Logged collection visibility** | **Decided 2026-08-13**, trailing clause superseded | **Founder** | **The Logged collection and its buckets inherit profile visibility — public on a public profile, approved followers only on a private one.** The collection is part of the profile and follows the same rules. ~~Notes and watch dates stay private on both; the watchlist stays private at every visibility level~~ — **watch dates** stay private on both and that stands; the **watchlist** now inherits profile visibility (2026-08-20) and a **note** can be published by its author as a review (2026-08-23) | If alpha testers treat a bucket as more private than a ranking |
| Always-private fields | Required | Best practice | **Watch dates**, import history, email, account identifiers, capability state. ~~notes, watchlist~~ — both moved; see the two rows below | Never |
| Watchlist visibility | **Decided 2026-08-20** | Founder | The watchlist inherits profile visibility, on the same terms as rankings and the Logged collection. One line of RLS: `watchlist_own` became `watchlist_read using (can_i_view(user_id))`, migration `20260820000200` | — |
| Note and Review visibility | **Decided 2026-08-23; server failsafe added 2026-08-24; client default amended 2026-09-06 (#111), restored 2026-09-25 (#210)** | Founder | **A note is private until its author publishes it as a review.** A published note is a Bingd Review, attributed, beside the author's score, and is still gated by account visibility and by blocks — publishing widens a note as far as the account allows and never further. ~~**New notes default to private** in the client;~~ **Amended 2026-09-06 (#111), current at `9d9683a`:** a reader's first-ever new note opens with *Share as a review* on, and each later new note opens on the reader's last explicit choice for a new note. That choice is stored per account on the device (`note-visibility-pref`) and is not synced. The same rules hold on every note surface since #210; the control names the publishing act (*Share as a review*) rather than its absence, and the Reviews tab's "Write a review" opens ready to publish. A stored note always opens on the visibility it was saved with. **Amended again 2026-11-04 (founder), on `feature/rank-start-option-a`, not yet released:** a first-ever new note opens **private** on every note surface; after that a new note opens on the reader's last explicit *Share as a review* tap (on or off), which is the only thing that writes that memory — opening, saving and finishing a ranking never do, and finishing a ranking publishes nothing. "Write a review" still opens ready to publish. The composer waits for the remembered choice before it opens, so the state on screen is settled before any autosave. Reason: with the log sheet's details above its buckets, an autosaved first note became a public review before the title was ranked. Existing notes keep their stored visibility. **The server agrees since `20260825000200` (NR-1):** a brand-new note arriving with visibility absent or null is written **private**, in both `log_watched` and `save_note`, where both used to read a null as public. That is a safety invariant and not a change of direction — the app still nudges *Write a review* first — and it changes no stored row, because the branch fires only for a note that does not yet exist. An existing Review stays public through an edit that names no visibility, which is the half that is easy to break while fixing the other. PRD §22 | If reviews dry up enough to matter, measured rather than assumed |
| Account discovery | **Decided 2026-08-19** | Founder | **A private account is findable by handle or display name and can be sent a follow request**, disclosing five identity columns and nothing else. `search_users` and `profile_identity` gate on `can_discover_profile`, which reads status and blocks and ignores `visibility`. Private gates content, not existence | — |
| Follow approval | Decided | Founder | Instant follow for public accounts. Private accounts require approval | — |
| Feed on unfollow | **Corrected 2026-08-13** | Best practice | The feed is a live query against the current follow set, so unfollowing removes that person's events **including past ones**. Nothing is deleted; re-following restores them. PRD §14 previously promised the opposite, which was untrue of the fan-out-on-read design and the more surprising behaviour anyway | If the feed moves to fan-out-on-write before mass market |
| Blocking | Required | Best practice | A block removes existing follows in both directions, hides each user from the other's feed, leaderboard, and match surfaces, voids pending invitations between them, prevents tagging, and blocks access to each other's public web pages | — |
| Block/report connectivity | Required | Best practice | Online-only. Hidden locally on tap, submitted when connected. Not placed in the offline outbox | — |
| Reporting | **Required (new in v0.6)** | Policy | Report flow with a defined reason taxonomy, covering profiles, display names, lists, list titles, usernames, tags, and reactions. Triage process and response commitment documented before public release | — |
| **Moderation tooling** | **Required 2026-08-13** | Policy | Reporting had no schema and no operator surface. Now: a `reports` table, reversible account **suspension** through `can_view_profile`, an audited `moderation_actions` log, and two SQL-editor views for triage. **No admin application in v1** — 30–60 users do not justify one, and building it before any triage experience is the expensive way to learn what it should contain. No appeals flow and no automated detection, both acceptable only at alpha scale | Before early traction, or on the first report volume that outgrows an SQL editor |
| Username changes | Decided for public alpha | Inferred (INF-2) | Once per 30 days; 90-day redirect; **released names never return to the available pool, including after account deletion** | — |
| Minimum age | **Required (new in v0.6)** | Policy | 13+. Date-of-birth gate at signup. No accounts below 13 | Only with a deliberate COPPA compliance program |
| Match card second party | Provisional | Best practice | A match card may show another user's handle and avatar only if their profile is public and no block exists. Private users appear anonymized | Before match sharing ships in early traction |
| **Scope of suspension** | **Decided 2026-08-13** | Founder | A suspended account **cannot write and is invisible as a subject** — it disappears from feed, leaderboard, discovery, match, tagging and the public pages. It **retains read access**: the person can still open the app and browse. Suspension therefore means "you can no longer participate", not "you no longer have access", and it is fully reversible. Raised because the code behaved this way without anyone having chosen it | If read access is itself being used to harass, e.g. a suspended user watching a victim's activity |
| Public web indexing | Decided for public alpha | Founder (v0.5) | Public pages are `noindex` during alpha | After privacy, moderation, and GTM evidence |
| **Date of birth: retention and use** | **Decided 2026-08-24** (DOB-1) | Founder | **The exact date of birth is kept, privately, in the model it already has.** `profile_private` stays; the three minimisation options in `open-questions.md` §DOB-1 — discard after the comparison, keep the year only, ask for an age confirmation — are all declined, because year precision loses the boundary case that makes the 13+ gate honest and discarding forecloses the other two purposes. **Retained for three purposes:** 13+ account eligibility; future personalisation of recommendations by age; future aggregate or de-identified analysis of taste by age cohort. **The fence:** no widening of read access — nobody may read another account's date of birth and neither may its owner; raw DOB never leaves the database, not to PostHog, Sentry, feed events or ordinary recommendation payloads; future consumers take **derived** features (current age, age band) rather than the date, because a recommender needs "how old" and never "which day"; no demographic analytics tables; and **no new demographics at all** — not gender, race, ethnicity, religion, politics, sexual orientation, income or precise location. If optional recommendation inputs are ever added, the low-risk candidates are country/region and viewing languages, recorded as a direction and not a plan. **Under-13s may not hold Bingd accounts**, and the check stays exactly-calendar and server-side in `create_profile`. Store declarations are unaffected: Apple, Google Play and the privacy page already assert that Bingd stores a date of birth, and all three stay true. Signup copy widened to match, with the personalisation clause deliberately in the future tense because nothing reads the column but the age gate today | Revisit if a recommender is built, at which point the derived-feature rule is the thing to hold to |

---

## 4. Onboarding, import, and cold start

| Area | Status | Authority | Direction | Revisit when |
|---|---|---|---|---|
| Cold-start path | Decided for public alpha | Founder | Guided starter set (~40 recognizable titles, tap 8–15) plus direct search, plus Letterboxd import | After measuring completion by path |
| ~~Letterboxd import stage~~ | ~~**Decided for public alpha (changed from v0.5)**~~ | Founder | ~~Ships in v1, not early traction~~ — **superseded 2026-08-23**, see the row below | — |
| Letterboxd import stage | **Decided 2026-08-23 — deprioritized** | Founder | **Not a requirement for the friend beta, the initial App Store release, or the initial Play production release.** The specification in PRD §12 is unchanged and still canonical; only the stage moved. Reasoning and revisit trigger in `deferred-roadmap.md` §20 | Public traction, and real exports in hand to tune matching against |
| Import method | Decided | Policy | User-uploaded export files only. **No scraping and no live account connection** — Letterboxd's terms prohibit automated extraction and its API is not granted for this use case | Only with written Letterboxd permission |
| ~~Rating translation~~ | **Superseded 2026-09-21** — see *Letterboxd stars* in §15 | Founder | ~~Stars auto-map to buckets: 4.0+ → Loved it, 2.5–3.5 → It was fine, ≤2.0 → Not for me.~~ **A Letterboxd star is never a bingd bucket, position or score.** It is kept as provenance only, and the server refuses a bucket from any import (`20261018000100`) | — |
| Unrated watched films | Decided | Founder | Import as Logged with no bucket. Bucketed lazily by the user later. **Since 2026-09-21 this is true of every imported film, rated or not** | — |
| ~~Post-import anchor session~~ | **Superseded 2026-09-21** by the Unified Backlog (§15) | Founder | ~~A guided session over ~20 titles from the top of *Loved it*.~~ Imported titles arrive unranked and are ranked in the one Unified Backlog flow (Collection ▸ Unranked ▸ *Start ranking*). There is **no separate "Rank your imports" flow** | — |
| Unranked prompt | Decided for public alpha; **copy and dismissal settled 2026-08-23**; **superseded while `ranking.backlog_enabled` is on (2026-09-21)** — the Watched card reads *You have titles left to rank* with no count, Unranked carries *Start ranking* with the exact count, and the 50-ranked rule is dropped; see `refine-rankings-t5.md` §0 | Founder | A quiet, dismissible card on Collection. **Never a modal, never a progress bar toward 100%.** It is drawn only when *this side of the Movies/TV selector* actually holds unranked titles, and goes quiet at ~50 ranked titles. Copy now names its own reason — *"You have unranked titles" / "Rank them to complete your Collection and improve your recommendations." / "Rank now"* — replacing a line that advertised the app rather than describing the reader. Dismissal is an **X**, stored locally per account. **One re-eligibility rule: it returns only when fourteen days have passed *and* the reader has ranked something since.** Dismissing hides the card only; the Unranked tab stands while anything is unranked | — |
| Collection category memory | **Decided 2026-08-23** | Founder | Collection reopens on whichever of Movies / TV seasons the reader last chose, remembered locally per account. Movies stays the first-ever default. **Local preference only** — no backend table, no account preference, no migration. Scoped to Collection; For You keeps its own selector because it recommends *shows* where Collection lists *seasons* | If a shared preference across surfaces is ever wanted deliberately |
| Import list handling | **Decided (new in v0.6)**; **narrowed 2026-09-23** | Founder | **All lists import regardless of the list limit.** Nothing is ever deleted or hidden because of a limit. *Scope, as read at the stopping point:* "the list limit" is the in-app (tier) list limit, and imported lists are still exempt from it. The deferred Letterboxd Lists import (T6c) adds a separate **per-import ceiling of 100**, governed by the founder's 2026-09-23 decision in §15: above 100, the first 100 are imported deterministically and the skipped count is reported. This row and that decision should be confirmed together (see `open-questions.md`) | At T6c build |
| Import provenance | Recommended | Best practice | Record whether each list was imported or created in-app, so limit-ceiling metrics only count in-app creation | — |
| Import limits | Recommended | Best practice | Cap at 5,000 titles and 25 MB. Background processing with progress. Source files deleted after processing | After observing real export sizes |
| Rewatches | Provisional for import; **the product model is Decided 2026-08-23** | Founder | Import still takes the most recent watch date and ignores rewatch flags. Separately, the app's own repeat-watch semantics are now settled in principle: **"I watched this again" and "I want to change where this ranks" are different acts and neither implies the other.** A title keeps exactly one current ranking and one derived score; viewings become append-only watch events. Canonical design, migration and rollback in `deferred-roadmap.md` §19 — ~~designed, not built~~ **SHIPPED 2026-09-23 as Watch History** (#196; design `watch-history-and-ranking-calibration.md`, which resolved §19's open decisions). The Letterboxd diary's rows and Rewatch flag now become watch events (T1, R3) | — |

---

## 5. Invitations, sharing, and growth

| Area | Status | Authority | Direction | Revisit when |
|---|---|---|---|---|
| Invitation flow | Decided for public alpha | Founder | Dedicated Invite Friends action. Entry points: onboarding completion, People, Profile, Settings, and the tagging flow when a person is not on Bingd | — |
| Invitation token model | **Decided (resolves v0.5 ambiguity)** | Founder | **One reusable personal link per user** (`bingd.app/i/<token>`) plus a matching short code. Revocable and regenerable. No expiry by default | If abuse rates require per-recipient tokens |
| Invitation acceptance | **Superseded 2026-09-08 — see the row below** | Founder | Explicit tap after the recipient has an account. Creates a ~~**one-way follow from recipient to inviter**. If the inviter is private, it creates a follow *request*. The inviter is then prompted to follow back — never automatically.~~ Recipient identity is not revealed to the inviter before acceptance. An active block in either direction voids the invitation | — |
| Invitation acceptance is bilateral | **Decided 2026-09-08 (supersedes the row above)** | Founder | A redeemed **personal** invite creates **both** follow edges, both `approved`, whatever either account's visibility says, and upgrades a pending edge in either direction. Minting a personal link and handing it to a named person is that approval, given in advance. The inviter is told at most once and has nothing to follow back. A future **referral** token keeps the one-way rule | If a leaked link ever proves to be a real abuse vector, per-recipient tokens |
| Contact upload | Decided | Founder | Never. No address-book permission at any stage | — |
| Destination SDKs | Deferred | Founder | Native share sheet only. No Instagram, TikTok, or Snapchat SDKs | Only when measured usage justifies ongoing SDK, policy, and QA cost |
| Deferred deep linking | Deferred | Founder | Not an MVP dependency. Post-install fallback is reopening the link or entering the short code | Only if measured install-to-resume drop-off justifies a vendor |
| Invite rewards | **Decided for public alpha (new in v0.6)** | Founder | **No rewards in v1.** Track total invites and attributed activations only | Rewards may be granted retroactively later |
| Growth provenance | **Required (new in v0.6)** | Best practice | Record `invited_by` and `founding_member` on every account from day one. Cheap now, impossible to reconstruct later | Never remove |
| Token authority | Required | Best practice | Share and invite tokens are routing and attribution identifiers, never authorization. Every request re-checks current object visibility | Never |
| Link-accessible visibility | **Clarified in v0.6** | Best practice | *Link-accessible* is a named visibility level meaning "anyone holding the link may view." The server still authorizes every request against that level; the token does not bypass a check, it identifies an object whose visibility permits it | — |
| Standard sharing tier | Decided | Founder | Standard sharing and direct invitations are permanently **Free** and appear as an explicit row in the tier matrix | Never |
| Priority share artifact | Decided for public alpha | Founder | **Top 10.** Polished card, web page, and Open Graph preview. Other artifacts functional but basic | After share conversion data |
| Share completion claims | Required | Best practice | Share-sheet open and return are never recorded as a completed post | Never |

---

## 6. Notifications

| Area | Status | Authority | Direction | Revisit when |
|---|---|---|---|---|
| System scope | **Decided for public alpha (new in v0.6)** | Founder | Full notification system built in v1: events, in-app inbox, per-category preferences, and a delivery abstraction | — |
| Push in v1 | **Decided for public alpha (new in v0.6)** | Founder | `expo-notifications` installed and Apple/Google push credentials configured in the **first** development build, but push **delivery is flagged off at launch**. Enabling it later must not require a new native build or store submission | Enable when the founder chooses |
| v1 notification events | Decided for public alpha | Founder | Joined-from-your-invite; new follower; follow request received; follow request approved; tagged in a watch; reaction on your activity; sync needs attention (inbox only, never push) | — |
| Excluded from v1 | Decided for public alpha. **Narrowed 2026-10-28**, see the next row | Founder | Friend-activity push ("someone you follow ranked something"). Strongest candidate for early traction, deliberately held back. **The generic form stays excluded.** Only activity on a title the reader has saved to their Watchlist is approved | Early traction |
| Proactive notifications v1 | **Decided 2026-10-28** | Founder | Supersedes the conflicting rows above and below, and the "real release notifications" entry in §15's deferred list. **A.** Watchlist-relevant friend activity is approved (`watchlist_social`): mutual friends watched or ranked a title on the reader's Watchlist, aggregated per title over a fixed 7-day window, push-eligible at the second distinct friend. "Your friend ranked something" remains excluded. **B.** Theatrical release notifications are approved for watchlisted films, US wide theatrical, at T-7, under the existing freshness and date-quality guards, with no day-of follow-up. **C.** General Watchlist resurfacing is approved as a proactive engagement push (push only, at most once in 7 days). **D.** Streaming-availability notifications stay deferred. **E.** Season-premiere delivery stays deferred for v1 (the shadow keeps running). **F.** No personalised or ML send-time optimisation: a fixed local evening window, 17:00–20:00. **G.** Proactive pushes share cross-type limits: 1 per local day, 2 per rolling 7 days, the same type not within ~72h, the same title not within 7 days; reactive notifications consume none of it. Priority theatrical > social > resurfacing. One new settings category, **Watching › Watchlist & discovery**, default on. A founder-operable kill switch (`proactive.push_enabled`) that stops proactive delivery only, a generation switch (`proactive.generation_enabled`) that stops proactive creation, and an operator-only resurfacing switch (`proactive.resurface_enabled`, founder 2026-10-28, so social and theatrical can be observed before a synchronized resurfacing wave); **all three ship off**, so applying the migrations shows nobody anything new. A selected proactive push is sent tonight or not at all: one claimed after its evening window or `expires_at` is dropped, never sent late. The `goal_completed` push fix is reactive and activates with the `push-sender` deploy, independent of these switches. New proactive kinds are pushed **per device**, only to tokens registered by a build that can route them | [`proactive-notifications.md`](./proactive-notifications.md); migrations `20261028000100`, `20261028000200` |
| Proactive notifications v1, second tranche | **Decided 2026-10-31** | Founder; final design by an independent Codex decision pass | Reopens the freeze for this bounded tranche only. Supersedes the 2026-10-28 row above where they conflict, and the 2026-08-20 Reactions default. **Defaults:** Follows, Follow accepted, Comments, Watched with, Recommendations, Friend joined via invite, bingd Awards and Watchlist & discovery on; **Reactions off** for every account with no explicit choice, existing and new (inbox and push, one gate). Explicit choices are never overwritten and nothing is backfilled. Awards needed no change (on since `20260828000100`). **Watchlist social stays "watched":** friends who watched or ranked a title you saved. "Also want to watch" (co-intent) is **not built**: it cannot describe the watch signal truthfully, and its volume and interruption value do not justify it. **Season premiere (`season_premiere`) is built and switched off** (`proactive.season_enabled`, seeded false): a released normal season, to a reader who saved the series or that season, or watched the immediately preceding season; once per reader per season release. A TMDB season date has no region and is not evidence of availability, so nothing is created without an operator-written US availability verification (`proactive_season_availability`). **It stays off for the initial production rollout** until an independent review, a reliability review of the season shadow, and market evidence support it. **Resurfacing** stays logically on under Watchlist & discovery; its operator switch stays off for the initial rollout. **Internal social affinity:** a deterministic, decayed, never-exposed score (`_proactive_affinity`) decides which competing social cluster wins the evening and which two friends a social row or push names. It raises no cap, suppresses no inbox row, and turns no interaction into a push. **Priority** season > theatrical > social > resurfacing; a season and its series share the 7-day title cooldown. **Client:** `proactive.min_client_version` 2. **Operators:** a bulk change to Watchlist & discovery is one reader per transaction | [`proactive-notifications.md`](./proactive-notifications.md) §Q, §R; migration `20261031000100` |
| Scheduled nudge | **Decided (new in v0.6)**. **Superseded for v1 by watchlist resurfacing (2026-10-28)**: one deterministic Watchlist pick at most once a week, in the 17:00–20:00 evening window, only when the shared proactive budget allows | Founder | Twice weekly maximum — Friday ~18:30 and Sunday ~16:30 local. **Conditional on having real content to report; sends nothing when there is nothing to say.** Ships only when push delivery is enabled | Times and days are Provisional |
| Nudge timing evidence | Provisional | Best practice | The 7–10 PM peak-viewing window is evidenced (Nielsen). The choice of Friday and Sunday specifically is **inference, not data** | After observing open rates by slot |
| Permission prompt | Recommended | Best practice | Never on first launch. Request after the first successful invite or first follow | — |
| Preference controls | Decided | Founder | Notifications sub-page under Settings with per-category toggles and a master **Turn all off**. Must reflect OS-level permission state honestly and link to system settings when denied. **2026-10-28:** the OS permission state, a request where the OS still allows one, and an Open Settings path are built. The founder's limit is **5–10 visible controls**: the screen now draws one switch per category (9) and no section masters (they stored nothing and governed nothing a child does not), plus at most one permission button, so 10 at most. The global **Turn all off** is **not** built: it would be the eleventh. Recorded as a follow-up in `proactive-notifications.md` §C | Next settings regroup |

---

## 7. Recommendations

| Area | Status | Authority | Direction | Revisit when |
|---|---|---|---|---|
| Engine approach | Decided | Founder | Human-derived hybrid: compatible users, followed users, content similarity, fresh catalog, curated cold start. No LLM | — |
| Quality guardrails | Required | Founder | All nine guardrails apply to Free, Early Access, and future Pro alike: eligibility, impression history, popularity balance, candidate-source diversity, slate diversity, exploration, explanation integrity, feedback learning, graceful degradation | Never weakened |
| Bucket signal | **Decided (new in v0.6)** | Best practice | Buckets feed the engine directly. A user who imports and ranks nothing still receives personalized recommendations from bucket signal alone | — |
| Explanation integrity | Required | Founder | Every reason is reproducible from stored signals. Fabricated social proof, similarity, availability, or confidence is a test failure | Never |
| Cached/degraded labeling | Required | Founder | Cached or cold-start results are labeled as such and never imply live personalization | Never |
| Tuning values | Provisional | Founder | Cooldowns, franchise and genre caps, popularity caps, source-family minimums, exploration share — all versioned and tunable | Continuously, from real data |
| Match calculation | Decided for public alpha | Best practice | Computed on **pairwise-ranked overlap only**, displayed with a shared count for confidence | — |
| Bucket-based match | Provisional | Best practice | Bucket agreement across Logged-only overlap is a candidate secondary signal. **Not in the v1 headline number** | Test post-alpha |
| Match math | Recommended | Best practice | Rank correlation or pairwise agreement, transformed to 0–100. Exact method is an architecture-stage decision | — |

---

## 8. Capabilities, Early Access, and monetization

| Area | Status | Authority | Direction | Revisit when |
|---|---|---|---|---|
| Business intent | **Decided (clarified in v0.6)** | Founder | Bingd is intended to become a subscription product. Public alpha is free to build the user base | — |
| Public alpha billing | Decided for public alpha | Founder | **No billing of any kind.** No RevenueCat, no store products, no purchase, restore, renewal, price display, or manage-plan UI | Paid beta only, after explicit approval |
| "Pro" status display | **Decided (new in v0.6)** | Founder | **Nobody is shown as Pro in v1.** No Pro badge, no plan row, no "you are on the free plan" language. A feature is either available or shows a non-paid *Coming soon* note | Paid beta |
| Capability architecture | Decided for public alpha | Founder | Named capabilities resolved centrally, enforced on the backend. Access sources implemented in v1: `base_free`, `alpha_early_access` | — |
| **`alpha_early_access` confers nothing in v1** | **Clarified 2026-08-13** | Engineering | The tier matrix is identical down the Free and Early Access columns, so the capability is a resolver path with a live grant and nothing behind it — deliberately, so that granting something real later exercises code already proven in production. Stated because two things assumed otherwise: AC 26.11.2 tests the mechanism rather than any user-visible difference, and §28's "Early Access engagement vs. control" metric had no treatment to measure and has been removed. **Not fixed by granting a real benefit** — a two-tier cohort of 30–60 testers splits the sample and contaminates the gate-hit data the paid-beta decision rests on | Paid beta, or a deliberate time-boxed test |
| Upgrade surface | **Decided (new in v0.6)** | Founder | One shared gate component and one upgrade-prompt surface. In v1 it renders *Coming soon*; in paid beta the same call site renders a real paywall. Feature screens never change | — |
| Custom lists in v1 | **Decided (resolves v0.5 contradiction)**; **superseded 2026-09-19** (`lists-prd.md` §P.1) | Founder | ~~Lists ship in v1 with the three-list limit enforced for everyone.~~ Native Lists v1 shipped (2026-09-23) with **no user-visible limit**: the hypothetical three-list limit is measured (`would_have_exceeded_3_lists`) and never shown; a 100 in-app ceiling exists as abuse protection. `unlimited_custom_lists` is defined but **not granted** | Grant only for a deliberate, time-boxed test |
| Over-limit rule | **Required (new in v0.6, universal)** | Founder | When a capability is absent or lost, **existing data is never deleted or hidden.** It becomes read-only and no new items may be created until the capability is granted. This rule governs every current and future limit | Never |
| Early Access grants | Required | Best practice | Every Early Access grant carries an expiry timestamp so it cannot silently become permanent. Grants are environment-scoped, auditable, and revocable | — |
| Founding members | Decided | Founder | `founding_member` recorded on all accounts created before paid beta. What it eventually confers is deliberately undecided | At paid beta |
| Future packaging | Provisional | Founder | One future Pro bundle. Monthly and annual grant the same capabilities | Paid beta |
| Pricing | Open / Provisional | Founder | $4.99/month and $39.99/year US placeholders | Paid beta, after intent testing |
| Free trial | Provisional | Founder | None initially | Test later |
| Lifetime access | Deferred | Founder | Open only after paid-beta churn, refund, infrastructure, licensing, and support-cost data exist. **Never promised to alpha testers** | Post paid beta |
| Advertising | Provisional | Founder | None. Would trigger a separate commercial metadata review | — |
| Web checkout | Deferred | Policy | No Stripe or card form inside the mobile app for digital features | Post-launch, separate review |

---

## 9. Offline behavior

| Area | Status | Authority | Direction | Revisit when |
|---|---|---|---|---|
| Overall posture | Recommended | Founder | Offline-resilient and read-heavy. **Not** offline-first | If evidence justifies the conflict cost |
| Readable offline | Decided for public alpha | Founder | Own rankings, Logged collection, watchlist, lists, basic profile, recent feed and recommendation snapshots, cached title details | — |
| Queueable offline | Decided for public alpha | Founder | Watched state, watchlist membership, list membership, note drafts | — |
| Online-only | Decided for public alpha | Founder | All ranking mutations, bucket assignment that triggers comparison, global search, follow/unfollow, block/report, invite token creation, acceptance, import, account deletion, live match and recommendation calculation | — |
| Ranking in the outbox | Decided for public alpha | Founder | **Explicitly excluded.** No ranking insert or move is ever queued | Post-alpha only with evidence |
| **Queueable is a row-state property, not a function property** | **Required 2026-08-13** | Engineering | An allowlist of function names could not express this, and two allowlisted functions defeated the rule above. `set_bucket` on a ranked title requires a band move and renumber; `unlog` on a ranked title deletes a position and closes the gap. Both are ranking mutations, both were queueable, and both now refuse a ranked title so the client routes to the online-only path. **A function is queueable only if it is queueable for every state its target row can be in** | Never — the rule generalizes to every RPC added later |
| Conflict model | Recommended | Best practice | Idempotent operations keyed by `operation_id`; latest valid operation wins for membership-style writes; local drafts are never silently overwritten; server is authoritative for entitlements, privacy, and moderation | — |
| **Note conflict mechanism** | **Required 2026-08-13** | Engineering | "Local drafts are never silently overwritten" had no mechanism behind it: nothing in a `save_note` call said which version the edit was based on, and `user_media.updated_at` was never advanced after insert, so the server had nothing to compare. A trigger now maintains it and outbox replays carry the base version. Without both halves the rule above was aspirational | — |
| Full replication | Deferred | Founder | No broad social or catalog replication in v1 | — |

---

## 10. Media data and licensing

| Area | Status | Authority | Direction | Revisit when |
|---|---|---|---|---|
| Provider | Provisional | Founder | TMDB, behind a Bingd-owned adapter and normalized schema | If licensing or economics fail |
| Credential custody | Required | Best practice | No provider token ever ships inside the mobile app | Never |
| Access pattern | Recommended | Best practice | Live-plus-cache through the backend. Never a per-screen provider call; never a full catalog mirror | — |
| Commercial rights | **Required (was Hard Gate)** | Policy | **Gate change approved by the founder, 2026-08-13.** Not a gate. Connect on a free developer key now; buy the commercial plan — a self-serve purchase, reported at $149/month under $1M revenue — before the first payment lands. Attribution wording is published and built in from the first screens. The reasoning is below, and it is **not** a claim that Bingd is non-commercial | Buy the plan before charging |
| Six-month cache limit | **Decided 2026-08-13** | Engineering | TMDB restricts retaining TMDB-derived data beyond six months. Resolved by complying: Bingd's own collection data persists without limit; TMDB metadata refreshes on a rolling basis inside six months, **including `media_items`, which had no expiry until 2026-08-13**. The window is a runtime config value, not a constant | Only if TMDB's terms change |
| Free alpha status | Required | Policy | A free alpha for a product with declared subscription intent is **not assumed to be noncommercial.** The position below does not depend on it being so | — |
| Image rights | Required | Policy | CDN sizes plus device cache. **No rehosting on Bingd infrastructure**, which means v1 Open Graph link previews are typographic and carry no artwork — a server-rendered preview image is served from Bingd's own infrastructure, and that is rehosting. On-device share cards stay poster-forward: the compositing happens on the user's phone and the user shares the result | When the commercial plan is active and the question has a definite answer |
| Alpha catalogue | **Decided 2026-08-13** | Engineering | The catalogue for private testing is **seeded from Wikidata**, not fetched from TMDB: ~380 films, ~190 series, ~1,400 seasons, CC0, shipped as a generated migration. Chosen because nothing could enter `media_items` at all while the adapter was unwritten, and because a CC0 catalogue carries no attribution obligation, no retention window and no licence question to settle first. Every film and series keeps its `tmdb_id` and every row keeps its Wikidata id, so the adapter later enriches these rows in place rather than starting again; seasons have no TMDB id to keep, because Wikidata publishes none, and match through their parent series and number | When the adapter ships, or the catalogue's coverage stops being enough to test with |
| Trending Now shelf | **Decided 2026-10-28** | Founder | One mixed shelf of 12 from TMDB's **daily** movie and series trending lists, read from `provider_list_cache`. **Who:** the top 6 usable films and top 6 usable series by daily trend rank ("usable" = has a `media_items` row); if one kind has fewer than 6, the other backfills in its own trend order. **Order:** film #1, series #1, film #2, series #2, …, counted by position among usable titles, with backfilled titles following in trend order. TMDB `popularity` plays **no part** in who is shown or in what order. Replaces the 2026-08-16 rule, which sorted all forty rows by `popularity` and so showed the same long-running blockbusters for weeks. Considered and rejected the same day: TMDB's combined `trending/all/day` list, alone or weighted against the per-kind lists. Simulation showed it tracked an outside benchmark no better, and the combined list leans heavily towards films; the limit is TMDB's signal, not the formula. `mixTrending` takes a size argument, but sizes other than 12 are accepted, untested debt | If the shelf size changes, a non-TMDB trend source is adopted, or internal momentum has the volume to be a signal |

### Why the TMDB gate was closed — Required reading before reopening it

The earlier version of the row above justified closing the gate by asserting that "Bingd is non-commercial while it charges nobody." That contradicted the Free alpha status row two lines below it, and the kickoff brief had named that exact assumption as one not to make. Both statements sat in this document at the same time, and the decision log is the tie-breaker for everything else — so it was the one place a contradiction could not be left.

The gate is closed, and the founder has approved it, but on different grounds:

1. **The downside is bounded and cheap.** If TMDB takes the view that a free alpha with declared subscription intent needs a commercial plan, the remedy is a self-serve purchase at a published price. No negotiation, no correspondence, no waiting.
2. **A Hard Gate is for things with unbounded latency.** HG-2 through HG-6 all involve someone else's timeline. This one does not, and treating it as a gate would have blocked design work for weeks against a risk resolvable in an afternoon with a credit card.
3. **The obligations that actually matter are met regardless of classification** — attribution in the first screens, retention under six months, no artwork rehosted, no credential in the client. These are required on a free key and on a commercial plan alike, so none of them is deferred pending an answer.

What this is *not*: a determination that Bingd is non-commercial. Nothing in this document should be cited for that, and an agent finding an apparently favourable classification claim elsewhere should treat this row as the authority.

**Revisit immediately if** TMDB contacts Bingd about the account, the terms change, or anything is charged to a user — the last being the trigger for the purchase rather than for a reassessment.

---

## 11. Platform, brand, and legal gates

| Area | Status | Authority | Direction | Revisit when |
|---|---|---|---|---|
| Bundle identifiers | **Decided (new in v0.6)** | Founder | `app.bingd` (production), `app.bingd.dev`, `app.bingd.preview`. Reverse-DNS of the owned domain. Effectively permanent after store submission | Never after submission |
| Domain | Decided | Founder | `bingd.app`, registered, DNS on Cloudflare. `.app` is HSTS-preloaded, so HTTPS is mandatory from the first deploy | — |
| Authentication | **Required (strengthened in v0.6)** | Policy | Email one-time code, Sign in with Apple, and Google. **Sign in with Apple is required on iOS**, not optional, because Google sign-in is offered | Never while Google login exists on iOS |
| Passwords | **Decided 2026-08-26, after a same-day amendment and its reversal** | Founder | **Ordinary users have no password in v1** — not created, set, changed or reset — and the email method is one six-digit code serving a new address and a returning one alike (`shouldCreateUser: true`, `verifyOtp({ type: 'email' })`), so nobody declares "sign up" or "sign in" before typing an address. An amendment earlier the same day made email-and-password the default on the reasoning that a password sends no mail; it is **reverted**. What is retained is Supabase's password *capability*, behind a deliberately quiet *More sign-in options → Sign in with password*, for **one** provisioned App Store / Play review account — a reviewer has no mailbox to receive a code in, so an OTP-only app cannot be reviewed. That screen cannot create an account and gives one generic refusal for every failure. Runbook: `../release/store-review-access.md`; contract: `../architecture/auth.md` §8 | If a real user population ever asks for a password, which would mean building a reset flow first |
| **Credential linking** | **Required 2026-08-13** | Best practice | Two credentials link **only on a provider-asserted verified email**, or explicitly from an authenticated session. An unverified match is refused, naming the method the account already has. AC 26.1.3 previously read "signing in again by any method reaches the same account," which is an account-takeover vector if taken literally: anyone can create an account at a third-party provider claiming a victim's address. Apple private-relay accounts can never match by address, so the Settings link flow is their only path to a second method. Full rules in [`../architecture/auth.md`](../architecture/auth.md) | Never — this is the security-relevant half of the identity model |
| Apple Developer Program | Satisfied | Founder | Account exists | — |
| Google Play production access | **In progress** | Founder | Applied 2026-08-11 via the existing `com.fourward.app` closed test. Review typically ≤7 days. Production access is account-level, so **Bingd will not repeat the 12-tester/14-day gate** once granted | If the application is rejected |
| Android developer verification | **Hard Gate** | Policy | Deadline 2026-09-30. Affects the existing account and app. Founder has deferred it | Must complete before the deadline |
| Brand and trademark clearance | **Hard Gate (new in v0.6)** | Policy | Domain secured. Still required before public launch: App Store and Play name availability, and a knockout trademark search. "bingd" is adjacent to *binge* and *Bing* | Before public launch |
| Brand asset production | **Required (new in v0.6)** | Best practice | Current SVGs use live text with a remote Google Fonts `@import` and will not render reliably in an app bundle, share card, or Open Graph image. Type must be outlined and the import removed. A square icon-safe mark does not yet exist | Before any store submission |
| Legal pack | **Hard Gate (new in v0.6)** | Policy | Privacy policy, terms of use, support contact, minimum-age statement, store age ratings, and a documented data-subject request path | Before public launch |
| UGC obligations | **Required (new in v0.6)** | Policy | Bingd carries user-generated content (usernames, display names, list titles, tags). Platform requirements include content filtering, reporting, blocking, and published contact information | Before public launch |

---

## 12. Design direction

Derived from the brand system in PRD §5 at founder instruction, not separately directed. All are **Recommended** unless noted.

| Area | Direction | Rationale |
|---|---|---|
| Density | Airy on onboarding, comparison, reveal, and share surfaces. Efficient on Rankings and Search | "Poster artwork carries most visual color; the interface frames it" |
| Emphasis | Poster-dominant for content surfaces; typographic (DM Serif Display) for reveals, milestones, and share cards | The two-typeface split in §5 |
| Tone | Restrained by default. Playful only where Antique Amber appears — awards, milestones, reveals | The two-voice system |
| Data display | Minimal in v1. One modest stats block on Profile. Rich insight is a later capability | Free tier is "basic taste statistics" |
| Theme | **Amended 2026-08-15.** Light only in v1, on a Paper `#FBF8F4` base with Parchment `#F5EBDD` demoted to the warm accent surface above it. Tokens structured so Midnight dark mode is purely additive later | Parchment is chromatic and left artwork no headroom once the design went poster-heavy, `../design/design-system.md` §1 |
| Corner radius | 12px cards, 8px inputs, full-round for avatars only. No pill buttons | Serif type and pill shapes conflict |
| Motion | Minimal, with one exception: the ranking reveal earns real animation | "Every surface should earn its place" |
| Navigation | **Decided 2026-08-13.** Five tabs: Feed, Collection, center **+** to log, Recommendations, Profile. No Search tab — the **+** and title search are the same action | Reference evidence, `../design/screens.md` §2 |
| Lists IA | **Decided 2026-09-19. Founder. Entry amended 2026-09-21** (`lists-prd.md` §R.1): Lists is the third mode of Collection's **Movies / TV / Lists** selector, and the `My lists ›` link is gone. The ownership split below still holds. **Collection owns list management; Profile owns public display.** The entry is a `My lists ›` text + chevron action on the trailing half of the existing Movies/TV title row — **not** a fourth Collection segment, a new control row, a sixth tab, or an icon-only entry, and outside the medium axis. The Profile carries a **read-only shelf of public lists only**, on the owner's profile as well as anyone else's, with `Manage ›` to the same screen. Order stays Top Ranked → Watchlist → **Lists** → Recent activity. `Title ⋯ → Add to list…` is unchanged; there is **no Collection row long-press, no Collection row overflow and no fourth `TitleActions` button**. Discoverability is measured by `my_lists_opened.entry`, instrumented in L2 — the only evidence that would justify reconsidering a segment | `ProfileWatchlist.tsx` already states the rule ("Collection is where the full list is, for the account that owns it") and profile shelves carry no editing controls; PRD §7 and `app/(tabs)/_layout.tsx` already placed Lists in Collection. A Lists *segment* would sit under a `Movies ▾` title it had to ignore. Competitive review of 2026-09-19: every product that puts lists on the profile has no separate library tab; Spotify, the one product sharing bingd's split, manages in Library and displays on the profile. Full reasoning in [`lists-prd.md`](./lists-prd.md) §Q |
| Reference discipline | Apple TV, Apple Wallet, and Open inform **design language**. Spotify, Cash App, Strava, and Beli inform **flows only** | Founder instruction |
| Comparison context | **Decided 2026-08-13.** A comparison card never shows the opponent's current rank or score | A number is an anchor that invites agreement instead of a real judgment |
| Amber and Sage | **Decided 2026-08-13.** Fill colors only, never text. Both measure below 2.2:1 on Parchment and fail WCAG at every size | Measured, `../design/design-system.md` §1 |
| Artwork on a light ground | **Amended 2026-08-15.** Posters stay printed objects — hairline border, soft shadow, real margins. They are no longer the *only* color on a content surface: the score badge is chromatic by design, and the title page carries one full-bleed hero. Both are named exceptions, and nothing else joins them without a decision here | The score badge has to be readable at a glance, and a title page with no hero was the weakest screen in the app, `../design/design-system.md` §1 |
| Score badge color | **Decided 2026-08-15.** A filled circle in the title's bucket color with the number in the certified ink for that fill, not Beli's outline circle | An outline in Sage or Stone fails WCAG on a light ground at every size; the certified fill pairs in `../design/design-system.md` §3 all pass |

---

## 13. Engineering and workflow

| Area | Status | Authority | Direction |
|---|---|---|---|
| Stack | Recommended | Founder | Expo, React Native, TypeScript, EAS, Supabase, GitHub |
| Development app | Recommended | Founder | Expo development build with `expo-dev-client`. Expo Go is not the primary test environment |
| Environments | Recommended | Founder | `bingd-nonprod` and `bingd-production` Supabase projects. Development, preview, and production builds visibly distinct |
| Branching | Recommended | Founder | One coherent change, one branch, one pull request. A release may contain many merged PRs |
| Independent review | Required | Founder | A fresh agent reviews sensitive surfaces before merge: auth, RLS, payments, sharing, invitations, offline sync, migrations, moderation. The implementing agent requests it. A reviewer reports and does not patch |
| Reviewer selection | Decided 2026-08-13 | Founder | Latest Fable for foundational or architectural review; latest Codex for feature-specific or contained review |
| Agent merge authority | Decided 2026-08-13 | Founder | Agents may merge documentation and non-sensitive code, and sensitive changes once independently reviewed — in all cases only after asking the founder. Supersedes the blanket no-autonomous-merge rule |
| Agent authority — hard limits | Required | Founder | No agent may deploy, run a production migration, delete production data, configure payment products, or access production secrets. No approval path exists |
| Crash monitoring | Recommended | Founder | Sentry with release tagging and source maps |
| Analytics | Recommended | Best practice | First-party event schema. Provider selection is an architecture-stage decision; PostHog is the working recommendation |

---

## 14. Deferred

Not in v1, by explicit decision. Each names its unblocking condition.

| Item | Unblocked by |
|---|---|
| Comments, DMs, discussion boards, long-form reviews | Moderation tooling and evidence that reactions are insufficient |
| Friend-activity push notifications | Early traction, once feed volume justifies it |
| Destination-specific social SDKs | Measured per-destination usage |
| Deferred-deep-link or attribution vendor | Measured install-to-resume drop-off |
| Contact-book and social-network import | Not planned |
| Full offline-first sync; offline ranking replay | Evidence that offline ranking matters more than its conflict cost |
| Full catalog mirror or image rehosting | A licence that specifically permits it |
| LLM recommendations or explanations | Post-alpha, for natural-language query only |
| Algorithmic feed ranking | Feed volume |
| Collaborative lists, episode ratings, whole-series ranking | Not planned for alpha |
| Lifetime access, multiple tiers, family plans, gifting, web checkout | Post paid beta |
| Dark mode | Post-alpha |
| Bonus-comparison ranking of imported titles as a by-product of normal use | Post-v1 optimization |

---

## 15. The stopping point, 2026-09-23

What shipped in the stopping-point release (#196 Watch History + native Lists, #203 Unified
Backlog + Refine, #192 Android public distribution, #200 larger Letterboxd archives), and the
decisions it rests on. **Every row records a decision already made.** None is new scope.
Production: 168 migrations, head `20261019000100`, and the client in the OTA from `a17880d`.

| Area | Status | Authority | Direction | Source |
|---|---|---|---|---|
| Rewatch vs rerank | **Decided** | Founder | *Log another watch* appends a `watch_events` row (a rewatch). *Update your rating* is a **correction**: it writes no watch, no feed event and no streak week, and it keeps `rankings.created_at`. Neither implies the other | `20261001000100`, `20261005000100`; `correction-is-not-a-ranking.test.mjs` |
| Per-watch semantics | **Decided 2026-09-21** | Founder | Each watch has its own date and private watched-with. A private per-watch note column exists, but since #210 (2026-09-25) every note composer writes the one title-level note instead. Each watch's feed post keeps the score held **at** that watch. A pure correction moves the **most recently logged** watch's post only; earlier watches freeze. The review stays title-level. There are no per-watch ratings | `20261014000100`–`20261016000100`; `behavioural-contract.md` §1.2–1.3 |
| Exact ordinal is canonical | **Decided** | Founder | `rankings.position` is the single current truth. The score is derived from it. History is never averaged or replayed into it; the placement ledger records moves and never decides them | `architecture/ranking.md`; `watch-history-and-ranking-calibration.md` §E |
| Approximate placement | **Decided** | Founder | A title is placed approximately **only** when repeated **Can't decide** or exhausted eligible opponents leave a range. It lands at the uncertainty-safe midpoint, marked `adjustable` in the ledger (Refine's `fragile` boost). No comparison, tie or winner is invented. The reveal does not apologise for it (2026-08-30) | `20260901000100`, `_rank_finalize`; `RankingSheet.tsx` |
| No age-based staleness | **Decided 2026-09-21** | Founder | How long ago a title was placed is not evidence it is misplaced. Refine has no age term and no `placed_long_ago`. Its signals are **evidence gaps**, **newer contradicting answers**, and titles an **explicit rerank** carried past | `20261019000100`; `refine-rankings-t5.md` §2 |
| Unified Backlog | **Decided 2026-09-21** | Founder | One ranking session for everything seen and unranked (imports included). It supersedes the standalone "Rank your imports" / T6 queue. Backlog placements never post one by one, and a soft checkpoint comes every 10. **Amended 2026-09-24/25 (#208, #209):** Done shows a summary of what the sitting completed, and the sitting posts **one** grouped `ranking_batch` activity when it ends, naming the last title completed. Refine never creates one | `refine-rankings-t5.md` §0 |
| Comparison controls | **Decided 2026-09-22** | Founder | **Can't decide** declines this comparison and keeps placing the title. **Skip title (left)** on a comparison (**Skip title** on *How was it?*) drops the title for the sitting. The spacious comparison view is shared by every ranking surface | `RankingSheet.tsx` |
| Refine completion | **Decided 2026-09-22** | Founder | No per-title result page. A round (5 titles or 12 answers) ends on a summary (`#X → #Y`, current score). **Keep going** appears only while a fresh read finds strong titles, and there are at most 3 rounds. Done quiets the card until 3 new placements and a strong batch. Nothing returns on a timer | `refine-rankings-t5.md` §4, §6 |
| Refine rollout | **Decided** | Founder | Built and in production. `ranking.refine_enabled` stays **false** until the backlog smoke passes, and flipping it is the founder's call | `release/stopping-point-cutover.md` phases 5–8 |
| Letterboxd stars | **Decided 2026-09-21 (canonical)** | Founder | A star is **never** a bingd bucket, position or score. It is provenance only | `20261018000100` |
| Native Lists v1 | **Shipped** | Founder | Mixed media (movies, seasons and whole series), optional numbering, custom order (drag), the three privacy words, Share, Add to list, a public page. Managed in Collection's Lists mode; public lists shown on the Profile | `lists-prd.md` §R |
| Letterboxd Lists import (T6c) | **Deferred post-freeze** | Founder | A deliberate acquisition/migration feature, **not** unfinished core work. The 2026-09-22 NO-GO was accepted | `letterboxd-lists-import.md` §D |
| T6c: "edited since import" | **Decided 2026-09-23** | Founder | Any **user-initiated** rename, visibility change, reorder, or add or remove of a title. System and moderation changes (for example `hide_list`) do not count | `letterboxd-lists-import.md` §D.3 |
| T6c: more than 100 lists | **Decided 2026-09-23** | Founder | Import the **first 100 deterministically** and report the skipped count. The whole archive is never refused for it. The order that defines "first" is still to be specified | `letterboxd-lists-import.md` §D.3 |
| Deferred at the stopping point | **Deferred** | Founder | Letterboxd Lists import; predicted score; unmatched-import repair; *add what I've already seen* bulk entry; stats / Wrapped; real release notifications; Watch Next; post-ranking share cards; further Awards. **Still deferred at `9d9683a`, and none of it is planned next.** *Amended 2026-10-28:* watchlisted-film theatrical notifications left this list (§6, "Proactive notifications v1"); season-premiere delivery stays on it | `deferred-roadmap.md` (stopping-point summary) |
| Still out of scope | **Unchanged** | Founder | Episode-level tracking; whole-series ranking (seasons are the TV unit) | §2 *Media scope*; §14 |

---

## 16. Security remediation, 2026-11-01

Fixes to the audit of 2026-11-01. **The first row changes a founder decision, so it needs the founder's review on the PR.** The rest follow from the audit and change no product decision.

| Area | Status | Authority | Direction | Source |
|---|---|---|---|---|
| Invitation consent | **Proposed, amends *Invitation acceptance is bilateral* (2026-09-08)** | Audit B-1 | A personal invitation still connects both people, in all four visibility combinations, but only after an explicit Accept on a screen that names the inviter and says what is granted. Opening a link grants nothing. `redeem_invite`, which installed builds send, does nothing, attribution included. A new account sees the invitation straight after the profile form | `20261024000100`; PRD §17 |
| Inviter named before acceptance | **Changed** | Audit B-1 | `invite_preview` names the inviter to a signed-in holder of the link. It reverses "the inviter is not named before acceptance": consent to an unnamed person is not consent | `20261024000100` |
| A shared Letterboxd mapping | **Changed** | Audit M-1 | A mapping confirms what a row says and never overrides it. It applies only when the row's own name and exact year agree and nothing else in the cache has that name. A row it used to place by URI alone now goes to the provider or to the person | `20261024000200` |
| Signed-out reads | **Changed** | Audit M-3 | The anon key reads the `media_items` columns the title page uses, and one public profile by exact handle. Every other table is refused | `20261024000400` |
