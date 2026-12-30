import { act, renderHook } from '@testing-library/react-native';

import { themeNamed } from '@/ui/tokens/theme';

import { TITLE_ACTION_PRESSED_OPACITY } from '../title/TitleActions';

import { accentKey, rememberAccent, resetAccentCacheForTests } from './cache';
import type { CachedHue } from './cache';
import { ACCENT_POLICY } from './policy';
import { cropKey, resetTitleAccentForTests, useTitleAccent, warmBackdrop } from './use-title-accent';

/**
 * **The title accent's timing and identity** (§65.4.2, §65.4.6). The sampler is replaced at
 * its boundary (sample.test.ts covers it against the SDK), and each sample is held until the
 * test releases it, so "in time" and "late" are both reached on purpose.
 */

let mockHoney = true;
jest.mock('@/ui/tokens/wine', () => {
  const actual = jest.requireActual('@/ui/tokens/wine');
  return Object.defineProperty({ ...actual }, 'HONEY', { get: () => mockHoney });
});

const mockDisk = new Map<string, unknown>();
jest.mock('@/lib/prefs', () => ({
  readPref: jest.fn(async (name: string) => mockDisk.get(name) ?? null),
  writePref: jest.fn(async (name: string, value: unknown) => {
    mockDisk.set(name, JSON.parse(JSON.stringify(value)));
  }),
}));

type Held = { uri: string; resolve: (hue: CachedHue | undefined) => void };
const mockHeld: Held[] = [];
jest.mock('./sample', () => ({
  sampleArtwork: jest.fn(
    (uri: string) =>
      new Promise((resolve) => {
        mockHeld.push({ uri, resolve });
      }),
  ),
}));
const { sampleArtwork } = jest.requireMock('./sample') as { sampleArtwork: jest.Mock };
const prefs = jest.requireMock('@/lib/prefs') as { readPref: jest.Mock; writePref: jest.Mock };

const LIGHT = themeNamed('light');
const DARK = themeNamed('dark');
const A = 'https://img/a-desert.jpg';
const B = 'https://img/b-city.jpg';
const CROP = { rule: 'immersive-backdrop', anchor: 'center' as const, aspect: 1.35 };
const COPPER = { hue: 55, chroma: 0.1 };
const STEEL = { hue: 250, chroma: 0.08 };

let now = 1_000_000;
const settle = () => act(async () => {});
const release = async (uri: string, hue: CachedHue | undefined) => {
  const held = mockHeld.find((h) => h.uri === uri)!;
  mockHeld.splice(mockHeld.indexOf(held), 1);
  await act(async () => held.resolve(hue));
  await settle();
};
const relaunch = () => {
  resetAccentCacheForTests();
  resetTitleAccentForTests();
};

type Crop = { rule: string; anchor: 'center' | 'top'; aspect: number };
type Props = { uri: string | null; theme?: typeof LIGHT; crop?: Crop };
const mount = (initial: Props) =>
  renderHook(
    ({ uri, theme = LIGHT, crop = CROP }: Props) =>
      useTitleAccent({ uri, crop, theme, pressedOpacity: TITLE_ACTION_PRESSED_OPACITY }),
    { initialProps: initial },
  );
const CLASSIC = { rule: 'classic-backdrop', anchor: 'top' as const, aspect: 16 / 9 };

beforeEach(() => {
  mockHoney = true;
  delete process.env.EXPO_PUBLIC_BINGD_TITLE_ACCENT;
  mockDisk.clear();
  mockHeld.length = 0;
  jest.clearAllMocks();
  relaunch();
  now = 1_000_000;
  jest.spyOn(Date, 'now').mockImplementation(() => now);
});
afterEach(() => jest.restoreAllMocks());

describe('opening a title', () => {
  it('ends the neutral state when no hero load event arrives', async () => {
    jest.useFakeTimers();
    try {
      const view = await mount({ uri: A });
      expect(view.result.current.pending).toBe(true);
      await act(async () => { jest.advanceTimersByTime(ACCENT_POLICY.blendWindowMs); });
      expect(view.result.current.pending).toBe(false);
      expect(view.result.current.accent).toBeNull();
      await view.unmount();
    } finally {
      jest.useRealTimers();
    }
  });

  it('counts the image wait against the deadline and saves a late result for next time', async () => {
    const first = await mount({ uri: A });
    now += ACCENT_POLICY.blendWindowMs + 1;
    await act(async () => first.result.current.onArtworkLoad!());
    await release(A, COPPER);
    expect(first.result.current.pending).toBe(false);
    expect(first.result.current.accent).toBeNull();
    await first.unmount();
    const again = await mount({ uri: A });
    expect(again.result.current.accent).not.toBeNull();
    expect(again.result.current.animate).toBe(false);
  });

  it('joins an early disk sample without waiting for an image event', async () => {
    warmBackdrop(A, CROP.aspect);
    const first = await mount({ uri: A });
    await release(A, COPPER);
    expect(first.result.current.accent).not.toBeNull();
    await act(async () => first.result.current.onArtworkLoad!());
    expect(sampleArtwork).toHaveBeenCalledTimes(1);
  });

  it('not known yet: the theme first, one sample once the art loads, and a blend if in time', async () => {
    const { result } = await mount({ uri: A });
    expect(result.current.accent).toBeNull();
    expect(sampleArtwork).not.toHaveBeenCalled();
    await act(async () => result.current.onArtworkLoad!());
    expect(sampleArtwork).toHaveBeenCalledWith(A, CROP);
    now += ACCENT_POLICY.blendWindowMs - 100;
    await release(A, COPPER);
    expect(result.current.accent).not.toBeNull();
    expect(result.current.animate).toBe(true);
  });

  it('known: there on the first frame, with no blend and no sample', async () => {
    rememberAccent(accentKey(A, cropKey(CROP)), COPPER);
    const { result } = await mount({ uri: A });
    expect(result.current.accent).not.toBeNull();
    expect(result.current.animate).toBe(false);
    await act(async () => result.current.onArtworkLoad!());
    expect(sampleArtwork).not.toHaveBeenCalled();
  });

  it('late: the theme stays for this open, and the hue is kept for the next', async () => {
    const first = await mount({ uri: A });
    await act(async () => first.result.current.onArtworkLoad!());
    now += ACCENT_POLICY.blendWindowMs + 1;
    await release(A, COPPER);
    expect(first.result.current.accent).toBeNull();
    await first.unmount();
    const second = await mount({ uri: A });
    expect(second.result.current.accent).not.toBeNull();
    expect(second.result.current.animate).toBe(false);
  });

  it('A → B → A: A’s answer is never drawn on B, and A comes back remembered', async () => {
    const view = await mount({ uri: A });
    await act(async () => view.result.current.onArtworkLoad!());
    await view.rerender({ uri: B });
    await release(A, COPPER);
    expect(view.result.current.accent).toBeNull();
    await act(async () => view.result.current.onArtworkLoad!());
    await release(B, STEEL);
    const steel = view.result.current.accent;
    expect(steel).not.toBeNull();
    await view.rerender({ uri: A });
    const copper = view.result.current.accent;
    expect(copper).not.toBeNull();
    expect(copper!.fill).not.toBe(steel!.fill);
    expect(view.result.current.animate).toBe(false);
    expect(sampleArtwork).toHaveBeenCalledTimes(2);
  });

  it('changed artwork on the same page is a new answer, sampled from the new art', async () => {
    rememberAccent(accentKey(A, cropKey(CROP)), COPPER);
    const view = await mount({ uri: A });
    expect(view.result.current.accent).not.toBeNull();
    await view.rerender({ uri: B });
    expect(view.result.current.accent).toBeNull();
    await act(async () => view.result.current.onArtworkLoad!());
    expect(sampleArtwork).toHaveBeenCalledWith(B, CROP);
  });

  it('a change of appearance makes the other pair from the same hue, without sampling', async () => {
    rememberAccent(accentKey(A, cropKey(CROP)), COPPER);
    const view = await mount({ uri: A, theme: LIGHT });
    const light = view.result.current.accent!;
    await view.rerender({ uri: A, theme: DARK });
    const dark = view.result.current.accent!;
    expect(dark.fill).not.toBe(light.fill);
    expect(light.label).toBe(LIGHT.semantic.actionText);
    expect(dark.label).toBe(DARK.semantic.actionText);
    expect(sampleArtwork).not.toHaveBeenCalled();
  });

  it('two screens on one artwork share one sample', async () => {
    const one = await mount({ uri: A });
    const two = await mount({ uri: A });
    await act(async () => {
      one.result.current.onArtworkLoad!();
      two.result.current.onArtworkLoad!();
    });
    expect(sampleArtwork).toHaveBeenCalledTimes(1);
    await release(A, COPPER);
    expect(one.result.current.accent).not.toBeNull();
    expect(two.result.current.accent).not.toBeNull();
  });
});

describe('a change of crop (C17 QA)', () => {
  it('another layout’s crop: the earlier crop’s answer is never drawn on it, and is kept for its own', async () => {
    const view = await mount({ uri: A, crop: CROP });
    await act(async () => view.result.current.onArtworkLoad!());
    await view.rerender({ uri: A, crop: CLASSIC });
    await release(A, COPPER);
    expect(view.result.current.accent).toBeNull();
    // The classic crop is sampled for itself, with its own frame.
    await act(async () => view.result.current.onArtworkLoad!());
    expect(sampleArtwork).toHaveBeenLastCalledWith(A, CLASSIC);
    await release(A, STEEL);
    const classic = view.result.current.accent!;
    // Back to the immersive crop: its own answer, remembered, not the classic one.
    await view.rerender({ uri: A, crop: CROP });
    const immersive = view.result.current.accent!;
    expect(immersive.fill).not.toBe(classic.fill);
    expect(view.result.current.animate).toBe(false);
  });

  it('distinct crop rules are distinct answers, even with the same anchor', async () => {
    rememberAccent(accentKey(A, cropKey(CROP)), COPPER);
    const view = await mount({ uri: A, crop: CROP });
    expect(view.result.current.accent).not.toBeNull();
    await view.rerender({ uri: A, crop: { ...CROP, rule: 'immersive-poster' } });
    expect(view.result.current.accent).toBeNull();
    expect(cropKey({ ...CROP, rule: 'immersive-poster' })).not.toBe(cropKey(CROP));
  });

  it('the same layout re-measured (the band once the viewport is known): one answer, not a new sample', async () => {
    rememberAccent(accentKey(A, cropKey(CROP)), COPPER);
    const view = await mount({ uri: A, crop: CROP });
    const before = view.result.current.accent!.fill;
    await view.rerender({ uri: A, crop: { ...CROP, aspect: 1.29 } });
    expect(view.result.current.accent!.fill).toBe(before);
    await act(async () => view.result.current.onArtworkLoad!());
    expect(sampleArtwork).not.toHaveBeenCalled();
  });
});

describe('when there is no accent to draw', () => {
  it('no artwork: nothing sampled', async () => {
    const { result } = await mount({ uri: null });
    expect(result.current.accent).toBeNull();
    await act(async () => result.current.onArtworkLoad!());
    expect(sampleArtwork).not.toHaveBeenCalled();
  });

  it('grey art: the theme, and that answer is kept, so it is not sampled again', async () => {
    const first = await mount({ uri: A });
    await act(async () => first.result.current.onArtworkLoad!());
    await release(A, null);
    expect(first.result.current.accent).toBeNull();
    await first.unmount();
    const second = await mount({ uri: A });
    await act(async () => second.result.current.onArtworkLoad!());
    expect(sampleArtwork).toHaveBeenCalledTimes(1);
  });

  it('a failure or an offline cache miss: the theme, nothing kept, tried again next open', async () => {
    const first = await mount({ uri: A });
    await act(async () => first.result.current.onArtworkLoad!());
    await release(A, undefined);
    expect(first.result.current.accent).toBeNull();
    await first.unmount();
    const second = await mount({ uri: A });
    await act(async () => second.result.current.onArtworkLoad!());
    expect(sampleArtwork).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['its own off switch', () => (process.env.EXPO_PUBLIC_BINGD_TITLE_ACCENT = '0')],
    ['the minimal layout', () => (mockHoney = false)],
  ])('%s: no accent, no image handler, no sample, no cache read or write', async (_n, off) => {
    rememberAccent(accentKey(A, cropKey(CROP)), COPPER);
    jest.clearAllMocks();
    off();
    const { result } = await mount({ uri: A });
    await settle();
    expect(result.current.accent).toBeNull();
    expect(result.current.onArtworkLoad).toBeUndefined();
    expect(sampleArtwork).not.toHaveBeenCalled();
    expect(prefs.readPref).not.toHaveBeenCalled();
    expect(prefs.writePref).not.toHaveBeenCalled();
  });
});

describe('an offline reopen', () => {
  it('after a relaunch, the device’s copy paints it in time, with no sample', async () => {
    const first = await mount({ uri: A });
    await act(async () => first.result.current.onArtworkLoad!());
    await release(A, COPPER);
    await first.unmount();
    relaunch();
    jest.clearAllMocks();
    const second = await mount({ uri: A });
    await settle();
    expect(prefs.readPref).toHaveBeenCalledTimes(1);
    expect(second.result.current.accent).not.toBeNull();
    await act(async () => second.result.current.onArtworkLoad!());
    expect(sampleArtwork).not.toHaveBeenCalled();
  });
});
