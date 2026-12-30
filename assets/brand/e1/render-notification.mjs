import sharp from 'sharp';
import { fileURLToPath } from 'node:url';

import { geometry, symbolPath } from './geometry.mjs';

// Android tints a small icon by alpha. Keep the rounded Garnet tile and knock
// E1 out of it so the silhouette survives the tint, including its perforations.
// The launcher and splash use their own, full-colour assets.
const { width, height } = geometry();
const scale = 72 / width;
const offset = (96 - height * scale) / 2;
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="384" height="384" viewBox="0 0 96 96">
  <mask id="tile">
    <rect width="96" height="96" rx="22" fill="white"/>
    <path fill="black" fill-rule="evenodd" transform="translate(12 ${offset}) scale(${scale})" d="${symbolPath()}"/>
  </mask>
  <rect width="96" height="96" fill="#5B1E28" mask="url(#tile)"/>
</svg>`;
await sharp(Buffer.from(svg))
  .resize(96, 96)
  .png()
  .toFile(fileURLToPath(new URL('./notification.png', import.meta.url)));
