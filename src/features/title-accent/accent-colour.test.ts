import { ART, ROUND_TRIP, grey } from '@/test-utils/artwork-fixtures';
import { bytesToBase64, rgbaToThumbHash } from '@/test-utils/thumbhash-encode';
import { contrastRatio } from '@/ui/tokens/contrast';
import { themeNamed } from '@/ui/tokens/theme';

import { TITLE_ACTION_PRESSED_OPACITY } from '../title/TitleActions';

import { chooseHue, coverCrop } from './choose-hue';
import { hexToRgb, hueDistance, oklchToHex, rgbToOklch } from './oklch';
import {
  BLEND_STEPS,
  accentFor,
  accentPasses,
  blendStep,
  pairContext,
  type PairContext,
} from './pair';
import { ACCENT_POLICY } from './policy';
import { base64ToBytes, thumbHashToRGBA, type PixelGrid } from './thumbhash';

/**
 * **§65.4.3–4: one hue from the visible art, made readable.** Synthetic pictures, each
 * built to isolate one rule, read both as drawn and after the lossy ThumbHash round trip
 * that the device's 64px sample goes through.
 */

type Paint = (x: number, y: number) => string | null; // null: transparent
const picture = (w: number, h: number, paint: Paint): PixelGrid => {
  const rgba = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const color = paint(x, y);
      const i = (y * w + x) * 4;
      if (color === null) continue;
      const [r, g, b] = hexToRgb(color);
      rgba.set([r, g, b, 255], i);
    }
  return { w, h, rgba };
};
/** The device path: encode (native), base64, decode (the app's). */
const compressed = (grid: PixelGrid) =>
  thumbHashToRGBA(base64ToBytes(bytesToBase64(rgbaToThumbHash(grid.w, grid.h, grid.rgba))));
const hueOf = (hex: string) => rgbToOklch(hexToRgb(hex)).h;

const { copper: COPPER, deepBlue: DEEP_BLUE, steel: STEEL, neutral: NEUTRAL, logo: LOGO } = ART;

describe('the colour arithmetic', () => {
  it('round-trips sRGB through OKLCH', () => {
    for (const hex of ROUND_TRIP) {
      expect(oklchToHex(rgbToOklch(hexToRgb(hex)))).toBe(hex.toUpperCase());
    }
  });

  it('decodes a ThumbHash to a small grid of the picture’s shape and colour', () => {
    const grid = compressed(picture(64, 36, () => STEEL));
    expect(Math.max(grid.w, grid.h)).toBeLessThanOrEqual(32);
    expect(grid.w).toBeGreaterThan(grid.h);
    const mid = (Math.floor(grid.h / 2) * grid.w + Math.floor(grid.w / 2)) * 4;
    const decoded = `#${[0, 1, 2].map((k) => grid.rgba[mid + k]!.toString(16).padStart(2, '0')).join('')}`;
    expect(hueDistance(hueOf(decoded), hueOf(STEEL))).toBeLessThan(10);
  });
});

describe('choosing the hue', () => {
  const warmDesert = picture(64, 36, (_x, y) => (y < 22 ? COPPER : DEEP_BLUE));
  const coolCity = picture(64, 36, (x, y) => (y > 20 && x % 9 === 0 ? ART.warmWindow : STEEL));

  it.each([
    [
      'a warm desert, copper over deep blue shadow (which averages to grey)',
      warmDesert,
      COPPER,
    ],
    ['a cool city, steel blue with a few warm windows', coolCity, STEEL],
  ])('%s: the substantial group, drawn and compressed', (_name, grid, expected) => {
    const drawn = chooseHue(grid);
    const sampled = chooseHue(compressed(grid));
    expect(drawn).not.toBeNull();
    expect(sampled).not.toBeNull();
    expect(hueDistance(drawn!.hue, hueOf(expected))).toBeLessThan(12);
    // §65.4.2: the compressed sample agrees with the picture as drawn.
    expect(hueDistance(sampled!.hue, drawn!.hue)).toBeLessThan(25);
  });

  it.each([
    ['very dark', picture(64, 36, () => ART.nearBlack)],
    ['white', picture(64, 36, () => ART.nearWhite)],
    ['monochrome', picture(64, 36, (x) => grey(40 + (x / 63) * 180))],
    ['missing (all transparent)', picture(64, 36, () => null)],
  ])('%s art is a weak signal: the theme colour stays', (_name, grid) => {
    expect(chooseHue(grid)).toBeNull();
    expect(chooseHue(compressed(grid))).toBeNull();
  });

  it('extracts a broad muted blue from a moving background without needing vivid peaks', () => {
    const city = picture(64, 36, (x, y) => x < 40
      ? oklchToHex({ l: 0.32 + y / 130, c: 0.029, h: 227 })
      : grey(90 + 3 * y));
    for (const frame of [city, compressed(city)]) {
      const sample = chooseHue(frame);
      expect(sample).not.toBeNull();
      expect(hueDistance(sample!.hue, 227)).toBeLessThan(15);
      const context = pairContext(themeNamed('light'), TITLE_ACTION_PRESSED_OPACITY);
      const result = accentFor(sample!, context)!;
      expect(result.fill).not.toBe(context.action);
      expect(accentPasses(result.fill, context)).toBe(true);
    }
  });

  it('can lift a muted band where the art meets the controls', () => {
    const blue = oklchToHex({ l: 0.48, c: 0.041, h: 264 });
    const frame = picture(64, 36, (_x, y) => y < 24 ? ART.midGrey : blue);
    expect(hueDistance(chooseHue(frame)!.hue, 264)).toBeLessThan(8);
  });

  it('retains a muted majority with some stronger highlights of the same hue', () => {
    const frame = picture(64, 36, (x) => x < 48
      ? oklchToHex({ l: 0.5, c: x < 34 ? 0.036 : 0.07, h: 24 })
      : ART.midGrey);
    expect(hueDistance(chooseHue(frame)!.hue, 24)).toBeLessThan(8);
  });

  it('a 5.5% vivid logo on neutral grey is weak, drawn and after ThumbHash smears it', () => {
    // 64×36 neutral with a 9×14 logo top left: 126 of 2304 pixels.
    const grid = picture(64, 36, (x, y) => (x < 9 && y < 14 ? LOGO : NEUTRAL));
    expect(chooseHue(grid)).toBeNull();
    // The smear: faint pink over far more than 5.5% of the grid, never a candidate.
    const smeared = compressed(grid);
    let tinted = 0;
    for (let i = 0; i < smeared.w * smeared.h; i++) {
      const c = rgbToOklch([
        smeared.rgba[i * 4]!,
        smeared.rgba[i * 4 + 1]!,
        smeared.rgba[i * 4 + 2]!,
      ]).c;
      if (c > 0.02) tinted++;
    }
    expect(tinted / (smeared.w * smeared.h)).toBeGreaterThan(0.055);
    expect(chooseHue(smeared)).toBeNull();
  });

  it('capped intensity: a 12% vivid logo loses to a 40% quieter field', () => {
    const teal = oklchToHex({ l: 0.62, c: 0.062, h: 200 });
    // Logo: 12 × 23 = 276 px (12%) along the lower edge. Field: 26 columns, 936 px (41%).
    const field = picture(64, 36, (x, y) =>
      x < 12 && y >= 13 ? LOGO : x >= 38 ? teal : NEUTRAL,
    );
    const chosen = chooseHue(field);
    expect(chosen).not.toBeNull();
    expect(hueDistance(chosen!.hue, 200)).toBeLessThan(12);
    // Uncapped, the logo's chroma would have carried it: the cap is what decides.
    const uncapped = chooseHue(field, undefined, { ...ACCENT_POLICY, chromaCap: 1 });
    expect(hueDistance(uncapped!.hue, hueOf(LOGO))).toBeLessThan(12);
  });

  it('a centred 5.5% logo is weak after compression too, and a genuine quarter is not', () => {
    const centred = compressed(
      picture(64, 36, (x, y) => (x >= 28 && x < 37 && y >= 11 && y < 25 ? LOGO : NEUTRAL)),
    );
    expect(chooseHue(centred)).toBeNull();
    const red = oklchToHex({ l: 0.55, c: 0.15, h: 28 });
    const quarter = compressed(picture(64, 36, (_x, y) => (y >= 27 ? red : NEUTRAL)));
    expect(hueDistance(chooseHue(quarter)!.hue, 28)).toBeLessThan(15);
  });

  it('neighbouring shades across the red seam are one group', () => {
    const a = oklchToHex({ l: 0.58, c: 0.16, h: 354 });
    const b = oklchToHex({ l: 0.58, c: 0.16, h: 6 });
    const green = oklchToHex({ l: 0.6, c: 0.12, h: 145 });
    // 11% each side of the seam, 16% green, the rest neutral.
    const grid = picture(100, 25, (x) => (x < 11 ? a : x < 22 ? b : x < 38 ? green : NEUTRAL));
    const chosen = chooseHue(grid);
    expect(chosen).not.toBeNull();
    expect(hueDistance(chosen!.hue, 0)).toBeLessThan(12);
  });

  it('two close colours: the one along the lower edge, where the art meets the controls', () => {
    const red = oklchToHex({ l: 0.55, c: 0.15, h: 28 });
    const green = oklchToHex({ l: 0.6, c: 0.13, h: 145 });
    const redOnTop = picture(64, 36, (_x, y) => (y < 18 ? red : green));
    const greenOnTop = picture(64, 36, (_x, y) => (y < 18 ? green : red));
    expect(hueDistance(chooseHue(redOnTop)!.hue, 145)).toBeLessThan(12);
    expect(hueDistance(chooseHue(greenOnTop)!.hue, 28)).toBeLessThan(12);
  });

  it('excludes transparent pixels and black bars', () => {
    const red = oklchToHex({ l: 0.55, c: 0.15, h: 28 });
    const letterboxed = picture(64, 36, (_x, y) => (y < 9 || y >= 27 ? ART.black : STEEL));
    expect(hueDistance(chooseHue(letterboxed)!.hue, hueOf(STEEL))).toBeLessThan(12);
    const cutOut = picture(64, 36, (x) => (x < 40 ? null : red));
    expect(hueDistance(chooseHue(cutOut)!.hue, 28)).toBeLessThan(12);
  });

  it('reads only the visible crop', () => {
    const red = oklchToHex({ l: 0.55, c: 0.15, h: 28 });
    // Red sides, steel middle; a frame narrower than the picture shows the middle.
    const grid = picture(64, 36, (x) => (x < 16 || x >= 48 ? red : STEEL));
    const crop = coverCrop(64, 36, 0.9, 'center');
    expect(crop.w).toBeLessThan(40);
    expect(hueDistance(chooseHue(grid, crop)!.hue, hueOf(STEEL))).toBeLessThan(12);
    // Top-anchored for a frame shorter than the picture.
    expect(coverCrop(36, 64, 16 / 9, 'top')).toEqual({ x: 0, y: 0, w: 36, h: 20 });
  });

  it('is deterministic', () => {
    expect(chooseHue(warmDesert)).toEqual(chooseHue(warmDesert));
  });
});

describe('the readable pair, per appearance', () => {
  // The context as the title page draws it: the real palettes and TitleActions' own press.
  const contexts = (['light', 'dark'] as const).map(
    (name) => [name, pairContext(themeNamed(name), TITLE_ACTION_PRESSED_OPACITY)] as const,
  );

  it.each(contexts)(
    '%s: every hue around the circle gets an accent that passes, at rest and pressed',
    (_name, context) => {
      for (let hue = 0; hue < 360; hue += 15) {
        for (const chroma of [0.024, 0.04, 0.06, 0.1, 0.2]) {
          const accent = accentFor({ hue, chroma }, context);
          expect(accent).not.toBeNull();
          expect(accentPasses(accent!.fill, context)).toBe(true);
          expect(contrastRatio(context.label, accent!.fill)).toBeGreaterThanOrEqual(4.5);
          expect(contrastRatio(accent!.fill, context.outlineFill)).toBeGreaterThanOrEqual(4.5);
          expect(contrastRatio(accent!.fill, context.ground)).toBeGreaterThanOrEqual(3);
          // Every step of the way in, at rest and pressed (whole control over the page).
          const o = context.pressedOpacity;
          const press = (c: string) => blendStep(context.ground, c, o);
          for (let step = 1; step <= BLEND_STEPS; step++) {
            const drawn = blendStep(context.action, accent!.fill, step / BLEND_STEPS);
            expect(contrastRatio(context.label, drawn)).toBeGreaterThanOrEqual(4.5);
            expect(contrastRatio(press(context.label), press(drawn))).toBeGreaterThanOrEqual(
              4.5,
            );
            expect(contrastRatio(drawn, context.outlineFill)).toBeGreaterThanOrEqual(4.5);
            expect(
              contrastRatio(press(drawn), press(context.outlineFill)),
            ).toBeGreaterThanOrEqual(4.5);
          }
          // It keeps the hue: lightness moved, the colour family did not.
          expect(hueDistance(rgbToOklch(hexToRgb(accent!.fill)).h, hue)).toBeLessThan(20);
        }
      }
    },
  );

  it('is deeper than the page in Light and lighter than it in Dark', () => {
    const [light, dark] = contexts.map(([, context]) =>
      accentFor({ hue: 55, chroma: 0.1 }, context)!,
    );
    expect(rgbToOklch(hexToRgb(light!.fill)).l).toBeLessThan(0.6);
    expect(rgbToOklch(hexToRgb(dark!.fill)).l).toBeGreaterThan(0.65);
  });

  it('falls back when no safe pair exists', () => {
    const impossible: PairContext = {
      scheme: 'light',
      label: ART.midGrey,
      action: ART.midGrey,
      ground: ART.midGrey,
      outlineFill: ART.midGrey,
      pressedOpacity: 0.9,
    };
    expect(accentFor({ hue: 55, chroma: 0.1 }, impossible)).toBeNull();
  });
});
