# E1 Overlap kit (review copy)

Not approved production art. The symbol is a vector rebuild from geometry measured on the
supplied E1 sheet; the wordmark is DM Serif Display (the app's own font) outlined. Check
both against the originals before they ship anywhere public.

Regenerate everything here, plus `../e1-symbol-on-light.svg` and `../e1-symbol-on-dark.svg`,
with:

    node assets/brand/e1/render.mjs

The run is deterministic and re-measures what it wrote into `checks.json`.
`src/ui/components/E1Geometry.test.ts` holds both the files and `checks.json` to the sheet.

## Geometry (measured on the sheet, reproduced)

| | Sheet (Honey panel, top lockup, launcher) | Kit vectors | Kit launcher PNG |
| --- | --- | --- | --- |
| Perforations | 10: 3 top left, 2 top right, 2 bottom left, 3 bottom right | 10, same | 10, same |
| Central opening, % of mark width x height | 41.8-41.9 x 18.4-18.7 | 41.85 x 18.52 | 41.9 x 18.5 |
| Ink, % of tight box | 62.5-62.9 | 62.68 | 62.7 |

Overlap with the sheet's Honey-panel mark at the same size: IoU 0.97. The differences are
edge pixels.

## Colours (§63, kept by §65.1, fixed)

- Light surfaces: Wine `#491D27` symbol and lettering.
- Dark (Garnet `#5B1E28`): Honey `#F5CD90` filmstrips and period, Cream `#FDEFE6` lowercase
  lettering. Cream is for lettering only.
- Launcher: Honey E1 on Garnet, nothing else. The sheet's launcher tile is Cream on Wine;
  the brief overrides it.
- One colour: black; reversed one colour: white.

## Contents

- `svg/outlined/`: `symbol`, `wordmark`, `horizontal`, `stacked` in `on-light`, `on-dark`,
  `black` and `white`. `compact` (the symbol on its tile) is `on-dark`, `black` and `white`.
- `svg/editable/`: `wordmark`, `horizontal`, `stacked` with live text, which needs DM Serif
  Display installed. The symbol stays a path because its geometry is the master.
- `png/`: transparent scales at real header sizes, @1x/@2x/@3x: a 25 pt symbol, a 28 pt
  wordmark, the horizontal and stacked lockups, and the compact tile at 40 pt. Also
  one-colour symbols at 512 px.
- `favicon/`: 16, 32 and 48 px (rounded tile), 180 px apple-touch, 192 and 512 px.
- `social/`: `og-1200x630.png` and `square-1080.png`, both on Garnet.
- `launcher/`:
  - `ios-1024.png`: opaque master; iOS applies its own mask.
  - `android-foreground.png`: transparent, inside the 66 dp safe circle.
  - `android-background.png`: Garnet.
  - `android-monochrome.png`: white, for themed icons.
- `splash/`: `splash-light.png` (Wine) and `splash-dark.png` (Honey), both inside Android
  12's circular crop.
- `e1-kit-sheet.png`: the comparison sheet. It shows every piece on both grounds at large
  and real sizes, one colour and reversed, clear space, measured minimum sizes, the
  small-size check, the four launcher masks, the monochrome layer and the safe zone.

## Spacing and minimum sizes

- Clear space: X, a quarter of the symbol's height, on every side.
- Minimum sizes, measured by `render.mjs` (the smallest size at which all ten perforations
  and the opening still resolve; see `checks.json`):
  - symbol: 19 px wide;
  - horizontal lockup: 65 px wide;
  - launcher tile: 29 px. At 24 px only 2 of 10 perforations resolve; at 16 px none do and
    the opening closes.

## Native use

`app.config.ts` names `launcher/` and `splash/` only when the build sets
`EXPO_PUBLIC_BINGD_HONEY=1`. Without it, every lane resolves exactly as before. See
`config/e1-native.test.mjs`.

## D1 Reel (archived)

The classic Reel mark (`../bingd-icon.svg`, `../icon*.png`, `../splash.png`, rendered by
`../render.mjs`) stays as it is. The minimal layout and every build without the flag still
use it, and it remains available as a future option.
