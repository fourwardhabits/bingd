# Bingd — Design System

## Current implementation

The palette discussion below records the August design. For production use [the refreshed mobile guide](bingd-ui-and-brand.md), [theme variants](../../src/ui/tokens/wine.ts) and [contrast checks](../../src/ui/tokens/contrast.test.ts). Confirm the surface actually rendered before selecting foreground tokens. Keep the primary action legible against a title-derived accent, and avoid using the accent alone to distinguish an earned state.

**Version:** v2
**Status:** Draft for review
**Date:** 2026-08-15 (v1 was 2026-08-13)
**Specification:** [`../product/PRD.md`](../product/PRD.md) §5, §10 · [`../architecture/client.md`](../architecture/client.md) §4

The PRD fixes the palette, the typefaces, and the voice. This document turns those into values a component can consume, and resolves the places where the brand as written does not survive contact with a real screen.

> **What changed in v2.** Two founder decisions on 2026-08-15, both recorded in [`decision-log.md`](../product/decision-log.md) §12. The ranking output is now a 0–10 score rather than an ordinal, which replaces the rank badge in §8 and the reveal in §9. And the base surface moved from Parchment to a warm near-white, which rewrites §1 and §2 and relaxes two rules v1 stated absolutely. Where v1 was reversed, this document says so rather than quietly reading as though it always said the new thing — the reasoning behind a rule is worth more than the rule.

---

## 1. Three problems in the palette

All were found by measuring the PRD §5 colors rather than by looking at them.

### Antique Amber and Muted Sage cannot carry text

Measured against the base surface, Paper `#FBF8F4`:

| Foreground | Ratio | WCAG AA body (4.5:1) | WCAG AA large (3:1) |
|---|---|---|---|
| Ink `#242326` | 14.8:1 | pass | pass |
| Bingd Maroon `#773744` | 8.2:1 | pass | pass |
| Muted Sage `#92A895` | **2.4:1** | **fail** | **fail** |
| Antique Amber `#D4A64C` | **2.1:1** | **fail** | **fail** |

Amber and Sage are mid-luminance colors sitting on a light background. No text size rescues them — even at display size they fall below the 3:1 large-text floor, and the lighter base bought only 0.2 of a point. It was never the background's fault.

This caught one already-written instruction. [`client.md`](../architecture/client.md) §5 specified the ranking reveal as "Antique Amber for the ordinal," which would have rendered the single most important number in the product at 2.1:1 — effectively invisible in daylight and to anyone with low vision. That section has been corrected.

**Resolution.** Amber and Sage are **fill colors, never ink**. Where the PRD calls for amber emphasis, amber becomes the surface and Ink sits on top of it, which measures 7.0:1 — the goal bar's completed fill is the remaining instance. The reveal was specified this way too until 2026-08-16, when it moved to the Maroon score pair for the reason in §9; the rule did not change, only which certified pair that one panel uses. Both remain available for non-text use — rings, bars, dots, illustration — but at 2.4:1 and 2.1:1 they fail the 3:1 non-text threshold too, so even there they need an Ink hairline to define their edge.

### Posters fought Parchment, and Parchment lost

Movie posters are dark, saturated, full-bleed rectangles. Letterboxd works because its background is near-black, so artwork sits in a void and the interface disappears. Parchment `#F5EBDD` did the opposite: every poster became a loud object on a quiet page.

v1 tried to solve this by disciplining the artwork — following Apple Wallet's model of the printed card, and adding one rule Wallet does not need: **artwork is the only color on a content surface**, no full-bleed anything.

![Apple Wallet — saturated cards on a light neutral ground](./references/apple-wallet-1-cards-on-light.jpg)

That rule held for as long as the app was rows of small posters. It did not survive the 2026-08-15 direction, which wants poster grids, horizontal shelves, a full-bleed hero on every title page, and a chromatic score badge on every row. Each of those was individually reasonable and collectively impossible on Parchment, because **Wallet's real trick is the one thing v1 copied least: Wallet's background is near-white.** Parchment is chromatic — a saturated warm ground has less headroom before artwork starts competing, and v1 spent that headroom on the background itself rather than on the content.

**Resolution: move Parchment down the stack rather than out of the system.** The base surface becomes **Paper `#FBF8F4`** — the same hue family with most of the saturation removed — and Parchment becomes the warm accent *above* it: wells, inputs, chips, selected tabs, poster placeholders, share cards. The brand still reads warm, because warmth now comes from the elements a user touches instead of from the empty space behind them, and that is a better place for it. Nothing is deleted; PRD §5's palette is intact.

Two rules from v1 are relaxed, deliberately and by name:

- **Artwork is no longer the only color on a content surface.** The score badge (§8) is chromatic on every row, because a number that has to be read at a glance cannot be a grey circle. Nothing else joins it.
- **One full-bleed surface exists**: the hero on the title page. It is the only place artwork is allowed to run to the edge or sit behind text, and the text on it gets a scrim, not hope.

Everything else survives. Posters are still printed objects: 2:3 crop, hairline Ink border, soft warm shadow, real margins. An archive of printed cards on paper is still what "keep what you watch" should feel like — the paper just got less yellow.

The full poster rules are in §7.

### Stone is not quite a neutral

Stone `#9A8F86` measures 3.0:1 on Paper. That is above the 3:1 non-text floor and well below the 4.5:1 body floor, which puts it in the one band that invites a mistake: it is legible enough as a border or a fill to look like it might work as text, and it does not. Stone is a **fill**, like Amber and Sage, and §3's certified pair for it is Ink on top at 4.9:1.

---

## 2. Color tokens

### Brand — fixed by PRD §5, not open to adjustment

```ts
export const brand = {
  paper:     '#FBF8F4',  // added 2026-08-15 as the base surface
  parchment: '#F5EBDD',  // demoted from background to warm accent
  maroon:    '#773744',
  ink:       '#242326',
  amber:     '#D4A64C',
  sage:      '#92A895',
  midnight:  '#19242D',  // reserved, not used in v1
} as const;
```

### The surface ramp

Three surfaces, ordered by how far above the page they sit. Getting the direction right matters: `raised` is *lighter* than `base` and `sunken` is *warmer*, so a card lifts by going toward white and a well recedes by going toward Parchment. That is how paper behaves under a warm light, and it is why the app can use two of its own brand colors as surfaces without either looking like a mistake.

| Token | Value | Use |
|---|---|---|
| `surface.base` | `#FBF8F4` Paper | Screen background, the neutral behind everything |
| `surface.raised` | `#FFFFFF` | Cards, sheets, anything above the page |
| `surface.sunken` | `#F5EBDD` Parchment | Inputs, wells, chips, selected tabs, skeletons, poster placeholders — and where the brand's warmth now lives |

Pure white for `raised` is a deliberate choice and the one value here that could reasonably have gone another way. A card only reads as raised if it is lighter than its surroundings, and Paper is already close enough to white that a tinted card would be indistinguishable from the page. White also gives posters their maximum headroom, which is the point of §1.

### Text

| Token | Value | On Paper | On Parchment | Use |
|---|---|---|---|---|
| `text.primary` | `#242326` | 14.8:1 | 13.3:1 | |
| `text.secondary` | `#5F5A56` | 6.4:1 | 5.8:1 | Supporting copy |
| `text.tertiary` | `#6E6862` | 5.2:1 | 4.7:1 | Timestamps, counts, metadata |
| `text.onFill` | `#242326` | — | — | Ink on Amber (7.0:1), Sage (6.1:1) or Stone (4.9:1) |
| `text.inverse` | `#F5EBDD` | — | — | Parchment on Maroon (7.4:1) |

Every tone is quoted against both surfaces because both are real backgrounds now, and `tertiary` on Parchment at 4.7:1 is the tightest pair in the system — a metadata line inside a warm well is the thing to check first if a tone is ever adjusted.

`text.inverse` stays Parchment rather than becoming Paper. Paper on Maroon measures 8.2:1 against Parchment's 7.4:1, so the swap would have been a small win on contrast and a loss everywhere else: Parchment on Maroon is the brand's warm-on-deep pairing, it is what the wordmark does, and a near-white label on a maroon button reads as generic in a way the warmer one does not. 7.4:1 clears AA with room to spare, so there is nothing to buy.

There is no lighter tertiary. A fourth text tone would fall below 4.5:1 on Parchment, and the honest fix for "this is less important" is smaller type or more space, not weaker contrast.

### Borders

| Token | Value | Use |
|---|---|---|
| `border.hairline` | Ink @ 12% | Default separation, poster edges |
| `border.strong` | Ink @ 24% | Focus, selected outlines, input borders, the unranked score badge |

### Semantic

```ts
export const semantic = {
  action:        brand.maroon,      // primary buttons, links, selected
  actionText:    '#F5EBDD',
  score:         brand.maroon,      // every stated 0–10 score: badge, community, reveal
  scoreInk:      '#F5EBDD',         // 7.4:1 on score
  scoreEmpty:    '#D9D6D3',         // the score-shaped hole: filled, muted, empty inside
  actionSubtle:  '#CDB4B6',         // Maroon at border weight, for an emphasised control
  emphasis:      brand.amber,       // milestone fills
  progress:      brand.sage,        // watched, completed, sync success
  danger:        brand.maroon,      // destructive confirmation
  focusRing:     brand.maroon,
} as const;
```

`scoreEmpty` and `actionSubtle` are resolved literals rather than alpha helpers, deliberately: both are drawn on Paper and on Parchment, and an alpha fill takes its colour from whatever happens to be behind it. `scoreEmpty` is Ink at 16% over Paper; `actionSubtle` is Maroon at 35% over Paper. Neither ever carries text, so neither is a certified pair.

Destructive actions reuse Maroon rather than introducing red. The palette has no red, a new one would compete with the brand color, and destructive actions in this product are rare and always confirmed with words. The confirm button is labeled with the verb — "Delete list" — never a bare "OK," so color is never the only signal that something is irreversible.

---

## 3. The bucket scale

Three buckets, always in this order, always with a label.

| Bucket | Color | Token | Score range | Ink on fill |
|---|---|---|---|---|
| I liked it | Bingd Maroon `#773744` | `bucket.loved` | 10.0 – 7.0 | — uses `text.inverse` at 7.4:1 |
| It was fine | Muted Sage `#92A895` | `bucket.fine` | 6.9 – 3.5 | 6.1:1 |
| I didn’t like it | Stone `#9A8F86` | `bucket.notForMe` | 3.4 – 0.0 | 4.9:1 |

These three pairs are the **certified fills**: the only combinations in the system where a brand color carries text, and the reason the score badge in §8 can be chromatic at all. Nothing else may be used as a fill behind a label without being measured and added here.

**Stone is a derived warm grey**, named so it cannot be mistaken for a brand accent. It reads as receded rather than as a rejection, which matches the product's position: the buckets express *for me* and *not for me*, not good and bad.

Three deliberate choices here.

**Not red, yellow, green.** That triad is Beli's, borrowed from food safety, and it says "bad, mediocre, good" about the film rather than about the viewer's response to it. It also fails for the roughly one in twelve men with red-green color vision deficiency, and green and red are both absent from Bingd's palette.

**Amber is excluded**, even though it is the obvious middle color. Amber's job in this system is milestones and awards. Using it for "it was fine" would spend the product's celebration color on its most neutral state, and after a few weeks of use amber would read as *unremarkable* everywhere it appears.

**Color is never the only signal.** Every bucket indicator carries its label, or a number that states the same thing. The score badge in §8 satisfies this without a label because the score itself encodes the bucket — the ranges do not overlap, so `8.7` *is* "I liked it" whether or not the fill is visible. A bare colored dot with nothing in it is never acceptable.

Unselected chips render as an outlined ring in the bucket color on `surface.raised`; the selected chip fills and adds a checkmark. This is the interaction from Beli 224 and it works because selection is signalled by fill, checkmark, and border simultaneously.

---

## 4. Typography

**DM Serif Display** ships Regular and Italic only — there is no bold. Any design that needs a heavier serif is not achievable, so serif emphasis must come from size and space. This is a real constraint and it is easy to discover too late.

**Inter** at 400, 500, and 600. Not 700; at these sizes 600 is enough, and capping the range keeps the type feeling calm.

Both are bundled as local assets and never fetched at runtime — the same failure the brand SVGs currently have (PRD §5).

| Token | Family | Size / line | Use |
|---|---|---|---|
| `reveal` | DM Serif Display | 88 / 88 | The score in the ranking reveal. Nowhere else |
| `display` | DM Serif Display | 40 / 44 | Share cards, milestone moments |
| `title1` | DM Serif Display | 28 / 34 | Editorial screen titles, the medium dropdown |
| `title2` | DM Serif Display | 22 / 28 | Title names |
| `headline` | Inter 600 | 17 / 22 | Row titles, buttons |
| `score` | Inter 600 | 17 / 20, tabular | The number inside a score badge (§8) |
| `body` | Inter 400 | 16 / 24 | Notes, descriptions, prose |
| `callout` | Inter 500 | 15 / 20 | Secondary actions, chip labels |
| `subhead` | Inter 500 | 14 / 20 | Field labels, metadata headers |
| `footnote` | Inter 400 | 13 / 18 | Timestamps, counts |
| `caption` | Inter 500 | 12 / 16, +0.2 tracking | Overlines, tab labels |
| `sectionHeading` | Inter 600 | 13 / 18, +0.5 tracking, uppercase | A section of a content page (§8, [`heading-system.md`](./heading-system.md)) |
| `groupLabel` | Inter 600 | 12 / 16, +0.6 tracking, uppercase | A group inside a sheet, settings screen or dense list (was `sectionHeader`) |
| `label` | Inter 500 | 12 / 16, +0.6 tracking, uppercase | A small key above or beside a value, in `text.secondary` |

`score` is tabular so a column of badges does not jitter between `8.7` and `10.0`, and it is the one place the app sets a number in Inter 600 rather than serif — a serif score reads as editorial rather than as data, and DM Serif has no bold to fall back on.

**Section headers moved from `subhead`/tertiary to `sectionHeader`/Maroon** (2026-08; split into `sectionHeading` and `groupLabel` by the heading system, 2026-11-22 — see [`heading-system.md`](./heading-system.md)). At `subhead` in `text.tertiary` they measured 5.2:1, technically passing and visibly faint — small, low-contrast, and low-weight all at once, so they read as disclaimers rather than as structure. Maroon at 8.2:1 makes them the one place brand color does organisational work, and dropping to 12pt with tracking keeps them from competing with the row titles beneath.

**Dynamic Type is supported** across the whole app. `reveal` and `display` cap at 130% because they are already display-scale and clip before they help; everything else scales without a ceiling. No token ever scales below 100%. Layouts that break at 200% are bugs, not acceptable trade-offs — the ranking list, the comparison screen, and settings are the three most likely to break and are called out in [`screens.md`](./screens.md).

---

## 5. Space

A 4pt base. Screen gutter 16. Gap between blocks inside a section 24, between sections 28. Card padding 16.

```ts
export const space = { 1: 4, 2: 8, 3: 12, 4: 16, 5: 20, 6: 24, 7: 28, 8: 32, 10: 40, 12: 48, 16: 64 };
```

`space[7]` arrived on 2026-09-07 with the title-page lock. `space[6]` had been doing two jobs — separating blocks inside a section *and* separating the sections themselves — so "genres, then `SCORES`" was spaced exactly like "a heading, then the heading's own content", and the page read as one undifferentiated column rather than as a sequence of answers to different questions. 28 is the next step on the same 4pt grid every other key sits on, so it is a scale entry and not a one-off constant, and it is used at every section seam that has no rule to carry it.

PRD §5 asks for airy onboarding, comparison, reveal, and share surfaces, and efficient rows on Rankings and Search. In practice that means those two groups use different vertical rhythms: **airy surfaces** use 24 and 32 between elements and center their content vertically; **efficient surfaces** use 12 between rows with a 56pt minimum row height.

### Screen rhythm: every adjacent pair has a stated relationship (2026-09-08)

Two rounds of physical QA — the title-page redesign and For You — turned up the same defect twice in different clothes: a gap that was whatever the last inline margin happened to leave. On the title page it was `SCORES` sitting on top of the genre chips; on For You it was the first row of posters touching the control chips, because the row's `paddingBottom` was 8 and the wall has no top padding of its own. Neither was a wrong *number* so much as a number nobody had chosen.

So the seams between major components are named. These are intervals on the 4pt scale, not a demand that every screen use identical margins:

| Seam | Interval | Token |
|---|---|---|
| Screen or header → the first controls under it | ~16 | `space[4]` |
| Control row → the content it governs | 12–16 | `space[3]`–`space[4]` |
| Section heading → that section's own content | 12–16 | `space[3]`–`space[4]` |
| Major section → the next major section | 24–28 | `space[6]`–`space[7]` |
| Compact, closely related controls | 8–12 | `space[2]`–`space[3]` |

**The rule is the relationship, not the number.** Every adjacent pair of major components should have a gap that some rule in this table explains, expressed with the token that names it, rather than an inline margin chosen to make one screenshot look right. Where two components could each own the seam — a scroller's `paddingBottom` and a list's `paddingTop`, say — exactly one of them owns it, and the one that does says so in a comment, because two half-gaps is how a seam ends up at 8 without anyone deciding on 8.

Applied to the surfaces the 2026-09-08 pass touched and to this document. It is deliberately **not** a licence to sweep the app re-spacing screens nobody has complained about: an existing gap that reads correctly on a device is evidence, and this table is for the next argument, not a refactor.

### The bottom edge belongs to whatever is at the bottom (2026-08-15)

`Screen` adds bottom padding only when asked, and every screen inside the tab navigator asks for none. It used to add 16pt unconditionally, which put a strip of Paper between the scroll view and the tab bar — content was clipped at the top of that strip instead of scrolling under the bar, and the strip read as a gap the Android system navigation bar was sitting on.

Android draws edge to edge from SDK 57. The tab bar is sized by the navigator to `49 + insets.bottom` and paints `surface.raised` across the whole of it, so its surface is what appears behind the system navigation buttons — the app has no separate bar to colour, and SDK 57 removed the `androidNavigationBar` config key for exactly that reason. The buttons are dark because `userInterfaceStyle` is `light`, and dark buttons are also what keeps Android from drawing its own contrast scrim behind them, which is the other half of the band.

Screens outside the navigator pass `includeBottomInset` and get `max(insets.bottom, 16)`. Scroll views set their own bottom padding in `contentContainerStyle`, which is the right place for it, because it scrolls.

### Layout invariants: canonical, 2026-09-14

Physical QA on 2026-09-14 found two layout defects. Neither was a wrong number. In the first, the genres sheet put "Genres" and its chips against the screen edge, because `Sheet` pads nothing sideways and that sheet's content did not pad itself. In the second, the Letterboxd import page showed a large empty band above its buttons after *Choose a different file*: the buttons were pinned to the bottom under two lines of text, and the page reused a scroll view whose offset could outlive the content it had scrolled. Every rule below is one that some screen had already broken.

**Six layers, each with its own edge.** A reviewer should be able to name which one any element belongs to.

| Layer | Horizontal edge | Vertical rule |
|---|---|---|
| **Sheet container**, the `Sheet` panel itself | Edge to edge. `Sheet` has no horizontal padding, by design | Caps itself at 90% of the screen and pads its bottom by `max(insets.bottom, space[4])` |
| **Sheet content**: headings, prose, chips, forms, lists of text | `theme.layout.gutter` (16), applied once by the content's own wrapper | `space[2]` below the handle before the first line |
| **Page content** on a `Screen` | `theme.layout.gutter`, applied once | Seams per *Screen rhythm* above |
| **Media**: posters, backdrops, hero images, horizontal shelves | May run edge to edge. A shelf's first item still starts at the gutter, through `contentContainerStyle` | Not applicable |
| **Fixed footers**: actions pinned under a scroll body | `theme.layout.gutter` | Keep the bottom safe area. In a sheet, `Sheet` supplies it. On a page, `Screen includeBottomInset` does |
| **Scroll body** | Pads through `contentContainerStyle`, not the scroll view's `style` | The final item can be scrolled fully into view above any footer and the safe area |

The rules that follow from the table:

1. **One owner per gutter.** `Sheet` stays unpadded, because nearly every sheet already pads its own content and padding the panel would double it (checked across every `Sheet` caller on 2026-09-14). A new sheet's content wrapper sets `paddingHorizontal: theme.layout.gutter`. `TitleRecallSheet`, `AwardsSheet` and `TasteBucketSheet` show the pattern.
2. **A sheet that can outgrow its cap scrolls inside it.** Use a wrapper with `flexShrink: 1`, a `ScrollView` with `style={{ flexGrow: 0, flexShrink: 1 }}`, and any footer outside the scroll view as a sibling. A footer inside a fixed-height sibling gets clipped; a scroll view that grows pushes the footer off the panel.
3. **No giant spacers.** Content flows from the top. Do not use `flex: 1` or `justifyContent: 'space-between'` to pin actions under a short block of text: on a tall phone the gap between them becomes most of the screen. Pin a footer only under a body that can actually fill the space, such as a list or a long form.
4. **No stale offsets on a state switch.** When one screen swaps whole phases in place (choose, preview, import, summary), key the scroll view by the phase, so each phase starts at the top of a fresh body. A scroll view can keep its offset when its content shrinks, and what then shows is an empty region below content the user cannot see.
5. **Use the shared primitives.** `Screen` for the safe area, `Sheet` for modals, and `theme.layout.gutter` and the `space` scale for every inset. Do not use device checks, platform-specific magic numbers or measured-height hacks to make one phone look right.
6. **Chips and labels wrap.** A wrapping chip group uses `flexDirection: 'row', flexWrap: 'wrap', gap: space[2]`, and each chip is capped at `maxWidth: '100%'`, so a long label at a large accessibility text size wraps instead of running off the panel.

Tests hold these rules where they were broken: `GenreRow.test.tsx` (sheet inset, wrapping, long labels, shrinking scroll), `MatchExplainer.test.tsx` (sheet inset), `HowToExportSheet.test.tsx` (inset, footer outside the scroll, bottom padding; retired with the sheet in IMP1113-UI, when the export help became the inline `Disclosure` in `ExportHelp.tsx`), and `ImportScreen.test.tsx` with `LetterboxdStep.test.tsx` (a fresh scroll body per phase, and the same page on return). A new sheet or phase-switching screen should add the equivalent assertion.

---

## 6. Radius, elevation, motion

**Radius.** Cards 12, controls 8 (buttons, inputs, chips), sheets 20 on the top corners only, avatars full-round. No pill buttons — PRD §5.

**Elevation.** Two levels, both using Ink rather than black. Pure black shadow on a warm background reads as a grey smudge.

| Token | Shadow | Use |
|---|---|---|
| `e1` | `0 1px 2px` Ink @ 6% | Raised cards, poster md and above |
| `e2` | `0 8px 24px` Ink @ 14% | Sheets, popovers |

**Motion.** 120ms for state changes, 200ms for sheets, 260ms for navigation, standard easing. The ranking reveal is the single exception (§9).

`prefers-reduced-motion` is honored everywhere. When it is set, the reveal becomes a cross-fade of the same composition — the moment still happens, it just does not move.

---

## 7. Posters

Artwork always renders 2:3, the TMDB standard. Anything else is letterboxed against `surface.sunken`, never stretched.

| Token | Size | Use |
|---|---|---|
| `poster.row` | 38 × 57 | The compact list row (§8). Sized to the row's text block, not the other way round |
| `poster.xs` | 40 × 60 | Feed title cards, tag rows |
| `poster.sm` | 56 × 84 | Anywhere a row is deliberately roomier than the default |
| `poster.md` | 88 × 132 | Shelves, list previews |
| `poster.detail` | 100 × 150 | The title page's identity block, opposite the title (2026-09-07) |
| `poster.lg` | 132 × 198 | Recommendation cards |
| `poster.xl` | 180 × 270 | Comparison cards, share cards |

`poster.row` exists because the row was being sized by its artwork. A `poster.sm` thumbnail is 84pt tall, so pinning a row's text block to the poster height produced an 84pt row for two lines of type — artwork dictating rhythm. At 38 × 57 the poster is a shade shorter than a two-line text block, so the type sets the row height and the image fits inside it. This is the Letterboxd diary row, and it is the densest legible form of "a film in a list."

Rules that make artwork sit on a light ground:

- **Hairline border**, Ink @ 12%, inset. Without it, pale posters dissolve into the page.
- **Radius 6 below 60pt wide, 8 below 100pt, 12 at or above.** A 12pt radius on a 40pt thumbnail eats the artwork; the rule keeps the *visual* corner constant as the poster scales, which is what PRD §5's 12px card radius is actually asking for.
- **Shadow `e1` at md and above only.** Small posters with shadows produce visual noise in a list.
- **Full-bleed exists exactly once**: the title page hero (§1, [`screens.md`](./screens.md)). Everywhere else keeps a minimum 16pt margin of Paper on every screen edge, and no artwork sits behind text without a scrim.
- **Grids and shelves keep tight gutters.** 4–6pt between posters in a grid, 8–12pt in a shelf. Wide gutters on a light ground make a grid read as scattered rather than as a wall.
- **Artwork and the score badge are the only color present.** On any surface showing posters, everything else is Ink, Paper, Parchment, or a derived neutral. Amber and Sage never appear near artwork (§1).
- **Missing artwork is a designed state**, not a broken image: `surface.sunken` fill, the title's first two initials in DM Serif Display, `text.tertiary`. This will be common, because the seed catalogue ships without posters and Letterboxd imports reach obscure titles no provider has art for.

> **The initials must come from the title.** Passing any other string produces confident nonsense: an activity feed that passed its whole sentence in rendered "Someone ranked a title." as **SR**, which looked exactly like a real two-letter poster and was therefore not noticed for a while.

---

## 8. Components

Specified by anatomy and rules rather than by pixel measurements, which belong in code.

### Button

Four kinds. Primary is Maroon with `text.inverse`. Secondary is `surface.raised` with a `border.strong` outline and Ink label. Tertiary is a bare Ink label with no container. Outline is `surface.raised` with a Maroon border and Maroon label — the filled button's settled state (Following, Requested), not a primary with a modifier.

Minimum height 48, minimum tap target 44 × 44, radius 8, `headline` label. One primary per screen. Disabled state reduces opacity to 40% **and** the button announces why it is disabled to screen readers — an unexplained dead button is the most common accessibility failure in this pattern.

**Which kind an action takes — canonical, 2026-08-27, revised the same day.** The Maroon fill marks **the primary action of the current context** — not "the primary social act everywhere", which is what the first wording of this rule licensed and the founder's title-page pass caught: Recommend carried the only fill in the action row while Rank, the act the whole page exists for, read smaller than it. On a title page the primary context is the Rank/Ranked control in the identity column — content-sized, 44pt tall, with a `headline` label — so **Recommend in the action row is icon-only and quiet** there, and filled Maroon again inside the Recommend sheet, where sending *is* the context's primary act. (The cluster this rule was first written against — a `xl` score circle beside the control in the hero — is gone as of 2026-09-07; the reader's score is the first unit of `SCORES` now, and the judgement about the context is unchanged.) Watchlist is unchanged. **Never two equally dominant Maroon CTAs in one view.** The named examples stand where their context agrees: **Follow**, accept-shaped actions (**Approve**, **Add**), **bingd Awards**; everything that is utility, exit, or settled state stays outlined or quiet — **Share Profile**, **Following** (the `outline` kind), **Share off bingd**, **Watchlist**, **Cancel / Close / Dismiss**, filters and settings. Share Profile is deliberately not Maroon — it sits beside the emphasised bingd Awards, and two fills side by side is no hierarchy at all. Apply the rule narrowly: it names a judgement about a context, not a licence to repaint every control that feels important.

**A pair of actions in one row — canonical, 2026-08-27.** Two buttons side by side take **equal halves** (`flex: 1` each) and both carry `fit`. Below the width where both labels fit at their natural size, the pair becomes **two full-width rows with the primary on top** — it never shrinks one column to buy the other room.

Three rules, and each exists because of a device:

- **Equal halves, not grow-from-a-floor.** A fill that is also the wide one reads as the only real control on the surface. `ProfileActions` settled this for Share Profile / bingd Awards; the Recommend sheet's footer relearned it the hard way.
- **`fit` on both, always.** Without it a label wraps, and a label with nowhere to wrap breaks mid-word — the founder's Android screenshot read `Share off bi / ngd.`
- **Decide the layout from the viewport, not from `flexWrap`.** Yoga gives a flex item no automatic minimum size, so `flexShrink` has no floor at the content width: children are squeezed below their own labels and a wrap that would have saved them never fires. Read the width (`useWindowDimensions`) and choose. `ScoresSection` draws the same line at 360pt and a font scale of 1.3.

A label that cannot fit its half at full size is a copy decision, not a layout one. Shorten the label or accept the stack.

### Bucket chip

The triad from §3. Three chips in a row, equal width, each an outlined circle above its label. Tapping fills the circle, adds a checkmark, and leaves the other two outlined. Selecting a bucket never starts comparisons on its own — that is a separate deliberate action (PRD §11, [`api.md`](../architecture/api.md) §1).

**The row is the component, not the caller’s job.** A single chip is written to take an equal column of a row, so a surface that lays three of them out itself can get the row wrong — and one did: the onboarding sheet stacked them into a column of automatic height, where equal-column sizing resolves to nothing and the circles collapse onto one another. `BucketChoices` is the whole triad, and it is what every surface asking "How was it?" renders. Horizontal gutters stay with the sheet that hosts it, so the row is never padded twice.

### Score badge

> **Replaces the rank badge.** v1 specified the ordinal `#18` and said "never rendered as a score, percentage, ring, or bar." Reversed by the founder on 2026-08-15; the reasoning is in PRD §4 and the derivation in §10.

A **filled circle** in the title's bucket color, with the score in `score` type in that fill's certified ink (§3).

| Size | Diameter | Where |
|---|---|---|
| `lg` | 56 | The scale's spare step; no shipped surface uses it today |
| `detail` | 48 | The title page's `SCORES` row — all three units (2026-09-07) |
| `md` | 44 | Collection rows, search results, the post-rank confirmation |
| `sm` | 40 | Feed items, review rows, the Following drilldown, profile poster overlays |

The table was `md` 44 / `sm` 36 and drifted twice from the code that ships. `sm` went to 40 on 2026-08-16: the badge sizes its number to fit `10.0` rather than the common `8.7`, and at 36 that arithmetic yields 13pt type — legible, but visibly smaller than the row's own footnote beside it. Lists stay on `md`/`sm`.

`xl` (64) is **deleted**, not deprecated. It was added on 2026-08-27 for exactly one place — the personal score cluster in the title hero — and the founder's 2026-09-07 lock moves the reader's own number into the `SCORES` row with the other two, so nothing used it. Leaving it would have left a size in the system documenting a composition the app no longer has. `detail` replaces it at 48: three circles sit across a 358pt content width with their labels beneath them, and at `lg` the row runs out of column before the third label sets.

**Two variants, and this is the one place the single-fill rule below does not hold.** `ScoreBadge` takes `filled` (the default, and what every badge outside the title page's `SCORES` row draws) and `outlined` (a Maroon ring, no fill, Maroon number). The `SCORES` row states three scores side by side and they are three different claims — the reader's own, the mean over accounts they chose to follow, and bingd's — so three identical filled circles would say those claims are interchangeable. **Exactly one circle on that page is filled Maroon and it is always the reader's own.** See [`screens.md` §6](./screens.md).

> **There was a third, and sample size is why it is gone** (founder, physical QA, 2026-09-08). `quiet` drew a neutral ring and neutral ink for an aggregate with almost nothing behind it — bingd below two ratings — on the reading that one person's opinion should not look statistically authoritative. On a device that reads as a score that failed to load or went stale rather than a thin one, because grey on that row already means *no score*.
>
> **The rule is now one sentence with no exceptions in it: a real score is Maroon, and no score is a filled grey disc.** Nothing else may be encoded in the colour of a circle — not sample size, not freshness, not confidence. How deep a sample is is stated in words directly under the number (`1 rating`, `128 ratings`), which is more precise than a colour and readable by somebody who cannot tell two greys apart. Whether there is a number at all is still the server's decision (`score.community_min_ratings`); below it the unit draws the grey disc and says so in words. The variant was deleted from the type rather than left unused, so confidence-by-colour cannot be reintroduced by passing a string.

Filled, not outlined. Beli's badge is an outline circle whose stroke and number share a color that tracks the score, and that cannot be reproduced here: an outline in Sage measures 2.4:1 and in Stone 3.0:1, so two of the three buckets would ship a number below the body-text floor. Filling the circle inverts the problem — the fill carries the color, the ink carries the contrast, and all three pairs in §3 clear AA. It is a more assertive badge than Beli's, which suits a list that is read at arm's length.

**Unranked is a real state with its own rendering**: a dashed `border.strong` ring, no number, and the label `Rank` in `caption`/`text.tertiary`. It is a button. Never `0.0`, never `#—`, never a dimmed number — a title with no score has not failed to get one, it just has not been compared yet (PRD §26.4 AC 2).

**The title page's `SCORES` row states an absence as a filled `scoreEmpty` disc with nothing inside it** — no dash, no line, no icon, no zero, and no ring (2026-09-08). The empty unit has been a dashed ring, a cream `empty` disc and an em dash in a neutral ring in turn, and every one of those is *a mark inside a circle*, which is exactly how this page states a number; each therefore read as a quiet score rather than as no score. Filled and genuinely empty is the one treatment that cannot be misread, and the fill is what answers the founder's original constraint — "no blank cream disc that looks like broken content" — without spending a glyph on it.

Each unit still says its own words beneath the disc (`Not ranked yet`, `No ratings yet`, `Not enough ratings`) rather than sharing one string, because those are three different facts and only the middle one is something the reader can act on; the disc carries the same distinction as its accessible label, which is the only place a screen reader can get it. The dashed ring stays correct wherever a slot is genuinely an invitation to fill it, and the cream `empty` disc remains what a standalone list row draws.

**Supporting copy is a count, at most three words** (2026-09-08). The first pass wrote sentences here — `1 person you follow`, `None of your friends have ranked this` — and in a third of a 358pt content width those set on two and three lines, dragged the row taller and made the section read as noise. Both aggregates now count the same way, `1 rating` / `N ratings`; the label above each is what says *whose*. **A ranked personal score has no second line at all**: the bucket word, the rank, the watch date and finally the word `Ranked` have each been tried there and cut, the last because a filled Maroon circle with a number in it has already said it.

**One derivation per unit, so the number and the words cannot disagree.** A physical build showed `7.0` above `Your score` above `Not ranked yet`, because the badge and the sub-label were chosen by two different expressions. Whether a unit has a score decides the badge, the copy and the spoken label together, and it is `score != null` rather than a truthiness check — `0.0` is a real score at the bottom of the *Not for me* band.

Never a percentage, a ring gauge, a progress bar, or a 0–100 value. Never an average across users.

### Title row

The compact form, ~60pt: `poster.row` (38 × 57), then title and year on one line, then a metadata line, then a trailing score badge. The text block sets the height and the poster fits within it — never the reverse (§7).

The metadata line carries **runtime and genres**: `148m · Action · Adventure`. It does *not* carry the bucket label or the score, because the badge already says both. A row that reads `I liked it · #4 in Movies` next to a badge reading `8.7` is saying one thing three times.

### Comparison card

`poster.xl`, title beneath in `title2`, nothing else. The card is deliberately bare — no year, no runtime, no genre, no score. Every additional element is something the user reads instead of deciding, and the mechanic depends on feeling fast.

The comparison target does **not** show its current position or score — founder decision, 2026-08-13. Showing it turns a gut call into arithmetic, and the mechanic depends on the answer being instinctive ([`screens.md`](./screens.md) §4). The score badge is the app's most repeated element, so this is the one screen it must be kept off deliberately.

### Sheet

Radius 20 top corners, `surface.raised`, `e2`, drag handle, no dimmed backdrop below 40% — a warm light ground behind a heavy scrim turns muddy rather than dark. Sheets are the primary modal pattern; full-screen modals are reserved for onboarding and the reveal.

The panel is edge to edge and its content brings the gutter. See *Layout invariants* in §5 for the container, content, footer and scroll rules.

### Share card — 2026-11-02

An image a person takes out of the app. `FirstFiveCard` is the first one.

- **Text only.** No poster artwork, because whether artwork may leave an app screenshot is
  an open licensing question. No image of any kind, the wordmark included, because Android
  captures to a software canvas that cannot read an image view's hardware bitmap.
- **4:5, 360 by 450 points, captured at the device's own pixel ratio.** It needs no second
  version: it fills a feed post, sits whole in a Story, and reads in a message thread.
  Resizing would soften the type, and the type is the card.
- **Parchment ground, Maroon invitation band.** Every card ends by telling a stranger what
  to do and where. Parchment on Maroon is the certified pair, 7.4:1.
- **Ignores the system text size.** It is an image of fixed proportions.
- **Shown before it is shared.** The preview is the card itself, scaled, so what somebody
  approves is exactly what is sent.
- **Always offered, never pushed.** It sits outlined beside the primary action. It names no
  platform, and the OS decides where it goes.

### Empty state

Illustration or large glyph, a `title2` line in DM Serif Display, one `body` line, and exactly one action. Written in the Curious Collector voice: "Nothing here yet" rather than "No results found."

Every list surface needs three distinct empty states that are frequently collapsed into one by mistake: **nothing yet** (new user), **nothing matches** (filter applied), and **could not load** (network or server). They read differently and offer different actions.

### Section header

`sectionHeading` type (a section of a page) or `groupLabel` type (a group inside a sheet or list) in Maroon, uppercase, at the screen gutter — `SectionHeader`'s `size="large"` and default. One line, no rule beneath it. Roles, sizes and the spacing around them are in [`heading-system.md`](./heading-system.md). An optional trailing chevron makes the whole header a button to the full list, which is the Apple TV shelf pattern.

The gutter is load-bearing and is the thing that breaks: a header rendered without the screen's horizontal padding sits flush against the display edge while every row below it is inset by 16, and the result reads as a layout bug rather than as a header. Use the component; do not re-implement it with a bare `Text`.

### Notification row

**As built 2026-08-27** (`app/settings/notifications.tsx`). The inbox is one list on the Paper ground — rhythm, not furniture. The founder's diagnosis was every kind of event running together; the correction is separation, deliberately short of cards.

- **Geometry**: the standard person-row — `Avatar sm` (32), 12pt gap, min height 56, gutter padding, sentence + optional subject line + `caption`/`text.tertiary` relative timestamp. The whole row is the tap target; its hint comes from the routing chain, never hardcoded.
- **Divider**: the house hairline (`border.hairline`, double hairline width) **between** rows only — never after the last row of a section — and **inset to the text edge** (gutter + avatar + gap), so the avatars keep an unbroken left column. Drawn as its own element, not a border. Follow-request rows keep their full-width rule; they are task cards with controls, not lines.
- **Shelves**: at most three age sections — Today / This week / Earlier — via `SectionHeader`, boundaries rounded exactly as `relativeTime` rounds so a row never contradicts its heading. Headings render only when they separate something: two or more shelves, or a Follow-requests section above. No per-type grouping, tabs, or filters.
- **Unread**: three signals for one bit — `surface.raised` tint over the whole entry (its action button included), an 8pt Maroon dot, and a spoken "Unread." prefix. Read is settled by seeing: the first paint is always the unread one.
- **Row actions**: Approve / Decline / Follow back sit inside their row, inset to the row's own text edge, at the compact button size. State-changing social controls are `secondary`; the inbox is never a sea of Maroon.

### Reaction control

**As built 2026-08-27** (`src/ui/components/ReactionControl.tsx`). One component wherever a reaction can be attached — a feed activity or a comment — because the founder's device finding was the same gesture doing different things one swipe apart. The grammar, in order: the heart, filled Maroon when the viewer's reaction is active and outline when not; then the distinct reaction glyphs present, most common first, capped at three; then the total count, absent entirely at zero. A tap toggles the default `love`; a long press opens the six-glyph picker, anchored inside the row directly above the heart — never floating. Tapping or long-pressing the cluster or count opens the reactor list (each person, and which reaction), the same `ReactionDetail` sheet on both surfaces.

The control stays a heart rather than becoming the viewer's own glyph: the cluster beside it already shows that glyph, and one emoji twice in one row reads as a duplicate rather than as two statements. The feed's old summary band above the action row is gone for the same reason — it said what the control now says, a line apart. PRD §14 carries the full contract, including the visibility rule: a reactor the viewer may not see is absent, never anonymised.

### Poster shelf and poster grid

Two ways to show artwork in bulk, both from §7's rules. They are the app's only decorative surfaces and they earn it by being *low-detail on purpose* — a wall of covers is atmosphere, and any label on it competes with the next screen the user is trying to reach.

**Shelf.** Horizontal scroll of `poster.md`, 8–12pt gutters, a section header above it, and the last card clipped at roughly 70% so the row visibly continues. That clip is the whole affordance; a shelf that ends flush looks like a complete set.

**Grid.** Three columns, 4–6pt gutters, radius 8, no titles. Titles under a grid double its height and halve how much of a collection is visible at once, which is the opposite of what a grid is for. Every tile is a button to its title page, and the accessibility label carries the name and year the tile does not show.

A shelf gets a real reason for its title — "Because you loved Inception", "From your watchlist" — never "Recommended for you". PRD §13 requires every recommendation to carry an explanation derived from stored signals, and the shelf header is where that explanation lives.

### Loading

Three states, and using the wrong one is the common failure:

- **Cold launch**, before the JS bundle can render anything: the native splash. Brand mark on `surface.base`, no spinner, no text.
- **The app is up but the session is not resolved**: the full-screen loader. A rounded-square tile in `surface.raised` at radius 20 with `e1` and the brand mark inside, the wordmark beneath it, and a small Maroon activity indicator. It is the only place the app shows an indeterminate spinner, because it is the only wait whose length is genuinely unknown.
- **A list whose shape is known**: skeleton rows in `surface.sunken`, matching the real row's geometry. Never a spinner, and never the word "Loading…" — a spinner in a list discards the layout information the app already has, and text where content will be reads as an error message.

### Icon toggle — canonical, 2026-08-28

Two glyphs in one segmented cell: *pick a way of looking at this screen*. Hairline-bordered
group, `control.chipHeight` tall, each cell a `minTapTarget − space[2]` square; the selected
cell is filled Maroon with `semantic.actionText`, the other is `surface.raised` with
`text.secondary`. `radiogroup` on the group and `radio` on each cell — never a switch,
because neither state is "off": the reader is always looking at one of the two.

**One component, two callers, and that is the rule rather than the implementation.**
Collection's Poster/List control and the Feed's Feed/Leaderboard control are the *same*
component. They behave differently on purpose — Collection persists its choice across
launches, the Feed deliberately does not (PRD §11, §14) — which is exactly why they have to
look identical by construction. Two controls that behave differently and merely look
similar drift into two dialects of one idea at the next tuning pass.

**Exactly two options.** Not a limit awaiting removal: at three this stops being a toggle
and becomes a segmented control, which this system already has with room for labels. A
glyph-only cell is legible because there are two of them and the pair is a question with
two answers; a third unlabelled icon is a guess.

**The left cell is the default.** Whatever a fresh install or a fresh launch opens on sits
on the left, so the control reads as its own default rather than asking the reader to
discover that it does.

**Glyphs must not be borrowed across toggles.** Collection's list glyph means "the other
way of drawing this same thing"; the Feed's left cell means "the ordinary homepage", so it
takes `newspaper-outline` rather than reusing `list`. Two toggles wearing the same glyph
would claim they answer the same question.

### The content header row — canonical, 2026-08-29

A tab's *content* may have a header of its own, below the app bar: a heading on the left
naming what is directly beneath it, and at most one control on the right acting on it.

```
TRENDING NOW                         [Feed] [Trophy]
THIS MONTH ▼                         [Feed] [Trophy]
```

**Controls that switch content belong here, not in the app bar.** The app bar is the one
row identical on every tab — wordmark left, bell right — and that sameness is what makes
it a landmark. A control appearing there on one tab only moves the landmark, and puts a
decision about content among the chrome. The Feed/Leaderboard toggle spent a day in the
app bar and was moved for exactly this.

The left occupant is a `SectionHeader` or a section-sized selector (below); both read at
`sectionHeader` weight in Maroon, so the row has one voice whichever is showing. It is
drawn only when there is something beneath it to name — a heading over an absent shelf is
a label for nothing.

### Section-sized selector — canonical, 2026-08-29

`MediumSelector` takes a `size`: `title` (DM Serif at `title1` — a screen's own name, as
Collection and For You use it) or `section` (uppercase Maroon `sectionHeader`, with a
smaller chevron). The open sheet is identical either way.

A prop rather than a second component, for the same reason `IconToggle` is one component
with two callers: this is one interaction — tap, choose from a sheet — and two
implementations of it drift into two dialects at the next tuning pass. What changes is
type size, not behaviour. Uppercasing is a *style*; the accessible name keeps the readable
spelling, so a screen reader does not spell out "T H I S  M O N T H".

### Leaderboard row — canonical, 2026-08-28, revised 2026-08-29

```
rank · avatar · [ name  @handle          ] · count
                [ 91% Match · 37 shared  ]
```

The rank column is fixed-width and right-aligned, so avatars line up whether the rank is 1
or 48 and the digits themselves line up — which is what makes a column of numbers
scannable.

**Name and handle share the first line.** The name is primary and keeps its intrinsic
width; the handle is muted and shrinks first. The count never shrinks: it is the other
thing the screen is for, and a long display name must cost the handle its width rather
than the number. Stacking them, as the first version did, spent the second line on a
handle and left nowhere for the row's actual social value.

**The second line is Match and its evidence** — the same two forms the profile uses, from
the same `taste_match` row. Secondary in size and tone: a leaderboard's first two facts
are who the person is and what they scored. On the reader's own row it is the word **You**
and never a self-Match — `taste_match` refuses that case, and an empty `Match TBD · 0
shared` on the row somebody looks at first would be the feature appearing broken.

**The whole row is one tap target.** Not the avatar, not the name — the row. No chevron
per row and no second Profile button: an entire row that is obviously pressable does not
need a mark saying so.

The top three carry `tone="action"` on the **rank only**. No medals, no metals, no podium:
gold/silver/bronze would be three new colours in a two-colour system, and the app's own
accent already means "this is the part that matters". The treatment keys on the *rank*
rather than on the row's index, so a three-way tie for first accents three rows and the
next person is fourth.

The reader's own row takes a `surface.raised` fill and a `· You` suffix on the name — a
fact about the name, not a second statistic competing with the count in the row's tail.
When their rank is past the end of the page a pinned row is drawn below the list instead,
carrying the rank, the word You, the denominator, and the count. The two are mutually
exclusive by construction: the pinned row is drawn only when no visible row is the
reader's, so nobody sees themselves twice.

Metric selection uses the **same `Chip` row as Search's filters**, wrapping rather than
scrolling — four short words fit on one line at every supported text size, and a scrolling
row of four hides the fourth on the narrowest phone.

### Limited profile shell — canonical, 2026-08-28

What a private account the viewer has not been approved by draws: avatar, display name,
`@handle`, the Follow/Requested control, and one concise line — *"This account is
private."*

The rule is what it must **not** draw. No empty versions of the normal profile sections,
no zeroed stat row, no skeletons that never resolve. `ProfileIdentity`'s `stats` prop is
optional precisely for this: absent stats mean "this viewer is not entitled to these
numbers", where a row of zeros would be a claim that somebody has no followers and has
ranked nothing. Nor is any query issued for private content in order to render a
placeholder from its failure.

The same identity appears **in lists** now — followers, following, mutuals — and there it
carries a small `lock-closed` glyph beside the handle, with the word "Private" in the
accessible label. Without the marker a row that looks like every other row opens to almost
nothing, which reads as breakage rather than as privacy.

### Pending and offline

Queued writes render with a `pending` marker per [`offline-sync.md`](../architecture/offline-sync.md) §4: the row stays fully legible at 70% opacity with a small Sage sync glyph. Not a spinner, and never a greyed-out row — the user's action did happen, it just has not reached the server.

Actions that cannot be queued — ranking, blocking, reporting — are **visibly disabled with a reason** when offline rather than failing on tap. PRD §5's offline voice applies: "Saved on this device. We'll sync when you're online."

---

## 9. The ranking reveal

PRD §5 grants exactly one surface real animation, and [`client.md`](../architecture/client.md) §5 identifies this as the product's payoff moment.

The composition, revised for the contrast finding in §1:

A **deep Maroon panel** fills the center of a Paper screen. The **score** sits on that panel in DM Serif Display at `reveal` size in **Parchment**, measuring 7.4:1. Title and rank context sit below in `title2` and `footnote`. The panel is the only place in the app where Maroon appears at that scale, which is what makes it feel like an award.

**Maroon since 2026-08-16, on a founder device report.** It was Amber, which is the milestone colour — so the one moment the app states a score at its largest was the only place that did not use the score system. `ScoreBadge` has been Maroon in every list and on every title page since 2026-08-16; a reveal in a different colour reads as a different *kind* of number, and the badge the user meets a second later then looks like a demotion. Amber keeps the milestone fills it was always for, and §1's fills-never-ink rule is unchanged — the panel simply moved from one certified pair to another.

The number still carries the whole meaning. There is deliberately no red/yellow/green grading, for the reason in §3: that triad judges the film rather than the viewer's response, and it fails for red-green colour vision deficiency.

The sequence: the comparison screen clears, the panel scales up from 92% while fading in over roughly 280ms, and the score counts up to its final value over roughly 500ms, settling with a small overshoot. Total under a second. It resolves to a still composition that is worth screenshotting, because it will be.

The score is what counts up, not the ordinal — amended 2026-08-15. This is a better moment than the one it replaces: `#4` counting up from zero passes through three numbers that would each have been a lie about a different film, whereas `8.7` climbing to its value is the same claim getting more precise. It also survives a long list, where an ordinal reveal degrades — `#118` is an anticlimax in a way `9.1` is not, and the reveal fires most often for users who have ranked the most.

The count-up is over the score's own range, not from zero, so a *I didn’t like it* title does not sprint through the entire scale to land at 1.2. Start at the low end of the title's band and count to the value: the animation then reads as placing the title within a bucket the user already chose, which is exactly what just happened.

Under `prefers-reduced-motion`, the final composition cross-fades in with no counting and no scale.

---

## 10. Accessibility

Beyond the contrast work in §1 and §2.

**The comparison screen is the hard case.** Two posters side by side with no text is unusable with a screen reader, and it is the core mechanic. Each card exposes an accessibility label naming the film and its year and nothing else, the question is announced as a heading, and the three controls carry explicit labels — "Undo last comparison," "Too tough to call," "Skip this comparison." Tapping a poster is a button, not an image.

**Every tap target is at least 44 × 44**, including the bucket chips, the reaction row, and the poster tiles in a grid.

**How a 32pt chip meets that (as built, 2026-09-07).** Slop, not size: `theme.layout.chipHitSlop` is `{ top: 6, bottom: 6, left: 4, right: 4 }` — vertical is `(44 − 32) / 2`, horizontal is half of a chip row's `space[2]` gap so two neighbours' slops meet without crossing — and `FilterChip`, `SortMenu`'s options and the title page's genre chips all carry it. `IconToggle`'s two cells touch, and React Native hit-tests siblings last-first, so an inner slop on the second cell would take the first cell's own edge: its slop is vertical on both cells and horizontal on the *outer* edges only (`space[2]`, making each 36pt cell 44 wide). `SectionHeader`'s trailing action fills the 44pt row it already sits in rather than hugging one line of footnote. `MediumSelector`'s option sheet took `Sheet`'s `statusBarTranslucent` and inset-aware bottom padding at the same pass. The six were the pre-GTM audit's list, measured on Android; nothing grew visibly. `SeasonPicker` still presents as a native `pageSheet` (deferred-roadmap §58), and sheet heights are not unified — both were out of that pass's scope.

**The profile's social row (2026-09-15, moved 2026-09-16).** Full width under the identity block, the first glyph aligned with the bio at the gutter, in the order TikTok, Instagram, X, YouTube, Website. Five 32pt cells `space[3]` apart with 6pt slop on every side, so each answers 44 × 44 and neighbouring slops meet without crossing. (While it sat in the name column it was 44 × 40 for lack of width; moving it removed that concession.) Pinned in `touch-targets.test.tsx`. The glyphs are `icon.sm` in `text.secondary` — **never the platform brand colours**, which would put five companies' palettes above somebody's bio.

**Color is never the sole carrier of meaning** — buckets pair with labels, sync state pairs with a glyph, selection pairs with a checkmark and border. The score badge carries a number, and because the bucket ranges do not overlap that number states the bucket on its own.

**A score badge announces itself in words.** `8.7 out of 10, I liked it` — not "8.7", which a screen reader will read as a bare number in a list of titles with no indication of what it measures. The unranked badge announces `Not ranked. Rank this title.` and is a button.

**A poster grid tile carries the label the grid does not show.** §8's grid has no titles by design, which is a visual decision and must not become an accessibility one: every tile exposes the film's name and year.

**Motion respects the system setting**, including the reveal. `useReducedMotion` (`src/ui/motion.ts`) reads it *and* subscribes to it, because somebody turning it on mid-session is very likely doing so because of something they are looking at right now. Every animation added by the 2026-09-08 interaction pass honours it by not running at all — a slower shrink is still a shrink. **Haptics do not consult it**: it is a motion setting, and the system's own haptic switch is the one that governs those. Conflating the two would take feedback away from a reader who asked only for stillness.

**Dynamic Type is supported to 200%.** Rankings, comparison, and settings are the screens most likely to break and are the ones to test first. The compact row (§8) joins that list: it is built to a 60pt rhythm, and the poster must not clip the text block when type scales — the poster's height is fixed, so the row grows and the artwork stays where it is.

---

## How the product name is written — canonical, 2026-09-13

**Two forms, by what the name is doing** (founder, 2026-09-13):

- **The graphic — logo, wordmark, lockup: `bingd.`**, lowercase, with the period. The
  period is part of the mark.
- **Plain human-readable text: `bingd`**, lowercase, no period. Labels, headings,
  buttons, body copy, accessibility labels and documentation prose.

This replaces the 2026-08-23 rule, which carried the wordmark's period into running copy
(`bingd. score`, `Share off bingd.`). In a label the period read as a stray full stop,
and in the middle of a sentence it read as the sentence ending early.

### In the interface

Write the name as a word: `bingd score`, `bingd Awards`, `Share off bingd`,
`People on bingd`, `Tells whoever runs bingd about this review`.

**Sentence punctuation is ordinary punctuation.** *"Welcome to bingd."* keeps its full
stop, because it ends the sentence, not the name. So do *"You will not see each other on
bingd. Any follow between you is removed"* and *"Join me on bingd. <link>"*. A label or
heading that does not end in a full stop anywhere else in the app does not gain one here:
*"You have been invited to bingd"*.

**Uppercase keeps the name lowercase.** A section header is upper-cased by
`SectionHeader`; the awards shelf passes `exactCase` so it reads `bingd AWARDS` rather
than `BINGD AWARDS`.

### Where it is not written this way

Where the name is not prose at all, it keeps whatever form the identifier or the mark requires:

- **Identifiers.** Package names, bundle ids, storage keys, query keys, analytics event
  names, table and column names. `app.bingd`, `bingd.pending_display_name`.
- **Domains and URLs.** `bingd.app`, `bingd.app/u/<username>`. The period there belongs
  to the hostname.
- **Platform-imposed fields.** Store listing titles, legal entity names and anything a
  platform validates against its own format. The store listing copy
  (`store-assets/`) belongs to the marketing thread and still carries the period. If one of these forces another spelling,
  note it here rather than letting it spread back into the app.
- **The graphic.** `Wordmark.tsx` and the brand lockup draw `bingd.`, and so does any
  image asset of the mark.
- **Owned elsewhere, and not yet changed (2026-09-13; updated by #241).** #241 writes the
  name as `bingd` in the sign-in email subject (`Your bingd sign-in code`), the support
  greeting (`Hi bingd team,`) and the invite push (`joined bingd from your invite`); the
  auth email body keeps `bingd.` as its masthead wordmark. Still carrying the period: the
  support mailto subjects (`bingd. support` / `bingd. feedback`), which the web support
  page and the mail filter extend and so change with them, and the web pages. Web belongs
  to the marketing thread. The push copy needs its own `push-sender` deploy, and the email
  subject a re-apply of the auth config, before either reaches anyone.

  **The lifecycle email follows the rule above** (2026-09-17). `emails/welcome/` writes the
  name as `bingd` in every sentence and keeps `bingd.` only as the masthead, which is the
  wordmark. Its subject is *"Welcome to bingd, let me know what you think"* (2026-09-18).
  `emails/welcome/email.test.mjs` rejects a period after the name that is followed by a
  lower-case word (a branded period) and accepts one that ends a sentence, checked against
  fixed examples in both directions.
- **A person's own words.** A display name, a comment or a note that contains `bingd.` is
  theirs and is never rewritten.

Code comments, JSDoc and test names are prose about the product rather than product
copy; either spelling is fine there and neither is worth a diff.

### Colour

The maroon token belongs to the **wordmark**, and to a label that is naming the product
as a source — the `bingd` score beside `Following` is one, because there the name is
distinguishing two populations. It does not belong to every sentence that happens to
contain the word. A screen where three unrelated phrases are maroon has no hierarchy
left to spend.

## 10b. Interaction motion and haptics — the doctrine (2026-09-08)

Added after the pre-launch premium pass. `expo-haptics` and `react-native-reanimated` had both been dependencies since the first build and neither had ever been imported by `src/`; this section exists so that what was added stays a system rather than becoming a habit.

**Six rules.**

1. **Motion explains a state or a change.** If it is not saying *this became that*, or *this is the surface you pressed*, it does not go in. Decorative motion is the failure mode, not the ambition.
2. **High-frequency controls get consistent physical feedback.** A chip, a button, a poster tile and the Rank control are all *things you press*, so they all give by the same amount. One control that responds and its neighbour that does not reads as the second one being broken.
3. **Haptic intensity maps to the importance of the act**, and the mapping lives in one file. Light for a reversible state change, medium for a judgement, success for a completion. Nothing else, and nothing chosen at a call site.
4. **Animation is short and subtle.** 90–160ms for a press, ~280ms for the one entrance in the app. Nothing overshoots; nothing blocks; nothing loops.
5. **Reduce Motion is respected by not animating**, never by animating slower. Haptics are separately governed by the system's own haptic switch — see §10.
6. **Prefer a shared primitive to a one-off value.** A magic `0.96` in a screen is how the second screen gets `0.94`.

**The shared primitives, by name.**

| | Where it lives | What it is |
|---|---|---|
| `hapticSelection` | `src/ui/haptics.ts` | A lightweight, reversible state change the reader made — bookmark, filter chip, a person added to a group. |
| `hapticDecision` | `src/ui/haptics.ts` | A judgement that goes to the server. In practice: answering a ranking comparison, and nothing else. |
| `hapticSuccess` | `src/ui/haptics.ts` | An act completing. One thing in this app is one: a ranking arriving at a score. |
| `usePressScale` | `src/ui/press.ts` | The press give: scale to **0.975**, 90ms down on `Easing.out`, 160ms back. Returns `onPressIn` / `onPressOut` / `pressStyle`. |
| `usePulse` | `src/ui/press.ts` | A one-shot 1 → 1.18 → 1 acknowledgement for a control that has just turned *on*. |
| `useReducedMotion` | `src/ui/motion.ts` | Pre-existing. Both hooks above consult it. |

**What must never buzz**: scrolling, navigation in either direction, an ordinary `Button`, and anything the app does on its own — a query resolving, a cache filling, a screen appearing. A haptic answers something the reader *did*. `src/ui/interaction.test.tsx` asserts the silences as hard as the sounds, because the likely failure is not a missing buzz but haptics spreading until the phone buzzes at everything and the vocabulary means nothing.

**Where the press give is applied**: `FilterChip`, the poster-wall tile, the ranking comparison card, the Rank/Ranked control and the title page's icon actions. Deliberately **not** every `Pressable` — a list row whose ordinary behaviour already feels right is left alone.

**`Button` is deliberately excluded, and the reason is structural rather than aesthetic.** It was included for one round. `Button`'s *parentage* is load-bearing: callers put two of them in a row inside `flex: 1` slots, and four suites assert exactly that — `expect(rank.parent).toBe(notNow.parent)` for a pair that must share a row, `button.parent.style.flex === 1` for a pair that must take equal halves. A wrapper gives each button a parent of its own and breaks five such assertions, all of them founder locks about layout. Shipping the scale would have meant weakening the only guard the repo has that two controls still share a row, in exchange for a fraction of a point of travel on a control that already dims under a thumb. Revisit it by giving `Button` a layout-forwarding wrapper and updating those locks deliberately.

**One implementation note that cost a rewrite.** The transform is on a bare `Animated.View` *wrapping* each control, not on `Animated.createAnimatedComponent(Pressable)`. The animated component is correct at runtime and does not expose `style` on its host node to the test renderer, so ten existing assertions about founder-locked geometry and colour — the chip's 32pt height and 44pt slop, the Rank button's 150–170 max width, the social chips' Maroon hairline — silently stopped being able to see what they were about. A wrapper costs one styleless host `View` and keeps every one of them. The reasoning is recorded in `src/ui/press.ts`.

**The ranking payoff.** The reveal is the one entrance in the app: opacity 0→1, scale 0.94→1 and a 10pt rise over 280ms on `Easing.out(cubic)`, applied to the score panel and the identity block but **not** to the buttons beneath them — a control that slides while a thumb is travelling toward it is the one kind of motion that costs something. The success haptic fires from the same mount effect. No confetti, no bounce, no stagger, nothing blocking. `src/features/ranking/ranking-feedback.test.tsx` pins the RPC counts alongside the buzz, because a completion animation is exactly the shape of change that could produce a duplicated ranking.

**Explicitly deferred** and not to be added without real-user evidence: shared-element poster-to-title transitions, parallax, animated tab navigation, page-enter/exit animation, blur-heavy effects, illustrations, and any second animation library.

---

## 11. Keeping the system honest

Two mechanisms, both cheap, both preventing the failures this document exists to catch.

**A contrast test.** A unit test computes WCAG ratios for every semantic foreground and background pair in the token file and asserts the required threshold. The Amber and Sage failures in §1 were found by measurement, and a test is how they stay found — including for any color added later. It now runs every text tone against **both** Paper and Parchment, because both are real backgrounds and `text.tertiary` on Parchment at 4.7:1 is the pair with the least room.

**A score test.** The derivation in PRD §10 has three edges that each produce a plausible wrong answer: a band of one (must not divide by zero), the bottom of a band (must reach the range's low exactly), and the boundary between two bands (must not overlap, or a score stops implying a bucket). All three are asserted.

**A lint rule banning raw color literals** in `src/features/` and `src/ui/`, so a hex value can only appear in the token file. Without it, a hardcoded `#D4A64C` reintroduces the exact defect this document opens with.

---

## 11b. Reusable UI rules (founder delta QA, 2026-09-21)

Rules found by device QA that apply beyond the screen they were found on. Each names the
component that already implements it; a new screen reuses that, not a copy.

**Detail pages: a large hero title, and a compact nav title only once it has gone.** A
detail page (a title, a list, any future entity page) opens on a full-bleed hero with its
large title on Paper beneath it. The navigation is drawn over the artwork (`TitleTopBar`)
and gains its Paper ground as the hero leaves; the compact title appears in the bar **only
after the large title has scrolled out of view**. Never both on screen at once. The
arithmetic is one hook, `useHeroReveal`, and the artwork one function, `heroArtwork`
(backdrop → parent's backdrop → blurred poster → the plain collapsed band). A list borrows
its first title's artwork.

**Compact title rows share one state-aware trailing contract** (`TitleRowActions`).
Ranked → the reader's own score circle, alone. Not ranked → the Maroon `+` and the one-tap
Watchlist, whatever the reason it is not ranked. A series gets only `+`. Share is not a row
action in browse, search or list contexts; the title page carries it. Search, list and
Collection rows use the same component, so they cannot disagree.

**Primary/secondary action pairs sit side by side** (`ProfileActions` is the reference):
two equal halves in one row, the secondary act leading, the Maroon fill on the trailing
primary act, `fit` so a two-word label stays on one line at 320pt. Not two full-width
stacked bars.

**Numbering replaces a visual anchor; it never shifts row geometry.** A number on a
numbered list is a plate centred on the poster's own centre line (`ListItemRow`), so the
poster, title and trailing actions are at the same x whether numbering is on or off, and a
1-, 2- or 3-digit number grows symmetrically about that line.

**Reuse the ranking/log detail components; do not build a parallel flow.** Logging another
watch is the log sheet in rewatch mode (`LogAnotherWatchSheet`: same header, same *How was
it?* bands, same rows), and editing a watch uses the same rows (`WatchDetailsRows`: Who I
watched with, Note, Watch date — the log sheet's `SheetRow`, `CompanionPicker`, `NoteInput`
and `WatchDatePicker`), all closed by default.

**Historical versus current opinion.** A watch's score is the opinion held at that watch
(its post's frozen `payload.score`); Watch History and the Feed both show it and neither
moves when the reader later updates their rating. The current score is the title page,
Collection, Search and list rows, all refreshed by one path
(`invalidateAfterCollectionChange`).

**Secondary prose uses `bodySecondary` (15/22), one step below `body`.** A list's description and a watch's note are writing that sits under a title or date, not the page's subject; they use this token, never a one-off size. Titles, dates, actions and controls keep their own tokens.

**Every first load shows the loading language.** A screen whose header is up while its first request is pending draws the standard skeleton (`SkeletonRow` / `SkeletonTile`), never an empty area.

**Two ranking states on screen, three underneath** (`rankingStateOf` → `rankingPresentationOf`).
A placed title shows its score (filled Maroon circle). Everything else — never touched,
watched or imported and never ranked, or a ranking left unfinished — shows the ordinary
unranked treatment: `+` on a compact row, **Rank** on the title page. No dashed ring, no
Finish pill, no *Ranking not finished*. The internal state decides only what the tap does:
an unfinished native placement resumes its session (`resumeSubject`; `rank_start` restores
the comparison and the answers and never opens a second session), anything else opens the log
sheet. Closing a first placement keeps its session for that resume; closing a re-rank cancels
it. A Letterboxd star is never a bucket, so an import is always plain unranked.

**Row edit affordances are small text** (`Edit`, optionally with a small pencil), never a
large bare glyph. Destructive row actions on an owned list are revealed by a horizontal
swipe (`SwipeToRemove`, horizontally dominant moves only, never during a drag) and confirmed
by a second tap, with the same action available as an accessibility action.

---

## 12. Open

| Item | Who decides |
|---|---|
| Illustration style for empty states and onboarding | Founder, once a source is chosen |
| Whether Midnight ships as a dark theme before mass market | Deferred — PRD §5 |
| Whether the score badge should tint by score rather than by bucket | Founder. Beli tints continuously; this system has no certified fill between Maroon and Sage, so a ramp needs new hues measured and added to §3 |

Items resolved by the founder and recorded rather than left here: the tab structure and whether a comparison card shows its opponent's rank, both 2026-08-13 ([`screens.md`](./screens.md) §2, §4); the score display and the base surface, both 2026-08-15 (§1, §8, §9).
