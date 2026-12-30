import { readFileSync } from 'node:fs';

/**
 * Just enough TrueType to outline a wordmark: cmap (format 4), hmtx, loca, glyf (simple and
 * composite glyphs) and the legacy `kern` table if the font has one. No hinting, no GPOS.
 * Used by render.mjs to turn "bingd." in DM Serif Display into paths, so the outlined
 * masters and every PNG are the same letters on any machine, whatever fonts it has.
 */
export function loadFont(path) {
  const buf = readFileSync(path);
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const tables = {};
  const count = dv.getUint16(4);
  for (let i = 0; i < count; i++) {
    const at = 12 + i * 16;
    const tag = String.fromCharCode(...buf.subarray(at, at + 4));
    tables[tag] = { offset: dv.getUint32(at + 8), length: dv.getUint32(at + 12) };
  }
  const head = tables.head.offset;
  const unitsPerEm = dv.getUint16(head + 18);
  const longLoca = dv.getInt16(head + 50) === 1;
  const numGlyphs = dv.getUint16(tables.maxp.offset + 4);
  const hhea = tables.hhea.offset;
  const ascender = dv.getInt16(hhea + 4);
  const descender = dv.getInt16(hhea + 6);
  const numberOfHMetrics = dv.getUint16(hhea + 34);
  const os2 = tables['OS/2']?.offset;
  const xHeight = os2 && dv.getUint16(os2) >= 2 ? dv.getInt16(os2 + 86) : null;
  const capHeight = os2 && dv.getUint16(os2) >= 2 ? dv.getInt16(os2 + 88) : null;

  const advance = (gid) =>
    dv.getUint16(tables.hmtx.offset + 4 * Math.min(gid, numberOfHMetrics - 1));
  const locaAt = (gid) =>
    longLoca
      ? dv.getUint32(tables.loca.offset + 4 * gid)
      : dv.getUint16(tables.loca.offset + 2 * gid) * 2;

  // cmap: the first Unicode BMP (3,1) or (0,x) format 4 subtable.
  const cmap = tables.cmap.offset;
  let sub = null;
  for (let i = 0; i < dv.getUint16(cmap + 2); i++) {
    const at = cmap + 4 + i * 8;
    const platform = dv.getUint16(at);
    const encoding = dv.getUint16(at + 2);
    const offset = cmap + dv.getUint32(at + 4);
    if (dv.getUint16(offset) === 4 && (platform === 0 || (platform === 3 && encoding === 1))) {
      sub = offset;
      break;
    }
  }
  const glyphIndex = (code) => {
    const segX2 = dv.getUint16(sub + 6);
    const ends = sub + 14;
    const starts = ends + segX2 + 2;
    const deltas = starts + segX2;
    const ranges = deltas + segX2;
    for (let i = 0; i < segX2 / 2; i++) {
      if (code > dv.getUint16(ends + 2 * i)) continue;
      const start = dv.getUint16(starts + 2 * i);
      if (code < start) return 0;
      const delta = dv.getInt16(deltas + 2 * i);
      const range = dv.getUint16(ranges + 2 * i);
      if (range === 0) return (code + delta) & 0xffff;
      const g = dv.getUint16(ranges + 2 * i + range + 2 * (code - start));
      return g === 0 ? 0 : (g + delta) & 0xffff;
    }
    return 0;
  };

  // kern format 0 pairs, if present.
  const kernPairs = new Map();
  if (tables.kern) {
    const k = tables.kern.offset;
    let at = k + 4;
    for (let t = 0; t < dv.getUint16(k + 2); t++) {
      const length = dv.getUint16(at + 2);
      const coverage = dv.getUint16(at + 4);
      if (coverage >> 8 === 0 && (coverage & 1) === 1) {
        const n = dv.getUint16(at + 6);
        for (let i = 0; i < n; i++) {
          const p = at + 14 + i * 6;
          kernPairs.set(`${dv.getUint16(p)},${dv.getUint16(p + 2)}`, dv.getInt16(p + 4));
        }
      }
      at += length;
    }
  }

  /** Contours of a glyph: arrays of { x, y, on }. */
  const contours = (gid, depth = 0) => {
    if (depth > 8 || gid >= numGlyphs) return [];
    const start = locaAt(gid);
    const end = locaAt(gid + 1);
    if (end <= start) return [];
    const g = tables.glyf.offset + start;
    const n = dv.getInt16(g);
    if (n >= 0) {
      const endPts = [];
      for (let i = 0; i < n; i++) endPts.push(dv.getUint16(g + 10 + 2 * i));
      const points = n ? endPts[n - 1] + 1 : 0;
      let at = g + 10 + 2 * n;
      at += 2 + dv.getUint16(at);
      const flags = [];
      while (flags.length < points) {
        const f = dv.getUint8(at++);
        flags.push(f);
        if (f & 8) {
          let r = dv.getUint8(at++);
          while (r--) flags.push(f);
        }
      }
      const read = (short, same) => {
        const out = [];
        let v = 0;
        for (const f of flags) {
          if (f & short) {
            const d = dv.getUint8(at++);
            v += f & same ? d : -d;
          } else if (!(f & same)) {
            v += dv.getInt16(at);
            at += 2;
          }
          out.push(v);
        }
        return out;
      };
      const xs = read(2, 16);
      const ys = read(4, 32);
      const result = [];
      let from = 0;
      for (const e of endPts) {
        const c = [];
        for (let i = from; i <= e; i++) c.push({ x: xs[i], y: ys[i], on: (flags[i] & 1) === 1 });
        result.push(c);
        from = e + 1;
      }
      return result;
    }
    // Composite.
    const result = [];
    let at = g + 10;
    for (;;) {
      const flags = dv.getUint16(at);
      const child = dv.getUint16(at + 2);
      at += 4;
      let dx;
      let dy;
      if (flags & 1) {
        dx = dv.getInt16(at);
        dy = dv.getInt16(at + 2);
        at += 4;
      } else {
        dx = dv.getInt8(at);
        dy = dv.getInt8(at + 1);
        at += 2;
      }
      let a = 1;
      let b = 0;
      let c = 0;
      let d = 1;
      const f2 = (o) => dv.getInt16(o) / 16384;
      if (flags & 8) {
        a = d = f2(at);
        at += 2;
      } else if (flags & 0x40) {
        a = f2(at);
        d = f2(at + 2);
        at += 4;
      } else if (flags & 0x80) {
        a = f2(at);
        b = f2(at + 2);
        c = f2(at + 4);
        d = f2(at + 6);
        at += 8;
      }
      if (!(flags & 2)) throw new Error('point-matched composite glyphs are not supported');
      for (const contour of contours(child, depth + 1)) {
        result.push(
          contour.map((p) => ({ x: a * p.x + c * p.y + dx, y: b * p.x + d * p.y + dy, on: p.on })),
        );
      }
      if (!(flags & 0x20)) break;
    }
    return result;
  };

  return { unitsPerEm, ascender, descender, xHeight, capHeight, glyphIndex, advance, kernPairs, contours };
}

/** One contour as SVG path data (quadratic), at `scale` and offset, y flipped. */
export function contourPath(contour, scale, ox, oy) {
  if (contour.length < 2) return '';
  const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, on: true });
  // Start on an on-curve point; a contour of only off-curve points starts on an implied one.
  const first = contour.findIndex((p) => p.on);
  const pts =
    first < 0
      ? [mid(contour[contour.length - 1], contour[0]), ...contour]
      : [...contour.slice(first), ...contour.slice(0, first)];
  const f = (v) => (Math.round(v * 100) / 100).toString();
  const at = (p) => `${f(ox + p.x * scale)} ${f(oy - p.y * scale)}`;
  let d = `M${at(pts[0])}`;
  let control = null;
  for (let k = 1; k <= pts.length; k++) {
    const p = pts[k % pts.length];
    if (p.on) {
      d += control ? `Q${at(control)} ${at(p)}` : `L${at(p)}`;
      control = null;
    } else {
      if (control) d += `Q${at(control)} ${at(mid(control, p))}`;
      control = p;
    }
  }
  return `${d}Z`;
}
