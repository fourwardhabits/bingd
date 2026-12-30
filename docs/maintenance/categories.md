# Adding and repairing discovery categories

Use this for the Search grid and the category detail route. A **category** is a named selection rule. A **shelf** is the titles it returns for a viewer. Browse Genres, trending, and the personalized For You page have different inputs. [Evidence labels, replay rules and register access](../README.md#evidence).

## What is shipped

The [editorial list](../../src/features/search/editorial.ts) includes [additions](../../src/features/search/additions.ts). The current selection has 145 curated shelves with 2,321 placements, plus five activity rules. Verified from the compiled inputs, EV-C4. The collection lengths are 34 × 15, 78 × 16, 31 × 17 and 2 × 18. These are counts of placements, not distinct works across the catalogue. The older static sets in [categories.ts](../../src/features/search/categories.ts) do not describe the full grid.

[Launch ordering](../../src/features/search/category-order.ts) rotates independent pools with a turn saved between launches. Preserve the first order shown within a session. The eight slots aim for two eligible activity, two `genre-pick-`, one `crossover-` or named blend and three themes. Avoid repeated covers and IDs. Unavailable slots draw themes. Reopening a detail is not a new launch.

[The reader](../../src/features/search/use-search-category.ts) requests movie and series rows separately from `media_items`, rejoins by kind and TMDB ID and keeps listed order in the refreshed client. Only the legacy path uses cached For You weights to reorder known matches. A missing weight is not a predicted score. Curated lists render available posters up to 21. Zero available is an empty result. A failed read still needs retry.

The server derives `ranked-this-week`, `crowd-favorites`, `saved-this-week`, `back-in-rotation` and `on-repeat` through `discovery_v2`. Preserve its visibility and eligibility filters. The client discards missing posters and duplicate or missing internal IDs, caps at 21 and omits an activity shelf below 15. Never pad it with unrelated titles.

## What the earlier batches establish

| Evidence | Finding |
| --- | --- |
| EV-A1, verified kit contents | 45 curated and five dynamic concepts. GPT, Claude and Gemini involvement is reported in the kit. Its eight-title minimum and prototype activity cutoffs are historical. Art came from TMDB. |
| EV-A2, verified handoff | 50 additional editorial selections of categories, 483 placements in that batch. The handoff describes a total of 145 curated and five live. The intermediate selection transcript is unknown. |
| EV-A3, EV-C4, verified | Preview 24 revised title sets while retaining route IDs. The shipped files are the canonical selections. |
| EV-C5, reported | Missing local metadata caused an apparent connection failure. The earlier report counted 147 records across 57 shelves. Original per-lane query output is unavailable. |

## Make a new category

**Worked example, reconstructed.** To add a shelf about individual competition, search the existing definitions before creating an ID. This concept already exists as *One More Round*. Use its row in [editorial.ts](../../src/features/search/editorial.ts) as the schema example. Include an individual race, match or contest as the main story. Reject titles where a team season or coaching story dominates. Keep series typed as series. If the proposal only adds a new film to this existing theme, update membership under the stable ID. For a genuinely different idea, use a new ID and apply the same checks. This example explains a decision rule without attributing it to the original prompt.

1. **G · Editorial brief.** Define an audience, one testable inclusion criterion and exclusions. Check nearby concepts and covers. Use the replacement prompt below. Reject vague pitches or titles selected by keyword alone. Keep the owner’s approved wording and all rejected variants in the private batch record.
2. **D · Resolve titles.** For each suggestion, independently check provider record, original title, year, movie versus series and edition. Save the verified pair plus year and rationale in the working list. No guessed IDs or season substitutions. Resolve duplicates within each shelf and inspect overlap with existing shelves. The UI input records title, kind and positive ID. Year belongs in the review record.
3. **R · Select a matching backdrop.** Use existing provider art for a member of the shelf, record the provider path, verify the crop at phone width and keep the app attribution. Check that no other visible card uses it. Do not synthesize posters.
4. **D · Prepare a change.** Use a unique, stable lowercase slug, decide its pool, add title, description, backdrop and ordered rule to the relevant source array. A genre or blend prefix affects rotation. Check [category routing](../../app/search/%5Bcategory%5D.tsx), [ordering tests](../../src/features/search/category-order.test.ts) and [reader tests](../../src/features/search/use-search-category.test.ts). Update fixtures deliberately if counts change.
5. **D · Check supply.** From the repository root run `node scripts/check-curated-catalogue.mjs` with Node 24. This prints a read-only SQL report. It does not contact a database. The owner or authorized operator should run the report separately in staging and production during a future approved rollout. For each, the acceptance condition is **zero result rows**, per [the script](../../scripts/check-curated-catalogue.mjs), EV-C4. Save date, lane and aggregate result. This test alone cannot catch the wrong remake or a broken image URL.
6. **R · Review.** Check the title grid at small and large text sizes, poster loads, first and last titles, title destinations, back navigation, loading, retry, partial and empty states. Confirm privacy with a synthetic ineligible activity case. Stop for review with the proposed diff and evidence.

### Replacement prompt, reconstructed

> Propose three distinct bingd shelves for [audience or occasion]. For each, give a short conversational title, a one-sentence invitation, a concrete inclusion rule, exclusions and 18 ranked candidates. For each candidate give title, year, movie or series, why it belongs and any uncertainty. Avoid weak matches, confusing editions and duplication with [existing shelves]. Suggest a lead title for the backdrop. Leave identifiers blank for provider verification. In a second pass remove the weakest three matches and explain each removal.

Reject any list with fewer than 15 defensible matches, incorrect editions, an ambiguous theme, duplicated identities or an unsupported claim. Have a human review inclusion before expanding. Model, effort, original prompts and exact timings remain unknown. Use [the replacement rule](../README.md#evidence) with one genre, blend and theme example.

## Walkthrough and rollback

Trace *A Bad Feeling* from the additions file to `crossover-a-bad-feeling`. The script emits 16 signed IDs for this blend. Compare *One More Round* at `genre-pick-one-more-round` with 17 including two series. In the SQL only, a negative number denotes a series. In the source the IDs stay positive. Compare the provider record and year for each new choice before relying on the report. Exercise a missing poster and confirm the remaining titles still render. An actual query failure must reach retry. Verified against the current sources and change `6381313`.

Seeded Wikidata titles do not guarantee a poster. TMDB enrichment changes provenance and the applicable refresh and retention rules. See [catalogue lifecycle](../../README.md#the-catalogue-starts-as-wikidatas-and-is-enriched-by-tmdb) and [provider reference](../reference/tmdb-integration.md). Investigate kind, ID, expiry, refresh failures and missing paths first. Use the approved ingestion path for missing public data. Never overwrite a valid record to make a count pass.

| Change | Staging then production | Recovery |
| --- | --- | --- |
| Label, copy, members, provider cover path or ordering | Validate both catalogues, then compatible client update. Local native resources require a fingerprint decision. | Restore prior source selection and cover. Use an authorized compatible release. |
| Missing or expired catalogue row | Separate reviewed provider repair, then repeat coverage checks. | Stop the repair, preserve good rows, compare prior provenance and recheck. |
| New activity behavior | Review database function, permissions and privacy first, then compatible reader. | Suppress the affected card, retain old clients’ contract and use a reviewed forward correction. |
| Rename or retirement | Keep the ID for a rename. For removal, check incoming routes, saved links and analytics references. Keep an alias or graceful fallback before removing discovery. | Restore the prior ID and order. Never recycle its history for a new idea. |

The release operator follows the [lane and approval rules](../README.md). No content change authorizes a deployment.
