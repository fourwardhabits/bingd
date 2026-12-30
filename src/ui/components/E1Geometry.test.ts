import { createHash } from 'crypto';
import { readFileSync, readdirSync } from 'fs';
import { join } from 'path';

import { dark, light } from '../tokens/palettes';
import { wine } from '../tokens/wine';

/**
 * **E1 fidelity (§63 kept by §65.1): the symbol's geometry is the sheet's.**
 *
 * Measured on the supplied E1 sheet (its Honey panel, top lockup and launcher agree): ten
 * perforations, three top left, two top right, two bottom left and three bottom right; one
 * central skewed opening 41.8-41.9% of the mark's width and 18.4-18.7% of its height; ink
 * 62.5-62.9% of the tight box. L4a's redraw had twelve perforations, a 34.5% x 11.1% opening
 * and 71.4% ink, and fails every one of these.
 *
 * The vector files are straight segments only, so their geometry is computed exactly here.
 * The rendered icons are measured by the kit's own renderer, the way the sheet was (connected
 * regions in a thresholded raster), and recorded in checks.json with each PNG's hash: a
 * hand-edited or stale icon fails the hash before its numbers are trusted.
 */
const BRAND = join(__dirname, '../../../assets/brand');
const KIT = join(BRAND, 'e1');

type Pt = [number, number];
const polygons = (svg: string): Pt[][] => {
  const d = svg.match(/ d="([^"]+)"/)?.[1] ?? '';
  return d
    .split('Z')
    .filter((part) => part.trim())
    .map((part) =>
      part
        .replace('M', '')
        .split('L')
        .map((pair) => pair.trim().split(/\s+/).map(Number) as Pt),
    );
};
const area = (p: Pt[]) =>
  Math.abs(
    p.reduce((sum, [x, y], i) => {
      const [nx, ny] = p[(i + 1) % p.length]!;
      return sum + x * ny - nx * y;
    }, 0),
  ) / 2;
const box = (p: Pt[]) => {
  const xs = p.map(([x]) => x);
  const ys = p.map(([, y]) => y);
  return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
};

/** Perforations, their quadrants, the opening and the ink, from one symbol file. */
function measure(svg: string) {
  const [outer, ...inner] = polygons(svg);
  const b = box(outer!);
  const W = b.x1 - b.x0;
  const H = b.y1 - b.y0;
  const ranked = [...inner].sort((p, q) => area(q) - area(p));
  const [opening, ...holes] = ranked;
  const o = box(opening!);
  const quadrants = { topLeft: 0, topRight: 0, bottomLeft: 0, bottomRight: 0 };
  for (const hole of holes) {
    const c = box(hole);
    const cx = ((c.x0 + c.x1) / 2 - b.x0) / W;
    const cy = ((c.y0 + c.y1) / 2 - b.y0) / H;
    quadrants[`${cy < 0.5 ? 'top' : 'bottom'}${cx < 0.5 ? 'Left' : 'Right'}`]++;
  }
  return {
    perforations: holes.length,
    quadrants,
    openingWidth: (100 * (o.x1 - o.x0)) / W,
    openingHeight: (100 * (o.y1 - o.y0)) / H,
    ink: (100 * (area(outer!) - inner.reduce((sum, p) => sum + area(p), 0))) / (W * H),
  };
}

const SOURCE = {
  perforations: 10,
  quadrants: { topLeft: 3, topRight: 2, bottomLeft: 2, bottomRight: 3 },
  // The sheet's ranges, widened by the half pixel a 384 px measurement carries.
  openingWidth: [41.6, 42.1],
  openingHeight: [18.2, 18.9],
  ink: [62.3, 63.1],
} as const;

const SYMBOL_FILES = [
  join(BRAND, 'e1-symbol-on-light.svg'),
  join(BRAND, 'e1-symbol-on-dark.svg'),
  join(BRAND, 'e1-symbol-on-wine.svg'),
  ...readdirSync(join(KIT, 'svg/outlined'))
    .filter((name) => name.startsWith('symbol-'))
    .map((name) => join(KIT, 'svg/outlined', name)),
];

describe('the E1 symbol files', () => {
  it.each(SYMBOL_FILES.map((file) => [file.replace(BRAND, 'assets/brand'), file]))(
    '%s matches the sheet: ten perforations 3/2/2/3, the opening, the ink',
    (_label, file) => {
      const svg = readFileSync(file, 'utf8');
      // Straight segments only, no transforms on the path's own geometry beyond a uniform
      // scale: what is measured here is exactly what is drawn.
      expect(svg.match(/ d="([^"]+)"/)?.[1]).toMatch(/^(M[-\d. ]+(L[-\d. ]+)+Z)+$/);
      expect(svg).not.toMatch(/skew|matrix|rotate/);
      const m = measure(svg);
      expect(m.perforations).toBe(SOURCE.perforations);
      expect(m.quadrants).toEqual(SOURCE.quadrants);
      expect(m.openingWidth).toBeGreaterThanOrEqual(SOURCE.openingWidth[0]);
      expect(m.openingWidth).toBeLessThanOrEqual(SOURCE.openingWidth[1]);
      expect(m.openingHeight).toBeGreaterThanOrEqual(SOURCE.openingHeight[0]);
      expect(m.openingHeight).toBeLessThanOrEqual(SOURCE.openingHeight[1]);
      expect(m.ink).toBeGreaterThanOrEqual(SOURCE.ink[0]);
      expect(m.ink).toBeLessThanOrEqual(SOURCE.ink[1]);
    },
  );

  it('are one geometry: every symbol file draws the same path', () => {
    const paths = new Set(
      SYMBOL_FILES.map((file) => readFileSync(file, 'utf8').match(/ d="([^"]+)"/)?.[1]),
    );
    expect(paths.size).toBe(1);
  });

  it('the header inks are the roles the app reads: Wine on light, one warm white on dark (§68 A1)', () => {
    const fill = (file: string) =>
      readFileSync(join(BRAND, file), 'utf8').match(/fill="(#[0-9A-F]{6})"/i)?.[1];
    expect(fill('e1-symbol-on-light.svg')).toBe(light.role.symbol);
    expect(fill('e1-symbol-on-wine.svg')).toBe(dark.role.symbol);
    expect(fill('e1/svg/outlined/symbol-on-light.svg')).toBe(light.role.symbol);
    // The kit's and launcher family's Honey files are unchanged (assets, not the header).
    expect(fill('e1-symbol-on-dark.svg')).toBe(wine.semantic.action);
    expect(fill('e1/svg/outlined/symbol-on-dark.svg')).toBe(wine.semantic.action);
  });

  it('rejects the L4a redraw (a discriminating fixture, not a file in the app)', () => {
    // L4a's shape in miniature: twelve perforations and a wide, shallow opening.
    const rect = (x: number, y: number, w: number, h: number) =>
      `M${x} ${y}L${x + w} ${y}L${x + w} ${y + h}L${x} ${y + h}Z`;
    const holes = [0, 1, 2, 3, 4, 5].flatMap((i) => [
      rect(10 + i * 30, 4, 12, 8),
      rect(10 + i * 30, 88, 12, 8),
    ]);
    const svg = ` d="${rect(0, 0, 200, 100)}${rect(65, 44, 69, 11)}${holes.join('')}"`;
    const m = measure(svg);
    expect(m.perforations).not.toBe(SOURCE.perforations);
    expect(m.openingWidth).toBeLessThan(SOURCE.openingWidth[0]);
  });
});

describe('the rendered kit (checks.json, written by assets/brand/e1/render.mjs)', () => {
  const checks = JSON.parse(readFileSync(join(KIT, 'checks.json'), 'utf8'));

  it('records the hash of every PNG it measured, and the files on disk still match', () => {
    const entries = Object.entries(checks.hashes as Record<string, string>);
    expect(entries.length).toBeGreaterThan(30);
    for (const [rel, hash] of entries) {
      const actual = createHash('sha256')
        .update(readFileSync(join(KIT, rel)))
        .digest('hex');
      expect({ rel, matches: actual === hash }).toEqual({ rel, matches: true });
    }
  });

  it('measures the launcher, adaptive, monochrome, splash and header PNGs as the sheet was measured', () => {
    for (const [rel, m] of Object.entries(
      checks.raster as Record<
        string,
        {
          perforations: number;
          quadrants: Record<string, number>;
          opening: { width: number; height: number };
          ink: number;
        }
      >,
    )) {
      expect({ rel, perforations: m.perforations, quadrants: m.quadrants }).toEqual({
        rel,
        perforations: SOURCE.perforations,
        quadrants: SOURCE.quadrants,
      });
      // A raster carries a pixel of slack either way; the header PNG is 106 px wide.
      expect(m.opening.width).toBeGreaterThanOrEqual(41.0);
      expect(m.opening.width).toBeLessThanOrEqual(42.6);
      expect(m.opening.height).toBeGreaterThanOrEqual(17.8);
      expect(m.opening.height).toBeLessThanOrEqual(19.3);
      expect(m.ink).toBeGreaterThanOrEqual(61.8);
      expect(m.ink).toBeLessThanOrEqual(63.6);
    }
  });

  it('keeps the launcher inside every mask and records where small sizes lose the perforations', () => {
    for (const mask of Object.values(
      checks.masks as Record<string, { limit: number; reach: number }>,
    )) {
      expect(mask.reach).toBeLessThanOrEqual(mask.limit);
    }
    // At iOS's smallest standard icon (29 px) and up, all ten perforations resolve.
    for (const size of ['29', '40', '60', '120']) {
      expect(checks.smallSizes[size]).toEqual({ perforations: 10, opening: true });
    }
    expect(checks.minimum.symbolWidthPx).toBeLessThanOrEqual(25);
  });
});
