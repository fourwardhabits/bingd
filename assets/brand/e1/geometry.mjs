/**
 * The E1 Overlap symbol, rebuilt from geometry measured on the supplied E1 sheet: the Honey
 * panel's mark (a 384 x 271 px tight box), cross-checked on the top lockup and the launcher,
 * which agree with it. Measured on the sheet and reproduced here:
 *
 *   - two slanted filmstrip frames: the upper strip leans -0.252 (dx/dy), the lower -0.203;
 *   - ten perforations: upper strip 3 left + 2 right, lower strip 2 left + 3 right, each about
 *     28.5 px along a row and 26-28 rows, leaning about -0.135;
 *   - one central opening over the strips' overlap: 41.8-41.9% of the mark's width and
 *     18.4-18.7% of its height;
 *   - ink 62.5-62.9% of the tight box.
 *
 * Paths are straight segments only (corner arcs as short chords), so the regression test
 * (src/ui/components/E1Geometry.test.ts) computes perforations, opening and ink exactly from
 * the files. Colours are not chosen here: render.mjs passes the fixed §63 inks.
 */
const W = 384;
const H = 270; // 271 pixel rows: a shape h tall covers about h + 1 rows
const SA = -0.252; // upper strip slant
const SB = -0.203; // lower strip slant
const A = { l0: 0.0894 * W, r0: 0.8413 * W, bottom: 157.5 }; // x at y = 0
const B = { l0: 0.368 * W, r0: 1.068 * W, top: 108.5 };
const Al = (y) => A.l0 + SA * y;
const Ar = (y) => A.r0 + SA * y;
const Bl = (y) => B.l0 + SB * y;
const Br = (y) => B.r0 + SB * y;

// Corner radii (px): outer frame, the two inside corners, the opening (rounder at its obtuse
// corners, nearly sharp at its acute ones, as on the sheet), perforations.
export const PARAMS = { corner: 24, inner: 6, opening: [10, 3, 10, 3], hole: 3 };

/** A polygon's vertices with each corner replaced by a circular fillet of radius r (chords). */
function rounded(points, radius, steps = 6) {
  const out = [];
  const n = points.length;
  for (let i = 0; i < n; i++) {
    const p = points[(i - 1 + n) % n];
    const c = points[i];
    const q = points[(i + 1) % n];
    const r = Array.isArray(radius) ? radius[i] : radius;
    const v1 = [p[0] - c[0], p[1] - c[1]];
    const v2 = [q[0] - c[0], q[1] - c[1]];
    const l1 = Math.hypot(...v1);
    const l2 = Math.hypot(...v2);
    const u1 = [v1[0] / l1, v1[1] / l1];
    const u2 = [v2[0] / l2, v2[1] / l2];
    const cos = Math.max(-1, Math.min(1, u1[0] * u2[0] + u1[1] * u2[1]));
    const angle = Math.acos(cos);
    if (!r || angle < 1e-3 || Math.PI - angle < 1e-3) {
      out.push(c);
      continue;
    }
    const t = Math.min(r / Math.tan(angle / 2), l1 / 2, l2 / 2);
    const rr = t * Math.tan(angle / 2);
    const s = [c[0] + u1[0] * t, c[1] + u1[1] * t];
    const e = [c[0] + u2[0] * t, c[1] + u2[1] * t];
    const bis = [u1[0] + u2[0], u1[1] + u2[1]];
    const bl = Math.hypot(...bis);
    const d = rr / Math.sin(angle / 2);
    const o = [c[0] + (bis[0] / bl) * d, c[1] + (bis[1] / bl) * d];
    let a0 = Math.atan2(s[1] - o[1], s[0] - o[0]);
    let a1 = Math.atan2(e[1] - o[1], e[0] - o[0]);
    let da = a1 - a0;
    while (da > Math.PI) da -= 2 * Math.PI;
    while (da < -Math.PI) da += 2 * Math.PI;
    for (let k = 0; k <= steps; k++) {
      const a = a0 + (da * k) / steps;
      out.push([o[0] + rr * Math.cos(a), o[1] + rr * Math.sin(a)]);
    }
  }
  return out;
}

// Perforations as measured on the Honey panel (px in its 384 x 271 tight box): centre x, centre
// y, width along a row, rows. They lean less than the frames (about -0.135 dx/dy).
const HOLE_SLANT = -0.135;
const HOLES = [
  // upper strip: three left, two right
  [62.9, 32.0, 28.5, 26],
  [51.3, 77.0, 28.5, 26],
  [40.9, 124.0, 29.3, 28],
  [279.5, 32.0, 28.2, 26],
  [269.4, 77.0, 28.2, 26],
  // lower strip: two left, three right
  [136.8, 189.5, 28.6, 27],
  [128.1, 237.0, 28.8, 28],
  [345.9, 141.0, 28.9, 28],
  [336.9, 189.0, 29.0, 28],
  [327.6, 237.0, 29.0, 28],
];
// The central opening: centre, width along a row, rows (y 108-158), lean.
const OPENING = { cx: 199.5, cy: 133, width: 149, rows: 50, slant: -0.243 };

/** A parallelogram centred on (cx, cy): rows `h`, each `w` wide, leaning `slant` dx/dy. */
function leaning(cx, cy, w, h, slant) {
  const top = cy - h / 2;
  const bottom = cy + h / 2;
  const at = (y) => cx + slant * (y - cy);
  return [
    [at(top) - w / 2, top],
    [at(top) + w / 2, top],
    [at(bottom) + w / 2, bottom],
    [at(bottom) - w / 2, bottom],
  ];
}

export function geometry(params = PARAMS) {
  const outer = rounded(
    [
      [Al(0), 0],
      [Ar(0), 0],
      [Ar(B.top), B.top],
      [Br(B.top), B.top],
      [Br(H), H],
      [Bl(H), H],
      [Bl(A.bottom), A.bottom],
      [Al(A.bottom), A.bottom],
    ],
    [params.corner, params.corner, params.inner, params.corner, params.corner, params.corner, params.inner, params.corner],
  );
  const opening = rounded(
    leaning(OPENING.cx, OPENING.cy, OPENING.width, OPENING.rows, OPENING.slant),
    params.opening,
  );
  const holes = HOLES.map(([cx, cy, w, h]) =>
    rounded(leaning(cx, cy, w, h - 1, HOLE_SLANT), params.hole, 3),
  );
  // Normalise to the outer contour's tight box.
  const xs = outer.map((p) => p[0]);
  const ys = outer.map((p) => p[1]);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  const shift = (poly) => poly.map(([x, y]) => [x - minX, y - minY]);
  return {
    width: Math.max(...xs) - minX,
    height: Math.max(...ys) - minY,
    outer: shift(outer),
    opening: shift(opening),
    holes: holes.map(shift),
  };
}

const f = (n) => (Math.round(n * 100) / 100).toString();
const sub = (poly) => `M${poly.map(([x, y]) => `${f(x)} ${f(y)}`).join('L')}Z`;

export function symbolPath(g = geometry()) {
  return [g.outer, g.opening, ...g.holes].map(sub).join('');
}

export const symbolSvg = (fill, g = geometry()) =>
  `<svg viewBox="0 0 ${f(g.width)} ${f(g.height)}" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg">\n` +
  `  <!-- E1 Overlap symbol, from geometry measured on the supplied E1 sheet (tools/e1-svg.mjs). Not approved production art until checked against the originals. -->\n` +
  `  <path fill="${fill}" fill-rule="evenodd" d="${symbolPath(g)}" />\n</svg>\n`;

