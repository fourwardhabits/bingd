import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import sharp from 'sharp';

import { geometry, symbolPath } from './geometry.mjs';
import { measureMark } from './measure.mjs';
import { contourPath, loadFont } from './ttf.mjs';

/**
 * Renders the E1 Overlap kit: `node assets/brand/e1/render.mjs`.
 *
 * Review copy for the private §65 build, not approved production art: the symbol is a
 * vector rebuild from geometry measured on the supplied E1 sheet (geometry.mjs), and the
 * wordmark is DM Serif Display outlined from the font the app already ships. Outputs are
 * committed for the same reason as ../render.mjs: a build that rasterises SVG can fail at it.
 *
 * Colours are §63 as kept by §65.1, and fixed:
 *   - on light surfaces: Wine symbol and Wine lettering;
 *   - on dark (Garnet): Honey filmstrips, Cream lowercase lettering, Honey period;
 *   - the launcher: Honey E1 on Garnet, and nothing else.
 * The E1 sheet's own launcher tile is Cream on Wine; the brief overrides it.
 *
 * Every run re-measures what it wrote (perforations, opening, ink, mask clearances,
 * small-size legibility) into checks.json, with each PNG's hash, so the regression test can
 * tell a stale or hand-edited icon from a rendered one.
 */

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..', '..');
const brand = join(here, '..');

const INK = {
  wine: '#491D27',
  honey: '#F5CD90',
  cream: '#FDEFE6',
  garnet: '#5B1E28',
  paper: '#FBF8F4',
  black: '#000000',
  white: '#FFFFFF',
};

/** Full colour on each ground, then one-colour and reversed one-colour. */
const SCHEMES = {
  'on-light': { symbol: INK.wine, letters: INK.wine, period: INK.wine, ground: INK.paper },
  'on-dark': { symbol: INK.honey, letters: INK.cream, period: INK.honey, ground: INK.garnet },
  black: { symbol: INK.black, letters: INK.black, period: INK.black, ground: INK.white },
  white: { symbol: INK.white, letters: INK.white, period: INK.white, ground: INK.black },
};

const G = geometry();
const SYMBOL_D = symbolPath(G);
const serif = loadFont(
  join(root, 'node_modules/@expo-google-fonts/dm-serif-display/400Regular/DMSerifDisplay_400Regular.ttf'),
);
const sans = loadFont(join(root, 'node_modules/@expo-google-fonts/inter/400Regular/Inter_400Regular.ttf'));

const f = (n) => (Math.round(n * 100) / 100).toString();

/** A run of text as outlined path data; returns its advance width and ink bounds. */
function outline(font, text, size, x, baseline) {
  const scale = size / font.unitsPerEm;
  let pen = x;
  const parts = [];
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let prev = null;
  for (const ch of text) {
    const gid = font.glyphIndex(ch.codePointAt(0));
    if (prev !== null) pen += (font.kernPairs.get(`${prev},${gid}`) ?? 0) * scale;
    for (const c of font.contours(gid)) {
      parts.push(contourPath(c, scale, pen, baseline));
      for (const p of c) {
        const px = pen + p.x * scale;
        const py = baseline - p.y * scale;
        if (px < minX) minX = px;
        if (px > maxX) maxX = px;
        if (py < minY) minY = py;
        if (py > maxY) maxY = py;
      }
    }
    pen += font.advance(gid) * scale;
    prev = gid;
  }
  return { d: parts.join(''), advance: pen - x, box: { minX, maxX, minY, maxY } };
}

/** "bingd" and its period as two outlined runs at `size`, baseline at 0. */
function wordmarkRuns(size) {
  const letters = outline(serif, 'bingd', size, 0, 0);
  const period = outline(serif, '.', size, letters.advance, 0);
  const box = {
    minX: Math.min(letters.box.minX, period.box.minX),
    maxX: Math.max(letters.box.maxX, period.box.maxX),
    minY: Math.min(letters.box.minY, period.box.minY),
    maxY: Math.max(letters.box.maxY, period.box.maxY),
  };
  // The ascender of b, for centring the symbol on the letters.
  const b = outline(serif, 'b', size, 0, 0);
  return { letters, period, box, ascender: -b.box.minY, size };
}

const symbolAt = (x, y, height, fill) => {
  const s = height / G.height;
  return `<path fill="${fill}" fill-rule="evenodd" transform="translate(${f(x)} ${f(y)}) scale(${f(s * 10000) / 10000})" d="${SYMBOL_D}"/>`;
};

/** Each piece's layout at a reference wordmark size, in px. */
function layouts(size = 200) {
  const w = wordmarkRuns(size);
  const out = {};
  // Symbol alone.
  out.symbol = { width: G.width, height: G.height, draw: (s) => symbolAt(0, 0, G.height, s.symbol), text: [] };
  // Wordmark alone.
  const wmW = w.box.maxX - w.box.minX;
  const wmH = w.box.maxY - w.box.minY;
  out.wordmark = {
    width: wmW,
    height: wmH,
    draw: (s) =>
      `<g transform="translate(${f(-w.box.minX)} ${f(-w.box.minY)})"><path fill="${s.letters}" d="${w.letters.d}"/><path fill="${s.period}" d="${w.period.d}"/></g>`,
    text: [{ x: -w.box.minX, baseline: -w.box.minY, size }],
  };
  // Horizontal: the in-app lockup's proportions (BrandLockup md: a 25pt mark, 8pt gap, 28pt
  // wordmark), the symbol centred on the height of the b.
  {
    const symH = (25 / 28) * size;
    const symW = (symH * G.width) / G.height;
    const gap = (8 / 28) * size;
    const centre = -w.ascender / 2;
    const top = Math.min(centre - symH / 2, w.box.minY);
    const bottom = Math.max(centre + symH / 2, w.box.maxY);
    const textX = symW + gap - w.box.minX;
    out.horizontal = {
      width: symW + gap + wmW,
      height: bottom - top,
      draw: (s) =>
        symbolAt(0, centre - symH / 2 - top, symH, s.symbol) +
        `<g transform="translate(${f(textX)} ${f(-top)})"><path fill="${s.letters}" d="${w.letters.d}"/><path fill="${s.period}" d="${w.period.d}"/></g>`,
      text: [{ x: textX, baseline: -top, size }],
    };
  }
  // Stacked: the symbol over the wordmark, 60% of its width, a quarter of its height apart.
  {
    const symW = 0.6 * wmW;
    const symH = (symW * G.height) / G.width;
    const gap = 0.25 * symH;
    const width = wmW;
    const textX = -w.box.minX;
    const baseline = symH + gap - w.box.minY;
    out.stacked = {
      width,
      height: symH + gap + wmH,
      draw: (s) =>
        symbolAt((width - symW) / 2, 0, symH, s.symbol) +
        `<g transform="translate(${f(textX)} ${f(baseline)})"><path fill="${s.letters}" d="${w.letters.d}"/><path fill="${s.period}" d="${w.period.d}"/></g>`,
      text: [{ x: textX, baseline, size }],
    };
  }
  // Compact: the symbol on its tile, as the launcher draws it (mark 62.7% of the tile, the
  // ratio measured on the sheet's launcher). Ground is part of the piece.
  {
    const tile = 1024;
    const symW = 0.627 * tile;
    const symH = (symW * G.height) / G.width;
    out.compact = {
      width: tile,
      height: tile,
      draw: (s) =>
        `<rect width="${tile}" height="${tile}" rx="${f(0.2237 * tile)}" fill="${s.ground}"/>` +
        symbolAt((tile - symW) / 2, (tile - symH) / 2, symH, s.symbol),
      text: [],
    };
  }
  return { pieces: out, runs: w };
}

const svgDoc = (width, height, body, comment) =>
  `<svg viewBox="0 0 ${f(width)} ${f(height)}" width="${f(width)}" height="${f(height)}" xmlns="http://www.w3.org/2000/svg">\n` +
  `  <!-- ${comment} -->\n  ${body}\n</svg>\n`;

const NOTE =
  'E1 Overlap, bingd. Review copy from assets/brand/e1/render.mjs: symbol rebuilt from geometry measured on the E1 sheet; not approved production art.';

const written = [];
async function put(rel, content) {
  const path = join(here, rel);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, content);
  written.push(rel);
  return path;
}

/** Rasterise an SVG string to `width` px wide (height follows), optionally on a ground. */
async function png(svg, width, { flatten = null } = {}) {
  const vb = svg.match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/);
  const density = Math.min(72 * (width / Number(vb[1])), 20000);
  let img = sharp(Buffer.from(svg), { density }).resize({ width });
  if (flatten) img = img.flatten({ background: flatten });
  return img.png({ compressionLevel: 9 }).toBuffer();
}

/** A square canvas with the symbol centred at `widthRatio` of it, on `ground` (or none). */
function canvasSvg(size, widthRatio, fill, ground = null, tileRadius = 0) {
  const symW = widthRatio * size;
  const symH = (symW * G.height) / G.width;
  const bg = ground ? `<rect width="${size}" height="${size}" rx="${f(tileRadius * size)}" fill="${ground}"/>` : '';
  return svgDoc(size, size, bg + symbolAt((size - symW) / 2, (size - symH) / 2, symH, fill), NOTE);
}

/** How far the symbol reaches from the canvas centre, as a fraction of the canvas. */
function reach(widthRatio) {
  const s = widthRatio / G.width;
  const cx = G.width / 2;
  const cy = G.height / 2;
  let r = 0;
  for (const [x, y] of G.outer) r = Math.max(r, Math.hypot(x - cx, y - cy) * s);
  return r;
}

/** iOS squircle check: the largest superellipse radius (n = 5) the symbol reaches. */
function squircleReach(widthRatio) {
  const s = widthRatio / G.width;
  let r = 0;
  for (const [x, y] of G.outer) {
    const u = Math.abs((x - G.width / 2) * s) / 0.5;
    const v = Math.abs((y - G.height / 2) * s) / 0.5;
    r = Math.max(r, (u ** 5 + v ** 5) ** (1 / 5));
  }
  return r;
}

async function main() {
  const { pieces } = layouts();

  // Vector masters: outlined everywhere; editable with live text for the wordmark pieces.
  for (const [name, piece] of Object.entries(pieces)) {
    for (const [scheme, colours] of Object.entries(SCHEMES)) {
      if (name === 'compact' && scheme === 'on-light') continue; // the launcher has one look
      await put(`svg/outlined/${name}-${scheme}.svg`, svgDoc(piece.width, piece.height, piece.draw(colours), NOTE));
      if (piece.text.length && (scheme === 'on-light' || scheme === 'on-dark')) {
        const { x, baseline, size } = piece.text[0];
        const symbolOnly = piece.draw(colours).replace(/<g transform[\s\S]*<\/g>$/, '');
        const live =
          `<text x="${f(x)}" y="${f(baseline)}" font-family="DM Serif Display, DMSerifDisplay_400Regular, serif" font-size="${f(size)}" fill="${colours.letters}">` +
          `bingd<tspan fill="${colours.period}">.</tspan></text>`;
        await put(
          `svg/editable/${name}-${scheme}.svg`,
          svgDoc(piece.width, piece.height, symbolOnly + live, `${NOTE} Editable: needs DM Serif Display installed.`),
        );
      }
    }
  }

  // The app's own symbol files: the same geometry, Wine and Honey.
  await writeFile(join(brand, 'e1-symbol-on-light.svg'), svgDoc(G.width, G.height, symbolAt(0, 0, G.height, INK.wine), NOTE));
  await writeFile(join(brand, 'e1-symbol-on-dark.svg'), svgDoc(G.width, G.height, symbolAt(0, 0, G.height, INK.honey), NOTE));

  // Transparent PNG scales at real header sizes: a 25pt symbol, a 28pt wordmark.
  const headerScale = 28 / 200;
  for (const name of ['symbol', 'wordmark', 'horizontal', 'stacked']) {
    const piece = pieces[name];
    const base = name === 'symbol' ? (25 / G.height) * G.width : piece.width * headerScale;
    for (const scheme of ['on-light', 'on-dark']) {
      const svg = svgDoc(piece.width, piece.height, piece.draw(SCHEMES[scheme]), NOTE);
      for (const k of [1, 2, 3]) {
        await put(`png/${name}-${scheme}@${k}x.png`, await png(svg, Math.round(base * k)));
      }
    }
  }
  for (const scheme of ['black', 'white']) {
    const svg = svgDoc(G.width, G.height, symbolAt(0, 0, G.height, SCHEMES[scheme].symbol), NOTE);
    await put(`png/symbol-${scheme}-512.png`, await png(svg, 512));
  }
  for (const k of [1, 2, 3]) {
    const svg = svgDoc(1024, 1024, pieces.compact.draw(SCHEMES['on-dark']), NOTE);
    await put(`png/compact@${k}x.png`, await png(svg, 40 * k));
  }

  // Favicons and touch icons: the compact tile; touch icons square (the platform rounds).
  const tile = canvasSvg(1024, 0.627, INK.honey, INK.garnet, 0.2237);
  const square = canvasSvg(1024, 0.627, INK.honey, INK.garnet, 0);
  for (const n of [16, 32, 48]) await put(`favicon/favicon-${n}.png`, await png(tile, n));
  await put('favicon/apple-touch-icon-180.png', await png(square, 180, { flatten: INK.garnet }));
  for (const n of [192, 512]) await put(`favicon/icon-${n}.png`, await png(square, n, { flatten: INK.garnet }));

  // Social crops: Garnet with the dark lockups.
  {
    const h = pieces.horizontal;
    const w = 0.56 * 1200;
    const s = w / h.width;
    const body =
      `<rect width="1200" height="630" fill="${INK.garnet}"/>` +
      `<g transform="translate(${f((1200 - w) / 2)} ${f((630 - h.height * s) / 2)}) scale(${f(s * 1e4) / 1e4})">${h.draw(SCHEMES['on-dark'])}</g>`;
    await put('social/og-1200x630.png', await png(svgDoc(1200, 630, body, NOTE), 1200));
    const st = pieces.stacked;
    const sw = 0.5 * 1080;
    const ss = sw / st.width;
    const body2 =
      `<rect width="1080" height="1080" fill="${INK.garnet}"/>` +
      `<g transform="translate(${f((1080 - sw) / 2)} ${f((1080 - st.height * ss) / 2)}) scale(${f(ss * 1e4) / 1e4})">${st.draw(SCHEMES['on-dark'])}</g>`;
    await put('social/square-1080.png', await png(svgDoc(1080, 1080, body2, NOTE), 1080));
  }

  // Launcher: Honey E1 on Garnet only.
  //   iOS master: opaque, full bleed (iOS applies its own mask), mark 62.7% wide as measured.
  //   Android adaptive: a transparent foreground inside the 66 dp safe circle of the 108 dp
  //   canvas, a Garnet background, and a monochrome (white) layer for themed icons.
  const ANDROID_RATIO = 0.627 * (72 / 108); // the sheet's ratio, of the visible 72 dp
  await put('launcher/ios-1024.png', await png(square, 1024, { flatten: INK.garnet }));
  await put('launcher/android-foreground.png', await png(canvasSvg(1024, ANDROID_RATIO, INK.honey), 1024));
  await put('launcher/android-background.png', await png(svgDoc(1024, 1024, `<rect width="1024" height="1024" fill="${INK.garnet}"/>`, NOTE), 1024));
  await put('launcher/android-monochrome.png', await png(canvasSvg(1024, ANDROID_RATIO, INK.white), 1024));
  // Splash: the symbol alone on a transparent canvas, inside Android 12's circular crop.
  await put('splash/splash-light.png', await png(canvasSvg(1024, ANDROID_RATIO, INK.wine), 1024));
  await put('splash/splash-dark.png', await png(canvasSvg(1024, ANDROID_RATIO, INK.honey), 1024));

  // Checks: re-measure what was written.
  const checks = { generatedBy: 'assets/brand/e1/render.mjs', source: 'E1 sheet, Honey panel / top lockup / launcher' };
  checks.sourceTargets = { perforations: 10, quadrants: { topLeft: 3, topRight: 2, bottomLeft: 2, bottomRight: 3 }, openingWidth: [41.8, 41.9], openingHeight: [18.4, 18.7], ink: [62.5, 62.9] };
  checks.raster = {
    'launcher/ios-1024.png': await measureMark(join(here, 'launcher/ios-1024.png'), { inkIsLight: true }),
    'launcher/android-foreground.png': await measureMark(join(here, 'launcher/android-foreground.png'), { inkIsLight: true }),
    'launcher/android-monochrome.png': await measureMark(join(here, 'launcher/android-monochrome.png'), { inkIsLight: true }),
    'splash/splash-light.png': await measureMark(join(here, 'splash/splash-light.png'), { inkIsLight: false }),
    'png/symbol-on-light@3x.png': await measureMark(join(here, 'png/symbol-on-light@3x.png'), { inkIsLight: false }),
    'png/symbol-on-dark@3x.png': await measureMark(join(here, 'png/symbol-on-dark@3x.png'), { inkIsLight: true }),
  };
  // Small sizes: how many of the ten perforations and the opening survive on the tile.
  checks.smallSizes = {};
  for (const n of [16, 20, 24, 29, 32, 40, 48, 60, 76, 120]) {
    const m = await measureMark(await png(square, n, { flatten: INK.garnet }), { inkIsLight: true });
    checks.smallSizes[n] = { perforations: m.perforations, opening: m.opening !== null };
  }
  // The narrowest symbol (Wine on Paper, no tile) on which all ten perforations and the
  // opening still resolve, and the lockup width that carries it.
  for (let n = 12; n <= 48; n++) {
    const svg = svgDoc(G.width, G.height, symbolAt(0, 0, G.height, INK.wine), NOTE);
    const m = await measureMark(await png(svg, n, { flatten: INK.paper }), { inkIsLight: false });
    if (m.perforations === 10 && m.opening) {
      const h = pieces.horizontal;
      const symbolShare = ((25 / 28) * 200 * (G.width / G.height)) / h.width;
      checks.minimum = { symbolWidthPx: n, horizontalLockupWidthPx: Math.ceil(n / symbolShare) };
      break;
    }
  }
  checks.masks = {
    androidSafeCircle: { limit: 33 / 108, reach: Math.round(reach(ANDROID_RATIO) * 1e4) / 1e4 },
    android12SplashCircle: { limit: 0.5 * (2 / 3), reach: Math.round(reach(ANDROID_RATIO) * 1e4) / 1e4 },
    iosSquircle: { limit: 1, reach: Math.round(squircleReach(0.627) * 1e4) / 1e4 },
  };
  checks.hashes = {};
  for (const rel of written.filter((r) => r.endsWith('.png'))) {
    checks.hashes[rel] = createHash('sha256').update(await readFile(join(here, rel))).digest('hex');
  }
  await writeFile(join(here, 'checks.json'), `${JSON.stringify(checks, null, 2)}\n`);

  await sheet(pieces, checks);
  console.log(`wrote ${written.length} files under ${relative(root, here)} + checks.json + sheet`);
}

/** The comparison sheet: every piece, both grounds, one-colour, sizes, spacing, launcher. */
async function sheet(pieces, checks) {
  const W = 1600;
  const parts = [];
  let y = 0;
  const label = (text, x, baseline, size = 18, fill = INK.wine) =>
    `<path fill="${fill}" d="${outline(sans, text, size, x, baseline).d}"/>`;
  const place = (piece, scheme, x, top, width) => {
    const s = width / piece.width;
    parts.push(`<g transform="translate(${f(x)} ${f(top)}) scale(${f(s * 1e4) / 1e4})">${piece.draw(SCHEMES[scheme])}</g>`);
    return piece.height * s;
  };

  parts.push(`<rect width="${W}" height="100%" fill="${INK.paper}"/>`);
  parts.push(label('bingd  E1 Overlap kit  review copy, not approved production art', 48, 64, 30));
  parts.push(label('Symbol rebuilt from geometry measured on the E1 sheet. Colours fixed per §63 / §65.1.', 48, 98, 18));
  y = 130;

  for (const scheme of ['on-light', 'on-dark']) {
    const ground = SCHEMES[scheme].ground;
    const ink = scheme === 'on-dark' ? INK.cream : INK.wine;
    parts.push(`<rect x="32" y="${y}" width="${W - 64}" height="420" rx="24" fill="${ground}" stroke="${INK.wine}" stroke-opacity="0.15"/>`);
    parts.push(label(scheme === 'on-light' ? 'Full colour on Light (Paper)' : 'Full colour on Dark (Garnet)', 64, y + 44, 20, ink));
    // Large.
    place(pieces.horizontal, scheme, 64, y + 80, 520);
    place(pieces.stacked, scheme, 660, y + 70, 260);
    place(pieces.wordmark, scheme, 1000, y + 100, 240);
    place(pieces.symbol, scheme, 1300, y + 86, 200);
    // Real header sizes: a 28pt wordmark, a 25pt symbol, at 2x for this sheet.
    parts.push(label('Real size (2x): header lockup, wordmark, symbol, compact', 64, y + 300, 16, ink));
    place(pieces.horizontal, scheme, 64, y + 330, pieces.horizontal.width * (28 / 200) * 2);
    place(pieces.wordmark, scheme, 420, y + 338, pieces.wordmark.width * (28 / 200) * 2);
    place(pieces.symbol, scheme, 640, y + 336, (25 / G.height) * G.width * 2);
    place(pieces.compact, 'on-dark', 760, y + 326, 80);
    y += 450;
  }

  // One-colour and reversed.
  parts.push(`<rect x="32" y="${y}" width="${(W - 80) / 2}" height="260" rx="24" fill="${INK.white}" stroke="${INK.black}" stroke-opacity="0.2"/>`);
  parts.push(`<rect x="${48 + (W - 80) / 2}" y="${y}" width="${(W - 80) / 2}" height="260" rx="24" fill="${INK.black}"/>`);
  parts.push(label('One colour', 64, y + 40, 18, INK.black));
  parts.push(label('Reversed one colour', 80 + (W - 80) / 2, y + 40, 18, INK.white));
  place(pieces.horizontal, 'black', 64, y + 80, 360);
  place(pieces.symbol, 'black', 500, y + 70, 160);
  place(pieces.horizontal, 'white', 80 + (W - 80) / 2, y + 80, 360);
  place(pieces.symbol, 'white', 516 + (W - 80) / 2, y + 70, 160);
  y += 290;

  // Clear space and minimum sizes.
  const minTile = Object.entries(checks.smallSizes).find(([, v]) => v.perforations === 10 && v.opening)?.[0];
  const min = checks.minimum ?? {};
  parts.push(label('Clear space: X = a quarter of the symbol height, on every side.', 64, y + 30, 18));
  {
    const sw = 300;
    const sh = (sw * G.height) / G.width;
    const X = sh / 4;
    parts.push(`<rect x="${64}" y="${y + 50}" width="${f(sw + 2 * X)}" height="${f(sh + 2 * X)}" fill="none" stroke="${INK.wine}" stroke-dasharray="6 6"/>`);
    place(pieces.symbol, 'on-light', 64 + X, y + 50 + X, sw);
    parts.push(label('X', 64 + X / 2 - 6, y + 50 + X / 2 + 6, 16));
  }
  parts.push(label(`Minimum sizes (measured): symbol ${min.symbolWidthPx ?? '?'} px wide, horizontal lockup ${min.horizontalLockupWidthPx ?? '?'} px wide,`, 520, y + 90, 18));
  parts.push(label(`launcher tile ${minTile ?? '?'} px: the smallest at which all ten perforations and the opening resolve.`, 520, y + 118, 18));
  parts.push(label('Small-size check, launcher tile: perforations resolved / 10 at each size (px)', 520, y + 170, 18));
  let sx = 520;
  for (const [n, v] of Object.entries(checks.smallSizes)) {
    parts.push(label(`${n}: ${v.perforations}${v.opening ? '' : '*'}`, sx, y + 200, 15));
    sx += 90;
  }
  parts.push(label('* the opening closes too', 520, y + 230, 15));
  y += 380;

  // Launcher and masks.
  parts.push(label('Launcher: Honey E1 on Garnet only. iOS master; Android masks over the visible 72 dp; monochrome.', 64, y + 30, 18));
  const tileSize = 200;
  const iconSvg = (fill, ground) => {
    const symW = 0.627 * tileSize;
    const symH = (symW * G.height) / G.width;
    return (
      (ground ? `<rect width="${tileSize}" height="${tileSize}" fill="${ground}"/>` : '') +
      symbolAt((tileSize - symW) / 2, (tileSize - symH) / 2, symH, fill)
    );
  };
  const masks = [
    ['iOS', `<rect width="${tileSize}" height="${tileSize}" rx="${0.2237 * tileSize}"/>`],
    ['circle', `<circle cx="${tileSize / 2}" cy="${tileSize / 2}" r="${tileSize / 2}"/>`],
    ['squircle', `<rect width="${tileSize}" height="${tileSize}" rx="${0.36 * tileSize}"/>`],
    ['teardrop', `<path d="M${tileSize / 2} 0H${tileSize}V${tileSize / 2}A${tileSize / 2} ${tileSize / 2} 0 1 1 ${tileSize / 2} 0Z"/>`],
  ];
  let mx = 64;
  masks.forEach(([name, shape], i) => {
    parts.push(`<defs><clipPath id="m${i}">${shape}</clipPath></defs>`);
    parts.push(`<g transform="translate(${mx} ${y + 60})"><g clip-path="url(#m${i})">${iconSvg(INK.honey, INK.garnet)}</g></g>`);
    parts.push(label(name, mx, y + 290, 16));
    mx += 240;
  });
  // Safe zone ring on an adaptive preview, and the monochrome layer.
  parts.push(`<g transform="translate(${mx} ${y + 60})"><rect width="${tileSize}" height="${tileSize}" fill="${INK.garnet}"/>${iconSvg(INK.white, null)}<circle cx="${tileSize / 2}" cy="${tileSize / 2}" r="${(33 / 72) * tileSize}" fill="none" stroke="${INK.cream}" stroke-dasharray="4 4"/></g>`);
  parts.push(label('monochrome + 66 dp safe zone', mx, y + 290, 16));
  y += 320;

  const doc = svgDoc(W, y, parts.join('\n  '), NOTE).replace('height="100%"', `height="${y}"`);
  // The sheet is drawn from the masters above, so only its PNG is kept (its SVG is mostly
  // outlined label text, half a megabyte of it).
  await put('e1-kit-sheet.png', await sharp(Buffer.from(doc), { density: 72 }).png({ compressionLevel: 9, palette: true }).toBuffer());
}

await main();
