import sharp from 'sharp';

/**
 * Measures a rendered E1 mark the way the source sheet was measured: threshold halfway
 * between ink and ground, crop to the ink's tight box, then count the ground regions
 * enclosed by ink (perforations and the central opening).
 *
 * `inkIsLight`: true for a light mark on a dark ground (Honey on Garnet), false for a dark
 * mark on a light one. Transparent pixels count as ground.
 */
export async function measureMark(input, { inkIsLight }) {
  const { data, info } = await sharp(input).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width: W, height: H } = info;
  const lum = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) {
    const a = data[4 * i + 3] / 255;
    const l = 0.299 * data[4 * i] + 0.587 * data[4 * i + 1] + 0.114 * data[4 * i + 2];
    // Composite transparent pixels onto a ground opposite to the ink.
    lum[i] = a * l + (1 - a) * (inkIsLight ? 0 : 255);
  }
  const sorted = Float32Array.from(lum).sort();
  const t = (sorted[Math.floor(0.05 * sorted.length)] + sorted[Math.floor(0.95 * sorted.length)]) / 2;
  const ink = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) ink[i] = inkIsLight ? +(lum[i] > t) : +(lum[i] < t);

  // The ink's tight box: the mark inside a tile or a canvas.
  // For a tile (ink on a coloured square) the tile itself is ground, so this is the mark.
  let x0 = W;
  let y0 = H;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (ink[y * W + x]) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  const w = x1 - x0 + 1;
  const h = y1 - y0 + 1;
  let inked = 0;
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) inked += ink[y * W + x];

  // Enclosed ground regions inside the tight box (4-connected, not touching its edge).
  const seen = new Uint8Array(w * h);
  const regions = [];
  for (let sy = 0; sy < h; sy++) {
    for (let sx = 0; sx < w; sx++) {
      const s = sy * w + sx;
      if (seen[s] || ink[(sy + y0) * W + sx + x0]) continue;
      const stack = [s];
      seen[s] = 1;
      let n = 0;
      let edge = false;
      let rx0 = sx;
      let rx1 = sx;
      let ry0 = sy;
      let ry1 = sy;
      let cx = 0;
      let cy = 0;
      while (stack.length) {
        const p = stack.pop();
        const px = p % w;
        const py = (p - px) / w;
        n++;
        cx += px;
        cy += py;
        if (px === 0 || py === 0 || px === w - 1 || py === h - 1) edge = true;
        if (px < rx0) rx0 = px;
        if (px > rx1) rx1 = px;
        if (py < ry0) ry0 = py;
        if (py > ry1) ry1 = py;
        for (const [dx, dy] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ]) {
          const nx = px + dx;
          const ny = py + dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const q = ny * w + nx;
          if (!seen[q] && !ink[(ny + y0) * W + nx + x0]) {
            seen[q] = 1;
            stack.push(q);
          }
        }
      }
      if (!edge) {
        regions.push({ n, cx: cx / n / w, cy: cy / n / h, w: (rx1 - rx0 + 1) / w, h: (ry1 - ry0 + 1) / h });
      }
    }
  }
  regions.sort((a, b) => b.n - a.n);
  const [opening, ...holes] = regions;
  const quadrant = (r) => (r.cy < 0.5 ? 'top' : 'bottom') + (r.cx < 0.5 ? 'Left' : 'Right');
  const quadrants = { topLeft: 0, topRight: 0, bottomLeft: 0, bottomRight: 0 };
  for (const r of holes) quadrants[quadrant(r)]++;
  const pct = (v) => Math.round(v * 1000) / 10;
  return {
    size: [W, H],
    tightBox: [w, h],
    ink: pct(inked / (w * h)),
    perforations: holes.length,
    quadrants,
    opening: opening ? { width: pct(opening.w), height: pct(opening.h) } : null,
  };
}
