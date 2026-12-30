// Run with node assets/brand/e1/render-launch.mjs. Reuse the shipped E1 geometry.
// One transparent foreground serves the adaptive icon, native splash and loading view.
import { fileURLToPath } from 'node:url';
import { mkdir } from 'node:fs/promises';
import sharp from 'sharp';
import { geometry, symbolPath } from './geometry.mjs';

const dir = fileURLToPath(new URL('./launch/', import.meta.url));
await mkdir(dir, { recursive: true });
const g = geometry();
const edge = 1024;
const cream = '#FDEFE6';
const maroon = '#773744';
for (const [name, ink, ground] of [['preview', maroon, cream], ['production', cream, maroon]]) {
  for (const flat of [true, false]) {
    const scale = edge * 0.627 * (flat ? 1 : 72 / 108) / g.width;
    const x = (edge - g.width * scale) / 2;
    const y = (edge - g.height * scale) / 2;
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024">' +
      `<path transform="translate(${x} ${y}) scale(${scale})" fill="${ink}" fill-rule="evenodd" d="${symbolPath(g)}"/></svg>`;
    const png = sharp(Buffer.from(svg));
    if (flat) png.flatten({ background: ground });
    await png.png().toFile(dir + name + (flat ? '-icon.png' : '-mark.png'));
  }
}
