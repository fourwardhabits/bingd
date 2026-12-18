# B403R — a review for each watch (R) and the rewatch refresh hold (P)

Base: `edecfd6` (#403 head). Working branch only: no PR, no deploy, no switch change, no
migration applied anywhere but the local PGlite harness. Search, Similar and
`tmdb-adapter` are out of scope for this branch.

Recorded before the first product edit, as the challenge asked.

## Stale assumptions traced (code as of `edecfd6`)

| Assumption in code | Where | Why it breaks the Dec 18 rule |
|---|---|---|
| A title has **one** review: `user_media.note`, unique `(user_id, media_item_id)` | `20260813000500_collection.sql:107`, `save_note` | B and C need their own text, visibility and spoiler flag |
| A watch's note is **owner-only by schema** | `watch_events.note` (`20261014000100`), `WatchDetailsRows.tsx` `kind: 'watch'` | B must be shareable without becoming A |
| *Share as a review* in the watch editor **replaces** the title review via `save_note`, after a Replace prompt | `WatchRow.tsx:425-448`, `app/title/[id]/history.tsx:283-404` | "no replacing another" |
| A review card's score is the **live** ranking score | `title_reviews_v2` (`20260911000200`), `score_for(rankings …)` | A would read 9.1 after B's re-rank |
| A review card's reactions are those of the **latest** `title_ranked` post | `title_reviews_v2` `latest` lateral | A's reactions would switch to B's post |
| Helpful votes key on `user_media.id` only | `review_helpful_votes` (`20260911000100`) | B needs its own Helpful |
| The rewatch log refreshes everything at once, before its re-rank opens | `app/title/[id].tsx` `LogAnotherWatchSheet onSaved` → `invalidateAfterCollectionChange` | the burst the first log already holds (`open-first.ts`) |

## Decisions

1. **One collection ranking per title is kept.** No per-watch ranking is introduced.
2. **Per-watch review = the watch's own note, made shareable.** Additive columns on
   `watch_events`: `note_visibility` (default `private`), `note_has_spoilers` (default
   false), `note_shared_at`. Every existing watch note stays private; nothing is copied.
3. **A keeps its row and its id** (`user_media.id`), so its Helpful votes, comments and
   reactions stay where they are. A nullable `user_media.note_watch_event_id` anchors A to
   a watch **only when unambiguous**: exactly one viewing recorded at or before the
   review's last write. Ambiguous or unranked/standalone reviews stay unanchored and read
   as today.
4. **A card's score is the score recorded for its watch**, never invented:
   `ranking_placements.score` for that `watch_event_id` (not a correction), else the
   rewatch post's own `payload.score` (as `feed_watch_scores`), else, for the earliest
   viewing, its `first` placement. If none exists the card shows no score. An unanchored
   title review keeps the live score (today's behaviour).
5. **A card's reactions/discussion are its own post's**: a watch review reads the post
   whose `payload.watch_event_id` is that watch; the title review reads the latest post
   that is *not* a rewatch post.
6. **Helpful for a watch review** is a new deny-all table keyed `(watch_event_id, user_id)`
   with one writer, `set_watch_review_helpful`, using the same `can_view_profile`
   predicate and the same "no such review" answer for private, blocked or missing.
7. **Sharing is explicit, per viewing, in the log sheet and in the editor**, off each time
   they open. It never writes `save_note`. The Replace prompt goes.
8. **Older clients:** `title_reviews_v2`, `public_notes`, `feed_watch_scores`,
   `save_note`, `log_rewatch_with_details`, `set_watch_details` keep their shapes. New
   reads are new functions (`title_reviews_v3`, `watch_reviews_for_posts`, …).
   `title_reviews_v2` gets the same score and reaction anchoring (decisions 4–5), shape
   unchanged.
9. **Reversible:** a rollback script drops the new functions, table and columns; no
   existing column changes type or meaning.

## Added checks (each written failing first)

### Database (PGlite harness, real migrations, `asUser` roles)

- R1 A new watch note is private; another account, a follower and a blocked account read
  nothing of it through any read.
- R2 Sharing B (watch 2) leaves A's text, id, spoiler flag, Helpful count and reactions
  unchanged.
- R3 After B's re-rank to 9.1, the title list shows A with **10.0** and B with **9.1**;
  `title_reviews_v2` shows A with 10.0 too.
- R4 C (watch 3, private) never appears in `title_reviews_v3`, profile or feed reads for
  any other account; it appears to the owner only through the owner's own reads.
- R5 Spoiler flags are per review: A spoiler, B not.
- R6 Each card's reaction count is its own post's; reacting to B's post does not change
  A's count.
- R7 Helpful on B: counted on B only; refused identically for private, blocked, missing;
  own review refused.
- R8 Retracting B (private again) removes it from every non-owner read; its votes are kept
  but not exposed; re-sharing restores the same id and count.
- R9 Backdating B moves its watch number, not its text, score or id; A unchanged.
- R10 Editing B's text keeps its id and votes; an empty note cannot be shared.
- R11 Retry/replay of share or log with the same operation does not duplicate or flip.
- R12 Deleting watch 2 removes B and its votes; A and C untouched.
- R13 Legacy: a single-viewing review is anchored; a review last written after a second
  viewing is not; an unranked title review keeps its live (null) score.
- R14 Blocks: a blocked or blocking account sees no watch review either way.
- R15 Grants: new functions are not executable by `anon`; the new table is deny-all.
- R16 Rollback script applies cleanly after the migration and the old reads still work.

### App (Jest, React Native Testing Library, mocked network only)

- R17 Log another watch: the share and spoiler switches are off on open; on, the log sends
  sharing for that new watch; off, nothing is shared.
- R18 Watch editor: sharing writes the watch's own sharing, never `save_note`; no Replace
  prompt.
- R19 Title preview and See all: two cards from one author, each with its own text, score
  (10.0 / 9.1) and Helpful; the owner's pin shows their own.
- R20 Feed: B's post shows B's text, A's post shows A's text; a private C post shows no
  text.
- R21 Profile reviews: A and B both, C absent for others.
- R22 Owner's watch history shows both public and private notes with their share state.
  (Dec 18, blocker found in `a4d2fb02`): the title review A is drawn on the watch it is
  anchored to even when that watch has no note of its own, labelled "Your review · Public ·
  Spoilers"; B "Your review · Public"; C "Private note". A beside a personal note on the
  same watch: both labelled, the watch editor holds only the note, saving it writes
  `set_watch_details` alone. *Edit review* opens the title's own composer (`save_note`).
  An unanchored A is drawn on no watch; a failed `user_media` read draws the watches as
  before. Read from the owner's existing `user_media` select, no request per watch.
- R23 Switches: native, labelled, ≥44 pt touch target, text scales, contrast unchanged
  (reuses `WatchDetailsRows` share controls).
- R24 (verification repro, Dec 18) Viewings recorded in one transaction tie on
  `recorded_at`: the title review's own anchored watch breaks the tie, so A keeps its
  score, post, reaction, Helpful and "1st watch" even when its id sorts last. A tied
  viewing with no post of its own never takes A's post or score. With no anchor the first
  watch is unknown (null) and no tied viewing claims the first placement or legacy post.
  A distinct earlier recording still wins whatever its date (backdating preserved).
- R26 Deleting A's watch never gives a surviving B (with no placement or post of its
  own) A's first score, post, reactions or Helpful: a first-watch asset made before a
  viewing was recorded is not about it. A keeps its post, reaction and Helpful.
- R27 `title_review_count` counts what the list shows (title and shared watch reviews,
  `_public_reviews`, same visibility and blocks). Same signature.
- R28 `set_watch_details(…, p_expected_note)`: the note the editor opened on ('' for
  none), compared under the row lock; a stale device gets 55000, nothing written, so its
  following share fails too. An installed client sends none and is applied as before.
- R29 A shared first viewing's review reaches the first ranking's post, which names no
  watch (`_watch_post`), through `watch_reviews_for_posts`.
- R30 Title page: Edit on your own watch review (See all) routes to
  `/title/:id/history?edit=<watch id>`; Watch History opens that watch's own editor, with
  its own text, once its rows load; a watch that is not there opens nothing. The editor
  sends the note it opened on with its details (R28); a conflict keeps the draft, writes
  nothing and shares nothing. The feed asks once per page for its posts of one viewing
  (rewatch and first ranking) and fills a first post only where there is no title review.
- R25 Reporting a shared watch review resolves its author (`report('review', watch id)`);
  a private viewing answers exactly like a missing one (P0002), and your own is refused
  (22023). Rollback restores 20260929000100's `report()` verbatim; filed reports stay.

### P — the rewatch refresh

- P0 Baseline recorded before change: count of query invalidations issued by the
  rewatch log before its re-rank's first comparison (test counts `invalidateQueries`).
- P1 After: zero invalidations before the first comparison.
- P2 Released **once** on: placement (superseded by the placement's own refresh +
  narrow remainder), Close, back, cancel, an uncertain save, an error, unmount, or the
  ceiling if no session takes it.
- P3 A failed or uncertain log still refreshes (today's guarantee kept).

P result (title page rewatch → re-rank, `TitleScreen.test.tsx`, "B403R P"):

| | before (`edecfd6`) | after |
|---|---|---|
| `invalidateQueries` before the first comparison | **31** | 0 |
| title refreshed when the re-rank places | 2 (log + placement) | 1 (placement; the held one superseded, other ranked pools only) |
| Close mid-comparison | already refreshed | held refresh runs once |
| uncertain or failed save | refreshed at once | refreshed at once (unchanged) |

## Gaps known at the start

- No live staging read of review rows (anon role only); all R checks are local.
- Activity: will check which surface renders review text before claiming it.

## Where it stands (Dec 18)

Covered, each red first: schema and RPCs (`watch-reviews.test.mjs`, 36), watch history
editor and card share, Log another watch share, title preview and See all (v3 with v2
fallback), feed, activity detail and an actor's activity (one `hydrate`, so one change),
profile Reviews (v2 with `public_notes` fallback), reporting a watch review, the
recorded_at tie (R24), and P.

Still open:

- Not run: the full jest and DB gates (targeted suites only, as asked); Deno adapter
  tests; any device or staging run. The migration has not been applied anywhere.
- `RankingBatchSheet` still reads `public_notes`: a sitting ranks first placements, so
  its rows are title reviews, never a watch review.
- A watch review's comments are its post's comments (`feed_event_id` from `_watch_post`).
  A shared watch with no post of its own (an imported viewing) has none to comment on.
- `feed_watch_scores` (20261014000100) is unchanged; R24's tie rule lives in the new
  helpers only.
- Reports filed on a watch review name a `watch_events` id under subject `review`;
  whoever reviews reports in the dashboard should look it up in both tables.
