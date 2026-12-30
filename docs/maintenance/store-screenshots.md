# Replacing the six store screenshots

The editable template survives in historical Git references. It is separate from the website renderer and the social banner. Use the exact revisions below in an isolated, private checkout. Do not copy raw screenshots or an entire historical branch into main. [Evidence labels and access](../README.md#evidence).

## Recovered production method

| Stage | Evidence and decision |
| --- | --- |
| Earlier live listing · reported | [Website shot script](../../web/shots.mjs) records the earlier `04-social` display-name and avatar blur. The complete first release export and first publication date remain unknown. |
| November 9 · verified | EV-S1 has 15 Android captures and the original Cursor brief, old thumbnails and a rejected interim layout. EV-S2 has the approved six-card ZIP. Preserve the real conversation inset. The selected early comparison showed the score result in front. |
| November 9–11 · verified | [PR 245 source](https://github.com/fourwardhabits/bingd/tree/a250048512eb18716146df53fa24b0dda18fd86c/store-assets/listings/2026-11-09-revision) preserves v1, v2 and v3. V3 retained v2 phone geometry and changed copy and upload order. The later comparison uses one main screen. Position six uses the balanced option. |
| November 19–27 · verified | [PR 326 renderer](https://github.com/fourwardhabits/bingd/tree/84e278af99c9e8cd38cec35255f0008d6cb5d610/store-assets/listings/2026-11-19-refresh) and EV-S3 final manifest agree on all 18 exports. Card 03 retained the approved Nathan for You layer when the proposed alternative was unavailable. A file name or a draft PR alone does not prove store publication. |
| December · verified intake | EV-S4 holds 19 future candidates. Keep the movie-night replies together. Recapture Group Picks without a score on an unseen title, current review controls, streak art and correct awards. Review any collection, category or For You substitution with the owner. No layout or website change follows automatically. |

PR 245 identifies Cursor agent work. PR 326 identifies Claude Code. The owner reported Cursor with Opus, Gemini copy help and Grok coordinating later Cloud Agents. Those statements do not identify exact generation versions or reasoning effort. The private register separates the original brief from replacement prompts, iterations, tool settings and acceptance records.

## Which file belongs in each position?

Use the `manifest.json` position and `cards.mjs` mapping. All six were derived from supplied app captures. Account identity and whether each dataset was real or fictional are unverified. Treat them as real. No account names belong in the production log.

| Position | Source ID and layout | Review on a replacement |
| --- | --- | --- |
| 1 Collection | `01-movies-tv`, Movies main and TV inset | Keep both scores and selectors legible. No identifying text visible in the reviewed export. |
| 2 Head-to-head | `02-head-to-head`, comparison capture | Both choices visible, no result phone in the final version. Inspect chrome and background. |
| 3 Friends | `03-friends`, Feed and earlier comments inset | Names and avatars blurred. Comments remain readable, so check their contents independently for personal details and consent. |
| 4 For You | `06-for-you`, single recommendation grid | No participant list needed. Check posters, controls and recommendation visibility. |
| 5 Watchlist | `04-watchlist`, saved titles with Sent to You inset | Review sender names, handles and attribution. Preserve existing masks. |
| 6 Goals and awards | `05-your-year`, award sheet plus profile | Balanced layout. Blur photo, name, handle and bio in place, preserving the shape of the text block. |

## Reuse the template

1. **D · Establish a baseline.** In a private disposable Git copy fetch PR 326 head, verify the full revision above and locate `store-assets/listings/2026-11-19-refresh/`. The earlier reference is `store-assets/listings/2026-11-09-revision/` at PR 245. Keep inputs immutable. Validate the files used by the final lineup against `sources/SOURCES.json`. Two legacy comparison references exist only in the earlier tree. The final renderer selects ten used inputs. Do not fill the missing legacy files with substitutes.
2. **G · Decide copy only where needed.** Freeze the story, locale and upload order. Keep the current copy for a capture swap. For a new claim, compare it with [actual product behavior](../product/PRD.md). Seek editorial review of two alternatives before layout work. Use the replacement prompt below.
3. **R · Capture.** Use a consented or synthetic account with representative data and a documented app version, device, OS, text size, locale, state and navigation path. Store a nonidentifying capture class in the register. Capture losslessly. Remove notification and Android navigation bars while preserving in-app tabs and device framing. For the historical card 03 Android source only, the crop was 3.81% to 95.41% vertically, targeting 1080 × 2144. Re-measure other screens.
4. **R · Sanitize locally.** Work on a copy. Cover names, avatars, handles, mentions, bios, notifications, identifying text, keyboard suggestions and identifying reflections or backgrounds. Check all main and inset screens. Historical card 03 used rectangular text blur at sigma 12 and soft circular avatar blur at sigma 10. Never assume old coordinates work. Reject if any identity can still be inferred. Flatten, remove metadata and review at full resolution before any external handoff. Avoid repainting the UI or fabricating a conversation.
5. **R · Compose.** Approved layer paths live under `sources/layers/` or `sources/captures/`. Use `lib.mjs` for font isolation, `cards.mjs` for layout and ordering, and `refresh.mjs` for outputs. Baseline canvas is 1206 × 2622. Scale uniformly by output height divided by 2622, center and extend the background. Use `REVISION` for 1–5 and `BALANCED` for 6. Lockfile versions include sharp 0.35.3 and DM Serif Display/Inter 0.4.2. Record Node, libvips, Pango and font hashes in the next run. Historical machine versions are incomplete.
6. **D · Verify.** For a future authorized private replay, use the pinned lockfile with `npm ci` and run `node store-assets/listings/2026-11-19-refresh/refresh.mjs` from that historical checkout. It writes outputs. Its `--card03` path can create an unredacted temporary preview and stops for redaction sign-off in `inputs/card03.json`. Keep that restricted. No other card supports that switch. Preserve immutable baseline hashes and create a separate candidate manifest for changed layers. Do not run the metadata application tool during art QA.
7. **R · Sign off.** Inspect each platform and locale at native size and as a small contact sheet. Verify story order, contrast, safe areas, typography, unchanged masks and no clipped controls. Require exact checksums for an unchanged locked baseline. For intentional changes require identical decoded pixels outside approved regions on the same canvas. Review every change inside. A privacy leak always fails. Stop for owner review.

### Worked example

For Collection, select `01-movies-tv__main-screen.png` and `01-movies-tv__secondary-screen.png`. Verify the two hashes, select the first store position, retain the revision layout and compare `01-collection__01-movies-tv.png` with the final handoff’s `01_collection.png`. The 1206 × 2622 export matched SHA-256 `dd356e82187b4226c430b7213bebc2b2ced8bc27f224f000dd8b491e182c2b1a`. The two phone frames, ranking badges and headline were legible on the full file and the phone overlap stayed clear on the six-card contact sheet. This verifies the export lineage. A new render was outside the documentation pass.

### Replacement prompt, reconstructed

> Review [sanitized card] against [approved reference]. Keep the phone geometry, main and inset screen roles, reading order and crop. Give two brief headline and subtitle options based solely on [verified action]. Flag unsupported claims, text overflow and privacy risks. Never invent posts, people, ratings, interactions or app screens. Return decisions and proposed corrections only.

Try any substitute model on Collection, Friends and Goals. Require accurate claims, no change to the protected composition, no private input and a human copy decision. Log the result as a new batch.

## Dimensions, rights and handoff

- Historical output targets are Apple 1320 × 2868 and 1206 × 2622, and Play phone 1080 × 1920. [Apple](https://developer.apple.com/help/app-store-connect/reference/app-information/screenshot-specifications/) lists those iPhone sizes. [Play](https://support.google.com/googleplay/android-developer/answer/9866151?hl=en) gives 2–8 phone captures, PNG or JPEG, up to 8 MB each, each side 320–3840 px. Checked 2026-12-30. Recheck required device slots, metadata locales and aspect limits at the next submission. [App config](../../app.config.ts) has `supportsTablet: false` on iOS. Verify supported form factors in the actual build.
- [Provider guidance](../reference/tmdb-integration.md), the [TMDB FAQ](https://developer.themoviedb.org/docs/faq) and [social artwork notes](../../store-assets/social/README.md) establish an attribution check. Marketing rights for third-party posters, stills and comments need their own owner decision. No blanket clearance was recovered. Use approved material or replace the capture.
- Text edits, screenshots and the separate Play feature graphic are listing changes. They require owner review, independent of app runtime delivery. Version the approved files by platform, locale and position. Retain the previous set for restoration through the appropriate store process. No automatic submission or publication.
- The website uses separate founder-local captures and [its own script](../../web/shots.mjs). Its outputs are committed independently. A store replacement does not update them. Store copy, feature graphic, app icons and website publishing are outside this guide’s execution scope.
