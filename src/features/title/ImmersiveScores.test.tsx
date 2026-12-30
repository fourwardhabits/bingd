import { fireEvent, within } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { renderWithProviders as render } from '@/test-utils/render';
import { brand, theme } from '@/ui/tokens';

import {
  ImmersiveScores,
  OPEN_OTHER_SCORE,
  dashLift,
  OPEN_OWN_SCORE,
  OPEN_SCORE_MAX_SCALE,
  openScoreSizes,
  openScoresFit,
} from './ImmersiveScores';
import { TitleActions } from './TitleActions';
import { TitleReviews } from './TitleReviews';

/** Honey (B1225) fills Rank with its honey action colour, #F5CD90; Paper keeps Maroon. */
const HONEY_SCORES = process.env.EXPO_PUBLIC_BINGD_HONEY === '1';
/** The circles are the minimal layout's; the new layout draws the open row (§68 D3). */
const itCircle = HONEY_SCORES ? it.skip : it;
const itOpen = HONEY_SCORES ? it : it.skip;

/**
 * The immersive title page's own pieces (Immersive Scroll experiment, 2026-11-04): the
 * compact score strip, the action cluster on artwork, and the reviews preview.
 */
describe('the immersive score strip', () => {
  /** Every string under a node, in tree order — nested Text included. */
  const textOf = (node: unknown): string => {
    if (node == null) return '';
    if (typeof node === 'string') return node;
    if (typeof node === 'number') return String(node);
    if (Array.isArray(node)) return node.map(textOf).join('');
    const element = node as { children?: unknown; props?: { children?: unknown } };
    return textOf(element.props?.children ?? element.children ?? []);
  };

  it('draws compact labels with the real rating counts, and real values', async () => {
    const view = await render(
      <ImmersiveScores
        you={{ score: 9.2 }}
        bingd={{ score: 8.7, ratingCount: 4 }}
        following={{ score: 7.9, ratingCount: 3 }}
      />,
    );

    const strip = within(view.getByTestId('immersive-scores'));
    expect(textOf(view.getByTestId('immersive-score-you-label').props.children)).toBe('Your score');
    expect(textOf(view.getByTestId('immersive-score-bingd-label').props.children)).toBe('bingd (4)');
    expect(textOf(view.getByTestId('immersive-score-following-label').props.children)).toBe(
      'Following (3)',
    );
    expect(strip.getByText('8.7')).toBeTruthy();
    expect(strip.getByText('7.9')).toBeTruthy();
    // The reader's own score is the one filled badge.
    expect(strip.getByLabelText('9.2 out of 10')).toBeTruthy();
    // No second line of explanation in the row any more.
    expect(strip.queryByText(/ratings$/)).toBeNull();
    // The count is a rating count, and is said as one.
    expect(view.getByLabelText('bingd score. 8.7 out of 10. 4 ratings')).toBeTruthy();
    expect(view.getByLabelText('People you follow. 7.9 out of 10. 3 ratings')).toBeTruthy();
  });

  /**
   * **Founder spec §8 (2026-11-13)**: yours filled Maroon with Parchment numerals; bingd and
   * Following outlined Maroon with Maroon numerals; nothing drawn as a circle without a
   * number in it. The circle is found from its numerals — the badge's own `View` is its
   * text's parent.
   */
  itCircle('fills your score, and rings the community and Following scores in Maroon', async () => {
    const view = await render(
      <ImmersiveScores
        you={{ score: 9.2 }}
        bingd={{ score: 8.7, ratingCount: 4 }}
        following={{ score: 7.9, ratingCount: 3 }}
      />,
    );
    const circleOf = (value: string) => {
      const text = view.getByText(value);
      return {
        ring: StyleSheet.flatten(text.parent?.props.style),
        ink: StyleSheet.flatten(text.props.style).color,
      };
    };

    const mine = circleOf('9.2');
    expect(mine.ring.backgroundColor).toBe(theme.semantic.score);
    expect(mine.ink).toBe(theme.semantic.scoreInk);

    for (const value of ['8.7', '7.9']) {
      const other = circleOf(value);
      expect(other.ring.backgroundColor).toBeUndefined();
      expect(other.ring.borderColor).toBe(theme.semantic.score);
      expect(other.ring.borderWidth).toBeGreaterThan(0);
      expect(other.ink).toBe(theme.semantic.score);
    }
  });

  it('draws a dash, never an empty circle, where a score is unavailable', async () => {
    const view = await render(
      <ImmersiveScores
        you={{ score: null }}
        bingd={{ score: null, ratingCount: 1 }}
        following={{ score: null, ratingCount: 0 }}
      />,
    );
    const strip = within(view.getByTestId('immersive-scores'));
    expect(strip.getAllByText('—')).toHaveLength(3);
    // No ring and no disc anywhere in the strip.
    type Node = { props?: Record<string, unknown>; children?: unknown[] } | string | null;
    const circles: unknown[] = [];
    const walk = (node: Node) => {
      if (!node || typeof node === 'string') return;
      const style = StyleSheet.flatten(node.props?.style as never) as { borderRadius?: number } | undefined;
      if (style?.borderRadius === theme.radius.full) circles.push(node);
      for (const child of node.children ?? []) walk(child as Node);
    };
    walk(view.toJSON() as Node);
    expect(circles).toHaveLength(0);
  });

  it('shows a dash for a missing score and keeps the reason for screen readers', async () => {
    const view = await render(
      <ImmersiveScores
        you={{ score: null }}
        bingd={{ score: null, ratingCount: 0 }}
        following={{ score: null, ratingCount: 0 }}
      />,
    );

    const strip = within(view.getByTestId('immersive-scores'));
    expect(strip.getAllByText('—')).toHaveLength(3);
    expect(strip.queryAllByLabelText(/out of 10/)).toHaveLength(0);
    // The reasons are not printed…
    expect(strip.queryByText('Not ranked yet')).toBeNull();
    expect(strip.queryByText(/Not enough ratings/)).toBeNull();
    expect(strip.queryByText(/No ratings yet/)).toBeNull();
    // …they are what each column says.
    expect(view.getByLabelText('Your score. Not ranked yet')).toBeTruthy();
    expect(view.getByLabelText('bingd score. Not enough ratings yet. 0 ratings')).toBeTruthy();
    expect(
      view.getByLabelText('People you follow. No ratings yet from people you follow. 0 ratings'),
    ).toBeTruthy();
    expect(textOf(view.getByTestId('immersive-score-bingd-label').props.children)).toBe('bingd (0)');
    expect(textOf(view.getByTestId('immersive-score-following-label').props.children)).toBe(
      'Following (0)',
    );
  });

  it('never draws a count the server has not reported yet', async () => {
    const view = await render(
      <ImmersiveScores
        you={null}
        bingd={{ score: null, ratingCount: null, loading: true }}
        following={{ score: null, ratingCount: null, loading: true }}
      />,
    );
    expect(textOf(view.getByTestId('immersive-score-bingd-label').props.children)).toBe('bingd');
    expect(textOf(view.getByTestId('immersive-score-following-label').props.children)).toBe(
      'Following',
    );
    expect(view.queryByText(/\(0\)/)).toBeNull();
    expect(view.getByLabelText('bingd score. Loading')).toBeTruthy();
  });

  it('says Score loading for a ranked title whose number has not landed', async () => {
    const view = await render(
      <ImmersiveScores you={{ score: null, pending: true }} bingd={null} following={null} />,
    );
    expect(view.getByLabelText('Your score. Score loading')).toBeTruthy();
  });

  itCircle('gives the three columns equal widths, each value and label centred', async () => {
    const view = await render(
      <ImmersiveScores
        you={{ score: 9.2, onPress: () => {} }}
        bingd={{ score: 8.7, ratingCount: 1234 }}
        following={{ score: null, ratingCount: 0 }}
      />,
    );
    for (const id of ['immersive-score-you', 'immersive-score-bingd', 'immersive-score-following']) {
      const cell = StyleSheet.flatten(view.getByTestId(id).props.style);
      // Basis 0 and the same grow: equal thirds whatever the label's length.
      expect(cell.flexBasis).toBe(0);
      expect(cell.flexGrow).toBe(1);
      expect(cell.alignItems).toBe('center');
      // Equal padding above and below.
      expect(cell.paddingVertical).toBeGreaterThan(0);
      expect(cell.paddingTop ?? cell.paddingVertical).toBe(cell.paddingBottom ?? cell.paddingVertical);
      const label = StyleSheet.flatten(view.getByTestId(`${id}-label`).props.style);
      expect(label.textAlign).toBe('center');
    }
  });

  it('opens Following only when somebody is behind it', async () => {
    const onPressFollowing = jest.fn();
    const empty = await render(
      <ImmersiveScores
        you={null}
        bingd={null}
        following={{ score: null, ratingCount: 0 }}
        onPressFollowing={onPressFollowing}
      />,
    );
    expect(empty.queryByRole('button')).toBeNull();

    const real = await render(
      <ImmersiveScores
        you={null}
        bingd={null}
        following={{ score: 7.9, ratingCount: 3 }}
        onPressFollowing={onPressFollowing}
      />,
    );
    await fireEvent.press(real.getByTestId('immersive-score-following'));
    expect(onPressFollowing).toHaveBeenCalledTimes(1);
  });

  itCircle('stacks into three rows on a narrow screen at a large text size, and not otherwise', async () => {
    const rn = jest.requireActual('react-native') as typeof import('react-native');
    const dims = jest.spyOn(rn, 'useWindowDimensions');
    const scores = (
      <ImmersiveScores
        you={{ score: 9.2 }}
        bingd={{ score: 8.4, ratingCount: 128 }}
        following={{ score: 7.9, ratingCount: 3 }}
      />
    );
    try {
      dims.mockReturnValue({ width: 320, height: 640, scale: 2, fontScale: 1.3 });
      const large = await render(scores);
      expect(StyleSheet.flatten(large.getByTestId('immersive-scores').props.style).flexDirection).toBe('column');

      dims.mockReturnValue({ width: 320, height: 640, scale: 2, fontScale: 1 });
      const ordinary = await render(scores);
      expect(StyleSheet.flatten(ordinary.getByTestId('immersive-scores').props.style).flexDirection).toBe('row');

      dims.mockReturnValue({ width: 360, height: 740, scale: 3, fontScale: 1.15 });
      const wider = await render(scores);
      expect(StyleSheet.flatten(wider.getByTestId('immersive-scores').props.style).flexDirection).toBe('row');

      // Stacked, a label may wrap but is never truncated to one line.
      dims.mockReturnValue({ width: 320, height: 640, scale: 2, fontScale: 2 });
      const largest = await render(scores);
      expect(largest.getByTestId('immersive-score-following-label').props.numberOfLines).toBe(2);
    } finally {
      dims.mockRestore();
    }
  });

  it('draws nothing for a title with no scores at all, such as a series', async () => {
    const view = await render(<ImmersiveScores you={null} bingd={null} following={null} />);
    expect(view.queryByTestId('immersive-scores')).toBeNull();
  });
});

describe('the action cluster on artwork', () => {
  const icon = { accessibilityLabel: 'x', onPress: () => {} };

  it('reads Log rewatch for a ranked title when asked, and Ranked otherwise', async () => {
    const edit = await render(
      <TitleActions
        tone="artwork"
        rank={{ ranked: true, label: 'Log rewatch', accessibilityLabel: 'Log', onPress: () => {} }}
        save={icon}
        more={icon}
      />,
    );
    expect(within(edit.getByTestId('title-action-ranked')).getByText('Log rewatch')).toBeTruthy();

    const original = await render(
      <TitleActions rank={{ ranked: true, accessibilityLabel: 'R', onPress: () => {} }} save={icon} more={icon} />,
    );
    expect(within(original.getByTestId('title-action-ranked')).getByText('Ranked')).toBeTruthy();
  });

  it('draws its glyphs in Parchment on artwork, and in the original ink on Paper', async () => {
    type Node = { props?: Record<string, unknown>; children?: unknown[] } | string | null;
    // An icon renders as text, so its ink is the first colour-and-size style under the control.
    const glyphColor = (view: Awaited<ReturnType<typeof render>>, id: string) => {
      const find = (node: Node, inside: boolean): unknown => {
        if (!node || typeof node === 'string') return undefined;
        const here = inside || node.props?.testID === id;
        const style = StyleSheet.flatten(node.props?.style as never) as { color?: unknown; fontSize?: number } | undefined;
        if (here && style?.color !== undefined && style?.fontSize !== undefined) return style.color;
        for (const child of node.children ?? []) {
          const found = find(child as Node, here);
          if (found !== undefined) return found;
        }
        return undefined;
      };
      return find(view.toJSON() as Node, false);
    };
    const onArtwork = await render(
      <TitleActions tone="artwork" rank={null} save={icon} recommend={icon} more={icon} />,
    );
    const onPaper = await render(<TitleActions rank={null} save={icon} recommend={icon} more={icon} />);

    for (const id of ['title-action-save', 'title-action-recommend', 'title-action-more']) {
      expect(glyphColor(onArtwork, id)).toBe(brand.parchment);
      expect(glyphColor(onPaper, id)).not.toBe(brand.parchment);
    }
  });

  it('keeps Rank the filled control on artwork: Maroon on both standard and recovery pages', async () => {
    const view = await render(
      <TitleActions
        tone="artwork"
        rank={{ ranked: false, accessibilityLabel: 'Rank it', onPress: () => {} }}
        save={icon}
        more={icon}
      />,
    );
    const style = StyleSheet.flatten(view.getByTestId('title-action-rank').props.style);
    expect(style.backgroundColor).toBe(brand.maroon);
  });
});

describe('the reviews preview', () => {
  const review = (n: number) => ({
    id: `r${n}`,
    userId: `u${n}`,
    username: `reader${n}`,
    name: `Reader ${n}`,
    avatarUri: null,
    text: `Review ${n}`,
    hasSpoilers: false,
    updatedAt: '2026-08-16T10:00:00.000Z',
    score: 8,
    reactionCount: 0,
    helpfulCount: 0,
    viewerHelpful: false,
  });
  const props = {
    loading: false,
    sort: 'top_desc' as const,
    onChangeSort: () => {},
    onToggleHelpful: () => {},
    maskedFor: () => false,
    onPressAuthor: () => {},
    viewerRanked: true,
    viewerHasReview: false,
    onWrite: () => {},
    noun: 'movie',
    viewerId: 'me',
  };

  it('shows only the first reviews and no sort control when limited', async () => {
    const reviews = [review(1), review(2), review(3)];
    const limited = await render(<TitleReviews {...props} reviews={reviews} limit={2} />);
    expect(limited.getByText('Review 1')).toBeTruthy();
    expect(limited.getByText('Review 2')).toBeTruthy();
    expect(limited.queryByText('Review 3')).toBeNull();
    expect(limited.queryByLabelText('Sort reviews')).toBeNull();

    const full = await render(<TitleReviews {...props} reviews={reviews} />);
    expect(full.getByText('Review 3')).toBeTruthy();
    expect(full.getByLabelText('Sort reviews')).toBeTruthy();
  });
});

/**
 * **A series' season average in the personal slot** (WS-TVC, founder spec t168u §2;
 * FU1113-B; UI refinement B1, 2026-11-15): the same `ScoreCircle` as every other metric,
 * outlined, labelled "Your score" with a quieter "Season average" line under it — no
 * `AVG` in the circle, no "Average of N ranked seasons" paragraph. The season count is
 * only spoken.
 */
describe('the season average in Your score', () => {
  /** Every string under a node, nested Text included. */
  const textOf = (node: unknown): string => {
    if (node == null) return '';
    if (typeof node === 'string') return node;
    if (typeof node === 'number') return String(node);
    if (Array.isArray(node)) return node.map(textOf).join('');
    const element = node as { children?: unknown; props?: { children?: unknown } };
    return textOf(element.props?.children ?? element.children ?? []);
  };
  /** The circle's own node: `ScoreBadge` puts the spoken value on the drawn circle. */
  const circle = (view: Awaited<ReturnType<typeof render>>, value: string) =>
    StyleSheet.flatten(view.getByLabelText(`${value} out of 10`).props.style);

  itCircle('whole-show only: the filled circle, labelled Your score', async () => {
    const view = await render(<ImmersiveScores you={{ score: 9.2 }} bingd={null} following={null} />);
    expect(circle(view, '9.2').backgroundColor).toBe(theme.semantic.score);
    expect(textOf(view.getByTestId('immersive-score-you-label').props.children)).toBe('Your score');
    expect(view.queryByText('Season average')).toBeNull();
    expect(view.queryByTestId('immersive-score-you-caption')).toBeNull();
  });

  itCircle('seasons only: the outlined circle, labelled Your score over Season average, with no paragraph and no AVG', async () => {
    const view = await render(
      <ImmersiveScores
        you={{ score: null, average: { score: 8.7, count: 3 } }}
        bingd={null}
        following={null}
      />,
    );
    const ring = circle(view, '8.7');
    expect(ring.borderColor).toBe(theme.semantic.score);
    expect(ring.borderWidth).toBe(2);
    expect(ring.backgroundColor).toBeUndefined();
    // The number alone inside the circle.
    expect(view.getByText('8.7')).toBeTruthy();
    expect(view.queryByText(/AVG/)).toBeNull();
    // Two lines (B1, 2026-11-15; was the one line "Your score (SN avg)"): the label is
    // "Your score", as for an explicit score, and "Season average" is the caption under it.
    expect(textOf(view.getByTestId('immersive-score-you-label').props.children)).toBe('Your score');
    expect(textOf(view.getByTestId('immersive-score-you-caption').props.children)).toBe(
      'Season average',
    );
    expect(view.queryByText(/SN avg/)).toBeNull();
    expect(view.queryByText('Season Average')).toBeNull();
    expect(view.queryByText(/ranked seasons?$/)).toBeNull();
    // The count survives for a screen reader.
    expect(
      view.getByLabelText(
        /^Your score, season average\. Average of 3 ranked seasons\. 8\.7 out of 10/,
      ),
    ).toBeTruthy();
  });

  it('sets the second line quieter and smaller than the label, both centred under the circle', async () => {
    const view = await render(
      <ImmersiveScores
        you={{ score: null, average: { score: 8.7, count: 3 } }}
        bingd={{ score: 8.4, ratingCount: 12 }}
        following={{ score: null, ratingCount: 0 }}
      />,
    );
    const label = StyleSheet.flatten(view.getByTestId('immersive-score-you-label').props.style);
    const caption = StyleSheet.flatten(view.getByTestId('immersive-score-you-caption').props.style);
    // The label is the strip's own label treatment, the same as bingd's.
    const bingd = StyleSheet.flatten(view.getByTestId('immersive-score-bingd-label').props.style);
    expect(label.fontSize).toBe(bingd.fontSize);
    expect(label.color).toBe(bingd.color);
    expect(label.color).toBe(theme.text.secondary);
    // The second line is one step down in size and ink.
    expect(caption.fontSize).toBe(theme.typography.caption.fontSize);
    expect(caption.fontSize as number).toBeLessThan(label.fontSize as number);
    expect(caption.color).toBe(theme.text.tertiary);
    expect(label.textAlign).toBe('center');
    expect(caption.textAlign).toBe('center');
    // Neither is cut to one line.
    expect(view.getByTestId('immersive-score-you-caption').props.numberOfLines).not.toBe(1);
  });

  itCircle('stacks before "Season average" would break onto a third line, and not otherwise', async () => {
    const rn = jest.requireActual('react-native') as typeof import('react-native');
    const dims = jest.spyOn(rn, 'useWindowDimensions');
    const withAverage = (
      <ImmersiveScores
        you={{ score: null, average: { score: 8.7, count: 3 } }}
        bingd={{ score: 8.4, ratingCount: 128 }}
        following={{ score: 7.9, ratingCount: 3 }}
      />
    );
    const explicit = (
      <ImmersiveScores
        you={{ score: 9.2, average: { score: 8.7, count: 3 } }}
        bingd={{ score: 8.4, ratingCount: 128 }}
        following={{ score: 7.9, ratingCount: 3 }}
      />
    );
    const direction = (view: Awaited<ReturnType<typeof render>>) =>
      StyleSheet.flatten(view.getByTestId('immersive-scores').props.style).flexDirection;
    try {
      // 320pt at 1x: a third of the strip is narrower than "Season average", so the strip
      // takes its row layout and the two lines sit beside the circle.
      dims.mockReturnValue({ width: 320, height: 640, scale: 2, fontScale: 1 });
      const narrow = await render(withAverage);
      expect(direction(narrow)).toBe('column');
      expect(textOf(narrow.getByTestId('immersive-score-you-label').props.children)).toBe('Your score');
      expect(textOf(narrow.getByTestId('immersive-score-you-caption').props.children)).toBe(
        'Season average',
      );
      // The explicit score at the same width keeps three columns: the earlier stack is the
      // season average's alone.
      const explicitNarrow = await render(explicit);
      expect(direction(explicitNarrow)).toBe('row');
      expect(explicitNarrow.queryByTestId('immersive-score-you-caption')).toBeNull();

      // 375pt at 1x: both lines fit a third, so three columns.
      dims.mockReturnValue({ width: 375, height: 812, scale: 3, fontScale: 1 });
      expect(direction(await render(withAverage))).toBe('row');

      // 375pt at a large text size: stacked again.
      dims.mockReturnValue({ width: 375, height: 812, scale: 3, fontScale: 1.3 });
      expect(direction(await render(withAverage))).toBe('column');

      // 320pt at 2x text: stacked, and the lines may wrap but are never truncated.
      dims.mockReturnValue({ width: 320, height: 640, scale: 2, fontScale: 2 });
      const largest = await render(withAverage);
      expect(direction(largest)).toBe('column');
      expect(largest.getByTestId('immersive-score-you-label').props.numberOfLines).toBe(2);
      expect(largest.getByTestId('immersive-score-you-caption').props.numberOfLines).toBe(2);
    } finally {
      dims.mockRestore();
    }
  });

  it('says "1 ranked season" for one, to a screen reader', async () => {
    const view = await render(
      <ImmersiveScores you={{ score: null, average: { score: 9, count: 1 } }} bingd={null} following={null} />,
    );
    expect(view.getByLabelText(/Average of 1 ranked season\./)).toBeTruthy();
  });

  itCircle('show and seasons: the explicit score wins, filled, and the average is ignored', async () => {
    const view = await render(
      <ImmersiveScores you={{ score: 9.5, average: { score: 8.1, count: 2 } }} bingd={null} following={null} />,
    );
    expect(circle(view, '9.5').backgroundColor).toBe(theme.semantic.score);
    expect(view.queryByLabelText('8.1 out of 10')).toBeNull();
    expect(textOf(view.getByTestId('immersive-score-you-label').props.children)).toBe('Your score');
    expect(view.queryByText('Season average')).toBeNull();
    expect(view.queryByTestId('immersive-score-you-caption')).toBeNull();
    expect(view.getByLabelText(/^Your score\. 9\.5 out of 10/)).toBeTruthy();
    expect(view.queryByText(/AVG/)).toBeNull();
  });

  itCircle('switches to the filled circle when an explicit ranking is added after the average', async () => {
    const view = await render(
      <ImmersiveScores you={{ score: null, average: { score: 8.7, count: 3 } }} bingd={null} following={null} />,
    );
    expect(circle(view, '8.7').backgroundColor).toBeUndefined();

    await view.rerender(
      <ImmersiveScores you={{ score: 9.1, average: { score: 8.7, count: 3 } }} bingd={null} following={null} />,
    );
    expect(circle(view, '9.1').backgroundColor).toBe(theme.semantic.score);
    expect(textOf(view.getByTestId('immersive-score-you-label').props.children)).toBe('Your score');
    expect(view.queryByTestId('immersive-score-you-caption')).toBeNull();
    expect(view.queryByLabelText('8.7 out of 10')).toBeNull();
  });

  it('keeps the unranked state when there is neither', async () => {
    const view = await render(<ImmersiveScores you={{ score: null }} bingd={null} following={null} />);
    expect(view.queryByText(/AVG/)).toBeNull();
    expect(view.getByLabelText(/Not ranked yet/)).toBeTruthy();
  });
});

/**
 * **The open score row** (§68 D3, site v9 Title; new layout). The same three scores, labels,
 * counts, reasons and presses as the circles, drawn as the study draws them: open Lilita
 * numerals, about 44 for the reader's own in the score colour and 32 for the others in ink,
 * between a rule above and below, separating columns by space alone.
 */
describe('the open score row (new layout)', () => {
  const rn = jest.requireActual('react-native') as typeof import('react-native');
  const flat = (node: { props: { style?: unknown } }) =>
    StyleSheet.flatten(node.props.style as never) as Record<string, unknown>;
  const three = (you: React.ComponentProps<typeof ImmersiveScores>['you'] = { score: 5.2 }) => (
    <ImmersiveScores
      you={you}
      bingd={{ score: 9.2, ratingCount: 12 }}
      following={{ score: 9.1, ratingCount: 3 }}
    />
  );
  const at = async (width: number, fontScale: number, ui: React.ReactElement) => {
    const dims = jest.spyOn(rn, 'useWindowDimensions');
    dims.mockReturnValue({ width, height: 844, scale: 3, fontScale });
    try {
      return await render(ui);
    } finally {
      dims.mockRestore();
    }
  };
  const direction = (view: Awaited<ReturnType<typeof render>>) =>
    flat(view.getByTestId('immersive-scores')).flexDirection;

  itOpen('draws 32 for your own score in the score colour, 32 for the others in ink, at 390', async () => {
    const view = await at(390, 1, three());
    const own = flat(view.getByTestId('immersive-score-you-value'));
    // P17: the score face, Lilita One, at one size for all three.
    expect(own.fontFamily).toBe('LilitaOne_400Regular');
    expect(own.fontSize).toBe(OPEN_OWN_SCORE);
    expect(OPEN_OWN_SCORE).toBe(32);
    expect(own.color).toBe(theme.role.scoreText);
    for (const id of ['bingd', 'following']) {
      const other = flat(view.getByTestId(`immersive-score-${id}-value`));
      expect(other.fontFamily).toBe('LilitaOne_400Regular');
      expect(other.fontSize).toBe(OPEN_OTHER_SCORE);
      expect(other.color).toBe(theme.text.primary);
      // Open numerals: no circle, ring or fill behind them.
      const cell = flat(view.getByTestId(`immersive-score-${id}`));
      expect(cell.backgroundColor).toBeUndefined();
      expect(cell.borderRadius).toBeUndefined();
    }
    expect(OPEN_OTHER_SCORE).toBe(32);
    expect(direction(view)).toBe('row');
  });

  itOpen('draws an absent score as a dash the same size, on the digits’ centre, labels level (P17)', async () => {
    const view = await at(
      390,
      1,
      <ImmersiveScores
        you={{ score: 10 }}
        bingd={{ score: null, ratingCount: 0 }}
        following={{ score: 7.4, ratingCount: 2 }}
      />,
    );
    const ten = flat(view.getByTestId('immersive-score-you-value'));
    const dash = flat(view.getByTestId('immersive-score-bingd-value'));
    const other = flat(view.getByTestId('immersive-score-following-value'));
    expect(view.getByTestId('immersive-score-you-value')).toHaveTextContent('10.0');
    expect(view.getByTestId('immersive-score-bingd-value')).toHaveTextContent('\u2014');
    // One size and one line box for all three, so the three labels start level.
    for (const value of [ten, dash, other]) {
      expect(value.fontSize).toBe(OPEN_OWN_SCORE);
      expect(value.lineHeight).toBe(ten.lineHeight);
      expect(value.fontFamily).toBe(ten.fontFamily);
    }
    // Lilita's dash sits 0.102em under its digits' centre; it is lifted by exactly that.
    expect(dash.transform).toEqual([{ translateY: -dashLift(OPEN_OWN_SCORE) }]);
    expect(dashLift(OPEN_OWN_SCORE)).toBe(3.26);
    expect(ten.transform).toBeUndefined();
    expect(other.transform).toBeUndefined();
    // The labels under them: one style, no transform of their own, so they sit level.
    const labels = ['you', 'bingd', 'following'].map((id) =>
      flat(view.getByTestId(`immersive-score-${id}-label`)),
    );
    for (const label of labels) {
      expect(label.transform).toBeUndefined();
      expect(label.fontSize).toBe(labels[0]!.fontSize);
    }
  });

  itOpen.each([
    [1.1, 3.59],
    [1.6, 3.92],
    [2, 3.92],
  ] as const)('at %sx text lifts the dash by %spt: the size it is drawn at, capped (P17)', async (scale, lift) => {
    const view = await at(
      390,
      scale,
      <ImmersiveScores
        you={{ score: 8.4 }}
        bingd={{ score: null, ratingCount: 0 }}
        following={{ score: null, ratingCount: 0 }}
      />,
    );
    expect(dashLift(OPEN_OWN_SCORE, scale)).toBe(lift);
    // 0.102 of what is drawn: the size, times the text size up to its cap.
    expect(lift).toBeCloseTo(OPEN_OWN_SCORE * Math.min(scale, OPEN_SCORE_MAX_SCALE) * 0.102, 2);
    const digits = flat(view.getByTestId('immersive-score-you-value'));
    expect(digits.transform).toBeUndefined();
    for (const id of ['bingd', 'following']) {
      const dash = flat(view.getByTestId(`immersive-score-${id}-value`));
      expect(dash.transform).toEqual([{ translateY: -lift }]);
      // The same line box as the digits beside it, so the labels below stay level.
      expect(dash.lineHeight).toBe(digits.lineHeight);
      expect(dash.fontSize).toBe(digits.fontSize);
    }
  });

  itOpen('keeps the real labels and counts, and says each value once', async () => {
    const view = await at(390, 1, three());
    expect(view.getByTestId('immersive-score-you-label')).toHaveTextContent('Your score');
    expect(view.getByTestId('immersive-score-bingd-label')).toHaveTextContent('bingd (12)');
    expect(view.getByTestId('immersive-score-following-label')).toHaveTextContent('Following (3)');
    expect(view.getByLabelText('Your score. 5.2 out of 10')).toBeTruthy();
    expect(view.getByLabelText('bingd score. 9.2 out of 10. 12 ratings')).toBeTruthy();
    expect(view.getByLabelText('People you follow. 9.1 out of 10. 3 ratings')).toBeTruthy();
  });

  itOpen('rules the row above and below, separating columns by space alone', async () => {
    const view = await at(390, 1, three());
    const strip = flat(view.getByTestId('immersive-scores'));
    expect(strip.borderColor).toBe(theme.border.strong);
    expect(strip.borderTopWidth).toBeGreaterThan(0);
    expect(strip.borderBottomWidth).toBeGreaterThan(0);
    expect(strip.borderRadius).toBeUndefined();
    expect(strip.backgroundColor).toBeUndefined();
    const you = flat(view.getByTestId('immersive-score-you'));
    expect(you.borderLeftWidth ?? 0).toBe(0);
    for (const id of ['bingd', 'following']) {
      const cell = flat(view.getByTestId(`immersive-score-${id}`));
      expect(cell.borderLeftWidth ?? 0).toBe(0);
      expect(cell.flexBasis).toBe(0);
      expect(cell.flexGrow).toBe(1);
    }
  });

  itOpen('scales the numerals with a narrower screen, and never above the study’s size', async () => {
    expect(openScoreSizes(390)).toEqual({ own: 32, other: 32 });
    expect(openScoreSizes(320)).toEqual({ own: 26, other: 26 });
    expect(openScoreSizes(430)).toEqual({ own: 32, other: 32 });
    const view = await at(320, 1, three());
    expect(flat(view.getByTestId('immersive-score-you-value')).fontSize).toBe(26);
    expect(view.getByTestId('immersive-score-you-value').props.maxFontSizeMultiplier).toBe(
      OPEN_SCORE_MAX_SCALE,
    );
  });

  itOpen('draws a dash for a missing score, quiet, with its reason spoken', async () => {
    const view = await at(
      390,
      1,
      <ImmersiveScores
        you={{ score: null }}
        bingd={{ score: null, ratingCount: 2 }}
        following={{ score: null, ratingCount: 0 }}
      />,
    );
    for (const id of ['you', 'bingd', 'following']) {
      const value = view.getByTestId(`immersive-score-${id}-value`);
      expect(value).toHaveTextContent('\u2014');
      expect(flat(value).color).toBe(theme.text.tertiary);
    }
    // Unranked: your slot is the quieter size, not the large own numeral.
    expect(flat(view.getByTestId('immersive-score-you-value')).fontSize).toBe(OPEN_OTHER_SCORE);
    expect(view.getByLabelText(/^Your score\. Not ranked yet/)).toBeTruthy();
    expect(view.getByLabelText(/^bingd score\. Not enough ratings yet/)).toBeTruthy();
  });

  itOpen('presses as the circles did: your score opens your options; Following its people', async () => {
    const onYou = jest.fn();
    const onFollowing = jest.fn();
    const view = await at(
      390,
      1,
      <ImmersiveScores
        you={{ score: 5.2, onPress: onYou }}
        bingd={{ score: 9.2, ratingCount: 12 }}
        following={{ score: 9.1, ratingCount: 3 }}
        onPressFollowing={onFollowing}
      />,
    );
    await fireEvent.press(view.getByTestId('immersive-score-you'));
    await fireEvent.press(view.getByTestId('immersive-score-following'));
    expect(onYou).toHaveBeenCalledTimes(1);
    expect(onFollowing).toHaveBeenCalledTimes(1);
    expect(view.getByTestId('immersive-score-you').props.accessibilityHint).toBe(
      'Opens your rating options',
    );
    // bingd's cell is no button.
    expect(view.getByTestId('immersive-score-bingd').props.accessibilityRole).toBeUndefined();
  });

  itOpen('stacks into rows when a numeral or label would not fit three across', async () => {
    expect(direction(await at(390, 1, three()))).toBe('row');
    expect(direction(await at(320, 1, three()))).toBe('row');
    expect(direction(await at(320, 1.6, three()))).toBe('column');
    expect(direction(await at(390, 1.6, three()))).toBe('column');
    // A four-character own score at 320 still fits; the fit rule is the numeral's width.
    expect(openScoresFit({ width: 320, fontScale: 1, widest: 4, size: 36 })).toBe(true);
    expect(openScoresFit({ width: 240, fontScale: 1.2, widest: 4, size: 44 })).toBe(false);
    // Stacked, labels are never cut to one line.
    const stacked = await at(320, 1.6, three());
    expect(stacked.getByTestId('immersive-score-following-label').props.numberOfLines).toBeUndefined();
  });

  itOpen('shows a season average at the quieter size, with its caption, never as your own', async () => {
    const view = await at(390, 1, three({ score: null, average: { score: 8.7, count: 3 } }));
    const value = flat(view.getByTestId('immersive-score-you-value'));
    expect(value.fontSize).toBe(OPEN_OTHER_SCORE);
    expect(value.color).toBe(theme.text.primary);
    expect(view.getByTestId('immersive-score-you-caption')).toHaveTextContent('Season average');
    expect(
      view.getByLabelText(/^Your score, season average\. Average of 3 ranked seasons\. 8\.7 out of 10/),
    ).toBeTruthy();
    // An explicit score wins over the average, at the large size.
    const explicit = await at(390, 1, three({ score: 9.5, average: { score: 8.1, count: 2 } }));
    expect(flat(explicit.getByTestId('immersive-score-you-value')).fontSize).toBe(OPEN_OWN_SCORE);
    expect(explicit.queryByTestId('immersive-score-you-caption')).toBeNull();
  });
});
