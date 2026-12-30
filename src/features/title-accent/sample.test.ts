import { ART } from '@/test-utils/artwork-fixtures';
import { bytesToBase64, rgbaToThumbHash } from '@/test-utils/thumbhash-encode';

import { hexToRgb, hueDistance, rgbToOklch } from './oklch';
import { sampleArtwork } from './sample';

/**
 * **The bounded local sample** (§65.4.2) against the installed SDK's API, mocked here at
 * the native boundary: what is asked of expo-image, and what is never asked.
 */
const mockRef = { width: 64, height: 36, release: jest.fn() };
jest.mock('expo-image', () => ({
  Image: {
    getCachePathAsync: jest.fn(),
    loadAsync: jest.fn(),
    generateThumbhashAsync: jest.fn(),
  },
}));
const { Image } = jest.requireMock('expo-image') as {
  Image: {
    getCachePathAsync: jest.Mock;
    loadAsync: jest.Mock;
    generateThumbhashAsync: jest.Mock;
  };
};

const picture = (w: number, h: number, paint: (x: number, y: number) => string) => {
  const rgba = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) rgba.set([...hexToRgb(paint(x, y)), 255], (y * w + x) * 4);
  return bytesToBase64(rgbaToThumbHash(w, h, rgba));
};
const DESERT = picture(64, 36, (_x, y) => (y < 22 ? ART.copper : ART.deepBlue));
const URI = 'https://image.tmdb.org/t/p/w1280/desert.jpg';
const CROP = { rule: 'immersive-backdrop', aspect: 1.35, anchor: 'center' as const };

beforeEach(() => {
  jest.clearAllMocks();
  Image.getCachePathAsync.mockResolvedValue('/data/cache/expo-image/desert');
  Image.loadAsync.mockResolvedValue(mockRef);
  Image.generateThumbhashAsync.mockResolvedValue(DESERT);
});

describe('sampling the artwork the hero already shows', () => {
  it('reads the disk cache only, at no more than 64px, as a ThumbHash of the loaded file', async () => {
    const hue = await sampleArtwork(URI, CROP);
    expect(Image.getCachePathAsync).toHaveBeenCalledWith(URI);
    expect(Image.loadAsync).toHaveBeenCalledTimes(1);
    const [source, options] = Image.loadAsync.mock.calls[0]!;
    expect(source).toEqual({ uri: 'file:///data/cache/expo-image/desert' });
    expect(options).toEqual({ maxWidth: 64, maxHeight: 64 });
    // The ImageRef, never a URL: a URL would load the image again.
    expect(Image.generateThumbhashAsync).toHaveBeenCalledWith(mockRef);
    expect(mockRef.release).toHaveBeenCalledTimes(1);
    expect(hueDistance(hue!.hue, rgbToOklch(hexToRgb(ART.copper)).h)).toBeLessThan(15);
  });

  it('with nothing in the disk cache it asks for nothing more: no answer, no request', async () => {
    Image.getCachePathAsync.mockResolvedValue(null);
    await expect(sampleArtwork(URI, CROP)).resolves.toBeUndefined();
    expect(Image.loadAsync).not.toHaveBeenCalled();
    expect(Image.generateThumbhashAsync).not.toHaveBeenCalled();
  });

  it('a failure is no answer (tried again next time), and the native image is still released', async () => {
    Image.generateThumbhashAsync.mockRejectedValue(new Error('decode failed'));
    await expect(sampleArtwork(URI, CROP)).resolves.toBeUndefined();
    expect(mockRef.release).toHaveBeenCalledTimes(1);
    Image.getCachePathAsync.mockRejectedValue(new Error('no cache'));
    await expect(sampleArtwork(URI, CROP)).resolves.toBeUndefined();
  });

  it('grey art is a weak signal: null, an answer worth keeping', async () => {
    Image.generateThumbhashAsync.mockResolvedValue(picture(64, 36, () => ART.neutral));
    await expect(sampleArtwork(URI, CROP)).resolves.toBeNull();
  });

  it('keeps a file:// path as it is', async () => {
    Image.getCachePathAsync.mockResolvedValue('file:///cache/x');
    await sampleArtwork(URI, CROP);
    expect(Image.loadAsync.mock.calls[0]![0]).toEqual({ uri: 'file:///cache/x' });
  });
});
