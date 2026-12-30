import { editorial } from '@/ui/tokens/color';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { fontFamily, theme, typography } from '../tokens';
import { BucketChoices } from './BucketChip';

const HONEY_BUCKET = process.env.EXPO_PUBLIC_BINGD_HONEY === '1';

/**
 * The control that asks "How was it?", pinned.
 *
 * It is one component because it used to be two. `LogSheet` kept the row in its own
 * stylesheet; the onboarding sheet mapped the three chips into a container that had a
 * gap and no direction, and a chip written with `flex: 1` for a row resolves to zero
 * height in a column of automatic height. The founder's screenshot is what that looks
 * like: circles collapsed onto one another, labels floating over the circle below.
 *
 * So these assertions are about layout, which is unusual in this suite and deliberate.
 * A test that only counts three buttons passes on the broken build.
 */

/** A style prop, flattened, whichever form the component passed it in. */
const flatten = (style: unknown) =>
  (Array.isArray(style) ? Object.assign({}, ...style) : (style ?? {})) as Record<string, unknown>;

const row = () => flatten(screen.getByTestId('choices').props.style);
const chips = () => screen.getAllByRole('radio');

const draw = (props: Partial<React.ComponentProps<typeof BucketChoices>> = {}) =>
  render(<BucketChoices selected={null} onSelect={() => {}} testID="choices" {...props} />);

describe('the three choices', () => {
  it('offers exactly the three buckets, in the words the product uses', async () => {
    await draw();

    // Curly apostrophe: the label comes from `BUCKET_LABEL`, and a straight one here
    // would be a second spelling of the same sentence.
    expect(chips().map((chip) => chip.props.accessibilityLabel)).toEqual([
      'I liked it',
      'It was fine',
      'I didn’t like it',
    ]);
  });

  it('lays them out as a row rather than a stack', async () => {
    // The regression itself. A column here is the founder's screenshot.
    await draw();

    expect(row().flexDirection).toBe('row');
  });

  it('gives each choice an equal column, so a circle sits over its own label', async () => {
    await draw();

    for (const chip of chips()) {
      const style = flatten(chip.props.style);
      expect(style.flex).toBe(1);
      expect(style.alignItems).toBe('center');
      // Nothing is positioned out of flow. An absolute chip is the other way a row
      // becomes a pile.
      expect(style.position).toBeUndefined();
    }
  });

  it('keeps every choice on a tappable target', async () => {
    await draw();

    for (const chip of chips()) {
      // The new layout's tiles are taller than a tap target; the circles' row is exactly one.
      expect(flatten(chip.props.style).minHeight).toBe(HONEY_BUCKET ? 76 : 44);
    }
  });

  it('leaves a usable column at the narrowest width the app supports', async () => {
    // Arithmetic, not geometry: this library has no layout engine, so what is pinned
    // here is the input to the layout rather than its output. 320pt less the two
    // gutters the host sheet adds, less two gaps, over three columns.
    const column = (320 - theme.layout.gutter * 2 - theme.space[3] * 2) / 3;

    // Wide enough for the 44pt circle with room either side. If a future token change
    // takes it below that, the circles start touching before anybody opens a simulator.
    expect(column).toBeGreaterThanOrEqual(theme.layout.minTapTarget + theme.space[3]);
  });

  it('lets a long label wrap rather than clipping or breaking the row', async () => {
    await draw();

    // 88pt is not enough for "I didn't like it" on one line at any text size, so
    // wrapping is the intended answer rather than a failure. Two things have to hold
    // for it: the row must not wrap its own columns onto a second line, and the label
    // must not clamp itself to one.
    expect(row().flexWrap).toBeUndefined();
    for (const chip of chips()) {
      expect(chip.props.children[1].props.numberOfLines).toBeUndefined();
    }
  });

  it('announces itself as one group of radios', async () => {
    await draw();

    expect(screen.getByTestId('choices').props.accessibilityRole).toBe('radiogroup');
    expect(chips()).toHaveLength(3);
  });

  it('marks the chosen one, and only that one', async () => {
    await draw({ selected: 'fine' });

    expect(chips().map((chip) => chip.props.accessibilityState.selected)).toEqual([
      false,
      true,
      false,
    ]);
  });

  it('marks nothing when nothing is chosen', async () => {
    await draw();

    expect(chips().map((chip) => chip.props.accessibilityState.selected)).toEqual([
      false,
      false,
      false,
    ]);
  });

  it('reports the id the writers store, not the words on screen', async () => {
    const onSelect = jest.fn();
    await draw({ onSelect });

    await fireEvent.press(screen.getByLabelText('I liked it'));
    await fireEvent.press(screen.getByLabelText('It was fine'));
    await fireEvent.press(screen.getByLabelText('I didn’t like it'));

    // `notForMe` is the chip's camelCase; the write maps it to the stored
    // `not_for_me`. Both halves of that are asserted where each happens.
    expect(onSelect.mock.calls.map(([bucket]) => bucket)).toEqual(['loved', 'fine', 'notForMe']);
  });
});

/**
 * The restrained polish of post-QA sprint 2 (2026-11-05): the colours carry their meaning
 * before anything is chosen, and the labels read as the sheet's decision. Layout, order,
 * the radio semantics and the 44pt circles are exactly as pinned above.
 */
/**
 * **The owner's tiles** (BI3, new layout): three equal rounded tiles with the words inside,
 * tinted in the rating's own colour; chosen fills with the fill's ink.
 */
(HONEY_BUCKET ? describe : describe.skip)('the three choices, as tiles (new layout)', () => {
  const deep = (style: unknown) => StyleSheet.flatten(style as never) as Record<string, unknown>;
  const tile = (id: string) => deep(screen.getByTestId(`bucket-tile-${id}`).props.style);

  it('gives every unselected answer the same weight and highlights the choice', async () => {
    await draw({ selected: 'fine' });
    expect(new Set(['loved','fine','notForMe'].map(id=>tile(id).backgroundColor)).size).toBe(3);
    expect(tile('fine').borderColor).toBe(theme.text.primary);
    expect(deep(screen.getByTestId('bucket-label-fine').props.style).color).toBe(editorial.fineInk);
    expect(screen.queryByTestId('bucket-circle-fine')).toBeNull();
  });

  it('draws equal rounded tiles with centred words in the headline face, inside the tile', async () => {
    await draw();
    for (const id of ['loved', 'fine', 'notForMe'] as const) {
      const style = tile(id);
      expect(style).toMatchObject({ flex: 1, borderRadius: theme.radius.card, alignItems: 'center' });
      const label = screen.getByTestId(`bucket-label-${id}`);
      expect(deep(label.props.style)).toMatchObject({
        textAlign: 'center',
        fontFamily: typography.headline.fontFamily,
      });
      expect(label.props.numberOfLines).toBe(1);
    }
    expect(row()).toMatchObject({ flexDirection: 'row', gap: theme.space[3] });
  });
});

(HONEY_BUCKET ? describe.skip : describe)('the three choices, polished', () => {
  const circle = (id: string) => flatten(screen.getByTestId(`bucket-circle-${id}`).props.style);

  it('washes each unchosen circle in its own colour, and fills the chosen one', async () => {
    await draw({ selected: 'fine' });

    expect(circle('loved').backgroundColor).toBe(`${theme.bucket.loved}1F`);
    expect(circle('notForMe').backgroundColor).toBe(`${theme.bucket.notForMe}1F`);
    expect(circle('fine').backgroundColor).toBe(theme.bucket.fine);
    for (const id of ['loved', 'fine', 'notForMe'] as const) {
      expect(circle(id).borderColor).toBe(
        // Cream rings Loved only on a dark page (§65.3); the light Honey default keeps Maroon.
        HONEY_BUCKET && theme.scheme === 'dark' && id === 'loved' ? theme.text.primary : theme.bucket[id],
      );
      expect(circle(id).width).toBeGreaterThanOrEqual(44);
    }
  });

  it('sets the labels in Inter Regular, beneath their circles', async () => {
    await draw();
    for (const id of ['loved', 'fine', 'notForMe']) {
      const label = flatten(screen.getByTestId(`bucket-label-${id}`).props.style);
      expect(label.fontFamily).toBe(fontFamily.sans);
      expect(label.textAlign).toBe('center');
    }
  });

  it('keeps the circles at 44pt and the row at three equal columns', async () => {
    await draw();
    for (const id of ['loved', 'fine', 'notForMe'] as const) {
      expect(circle(id).width).toBe(44);
      expect(circle(id).height).toBe(44);
    }
    const choices = flatten(screen.getByTestId('choices').props.style);
    expect(choices.flexDirection).toBe('row');
  });
});
