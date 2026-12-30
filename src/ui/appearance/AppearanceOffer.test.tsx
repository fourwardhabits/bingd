import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { scrollAncestor } from '@/test-utils/scroll-structure';

import AppearanceScreen from '../../../app/settings/appearance';

import { PALETTES } from '../tokens/palettes';

import { AppearanceOffer } from './AppearanceOffer';
import { readAppearanceState, resetAppearanceForTests } from './preference';

jest.mock('../tokens/wine', () => ({ ...jest.requireActual('../tokens/wine'), HONEY: true }));
jest.mock('@/lib/prefs', () => ({ readPref: jest.fn(async () => null), writePref: jest.fn(async () => {}) }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 47, bottom: 34, left: 0, right: 0 }),
  SafeAreaView: ({ children }: { children: unknown }) => children,
  initialWindowMetrics: undefined,
}));
const mockRedirect = jest.fn();
jest.mock('expo-router', () => ({
  Redirect: ({ href }: { href: string }) => {
    mockRedirect(href);
    return null;
  },
}));

const prefs = jest.requireMock('@/lib/prefs') as { writePref: jest.Mock };

beforeEach(() => {
  prefs.writePref.mockClear();
  resetAppearanceForTests();
});

describe('archived, detached offer component', () => {
  it('offers both samples with Use device setting selected, and Skip saves that', async () => {
    await render(<AppearanceOffer />);
    expect(screen.getByTestId('appearance-sample-light')).toBeTruthy();
    expect(screen.getByTestId('appearance-sample-dark')).toBeTruthy();
    expect(screen.getByTestId('appearance-system').props.accessibilityState.selected).toBe(true);

    await act(async () => fireEvent.press(screen.getByTestId('appearance-skip')));
    expect(readAppearanceState()).toMatchObject({ preference: 'system', offered: true });
    expect(prefs.writePref).toHaveBeenCalledWith('appearance', 'system');
    expect(screen.queryByTestId('appearance-skip')).toBeNull();
  });

  it('saves the chosen appearance on Continue', async () => {
    await render(<AppearanceOffer />);
    await act(async () => fireEvent.press(screen.getByTestId('appearance-dark')));
    await act(async () => fireEvent.press(screen.getByTestId('appearance-continue')));
    expect(readAppearanceState().preference).toBe('dark');
  });

  // §64 / L3a1: the preview itself is the choice (independent tap test, 2/2 failed on bf10eff).
  it.each(['light', 'dark'] as const)('tapping the %s preview selects it, and Continue saves it', async (scheme) => {
    await render(<AppearanceOffer />);
    const preview = screen.getByTestId(`appearance-sample-${scheme}`);
    expect(preview.props.accessibilityLabel).toBe(`${scheme === 'light' ? 'Light' : 'Dark'} preview`);
    expect(preview.props.accessibilityState.selected).toBe(false);
    await act(async () => fireEvent.press(preview));
    expect(screen.getByTestId(`appearance-sample-${scheme}`).props.accessibilityState.selected).toBe(true);
    // The named choice below follows the preview, and device setting is no longer selected.
    expect(screen.getByTestId(`appearance-${scheme}`).props.accessibilityState.selected).toBe(true);
    expect(screen.getByTestId('appearance-system').props.accessibilityState.selected).toBe(false);
    await act(async () => fireEvent.press(screen.getByTestId('appearance-continue')));
    expect(readAppearanceState().preference).toBe(scheme);
    expect(prefs.writePref).toHaveBeenCalledWith('appearance', scheme);
  });

  it('Skip still saves the device setting after a preview was tapped', async () => {
    await render(<AppearanceOffer />);
    await act(async () => fireEvent.press(screen.getByTestId('appearance-sample-dark')));
    await act(async () => fireEvent.press(screen.getByTestId('appearance-skip')));
    expect(readAppearanceState().preference).toBe('system');
  });

  it('keeps the named choices, device setting among them, as accessible radios', async () => {
    await render(<AppearanceOffer />);
    for (const [id, label] of [['system', 'Use device setting'], ['light', 'Light'], ['dark', 'Dark']] as const) {
      const option = screen.getByTestId(`appearance-${id}`);
      expect(option.props.accessibilityRole).toBe('radio');
      expect(option.props.accessibilityLabel).toBe(label);
    }
    // Device setting outlines neither preview.
    expect(screen.getByTestId('appearance-sample-light').props.accessibilityState.selected).toBe(false);
    expect(screen.getByTestId('appearance-sample-dark').props.accessibilityState.selected).toBe(false);
  });

  it('draws the Feed’s large score in both previews: Maroon on Paper, Honey on Wine (§68)', async () => {
    await render(<AppearanceOffer />);
    for (const scheme of ['light', 'dark'] as const) {
      const score = screen.getByTestId(`appearance-sample-score-${scheme}`);
      // A number, not a filled badge: nothing behind it, the digits in the score role.
      expect(StyleSheet.flatten(score.props.style).backgroundColor).toBeUndefined();
      const digits = within(score).getByText('8.7');
      expect(StyleSheet.flatten(digits.props.style).color).toBe(PALETTES[scheme].role.scoreText);
      expect(score.props.accessibilityLabel).toBe('8.7 out of 10');
    }
  });

  it('is not offered again, and not to an account that already chose', async () => {
    resetAppearanceForTests({ offered: true, preference: null });
    await render(<AppearanceOffer />);
    expect(screen.queryByTestId('appearance-skip')).toBeNull();
  });
});

describe('retired Settings → Appearance links', () => {
  it.each([null, 'light', 'dark', 'system'] as const)(
    'redirects a saved %s user to Settings with no chooser or write',
    async (preference) => {
      resetAppearanceForTests({ preference, offered: preference !== null });
      const initial = readAppearanceState();
      mockRedirect.mockClear();
      await render(<AppearanceScreen />);
      expect(mockRedirect).toHaveBeenCalledWith('/settings');
      expect(screen.queryByRole('radio')).toBeNull();
      expect(screen.queryAllByTestId(/^appearance-/)).toHaveLength(0);
      expect(readAppearanceState()).toBe(initial);
      expect(prefs.writePref).not.toHaveBeenCalled();
    },
  );
});

/**
 * **C17: the offer scrolls, with gutters, and Continue and Skip stay in reach.** At 320pt with
 * 1.6× text the body was a plain View under the footer. Overlap itself needs layout (a
 * device or the web adapter); this holds the structure that prevents it.
 */
describe('scrolling, gutters and the footer', () => {
  it('puts the title, both tappable previews and every named choice in a shrinking ScrollView', async () => {
    await render(<AppearanceOffer />);
    const body = screen.getByTestId('appearance-body');
    expect(body.type).toBe('RCTScrollView');
    expect(StyleSheet.flatten(body.props.style)).toMatchObject({ flexShrink: 1, minHeight: 0 });
    expect(StyleSheet.flatten(body.props.contentContainerStyle).paddingHorizontal).toBe(16);
    for (const node of [
      screen.getByRole('header', { name: 'Light or Dark?' }),
      screen.getByTestId('appearance-sample-light'),
      screen.getByTestId('appearance-sample-dark'),
      screen.getByTestId('appearance-light'),
      screen.getByTestId('appearance-dark'),
      screen.getByTestId('appearance-system'),
    ])
      expect(scrollAncestor(node as never)).toBe(body);
  });

  it('keeps Continue and Skip outside the scroll, padded, and still working', async () => {
    await render(<AppearanceOffer />);
    const actions = screen.getByTestId('appearance-actions');
    expect(scrollAncestor(actions as never)).toBeNull();
    expect(StyleSheet.flatten(actions.props.style).paddingHorizontal).toBe(16);
    await act(async () => fireEvent.press(screen.getByTestId('appearance-sample-dark')));
    await act(async () => fireEvent.press(screen.getByRole('button', { name: 'Continue' })));
    expect(readAppearanceState().preference).toBe('dark');
  });
});
