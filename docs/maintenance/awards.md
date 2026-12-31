# Extending the awards catalogue

The current catalogue contains 100 families, 300 earned tiers and 400 PNGs. A track or family has one stable key, three earned tiers and four image states. An unlock is a persisted award at a specific goal version. A progress count can change independently. [Evidence, replay and substitution rules](../README.md#evidence).

## Which source answers which question?

| Source | Role |
| --- | --- |
| [awards.json](../../src/features/awards/v2/awards.json) | Active identity, tier keys, names, order, metric and historical targets. Preserve legacy keys. |
| [goals.json](../../src/features/awards/v2/goals.json) and [model.ts](../../src/features/awards/v2/model.ts) | Active version 3 targets, compound criteria and displayed progress. Older books still have a fallback. |
| [assets.ts](../../src/features/awards/v2/assets.ts) and sibling `icons/` | Active static requires for locked, bronze, silver and gold. No network image lookup. |
| [Database goal migration](../../supabase/migrations/20261230164417_award_goal_families.sql) | Server counts, per-tier threshold version, prior thresholds, eligibility, revocation, unlock activity and book reads. |
| [Sender copy](../../supabase/functions/push-sender/award-copy.ts) and [announcement](../../src/features/awards/announcement.ts) | Match copy to the earned event's version. Exclude private evidence from social surfaces. |
| [Legacy badges](../../assets/awards/BADGES.json), [tracks](../../src/features/awards/tracks.ts) and [old mappings](../../src/features/awards/badges.ts) | Earlier cut rectangles, track rules and images. Preserve for compatibility. Never use these thresholds as the current catalogue. |

## History and recovery

- **EV-A0 · verified.** The 20-track era had 10 illustrated tracks and 10 emoji treatments. The recovered founder-supplied JPEG is 1408 × 768. In an isolated temporary folder copy it to `00 Brand SVGs/badges.jpg` and use the original script with its dependency. All 30 PNGs and the cut manifest matched the repository byte for byte. The image-generation run itself is unknown.
- **EV-A1 · verified files, reported model family.** The first 50-family kit includes five original WebP sheets attributed to Gemini, five normalized review sheets and 200 transparent images. Two families per row, three earned states per family. A simplified low-contrast bronze derivative supplied locked art. The last sheet was lower resolution. The kit describes independent GPT, Claude and Gemini concepts. It gives no exact run-level version or effort. The prototype's order and identifiers changed. 172 of its files match at the same path. A content search across names identifies 184 identical shipped files.
- **EV-A2 · verified handoff.** The expansion to 100 families used an intermediate ticket treatment. **EV-A3 · verified** Preview 24 replaced the additional 50 with illustrations. All 400 shipped files match that candidate's patch. Use the private image ledger for individual hashes. The original generative sheets for the later artwork remain unknown. Never back-assign a sheet by current position.
- **EV-A4 · verified change.** The December recalibration supersedes the draft target proposal. The [release record](../release/production-2026-12-30-award-goals.md) records retention. The earlier 20-track live-computation caveat in `tracks.ts` predates the persisted unlock model.

### Script inventory

All four live in [scripts/awards](../../scripts/awards). The legacy tools are useful for reconstructing that batch only.

| Script | Status and safe use |
| --- | --- |
| `build-badges.mjs` | Legacy extraction. **Clears its output directory.** Only in a disposable copy. Detects ink columns, associates small detached marks, separates captions, pads tiles and records crop rectangles. |
| `contact-sheet.mjs` | Legacy visual review. Inspect all tiles for stray labels, lost edges or specks. Do not use the old tile layout for new sheets. |
| `genre-ladder-report.mjs` | Active diagnostic for simulated breadth on the seeded catalogue. Run `node scripts/awards/genre-ladder-report.mjs --samples 20000 --json`. It does not estimate actual time to unlock or implement every current metric. |
| `genre-ladder-report.test.mjs` | Active simulation regression suite. Run `node --test scripts/awards/genre-ladder-report.test.mjs` without adding a package script. |

## Work one family from idea to review

1. **G · Design.** Specify a unique key, player action, qualifying unit, exclusions, reversals, three titles, image motif and disclosure risk. Compare existing concepts. Reject any criterion that needs a private fact in the public announcement or cannot be counted reliably.
2. **D · Calibrate.** Decide distinct titles versus watch events, season versus show, duplicates, import behavior, deletion, hidden/private actions and timezone boundaries. Simulate feasibility first. For real activity, an authorized operator can compare anonymized aggregate milestones privately. Separate initial backlog entry from subsequent viewing, time since signup and censoring. A small sample of high-volume users cannot establish how long casual users take. Publish only the method and targets until the owner establishes a reporting minimum. Keep query inputs and all user-level results private.
3. **G · Artwork.** Supply approved art references, tier names, order, pose and one motif. Record exact prompt, reference hashes, attempt, tool, model, effort and selection. Ask for separate families with ample gutters, no captions inside tiles and the same silhouette across tiers. Reject lookalike motifs, accidental letters, cropped outlines, inconsistent tier colors and indistinguishable small icons.
4. **R · Normalize.** Keep a source-to-family row map. Crop with breathing room, remove background spill, center consistently and export transparent 256 × 256 PNGs. Keep bronze warm, silver cool and gold full color. Desaturate and compress highlights for locked. Check the actual component for lock overlays. Inspect small notification size, album, large celebration and dark/bright backgrounds. Verify no clipped alpha edges. Store static requires for all four states.
5. **D · Wire.** Add the stable track and tier keys to the catalogue and active goal data, then implement the metric, threshold evaluation, authorization and version-aware messaging. Check the album, strongest earned tier, ordered pins, actor visibility, streak treatment, inbox and digest. Never reuse an old ID. A pin refers to a family. Up to five earned pins are shown in order and remaining slots fill from earned families.
6. **D · Verify.** Exercise below, at and above every threshold, simultaneous actions, import replay, removal and re-earning, blocked viewers and rollback. Include [goal display](../../src/features/awards/v2/goals.test.ts), [database goals](../../supabase/tests/award-goals.test.mjs), [revocation](../../supabase/tests/award-revocation.test.mjs), [sender parity](../../src/features/awards/award-push-copy.test.ts) and legacy [parity](../../src/features/awards/awards-server-parity.test.ts). Review the proposed change with the owner before rollout.

### Replacement prompts, reconstructed

> Propose five distinct awards for [activity]. Give a stable slug, three memorable tier names, a one-line measurable rule, a unique visual motif and a failure case. State what counts after import, rewatch, edit or deletion. Reject ideas that imply private activity. Compare them with [existing catalogue] and recommend one.

> Using [approved style references] make a clean illustration sheet for [ordered motifs]. Place two families per row. Give each three aligned treatments, bronze, cool silver and joyful full-color gold. Keep the same recognizable shape, rounded outlines, generous empty gutters and no text, borders or labels. Avoid cutoffs and keep the smallest detail legible at icon size.

Use the [model substitution test](../README.md#evidence) with a single object, a character and a complex motif. The historical generation settings are unknown.

## Goal changes, delivery and recovery

Start with equivalent difficulty within a family. The current genre ladder is 10/75/200, double bills 5/40/100, world cinema 5/30/100, ordinary runtime tracks 10/40/100 and `settle-in` 5/20/60. For a new metric round to sensible increments of five, ten or fifty depending on scale. Keep early wins attainable, silver a sustained interest and gold a specialty. No calendar lock or promised year of completion.

### Worked example · Movie Muncher

Trace `movie-muncher` from position 1 of the Watching group. Its striped popcorn tub appears as four files under [icons/movie-muncher](../../src/features/awards/v2/icons/movie-muncher). Check locked, bronze, silver and gold entries in `assets.ts`. The catalogue’s tier titles are Small Pop, Extra Butter and Popcorn Royalty. The sender’s family record uses the metal-tier display mode. Preserve both mappings.

In `_award_counts_v2`, the `films` input counts movie rows for the viewer. A rewatch creates another watch event but adds no second copy to this input. A season counts separately. The compound Two Screen Life goal also consumes the movie count, so test it when changing this metric.

The [versioned migration](../release/production-2026-12-30-award-goals.md) moved Movie Muncher from 5/50/300 to 5/100/500. A synthetic viewer who already earned silver with 60 retains it. A new viewer with 60 has bronze and needs 40 more for silver. If underlying qualifying activity is removed, evaluate the original unlock with its original rules. A new unlock uses current rules. A goal change itself must never replay the feed, notifications or pins.

For another increase, preserve the prior thresholds and per-unlock version before changing defaults. The existing migration guards exactly 300 tiers. A catalogue expansion needs a newly reviewed expected baseline. Do not overwrite a previous version or assume one prior column covers every future version. Keep old and new books readable. Validate counts, compound goals, tier labels and server eligibility in staging, then seek separate authorization for production data, sender and compatible client steps. Verify [lane differences](../release/production-state.md). Roll back compatible presentation changes separately. Stop new messages on a mismatch, preserve existing rows and use a reviewed forward fix for database errors. Retire by hiding new earning opportunities while keeping past unlocks, deep links and pins readable.
