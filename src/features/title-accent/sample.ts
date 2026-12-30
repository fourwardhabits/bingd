import { Image } from 'expo-image';

import { chooseHue, coverCrop } from './choose-hue';
import { ACCENT_POLICY } from './policy';
import { base64ToBytes, thumbHashToRGBA } from './thumbhash';

export type VisibleCrop = {
  /**
   * Which crop this is, by its rule: the layout and the hero's treatment
   * (`immersive-backdrop`, `immersive-poster`, `classic-backdrop`, `classic-poster`). Its
   * identity in the cache: two rules are two crops, a re-measured frame is the same one.
   */
  rule: string;
  /** The frame's width over its height, as the hero draws it now. */
  aspect: number;
  /** Where `cover` anchors the picture in it. */
  anchor: 'center' | 'top';
};

/**
 * **A bounded local sample of the artwork the hero is already showing** (§65.4.2).
 *
 * Only from expo-image's disk cache: no cached file, no sample (`undefined`), so the art
 * is never fetched twice. The file is decoded no larger than `sampleMaxEdge` on its long
 * edge, reduced to a ThumbHash by the installed SDK and decoded here as a small grid, of
 * which only the hero's visible crop is read. The native image is released at once.
 * Validated against expo-image 57.0.2's API (`getCachePathAsync`, `loadAsync` with
 * `maxWidth`/`maxHeight`, `generateThumbhashAsync(ImageRef)`); a ThumbHash's hue against
 * the visible crop on Android and iOS hardware is still to verify.
 *
 * `null` is a weak signal (the theme stays, and that answer is kept); `undefined` is no
 * answer (not cached yet, or a failure), so nothing is kept and the next open tries again.
 */
export async function sampleArtwork(
  uri: string,
  crop: VisibleCrop,
): Promise<ReturnType<typeof chooseHue> | undefined> {
  let path: string | null;
  try {
    path = await Image.getCachePathAsync(uri);
  } catch {
    return undefined;
  }
  if (!path) return undefined;
  const edge = ACCENT_POLICY.sampleMaxEdge;
  let ref: Awaited<ReturnType<typeof Image.loadAsync>> | null = null;
  try {
    ref = await Image.loadAsync(
      { uri: path.startsWith('file:') ? path : `file://${path}` },
      { maxWidth: edge, maxHeight: edge },
    );
    // The ImageRef, never the URL: given a URL the SDK loads the image again.
    const hash = await Image.generateThumbhashAsync(ref);
    const grid = thumbHashToRGBA(base64ToBytes(hash));
    return chooseHue(grid, coverCrop(grid.w, grid.h, crop.aspect, crop.anchor));
  } catch {
    return undefined;
  } finally {
    ref?.release();
  }
}
