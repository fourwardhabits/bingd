# Bingd — Client Architecture

## Client boundaries · 2026-12-30

Start at the [current route table](../design/screens.md#current-route-map). Honey selects the refreshed surfaces. The [tab implementation](../../app/%28tabs%29/recommendations.tsx) separates the viewer’s featured choices by medium. [Notification navigation](../../src/features/notifications/use-watchlist-post.ts) abandons outstanding results when the account changes. For screens using a shared cache, test an account switch before treating an on-screen value as the current viewer’s. A failed online write must remain recoverable by the person who initiated it. See [offline scope](offline-sync.md).

The earlier navigation and visual plans follow.

**Version:** v1 design, reconciled with `main` on 2026-11-19
**Specification:** [`../product/PRD.md`](../product/PRD.md) §5, §7, §16, §24 · [`api.md`](./api.md)

Expo, React Native, TypeScript. One codebase, three variants.

> **Current state (2026-11-19).** Three things in the design below are not how the app is built:
>
> - **No `src/offline/` and no `src/api/`.** There is no SQLite mirror and no outbox (§3); every
>   write is an online RPC, and reads are cached in memory by TanStack Query. Query keys live
>   in `src/lib/query.ts`, RPC wrappers beside their feature (for example
>   `src/features/collection/writes.ts`). `expo-sqlite` is a dependency that nothing imports.
>   The outbox remains a **proposed** design ([`offline-sync.md`](./offline-sync.md)).
> - **The centre tab is Search** (`(tabs)/log`, labelled *Search*), and the fourth is
>   *For you* (§2).
> - **A series is rankable** (§3a): `+` on a series ranks the show; its seasons are ranked
>   from the show's page ([`ranking.md`](./ranking.md) §14).
>
> What is in production: [`../release/production-state.md`](../release/production-state.md).
> Screens, feature modules, shared services and the cache strategy are drawn in
> [`diagrams.md`](./diagrams.md) §2 (2026-11-20). The current defaults are in `src/lib/query.ts`:
> `staleTime` 60 s, 2 retries for reads, 0 for writes, and no refetch on window focus.

---

## 1. Layout

```
app/                        Expo Router — file-based routes
  (auth)/                   sign-in, sign-up, onboarding
  (tabs)/                   feed, collection, log, recommendations, profile
  title/[id].tsx
  u/[username].tsx
  lists/[id].tsx
  i/[token].tsx             invitation acceptance
  settings/
src/
  api/                      generated types, RPC wrappers, query keys
  features/                 ranking, collection, social, import,
                            notifications, sharing, recommendations
  offline/                  SQLite, outbox, sync engine
  ui/                       primitives, tokens, share-card renderers
  lib/                      analytics, deep links, capabilities, errors
```

Organized by **feature** rather than by technical layer. A `components/` directory holding every component in the app forces every change to touch several distant folders; grouping the ranking screen with its hooks, its RPC calls, and its types keeps a change local. `ui/` holds only genuinely shared primitives.

Expo Router is used because deep links are a product requirement, not an afterthought (PRD §16). File-based routing means `bingd.app/u/alex` and the in-app profile screen are the same route definition, so they cannot drift apart.

---

## 2. Navigation — Decided 2026-08-13

Five tabs: **Feed · Collection · + · Recommendations · Profile**.

> **As built:** the tabs read **Feed · Collection · Search · For you · Profile**. The centre route is still `(tabs)/log`, and it still opens straight into title search; it is labelled and drawn as Search rather than `+`.

Collection holds Ranked, Logged, Watchlist, and Lists — the user's working surface. Profile is the public identity page and holds stats, match, and the leaderboard. The center **+** is the log-and-rank entry point and opens directly into title search, which is why there is no separate Search tab.

This replaces the Provisional INF-4 arrangement, which put rankings and lists inside Profile. Reasoning and reference evidence in [`../design/screens.md`](../design/screens.md) §2.

Route groups follow accordingly: `(tabs)/feed`, `(tabs)/collection`, `(tabs)/log`, `(tabs)/recommendations`, `(tabs)/profile`.

---

## 3. State

Three kinds of state, deliberately not unified.

| Kind | Owner | Examples |
|---|---|---|
| **Server state** | TanStack Query | Feed, profiles, rankings, recommendations, catalog |
| **Durable local state** | SQLite | Outbox, own-collection mirror |
| **Ephemeral UI state** | React | Form inputs, sheets, the current comparison card |

No Redux, no global store. Server state is not application state, and treating it as such is what produces stale caches that need manual invalidation everywhere. TanStack Query owns fetching, caching, retry, and revalidation; SQLite owns what must survive a cold start with no network.

### Query keys

Structured so invalidation can be surgical:

```
['rankings', userId, category]
['collection', userId]
['feed', { cursor }]
['recommendations', userId]
['title', mediaItemId]
['capabilities']
['search', query]
['seasons', seriesId]
```

Completing a ranking invalidates `['rankings', me, category]` and `['collection', me]` and nothing else. The feed refreshes on its own schedule rather than being blown away by an unrelated write.

The last two are **not** keyed by user, unlike everything above them. The catalogue is the same for every account, so a sign-out need not discard it and two accounts on one device can share it. Keying them by user would only mean fetching the same rows twice.

### Optimistic updates

Only for outbox-eligible operations ([`api.md`](./api.md) §1). Every one carries the `pending` marker from [`offline-sync.md`](./offline-sync.md) §4 until the server confirms.

**Ranking is never optimistic.** The position comes from the server, and guessing it would mean showing the user a number that might change — in the one moment the product has built up to.

> **Not built yet, as of 2026-08-14.** There is no outbox and no SQLite mirror. Collection writes go straight to the RPC and a failure is shown as a failure — the log sheet keeps the user's choice on screen and says the save did not happen. `offline-sync.md` describes the design in full and none of it exists in the client, so a bucket chosen on the Underground is lost rather than queued. This is a gap to close before anyone tests the app somewhere with poor signal, not a decision.

---

## 3a. The log and rank loop — implemented 2026-08-14

Search is the `+` tab (`app/(tabs)/log.tsx`), which is why there is no Search tab ([`screens.md`](../design/screens.md) §2). It calls `search_titles` through `useTitleSearch`, debounced at 180ms with `keepPreviousData`, which is what makes it read as filtering rather than as querying: without the latter, every keystroke empties the list for a round trip, and a list that blinks between states feels slower than one lagging a beat behind.

Two characters is the floor. Below that every query matches half the catalogue.

> **Superseded 2026-11-14 (live since 2026-11-12).** `_assert_loggable` no longer refuses a series, and `+` on a series in Search ranks the **show** in its own pool. Seasons are ranked from the show's page, where each season row has its own `+`. The paragraph below is the v1 behaviour.

**A series opens its seasons, not the log sheet.** `_assert_loggable` refuses a series outright — the season is the rankable unit (AD-1, PRD §10) — so tapping one has to lead somewhere rather than fail. `SeasonPicker` reads `media_items` directly through PostgREST, since the catalogue is world-readable and needs no RPC, and hands the chosen season to the sheet along with the series title so the header does not read "Season 3" and nothing else.

**The log sheet enforces the split the product depends on.** Choosing a bucket calls `set_bucket` and the title is Logged; comparisons begin only when the user taps *Find where it lands*, which stays disabled with a stated reason until a bucket is saved. That separation is a PRD §11 rule and this is the surface where a user first meets it.

Every write carries an operation id generated per user intent, never per attempt — a retry must reuse it or the `processed_operations` ledger cannot tell a retry from a second opinion. `src/features/collection/writes.ts` is the only place SQLSTATEs are turned into sentences, for the same reason `create-profile.ts` is: matching on message text breaks silently the first time someone rewords one.

**Comparison and reveal** live in one sheet (`RankingSheet`), because screens.md §4 asks for the sequence to feel like a single motion. The session RPCs return one jsonb blob that means four different things depending on which keys are present — a comparison, a placement, a cancellation, or an error — and `src/features/ranking/session.ts` is where that becomes a discriminated union. Reading it wrong is not a visible bug: it is a comparison shown after the title has already been placed, or a reveal with no number in it.

The component fetches the pivot's **title and poster only**. There is deliberately no query for its position: the opponent's rank is never shown, so there is nothing on the client to leak by accident.

Closing mid-session calls `rank_cancel`. Ending a comparison sheet without it would leave a session for `rank_start` to resume the next time that title came up, mid-search, with no explanation.

---

## 4. Design tokens

The PRD §5 palette and type system live in one token file. Components never hardcode a color.

```ts
export const color = {
  parchment: '#F5EBDD',   // primary background
  maroon:    '#773744',   // identity, action, selected
  ink:       '#242326',   // text, structure
  amber:     '#D4A64C',   // awards, milestones
  sage:      '#92A895',   // watched, progress, completion
  midnight:  '#19242D',   // reserved — dark theme, not built in v1
} as const;
```

Tokens are consumed through a theme object rather than imported directly, so the Midnight dark theme in PRD §5 is purely additive later — a second theme object, not a search-and-replace across the app.

Type: **DM Serif Display** for the wordmark, ranking reveals, editorial headers, and share cards. **Inter** for everything functional. Both bundled as local assets — never fetched at runtime, which is the same failure the brand SVGs currently have (PRD §5).

Radii follow PRD §5: 12px cards, 8px inputs, full-round on avatars only. No pill buttons.

---

## 5. The ranking reveal

PRD §5 grants exactly one surface real animation, and this is it. Everything else is minimal.

The comparison sequence is deliberately plain — two posters, one question, no decoration — so the reveal lands by contrast. The reveal uses DM Serif Display at display size and a single transition. It is the product's payoff moment and the thing most likely to be screenshotted.

**Corrected 2026-08-13.** This section previously specified Antique Amber for the ordinal. Amber measures 1.9:1 against Parchment and fails WCAG at every text size, so the number was set on an Amber panel instead rather than in Amber ink.

**Corrected 2026-08-16.** Two further changes, both founder decisions made on a device. The reveal states the **score**, not the ordinal (2026-08-15). And the panel is **Maroon carrying Parchment at 7.4:1**, not Amber carrying Ink — the reveal was the only place stating a score that did not use the score system, so the payoff moment and the badge it resolves into were different colours. The composition is in [`../design/design-system.md`](../design/design-system.md) §9.

**Corrected 2026-08-14.** This section previously claimed comparison cards prefetch the next pivot's poster while the user is deciding. Nothing prefetches, and nothing can: `rank_answer` chooses the next pivot from the answer being given, so its identity does not exist until the response arrives. The claim was written before the screen was, and the first code measured against it did not hold it.

What the built screen does instead is refuse to accept an answer until the opponent is on screen. The window is real — the pivot's title and poster are read after the comparison renders — and letting the user tap through it recorded a preference over a card showing an ellipsis. A stall here is still disproportionately damaging, because the whole mechanic depends on feeling quick; closing it means fewer round trips, not speculative loading.

---

## 6. Share cards

Rendered **on-device** to PNG via `react-native-view-shot`, from real React components using the same tokens as the app.

On-device rather than server-side because PRD §16 requires sharing to work under weak connectivity. A server-rendered card needs a round trip at the exact moment someone is trying to post something.

The Top 10 is the polished artifact (PRD §16). It is **poster-forward with strong typography** — the posters are what make someone stop scrolling, and the serif type and Parchment ground are what make the card recognizably Bingd rather than generic.

**Two canvases** per PRD §16: a 4:5 feed card and a 9:16 story card. They are separate components rather than one component scaled, because a story card must keep its content inside the middle 80% vertically to clear the platform chrome, and that changes the layout rather than the dimensions.

Each must render correctly with ten titles, with fewer than ten, and with **some or all artwork missing** — the last being common after a Letterboxd import. Missing posters use the designed placeholder ([`../design/design-system.md`](../design/design-system.md) §7), and an all-text layout covers a top 10 that is mostly unillustrated. That variant exists for artwork availability, not for licensing.

**Sharing goes through the OS share sheet** in v1, so story posting works from the first build with no third-party SDK. The destination URL schemes are nonetheless declared in the native config from the first development build (PRD §16), so adding direct-to-Stories buttons later is a JavaScript change rather than a new binary and store submission. This is the same reasoning as AD-10 for push.

Open Graph images for web pages are server-rendered by `og-render`, since they are requested by messaging platforms rather than by the app.

### v1 Open Graph cards are typographic — Required

**Decided 2026-08-13, under the approved gate change.** `og-render` composes ordinals, titles, and the wordmark. It embeds **no poster artwork**.

The two share paths look similar and are not. An on-device card is rendered on the user's phone from artwork already fetched for display, and the user shares it themselves — ordinary use of the images, which is what provider attribution terms contemplate. An Open Graph card is generated by Bingd's own server and served from Bingd's own infrastructure to any crawler that asks, indefinitely, with no user in the loop. PRD §19 says artwork is *"never rehosted on Bingd infrastructure,"* and a server-rendered image containing a poster is rehosting it. The two statements could not both be kept.

Typographic cards resolve it without needing a licensing answer, and they cost little: a link preview showing `#3 · The Zone of Interest` in DM Serif Display on Parchment is more distinctly Bingd than a poster grid would be, since the poster is the one element every competitor also has. Poster-bearing OG cards can be revisited once a commercial plan is in place and the question has a definite answer.

Two operational notes for `og-render`, both of which are the sort of thing that fails at store-submission time: **fonts must be embedded as files in the function bundle**, because the brand SVGs' remote Google Fonts `@import` fails silently server-side exactly as it does in an app bundle (PRD §5, C20); and rendered cards are cached by URL with the token as the key, so a crawler hit does not become a render on every scrape.

---

## 7. Deep links

Universal Links on iOS and App Links on Android, verified by `apple-app-site-association` and `assetlinks.json` on `bingd.app`. `.app` is HSTS-preloaded, so HTTPS is mandatory from the first deploy (PRD §24).

Routes are in PRD §16. Two client behaviors matter:

**A link opens its exact destination**, not the home screen. This is the difference between a share loop that works and one that quietly loses people, and it is worth testing on both platforms for every route.

**Signed-out and wrong-account states are handled explicitly.** An invitation opened while signed into a different account discloses which account will accept and offers to switch (PRD §17), rather than silently binding the invitation to whoever happens to be logged in.

---

## 8. Variants

Configured in `app.config.ts` from the `APP_VARIANT` environment variable.

| Variant | Bundle ID | Name | Backend |
|---|---|---|---|
| development | `app.bingd.dev` | bingd dev | nonprod |
| preview | `app.bingd.preview` | bingd preview | nonprod |
| production | `app.bingd` | bingd | production |

Non-production builds show a persistent environment badge. Icons differ so the three are distinguishable on a home screen at a glance.

`expo-notifications` and both push credentials are present in **all** variants from the first build, per PRD §15 — including production, where delivery is flagged off server-side.

---

## 9. Performance

| Concern | Approach |
|---|---|
| Long ranking lists | `FlashList`, with positions already dense so no client-side ordering is needed |
| Poster loading | `expo-image` with disk cache and blurhash placeholders |
| Comparison card | Opponent read on arrival; both cards inert until it is on screen (§5 — the prefetch this row once claimed is impossible) |
| Feed pagination | Cursor-based on `created_at`, never offset |
| Cold start | Own collection renders from SQLite before any network response |

Cold start is the one worth defending. A user opening the app on a subway should see their collection immediately, not a spinner that resolves into a spinner.

---

## 10. Accessibility

Not deferred. Retrofitting is more expensive than building it in, and the comparison mechanic has a specific trap.

- Every interactive element carries an accessible label and a target of at least 44×44 points.
- **The comparison screen must work for screen readers.** Two posters side by side with no text is unusable otherwise, so each option exposes title, year, and its position in the sequence.
- Colors meet WCAG AA against Parchment. Maroon on Parchment passes; Amber on Parchment does **not** at body size and is therefore restricted to large display type and decorative fills.
- Dynamic Type is respected. Ranking rows and share cards are tested at the largest supported size.
- Motion respects the reduce-motion setting, including the ranking reveal.

---

## 11. Analytics

A typed first-party event layer. Screens never call a vendor SDK directly, so the provider decision stays reversible.

**Required:** no event payload carries note text, watch dates, email, or any private field (PRD §23).

Event names come from the PRD: `share_*` and `invite_*` from §16 and §17, gate hits from §20, recommendation feedback from §13. `share_sheet_opened` is recorded as an intent, never as a completed post.
