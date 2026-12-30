import { render } from '@testing-library/react-native';
import { Platform, StyleSheet, Text } from 'react-native';

import { theme } from '@/ui/tokens';
import { missingArtGround } from '@/ui/components/TitleHero';

import {
  ImmersiveHero,
  SHEET_CONTENT_INSET,
  SHEET_INSET,
  STUDY_ART_SHARE,
  STUDY_BODY_INSET,
  STUDY_FADE_SHARE,
  STUDY_POSTER_FOOT,
  bandHeight,
  moduleOverlap,
  studyFadeGradient,
  studyFadeHeight,
} from './ImmersiveHero';

/**
 * The minimal layout keeps the card that rises over the band; the new layout opens the art
 * and starts the page under it (§68, checkpoint 3 review, site v9 Title). Each case runs on
 * the layout it describes.
 */
const OPEN = process.env.EXPO_PUBLIC_BINGD_HONEY === '1';
const itCard = OPEN ? it.skip : it;
const itOpen = OPEN ? it : it.skip;

/**
 * **The Cinematic title page's head** (founder direction, title-page sprint, 2026-11-06):
 * the large sharp artwork, the Paper module overlapping its lower part, and nothing else —
 * no blurred extension, no filler height, no chevron. The page goes on from the module on
 * the same Paper.
 */

const BACKDROP = { treatment: 'backdrop', uri: 'https://image.tmdb.org/t/p/w1280/b.jpg' } as const;
const POSTER = { treatment: 'poster', uri: 'https://image.tmdb.org/t/p/w500/p.jpg' } as const;
const NONE = { treatment: 'poster', uri: null } as const;

const draw = (props: Partial<React.ComponentProps<typeof ImmersiveHero>> = {}) =>
  render(
    <ImmersiveHero
      artwork={BACKDROP as never}
      posterUri={null}
      title="Dune: Part Two"
      topInset={24}
      viewportHeight={760}
      {...props}
    >
      <Text>Module contents</Text>
    </ImmersiveHero>,
  );

const style = (node: { props: { style?: unknown } }) =>
  StyleSheet.flatten(node.props.style as never) as Record<string, unknown>;

describe('the head of the page', () => {
  it('is the sharp band and the module, and nothing to fill the rest of the screen', async () => {
    const view = await draw();

    expect(view.getByTestId('immersive-art')).toBeTruthy();
    expect(view.getByTestId('immersive-module')).toBeTruthy();
    // The blurred field, its cross-fade, the band's dark foot and the chevron are gone.
    for (const gone of [
      'immersive-extension',
      'immersive-extension-image',
      'immersive-crossfade-48',
      'immersive-band-fade',
      'immersive-field-seam',
      'immersive-more',
      'immersive-space-above',
      'immersive-space-below',
    ]) {
      expect(view.queryByTestId(gone)).toBeNull();
    }
    // As tall as its contents: no floor of a whole viewport.
    expect(style(view.getByTestId('immersive-hero')).minHeight).toBeUndefined();
  });

  it('draws the backdrop once, sharp', async () => {
    const view = await draw();
    type Node = { props?: Record<string, unknown>; children?: (Node | string)[] | null };
    const found: Record<string, unknown>[] = [];
    const walk = (node: Node | string | null) => {
      if (!node || typeof node === 'string') return;
      const source = node.props?.source as { uri?: string } | { uri?: string }[] | undefined;
      const uris = Array.isArray(source) ? source.map((s) => s.uri) : [source?.uri];
      if (uris.includes(BACKDROP.uri)) found.push(node.props!);
      for (const child of node.children ?? []) walk(child);
    };
    walk(view.toJSON() as Node);

    expect(found).toHaveLength(1);
    expect(found[0]!.blurRadius ?? 0).toBe(0);
  });

  itCard('rises the module over the band’s lower 22%, whatever the band’s height', async () => {
    const view = await draw();
    const band = style(view.getByTestId('immersive-art')).height as number;
    const row = style(view.getByTestId('immersive-module-row'));

    expect(row.marginTop).toBe(-moduleOverlap(band));
    for (const height of [250, 284, 324]) {
      const share = moduleOverlap(height) / height;
      expect(share).toBeGreaterThanOrEqual(0.2);
      expect(share).toBeLessThanOrEqual(0.25);
    }
  });

  itCard('keeps the module 12pt in from each edge, its content on the page’s one content line', async () => {
    const view = await draw();
    expect(style(view.getByTestId('immersive-module-row')).paddingHorizontal).toBe(SHEET_INSET);
    expect(SHEET_INSET).toBe(12);
    expect(SHEET_INSET + (style(view.getByTestId('immersive-module')).paddingHorizontal as number)).toBe(
      SHEET_CONTENT_INSET,
    );
  });

  /**
   * The title card (final title refinement, 2026-11-06): Paper, rounded all round and closed
   * by one hairline, with no shadow, so the full-width page under it reads as the page.
   */
  itCard('is a Paper card closed by one hairline, with no shadow', async () => {
    const module = style((await draw()).getByTestId('immersive-module'));

    expect(module.backgroundColor).toBe(theme.surface.base);
    expect(module.borderRadius).toBe(theme.radius.card);
    expect(module.borderColor).toBe(theme.border.hairline);
    expect(module.borderWidth).toBeGreaterThan(0);
    expect(module.borderWidth).toBeLessThanOrEqual(1);
    expect(module.elevation).toBeUndefined();
    expect(module.shadowOpacity).toBeUndefined();
  });

  it('reports where the module starts, for the top bar', async () => {
    const onModuleTop = jest.fn();
    const view = await draw({ onModuleTop });

    view.getByTestId('immersive-module-row').props.onLayout({
      nativeEvent: { layout: { y: 222.4, height: 300, x: 0, width: 360 } },
    });
    expect(onModuleTop).toHaveBeenCalledWith(222);
  });
});

describe('a title without a backdrop', () => {
  it('stands a sharp poster on its own soft ground, under the bar', async () => {
    const view = await draw({ artwork: POSTER as never, posterUri: POSTER.uri });
    expect(view.getByTestId('immersive-poster')).toBeTruthy();
    expect(view.queryByTestId('immersive-extension')).toBeNull();
  });

  it('falls back to Parchment and the initials frame with no artwork', async () => {
    const view = await draw({ artwork: NONE as never });
    expect(view.getByTestId('immersive-poster')).toBeTruthy();
    // The title page's no-art ground (§65 review C): the deep title fade in Dark, the
    // sunken ground on Paper and Light, as TitleHero's `titleFallback`.
    expect(style(view.getByTestId('immersive-art')).backgroundColor).toBe(
      missingArtGround(theme),
    );
  });
});

describe('the sharp band', () => {
  const barBand = 24 + 56;

  itCard('is 16:9 made a quarter taller on a short screen', () => {
    expect(bandHeight({ treatment: 'backdrop', width: 360, viewport: 560, barBand })).toBe(253);
  });

  itCard('grows toward 40% of a tall screen, but never past 1.4x the 16:9 frame', () => {
    expect(bandHeight({ treatment: 'backdrop', width: 360, viewport: 690, barBand })).toBe(276);
    expect(bandHeight({ treatment: 'backdrop', width: 360, viewport: 900, barBand })).toBe(284);
    expect(bandHeight({ treatment: 'backdrop', width: 412, viewport: 915, barBand })).toBe(324);
  });

  itCard('keeps room for the bar and some picture on a very wide, short screen', () => {
    expect(bandHeight({ treatment: 'backdrop', width: 320, viewport: 480, barBand })).toBe(
      barBand + 145,
    );
  });

  itCard('stands a poster under the bar, whatever the screen', () => {
    const poster = bandHeight({ treatment: 'poster', width: 360, viewport: 900, barBand });
    expect(poster).toBe(barBand + theme.poster.detail.height + 56);
  });
});

/**
 * **The open head** (§68, checkpoint 3 review, site v9 Title; new layout). The art runs edge
 * to edge from the top of the screen, 289 high at 390; its lower part fades into the live
 * page colour; the body starts under it on a 19pt line, with no card, border or radius.
 */
describe('the open head (new layout)', () => {
  const barBand = 24 + 56;

  itOpen('is 289 high at 390, scaled with the width, never shorter than the bar and a strip', () => {
    expect(STUDY_ART_SHARE).toBeCloseTo(289 / 390);
    expect(bandHeight({ treatment: 'backdrop', width: 390, viewport: 844, barBand })).toBe(289);
    expect(bandHeight({ treatment: 'backdrop', width: 320, viewport: 640, barBand })).toBe(237);
    expect(bandHeight({ treatment: 'backdrop', width: 430, viewport: 932, barBand })).toBe(319);
    // A very short bar band and narrow screen still leave picture under the bar.
    expect(bandHeight({ treatment: 'backdrop', width: 240, viewport: 480, barBand: 120 })).toBe(
      240,
    );
    // A poster stands under the bar, with a short foot for the fade rather than an overlap.
    expect(bandHeight({ treatment: 'poster', width: 390, viewport: 844, barBand })).toBe(
      barBand + theme.poster.detail.height + STUDY_POSTER_FOOT,
    );
  });

  itOpen('places the title within the bottom of the fade on a 19pt line', async () => {
    const view = await draw();
    const row = style(view.getByTestId('immersive-module-row'));
    expect(row.marginTop).toBeLessThan(0);
    expect(row.marginTop).toBeGreaterThanOrEqual(-42);
    expect(row.paddingHorizontal).toBe(STUDY_BODY_INSET);
    expect(STUDY_BODY_INSET).toBe(19);
    const module = style(view.getByTestId('immersive-module'));
    expect(module.backgroundColor).toBeUndefined();
    expect(module.borderWidth).toBeUndefined();
    expect(module.borderRadius).toBeUndefined();
    expect(module.paddingHorizontal).toBeUndefined();
  });

  (OPEN ? it : it.skip).each([BACKDROP, POSTER])(
    'fades $treatment into Light’s page with no wash, under the top scrim (P17)',
    async (artwork) => {
      const view = await draw({
        artwork,
        topInset: 47,
        hardEdge: true,
        wash: <Text testID="wash-probe">wash</Text>,
      });
      // The owner's Light title dissolves into Cream as Dark's does: the fade is drawn,
      // the accent wash is not.
      const band = style(view.getByTestId('immersive-art')).height as number;
      expect(style(view.getByTestId('immersive-fade')).height).toBe(
        studyFadeHeight(artwork.treatment, band),
      );
      expect(view.queryByTestId('wash-probe')).toBeNull();
      const gradients = view.getByTestId('immersive-art').queryAll((node) =>
        Boolean(node.props.style && style(node).experimental_backgroundImage),
      );
      expect(gradients).toHaveLength(2);
      const scrim = gradients.find((node) => style(node).top === 0)!;
      expect(style(scrim)).toMatchObject({
        height: 47 + (Platform.OS === 'android' ? 56 : 44),
        experimental_backgroundImage: expect.stringContaining('rgba(36, 35, 38, 0.38)'),
      });
      expect(scrim.props.pointerEvents).toBe('none');
    },
  );

  itOpen('fades the art’s lower 36% into the live page colour, eased, over the wash', async () => {
    const view = await draw({ wash: <Text testID="wash-probe">wash</Text> });
    const band = style(view.getByTestId('immersive-art')).height as number;
    const fade = style(view.getByTestId('immersive-fade'));
    expect(fade.height).toBe(Math.round(band * STUDY_FADE_SHARE));
    expect(fade).toMatchObject({ position: 'absolute', bottom: 0, left: 0, right: 0 });
    expect(fade.experimental_backgroundImage).toBe(studyFadeGradient(theme.fade));
    const gradient = String(fade.experimental_backgroundImage);
    // From clear to the page itself: never black, never a fixed Paper on Wine.
    expect(STUDY_FADE_SHARE).toBe(0.36);
    expect(gradient).toContain(`${theme.fade(0)} 0%`);
    expect(gradient).toContain(`${theme.fade(0.93)} 80%`);
    expect(gradient).toContain(`${theme.fade(1)} 100%`);
    expect(gradient).not.toMatch(/rgba\(0, 0, 0/);
    // The accent's wash sits under the fade, so the art's edge lands on the page colour.
    const json = JSON.stringify(view.toJSON());
    expect(json.indexOf('"wash-probe"')).toBeGreaterThan(-1);
    expect(json.indexOf('"wash-probe"')).toBeLessThan(json.indexOf('"immersive-fade"'));
  });

  itOpen('fades a poster-only title across its foot, clear of the poster', async () => {
    const view = await draw({ artwork: POSTER as never, posterUri: POSTER.uri });
    expect(style(view.getByTestId('immersive-fade')).height).toBe(STUDY_POSTER_FOOT);
    expect(view.getByTestId('immersive-poster')).toBeTruthy();
  });

  itOpen('keeps the no-art ground, and still fades it into the page', async () => {
    const view = await draw({ artwork: NONE as never });
    expect(style(view.getByTestId('immersive-art')).backgroundColor).toBe(missingArtGround(theme));
    expect(view.getByTestId('immersive-fade')).toBeTruthy();
  });

  itCard('draws no fade on the minimal layout, where the card meets the band', async () => {
    const view = await draw();
    expect(view.queryByTestId('immersive-fade')).toBeNull();
  });
});
