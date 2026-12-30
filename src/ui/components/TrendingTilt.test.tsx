import { fireEvent, render, within } from '@testing-library/react-native';
import { StyleSheet, type ViewStyle } from 'react-native';

import {
  PosterShelf,
  TILT_ROOM,
  TILT_STAGGER,
  TILT_TILE_WIDTH,
  trendingTilt,
  type PosterTile,
} from './PosterWall';

/**
 * §68 A3 (site v9): Trending alone turns its posters, −3°, +2.5°, −2.5°, +3° with a 4-unit
 * stagger either way, and
 * turns only the art: the press target keeps its square box, so an edge tap opens the poster
 * under the finger. Every other shelf stays straight.
 */
const tiles: PosterTile[] = ['Marty Supreme', 'Hamilton', 'Fargo', 'Dune', 'Sinners'].map(
  (title, index) => ({ id: `t${index}`, title, posterUri: null, score: null }),
);

const flat = (node: { props: { style?: unknown } }) =>
  StyleSheet.flatten(node.props.style as ViewStyle) as ViewStyle;

describe('Trending tilt', () => {
  it('turns −3°, +2.5°, −2.5°, +3° in turn, 4 up then 4 down (site v9)', () => {
    const turns = [0, 1, 2, 3, 4, 5].map(trendingTilt);
    expect(turns.map((turn) => turn.degrees)).toEqual([-3, 2.5, -2.5, 3, -3, 2.5]);
    expect(turns.map((turn) => turn.stagger)).toEqual([-4, 4, -4, 4, -4, 4]);
    expect(TILT_STAGGER).toBe(4);
    // The room above holds a raised poster's turned corner: the stagger plus half the
    // height a 3° turn adds to a 88 × 132 tile.
    const turned = 88 * Math.sin((3 * Math.PI) / 180) + 132 * Math.cos((3 * Math.PI) / 180);
    expect(TILT_ROOM).toBeGreaterThanOrEqual(TILT_STAGGER + (turned - 132) / 2);
  });

  it('draws 88 × 132 tiles one tile apart, at every width', async () => {
    const view = await render(
      <PosterShelf
        title="Trending now"
        showTitle={false}
        tilted
        tiles={tiles}
        onPressTile={jest.fn()}
      />,
    );
    const row = view.getByTestId('poster-shelf-tilted');
    expect(StyleSheet.flatten(row.props.contentContainerStyle ?? row.props.style)).toEqual(
      expect.objectContaining({ gap: 0 }),
    );
    for (const button of within(row).getAllByRole('button')) {
      expect(flat(button).width).toBe(TILT_TILE_WIDTH);
    }
    expect(TILT_TILE_WIDTH).toBe(88);
  });

  it('turns the art inside a square press target, and each tap opens its own title', async () => {
    const onPress = jest.fn();
    const view = await render(
      <PosterShelf
        title="Trending now"
        showTitle={false}
        tilted
        tiles={tiles}
        onPressTile={onPress}
      />,
    );
    const row = view.getByTestId('poster-shelf-tilted');
    const arts = within(row).getAllByTestId('poster-tilted-art');
    expect(arts).toHaveLength(tiles.length);
    expect(flat(arts[0]!).transform).toEqual([
      { translateY: -TILT_STAGGER },
      { rotate: '-3deg' },
    ]);
    expect(flat(arts[1]!).transform).toEqual([
      { translateY: TILT_STAGGER },
      { rotate: '2.5deg' },
    ]);
    // The buttons carry no transform: the touch area is the poster's straight box.
    const buttons = within(row).getAllByRole('button');
    for (const button of buttons) {
      expect(flat(button).transform).toBeUndefined();
    }
    await fireEvent.press(view.getByRole('button', { name: /Hamilton/ }));
    expect(onPress).toHaveBeenCalledWith(tiles[1]);
    await fireEvent.press(view.getByRole('button', { name: /Sinners/ }));
    expect(onPress).toHaveBeenLastCalledWith(tiles[4]);
    // Pressing by name bypasses hit testing. A rotated corner accepting pointers
    // can intercept a hit two units inside the adjacent upright button.
    for (const art of arts) {
      expect(art.props.pointerEvents).toBe('none');
    }
  });

  it('keeps every other shelf straight', async () => {
    const view = await render(
      <PosterShelf title="Popular" showTitle={false} tiles={tiles} onPressTile={jest.fn()} />,
    );
    expect(view.queryByTestId('poster-shelf-tilted')).toBeNull();
    expect(view.queryAllByTestId('poster-tilted-art')).toHaveLength(0);
  });
});
