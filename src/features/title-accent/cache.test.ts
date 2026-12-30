import {
  accentKey,
  hydrateAccentCache,
  peekAccent,
  rememberAccent,
  resetAccentCacheForTests,
} from './cache';
import { ACCENT_POLICY } from './policy';

const mockDisk = new Map<string, unknown>();
jest.mock('@/lib/prefs', () => ({
  readPref: jest.fn(async (name: string) => mockDisk.get(name) ?? null),
  writePref: jest.fn(async (name: string, value: unknown) => {
    mockDisk.set(name, JSON.parse(JSON.stringify(value)));
  }),
}));

const PREF = `titleAccent.v${ACCENT_POLICY.version}`;
const relaunch = () => resetAccentCacheForTests();

beforeEach(() => {
  mockDisk.clear();
  jest.clearAllMocks();
  relaunch();
});

describe('the source-hue cache (§65.4.6)', () => {
  it('keys by the artwork, the visible crop and the policy version', () => {
    const key = accentKey('https://img/abc.jpg', 'center');
    expect(key).toBe(`https://img/abc.jpg|center|v${ACCENT_POLICY.version}`);
    expect(accentKey('https://img/abc.jpg', 'top')).not.toBe(key);
    expect(accentKey('https://img/abd.jpg', 'center')).not.toBe(key);
  });

  it('holds a hue, and a weak signal as null, apart from not knowing (undefined)', () => {
    rememberAccent('a', { hue: 40, chroma: 0.1 });
    rememberAccent('grey', null);
    expect(peekAccent('a')).toEqual({ hue: 40, chroma: 0.1 });
    expect(peekAccent('grey')).toBeNull();
    expect(peekAccent('never')).toBeUndefined();
  });

  it('survives a relaunch on the device, so an offline reopen still has it', async () => {
    rememberAccent('a', { hue: 40, chroma: 0.1 });
    rememberAccent('grey', null);
    await Promise.resolve();
    relaunch();
    expect(peekAccent('a')).toBeUndefined();
    await hydrateAccentCache();
    expect(peekAccent('a')).toEqual({ hue: 40, chroma: 0.1 });
    expect(peekAccent('grey')).toBeNull();
  });

  it('is bounded: the least recently used goes first', async () => {
    for (let i = 0; i < ACCENT_POLICY.cacheEntries; i++)
      rememberAccent(`k${i}`, { hue: i, chroma: 0.1 });
    // Touch the oldest, so the next oldest is the one to go.
    expect(peekAccent('k0')).not.toBeUndefined();
    rememberAccent('new', { hue: 1, chroma: 0.1 });
    expect(peekAccent('k1')).toBeUndefined();
    expect(peekAccent('k0')).not.toBeUndefined();
    expect(peekAccent('new')).not.toBeUndefined();
    await Promise.resolve();
    expect((mockDisk.get(PREF) as unknown[]).length).toBe(ACCENT_POLICY.cacheEntries);
  });

  it('reads the device once, and what this session learned wins over it', async () => {
    mockDisk.set(PREF, [['a', { hue: 10, chroma: 0.1 }]]);
    rememberAccent('a', { hue: 200, chroma: 0.1 });
    await hydrateAccentCache();
    await hydrateAccentCache();
    expect(peekAccent('a')).toEqual({ hue: 200, chroma: 0.1 });
    const prefs = jest.requireMock('@/lib/prefs') as { readPref: jest.Mock };
    expect(prefs.readPref).toHaveBeenCalledTimes(1);
  });

  it('a damaged copy on the device is ignored, not thrown', async () => {
    mockDisk.set(PREF, 'not a list');
    await expect(hydrateAccentCache()).resolves.toBeUndefined();
    expect(peekAccent('a')).toBeUndefined();
  });
});
