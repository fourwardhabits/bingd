# Proactive notifications v1

## Saved-title conversations · 2026-12-30

[The updated rule](../../supabase/migrations/20261230023126_watchlist_conversations.sql) admits a recent save **or** a newly opened title. The later cutoff wins.

- A save starts a 336-hour window. A release can reopen interest even if the person saved the title months ago. From opening day, allow 14 calendar days in the reader’s time zone. An opening on the first expires at the start of the fifteenth.
- Use a regional theatrical opening or season premiere when present. Respect postponement. A withdrawn event removes the release window. Use the catalogue date only when the event is absent. A future opening does not yet extend eligibility.
- Only relevant rank and log events enter this path. Suppress imports, activity older than a day and subsequent qualifying events in the same transaction. Check both switches, pilot membership where applicable, active reader, mutual approved follows, visibility and unwatched status. Recheck eligibility before delivery. A new save or opening by itself sends nothing.

Test an old save with a fresh opening, a withdrawn release with an expired save, a block before tap and a grouped rating plus log. See [tap behavior](notifications.md) and [job checks](../ops/maintenance.md). The pilot dates and disabled defaults below do not establish today’s switch values.

> **2026-11-22: pilot-ready, still dark.** Migration `20261130001100` (staging only so far) makes a
> friend count toward `watchlist_social` only above an affinity threshold
> (`proactive.friend_min_affinity`, 1.5), gives social and theatrical their own switches
> (`proactive.social_enabled`, `proactive.theatrical_enabled`, both false) so `generation_enabled`
> no longer starts theatrical, and adds a per-recipient allowlist (`proactive.pilot_recipients`).
> Audit, production estimates, staging validation and the pilot runbook:
> [`proactive-pilot-2026-11-22.md`](./proactive-pilot-2026-11-22.md). The §K warning below still
> holds for a **general** rollout: the trigger's write-path fan-out (B2) is bounded only by the
> allowlist.
>
> **Current state (2026-11-19): shipped dark.** The migrations below are applied in production
> (they were among the twelve that reached production with the 2026-11-12 release; production
> is at 207, head `20261130000200`, read 2026-11-20). Its switches are seeded off and no
> production read since has recorded either as on, so nothing is generated or sent. The status line that follows is
> the 2026-10-28 record. What is live: [`../release/production-state.md`](../release/production-state.md).

**Status:** built on `feature/proactive-notifications`, **not applied anywhere**, 2026-10-28;
second tranche 2026-10-31 (migration `20261031000100`: season premieres switched off,
internal affinity, four-type priority, Reactions default off, client version 2; §Q, §R).
Migrations `20261028000100` (ledger, arbiter, kill switch, claim and inbox rebuilds, open
telemetry) and `20261028000200` (the three types, the tick, scheduling). Ships with **both
switches off**: `proactive.generation_enabled = false` (nothing is created) and
`proactive.push_enabled = false` (nothing is sent). Applying the migrations changes nothing
any reader can see.

**Authority:** founder decisions of 2026-10-28, recorded in
[`decision-log.md`](./decision-log.md) §6 "Proactive notifications v1". They supersede the
older rows they conflict with: the friend-activity exclusion (narrowed, not removed), the
"real release notifications" deferral (for watchlisted films only), and the scheduled nudge.

**Companions:** [`notifications.md`](./notifications.md) (doctrine and matrix) ·
[`release-awareness.md`](./release-awareness.md) (the release state machine this uses) ·
[`../architecture/push.md`](../architecture/push.md) ·
[`../release/push-operations.md`](../release/push-operations.md) §12 (the kill switch).

---

## A. What the founder decided

| | Decision | Built as |
|---|---|---|
| A | Watchlist-relevant friend activity is approved. Generic "your friend ranked something" stays excluded | `watchlist_social` |
| B | Theatrical release notifications for watchlisted films, US wide theatrical, T-7, under the existing freshness and date guards. No day-of follow-up | `theatrical_release`, driven by the release-awareness state machine |
| C | General Watchlist resurfacing, as a proactive engagement push | `watchlist_resurface`, push only |
| D | Streaming availability stays deferred | nothing built |
| E | Season-premiere delivery stays deferred. **Amended 2026-10-31:** built, behind its own operator switch, off for the initial rollout | `season_premiere` (§Q) |
| F | No personalised or ML send time | a fixed 17:00–20:00 local window |
| G | Shared cross-type limits | one ledger, one arbiter |

## B. What does not change

Every reactive notification keeps its writer, its inbox visibility, its push eligibility
(`_push_eligible` is byte-for-byte the 20260917001500 list, pinned by a test), its
preference category and default, its deep link, its self-suppression and its import
suppression. The two functions every push and every inbox read go through were rebuilt
from their latest bodies with additions only:

- `claim_push_batch`: three additions (§K, §M); every reactive branch carried verbatim.
- `my_notifications`: two output columns and two filters (§G, §I); every join and rule
  carried verbatim.

Reactive notifications consume no proactive budget: the caps count only
`proactive_candidates` rows.

## C. Settings

Founder requirement: **5–10 visible notification controls in total.** One new section and
one new switch, default on, with no backfill, and **no section masters**.

**Before (`main`, rendered): 11 controls**

| # | Control | Writes |
|---|---|---|
| 1 | All Social notifications (master) | `follows, follow_accepted, comments, reactions, watch_tags` |
| 2 | Follows | `follows` |
| 3 | Follow accepted | `follow_accepted` |
| 4 | Comments | `comments` (also governs `mention`) |
| 5 | Reactions | `reactions` |
| 6 | Watched with | `watch_tags` |
| 7 | All Recommendations & invites notifications (master) | `recommendations, invites` |
| 8 | Recommendations | `recommendations` (also `recommendation_ranked`) |
| 9 | Friend joined via invite | `invites` (`invite_activated`, `invite_joined`) |
| 10 | All Achievement notifications (master) | `awards` |
| 11 | bingd Awards | `awards` (also `goal_completed`) |

**After (this branch, rendered): 9 switches + at most 1 button = 10 at most**

| # | Section | Control | Writes |
|---|---|---|---|
| 1 | Social | Follows | `follows` |
| 2 | Social | Follow accepted | `follow_accepted` |
| 3 | Social | Comments | `comments` |
| 4 | Social | Reactions | `reactions` |
| 5 | Social | Watched with | `watch_tags` |
| 6 | Recommendations & invites | Recommendations | `recommendations` |
| 7 | Recommendations & invites | Friend joined via invite | `invites` |
| 8 | Achievements | bingd Awards | `awards` |
| 9 | **Watching** | **Watchlist & discovery** | **`watchlist_discovery`** (new; all three proactive types) |
| (10) | top card | Turn on / Open Settings | OS permission only; shown only while push is off, one or the other, never both |

**Why removing the masters changes no behaviour.** A master was never stored. It read
"on" if any child was on and wrote its children in one call, so every preference it could
set is still set by the child switches, with the same keys and defaults. No category was
removed, merged or re-defaulted. Existing choices are untouched. `masterOn` and the bulk
writer `set_notification_preferences` stay in the code, undrawn. The rendered count is
asserted by a test (`getAllByRole('switch')` → 9).

**The global "Turn all off" is not built.** It would be the eleventh control. It needs the
settings regroup and is recorded as a follow-up (§V).

`watchlist_discovery` governs all three proactive types at creation, through the existing
before-insert gate: switched off, no inbox row is written and no push can follow (one
axis, as `push.md` §4 requires).

## D. Architecture, before and after

**Before.** Every push was a notification row whose type was in `_push_eligible`; the
after-insert trigger queued it, the drain sent it. Release awareness computed what it
*would* do in a shadow ledger and sent nothing.

**After.**

```
reactive writers ──▶ notifications ──(eligible type)──▶ push_outbox ──┐
                                                                      │
feed_events insert ─▶ _proactive_social_on_activity ─┐                │
release_events (T-7 armed) ─▶ _proactive_theatrical_collect ─┤        │
watchlist + signals ─▶ _proactive_resurface_collect ─┤                │
                                                     ▼                │
                                    proactive_candidates (ledger)     │
                                                     │                │
                              _proactive_arbitrate (every 15 min) ────┘  one per reader per tick
                                                     │
                       claim_push_batch ─ re-checks kill switch + validity, resolves copy
                                                     │
                               push-sender ─▶ Expo ─▶ APNs / FCM
tap ─▶ record_notification_open ─▶ notification_opens
```

Proactive types are **not** in `_push_eligible`, so the after-insert trigger never queues
one. The arbiter is the only writer of their outbox rows, which is what makes the budget
central rather than a convention every writer has to keep.

Push-only resurfacing still needs a notification row, because `push_outbox` is keyed on one
(that key is what makes a fabricated push unrepresentable). The arbiter writes a carrier
row of type `watchlist_resurface` **at selection time only**, and `my_notifications` never
returns that type. No reactive path changed to make room for it.

## E. The ledger

`proactive_candidates`, one row per `(recipient, type, dedupe_key)`, ever:

| Column | Meaning |
|---|---|
| `type` | `watchlist_social` · `theatrical_release` · `watchlist_resurface` |
| `dedupe_key` | release event id · `media@window-start` · local date |
| `media_item_id` | the title; also the title-cooldown key |
| `priority` | snapshot at creation (the arbiter reads the live config) |
| `state` | `pending` → `selected` → `sent`, or `suppressed` / `expired` |
| `notification_id` | the inbox row (or the hidden carrier) |
| `metadata` | ids and dates only: release event, opening date, resurfacing reason and score |
| `created_at` · `eligible_at` · `expires_at` · `window_ends_at` | lifecycle; `eligible_at` null while a social cluster is below threshold |
| `selected_at` · `selected_local_date` · `sent_at` · `decided_at` | outcome times |
| `suppression_reason` · `last_block_reason` | from one vocabulary, `_proactive_reasons()` |
| `actor_count_at_send` | social: how many people the push named |

```
            ┌──────────── invalid now ────────────┐
            │                                     ▼
 pending ───┼── held (window, cap, switch…) ──▶ pending ──(past expires_at)──▶ expired (reason = what held it)
            │
            └── best this tick ──▶ selected ──(claimed in time)──▶ sent (handed to push-sender)
                                      │
                                      ├──(claimed late: past expires_at, outside 17:00–20:00
                                      │   local, or a later local day)──▶ expired
                                      │   (expired / outside_window / no_timezone)
                                      └──(kill switch, no capable device, or invalid
                                          at claim)──▶ suppressed
```

**Tonight or not at all.** A selected candidate is re-judged when push-sender claims it
(`_proactive_claim_reason`, at the claim's clock). The claim **drops** it, ending it
`expired`, if any of these hold:

- it is past `expires_at` (reason `expired`);
- it is outside 17:00–20:00 in the reader's zone (`outside_window`);
- it is a later local day than the one it was selected for (`outside_window`), which
  covers a stalled drain recovering the next evening;
- the reader no longer has a timezone (`no_timezone`).

A stalled cron or sender that recovers the next morning therefore sends nothing late.
Reactive jobs in the same batch are untouched.

**And not later at the provider either** (Codex re-review, MAJOR). Passing the claim is
not enough: Expo keeps an undelivered message for about a month unless the message says
otherwise, so a phone offline at 19:59 would be woken by it the next morning. So:

- every proactive job the claim returns carries `proactive.deliver_by`: the **earlier** of
  the candidate's `expires_at` and **20:00 local on its `selected_local_date`**;
- push-sender sends it as Expo's documented `expiration` field (an integer, seconds since
  the Unix epoch, rounded down). APNs and FCM stop trying to deliver at that instant;
- immediately before each chunk is submitted, push-sender drops any message whose
  `expiration` is now or past, and settles its outbox row as nothing to retry (the
  response's `expired` count);
- a proactive job without a usable `deliver_by` is never sent;
- reactive messages carry no `expiration` and keep the provider's default retention,
  exactly as before.

At most once still holds: the candidate became `sent` at the claim, so a dropped or
expired message is never claimed again. A theatrical push's deadline is therefore never
past its selected evening, and never on or after the opening day.

**A push dropped late consumes no budget.** The caps count only candidates that were
selected or handed over, and a dropped candidate is `expired` with no `sent_at`. The next
evening can use the day, and the week does not count it.

**At most once (founder decision, 2026-10-28).** One OS push at most per proactive
candidate. The first claim makes the candidate `sent`. Any later claim of the same outbox
row is dropped and the row deleted, whether it comes from an expired lease after a sender
crash or from a retry the sender asked for after a retryable failure. The candidate stays
`sent`. Reactive pushes keep their at-least-once retries exactly as before.

The trade, stated plainly:

- a sender that crashes before or around its Expo submission can **lose** that one
  proactive push;
- a duplicate proactive interruption **cannot** happen;
- `sent` never implies Expo accepted it or the phone showed it.

For an optional engagement push, losing one is the better failure.

**Concurrency, in three layers.** (1) The arbiter takes a per-recipient transaction
advisory lock before reading that reader's budget. (2) A partial unique index on
`(recipient_id, selected_local_date) where state in ('selected','sent')` makes a second
proactive push on one local day impossible, not merely unlikely. (3) `push_outbox`'s
primary key is the notification. The social writer has its own per-(reader, title)
advisory lock, so two friends finishing a film at once join one cluster. All three are
exercised by real-Postgres races (`concurrency/races/proactive-notifications.mjs`, PA1–8).

**The claim locks before it judges, and never waits** (Codex final reviews, MAJOR).
`claim_push_batch` locks every proactive candidate behind its batch **before** any check
(`for update skip locked`, in id order), and holds the lock until the candidate is marked
`sent`. A proactive job is returned **only** if its candidate went `selected → sent` in
that claim.

A candidate that another transaction holds at that instant (a reader muting Watchlist &
discovery, a friend joining that cluster) is **skipped, not waited on**:

- no job is built or returned, the candidate is not marked `sent`, and no `sent_at`,
  daily, weekly or title budget is spent;
- its outbox row goes back exactly as it was before the claim: `pending`, no lease, the
  attempt given back;
- the next drain judges it afresh with every check. Muted, suppressed or expired
  meanwhile: dropped, no push. Still selected and valid: sent, once.

So the claim can never be part of a lock cycle, whatever order any writer takes rows in.
The cost is a push sent one drain later, or missed if that drain falls after 20:00. For an
optional push, late or missed is preferred to blocked, deadlocked or duplicated. If the
claim holds the row first, a mute waits for it, the push goes out once, and the mute
leaves the candidate `sent` (races PA5 and PA8).

**One lock hierarchy for every proactive path** (Codex + Fable final reviews). Locks are
only ever taken downwards:

1. the global arbiter lock (`bingd.proactive.arbiter`);
2. the reader's preference lock (`bingd.proactive.social_pref:<reader>`);
3. the reader's arbiter lock (`bingd.proactive:<reader>`);
4. candidate rows within one reader, by id.

| Path | Takes | Readers / titles / rows per transaction | Waits on rows? |
|---|---|---|---|
| `_proactive_tick`, `_proactive_arbitrate` | 1 first, before the collectors or any row; then per reader in recipient order: 3, that reader's expired and due rows by id, expiry, then the walk | many readers, many titles; rows only under each reader's lock | yes, but only rows of a reader whose lock (3) it holds |
| mute (`_proactive_social_on_mute`) | 2 exclusive, 3, that reader's open social rows by id | one reader, many titles | yes, rows of that reader only |
| social writer (`_proactive_social_on_activity` → `_proactive_social_add`) | per reader in recipient order: 2 shared, then that reader's one cluster row | many readers, **one title** (`_rank_finalize`, `log_rewatch` each write one qualifying event) | yes, one row per reader |
| theatrical / resurfacing collectors | inside the tick, after 1: insert new rows only | many readers | no |
| claim (`claim_push_batch`) | candidate rows `skip locked`, after its outbox work and before any check; no advisory lock | many readers | **never** on a candidate row |
| `settle_push_batch`, `live_push_jobs` | outbox rows only / reads only | many | no candidate rows |

Overlapping cron or manual ticks queue on (1) holding nothing. A mute and an arbiter on one
reader take turns on (3), and whichever waits holds no row. Expiry happens per reader under
(3), so no tick holds another reader's row while waiting for a reader lock. Because the
claim never waits, the design does not depend on every writer agreeing on a cross-reader
row order. Races: PA5 (claim against mute), PA6 (mute against arbiter), PA7 (overlapping
ticks with different clocks), PA8 (claim against an activity spanning two readers).

**A cost that is real, stated plainly** (Fable final review). Reader locks are
transaction-scoped, so a tick keeps every reader lock it has taken until the **whole** tick
commits. A reader who switches Watchlist & discovery off while a tick is running, after
that tick has reached them, waits for the rest of the tick, not just their own part of it.
If the app's database role has a statement timeout and the tick outlasts it, the switch
write is cancelled and rolled back. The preference is unchanged and no cluster is closed.
The settings screen does not flip optimistically: it shows the error, reloads the real
setting, and the reader can try again. Supabase's default timeout for that role is reported
as 8 seconds; this has **not** been verified on our projects. Watch tick duration in
`proactive_status` before the reader count grows.

`proactive_cluster_actors` holds one row per qualifying activity, with that activity's
foreign key, so deleting the activity removes the membership. `notification_opens` holds
taps (§M).

## F. The budget, and who wins it

Read from `app_config`, all in one place:

| Key | Seed |
|---|---|
| `proactive.daily_cap` | 1 per recipient-local day |
| `proactive.weekly_cap` | 2 per rolling 7 days |
| `proactive.type_cooldown_hours` | 72 |
| `proactive.resurface_cooldown_days` | 7 |
| `proactive.title_cooldown_days` | 7 (across types) |
| `proactive.priority` | `{"season_premiere":1,"theatrical_release":2,"watchlist_social":3,"watchlist_resurface":4}` (since `20261031000100`) |
| `proactive.window_start_hour` / `window_end_hour` | 17 / 20 |

Each tick, per reader, under the lock:

1. Pending candidates past `expires_at` become `expired`, with `last_block_reason` as the
   reason.
2. Due candidates (`eligible_at <= now`) are taken best first: priority, then the
   canonical type order, then (seasons) a saved series or season before caught-up-only,
   then (social) cluster affinity (§R), then oldest eligible, then id. That is a total
   order. The title cooldown counts a season as its series (`_proactive_cooldown_title`).
3. Each is revalidated (`_proactive_invalid`: recipient active, preference on, still on
   the Watchlist, not watched, plus the type's own checks). If it is no longer true it is
   **suppressed** with the reason.
4. Otherwise it is **held**, with the reason, by the first of: kill switch off; no
   timezone; old client; no live device; outside the window; something better already
   chosen this tick; daily cap; weekly cap; type cooldown; title cooldown.
5. The first one not held is **selected**: its notification is enqueued, and it takes the
   day.

Losers are not queued for later. They stay pending only while they are still timely and
expire when they are not, so nothing "catches up" on Thursday about Monday. Every
suppressed or expired row says why, which keeps "this type never works" distinguishable
from "this type is never chosen".

## G. Watchlist social

**Who counts: mutual friends.** That is the product's existing rule for friend moments
(`notifications.md` §2 Class C: "friend means mutual follow", and §11.2), and it is the same
relationship recommendations require. A one-way follow is a stranger's evening.

**What counts:** a `title_ranked` or `title_logged` feed event, on the exact title the
reader saved, written now. Not:

- `watchlist_added`: an intention, not a watch.
- `ranking_batch` or `ranking_batch_draft`: an Unranked sitting is one post for a back
  catalogue. No burst, no member titles.
- Anything during an import: the existing `_no_activity_while_importing` cancels the row
  first, and the trigger checks `_importing()` again rather than relying on trigger order.
- Activity more than a day old: a backfill or a repair.
- Readers who have already watched or ranked the title.
- The actor themself.

Visibility is re-derived on every read (`_proactive_social_actors`): active, mutual both
ways, `can_view_profile`. Someone who blocks, unfollows, is suspended, or deletes the
activity drops out of the count, the names and the push.

**The cluster.** One per (reader, title), with a **fixed** 7-day window from the first
friend:

| Event | Inbox | Candidate |
|---|---|---|
| 1st distinct friend | one actorless row, created | pending, `eligible_at` null, `below_threshold` |
| same friend again | unchanged | unchanged |
| 2nd distinct friend | row bumped and unread again | `eligible_at = now`: pushed at the next evening window |
| more friends before the push | row updated | the push counts them **at send time** |
| more friends after the push | row updated | `sent` stays `sent`; no second push |
| window closes with one friend | row kept | `expired / below_threshold`, no push |
| a friend on day 8 | a new row | a new cluster; the 7-day title cooldown still applies |
| a friend while Watchlist & discovery is **off** | **untouched**: not bumped, not made unread | **nothing recorded**: no member, no placeholder |
| the reader turns it **off** | rows kept as they were | every open window closes now; a cluster not yet pushed (pending, including one friend below the threshold, or selected for tonight) ends `suppressed / preference_off`; a sent one stays `sent` |
| first friend after turning it back **on** | a fresh row | a fresh cluster counted from one; nothing from before the mute is reused |

**Muting is a clean boundary** (Codex reviews). Nothing that happens while the preference
is off is recorded, so it cannot be resurrected later. And switching it off closes what was
open at that moment (`_proactive_social_on_mute`, a trigger on `notification_preferences`),
so a one-friend cluster the arbiter never looked at cannot be reopened by a friend after
re-enabling and go out with two. Turning it off and straight back on before the evening
does not send a cluster that was already selected for tonight. Switching it on, or
switching any other category, closes nothing.

The mute and the social writer share a per-reader advisory lock (the writer shared, the
mute exclusive), so an activity racing the switch is either refused or closed by it, never
left open across the boundary (race PA4).

Theatrical: a reader muted when a film arms, who re-enables within its two-day collection
window, still hears about it once. Other categories are unaffected.

Copy, from the claim at send time (names are display names; at most two):
"**Dune** · Ravi and Eric watched it. It's on your Watchlist." /
"Ravi, Eric and 1 other…" / "Ravi, Eric and 4 others…". The delivered push is never
rewritten. The inbox keeps counting: "Ravi, Eric and 4 others watched Dune · On your
Watchlist".

Tap → the title page, never one friend's post: a cluster names several people.

## H. Theatrical release

The release-awareness machinery decides the date and the moment, as it did in shadow: a
film arms its awareness at T-7 on a read at most 12 hours old, once ever, never on or after
the day (`skipped_late`). `_proactive_theatrical_collect` reads events that armed in the
last 48 hours, are still `scheduled`, still in the future, and were read within
`proactive.theatrical_max_read_age_hours` (36). For each active watchlister it writes one
candidate and one inbox row, once ever per (reader, release):

| Reader's region | Outcome |
|---|---|
| US | inbox row + candidate |
| unknown | inbox row; candidate suppressed `region_unknown` (no push) |
| elsewhere | nothing |

At selection and again at claim, `_proactive_invalid` checks:

- the event is still `scheduled`;
- the date has not moved (otherwise `release_changed`);
- the read is fresh enough;
- it is not yet the day in the reader's zone (otherwise `too_late`);
- the reader's **current** region is still the release's (Codex review). A reader who now
  reports another country is `region_mismatch`, and one who reports none is
  `region_unknown`. A US date is never pushed to somebody who has moved. Candidates expire at the
earlier of 72 hours or the opening day's local midnight. **There is no day-of push.**

Copy (`release-awareness.md` §G1): "**Dune: Part Three** · Opens next Friday. You saved it to
your Watchlist." / "Opens Friday, May 16." / "Opens tomorrow." Inbox: "Dune: Part Three opens
Fri, May 16 · On your Watchlist", with the date rendered at read time ("opened May 16"
afterwards). Tap → the title page.

**The inbox date is the release's date now, not the one it was written with** (Codex
re-review). `my_notifications` reads each theatrical row's `opens_on` from its release
event at read time:

| Release event | Inbox row |
|---|---|
| still `scheduled` | its **current** scheduled date (a postponement shows the new date) |
| `released` | the day it opened |
| `withdrawn`, date cleared (`announced`), or gone | **not drawn** |

There is always at most one row per (reader, release). A postponed film's push is still
suppressed (`release_changed`, below), and the once-per-release rule still holds: a new
date shows on the same row and never creates a second row or a second candidate. A
withdrawn release that later comes back with a date reappears on that one row.

`release_status()` still flags any **season-premiere** notification as a leak.
Theatrical rows are expected now.

## I. Watchlist resurfacing

Push only, never in the inbox. Generated only for a reader who is inside their evening
window and has room: push switch on, timezone known, a capable client, a live device, the
preference on, no proactive push today, under the weekly cap, no resurfacing in 7 days, no
proactive push in 72 hours, nothing stronger waiting this evening, not already tried today.
A day with no room writes nothing at all.

**Selection (`_proactive_resurface_pick`), deterministic, integers only:**

- *Eligible:* on the Watchlist; released (no future `release_date`); not watched or ranked;
  not the subject of any proactive push in the last 30 days.
- *Score:*
  - +3 per mutual friend who ranked or logged it in the last 30 days (at most 3)
  - +2 if it is on the cached TMDB **week** Trending lists, under the shelf's own 168-hour
    cutoff (a season counts through its series)
  - +2 if it came out in the last 60 days
  - +1 per full 30 days saved (at most 3)
  - −2 if it was ever resurfaced before
- *Ties:* longest saved, then id. The same state always picks the same title.
- *Reason line:* the strongest signal that scored. Friends, then trending, then recent,
  else saved.

No model and no new provider. Copy: "**Dune** · Friends have been watching it. / It's
trending this week. / It came out recently. / Still meaning to watch it? It's on your
Watchlist." Expires at tonight's window close: a reminder does not roll over.

## J. Local time

The recipient's IANA timezone from `account_context` (reported by the device). It is never
inferred from logging times and never guessed. The window is 17:00–20:00 local, in one
place. A candidate eligible at noon waits until 17:00; one eligible at 21:00 waits until
tomorrow's 17:00, if it is still timely. **Unknown timezone means no proactive push**: the
candidate is held `no_timezone` and expires with that reason, and the inbox row (social,
theatrical) stays. The 10:00–20:00 release window still governs only the shadow.

**Old clients: gated per device, at send time.** Every production build now reports a
timezone, so timezone no longer gates old clients. A push is delivered to *tokens*, and one
account can hold a new phone and an old tablet at once, so the gate lives on the token:

- `device_tokens.proactive_version` records the build that last registered that token.
  The client sends `p_proactive_version` (1, `PROACTIVE_CLIENT_VERSION`) with
  `register_device_token`, which it calls once per app process. A build that predates this
  sends three arguments, reaches the new four-argument function through its default, and
  records **null**. Latest registration wins per token, so an installation that goes back
  to an old build turns that one device off again.
- **The arbiter** selects only for a recipient with at least one live token at or above
  `proactive.min_client_version` (**2** since `20261031000100`, for all four types: the
  first build that renders `season_premiere`; a version-1 token gets no proactive push). With live devices but none capable, the candidate is
  held `client_unsupported`; with no live device, `no_device`.
- **`claim_push_batch`** gives a proactive job **only** the capable tokens
  (`_proactive_capable_token`). If none is left at send time (the capable phone signed
  out), the job is dropped and the candidate suppressed `client_unsupported`. It is never
  sent to the old device.
- **Reactive jobs are unchanged:** every live token, old builds included.

Old builds also hide the new kinds in their inbox (the existing `KINDS` filter), so an old
device never draws a row it cannot route. `report_device_context` is untouched.

## K. The switches (four since `20261031000100`)

All three are operator-side `app_config` rows (none is a user setting), **seeded
`false`**, and **fail-closed**: on only when the value is exactly the JSON boolean `true`,
so a malformed value (including the string `"true"`) means off. None needs a deploy, a cron
change or DDL, and clients can neither read nor write them.

| Switch | Governs | Off means |
|---|---|---|
| `proactive.generation_enabled` | all proactive creation | no candidate, no proactive inbox row |
| `proactive.resurface_enabled` | Watchlist resurfacing only | no resurfacing candidate; social and theatrical unaffected |
| `proactive.season_enabled` (`20261031000100`) | season premieres only | no season candidate or inbox row, and a season already selected is dropped at the claim (`season_disabled`); the other types unaffected |
| `proactive.push_enabled` | proactive delivery | nothing selected; queued proactive jobs dropped at claim |

**Activation order** (staging, then production, each step a founder decision). Since
`20261031000100` (Codex re-review): **generation, then push; seasons and resurfacing each
separately, later, and never in the initial production rollout.**

1. `generation_enabled = true`. Social and theatrical inbox rows and candidates begin; no
   push yet. (Seasons create nothing while `season_enabled` is false; resurfacing creates
   nothing without push.)
2. Validate social and theatrical (inbox rows, `proactive_summary`, no surprises).
3. `push_enabled = true`, only when push QA is ready. Social and theatrical pushes begin.
4. Later, and only on its own evidence: `season_enabled = true` (§Q's production gate).
5. Later still, and separately: `resurface_enabled = true`.

`resurface_enabled = true` before `push_enabled` generates nothing (resurfacing is push-only),
but it would then start the very evening push is turned on, which the initial rollout forbids.
So in production it stays false until push has been observed, and is never part of steps 1-3.

### Resurfacing: `proactive.resurface_enabled`

Read only by `_proactive_resurface_collect`. It exists because resurfacing is the one type
not caused by an event: switched on, every eligible reader becomes a candidate on the same
evening, and the founder wants social and theatrical observed first.

```sql
update app_config set value = 'true'::jsonb  where key = 'proactive.resurface_enabled';  -- arm
update app_config set value = 'false'::jsonb where key = 'proactive.resurface_enabled';  -- stop
select proactive_status() -> 'resurface_enabled';
```

### Generation: `proactive.generation_enabled`

While off, **nothing proactive is created**:

- no `watchlist_social` cluster or inbox row (the `feed_events` trigger returns at once);
- no `theatrical_release` candidate or inbox row (`_proactive_tick` skips the collector);
- no resurfacing candidate;
- no proactive candidate of any kind.

Reactive notifications never read it. So **applying the migrations makes no proactive
row appear**, in staging or in production, until this is turned on. Pending candidates
made while it was on are still arbitrated, under the push switch.

> **Keep this off in production until B2 lands (founder spec 2026-11-10, §5).** This one
> switch turns on `watchlist_social` together with theatrical releases, and
> `watchlist_social` qualifies a friend on **mutual follow alone**: affinity only orders
> clusters and picks names. The spec makes mutual follow plus meaningful interaction
> mandatory for friend-activity notifications, so turning generation on as it stands would
> ship exactly what the spec forbids. Its trigger also walks every watchlister of the title
> inside the ranking or logging write (§R, scale), which the spec rules out at ~1M users.
> B2 adds the affinity qualification and moves that fan-out off the write path; until then,
> staging QA only. (Independent review of B1, 2026-11-11.)

```sql
-- enable (staging QA first; production only after founder approval)
update app_config set value = 'true'::jsonb  where key = 'proactive.generation_enabled';
-- disable
update app_config set value = 'false'::jsonb where key = 'proactive.generation_enabled';
-- check
select proactive_status() -> 'generation_enabled';
```

### Push (the kill switch): `proactive.push_enabled`

- **Off:** the arbiter selects nothing (candidates are held `kill_switch`, then expire);
  resurfacing is not generated; `claim_push_batch` drops any proactive job already queued
  and marks it `suppressed / kill_switch`. Reactive delivery reads neither the switch nor
  the ledger.
- No deploy, no cron change, no DDL. `app_config` has no client write policy, and no
  `proactive.*` key starts with `public.`, so clients cannot read it either.
- **Seeded `false`.** Applying the migrations sends nothing proactive.

Emergency stop and verification: [`push-operations.md`](../release/push-operations.md) §12.

`push.delivery_enabled` stays inert, as it was. Wiring it would change reactive delivery,
which is #119's founder decision and not this change's.

## L. Push-permission recovery

Notification Settings now opens with a card that states the operating system's answer, read
on open and again on every return to the foreground:

| OS state | Card | Action |
|---|---|---|
| granted | "Push notifications are on" | none |
| not yet decided | "Push notifications are off" | **Turn on**: shows the OS dialog, records the offer, registers the device |
| denied, cannot ask again | "Notifications are off for bingd" | **Open Settings** (`Linking.openSettings`) |
| no push on this device | nothing drawn | — |

It lives on this screen only and does nothing until pressed. No nagging.

**Recovering from Settings without a restart** (Codex reviews). `usePush` keeps two
states apart:

- **in flight**, local to the session's effect: set before an attempt, cleared when it ends
  however it ends (success, failure, a thrown error, or abandonment by a sign-out). A burst
  of foregrounds starts one attempt, not several;
- **registered**, per account: set **only** when `registerThisDevice` reports `registered`.

It re-reads permission on every return to the foreground until the device is registered.
So denied → Open Settings → turn on → back to bingd registers on that foreground, and if
that attempt fails (offline, Expo or the RPC refusing) the next foreground tries again
while permission is still granted. Once it succeeds, foregrounds do nothing more. This is
the one device registration, so reactive pushes recover the same way. It goes through the
same guarded, deduplicated `registerThisDevice` (session epoch, token upsert, the token's
`proactive_version`) and never asks.

## M. Telemetry

- **Ledger:** every candidate is recorded with its type, recipient, title, created,
  eligible, selected, sent and decided times, and the suppression reason.
- **Opens:** `notification_opens` (the first open per notification per channel, push or
  inbox, with destination and timestamp, linked to the candidate). Written by
  `record_notification_open` on every push tap and inbox tap.
- **Destination is a closed vocabulary**, never caller-supplied text: one of `profile`,
  `title`, `activity`, `awards`, `award-celebration`, `goals`, `import`, `inbox`. The
  client sends the resolver's own target kind (`pushDestination` for a push,
  `targetFor(row).kind` for an inbox row) rather than a path, so no id or username is ever
  in it. The function refuses anything else with 22023, and a column check enforces the
  same list whoever writes. Which title it was is already known from the notification.
- **Coarse event:** PostHog `notification_opened {kind, channel, proactive}`. Nothing about
  who or which title. **`kind` is closed:** the client sends it only when it is one of the
  app's `NotificationKind`s (the event's type says so), so an unknown or hostile string
  from a push payload never reaches the vendor. The server record ignores the client's
  kind entirely and reads it from the notification row.
- **Operator views (aggregates):** `proactive_summary` (type × state × reason) and
  `proactive_attribution`: handed to push-sender → opened from push → title ranked or a
  watch recorded within 7 days; and beside it, handed over and ranked within 7 days
  **without a recorded push open**. This is **observational attribution, not causal
  measurement**: a reader who opened the push might have ranked the title anyway, and an
  open that was not recorded counts as none. `proactive_status()` covers health.
- **Not pretended:** `sent` / `sent_at` means **handed to push-sender** by
  `claim_push_batch`. It is **not** Expo's acceptance and **not** delivery: after the
  claim, the sender can still drop the job (`live_push_jobs`), a submission to Expo can
  fail, and Expo's receipts are not polled (`push-operations.md` §9). `proactive_status`'s
  `sent_24h` counts handovers. "Removed from the Watchlist because consumed" is visible only
  as the log or rank that removed it.

## N. `goal_completed`

It was in `_push_eligible` and actorless, and `contentFor` had a branch for neither, so
every goal push since 20260829000200 was claimed and silently dropped. Now:

- the claim carries `goal {year, category, target}`;
- `copy.ts` has `goalContent`: "You hit your 2031 Movies goal 🎉" / "Congrats on 50
  movies", the inbox row's own words.

Deno and DB tests cover it. Nothing else about achievements changed.

**This is a reactive fix, and it is independent of every proactive switch** (founder,
2026-10-28). `goal_completed` is an ordinary reactive notification, so its push starts
working as soon as the updated `push-sender` is deployed (rollout step 3). It does **not**
wait for `generation_enabled`, `resurface_enabled` or `push_enabled`. That is intentional:
those switches govern proactive kinds only.

## O. Security and privilege

Every function below sets `search_path = public`. Every internal function is revoked from
`public, anon, authenticated` (the default-PUBLIC grant trap, `20260813001800`), and the
whole-schema sweep in `function-grants.test.mjs` pins the client-callable set. The four
tables have RLS enabled, **no policies**, and every privilege revoked from `anon` and
`authenticated`. Clients cannot read the ledger, the clusters, the opens or the views.

| Function | Caller | Definer | Grants | Why no escalation |
|---|---|---|---|---|
| `record_notification_open(uuid,text,text)` | app (inbox + push tap) | yes | authenticated | Writes only when `notifications.id = $1 and recipient_id = auth.uid()`. Answers `ok` either way (not an oracle). Channel validated; destination must be one of eight fixed words (refused otherwise, and checked by the column too), so it stores no caller text; first per channel only. No `assert_can_write`, deliberately: it is the caller's own telemetry and must not fail a suspended reader's tap (moderation exemption recorded) |
| `register_device_token(uuid,text,text,integer)` | app | yes | authenticated | Rebuilt from 20260825000300 with one defaulted argument. The owner is still `auth.uid()`, and `assert_can_write` and `_claim_operation` are unchanged. The version is bounded 1–100 and stored on that token only. Replaces the three-argument form, which old clients reach through the default (recording null). Exactly one signature exists (tested) |
| `_proactive_capable_token(device_tokens)` | arbiter, collector, claim | yes | nobody | A pure predicate over one row: live, and version ≥ the configured minimum |
| `my_notifications(integer)` | app | yes | authenticated | Unchanged shape plus two columns; cluster members pass `_proactive_social_actors` from `auth.uid()`'s side |
| `claim_push_batch(integer)` | push-sender | yes | service_role | Unchanged trust model; adds re-checks and copy fields |
| `_proactive_arbitrate`, `_proactive_tick`, `_proactive_*_collect`, `_proactive_social_add`, `_proactive_social_on_activity` (trigger), `_proactive_invalid`, `_proactive_social_actors`, `_proactive_resurface_pick`, helpers | pg_cron / trigger / each other | yes | **nobody** (tick: service_role) | No client can call any of them; pg_cron runs as the owner |
| `proactive_status`, `schedule_/unschedule_proactive_notifications` | operator | yes | service_role | Operator-only, like `release_status` |

The review questions, answered:

- **Forged actor ids.** A cluster member comes only from a `feed_events` row, and clients
  cannot insert `feed_events` at all (RLS, no insert policy; tested). The actor is the
  row's `actor_id`, written by the ranking and logging RPCs from `auth.uid()`.
- **Arbitrary-recipient injection.** Recipients come only from `watchlist` rows the
  recipient wrote, joined server-side. No function a client can call takes a recipient.
- **Cross-user Watchlist reads.** Only internal definer functions read another account's
  Watchlist. Nothing returns one to a client. The inbox row tells a reader about their own.
- **Private activity leakage.** A friend's activity reaches only mutual followers who
  `can_view_profile` them, rechecked at read and at send. The push names display names
  only, the same class of fact the reactive pushes carry.
- **Duplicate or racing sends.** §E's three layers, plus PA1–PA3. A mute racing a qualifying activity: PA4. A mute racing a claim: PA5. A mute racing the arbiter: PA6. Overlapping ticks: PA7. A claim racing an activity across two readers: PA8.
- **Service-role exposure.** Unchanged. The drain still reads the key from Vault; nothing
  new holds it.
- **Client-triggered send bypass.** No client-callable function writes `push_outbox`,
  `proactive_candidates` or a proactive notification. The only client writes are the two
  rows above, both about the caller.

## P. Known limitations (accepted for v1)

- A device updated to a capable build reports it only on its next app launch (the client
  registers once per process). Until then it is treated as old, which is the safe direction.
- A film saved more than 48 hours after its T-7 arming is not announced.
- A season or series on the Watchlist is matched only on that exact item: a friend ranking
  Season 2 does not count toward a saved series.
- The social trigger runs inside the ranking transaction. It is per-reader subtransactioned
  and never fails the ranking, but it adds a query per ranking (`watchlist_by_title` index
  added).
- One push per local day **across** proactive types means a social cluster that arrives on
  a film's T-7 evening waits a day. That is the founder's policy, working as designed.

## Q. Season premiere (`20261031000100`, switched off)

Founder brief of 2026-10-31; final design by the Codex decision pass. **Built whole and
off:** `proactive.season_enabled` is seeded false, gates creation (`_proactive_season_collect`),
selection and the claim (`_proactive_invalid` → `season_disabled`), and stays false for the
initial production rollout.

**Why it is not trusted to TMDB alone.** A TMDB season `air_date` has no region, and a first
episode is not a season that is available. So a season is announced only while an operator
verification row exists in `proactive_season_availability`: release event, market (`US`
only in v1), `available_on`, `verified_at`, `valid_until` (at most 48 hours later), and an
`https` evidence URL from the distributor or platform. Nothing fills it automatically. A
missing, expired, future-dated or disagreeing row fails closed. The table can stay empty.

| Reader | Outcome |
|---|---|
| the exact season or its series on the Watchlist | eligible (`interest = watchlist`) |
| a ranking or a watch signal (bucket, date, completed) on the **immediately preceding normal season**, by catalogue number | eligible (`caught_up`) |
| behind or no history, but saved | eligible through the save |
| behind or no history, not saved; only `watching` the previous season; specials only | nothing |
| already ranked, logged or watching the new season | nothing |
| inactive, or Watchlist & discovery off | nothing |

**Which events:** `season_premiere`, `state = released`, `season_number > 0`, not
`skipped_stale`, confirmed in the last 48 hours (`released_observed_at`),
`scheduled_date = released_on = available_on`, the event and the series both read in the
last 12 hours, the season present in the series' latest read, the series not `Canceled`.
Never a `scheduled` event whose date has arrived. While the switch is on, a series with a
season released in the last 48 hours stays on the six-hour refresh (`_release_next_check`).

**Once, on time.** Dedupe key = the release event. **Nothing for a reader, not even the
inbox row, until the date has begun in both their zone (UTC when unknown) and Los Angeles**
(Codex re-review): the state machine counts a date as reached from the earliest zone's
midnight, 14 hours before UTC, so a season can be `released` while it is still the day
before in the US. The first tick after both midnights collects the reader, eligible at once.
Expires at the earliest of confirmation + 48h, the end of the reader's second local release
day, and the verification's `valid_until`. Then the ordinary evening window, caps,
claim-time recheck and Expo `expiration`.

Because confirmation can come up to ~14 hours before UTC midnight, and a truthful
verification is written after the season is really available, the useful delivery window
after Los Angeles midnight is roughly 24 to 38 hours, and the second-local-day clock rarely
binds (Fable re-review). Operators should verify promptly on release day, and the
verification must still be valid at the first tick after both midnights: one that lapses
before then yields nothing at all for that reader (fail closed).

**The season before** is numbered from the series' latest observation
(`release_subjects.facts.seasons`, what TMDB listed), not from whichever seasons are in our
catalogue (`_proactive_season_prior`). If TMDB lists 1, 2 and 3 and Season 2 was never
fetched, nobody is caught up for Season 3 (Codex re-review); a save still counts.

**Region.** US: inbox row and candidate. Unknown: the inbox row (its copy says "in the
US") and the candidate suppressed `region_unknown`. Elsewhere: nothing. Rechecked at
selection and claim.

**Copy.** Push: **Severance** · "Season 3 is now available in the US." Inbox:
"Severance, Season 3" / "Available in the US from May 16". Tap → the season's title page.
The row is hidden if its verification is removed or its date moves or is retracted; a
verification that merely expires keeps the row (a dated fact) and stops delivery.

**Status reporting.** `release_status()` now flags only **unauthorised** season rows: one
whose candidate is missing or does not match it on recipient, season and release event, or
whose queued push is to somebody else (`_proactive_season_row_authorised`). History does not
become a "leak" when the switch is turned off. The season shadow now records the `watchlist_discovery` preference.

**Before production activation (not done):** an independent review, the founder's
aggregate reliability review of the season shadow (`moved_after_release`, `date_changed`,
stale reads), and real market availability evidence. Staging fixtures cannot establish
source reliability.

## R. Internal social affinity, and the other second-tranche rules (`20261031000100`)

`_proactive_affinity(reader, friend, now)`: deterministic, computed on demand, never
stored, never in an RPC result, payload, push job, analytics event or client state. Ids,
relationships, states and timestamps only.

| Family | Events (base weight) | Cap |
|---|---|---|
| Conversation | comment on the other's activity 2; reply to their comment 3; active mention 2 (one comment counts once, at its strongest) | 6 |
| Recommendations | delivered recommendation sent 3; the recipient's response, opened 1 or fulfilled 3, the stronger only | 6 |
| Co-watch | live watched-with tag 3; a companion on a watch the **reader** owns 3; one per pair, title and day | 6 |
| Reactions | feed or comment reaction 0.25 | 1 |

90-day window, 30-day half-life, each family and direction capped at 4 a UTC day
(reactions 0.5), then OUT + 0.5 × IN, then the family cap. A follow is 0.25 each way. +2
reciprocity when each direction has strong interactions on two distinct days in the last
30. Not used: opens, invitations, helpful votes, profile visits, posting volume, inferred
similarity.

Two consequences of the data, recorded (Fable re-review): threads are one level deep and a
reply's `parent_id` is always the thread's root, so "reply to the other" credits a reply to
the friend's **root** comment only, not a reply to their reply; and only `delivered`
recommendations count, so one the recipient dismissed gives the sender no credit either.
Comments, reactions on comments and the activity under them count only while the reader can
still view that activity's owner (`can_view_profile`, which covers privacy and blocks).

It decides exactly two things: which competing `watchlist_social` cluster wins the evening
(the mean of its two strongest visible friends), and which two friends a push and an inbox
row name (`_proactive_ranked_social_actors`, wrapping `_proactive_social_actors`, which stays
the visibility authority). Counts still include everyone visible. Equal or zero affinity
falls back to the old order. It creates no notification, suppresses no inbox row, and raises
no cap. Its query cost must be measured against the staging statement timeout before
production.

**Watchlist social stays "watched".** The founder's example "Ravi and Eric also want to
watch Dune" is co-intent; the Codex decision is not to build it in this tranche.

**Reactions default off** (founder, 2026-10-31): every account with no explicit row, existing
and new, stops getting reaction notifications (inbox and push); explicit choices win; nothing
is backfilled. Awards stay on (since `20260828000100`).

**One event per transaction** (Fable final review MINOR 1). The social trigger records the
first qualifying event of a transaction in `bingd.proactive.social_event_id` and skips any
other with the warning `second_qualifying_event_in_transaction`. Operators changing Watchlist
& discovery in bulk do it one reader per transaction (MINOR 2; `push-operations.md` §12).

**Inertness, stated precisely.** All four proactive switches seed false, and a manual tick
creates nothing while generation is off. The Reactions default and the `goal_completed`
push copy are not behind those switches, so the release as a whole is not behaviourally
inert.

### R.1 Affinity brought forward onto main (`20261112000100`, Affinity notifications B1)

The founder spec of 2026-11-10 keeps this affinity as the relationship-strength signal for
friend-activity notifications. B1 merges this branch onto `main` unchanged (every migration
above, byte for byte) and adds one migration. No weight, window or half-life changes.

**A block ends affinity.** `_proactive_affinity` now answers 0 when either person has blocked
the other or either account is not active, whatever their history. Before, the comment and
comment-reaction families forgot activity whose *owner* the reader could no longer view (a
third person's block), but the pair itself was never checked: a blocked pair kept its
recommendations, co-watches and reactions. No caller acted on that, because
`_proactive_social_actors` re-checks visibility; the guard is for the next caller
(friend-activity eligibility, a reaction summary) that should not need to know. The original
is renamed `_proactive_affinity_unguarded`, not copied, so its body is exactly what was
reviewed. Pinned in `proactive-affinity-guard.test.mjs`. The repo's mutation harness does
not cover it: removing the block clause by hand fails three of those tests (checked when B1
was written, not automated).

**Lifting a block restores the history.** `blocks` keeps nothing once a block is lifted, and
`block()` deletes both follows, so a pair that unblocks and follows each other again gets
back whatever interaction is still inside the 90-day window. Recorded for a founder decision
(keep, or remember lifted blocks for 90 days).

**Reactions alone cannot reach 1.5.** The structure of the score sets a floor for any
"high affinity" threshold: a mutual follow is 0.5 and the reactions family caps at 1, and
reactions do not count towards reciprocity, so mutual follow plus any amount of reacting is
at most 1.5. A threshold strictly above 1.5 therefore always requires a comment,
recommendation or co-watch, which is what the spec means by meaningful interaction.

**Rollback of this migration.** Forward only, as everywhere (§T): a new migration that drops
the guard and renames `_proactive_affinity_unguarded` back to `_proactive_affinity`
(callers resolve it by name, so nothing else changes), and drops
`proactive_affinity_distribution`. Nothing reads either new function unless an operator does,
so there is no urgency attached to it.

**Choosing the threshold.** `proactive_affinity_distribution(sample)` (service role only)
scores a bounded random sample of mutual pairs between active accounts (50 to 20,000;
`tablesample bernoulli` on `follows`, oversampled four times, shuffled before the limit) and returns the mean, p50/p75/p90/p95/p99, the share at or
above 0.75, 1, 1.5, 2, 3, 4 and 6, and the share at the 0.5 baseline. It returns no pair, no
id and no individual value. Run it on staging and on production before setting the friend
threshold (B2), and record the result with the date:

```sql
select proactive_affinity_distribution(5000);
```

Its cost is one `_proactive_affinity` per sampled pair, and that has **not** been measured
at production scale yet: start with `proactive_affinity_distribution(500)` on staging, check
its duration against the statement timeout, then raise the sample. It is an operator query,
not something to run from a cron. The sample is shuffled before its limit, so it is not
biased towards the oldest follows (independent review of B1, 2026-11-11).

**Migration order with the other open work (2026-11-11).** This branch's migrations are
`20261028000100`, `20261028000200`, `20261031000100`, `20261101000100` (from #220, dated when
they were written) and `20261112000100`. The open Engine V2 PRs add `20261111000100` (#250)
and `20261111000200` (#251) (renumbered to `20261116000100` / `20261116000200` on `rec/v2-reconcile-1112`, then to
`20261122000100` / `20261122000200` on the wave-2 staging line; neither was ever applied), the reaction-summary draft #249 adds `20261110000100`, and the
IMDb import (rebuilt on this branch as `claude/imdb-import-on-254`) adds `20261113000100`.
The Engine V2 migrations define nothing this branch defines, so with them a fresh database
applies everything correctly in file order (checked: the A stack and this branch merged
together pass every DB test). The import migration shares one function with this branch,
`claim_push_batch`, reconciled below. If any of those newer migrations reaches an
environment before this branch does,
`db push` refuses the four older files until it is run with `--include-all`, after a
`--dry-run` that lists exactly this branch's files (the same procedure as
`letterboxd-production-promotion.md`).
**#256 and this branch both rebuilt `claim_push_batch` — resolved on `claude/imdb-import-on-254`
(founder decision 2026-11-11: #254 is the integration base, #256 is rebuilt on it).** There the
import migration is renumbered `20261113000100`, after every migration above, and its
`claim_push_batch` is this branch's two-argument function with the import's one change
(`import_started` and `import_failed` carry their payload, so push-sender can name IMDb). No
one-argument form is created, so exactly one `claim_push_batch` exists at every file boundary
(`security-before-proactive.test.mjs`). Merged anywhere else, #256 as it stood would recreate
`claim_push_batch(integer)` beside this branch's, and push-sender's
`rpc('claim_push_batch', { p_limit })` would match both: every push stops.
`docs/release/claim-push-batch-reconciliation.md` has the sequence.

## S. Staging application and Preview QA (do not run without approval)

Rewritten for the second tranche (Codex re-review): client version 2, four switches.
Updated 2026-11-11 for B1: five migrations, and the order notes in §R.1.

**Preconditions:** independent reviews with no open BLOCKER or MAJOR; the separate staging
migration-parity audit reconciled; staging credentials for the operator
(`npx supabase login`, or `BINGD_STAGING_DB_URL` for `scripts/ops`).

1. `npx supabase link --project-ref fjxhcbowoxuzulwirzyr` then
   `npx supabase migration list --linked`. Confirm staging has every migration on `main`
   applied (when B1 was written, the latest was `20261024000500`), with no drift.
2. `npx supabase db push --linked --dry-run`, then without `--dry-run`. Applies
   `20261028000100`, `20261028000200`, `20261031000100`, `20261101000100` and
   `20261112000100`, nothing else. If a `20261111…` migration is already applied there, the
   CLI asks for `--include-all` (§R.1); the dry run must still list exactly these five.
   Re-run `migration list`.
3. `supabase functions deploy push-sender` (goal, proactive and season copy), **after** the
   migrations. It must be live before `proactive.push_enabled` is ever turned on: it sets the
   Expo `expiration` from `deliver_by` (§E).
4. **Inertness, all four switches.** `select proactive_status();` shows
   `generation_enabled`, `push_enabled`, `resurface_enabled` and `season_enabled` all
   `false`, and no candidates. `select release_status();` healthy, `release_notifications` 0.
   `select push_drain_status();` healthy. A staging social activity and a manual
   `select _proactive_tick();` create **no** proactive candidate, inbox row or outbox row.
5. `select schedule_proactive_notifications();` then confirm the job in `cron.job`.
6. Publish a **Preview** OTA from this branch (staging backend). Relaunch the QA device and
   confirm its token reports `device_tokens.proactive_version = 2`. Keep a second QA device
   on an older build (version null or 1) on the same account, for the multi-device check.
7. `generation_enabled` → `true` only. Inspect social and theatrical inbox rows and the
   ledger (`proactive_summary`). Seasons and resurfacing still create nothing.
8. `push_enabled` → `true`, with `season_enabled` and `resurface_enabled` still `false`.
9. Device QA, on staging accounts from `staging-qa-inventory.md`:
   - **Social:** account B (mutual with A) ranks a film on A's Watchlist. A's inbox shows one
     row, no push. Account C ranks it too. At A's next 17:00–20:00 window, one push names B
     and C. Tap opens the title. A fourth friend updates the inbox and sends no push.
   - **Affinity:** A comments on C's activity and not B's; with two friends in each of two
     clusters, the cluster and the names A interacts with win; with no interactions, the older.
   - **Theatrical:** watchlist a film within 7 days of its US release. After the next
     evaluate and proactive tick, the inbox row appears, then the evening push ("Opens …").
   - **Seasons, with explicit staging fixtures** (staging cannot prove source reliability):
     turn `season_enabled` → `true`, **then force a fresh read of the series** (set its
     `release_subjects.next_check_at` to now and let the refresh run, or call
     `release_observe`): the six-hourly post-release cadence applies only while the switch is
     on, so a release observed before it was flipped is next read days later and the 12-hour
     read-age check silently refuses it (Fable re-review, MINOR). For a series with a season
     released today on staging, write a verification row by hand
     (`proactive_season_availability`, US, today, 24h);
     confirm an account that saved the series gets the inbox row and the evening push
     ("Season N is now available in the US."), tap opens the season, a caught-up account
     without a save gets it too, and an account only behind gets nothing. Delete the
     verification and confirm the row disappears. Then `season_enabled` → `false`.
   - **Resurfacing, separately:** turn `resurface_enabled` → `true`; an account with a
     Watchlist and no other proactive push this week gets one push in the window, with no
     inbox row. Then `resurface_enabled` → `false`.
   - **Late recovery:** with a candidate `selected`, stop the drain until after 20:00 local
     (`unschedule_push_drain()`), then reschedule it. Confirm no push arrives and the
     candidate ends `expired / outside_window`.
   - **Goal:** complete a goal and get the "You hit your … goal 🎉" push.
   - **Multi-device:** the social push arrives on the version-2 device only, never on the
     older build on the same account. A reactive follow push arrives on both.
   - **Reactions default:** a fresh staging account gets no reaction notification; one that
     turns Reactions on does.
   - **Settings:** nine switches and no section masters; Watching › Watchlist & discovery
     shows. Turn it off and the next social activity creates nothing.
   - **Permission card:** all three states. Deny in OS Settings, return, see "Open Settings".
   - **Kill switches:** `push_enabled` → `false` with a candidate selected and unclaimed:
     `suppressed / kill_switch`, and a reactive follow push still arrives.
     `season_enabled` → `false` with a season selected: `suppressed / season_disabled`.
   - **Telemetry:** taps appear in `notification_opens`; `proactive_summary` and
     `proactive_attribution` read sensibly. Record tick duration from `proactive_status`
     against the app role's statement timeout (the affinity cost gate, §R).
10. Leave staging with `season_enabled` and `resurface_enabled` `false`; generation and push
    as the founder decides.

## T. Production rollout and rollback (do not run without approval)

**Rollout** (each production step is founder-only under `AGENTS.md`):

1. Founder approval of the reviewed PR, then merge.
2. Production `db push` (`--dry-run` first): the five migrations listed in §S, with
   `--include-all` only if a newer migration is already applied (§R.1). **All four switches are false, so nothing
   proactive is created and nothing is sent.** Verify with `select proactive_status();`
   (all four `false`, no candidates) and a count of zero `watchlist_social` /
   `theatrical_release` / `season_premiere` notifications. The Reactions default changes at
   this step, and is not behind any switch.
3. `push-sender` deploy, after the migrations. **This activates the `goal_completed` push
   fix immediately** (a reactive fix, §N), independent of every proactive switch.
4. `select schedule_proactive_notifications();` (the tick runs and finds nothing to do).
5. Production OTA from the merged commit, for the 1.1.0 runtimes (and a second publish from
   a 1.0.1 tree if 1.0.1 installs are to receive it, per `production-state.md`). Watch
   adoption as `count(*) filter (where proactive_version >= 2)` over live `device_tokens`.
6. **Not before B2** (see §K, Generation): `generation_enabled` also starts
   `watchlist_social`, which qualifies on mutual follow alone today. After B2 and a staging
   pass: `generation_enabled = true` → validate production candidates and inbox rows →
   `push_enabled = true` when push QA is ready (social and theatrical pushes begin, to
   version-2 devices only, tonight-or-not-at-all).
7. **`season_enabled` and `resurface_enabled` stay `false`.** Each is a separate later
   decision: seasons after §Q's gate (independent review, the shadow reliability review,
   market evidence); resurfacing after push has been observed.
8. Watch `proactive_status()`, `proactive_summary` and push-drain health daily for the first
   week.

**Rollback, in order of reach:**

| Want to stop | Do | Effect |
|---|---|---|
| Proactive pushes, now | `update app_config set value = 'false' where key = 'proactive.push_enabled';` | Queued proactive jobs are dropped at claim. Reactive is untouched |
| Resurfacing only | `update app_config set value = 'false' where key = 'proactive.resurface_enabled';` | No new resurfacing candidates; social and theatrical continue |
| New proactive inbox rows too | also `update app_config set value = 'false' where key = 'proactive.generation_enabled';` | Social trigger and collectors write nothing |
| The scheduled tick | `select unschedule_proactive_notifications();` | Pending candidates expire on their own clocks |
| A bad `push-sender` | redeploy the previous version | The previous sender ignores `goal` / `proactive`. Goal pushes go back to being dropped, and proactive jobs (actorless, with no branch in the old copy) are dropped too. Switch proactive push off first so candidates are not marked `sent` for pushes that never go |
| The schema | a forward migration only | Existing migrations are never edited. The tables are additive; the rebuilt `claim_push_batch` / `my_notifications` / `release_status` / preference gate would be restored from their previous bodies by a new migration |

## V. Follow-ups, not in this change

- The global "Turn all off", with the settings regroup (§C).
- Season-premiere delivery (decision E), which can reuse this ledger unchanged.
- Expo receipt polling and per-token retry.
- Wiring or deleting `push.delivery_enabled` (#119).
- An "Out now for you" shelf (`release-awareness.md` §G4).

### Hardening debt from the first independent review (Fable, 2026-10-28), deferred by the founder

These are recorded, not fixed, deliberately:

- **MINOR 5: a stuck `selected` carrier.** An edge case where a candidate can remain
  `selected` (with its outbox row or carrier notification) without being claimed or
  settled. `proactive_status` surfaces it as `selected_not_sent` after 15 minutes, and the
  claim-time timeliness rule means a late claim can never send it. Its row is not yet
  settled automatically. **The at-most-once change does not resolve this**: it governs a
  candidate that *was* claimed, and this one never is. While stuck it still counts as
  `selected`, so it occupies that reader's local-day slot and one of their two weekly
  pushes without having been handed over. That costs at most a missed push, never a
  duplicate.
- **MINOR 6: tick lock duration.** The tick holds its per-reader advisory locks inside one
  transaction across collection and arbitration. A finer-grained transaction structure
  would shorten them.
- **The review's NICE items**, as listed in that review.

### Deferred by the founder from the second review round (Fable + Codex, 2026-10-28)

- Lock-duration optimisation (MINOR 6 above).
- The social inbox row's copy after the title leaves the Watchlist (cosmetic: the row
  stays, and the push is already suppressed `not_on_watchlist`).
- Guidance for future imports and backfills beyond what §G documents (the trigger ignores
  activity older than a day and anything written during an import).
- `mark_notifications_read`'s count includes hidden `watchlist_resurface` carrier rows.
- The remaining NICE findings.
