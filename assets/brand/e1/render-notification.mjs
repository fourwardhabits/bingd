import sharp from 'sharp';
import { fileURLToPath } from 'node:url';

import { geometry, symbolPath } from './geometry.mjs';

// Android tints the opaque part of the small icon. Draw the filmstrip itself,
// leaving a 1dp margin on each side at 24dp. The launcher keeps its own colours.
const { width, height } = geometry();
const scale = 88 / width;
const offset = (96 - height * scale) / 2;
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="384" height="384" viewBox="0 0 96 96">
  <path fill="white" fill-rule="evenodd" transform="translate(4 ${offset}) scale(${scale})" d="${symbolPath()}"/>
</svg>`;
await sharp(Buffer.from(svg))
  .resize(96, 96)
  .png()
  .toFile(fileURLToPath(new URL('./notification.png', import.meta.url)));
