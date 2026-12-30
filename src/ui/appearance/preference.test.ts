import { readPref, writePref } from '@/lib/prefs';

/**
 * The stored choice: what an account that never chose sees, what persists, and that a
 * read that never answers cannot hold the first frame.
 */
jest.mock('@/lib/prefs', () => ({ readPref: jest.fn(), writePref: jest.fn() }));

const read = readPref as jest.Mock;
const write = writePref as jest.Mock;

function load() {
  let mod!: typeof import('./preference');
  jest.isolateModules(() => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- a fresh module per test
    mod = require('./preference');
  });
  return mod;
}

beforeEach(() => {
  read.mockReset();
  write.mockReset().mockResolvedValue(undefined);
});

it('resolves an account that never chose to the build’s legacy look, not the device', () => {
  const { resolveScheme } = load();
  expect(resolveScheme(null, 'light', 'dark')).toBe('dark');
  expect(resolveScheme(null, 'dark', 'light')).toBe('light');
  expect(resolveScheme('system', 'dark', 'light')).toBe('dark');
  expect(resolveScheme('system', 'light', 'dark')).toBe('light');
  // A binary still locked to Light reports no preference: "Use device setting" is Light.
  expect(resolveScheme('system', 'unspecified', 'dark')).toBe('light');
  expect(resolveScheme('light', 'dark', 'dark')).toBe('light');
  expect(resolveScheme('dark', 'light', 'light')).toBe('dark');
});

it('reads the stored choice once and ignores anything that is not one', async () => {
  read.mockImplementation(async (name: string) => (name === 'appearance' ? 'purple' : null));
  const mod = load();
  await mod.hydrateAppearance();
  expect(mod.readAppearanceState()).toEqual({ hydrated: true, preference: null, offered: false });
  await mod.hydrateAppearance();
  expect(read).toHaveBeenCalledTimes(2); // one read of each key, not two of each
});

it('restores a stored choice as offered', async () => {
  read.mockImplementation(async (name: string) => (name === 'appearance' ? 'dark' : null));
  const mod = load();
  await mod.hydrateAppearance();
  expect(mod.readAppearanceState()).toEqual({ hydrated: true, preference: 'dark', offered: true });
});

it('saves a choice and remembers that it was offered', async () => {
  read.mockResolvedValue(null);
  const mod = load();
  await mod.hydrateAppearance();
  await mod.setAppearance('system');
  expect(write).toHaveBeenCalledWith('appearance', 'system');
  expect(write).toHaveBeenCalledWith('appearance.offered', true);
});

it('does not wait past the grace for a read that never answers', async () => {
  jest.useFakeTimers();
  read.mockImplementation(() => new Promise(() => {}));
  const mod = load();
  const done = jest.fn();
  void mod.hydrateAppearance().then(done);
  await jest.advanceTimersByTimeAsync(1600);
  expect(done).toHaveBeenCalled();
  jest.useRealTimers();
});
