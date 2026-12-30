# bingd. UI and brand guide

## Current baseline · 2026-12-30

Use the [screen map](screens.md#current-route-map) and [theme source](../../src/ui/tokens/wine.ts) for the refreshed interface. Keep a maroon header, cream canvas and white activity surfaces. Use the actual graphic mark. In prose write bingd, reserving the dot for the graphic wordmark. Preserve poster contrast and title-derived accents with a readable fallback. Never copy an earlier mock's appearance picker into the live flow.

| Surface | Acceptance check |
| --- | --- |
| Production and preview | Cream artwork on maroon for production. Reversed treatment for the Honey preview. Store listing art has a separate workflow. |
| Inbox | Top-align leading image, initial or award art with the first line of text. Keep the same alignment for wrapped names and multi-line descriptions. |
| Write a review | Spoilers and Save review share a row. Fit the label on one line without losing the checkbox, action or readable tap targets. Keep the privacy explanation and keyboard clearance. |
| Progress | Leave room below the flame glyph in the streak celebration. Preserve visible focus and readable labels on earned and locked awards. |
| Recommendations | Keep headline art legible and bookmark and dismiss separately tappable. Hide a personal score for unranked Group Picks. |
| Store captures | Apply the [store guide](../maintenance/store-screenshots.md). Historical templates retain their own fonts until an approved redesign. |

Check Android and iOS, large system text, keyboard-open layouts and return paths. The remaining December 29 measurements describe the design specification. Check actual component constraints before applying them to a different device.

**Mobile · December 29, 2026 · Preview 29 · Design specification**

A viewer should recognize the film, see where it ranks and know what to do next. Let the artwork carry the mood. Use the same type, spacing, controls and navigation on iPhone and Android so someone switching devices can act from memory.

This guide covers the current maroon and cream design. It supersedes the older uppercase heading, circular score and appearance chooser examples for this design. Measurements use logical points. The 35-point title spacing and first-frame color behavior below are targets for this pass.

## 1. Identify the screen

| Screen | First thing the viewer sees | Example |
| --- | --- | --- |
| Ordinary destination | Maroon masthead with the actual logo. Put the page name in black in the content when it adds context. | Edit Profile, Drawn to Adventure |
| Section-led destination | Start with the first maroon section heading. Omit the generic page label. | Trending now, Account settings, Today, bingd. Awards |
| Collection or For You | Maroon section selector with chevron, with filters and view controls alongside. | Watched, Unranked, Recommended |
| Title or watch flow | Full-bleed artwork under the status bar. Keep Back, Close and the task label inside the safe area. | Lilo & Stitch, Log rewatch, Ranked |
| Guided setup | Shared centered logo and four-part progress. Sign-in uses a left-aligned logo in its content. | Set up your profile, Your First Five |

On pushed pages place Back before the logo. Keep a meaningful action such as Save on the right. Preserve the previous scroll position on return. A sheet gets one clear dismissal path in addition to system gestures.

**Use the supplied filmstrip and lowercase wordmark.** Preserve their proportions and the period. Use cream lettering on the maroon masthead with the tan period. Use the dark wine lockup on paper. The staging launcher uses a maroon symbol on cream. Production uses cream on maroon.

### Header behavior

Keep the main tab bar at the bottom and the maroon masthead pinned at the top. The standard masthead has a 34-point visual row with 10 points above and below. The system status area uses the same fill and takes the device inset exactly once. Keep the logo at the left, with the contextual action at the right. Expand for large text if needed. Avoid introducing a second persistent row for the screen name.

On cinematic detail pages leave the picture visible behind the status bar. As the hero scrolls out, fade in the opaque canvas and compact ink title, with a 44-point control row below the inset. Reverse on scroll back. Keep the Back action available throughout. Verify only one title is announced at each scroll position. For ranking, scroll the artwork with the page and keep the Close action clear of the notch at rest.

## 2. Apply the hierarchy

| Role | Treatment |
| --- | --- |
| Page title or featured movie name | Playfair Display 700, near-black ink. Use the shared page or media heading role. Standard setup title 28. |
| Section or selector | Playfair Display 500 in editorial maroon. 22 for standard sections, 21 for compact Search sections. Use sentence case and preserve proper names. |
| Feed actor, movie in a list, primary action | Figtree 700 in the surrounding type size. Keep names in ink on light surfaces. |
| Body and supporting information | Figtree 500. Body 16 with 24 line height. Reserve quieter tones for dates, metadata and explanations. |
| Score | Lilita One, one decimal. Keep the number centered and reserve enough space for 10.0. |

Wrap headings before they collide with actions. Use the title hero’s standard and single compact sizes. If the compact size still needs a third line, allow it. Keep the complete name and platform-specific line heights, including room for descenders in *Marty Supreme*. Preserve exact movie capitalization.

| Color role | Value |
| --- | --- |
| Canvas · card or sheet · inset | `#FBF8F4` · `#FFFFFF` · `#F5EBDD` |
| Primary ink · supporting text · metadata | `#242326` · `#5F5A56` · `#6E6862` |
| Masthead, primary actions and score fills · editorial headings | `#773744` · `#572839` |
| Header lettering · period · wordmark on paper | `#FDEFE6` · `#DAB99A` · `#491D27` |

Read values from shared theme roles. Keep action, score and heading roles separate even when two colors match. Artwork may tint the title action and personal score when contrast allows. Fall back to the maroon role if the label cannot reach 4.5∶1 on the fill. Keep page titles in ink and section headings maroon.

## 3. Space and imagery

- Use a 4-point grid with 16-point page gutters. Allow 24 between normal sections, 12 from a heading to content and 8 to explanatory text or controls. Count the space already inside an action row.
- On title pages use **35 between sections** including About, Where to watch, Cast and Trailers. Keep the space inside each section unchanged. Collapse empty sections and their gaps.
- Use 12-point card corners, 8 for ordinary controls and 20 at the top of sheets. Use the shared artwork radius for thumbnails. Posters are 2∶3 and standard stills 16∶9.
- On title pages begin the bottom fade around 64% of the image height. Finish in the canvas color behind the title. Protect status icons and controls with a subtle dark overlay at the top. Check both bright and dark images.
- Match the log and ranked artwork, poster and title positions on the same phone. Keep the original tall framing where it fits. Allow scrolling on short screens, including with large text. Keep the primary action reachable above the home indicator.

## 4. Make familiar patterns behave alike

**Scores and ranking.** Use rounded rectangles for badges throughout lists, Search, Feed and detail sheets. The standard badge is about 1.35 times as wide as tall with a 10-point radius. For the standard list badge use a font size of 51% of the badge height and line height of 115% of that font size, rounded to whole points. Scale the container with the number. Preserve the outline on artwork and distinguish a season average with a text label. Large standalone score readouts can remain unboxed. Use a dash for an unavailable score. Start ranking enters the session directly. Show results in final rank order, best first, with Done and a continuation only if titles remain.

**Grouped posts.** One actor, headline, timestamp and interaction row. Only the artwork scrolls. Use the same spacing and “+N more” treatment for awards and posters. The count opens the group. Each row opens its exact title, season or earned award for that person. Separate spoiler controls from navigation. A tap on the actor opens their profile.

**Awards.** Use the illustrated symbols with transparent backgrounds in the carousel. Retain the character’s silhouette and expression across bronze, silver and full-color gold. Mute locked awards and explain progress in text. Show up to five distinct earned awards on a profile. Put pins first and fill the remaining places in automatic order.

**Search.** Show recent searches only when present, followed by Popular and bingd. Categories. Start with Popular on a clean account. Reserve “No results” for a completed query. Support ordinary punctuation and abbreviation variants while retaining the original movie title in results.

## 5. Teach through the first five

1. **Profile.** Ask for one decision at a time. Use a black step title, persistent field labels, specific inline errors and an action reachable with the keyboard open.
2. **First Five.** Let the viewer pick and rank movies. Keep the count of movies placed distinct from the four setup stages. Keep “How was it?” and its choices consistent with everyday ranking. Show the completed list highest first.
3. **History.** Explain what an optional import adds before asking for a file. Preserve an obvious way to continue without importing.
4. **Friends.** Use maroon group labels for suggestions. Let people continue without following anyone. Explain the benefit of notifications before requesting permission. Both accepting and declining should lead into the app.

Use four thin segments for setup and five dots with a text count for ranked films. A failed grid should leave movie search usable. On a short phone, allow the field and action to scroll into view and leave at least 8 points of clearance from the keyboard or home indicator. If the import fails, preserve Retry and a way to proceed without a file.

The progress indicator represents these four parts even when a part spans several screens. Keep the footer stable while the content scrolls. Omit the tab bar, bell and appearance picker. Returning users can see a separate update tour with actual app screenshots and a clear finish. New users should land in the app once, without a second tour.

## 6. Voice, states and accessibility

Write like a friend who remembers the movie. Use direct verbs, sentence case and specific recovery instructions. For example, “We couldn’t sign you in with Apple. Try again or use email.” Keep developer errors out of the interface. Explain review visibility using the actual audience settings. Label private notes explicitly. Make spoiler status visible in text and accessible as a toggle.

- Reuse known artwork, titles and colors immediately. Reserve space for missing pieces. If a color arrives late, keep this visit stable and cache it for next time. Never hold a whole screen for a decorative color.
- Distinguish loading, empty, offline and failed states. Preserve valid content through refresh. A retry should continue the same task and preserve input.
- Reserve at least 44 × 44 points per touch target, with 48-point primary buttons. Keep neighboring hit areas separate. Label icon-only actions. Announce scores once as “9.4 out of 10” and include the season or award owner when needed.
- Target contrast of 4.5∶1 for normal text and 3∶1 for large text and essential control boundaries. Use shape, text or an icon alongside color. Respect reduced motion, text scaling and screen-reader focus when sheets open and close.

## 7. Review before shipping

Compare the same flow at 375 × 667, on a notched iPhone and on a compact Android at normal and 135% system text. Check the starting inset on the Cast rail before scrolling it. Capture first open and repeat visits. Check one long movie title, one missing backdrop, one 10.0 score and a multi-season result. Test a fresh account and a returning one. Verify the keyboard, Back, Close, denied permissions and failed requests. Record the device, build, route, expected behavior, observed behavior and screenshot for each discrepancy.
