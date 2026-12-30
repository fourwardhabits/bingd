import { render } from '@testing-library/react-native';
import type { ReactElement } from 'react';
import { StyleSheet, Text } from 'react-native';

import { ImmersiveHero } from '@/features/title/ImmersiveHero';
import { AppearanceProvider } from '@/ui/appearance/AppearanceProvider';
import { ThemeContext, themeNamed } from '@/ui/tokens/theme';

import { TitleHero } from './TitleHero';

/**
 * **The title hero follows the live theme** (§65 review C, L3k; new layout).
 *
 * The lower fade was a fixed Paper ramp, so in Dark a title page or a list (`app/lists/[id]`)
 * faded its artwork into cream above a Garnet page. It now fades into the page's own colour
 * and recolours in place when the appearance changes. With no artwork, Dark draws the deep
 * title fade (`#37151B`, S65 "Title fallback"); Light and the minimal layout keep their
 * sunken ground, and the minimal ramp is the same string it always was.
 */

let mockHoney = true;
jest.mock('@/ui/tokens/wine', () => {
  const actual = jest.requireActual('@/ui/tokens/wine');
  return Object.defineProperty({ ...actual }, 'HONEY', { get: () => mockHoney });
});

const BACKDROP = 'https://image.tmdb.org/t/p/w1280/b.jpg';
/** `#37151B`, pinned in `palettes.test.ts` (colour literals stay in the tokens). */
const DEEP_FADE = themeNamed('dark').role.titleFallback;

/** The Paper ramp every layout drew before this patch, verbatim. */
const PAPER_RAMP =
  'linear-gradient(to bottom, rgba(251, 248, 244, 0) 0%, rgba(251, 248, 244, 0) 66%, ' +
  'rgba(251, 248, 244, 0.08) 74%, rgba(251, 248, 244, 0.42) 84%, ' +
  'rgba(251, 248, 244, 0.86) 94%, rgba(251, 248, 244, 1) 100%)';

// Inject dormant tokens directly without depending on an appearance preference.
let palette = themeNamed('light');
const themed = (element: ReactElement) => (
  <ThemeContext.Provider value={palette}>{element}</ThemeContext.Provider>
);
const inTheme = (element: ReactElement) => render(themed(element));
type View = Awaited<ReturnType<typeof inTheme>>;

/** `#RRGGBB` as the `rgba(r, g, b, 1)` the palettes' fades write. */
const rgbaOf = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));
  return `rgba(${r}, ${g}, ${b}, 1)`;
};

type Node = { props: { style?: unknown; testID?: string } };
const flat = (node: Node) =>
  StyleSheet.flatten(node.props.style as never) as Record<string, unknown>;
/** Every host view, the root included (`queryAll` searches only below it). */
const all = (view: View) =>
  [view.root!, ...view.root!.queryAll((node) => typeof node.type === 'string')].map(flat);
/** The lower fade: every gradient but the top scrim's ink ramp (`inkAlpha`). */
const lowerFade = (view: View) =>
  all(view)
    .map((style) => style.experimental_backgroundImage)
    .filter((image): image is string => typeof image === 'string')
    .filter((image) => !image.includes('rgba(36, 35, 38,'));
const artwork = (view: View) =>
  view.root!.queryAll((node) => node.props.contentFit === 'cover')[0];

beforeEach(() => {
  mockHoney = true;
  palette = themeNamed('light');
});

describe.each(['light', 'dark'] as const)('%s', (scheme) => {
  beforeEach(() => {
    palette = themeNamed(scheme);
  });

  it('fades the artwork into the page’s own colour', async () => {
    const view = await inTheme(<TitleHero uri={BACKDROP} topInset={47} />);
    const [ramp] = lowerFade(view);
    expect(lowerFade(view)).toHaveLength(1);
    expect(ramp).toBe(
      'linear-gradient(to bottom, ' +
        [
          `${palette.fade(0)} 0%`,
          `${palette.fade(0)} 66%`,
          `${palette.fade(0.08)} 74%`,
          `${palette.fade(0.42)} 84%`,
          `${palette.fade(0.86)} 94%`,
          `${palette.fade(1)} 100%)`,
        ].join(', '),
    );
    // The fade's last stop is the page itself, so the art meets it without an edge.
    expect(palette.fade(1)).toBe(rgbaOf(palette.surface.base));
  });

  it('draws the title page’s fallback with no artwork: deep fade in Dark, sunken in Light', async () => {
    const ground = scheme === 'dark' ? DEEP_FADE : palette.surface.sunken;
    // The collapsed band (no artwork and no reserved frame).
    let view = await inTheme(<TitleHero uri={null} collapsedHeight={72} titleFallback />);
    expect(
      all(view).some((style) => style.backgroundColor === ground && style.height === 72),
    ).toBe(true);
    await view.unmount();
    // The reserved frame, before its artwork arrives.
    view = await inTheme(<TitleHero uri={null} reserveFrame titleFallback />);
    expect(flat(view.getByTestId('hero-frame'))).toEqual(
      expect.objectContaining({ backgroundColor: ground }),
    );
    await view.unmount();
    // With artwork the frame keeps its sunken ground under the image.
    view = await inTheme(<TitleHero uri={BACKDROP} reserveFrame titleFallback />);
    expect(flat(view.getByTestId('hero-frame')).backgroundColor).toBe(palette.surface.sunken);
    await view.unmount();
    // Without the title page's prop (the list and person pages) the ground is as before.
    view = await inTheme(<TitleHero uri={null} collapsedHeight={72} />);
    expect(
      all(view).some(
        (style) => style.backgroundColor === palette.surface.sunken && style.height === 72,
      ),
    ).toBe(true);
    await view.unmount();
    view = await inTheme(<TitleHero uri={null} reserveFrame hardEdge />);
    expect(flat(view.getByTestId('hero-frame')).backgroundColor).toBe(palette.surface.sunken);
  });

  it('draws the same fallback on the Cinematic treatment with no artwork', async () => {
    const ground = scheme === 'dark' ? DEEP_FADE : palette.surface.sunken;
    const hero = (uri: string | null) => (
      <ImmersiveHero
        artwork={{ treatment: uri ? 'backdrop' : 'poster', uri } as never}
        posterUri={null}
        title="Dune: Part Two"
        topInset={24}
        viewportHeight={760}
      >
        <Text>Module contents</Text>
      </ImmersiveHero>
    );
    let view = await inTheme(hero(null));
    expect(flat(view.getByTestId('immersive-art')).backgroundColor).toBe(ground);
    await view.unmount();
    view = await inTheme(hero(BACKDROP));
    expect(flat(view.getByTestId('immersive-art')).backgroundColor).toBe(
      palette.surface.sunken,
    );
  });
});

it('recolours an open hero when the appearance changes, without remounting it', async () => {
  const view = await inTheme(<TitleHero uri={BACKDROP} topInset={47} />);
  expect(lowerFade(view)[0]).toContain('rgba(251, 248, 244, 1) 100%');
  const image = artwork(view);
  expect(image).toBeTruthy();

  palette = themeNamed('dark');
  await view.rerender(themed(<TitleHero uri={BACKDROP} topInset={47} />));
  // Dark follows the page's own base. Wine belongs to the shelf.
  expect(lowerFade(view)[0]).toContain(`${themeNamed('dark').fade(1)} 100%`);
  expect(themeNamed('dark').fade(1)).toBe(rgbaOf(themeNamed('dark').surface.base));
  expect(lowerFade(view)[0]).not.toContain('251, 248, 244');
  // The same image element: the artwork is not reloaded to recolour its fade.
  expect(artwork(view)).toBe(image);

  palette = themeNamed('light');
  await view.rerender(themed(<TitleHero uri={BACKDROP} topInset={47} />));
  expect(lowerFade(view)[0]).toContain('rgba(251, 248, 244, 1) 100%');
});

it('keeps the minimal layout’s ramp and grounds exactly as they were', async () => {
  mockHoney = false;
  palette = themeNamed('paper');
  let view = await render(<AppearanceProvider><TitleHero uri={BACKDROP} topInset={47} /></AppearanceProvider>);
  expect(lowerFade(view)).toEqual([PAPER_RAMP]);
  await view.unmount();
  const paper = themeNamed('paper');
  view = await inTheme(<TitleHero uri={null} reserveFrame titleFallback />);
  expect(flat(view.getByTestId('hero-frame')).backgroundColor).toBe(paper.surface.sunken);
});
