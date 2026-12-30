import { fireEvent } from '@testing-library/react-native';
import { StyleSheet, type TextStyle, type ViewStyle } from 'react-native';

import { renderWithProviders } from '@/test-utils/render';
import { contrastRatio, parseHex } from '@/ui/tokens/contrast';

import {
  LEAD_ASPECT,
  LEAD_DISC,
  LEAD_DISC_INK,
  LEAD_DISC_INSET,
  LEAD_DISC_INK_PRESSED,
  LEAD_GLYPH,
  LEAD_SAVED_GLYPH,
  LeadTitle,
} from './LeadTitle';

/**
 * **Recommended's lead as one 16:9 still** (§16, checkpoint 3 review; the lead is drawn in the
 * new layout only).
 *
 * Site v9 For You: one still across the page (358 × 201 at 390, 12pt corners), then the real
 * reason (Figtree 13/18), the title (Playfair 19/23) and its year and genres. With no still,
 * or one that fails, the poster whole and centred; with no poster, the designed no-art
 * poster. The bookmark and the X are two 44pt boxes on the still's top-right corner, legible
 * on white or black art, pressed included. At 320 with 1.6x text nothing is cut.
 */

let mockWindow = { width: 390, height: 844, scale: 3, fontScale: 1 };
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => mockWindow,
}));

const tile = (title = 'Everything Everywhere All at Once', saved = false) => ({
  id: 'm1',
  title,
  year: 2022,
  posterUri: 'https://image.tmdb.org/t/p/w342/eeaao.jpg',
  saved,
});

const STILL = 'https://image.tmdb.org/t/p/w1280/eeaao-still.jpg';
const POSTER = 'https://image.tmdb.org/t/p/w500/eeaao.jpg';

const draw = (props: Partial<Parameters<typeof LeadTitle>[0]> = {}) =>
  renderWithProviders(
    <LeadTitle
      tile={tile()}
      reason="Because you ranked Dune: Part Two"
      backdropUri={STILL}
      posterUri={POSTER}
      genres={['Science Fiction', 'Comedy', 'Action']}
      onPress={() => {}}
      onToggleSave={() => {}}
      onDismiss={() => {}}
      {...props}
    />,
  );

const flat = (node: { props: { style?: unknown } }) =>
  StyleSheet.flatten(node.props.style as never) as ViewStyle & TextStyle;
const uriOf = (node: { props: { source?: unknown } }) => {
  const source = node.props.source as { uri?: string } | { uri?: string }[];
  return Array.isArray(source) ? source[0]?.uri : source?.uri;
};

beforeEach(() => {
  mockWindow = { width: 390, height: 844, scale: 3, fontScale: 1 };
});

describe('the still', () => {
  it('is one 16:9 still with 12pt corners across the page, with no poster beside it', async () => {
    const view = await draw();
    const still = flat(view.getByTestId('for-you-lead-still'));
    expect(still).toMatchObject({
      width: '100%',
      aspectRatio: 16 / 9,
      borderRadius: 12,
      overflow: 'hidden',
    });
    expect(LEAD_ASPECT).toBe(16 / 9);
    // 16pt gutters: 358 wide at 390, so 201 high.
    expect(flat(view.getByTestId('for-you-lead')).marginHorizontal).toBe(16);
    expect(Math.round(358 / LEAD_ASPECT)).toBe(201);
    expect(uriOf(view.getByTestId('for-you-lead-backdrop'))).toBe(STILL);
    expect(view.getByTestId('for-you-lead-backdrop').props.contentFit).toBe('cover');
    expect(view.queryByTestId('for-you-lead-poster')).toBeNull();
  });

  it('holds the poster whole and centred when there is no still (a catalogue title, an old cache)', async () => {
    const view = await draw({ backdropUri: null });
    expect(view.queryByTestId('for-you-lead-backdrop')).toBeNull();
    const frame = flat(view.getByTestId('for-you-lead-poster'));
    expect(frame).toMatchObject({ height: '100%', aspectRatio: 2 / 3 });
    const still = flat(view.getByTestId('for-you-lead-still'));
    expect(still).toMatchObject({ alignItems: 'center', justifyContent: 'center' });
    const poster = view.getByTestId('for-you-lead-poster-image');
    expect(uriOf(poster)).toBe(POSTER);
    // Uncropped.
    expect(poster.props.contentFit).toBe('contain');
  });

  it('falls back to the centred poster when the still fails, and to the no-art poster after it', async () => {
    const view = await draw();
    await fireEvent(view.getByTestId('for-you-lead-backdrop'), 'error', {
      nativeEvent: { error: 'failed' },
    });
    expect(view.queryByTestId('for-you-lead-backdrop')).toBeNull();
    const poster = view.getByTestId('for-you-lead-poster-image');
    expect(uriOf(poster)).toBe(POSTER);
    await fireEvent(poster, 'error', { nativeEvent: { error: 'failed' } });
    expect(view.queryByTestId('for-you-lead-poster-image')).toBeNull();
    // The app's designed no-art poster: the title's initials, never an empty box.
    expect(view.getByText('EE')).toBeTruthy();
  });

  it('draws the no-art poster when the title has neither image', async () => {
    const view = await draw({
      backdropUri: null,
      posterUri: null,
      tile: { ...tile(), posterUri: null },
    });
    expect(view.queryByTestId('for-you-lead-poster-image')).toBeNull();
    expect(view.getByText('EE')).toBeTruthy();
  });

  it('tries a new title’s still afresh rather than inheriting the last failure', async () => {
    const view = await draw();
    await fireEvent(view.getByTestId('for-you-lead-backdrop'), 'error', {
      nativeEvent: { error: 'failed' },
    });
    const next = 'https://image.tmdb.org/t/p/w1280/next-still.jpg';
    await view.rerender(
      <LeadTitle
        tile={{ ...tile('Past Lives'), id: 'm2' }}
        backdropUri={next}
        posterUri={POSTER}
        onPress={() => {}}
        onToggleSave={() => {}}
        onDismiss={() => {}}
      />,
    );
    expect(uriOf(view.getByTestId('for-you-lead-backdrop'))).toBe(next);
  });
});

describe('the words under the still', () => {
  it('reads reason, title and year · two genres, in the study’s type', async () => {
    const view = await draw();
    const reason = view.getByTestId('for-you-lead-reason');
    expect(reason.props.children).toBe('Because you ranked Dune: Part Two');
    expect(flat(reason)).toMatchObject({ fontSize: 13, lineHeight: 18 });
    const title = flat(view.getByTestId('for-you-lead-title'));
    expect(title.fontSize).toBe(19);
    expect(title.lineHeight).toBe(23);
    // Playfair where the lead is drawn (the new layout bundles it); the component itself
    // only follows the serif token.
    if (process.env.EXPO_PUBLIC_BINGD_HONEY === '1') {
      expect(String(title.fontFamily)).toMatch(/Playfair/);
    }
    expect(view.getByTestId('for-you-lead-facts').props.children).toBe(
      '2022 · Science Fiction · Comedy',
    );
    // Nothing invented: no reason, no genres, no year → none of those lines.
    await view.unmount();
    const bare = await draw({ reason: null, genres: [], tile: { ...tile(), year: null } });
    expect(bare.queryByTestId('for-you-lead-reason')).toBeNull();
    expect(bare.queryByTestId('for-you-lead-facts')).toBeNull();
    expect(bare.queryByText('Top pick for you')).toBeNull();
  });

  it('says the title, year and reason as one button that opens the title', async () => {
    const onPress = jest.fn();
    const view = await draw({ onPress });
    const body = view.getByLabelText(
      'Everything Everywhere All at Once, 2022. Because you ranked Dune: Part Two',
    );
    await fireEvent.press(body);
    expect(onPress).toHaveBeenCalledWith(expect.objectContaining({ id: 'm1' }));
  });
});

describe('the corner controls', () => {
  /** The disc composited over art, then the glyph's contrast on it. */
  const glyphOn = (glyph: string, discInk: number, art: [number, number, number]) => {
    const ink = [36, 35, 38];
    const disc = art.map((channel, index) => ink[index]! * discInk + channel * (1 - discInk));
    const hex = `#${disc.map((c) => Math.round(c).toString(16).padStart(2, '0')).join('')}`;
    return contrastRatio(glyph, hex);
  };

  it('are two 44pt boxes in the still’s top-right corner, outside the press that opens the title', async () => {
    const onToggleSave = jest.fn();
    const onDismiss = jest.fn();
    const onPress = jest.fn();
    const view = await draw({ onToggleSave, onDismiss, onPress });
    const corner = flat(view.getByTestId('for-you-lead-actions'));
    // P17, one pair: the upper box starts 4pt down and its half sits on the seam (8pt of
    // spare height above it), so the capsule's top is 12pt from the corner, as is its right
    // edge (the half centred across its 8pt-in box, site v9).
    expect(corner).toMatchObject({ position: 'absolute', top: 4, right: 8 });
    expect(LEAD_DISC_INSET).toBe(12);
    const upper = flat(view.getByTestId('for-you-lead-save-disc'));
    const lower = flat(view.getByTestId('for-you-lead-dismiss-disc'));
    for (const half of [upper, lower]) {
      expect(half).toMatchObject({ width: LEAD_DISC, height: LEAD_DISC, borderRadius: 9 });
    }
    expect(LEAD_DISC).toBe(36);
    // Separate rounded squares with two independent hit areas.
    expect(upper).toMatchObject({ borderRadius: 9 });
    expect(upper.borderBottomLeftRadius).toBeUndefined();
    expect(lower).toMatchObject({ borderRadius: 9 });
    expect(lower.borderTopRightRadius).toBeUndefined();
    expect(flat(view.getByTestId('for-you-lead-save')).justifyContent).toBe('flex-end');
    expect(flat(view.getByTestId('for-you-lead-dismiss')).justifyContent).toBe('flex-start');
    // Two whole boxes still, stacked edge to edge: independent targets that never overlap.
    for (const id of ['for-you-lead-save', 'for-you-lead-dismiss']) {
      expect(flat(view.getByTestId(id))).toMatchObject({ width: 44, height: 44 });
      expect(view.getByTestId(id).props.hitSlop).toBeUndefined();
    }
    await fireEvent.press(
      view.getByLabelText('Save Everything Everywhere All at Once to watchlist'),
    );
    await fireEvent.press(
      view.getByLabelText('Not interested in Everything Everywhere All at Once'),
    );
    expect(onToggleSave).toHaveBeenCalledTimes(1);
    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(onPress).not.toHaveBeenCalled();
  });

  it('read on white or black art, saved or not, pressed or not', async () => {
    for (const art of [
      [255, 255, 255],
      [0, 0, 0],
    ] as [number, number, number][]) {
      for (const ink of [LEAD_DISC_INK, LEAD_DISC_INK_PRESSED]) {
        expect(glyphOn(LEAD_GLYPH, ink, art)).toBeGreaterThanOrEqual(4.5);
        expect(glyphOn(LEAD_SAVED_GLYPH, ink, art)).toBeGreaterThanOrEqual(3);
      }
    }
    // Pressed is darker, never fainter.
    expect(LEAD_DISC_INK_PRESSED).toBeGreaterThan(LEAD_DISC_INK);
    const view = await draw({ tile: tile(undefined, true) });
    const save = view.getByTestId('for-you-lead-save');
    expect(save.props.accessibilityState).toEqual(expect.objectContaining({ selected: true }));
    expect(
      view.getByLabelText('Remove Everything Everywhere All at Once from watchlist'),
    ).toBeTruthy();
    expect(parseHex(LEAD_SAVED_GLYPH)).toEqual({ r: 0xf5, g: 0xcd, b: 0x90 });
  });

  it('holds Save, drawn and dimmed, while the watchlist is unknown or a write is settling', async () => {
    const onToggleSave = jest.fn();
    const view = await draw({ onToggleSave, saveUnavailable: true });
    const save = view.getByTestId('for-you-lead-save');
    expect(save.props.accessibilityState).toEqual(expect.objectContaining({ disabled: true }));
    await fireEvent.press(save);
    expect(onToggleSave).not.toHaveBeenCalled();
    expect(flat(view.getByTestId('for-you-lead-save-disc')).opacity).toBe(0.5);
  });
});

describe('large text', () => {
  it('cuts nothing at 320 × 1.6: a long reason and a long title wrap, the controls stay 44pt', async () => {
    mockWindow = { width: 320, height: 640, scale: 2, fontScale: 1.6 };
    const reason =
      'Because you ranked Dune: Part Two, Arrival and Blade Runner 2049 among your favourites this year';
    const view = await draw({ reason });
    for (const id of ['for-you-lead-reason', 'for-you-lead-title', 'for-you-lead-facts']) {
      expect(view.getByTestId(id).props.numberOfLines).toBeUndefined();
      expect(view.getByTestId(id).props.adjustsFontSizeToFit).toBeUndefined();
    }
    expect(view.getByTestId('for-you-lead-reason').props.children).toBe(reason);
    for (const id of ['for-you-lead-save', 'for-you-lead-dismiss']) {
      expect(flat(view.getByTestId(id))).toMatchObject({ width: 44, height: 44 });
    }
  });
});

/**
 * **One gap before the first list row** (P17-4): the row's own 12pt above its poster, with
 * none added under the lead's rule; over the grid the lead keeps its 12.
 */
describe('the gap under the lead', () => {
  it('is the first row’s own 12pt over a list, and the lead’s 12 over the grid', async () => {
    const overGrid = await draw({});
    expect(flat(overGrid.getByTestId('for-you-lead')).marginBottom).toBe(12);
    await overGrid.unmount();
    const overList = await draw({ beforeList: true });
    const lead = flat(overList.getByTestId('for-you-lead'));
    expect(lead.marginBottom).toBe(0);
    // The rule's own air above it is unchanged.
    expect(lead.paddingBottom).toBe(12);
  });
});
