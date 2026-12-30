import { fireEvent, render, within } from '@testing-library/react-native';
import { StyleSheet, type ViewStyle } from 'react-native';

import { theme } from '../tokens';
import { brand } from '../tokens/color';
import { contrastRatio } from '../tokens/contrast';
import { PALETTES } from '../tokens/palettes';
import { HONEY } from '../tokens/wine';
import { LIGHT_DISC, PosterGrid, type PosterTile } from './PosterWall';

/**
 * §68 D: For You's corner controls are lighter, 24pt translucent rounds where Preview 12 had
 * two solid 28pt squares, and their touch areas stay two separate, full 44pt boxes.
 */
const it68 = HONEY ? it : it.skip;
const hidden = { includeHiddenElements: true };
const flat = (node: { props: { style?: unknown } }) =>
  StyleSheet.flatten(node.props.style as ViewStyle) as ViewStyle;

/** `rgba(r, g, b, a)` over an opaque hex ground, as a hex. */
const over = (rgba: string, ground: string) => {
  const [r, g, b, a] = rgba.match(/[\d.]+/g)!.map(Number) as [number, number, number, number];
  const base = ground.replace('#', '');
  const channel = (value: number, at: number) =>
    Math.round(value * a + parseInt(base.slice(at, at + 2), 16) * (1 - a));
  return `#${[channel(r, 0), channel(g, 2), channel(b, 4)]
    .map((value) => value.toString(16).padStart(2, '0'))
    .join('')}`;
};

const tiles: PosterTile[] = [
  {
    id: 'olb',
    title: 'The Only Living Boy in New York',
    posterUri: null,
    score: null,
    saved: false,
  },
  { id: 'dune', title: 'Dune', posterUri: null, score: null, saved: true },
];

describe('For You corner controls', () => {
  it68('are light rounds with a glyph at 3:1 or more on white and near-black art', async () => {
    const view = await render(
      <PosterGrid
        tiles={tiles}
        onPressTile={jest.fn()}
        onToggleSave={jest.fn()}
        onDismissTile={jest.fn()}
      />,
    );
    const discs = [
      ...view.getAllByTestId('poster-save-glyph', hidden),
      ...view.getAllByTestId('poster-dismiss-glyph', hidden),
    ];
    expect(discs).toHaveLength(4);
    for (const disc of discs) {
      const style = flat(disc);
      expect(style.width).toBe(LIGHT_DISC);
      expect(style.borderRadius).toBe(LIGHT_DISC / 2);
      const fill = String(style.backgroundColor);
      // White art (the Light raised surface) and the darkest ink.
      for (const art of [PALETTES.light.surface.raised, brand.ink]) {
        expect(contrastRatio(brand.parchment, over(fill, art))).toBeGreaterThanOrEqual(3);
      }
    }
  });

  it('keeps two separate full 44pt targets that each do their own thing', async () => {
    const onToggleSave = jest.fn();
    const onDismissTile = jest.fn();
    const onPressTile = jest.fn();
    const view = await render(
      <PosterGrid
        tiles={tiles}
        onPressTile={onPressTile}
        onToggleSave={onToggleSave}
        onDismissTile={onDismissTile}
      />,
    );
    const save = view.getByLabelText('Save The Only Living Boy in New York to watchlist');
    const dismiss = view.getByLabelText('Not interested in The Only Living Boy in New York');
    for (const target of [save, dismiss]) {
      const style = flat(target);
      expect(style.width).toBe(theme.layout.minTapTarget);
      expect(style.height).toBe(theme.layout.minTapTarget);
    }
    await fireEvent.press(save);
    expect(onToggleSave).toHaveBeenCalledWith(tiles[0]);
    await fireEvent.press(dismiss);
    expect(onDismissTile).toHaveBeenCalledWith(tiles[0]);
    expect(onPressTile).not.toHaveBeenCalled();
    // The saved tile says so in its label.
    expect(view.getByLabelText('Remove Dune from watchlist')).toBeTruthy();
  });

  /**
   * **One pair, two targets** (P17): the bookmark's half at the foot of its box and the X's
   * at the head of the next, square where they meet, so the glyphs touch while the boxes
   * stay whole and separate.
   */
  it68('draws the bookmark and the X as one capsule across two whole boxes', async () => {
    const view = await render(
      <PosterGrid tiles={tiles} onPressTile={jest.fn()} onToggleSave={jest.fn()} onDismissTile={jest.fn()} />,
    );
    const save = view.getByLabelText('Save The Only Living Boy in New York to watchlist', hidden);
    const dismiss = view.getByLabelText('Not interested in The Only Living Boy in New York', hidden);
    expect(flat(save)).toMatchObject({ justifyContent: 'flex-end', paddingTop: 0, paddingBottom: 2 });
    expect(flat(dismiss)).toMatchObject({ justifyContent: 'flex-start', paddingTop: 2 });
    for (const box of [save, dismiss]) {
      expect(flat(box)).toMatchObject({ width: theme.layout.minTapTarget, height: theme.layout.minTapTarget });
      expect(box.props.hitSlop).toBeUndefined();
    }
    const upper = flat(within(save).getByTestId(/-glyph$/, hidden));
    const lower = flat(within(dismiss).getByTestId('poster-dismiss-glyph', hidden));
    expect(upper).toMatchObject({ borderRadius: LIGHT_DISC / 2 });
    expect(upper.borderBottomLeftRadius).toBeUndefined();
    expect(lower).toMatchObject({ borderRadius: LIGHT_DISC / 2 });
    expect(lower.borderTopRightRadius).toBeUndefined();
    expect(Number(upper.height) + Number(lower.height)).toBe(LIGHT_DISC * 2);
  });
});
