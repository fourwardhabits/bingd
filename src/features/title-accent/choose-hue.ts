import { fitGamut, rgbToOklch } from './oklch';
import { ACCENT_POLICY, type AccentPolicy } from './policy';
import type { PixelGrid } from './thumbhash';

/** The source hue §65.4 keeps: what is cached, and what both appearances' pairs come from. */
export type SourceHue = { hue: number; chroma: number };

/** The part of the grid that is visible on screen, in grid pixels. */
export type Crop = { x: number; y: number; w: number; h: number };

/**
 * **What `contentFit="cover"` shows of a picture** in a frame of this aspect, positioned as
 * the hero positions it (§65.4.1: the visible crop, before any overlay).
 */
export function coverCrop(
  gridW: number,
  gridH: number,
  frameAspect: number,
  position: 'center' | 'top',
): Crop {
  const imageAspect = gridW / gridH;
  if (imageAspect > frameAspect) {
    // Wider than the frame: the sides go.
    const w = Math.max(1, Math.round(gridH * frameAspect));
    return { x: Math.floor((gridW - w) / 2), y: 0, w, h: gridH };
  }
  const h = Math.max(1, Math.round(gridW / frameAspect));
  return { x: 0, y: position === 'top' ? 0 : Math.floor((gridH - h) / 2), w: gridW, h };
}

type Group = {
  bins: number[];
  count: number;
  vivid: number;
  weight: number;
  chroma: number;
  lower: number;
  hue: number;
};

/** The most chroma sRGB can show at this hue, at any lightness. */
function gamutChroma(hue: number): number {
  let most = 0;
  for (let l = 0.3; l <= 0.9; l += 0.05)
    most = Math.max(most, fitGamut({ l, c: 0.5, h: hue }).c);
  return most;
}

/**
 * **One hue from the picture, or none** (§65.4.3).
 *
 * - Transparent pixels, black (letterbox bars, deep shadow), near-white lettering and
 *   near-grey are excluded.
 * - The rest are grouped by OKLCH hue into `hueGroups` bins. The bins are circular, with
 *   the red seam inside bin 0, and a peak absorbs a strong neighbour, so neighbouring
 *   shades are not split.
 * - A candidate needs `minShare` of the visible sample and `minGroupChroma` on average.
 * - Candidates rank by area weighted by chroma capped at `chromaCap`, so a tiny bright
 *   logo cannot win.
 * - Two close candidates are separated by which is more present along the lower edge,
 *   where the art meets the controls. A tie keeps the larger.
 *
 * Deterministic: the same pixels always give the same answer. `null` is a weak signal, and
 * the caller uses the theme's own colour.
 */
export function chooseHue(
  grid: PixelGrid,
  crop: Crop = { x: 0, y: 0, w: grid.w, h: grid.h },
  policy: AccentPolicy = ACCENT_POLICY,
): SourceHue | null {
  const strong = dominant(grid, crop, policy);
  if (strong) return strong;
  // Retry only on the same tiny decoded grid. A broad muted colour can be
  // representative even when no individual pixel clears the vivid threshold.
  // Count only muted pixels for this pass. A small patch of intense colour
  // spread out by the thumbnail decoder must not supply the missing mass.
  const muted = {
    ...policy,
    grayChroma: policy.mutedPixel,
    minGroupChroma: policy.mutedMean,
    minShare: policy.mutedShare,
    minMass: policy.mutedMass,
  };
  return dominant(grid, crop, muted, policy.minGroupChroma);
}

function dominant(grid: PixelGrid, crop: Crop, policy: AccentPolicy, upperChroma = Infinity): SourceHue | null {
  const bins = policy.hueGroups;
  const width = 360 / bins;
  const vivid = new Array<number>(bins).fill(0);
  const count = new Array<number>(bins).fill(0);
  const weight = new Array<number>(bins).fill(0);
  const chromaSum = new Array<number>(bins).fill(0);
  const lower = new Array<number>(bins).fill(0);
  const sx = new Array<number>(bins).fill(0);
  const sy = new Array<number>(bins).fill(0);
  let visible = 0;
  let visibleLower = 0;
  const lowerFrom = crop.y + crop.h * (1 - policy.lowerEdge);

  for (let y = crop.y; y < crop.y + crop.h; y++) {
    for (let x = crop.x; x < crop.x + crop.w; x++) {
      const i = (y * grid.w + x) * 4;
      if (grid.rgba[i + 3]! / 255 < policy.alphaMin) continue;
      visible++;
      const atLowerEdge = y >= lowerFrom;
      if (atLowerEdge) visibleLower++;
      const { l, c, h } = rgbToOklch([grid.rgba[i]!, grid.rgba[i + 1]!, grid.rgba[i + 2]!]);
      if (l < policy.blackL) continue;
      if (l > policy.whiteL && c < policy.whiteChroma) continue;
      if (c < policy.grayChroma) continue;
      const bin = Math.floor(((h + width / 2) % 360) / width) % bins;
      if (c >= upperChroma) {
        vivid[bin]! += 1;
        continue;
      }
      const w = Math.min(c, policy.chromaCap) / policy.chromaCap;
      count[bin]! += 1;
      weight[bin]! += w;
      chromaSum[bin]! += c;
      if (atLowerEdge) lower[bin]! += 1;
      const rad = (h * Math.PI) / 180;
      sx[bin]! += Math.cos(rad) * w;
      sy[bin]! += Math.sin(rad) * w;
    }
  }
  if (visible === 0) return null;

  const at = (i: number) => (i + bins) % bins;
  // Peaks: strictly above the previous bin and at least the next, so a plateau has one.
  const peaks: number[] = [];
  for (let i = 0; i < bins; i++) {
    if (weight[i]! > 0 && weight[i]! > weight[at(i - 1)]! && weight[i]! >= weight[at(i + 1)]!)
      peaks.push(i);
  }
  // A neighbour joins the stronger of the peaks beside it, when it is strong enough.
  const owner = new Array<number>(bins).fill(-1);
  for (const p of peaks) owner[p] = p;
  for (let i = 0; i < bins; i++) {
    if (owner[i] !== -1 || weight[i] === 0) continue;
    const options = [at(i - 1), at(i + 1)].filter(
      (p) => peaks.includes(p) && weight[i]! >= policy.mergeShare * weight[p]!,
    );
    options.sort((a, b) => weight[b]! - weight[a]! || a - b);
    if (options[0] !== undefined) owner[i] = options[0];
  }
  const groups: Group[] = peaks.map((p) => {
    const members = owner.flatMap((o, i) => (o === p ? [i] : []));
    const sum = (values: number[]) => members.reduce((total, i) => total + values[i]!, 0);
    const hue = (Math.atan2(sum(sy), sum(sx)) * 180) / Math.PI;
    return {
      bins: members,
      count: sum(count),
      vivid: sum(vivid),
      weight: sum(weight),
      chroma: sum(chromaSum),
      lower: sum(lower),
      hue: hue < 0 ? hue + 360 : hue,
    };
  });

  /**
   * **The least area that could hold this much colour.** A ThumbHash keeps a picture's
   * colour only at low resolution, so a small vivid patch decodes as a broad faint one: a
   * 5.5% logo covered a quarter of the grid. What survives is roughly the total colour,
   * area × chroma. Divided by the most chroma sRGB can show at the group's hue, that gives
   * the smallest area the colour could have come from. It must reach `minMass`, set above
   * `minShare` because the smear is not lossless: the reference decoder adds colour as it
   * spreads it (the 64×36 grey with a 5.5% #FF005D logo top left decodes at 0.089, centred
   * at 0.078), while the real regions in the fixtures decode at 0.153 or more. On an
   * uncompressed sample it is never more than the group's real share.
   */
  const leastArea = (g: Group) => g.chroma / (visible * gamutChroma(g.hue));

  const candidates = groups
    .filter(
      (g) =>
        g.count / visible >= policy.minShare &&
        (g.count >= visible / 2 || g.vivid <= g.count * policy.maxVividRatio) &&
        leastArea(g) >= policy.minMass &&
        g.chroma / g.count >= policy.minGroupChroma,
    )
    .sort((a, b) => b.weight - a.weight || a.bins[0]! - b.bins[0]!);
  let winner = candidates[0];
  if (!winner) return null;
  const runnerUp = candidates[1];
  if (runnerUp && runnerUp.weight >= policy.closeScore * winner.weight && visibleLower > 0) {
    if (runnerUp.lower > winner.lower) winner = runnerUp;
  }

  return {
    hue: Math.round(winner.hue * 10) / 10,
    chroma: Math.round((winner.chroma / winner.count) * 1000) / 1000,
  };
}
