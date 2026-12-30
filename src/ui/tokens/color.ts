/**
 * The only file in the app permitted to contain a color literal.
 * Enforced by the lint rule in eslint.config.js.
 *
 * Source: docs/design/design-system.md §1–§3. Brand values are fixed by PRD §5.
 */

/** Fixed by PRD §5. Not open to adjustment. */
export const brand = {
  /** The base surface since 2026-08-15. Parchment's hue with most of the
   *  saturation removed, which is what gives artwork headroom (§1). */
  paper: '#FBF8F4',
  parchment: '#F5EBDD',
  maroon: '#773744',
  ink: '#242326',
  amber: '#D4A64C',
  sage: '#92A895',
  /** Reserved for the future dark theme. Not used in v1. */
  midnight: '#19242D',
} as const;

/** Ink at a given alpha. Shadows and borders use Ink, never black — pure black
 *  on a warm ground reads as a grey smudge (design-system.md §6). */
export const inkAlpha = (alpha: number) => `rgba(36, 35, 38, ${alpha})`;

/**
 * Paper at a given alpha, for the title hero's scrim (design-system.md §7).
 *
 * The hero has to dissolve into the page rather than end at a line, and the
 * page is Paper — so the fade is Paper going opaque, not black going
 * transparent. A black scrim over warm artwork on a warm page reads as dirt.
 */
export const paperAlpha = (alpha: number) => `rgba(251, 248, 244, ${alpha})`;

/**
 * Three surfaces ordered by how far above the page they sit (design-system.md §2).
 *
 * The direction is the part worth getting right: `raised` goes toward white and
 * `sunken` goes toward Parchment, so a card lifts by getting lighter and a well
 * recedes by getting warmer. Parchment was the background until 2026-08-15 and
 * is now the accent — it is where the brand's warmth lives, on the elements a
 * user touches rather than in the empty space behind them.
 */
export const surface = {
  base: brand.paper,
  /** Pure white, not a tint. Paper is already close enough to white that a
   *  tinted card would not read as raised at all. */
  raised: '#FFFFFF',
  sunken: brand.parchment,
} as const;

export const border = {
  hairline: inkAlpha(0.12),
  strong: inkAlpha(0.24),
} as const;

/**
 * Contrast ratios are asserted by src/ui/tokens/contrast.test.ts against *both*
 * Paper and Parchment, because both are real backgrounds now. Ratios below are
 * quoted on Paper / on Parchment; the Parchment figure is the binding one, and
 * `tertiary` at 4.7:1 there is the tightest pair in the system.
 *
 * There is deliberately no fourth, lighter text tone: it would fall below 4.5:1,
 * and the honest fix for "less important" is smaller type or more space.
 */
export const text = {
  primary: brand.ink, // 14.8:1 / 13.3:1
  secondary: '#5F5A56', // 6.4:1 / 5.8:1
  tertiary: '#6E6862', // 5.2:1 / 4.7:1
  /** Ink on an Amber, Sage or Stone fill. All three are fills, never ink. */
  onFill: brand.ink,
  /** Parchment on Maroon, 7.4:1. Stays Parchment rather than Paper: Paper would
   *  measure 8.2:1, but warm-on-deep is the brand's pairing and 7.4:1 already
   *  clears AA with room, so there is nothing to buy by going colder. */
  inverse: brand.parchment,
} as const;

export const semantic = {
  action: brand.maroon,
  actionText: brand.parchment,
  /**
   * The score system: one deep Maroon carrying Parchment, everywhere a derived
   * 0–10 score is stated (founder decision, 2026-08-16).
   *
   * Named rather than reusing `action`, which is the same hex today. A score
   * surface and a button are not the same thing, and a future change to either
   * must not silently repaint the other — the reveal panel is the proof, having
   * spent months Amber because nothing named the score treatment for it to miss.
   *
   * `scoreInk` on `score` is 7.4:1, the same certified pair as `bucketInk.loved`.
   */
  score: brand.maroon,
  scoreInk: brand.parchment,
  /**
   * The score-shaped hole: a filled, muted grey disc with nothing in it (founder,
   * physical QA, 2026-09-08).
   *
   * The rule the founder wants a reader to be able to state after two seconds on the
   * page is **a real score is Maroon and no score is grey**. Nothing else may encode
   * anything — not the size of the sample behind a number, not how fresh it is.
   *
   * So the empty state had to stop being a *variation on a score*. It has been a dashed
   * ring, a cream `surface.sunken` disc, and most recently an em dash inside a neutral
   * ring; each of those is a circle with a mark in it, and a circle with a mark in it is
   * what this page uses to state a number. Filled and empty is the one treatment that
   * cannot be misread as a quiet score.
   *
   * Ink at 16% over Paper, resolved to a literal rather than left as `inkAlpha(0.16)`:
   * an alpha fill takes its colour from whatever is behind it, and this disc appears on
   * Paper and on Parchment both. Never carries text — there is nothing inside it — so it
   * is not a certified pair and has no contrast obligation.
   */
  scoreEmpty: '#D9D6D3',
  /**
   * Maroon, softened to a border weight: the hairline on a control that is a *feature*
   * rather than a utility (For You's control row, founder, 2026-09-08).
   *
   * Sent to you and Group Picks are two of the things this app has that others do not,
   * and they sat in the same neutral grey as the Filters button beside them. They are
   * marked out by their glyph and label going Maroon plus this border; the third stays
   * grey. That is the whole hierarchy — **feature, feature, utility** — and it costs the
   * row no height, no second line and no card.
   *
   * Deliberately weaker than `action`, and deliberately not the selected treatment: a
   * chip that is *emphasised* and a chip that is *on* have to stay distinguishable, so
   * emphasis takes the border alone and `on` keeps the full-strength ring and the
   * Parchment fill.
   *
   * Maroon at 35% over Paper, resolved to a literal for the reason `scoreEmpty` is: an
   * alpha border picks up whatever surface is behind it, and chips sit on both.
   */
  actionSubtle: '#CDB4B6',
  /** Milestone fills. Never text. */
  emphasis: brand.amber,
  /** Watched, completed, sync success. Never text. */
  progress: brand.sage,
  /** Reuses Maroon rather than introducing a red the palette does not have.
   *  Destructive actions are always confirmed with a verb, never color alone. */
  danger: brand.maroon,
  focusRing: brand.maroon,
} as const;

/**
 * Three buckets, always in this order. Not red/yellow/green: that triad says
 * "bad/mediocre/good" about the film rather than about the viewer's response,
 * and it fails for red-green color vision deficiency (design-system.md §3).
 *
 * Stone is a derived warm grey, named so it cannot be mistaken for a brand
 * accent. Amber is deliberately excluded — its job is celebration.
 */
export const bucket = {
  loved: brand.maroon,
  fine: brand.sage,
  notForMe: '#9A8F86',
} as const;

/**
 * The ink that goes on each bucket fill — the "certified pairs" of
 * design-system.md §3, and the reason the score badge can be chromatic at all.
 *
 * Every combination here is measured and asserted. Nothing else in the system
 * puts text on a brand colour, and nothing may without being added here first.
 */
export const bucketInk = {
  loved: text.inverse, // Parchment on Maroon, 7.4:1
  fine: text.onFill, // Ink on Sage, 6.1:1
  notForMe: text.onFill, // Ink on Stone, 4.9:1
} as const;

export type BucketKey = keyof typeof bucket;

/**
 * The three award metals, for the tier dots under a badge (`awards/TierDots.tsx`).
 *
 * **Decorative, and never text or a fill behind text.** Nothing in the system puts ink
 * on these, so they are exempt from the certified-pair rule in design-system.md §3 —
 * they are 8pt dots and the tier they describe is also stated in words in the row's
 * accessibility label. Colour is never the only carrier.
 *
 * Warm rather than literal metal. A true silver (#C0C0C0) reads as a disabled control
 * on Paper and a true gold (#FFD700) is brighter than Amber, which is the palette's own
 * celebration colour and must stay the loudest thing on the screen. These sit under it:
 * bronze is Amber pushed toward the Maroon end, silver is a warm neutral from the same
 * family as Stone, and gold is Amber itself lifted just enough to read as the brighter
 * of the three beside it.
 */
export const tier = {
  bronze: '#A9713F',
  silver: '#9E9C97',
  gold: brand.amber,
  /** Not yet earned: a ring, not a fill. Reads as an outline at 8pt. */
  locked: inkAlpha(0.22),
} as const;

/**
 * **The Leaderboard's medals: a filled badge with the rank on it** (founder Preview QA,
 * 2026-11-07). Unlike `tier`, these fills do carry text, so each is a certified pair
 * (pinned in `contrast.test.ts`, AA 4.5:1 for normal text):
 *
 * - gold — Amber with an Ink numeral, 6.97:1;
 * - silver — the tier's warm grey with an Ink numeral, 5.70:1;
 * - bronze — a deeper bronze than the tier dot with a Paper numeral, 5.48:1. The tier's
 *   own bronze reaches only 3.81:1 with Ink and 3.87:1 with Paper, so the badge cannot
 *   use it. This is the one value here that is not already in the palette, and it is used
 *   nowhere else.
 */
export const medal = {
  gold: { fill: tier.gold, numeral: brand.ink },
  silver: { fill: tier.silver, numeral: brand.ink },
  bronze: { fill: '#8C5A2E', numeral: brand.paper },
} as const;

/**
 * **Other companies' marks, for the import choice only** (founder spec 2026-11-10, §7).
 *
 * Not bingd's palette and never to be used as it: these are the colours of the Letterboxd
 * and IMDb logos, which the Settings row and the provider choice draw at a small fixed size
 * so a person recognises the service they are bringing history from. Each mark sits on
 * `surface.raised`; IMDb's wordmark is Ink on its own gold (contrast 11.5:1).
 *
 * The marks are drawn from Views (`src/features/import/ProviderLogo.tsx`) because the
 * binary ships no SVG renderer and adding one would end OTA delivery. If the brand kits'
 * official raster files are preferred, they replace the drawing without touching a caller.
 */
export const partnerMark = {
  letterboxd: { orange: '#FF8000', green: '#00E054', blue: '#40BCF4' },
  imdb: { gold: '#F5C518', ink: '#000000' },
} as const;

export const color = {
  brand,
  surface,
  border,
  text,
  semantic,
  bucket,
  bucketInk,
  tier,
} as const;

/** Fixed shades for the approved editorial surfaces and award artwork. */
export const editorial = {
  ink: '#572839',
  tourPaper: '#FAF8F1',
  coverLabel: '#fff',
  seasonPaper: '#FFFFFF',
  seasonInk: '#78394A',
  fineFill: '#EEDFC5',
  fineInk: '#39272C',
  dislikedFill: '#46313B',
  dislikedInk: '#FFF8EE',
  comedy: [
    ['#AAA39C', '#F2F0ED', '#D9D4CF'],
    ['#743E27', '#FFE0BC', '#DC9565'],
    ['#425666', '#EFF7FF', '#AABFCE'],
    ['#74401F', '#FFF1AF', '#F7BD3A'],
  ],
} as const;
