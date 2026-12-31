import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { AccessibilityInfo } from 'react-native';

import { flat, scrollAncestor } from '@/test-utils/scroll-structure';
import { AppearanceProvider } from '@/ui/appearance/AppearanceProvider';
import { readAppearanceState, resetAppearanceForTests } from '@/ui/appearance/preference';
import { theme } from '@/ui/tokens';
import { MASTHEAD, PALETTES } from '@/ui/tokens/palettes';

import WhatsNewScreen from '../../../app/settings/whats-new';

import { WHATS_NEW, WHATS_NEW_RELEASE, shownItems } from './release';
import { resetWhatsNewForTests } from './seen';
import {
  parseTourRecord,
  resetTourStateForTests,
  setTourBackendForTests,
  tourAutoEnabled,
  type TourBackend,
} from './tour-state';
import { TOUR_COPY } from './TourModal';
import { FirstRunMarksWhatsNew, WhatsNewSheet } from './WhatsNewSheet';

/**
 * **§68 §4: one continuous tour** in place of §25's sheet of release notes.
 *
 * Search and Find for a Group are read-only previews. The same release id and
 * stored step numbers keep old opt-outs and interrupted tours intact.
 *
 * Who is shown it on their own is the account's fact, not the device's: absent local data
 * is never read as "returning". Until the backend can answer (proposal only), the automatic
 * tour is off by default and opens only with `EXPO_PUBLIC_BINGD_TOUR_AUTO=1` and an
 * "eligible, not done" answer. The §25 guarantees carry over: pending links first, a link
 * arriving while it is up wins (C16), per account (C16), separate from first-run setup,
 * never in minimal, scrolls with its actions in reach (C17).
 */

// The real sheet: jest.setup.js keeps it out of suites that are not about it.
jest.unmock('./WhatsNewSheet');

let mockHoney: boolean | undefined = true;
jest.mock('@/ui/tokens/wine', () => {
  const actual = jest.requireActual('@/ui/tokens/wine');
  return Object.defineProperty({ ...actual }, 'HONEY', { get: () => mockHoney ?? true });
});

const mockRouter = { push: jest.fn(), back: jest.fn(), canGoBack: jest.fn(() => true) };
let mockFocused = true;
jest.mock('expo-router', () => ({
  useRouter: () => mockRouter,
  useIsFocused: () => mockFocused,
  Stack: { Screen: () => null },
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 47, bottom: 34, left: 0, right: 0 }),
  SafeAreaView: ({ children }: { children: unknown }) => children,
  initialWindowMetrics: undefined,
}));

let mockWindow = { width: 390, height: 850, scale: 3, fontScale: 1 };
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => mockWindow,
}));

// The device's own storage, in memory: what one phone remembers across a relaunch.
const mockDisk = new Map<string, unknown>();
jest.mock('@/lib/prefs', () => ({
  readPref: jest.fn(async (name: string) => mockDisk.get(name) ?? null),
  writePref: jest.fn(async (name: string, value: unknown) => {
    mockDisk.set(name, value);
  }),
}));
const prefs = jest.requireMock('@/lib/prefs') as { readPref: jest.Mock; writePref: jest.Mock };

const SEEN = (userId: string) => `${userId}.whatsNew.seen`;
const STEP = (userId: string) => `${userId}.whatsNew.tourStep`;

/**
 * The proposed backend, per account: `eligible` is the server's verdict from account history
 * (it predates the refresh), `done` and `step` its record. Every write is kept.
 */
type Account = { eligible: boolean; done?: boolean; step?: number | null };
let accounts: Record<string, Account> = {};
let readsFailing = false;
const backendWrites: { userId: string; step: unknown; outcome: unknown }[] = [];
let signedIn = 'returning';
const backend: TourBackend = {
  read: jest.fn(async () => {
    if (readsFailing) throw new Error('function refresh_tour_state does not exist');
    const account = accounts[signedIn];
    return account
      ? [{ eligible: account.eligible, step: account.step ?? null, done: !!account.done }]
      : [];
  }),
  write: jest.fn(async (step, outcome) => {
    backendWrites.push({ userId: signedIn, step, outcome });
  }),
};

const AUTO = process.env.EXPO_PUBLIC_BINGD_TOUR_AUTO;
const autoOn = () => {
  process.env.EXPO_PUBLIC_BINGD_TOUR_AUTO = '1';
};

beforeEach(() => {
  mockHoney = true;
  mockFocused = true;
  mockWindow = { width: 390, height: 850, scale: 3, fontScale: 1 };
  mockRouter.push.mockClear();
  mockRouter.back.mockClear();
  mockRouter.canGoBack.mockReturnValue(true);
  mockDisk.clear();
  prefs.readPref.mockClear();
  prefs.writePref.mockClear();
  accounts = { returning: { eligible: true } };
  readsFailing = false;
  backendWrites.length = 0;
  signedIn = 'returning';
  delete process.env.EXPO_PUBLIC_BINGD_TOUR_AUTO;
  resetWhatsNewForTests();
  resetTourStateForTests();
  setTourBackendForTests(backend);
  (backend.read as jest.Mock).mockClear();
  (backend.write as jest.Mock).mockClear();
  resetAppearanceForTests({ hydrated: true, preference: null, offered: true });
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
});

afterEach(() => {
  jest.restoreAllMocks();
});

afterAll(() => {
  if (AUTO === undefined) delete process.env.EXPO_PUBLIC_BINGD_TOUR_AUTO;
  else process.env.EXPO_PUBLIC_BINGD_TOUR_AUTO = AUTO;
});

/** A relaunch: memory gone, the phone's storage (and the server) kept. */
const relaunch = () => {
  resetWhatsNewForTests();
  resetTourStateForTests();
  setTourBackendForTests(backend);
};

const feed = (userId = 'returning', pendingLink = false) => (
  <AppearanceProvider>
    <WhatsNewSheet userId={userId} pendingLink={pendingLink} />
  </AppearanceProvider>
);

type Node = { props: Record<string, unknown>; parent: Node | null };
const settle = () => act(async () => {});
const tourShown = () => screen.queryByTestId('tour') !== null;
const stepShown = (step: 1 | 2) => screen.getByTestId(`tour-step-${step}`);
const press = (testID: string) => fireEvent.press(screen.getByTestId(testID));
/** The nearest ancestor of the tour carrying `prop`: the Modal itself. */
const modalWith = (prop: string) => {
  let node = screen.getByTestId('tour').parent as Node | null;
  while (node && node.props?.[prop] === undefined) node = node.parent;
  return node!.props;
};
/** Android Back: the Modal's own onRequestClose. */
const androidBack = () =>
  act(async () => (modalWith('onRequestClose').onRequestClose as () => void)());

describe('the release record (no longer drawn as a list)', () => {
  it('lists only verified features, and keeps a pending one out of sight', () => {
    const shown = shownItems();
    expect(shown.map((item) => item.id)).toEqual(['search', 'group-picks']);
    expect(WHATS_NEW_RELEASE).toBe('65');
    expect(shown.every((item) => item.status === 'verified')).toBe(true);
    const pending = WHATS_NEW.filter((item) => item.status === 'pending');
    for (const item of pending) expect(shown).not.toContain(item);
  });
});

describe('who is shown it on their own: deferred until the server can say', () => {
  it('opens for nobody by default, not even an account with no local marker, and asks nothing remotely', async () => {
    await render(feed());
    await settle();
    expect(tourShown()).toBe(false);
    expect(backend.read).not.toHaveBeenCalled();
    expect(backend.write).not.toHaveBeenCalled();
    expect(prefs.writePref).not.toHaveBeenCalled();
  });

  it('keeps the retired progress protocol off even if a build still sets the switch', async () => {
    autoOn();
    setTourBackendForTests(null);
    expect(tourAutoEnabled()).toBe(false);
    await render(feed());
    await settle();
    expect(tourShown()).toBe(false);
    expect(prefs.writePref).not.toHaveBeenCalled();
  });

  it('with the switch on, opens for an account the server calls eligible and not done', async () => {
    autoOn();
    await render(feed());
    await settle();
    expect(stepShown(1)).toBeTruthy();
    expect(backend.read).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['a new account (not eligible)', { eligible: false }],
    ['an account that finished it on another device', { eligible: true, done: true }],
  ])('never opens for %s', async (_label, account) => {
    autoOn();
    accounts.returning = account;
    await render(feed());
    await settle();
    expect(tourShown()).toBe(false);
  });

  it.each([
    ['the routine is missing or offline', () => (readsFailing = true)],
    ['the answer is empty', () => (accounts = {})],
  ])('defers when %s: unknown is never read as returning', async (_label, arrange) => {
    autoOn();
    arrange();
    await render(feed());
    await settle();
    expect(tourShown()).toBe(false);
    expect(prefs.writePref).not.toHaveBeenCalled();
  });

  it('shows nothing while the answer is still on its way', async () => {
    autoOn();
    let answer!: (value: unknown) => void;
    (backend.read as jest.Mock).mockImplementationOnce(
      () => new Promise((resolve) => (answer = resolve)),
    );
    await render(feed());
    await settle();
    expect(tourShown()).toBe(false);
    await act(async () => answer([{ eligible: true, step: null, done: false }]));
    expect(stepShown(1)).toBeTruthy();
  });

  it('keeps this device’s own opt-out: a release already marked seen here stays seen', async () => {
    autoOn();
    mockDisk.set(SEEN('returning'), WHATS_NEW_RELEASE);
    await render(feed());
    await settle();
    expect(tourShown()).toBe(false);
  });

  it('reads the server’s record defensively', () => {
    expect(parseTourRecord(null).eligibility).toBe('unknown');
    expect(parseTourRecord([{ eligible: 'yes' }]).eligibility).toBe('unknown');
    expect(parseTourRecord([{ eligible: true, step: 7, done: false }])).toEqual({
      eligibility: 'eligible',
      step: null,
      done: false,
    });
    expect(parseTourRecord({ eligible: false, step: 2, done: true })).toEqual({
      eligibility: 'exempt',
      step: 1,
      done: true,
    });
  });

  it.each([
    ['missing', [{ eligible: true, step: 1 }]],
    ['null', [{ eligible: true, step: 1, done: null }]],
    ['a string', [{ eligible: true, step: 1, done: 'false' }]],
    ['a number', [{ eligible: true, step: 1, done: 0 }]],
  ])('defers when done is %s, even beside eligible: true', (_label, raw) => {
    expect(parseTourRecord(raw)).toEqual({ eligibility: 'unknown', step: null, done: false });
  });

  it('never opens on an answer whose done is not a boolean', async () => {
    autoOn();
    (backend.read as jest.Mock).mockResolvedValueOnce([
      { eligible: true, step: null, done: null },
    ]);
    await render(feed());
    await settle();
    expect(tourShown()).toBe(false);
    expect(prefs.writePref).not.toHaveBeenCalled();
  });
});

describe('separate from first-run setup', () => {
  it('is not shown to an account that set itself up in this release, even if eligible', async () => {
    autoOn();
    await render(<FirstRunMarksWhatsNew userId="returning" />);
    await settle();
    await render(feed());
    await settle();
    expect(tourShown()).toBe(false);
  });
});

describe('Search then Find for a Group in the same modal', () => {
  beforeEach(autoOn);

  it.each([null, 'light', 'dark', 'system'] as const)(
    'leaves the saved %s preference untouched without exposing a chooser',
    async (preference) => {
      resetAppearanceForTests({ preference, offered: preference !== null });
      const before = readAppearanceState();
      await render(feed());
      await settle();
      for (const step of [1, 2] as const) {
        if (step === 2) await press('tour-next');
        expect(screen.queryAllByTestId(/^tour-choice/, { includeHiddenElements: true })).toHaveLength(0);
        expect(screen.queryByRole('radio')).toBeNull();
        expect(screen.queryByText('Choose your look')).toBeNull();
        expect(flat(stepShown(step).props.style).backgroundColor).toBe(PALETTES.light.surface.raised);
        expect(readAppearanceState()).toBe(before);
        expect(prefs.writePref.mock.calls.some(([key]) => String(key).startsWith('appearance'))).toBe(false);
      }
    },
  );

  it.each([[1, 1], [2, 1], [3, 2]] as const)(
    'restores saved release 65 step %i to visible step %i without a migration write',
    async (stored, visible) => {
      mockDisk.set(STEP('returning'), { release: '65', step: stored });
      await render(feed());
      await settle();
      expect(stepShown(visible)).toBeTruthy();
      expect(parseTourRecord({ eligible: true, step: stored, done: false }).step).toBe(visible);
      expect(prefs.writePref).not.toHaveBeenCalled();
      expect(backend.write).not.toHaveBeenCalled();
    },
  );

  it('shows read-only Search followed by For You with Find for a Group', async () => {
    await render(feed());
    await settle();
    expect(screen.getByText('1 / 2')).toBeTruthy();
    expect(screen.getByLabelText('Step 1 of 2')).toBeTruthy();
    expect(screen.getByRole('header', { name: TOUR_COPY[1].title })).toBeTruthy();
    expect(screen.getByText(TOUR_COPY[1].body)).toBeTruthy();
    const search = screen.getByTestId('tour-preview-search', { includeHiddenElements: true });
    expect(search.props.pointerEvents).toBe('none');
    expect(search.props.importantForAccessibility).toBe('no-hide-descendants');
    expect(screen.getAllByTestId('tour-dash-on')).toHaveLength(1);

    await press('tour-next');
    expect(screen.getByText('2 / 2')).toBeTruthy();
    expect(screen.getByText(TOUR_COPY[2].body)).toBeTruthy();
    const group = screen.getByTestId('tour-preview-find-for-a-group', {
      includeHiddenElements: true,
    });
    expect(flat(group.props.style).borderColor).toBe(theme.semantic.action);
    expect(screen.getAllByTestId('tour-dash-on')).toHaveLength(2);
    // Nothing was opened to show these.
    expect(mockRouter.push).not.toHaveBeenCalled();
    // Opaque to the top, status bar included: the screen underneath does not show above it.
    const above = flat(
      screen.getByTestId('tour-above', { includeHiddenElements: true }).props.style,
    );
    expect(above.backgroundColor).toBe(theme.surface.base);
    // The status bar's strip is the deep masthead, as on the tab the preview shows (§68).
    const cap = flat(
      screen.getByTestId('tour-above-cap', { includeHiddenElements: true }).props.style,
    );
    expect(cap.height).toBe(47);
    expect(cap.backgroundColor).toBe(MASTHEAD);
    expect(
      screen.getByTestId('tour-preview-kind', { includeHiddenElements: true }),
    ).toBeTruthy();
  });

  it('Back goes to the previous step; Skip stays until the final Done', async () => {
    await render(feed());
    await settle();
    expect(screen.getByTestId('tour-skip')).toBeTruthy();
    expect(screen.queryByTestId('tour-back')).toBeNull();
    await press('tour-next');
    expect(screen.queryByTestId('tour-skip')).toBeNull();
    await press('tour-back');
    expect(stepShown(1)).toBeTruthy();
    await press('tour-next');
    expect(screen.queryByTestId('tour-skip')).toBeNull();
    expect(screen.getByRole('button', { name: 'Done' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Back' })).toBeTruthy();
  });

  it('step 2 draws For You’s lead in its landscape proportions, with no artwork', async () => {
    await render(feed());
    await settle();
    await press('tour-next');
    const hidden = { includeHiddenElements: true };
    const lead = screen.getByTestId('tour-preview-lead', hidden);
    expect(lead).toBeTruthy();
    // LeadTitle's own 16:9 still (D2), drawn with its no-art treatment.
    const still = screen.getByTestId('for-you-lead-still', hidden);
    expect(flat(still.props.style).aspectRatio).toBeCloseTo(16 / 9, 5);
    expect(flat(still.props.style).borderRadius).toBe(12);
    expect(screen.queryAllByTestId('for-you-lead-backdrop', hidden)).toHaveLength(0);
    expect(screen.queryAllByTestId('for-you-lead-poster-image', hidden)).toHaveLength(0);
    expect(screen.getByTestId('for-you-lead-poster', hidden)).toBeTruthy();
  });

  it.each([
    [390, 1, 'row'],
    [360, 1, 'row'],
    [320, 1.6, 'column'],
    [390, 1.6, 'column'],
  ])(
    'at %ipt and text ×%f the shortcuts sit in a %s, Find for a Group whole',
    async (width, fontScale, direction) => {
      mockWindow = { width, height: 850, scale: 3, fontScale };
      await render(feed());
      await settle();
      await press('tour-next');
      const hidden = { includeHiddenElements: true };
      const row = flat(screen.getByTestId('tour-preview-shortcuts', hidden).props.style);
      expect(row.flexDirection).toBe(direction);
      const find = screen.getByTestId('tour-preview-find-for-a-group', hidden);
      expect(flat(find.props.style).borderColor).toBe(theme.semantic.action);
      const label = screen.getByText('Find for a Group', hidden);
      // Side by side: one line. Stacked: the full row, and the label may wrap, never cut.
      expect(label.props.numberOfLines).toBe(direction === 'row' ? 1 : undefined);
      if (direction === 'column') expect(flat(find.props.style).flex).toBe(0);
      // Recommended keeps its one word whole: its size is capped to the row.
      const heading = screen.getByTestId('tour-preview-heading', hidden);
      const cap = heading.props.maxFontSizeMultiplier as number;
      const drawn = theme.typography.title1.fontSize * Math.min(fontScale, cap);
      expect(drawn * 6.9).toBeLessThanOrEqual(width - 2 * theme.layout.gutter + 0.001);
    },
  );

  it('announces each step with its position', async () => {
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
    await render(feed());
    await settle();
    expect(announce).toHaveBeenLastCalledWith(`Step 1 of 2. ${TOUR_COPY[1].title}`);
    await press('tour-next');
    expect(announce).toHaveBeenLastCalledWith(`Step 2 of 2. ${TOUR_COPY[2].title}`);
  });
});

describe('finishing: only Done or Skip complete it', () => {
  beforeEach(autoOn);

  it('Done completes it once, goes nowhere, and is recorded for both devices', async () => {
    const view = await render(feed());
    await settle();
    await press('tour-next');
    await press('tour-done');
    await settle();
    expect(tourShown()).toBe(false);
    expect(mockRouter.push).not.toHaveBeenCalled();
    expect(backendWrites.filter((w) => w.outcome !== null)).toEqual([
      { userId: 'returning', step: null, outcome: 'done' },
    ]);
    expect(mockDisk.get(SEEN('returning'))).toBe(WHATS_NEW_RELEASE);
    expect(mockDisk.get(STEP('returning'))).toBeNull();

    // Another device (or a relaunch) now hears "done" from the server and shows nothing.
    accounts.returning = { eligible: true, done: true };
    mockDisk.clear();
    await view.unmount();
    relaunch();
    await render(feed());
    await settle();
    expect(tourShown()).toBe(false);
  });

  it('Skip completes it as skipped, from any step before the last', async () => {
    await render(feed());
    await settle();
    await press('tour-skip');
    await settle();
    expect(tourShown()).toBe(false);
    expect(backendWrites.at(-1)).toEqual({
      userId: 'returning',
      step: null,
      outcome: 'skipped',
    });
  });

  it('Android Back steps back, and on step 1 is a deliberate Skip', async () => {
    await render(feed());
    await settle();
    await press('tour-next');
    expect(stepShown(2)).toBeTruthy();
    await androidBack();
    expect(stepShown(1)).toBeTruthy();
    expect(backendWrites.some((w) => w.outcome !== null)).toBe(false);
    await androidBack();
    await settle();
    expect(tourShown()).toBe(false);
    expect(backendWrites.at(-1)?.outcome).toBe('skipped');
  });

  it('has no backdrop dismissal: the area above the card takes touches and closes nothing', async () => {
    await render(feed());
    await settle();
    // Hidden from assistive technology by the card's accessibilityViewIsModal: focus stays
    // in the card.
    expect(screen.queryByTestId('tour-above')).toBeNull();
    const above = screen.getByTestId('tour-above', { includeHiddenElements: true });
    expect((above.props.onStartShouldSetResponder as () => boolean)()).toBe(true);
    expect(modalWith('transparent').transparent).toBe(true);
    expect(stepShown(1)).toBeTruthy();
    // Step 1 covers the live Feed with a read-only Search preview.
    expect(
      screen.queryByTestId('tour-preview-feed', { includeHiddenElements: true }),
    ).toBeNull();
    expect(flat(above.props.style).backgroundColor).toBe(theme.surface.base);
  });
});

describe('yielding keeps the step, per account', () => {
  beforeEach(autoOn);

  it('a link arriving while it is up wins: closes it, not completed, through clearing and a later focus', async () => {
    const view = await render(feed());
    await settle();
    await press('tour-next');
    await view.rerender(feed('returning', true));
    expect(tourShown()).toBe(false);
    await view.rerender(feed('returning', false));
    mockFocused = false;
    await view.rerender(feed());
    mockFocused = true;
    await view.rerender(feed());
    await settle();
    expect(tourShown()).toBe(false);
    expect(backendWrites.some((w) => w.outcome !== null)).toBe(false);
    expect(mockDisk.get(SEEN('returning'))).toBeUndefined();

    // The next safe opening resumes at the step reached, as the server recorded it.
    expect(backendWrites.at(-1)).toEqual({ userId: 'returning', step: 3, outcome: null });
    await view.unmount();
    relaunch();
    accounts.returning = { eligible: true, step: 3 };
    await render(feed());
    await settle();
    expect(stepShown(2)).toBeTruthy();
  });

  it('waits when the Feed was opened by a link, and shows on a later ordinary open', async () => {
    const view = await render(feed('returning', true));
    await settle();
    expect(tourShown()).toBe(false);
    await view.unmount();
    await render(feed());
    await settle();
    expect(stepShown(1)).toBeTruthy();
  });

  it('an interruption (the Feed losing focus) closes it without completing, and the step is kept on this device', async () => {
    const view = await render(feed());
    await settle();
    await press('tour-next');
    mockFocused = false;
    await view.rerender(feed());
    expect(tourShown()).toBe(false);
    expect(mockDisk.get(STEP('returning'))).toEqual({ release: WHATS_NEW_RELEASE, step: 3 });
    expect(mockDisk.get(SEEN('returning'))).toBeUndefined();

    // Without a server step (an older record), this device's own step is the resume point.
    await view.unmount();
    relaunch();
    mockFocused = true;
    await render(feed());
    await settle();
    expect(stepShown(2)).toBeTruthy();
  });

  it('another account on the same mounted Feed starts from its own state, and A’s step is not B’s', async () => {
    accounts = {
      a: { eligible: true },
      b: { eligible: true },
      c: { eligible: true, done: true },
    };
    signedIn = 'a';
    const view = await render(feed('a'));
    await settle();
    await press('tour-next');
    expect(stepShown(2)).toBeTruthy();

    signedIn = 'b';
    await view.rerender(feed('b'));
    await settle();
    expect(stepShown(1)).toBeTruthy();
    expect(backendWrites.filter((w) => w.userId === 'a').every((w) => w.outcome === null)).toBe(
      true,
    );
    await press('tour-skip');
    await settle();

    // C, who finished on another device, is shown nothing and nothing is written for C.
    signedIn = 'c';
    await view.rerender(feed('c'));
    await settle();
    expect(tourShown()).toBe(false);
    expect(backendWrites.some((w) => w.userId === 'c')).toBe(false);
    expect(mockDisk.has(SEEN('c'))).toBe(false);

    // Back to A: A's step is still A's.
    signedIn = 'a';
    await view.rerender(feed('a'));
    await settle();
    expect(stepShown(2)).toBeTruthy();
  });
});

describe('the minimal layout', () => {
  it('never shows it, and neither reads nor writes anything', async () => {
    autoOn();
    mockHoney = false;
    await render(feed());
    await settle();
    expect(tourShown()).toBe(false);
    expect(backend.read).not.toHaveBeenCalled();
    expect(prefs.readPref).not.toHaveBeenCalled();
    expect(prefs.writePref).not.toHaveBeenCalled();
  });
});

describe('replay in Settings', () => {
  it('opens the same tour on arrival, records nothing, and Done returns to Settings', async () => {
    await render(
      <AppearanceProvider>
        <WhatsNewScreen />
      </AppearanceProvider>,
    );
    await settle();
    expect(stepShown(1)).toBeTruthy();
    await press('tour-next');
    await press('tour-done');
    await settle();
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
    expect(prefs.writePref).not.toHaveBeenCalled();
    expect(backend.write).not.toHaveBeenCalled();
    expect(backend.read).not.toHaveBeenCalled();
  });

  it('Skip returns to Settings without changing prior completion, progress or preference', async () => {
    mockDisk.set(SEEN('returning'), '65');
    mockDisk.set(STEP('returning'), { release: '65', step: 3 });
    mockDisk.set('appearance', 'dark');
    const saved = new Map(mockDisk);
    await render(<AppearanceProvider><WhatsNewScreen /></AppearanceProvider>);
    await settle();
    await press('tour-skip');
    await settle();
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
    expect(mockDisk).toEqual(saved);
    expect(prefs.writePref).not.toHaveBeenCalled();
    expect(backend.write).not.toHaveBeenCalled();
  });

  it('step 1 draws a read-only Search preview with the app header', async () => {
    await render(<AppearanceProvider><WhatsNewScreen /></AppearanceProvider>);
    await settle();
    const hidden = { includeHiddenElements: true };
    const sample = screen.getByTestId('tour-preview-search', hidden);
    expect(sample.props.pointerEvents).toBe('none');
    expect(sample.props.importantForAccessibility).toBe('no-hide-descendants');
    expect(sample.props.accessibilityElementsHidden).toBe(true);
    expect(screen.getByText('Recent searches', hidden)).toBeTruthy();
    expect(screen.getByTestId('tour-preview-popular', hidden)).toBeTruthy();
    expect(screen.getByTestId('tour-preview-categories', hidden)).toBeTruthy();
    expect(screen.queryByTestId('tour-preview-feed', hidden)).toBeNull();
    expect(flat(screen.getByTestId('tour-above-cap', hidden).props.style).backgroundColor).toBe(
      MASTHEAD,
    );
    // Nothing behind the sheet: no list, no Show me links, no second replay button.
    expect(screen.queryByTestId('whats-new-list', hidden)).toBeNull();
    expect(screen.queryAllByTestId(/^whats-new-open-/, hidden)).toHaveLength(0);
    expect(screen.queryByTestId('whats-new-replay', hidden)).toBeNull();
    expect(flat(sample.props.style).backgroundColor).toBe(PALETTES.light.surface.base);
    expect(mockRouter.push).not.toHaveBeenCalled();
  });

  it.each([
    [
      'Done',
      async () => {
        await press('tour-next');
        await press('tour-done');
      },
    ],
    ['Skip', async () => press('tour-skip')],
    ['Android Back on step 1', async () => androidBack()],
  ])(
    'with no history to return to, %s leaves a quiet page: no list, no links, one replay',
    async (_how, close) => {
      mockRouter.canGoBack.mockReturnValue(false);
      await render(
        <AppearanceProvider>
          <WhatsNewScreen />
        </AppearanceProvider>,
      );
      await settle();
      await close();
      await settle();
      expect(tourShown()).toBe(false);
      expect(mockRouter.back).not.toHaveBeenCalled();
      const hidden = { includeHiddenElements: true };
      expect(screen.getByTestId('whats-new-rest')).toBeTruthy();
      expect(screen.queryByTestId('whats-new-list', hidden)).toBeNull();
      expect(screen.queryAllByTestId(/^whats-new-open-/, hidden)).toHaveLength(0);
      expect(screen.queryByText('Show me', hidden)).toBeNull();
      expect(screen.getAllByTestId('whats-new-replay')).toHaveLength(1);
      expect(mockRouter.push).not.toHaveBeenCalled();
      // Replay again: step 1, with its sample, and the resting page gone from behind it.
      await press('whats-new-replay');
      expect(stepShown(1)).toBeTruthy();
      expect(screen.getByTestId('tour-preview-search', hidden)).toBeTruthy();
      expect(screen.queryByTestId('whats-new-replay', hidden)).toBeNull();
      expect(prefs.writePref).not.toHaveBeenCalled();
      expect(backend.write).not.toHaveBeenCalled();
    },
  );
});

describe('room, reach and motion (C17 carried over)', () => {
  beforeEach(autoOn);

  it.each([
    [390, 1],
    [320, 1.6],
  ])(
    'at %ipt and text ×%f the heading and copy scroll; the actions stay outside, full size',
    async (width, fontScale) => {
      mockWindow = { width, height: 850, scale: 3, fontScale };
      await render(feed());
      await settle();
      const body = screen.getByTestId('tour-body');
      expect(body.type).toBe('RCTScrollView');
      expect(flat(body.props.style).maxHeight).toBeLessThanOrEqual(850 * 0.42);
      expect(scrollAncestor(screen.getByTestId('tour-title') as never)).toBe(body);
      expect(scrollAncestor(screen.getByText(TOUR_COPY[1].body) as never)).toBe(body);
      for (const id of ['tour-next', 'tour-skip']) {
        const control = screen.getByTestId(id);
        expect(scrollAncestor(control as never)).toBeNull();
        expect(
          (flat(control.props.style).minHeight as number) ?? theme.layout.minTapTarget,
        ).toBeGreaterThanOrEqual(theme.layout.minTapTarget);
      }
      expect(flat(stepShown(1).props.style).paddingBottom).toBeGreaterThanOrEqual(34);
      expect(stepShown(1).props.accessibilityViewIsModal).toBe(true);
      await press('tour-next');
      for (const id of ['tour-done', 'tour-back']) {
        const action = screen.getByTestId(id);
        expect(scrollAncestor(action as never)).toBeNull();
        expect(flat(action.props.style).minHeight).toBeGreaterThanOrEqual(theme.layout.minTapTarget);
      }
    },
  );

  it('opens without animation when reduced motion is on', async () => {
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
    await render(feed());
    await settle();
    await settle();
    expect(modalWith('animationType').animationType).toBe('none');
  });
});
