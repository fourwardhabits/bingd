import { Ionicons } from '@expo/vector-icons';
import { act, render } from '@testing-library/react-native';
import { AccessibilityInfo, StyleSheet, Text } from 'react-native';

import { renderWithProviders } from '@/test-utils/render';
import { TitleHero } from '@/ui/components';
import { ThemeContext, themeNamed } from '@/ui/tokens';
import { contrastRatio } from '@/ui/tokens/contrast';

import { ImmersiveHero } from '../title/ImmersiveHero';
import { TITLE_ACTION_PRESSED_OPACITY, TitleActions } from '../title/TitleActions';

import { BLEND_STEPS, accentFor, blendStep, pairContext, type TitleAccent } from './pair';
import { ACCENT_POLICY } from './policy';
import { TitleAccentWash } from './Wash';

/**
 * **What the accent touches, as drawn** (§65.4.5): Rank's fill, or Log rewatch's outline,
 * label and mark, and the wash inside the art's own frame. Nothing else in the cluster, and
 * nothing on the artwork-tone cluster. A blend walks the measured steps; reduced motion
 * skips it.
 */

// Exercise the dormant Dark tokens separately from the fixed Light app.
let palette = themeNamed('light');
let mockHoney = true;
jest.mock('@/ui/tokens/wine', () => {
  const actual = jest.requireActual('@/ui/tokens/wine');
  return Object.defineProperty({ ...actual }, 'HONEY', { get: () => mockHoney });
});
jest.mock('@/lib/prefs', () => ({
  readPref: jest.fn(async () => null),
  writePref: jest.fn(async () => {}),
}));

type Host = { props: Record<string, unknown> & { style?: unknown } };
const flat = (node: unknown) =>
  (StyleSheet.flatten((node as Host).props.style as never) ?? {}) as Record<string, unknown>;
const glyph = (name: keyof typeof Ionicons.glyphMap) =>
  String.fromCodePoint(Ionicons.glyphMap[name] as number);

const COPPER = { hue: 55, chroma: 0.1 };
/**
 * Fake `setTimeout` for the blend's steps, and nothing else. React and the test renderer
 * flush through microtasks, `nextTick` and `setImmediate`; faking those as well (Jest 29's
 * default) left every later render in this file waiting past its timeout in one
 * environment (L5a).
 */
const useBlendTimers = () =>
  jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate'] });

const accentIn = (scheme: 'light' | 'dark') =>
  accentFor(COPPER, pairContext(themeNamed(scheme), TITLE_ACTION_PRESSED_OPACITY))!;

const cluster = (props: {
  ranked?: boolean;
  accent: TitleAccent | null;
  animate?: boolean;
  tone?: 'paper' | 'artwork';
}) => (
  <ThemeContext.Provider value={palette}>
    <TitleActions
      tone={props.tone}
      accent={props.accent}
      accentAnimate={props.animate}
      rank={{
        ranked: Boolean(props.ranked),
        label: props.ranked ? 'Log rewatch' : undefined,
        accessibilityLabel: props.ranked ? 'Log rewatch' : 'Rank Dune',
        onPress: jest.fn(),
      }}
      save={{ accessibilityLabel: 'Save', onPress: jest.fn() }}
      recommend={{ accessibilityLabel: 'Recommend', onPress: jest.fn() }}
      more={{ accessibilityLabel: 'More options', onPress: jest.fn() }}
    />
  </ThemeContext.Provider>
);

beforeEach(() => {
  mockHoney = true;
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe.each(['light', 'dark'] as const)('%s: the cluster with an accent', (scheme) => {
  const theme = themeNamed(scheme);
  const accent = accentIn(scheme);
  beforeEach(() => { palette = theme; });

  it('Rank takes the accent as its fill, with the theme’s label; the icons keep theirs', async () => {
    const plain = await renderWithProviders(cluster({ accent: null }));
    const saveColour = flat(plain.getByText(glyph('bookmark-outline'))).color;
    const moreColour = flat(plain.getByText(glyph('ellipsis-horizontal'))).color;
    expect(flat(plain.getByTestId('title-action-rank')).backgroundColor).toBe(
      theme.semantic.action,
    );
    await plain.unmount();

    const view = await renderWithProviders(cluster({ accent }));
    expect(flat(view.getByTestId('title-action-rank')).backgroundColor).toBe(accent.fill);
    expect(flat(view.getByTestId('title-action-rank-label')).color).toBe(accent.label);
    expect(flat(view.getByText(glyph('star-outline'))).color).toBe(theme.semantic.actionText);
    expect(flat(view.getByText(glyph('bookmark-outline'))).color).toBe(saveColour);
    expect(flat(view.getByText(glyph('ellipsis-horizontal'))).color).toBe(moreColour);
  });

  it('Log rewatch takes it as outline, label and mark, on its own raised fill', async () => {
    const view = await renderWithProviders(cluster({ ranked: true, accent }));
    const control = flat(view.getByTestId('title-action-ranked'));
    expect(control.backgroundColor).toBe(theme.surface.raised);
    expect(control.borderColor).toBe(accent.fill);
    expect(flat(view.getByTestId('title-action-rank-label')).color).toBe(accent.fill);
    expect(flat(view.getByText(glyph('checkmark-circle'))).color).toBe(accent.fill);
  });

  it('the cluster drawn on the artwork never takes it', async () => {
    const view = await renderWithProviders(cluster({ accent, tone: 'artwork' }));
    expect(flat(view.getByTestId('title-action-rank')).backgroundColor).not.toBe(accent.fill);
  });

  it('blends in once, through the measured steps, each readable', async () => {
    // The motion setting is this case's input, not whatever an earlier case left (C17 QA).
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
    useBlendTimers();
    const view = await renderWithProviders(cluster({ accent: null }));
    await act(async () => {});
    await view.rerender(cluster({ accent, animate: true }));
    const seen: string[] = [];
    for (let step = 0; step <= BLEND_STEPS; step++) {
      const fill = flat(view.getByTestId('title-action-rank')).backgroundColor as string;
      seen.push(fill);
      expect(contrastRatio(accent.label, fill)).toBeGreaterThanOrEqual(4.5);
      await act(async () => {
        jest.advanceTimersByTime(ACCENT_POLICY.blendMs / BLEND_STEPS);
      });
    }
    // The first frame is still the theme's own colour; then the steps, then the accent.
    expect(seen[0]).toBe(theme.semantic.action);
    expect(seen.slice(1)).toEqual(
      Array.from({ length: BLEND_STEPS }, (_, i) =>
        blendStep(theme.semantic.action, accent.fill, (i + 1) / BLEND_STEPS),
      ),
    );
    // Once: nothing moves after it has arrived.
    await act(async () => {
      jest.advanceTimersByTime(1000);
    });
    expect(flat(view.getByTestId('title-action-rank')).backgroundColor).toBe(accent.fill);
    await view.unmount();
    jest.useRealTimers();
  });

  it('with reduced motion, arrives at once', async () => {
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
    const view = await renderWithProviders(cluster({ accent: null }));
    await act(async () => {});
    await view.rerender(cluster({ accent, animate: true }));
    expect(flat(view.getByTestId('title-action-rank')).backgroundColor).toBe(accent.fill);
  });

  /**
   * Reduced motion turning on mid-blend: the platform's first answer arriving late, then
   * the setting staying on, or turning back off. The blend finishes at once and for good:
   * no step back to an in-between shade, and nothing moves afterwards.
   */
  it.each(['stays on', 'turns back off'] as const)(
    'reduced motion arriving mid-blend finishes it at once, and when it %s nothing moves again',
    async (after) => {
      let answer: (reduced: boolean) => void = () => {};
      jest
        .spyOn(AccessibilityInfo, 'isReduceMotionEnabled')
        .mockReturnValue(new Promise<boolean>((resolve) => (answer = resolve)));
      let changed: (reduced: boolean) => void = () => {};
      jest.spyOn(AccessibilityInfo, 'addEventListener').mockImplementation(((
        _event: string,
        handler: (reduced: boolean) => void,
      ) => {
        changed = handler;
        return { remove() {} };
      }) as never);
      useBlendTimers();
      const fill = () => flat(view.getByTestId('title-action-rank')).backgroundColor;
      const view = await renderWithProviders(cluster({ accent: null }));
      await view.rerender(cluster({ accent, animate: true }));
      // Two steps in: each step's timer is set once the step before it has drawn.
      for (let i = 0; i < 2; i++) {
        await act(async () => {
          jest.advanceTimersByTime(ACCENT_POLICY.blendMs / BLEND_STEPS);
        });
      }
      expect(fill()).toBe(blendStep(theme.semantic.action, accent.fill, 2 / BLEND_STEPS));

      await act(async () => answer(true));
      expect(fill()).toBe(accent.fill);
      if (after === 'turns back off') await act(async () => changed(false));
      for (let i = 0; i < BLEND_STEPS + 2; i++) {
        await act(async () => {
          jest.advanceTimersByTime(ACCENT_POLICY.blendMs / BLEND_STEPS);
        });
        expect(fill()).toBe(accent.fill);
      }
      expect(jest.getTimerCount()).toBe(0);
    },
  );
});

type Json = { props?: Record<string, unknown>; children?: unknown[] } | null;
/** The subtree with this testID, in the rendered JSON. */
const subtree = (tree: unknown, testID: string): Json => {
  const node = tree as Json;
  if (!node || typeof node !== 'object') return null;
  if (node.props?.testID === testID) return node;
  for (const child of node.children ?? []) {
    const found = subtree(child, testID);
    if (found) return found;
  }
  return null;
};

/** The expo-image host Jest renders, found by its source. */
const imageFor = (tree: unknown, uri: string): Host | null => {
  const node = tree as { props?: Host['props']; children?: unknown[] } | null;
  if (!node || typeof node !== 'object') return null;
  const source = node.props?.source as { uri?: string }[] | undefined;
  if (Array.isArray(source) && source[0]?.uri === uri) return node as Host;
  for (const child of node.children ?? []) {
    const found = imageFor(child, uri);
    if (found) return found;
  }
  return null;
};
const load = async (tree: unknown, uri: string) => {
  const image = imageFor(tree, uri)!;
  await act(async () => {
    (image.props.onLoad as (event: unknown) => void)({
      nativeEvent: { cacheType: 'disk', source: { url: uri, width: 1280, height: 720 } },
    });
  });
};

describe('the heroes: the image’s load, and the wash inside the art', () => {
  const accent = accentIn('light');
  const wash = <TitleAccentWash accent={accent} animate={false} />;
  const BACKDROP = { treatment: 'backdrop', uri: 'https://img/b.jpg' } as const;
  const POSTER = { treatment: 'poster', uri: 'https://img/p.jpg' } as const;

  it.each([
    ['backdrop', BACKDROP],
    ['poster-only', POSTER],
  ] as const)(
    'immersive, %s: reports the load, and the wash is in the band under the card',
    async (_n, artwork) => {
      const onArtworkLoad = jest.fn();
      const view = await render(
        <ImmersiveHero
          artwork={artwork as never}
          posterUri={null}
          title="Dune"
          topInset={24}
          viewportHeight={760}
          onArtworkLoad={onArtworkLoad}
          wash={wash}
        >
          <Text>Dune</Text>
        </ImmersiveHero>,
      );
      await load(view.toJSON(), artwork.uri);
      expect(onArtworkLoad).toHaveBeenCalledTimes(1);
      const tree = view.toJSON();
      expect(subtree(subtree(tree, 'immersive-art'), 'title-accent-wash')).not.toBeNull();
      expect(subtree(subtree(tree, 'immersive-module'), 'title-accent-wash')).toBeNull();
      // Decorative, so hidden from assistive technology: the default query does not see it.
      expect(view.queryByTestId('title-accent-wash')).toBeNull();
      const drawn = view.getByTestId('title-accent-wash', { includeHiddenElements: true });
      expect(drawn.props.accessibilityElementsHidden).toBe(true);
      expect(drawn.props.importantForAccessibility).toBe('no-hide-descendants');
      expect(drawn.props.pointerEvents).toBe('none');
      expect(flat(drawn).experimental_backgroundImage).toBe(
        `linear-gradient(to bottom, transparent, ${accent.wash})`,
      );
    },
  );

  it('immersive, no artwork: no wash, whatever is passed', async () => {
    const view = await render(
      <ImmersiveHero
        artwork={{ treatment: 'none', uri: null } as never}
        posterUri={null}
        title="Dune"
        topInset={24}
        viewportHeight={760}
        wash={wash}
      >
        <Text>Dune</Text>
      </ImmersiveHero>,
    );
    expect(view.queryByTestId('title-accent-wash', { includeHiddenElements: true })).toBeNull();
  });

  it('classic: reports the load, and the wash is at the frame’s foot', async () => {
    const onArtworkLoad = jest.fn();
    const view = await render(
      <TitleHero
        uri="https://img/b.jpg"
        topInset={24}
        onArtworkLoad={onArtworkLoad}
        wash={wash}
      />,
    );
    await load(view.toJSON(), 'https://img/b.jpg');
    expect(onArtworkLoad).toHaveBeenCalledTimes(1);
    expect(view.queryByTestId('title-accent-wash')).toBeNull();
    const drawn = view.getByTestId('title-accent-wash', { includeHiddenElements: true });
    expect(flat(drawn).experimental_backgroundImage).toBe(
      `linear-gradient(to bottom, transparent, ${accent.wash})`,
    );
  });

  it('no accent: the wash draws nothing', async () => {
    const view = await render(<TitleAccentWash accent={null} animate={false} />);
    expect(view.toJSON()).toBeNull();
  });
});
