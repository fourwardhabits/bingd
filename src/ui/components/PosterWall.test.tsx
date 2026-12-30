const topScores = process.env.EXPO_PUBLIC_BINGD_HONEY === '1';
import { fireEvent, render } from '@testing-library/react-native';
import { StyleSheet, type ViewStyle } from 'react-native';

import { theme, ThemeContext, themeNamed } from '../tokens';

import {
  firstScreenTileCount,
  PosterGrid,
  PosterRail,
  PosterShelf,
  seasonPillLabel,
  SeasonAverageBadge,
  seasonAverageBadgeText,
  seasonAverageLabel,
  seasonPillText,
  type PosterTile,
} from './PosterWall';

const tiles: PosterTile[] = [
  { id: 'a', title: 'Inception', year: 2010, score: 9.4, bucket: 'loved' },
  { id: 'b', title: 'Dune', year: 2021 },
  { id: 'c', title: 'Alien', year: 1979, score: 4.2, bucket: 'fine' },
];

describe('PosterGrid', () => {
  it.each(['light', 'dark'] as const)('uses score colours for movie, show, season and average in %s', async (scheme) => {
    const palette = themeNamed(scheme);
    const view = await render(
      <ThemeContext.Provider value={palette}>
        <PosterGrid
          tiles={[
            { id: 'movie', title: 'Alien', score: 10, scoreCorner: true },
            { id: 'show', title: 'Barry', score: 8.9 },
            { id: 'season', title: 'Barry, S12', score: 10, season: 12 },
            { id: 'avg', title: 'Severance', score: 10, scoreSource: 'average' },
          ]}
          onPressTile={() => {}}
        />
      </ThemeContext.Provider>,
    );
    const hidden = { includeHiddenElements: true };
    for (const label of ['10.0', '8.9', 'S12 - 10.0', 'SN AVG 10.0']) {
      const filled = label[0] !== 'S';
      const text = view.getByText(label, hidden);
      expect(StyleSheet.flatten(text.props.style).color).toBe(
        filled ? palette.semantic.scoreInk : palette.semantic.score,
      );
    }
    for (const chip of view.getAllByTestId('poster-score-pill', hidden)) {
      expect(StyleSheet.flatten(chip.props.style).backgroundColor).toBe(palette.semantic.score);
    }
  });

  it('names each tile, since the tile itself shows no text', async () => {
    // A grid of unlabelled images is the classic way to make a screen unusable
    // without sight. Everything the design leaves out has to be in the label.
    const view = await render(<PosterGrid tiles={tiles} onPressTile={() => {}} />);

    expect(view.getByLabelText('Inception, 2010, scored 9.4 out of 10')).toBeTruthy();
    expect(view.getByLabelText('Dune, 2021')).toBeTruthy();
  });

  it('opens the title it was tapped on', async () => {
    const onPressTile = jest.fn();
    const view = await render(<PosterGrid tiles={tiles} onPressTile={onPressTile} />);

    await fireEvent.press(view.getByLabelText('Dune, 2021'));
    expect(onPressTile).toHaveBeenCalledWith(expect.objectContaining({ id: 'b' }));
  });

  it('renders nothing at all when there is nothing to show', async () => {
    // Rather than a header over an empty strip. A section that announces itself
    // and then shows nothing reads as a failed load.
    const view = await render(
      <PosterGrid title="Top ranked" tiles={[]} onPressTile={() => {}} />,
    );

    expect(view.queryByText('TOP RANKED')).toBeNull();
  });
});

/**
 * **The first screen of a wall loads first** (perf, 2026-11-24). For You asks for twenty
 * posters at once; the ones the reader can see are marked `high` for the image loader.
 */
describe('which posters a wall asks for first', () => {
  const wall: PosterTile[] = Array.from({ length: 30 }, (_, index) => ({
    id: `t${index}`,
    title: `Title ${index}`,
    posterUri: `https://image.tmdb.org/t/p/w342/${index}.jpg`,
  }));

  type Node = { props?: Record<string, unknown>; children?: (Node | string)[] | null };
  /** Each loaded poster's priority, in drawn order. `expo-image` arrays its `source`. */
  const priorities = (view: Awaited<ReturnType<typeof render>>) => {
    const out: unknown[] = [];
    const walk = (node: Node | string | null) => {
      if (!node || typeof node === 'string') return;
      const [source] = (node.props?.source as { uri?: string }[] | undefined) ?? [];
      if (source?.uri) out.push(node.props?.priority ?? 'normal');
      for (const child of node.children ?? []) walk(child);
    };
    walk(view.toJSON() as Node);
    return out;
  };

  it('counts whole rows plus the one the bottom edge cuts', () => {
    // A 393 pt phone: tiles of 116 pt are 174 pt tall, 180 pt a row with the gap. An
    // 852 pt window holds four rows and part of a fifth.
    expect(firstScreenTileCount(852, 116, 6, 3)).toBe(15);
    // Exactly four rows is four rows, not five.
    expect(firstScreenTileCount(720, 116, 6, 3)).toBe(12);
    expect(firstScreenTileCount(852, 0, 6, 3)).toBe(0);
  });

  it('marks the tiles that fit in one window height high, and leaves the rest alone', async () => {
    const view = await render(
      <PosterGrid tiles={wall} onPressTile={() => {}} prioritizeFirstScreen />,
    );
    const drawn = priorities(view);
    expect(drawn).toHaveLength(30);
    // The test window is 750 × 1334: 235 pt tiles, 358.5 pt rows, so four rows of three.
    expect(drawn.slice(0, 12)).toEqual(Array(12).fill('high'));
    expect(drawn.slice(12)).toEqual(Array(18).fill('normal'));
  });

  it('changes nothing on a wall that did not ask', async () => {
    const view = await render(<PosterGrid tiles={wall} onPressTile={() => {}} />);
    expect(priorities(view)).toEqual(Array(30).fill('normal'));
  });
});

/**
 * **A rail loads what is on screen first** (perf P8, 2026-11-25): three posters and the peek
 * keep the default priority, the rest of the rail asks at `low`. Order only; every tile loads.
 */
describe('which posters a rail asks for first', () => {
  const rail: PosterTile[] = Array.from({ length: 12 }, (_, index) => ({
    id: `r${index}`,
    title: `Title ${index}`,
    posterUri: `https://image.tmdb.org/t/p/w342/${index}.jpg`,
  }));
  type Node = { props?: Record<string, unknown>; children?: (Node | string)[] | null };
  const loads = (view: Awaited<ReturnType<typeof render>>) => {
    const out: { uri: string; priority: unknown }[] = [];
    const walk = (node: Node | string | null) => {
      if (!node || typeof node === 'string') return;
      const [source] = (node.props?.source as { uri?: string }[] | undefined) ?? [];
      if (source?.uri) out.push({ uri: source.uri, priority: node.props?.priority ?? 'normal' });
      for (const child of node.children ?? []) walk(child);
    };
    walk(view.toJSON() as Node);
    return out;
  };

  it('keeps the visible tiles at the default and asks for the rest at low', async () => {
    const view = await render(<PosterRail label="Rail" tiles={rail} onPressTile={() => {}} width={340} />);
    const drawn = loads(view);
    // Every tile still mounts and still asks for its artwork, in order.
    expect(drawn.map((tile) => tile.uri)).toEqual(rail.map((tile) => tile.posterUri));
    expect(drawn.slice(0, 4).map((tile) => tile.priority)).toEqual(Array(4).fill('normal'));
    expect(drawn.slice(4).map((tile) => tile.priority)).toEqual(Array(8).fill('low'));
  });

  it('never lowers anything on a rail short enough to be on screen', async () => {
    const view = await render(
      <PosterRail label="Rail" tiles={rail.slice(0, 4)} onPressTile={() => {}} width={340} />,
    );
    expect(loads(view).map((tile) => tile.priority)).toEqual(Array(4).fill('normal'));
  });
});

describe('the watchlist control on a tile', () => {
  const saveable: PosterTile[] = [
    { id: 'a', title: 'Inception', year: 2010 },
    { id: 'b', title: 'Dune', year: 2021, saved: true },
  ];

  it('is absent unless the surface asked for it', async () => {
    // The collection walls show things already in the collection. Only For You, where
    // saving is the point of the screen, gets the control.
    const view = await render(<PosterGrid tiles={saveable} onPressTile={() => {}} />);

    expect(view.queryByLabelText('Save Inception to watchlist')).toBeNull();
  });

  it('saves without opening the title underneath it', async () => {
    // A Pressable inside a Pressable. If the outer one also fired, tapping the
    // bookmark would navigate away from the wall the user is browsing — which is
    // both wrong and the most annoying possible version of wrong.
    const onPressTile = jest.fn();
    const onToggleSave = jest.fn();
    const view = await render(
      <PosterGrid tiles={saveable} onPressTile={onPressTile} onToggleSave={onToggleSave} />,
    );

    await fireEvent.press(view.getByLabelText('Save Inception to watchlist'));

    expect(onToggleSave).toHaveBeenCalledWith(saveable[0]);
    expect(onPressTile).not.toHaveBeenCalled();
  });

  it('says which way it will go', async () => {
    const view = await render(
      <PosterGrid tiles={saveable} onPressTile={() => {}} onToggleSave={() => {}} />,
    );

    expect(view.getByLabelText('Save Inception to watchlist')).toBeTruthy();
    expect(view.getByLabelText('Remove Dune from watchlist')).toBeTruthy();
  });

  it('tells a screen reader the tile is saved, not only the button', async () => {
    // A sighted reader gets it from a filled glyph without touching anything.
    const view = await render(
      <PosterGrid tiles={saveable} onPressTile={() => {}} onToggleSave={() => {}} />,
    );

    expect(view.getByLabelText('Dune, 2021, saved')).toBeTruthy();
  });
});

describe('the dismiss control on a tile (founder, 2026-08-27 §12)', () => {
  const suggestions: PosterTile[] = [
    { id: 'a', title: 'Inception', year: 2010 },
    { id: 'b', title: 'Dune', year: 2021 },
  ];

  it('is absent unless the surface asked for it', async () => {
    // Only a wall of *suggestions* earns a way to refuse one. A collection wall
    // shows things the reader chose, and an X there would offer to un-choose them.
    const view = await render(
      <PosterGrid tiles={suggestions} onPressTile={() => {}} onToggleSave={() => {}} />,
    );

    expect(view.queryByLabelText('Not interested in Inception')).toBeNull();
  });

  it('says the act, not the glyph', async () => {
    // "X" tells a screen reader nothing. The label is the sentence; the hint is
    // the consequence.
    const view = await render(
      <PosterGrid tiles={suggestions} onPressTile={() => {}} onDismissTile={() => {}} />,
    );

    expect(view.getByLabelText('Not interested in Inception')).toBeTruthy();
    expect(view.getByLabelText('Not interested in Dune')).toBeTruthy();
  });

  it('dismisses without opening the title underneath it', async () => {
    // The bookmark's nested-Pressable rule, applied to the exit: mis-navigating on
    // the tap that was supposed to remove a suggestion would be the worst reading
    // of "not interested".
    const onPressTile = jest.fn();
    const onDismissTile = jest.fn();
    const view = await render(
      <PosterGrid
        tiles={suggestions}
        onPressTile={onPressTile}
        onDismissTile={onDismissTile}
      />,
    );

    await fireEvent.press(view.getByLabelText('Not interested in Dune'));

    expect(onDismissTile).toHaveBeenCalledWith(expect.objectContaining({ id: 'b' }));
    expect(onPressTile).not.toHaveBeenCalled();
  });
});

/**
 * **Bookmark and Not interested together, stacked on the corner** (founder, final direction,
 * 2026-11-03). Each is its own 44pt press, and neither sits inside the poster's press: a
 * native `hitSlop` cannot reach past a parent, so a smaller box nested in the poster would
 * leave the rest of its target opening the title.
 */
describe('the two corner actions together', () => {
  const tile: PosterTile = { id: 'a', title: 'Inception', year: 2010 };
  const renderBoth = (
    handlers: Partial<
      Record<'onPressTile' | 'onToggleSave' | 'onDismissTile' | 'onLongPressTile', jest.Mock>
    > = {},
  ) =>
    render(
      <PosterGrid
        tiles={[tile]}
        onPressTile={handlers.onPressTile ?? jest.fn()}
        onToggleSave={handlers.onToggleSave ?? jest.fn()}
        onDismissTile={handlers.onDismissTile ?? jest.fn()}
        onLongPressTile={handlers.onLongPressTile ?? jest.fn()}
      />,
    );
  type Node = { parent: Node | null; props: Record<string, unknown> };
  const ancestors = (node: Node) => {
    const out: Node[] = [];
    for (let at = node.parent; at; at = at.parent) out.push(at);
    return out;
  };

  it('gives each a 44pt box of its own, one above the other, neither inside the poster', async () => {
    const view = await renderBoth();
    const poster = view.getByLabelText('Inception, 2010');
    const save = view.getByLabelText('Save Inception to watchlist');
    const dismiss = view.getByLabelText('Not interested in Inception');

    for (const action of [save, dismiss]) {
      const box = StyleSheet.flatten(action.props.style) as ViewStyle;
      expect(box.width).toBe(theme.layout.minTapTarget);
      expect(box.height).toBe(theme.layout.minTapTarget);
      expect(ancestors(action as unknown as Node)).not.toContain(poster);
    }

    // Siblings in one column pinned to the corner, bookmark first: two whole boxes that
    // stack edge to edge, so no point on the poster belongs to both.
    const column = (save as unknown as Node).parent!;
    expect(ancestors(dismiss as unknown as Node)).toContain(column);
    const corner = StyleSheet.flatten(column.props.style as ViewStyle);
    expect(corner).toMatchObject({ position: 'absolute', top: 0, right: 0 });
    expect(corner.flexDirection ?? 'column').toBe('column');
    expect(view.getAllByRole('button').indexOf(save)).toBeLessThan(
      view.getAllByRole('button').indexOf(dismiss),
    );
  });

  it('fires only the action that was pressed', async () => {
    const handlers = {
      onPressTile: jest.fn(),
      onToggleSave: jest.fn(),
      onDismissTile: jest.fn(),
      onLongPressTile: jest.fn(),
    };
    const view = await renderBoth(handlers);

    await fireEvent.press(view.getByLabelText('Save Inception to watchlist'));
    expect(handlers.onToggleSave).toHaveBeenCalledTimes(1);
    expect(handlers.onDismissTile).not.toHaveBeenCalled();

    await fireEvent.press(view.getByLabelText('Not interested in Inception'));
    expect(handlers.onDismissTile).toHaveBeenCalledTimes(1);
    expect(handlers.onToggleSave).toHaveBeenCalledTimes(1);

    expect(handlers.onPressTile).not.toHaveBeenCalled();
    expect(handlers.onLongPressTile).not.toHaveBeenCalled();
  });

  it('keeps the long press on the poster for the reason, and never for dismissing', async () => {
    const handlers = { onDismissTile: jest.fn(), onLongPressTile: jest.fn() };
    const view = await renderBoth(handlers);

    await fireEvent(view.getByLabelText('Inception, 2010'), 'longPress');

    expect(handlers.onLongPressTile).toHaveBeenCalledWith(expect.objectContaining({ id: 'a' }));
    expect(handlers.onDismissTile).not.toHaveBeenCalled();
    // Holding the X is not asserted here: RNTL's `fireEvent` walks up to the `Tile`
    // component's own `onLongPress` prop, which a native touch on the X's sibling press
    // never reaches. That the X is outside the poster's press is the first test above.
  });
});

describe('PosterShelf', () => {
  it('carries its reason as the header', async () => {
    const view = await render(
      <PosterShelf title="Because you loved Inception" tiles={tiles} onPressTile={() => {}} />,
    );

    expect(view.getByText('BECAUSE YOU LOVED INCEPTION')).toBeTruthy();
  });

  it('offers the full list only when there is somewhere to go', async () => {
    const plain = await render(
      <PosterShelf title="New this month" tiles={tiles} onPressTile={() => {}} />,
    );
    expect(plain.queryByRole('button', { name: 'All' })).toBeNull();

    const onPressAll = jest.fn();
    const linked = await render(
      <PosterShelf
        title="New this month"
        tiles={tiles}
        onPressTile={() => {}}
        onPressAll={onPressAll}
      />,
    );
    await fireEvent.press(linked.getByRole('button', { name: 'All' }));
    expect(onPressAll).toHaveBeenCalled();
  });
});

/**
 * **Candidate A's pills** (founder brief §4, 2026-11-14). A show keeps the filled Maroon
 * number; a season reads its season and score on Parchment with a Maroon border and text,
 * so the two can never be confused in one grid. Specials are `SP`, never a bare `S0`.
 */
describe('the season pill', () => {
  it.each([
    [1, 'S1'],
    [2, 'S2'],
    [10, 'S10'],
    [0, 'SP'],
  ])('names season %i as %s', (n, label) => {
    expect(seasonPillLabel(n)).toBe(label);
  });

  it('writes one space either side of a hyphen-minus, and nothing else', () => {
    expect(seasonPillText(1, 9.8)).toBe('S1 - 9.8');
    expect(seasonPillText(0, 3.1)).toBe('SP - 3.1');
    expect(seasonPillText(12, 10)).toBe('S12 - 10.0');
    // A hyphen-minus, not an en dash or a minus sign, with exactly one space each side.
    expect(seasonPillText(2, 7.5)).toMatch(/^S2 \u002D 7\.5$/);
  });

  it('reads "S1 - 9.8" for a season and the bare number for a show', async () => {
    const view = await render(
      <PosterGrid
        tiles={[
          { id: 's1', title: 'Shameless, S1', score: 9.8, bucket: 'loved', season: 1 },
          { id: 's10', title: 'Shameless, S10', score: 9.4, bucket: 'loved', season: 10 },
          {
            id: 'sp',
            title: 'Shameless, Specials',
            score: 3.1,
            bucket: 'not_for_me',
            season: 0,
          },
          { id: 'show', title: 'Severance', score: 8.7, bucket: 'loved' },
        ]}
        onPressTile={() => {}}
      />,
    );

    expect(view.getByText('S1 - 9.8', { includeHiddenElements: true })).toBeTruthy();
    expect(view.getByText('S10 - 9.4', { includeHiddenElements: true })).toBeTruthy();
    expect(view.getByText('SP - 3.1', { includeHiddenElements: true })).toBeTruthy();
    // The two older forms are gone everywhere: the space-only one and the colon.
    expect(view.queryByText('S1 9.8', { includeHiddenElements: true })).toBeNull();
    expect(view.queryByText('S1: 9.8', { includeHiddenElements: true })).toBeNull();
    // A show keeps the bare number: an exact match, so no prefix and no separator.
    expect(view.getByText('8.7', { includeHiddenElements: true })).toBeTruthy();
  });

  it('draws a season outlined, and a show with a solid score', async () => {
    const view = await render(
      <PosterGrid
        tiles={[
          { id: 's1', title: 'Shameless, S1', score: 9.8, bucket: 'loved', season: 1 },
          { id: 'show', title: 'Severance', score: 8.7, bucket: 'loved' },
        ]}
        onPressTile={() => {}}
      />,
    );

    const season = StyleSheet.flatten(
      view.getAllByTestId('poster-season-pill', { includeHiddenElements: true })[0]!.props.style,
    ) as ViewStyle;
    expect(season.backgroundColor).toBe(theme.semantic.scoreInk);
    expect(season.borderColor).toBe(theme.semantic.score);
    expect(season.borderWidth).toBeGreaterThan(0);

    const show = StyleSheet.flatten(
      view.getAllByTestId('poster-score-pill', { includeHiddenElements: true })[0]!.props.style,
    ) as ViewStyle;
    expect(show.backgroundColor).toBe(theme.semantic.score);
    expect(show.borderWidth ?? 0).toBe(0);
  });

  it('keeps the pill on one line inside a three-across tile', async () => {
    const view = await render(
      <PosterGrid
        tiles={[
          { id: 's10', title: 'Shameless, S10', score: 9.4, bucket: 'loved', season: 10 },
        ]}
        onPressTile={() => {}}
      />,
    );
    const text = view.getByText('S10 - 9.4', { includeHiddenElements: true });
    expect(text.props.numberOfLines).toBe(1);
    // Fixed size, as every chip on a wall is: a pill that grew with text size would cover
    // the poster it labels.
    expect(text.props.allowFontScaling).toBe(false);
  });

  /**
   * The separator costs two glyphs more than the bare pair and the pill is **not** widened
   * for it (2026-11-12, re-measured 2026-11-13). In Inter Medium 12pt with the caption's
   * 0.2 tracking, the widest realistic pill, `S12 - 10.0`, is about 54pt of text, so about
   * 64pt of pill with its padding and border; a three-across tile at 320pt is 92pt wide
   * with 84pt left of the 4pt inset. The pill sits in the bottom corner and the bookmark
   * in the top one, so they cannot meet.
   */
  it('keeps the pill box as it was, with the separator inside it', async () => {
    const view = await render(
      <PosterGrid
        tiles={[{ id: 's12', title: 'Shameless, S12', score: 10, bucket: 'loved', season: 12 }]}
        onPressTile={() => {}}
      />,
    );
    expect(view.getByText('S12 - 10.0', { includeHiddenElements: true })).toBeTruthy();
    const pill = StyleSheet.flatten(
      view.getByTestId('poster-season-pill', { includeHiddenElements: true }).props.style,
    ) as ViewStyle;
    expect(pill.minWidth).toBe(topScores ? 40 : 34);
    expect(pill.paddingHorizontal).toBe(theme.space[1]);
    expect(pill.position).toBe('absolute');
    expect(topScores ? pill.top : pill.bottom).toBe(topScores ? 5 : theme.space[1]);
  });
});

/**
 * **A series poster's two kinds of score** (WS-TVC, founder spec t168u §2): the reader's
 * explicit show ranking in the filled Maroon chip, the mean of their ranked seasons in an
 * outlined badge reading `SN AVG 8.7` (FU1113-B, was `AVG 8.7`) — the same height, at the
 * three-across size.
 */
describe('the season-average pill', () => {
  const tiles = [
    { id: 'avg', title: 'Barry', score: 8.7, bucket: null, scoreSource: 'average' as const, rankedSeasonCount: 3 },
    { id: 'exp', title: 'Severance', score: 9.5, bucket: 'loved' as const, scoreSource: 'explicit' as const },
  ];

  it('reads SN AVG and the number, outlined, beside a filled explicit score', async () => {
    const view = await render(<PosterGrid tiles={tiles} onPressTile={() => {}} />);
    const avg = view.getByTestId('poster-average-pill', { includeHiddenElements: true });
    const exp = view.getByTestId('poster-score-pill', { includeHiddenElements: true });
    expect(view.getByText('SN AVG 8.7', { includeHiddenElements: true })).toBeTruthy();
    // No bare `AVG 8.7` anywhere.
    expect(view.queryByText(/^AVG/, { includeHiddenElements: true })).toBeNull();
    expect(view.getByText('9.5', { includeHiddenElements: true })).toBeTruthy();
    expect(seasonAverageBadgeText(10)).toBe('SN AVG 10.0');
    expect(seasonAverageBadgeText(9.4)).toBe('SN AVG 9.4');

    const avgStyle = StyleSheet.flatten(avg.props.style) as ViewStyle;
    const expStyle = StyleSheet.flatten(exp.props.style) as ViewStyle;
    expect(avgStyle.borderColor).toBe(theme.semantic.score);
    expect(avgStyle.borderWidth).toBe(1);
    expect(avgStyle.backgroundColor).not.toBe(theme.semantic.action);
    expect(expStyle.backgroundColor).toBe(theme.semantic.score);
    // The same height: the 1pt border is given back from the vertical padding.
    expect((avgStyle.paddingVertical as number) + (avgStyle.borderWidth as number)).toBe(
      expStyle.paddingVertical,
    );
    const avgText = view.getByText('SN AVG 8.7', { includeHiddenElements: true });
    expect(StyleSheet.flatten(avgText.props.style).color).toBe(theme.semantic.score);
    expect(avgText.props.allowFontScaling).toBe(false);
    expect(avgText.props.numberOfLines).toBe(1);
  });

  it.each([320, 360])('fits a three-across tile at %ipt, never the full poster width', (width) => {
    // Inter Medium 12pt with the caption's 0.2 tracking: about 6.6pt a glyph for the
    // widest badge, `SN AVG 10.0`, so about 73pt of text and 83pt of badge with its padding
    // and border, against the 84pt a 92pt tile (320pt) or 105pt tile (360pt) leaves inside
    // its 4pt insets.
    const tile = (width - 2 * theme.layout.gutter - 2 * theme.layout.posterGrid.gap) / 3;
    const badge = seasonAverageBadgeText(10).length * 6.6 + 2 * theme.space[1] + 2;
    expect(badge).toBeLessThan(tile - 2 * theme.space[1]);
  });

  it('is sized by its text and positioned in the corner, never stretched across the tile', async () => {
    const view = await render(<PosterGrid tiles={tiles} onPressTile={() => {}} />);
    const style = StyleSheet.flatten(
      view.getByTestId('poster-average-pill', { includeHiddenElements: true }).props.style,
    ) as ViewStyle;
    expect(style.position).toBe('absolute');
    expect(style.left).toBeUndefined();
    expect(style.width).toBeUndefined();
    expect(style.right).toBe(topScores ? 5 : theme.space[1]);
    expect(topScores ? style.top : style.bottom).toBe(topScores ? 5 : theme.space[1]);
  });

  it('says it is an average, of how many seasons, before the number', async () => {
    const view = await render(<PosterGrid tiles={tiles} onPressTile={() => {}} />);
    expect(view.getByLabelText('Barry, average of 3 ranked seasons, scored 8.7 out of 10')).toBeTruthy();
    expect(view.getByLabelText('Severance, scored 9.5 out of 10')).toBeTruthy();
  });
});

/**
 * **A season average is said in one order everywhere** (design-system v3 A.2 #18):
 * `[name, ]Season average, X out of 10`. It was that on the wall, `name, season average, X`
 * in a Collection row, and `X out of 10, season average` in the ranked-titles sheet.
 */
describe('seasonAverageLabel', () => {
  it('says what the number is, then the number, with the name first only when given', () => {
    expect(seasonAverageLabel(9.4)).toBe('Season average, 9.4 out of 10');
    expect(seasonAverageLabel(9.4, 'Barry')).toBe('Barry, season average, 9.4 out of 10');
  });

  it('is what a pressable badge says by default', async () => {
    const view = await render(<SeasonAverageBadge score={8.5} onPress={() => {}} />);
    expect(view.getByRole('button', { name: 'Season average, 8.5 out of 10' })).toBeTruthy();
  });
});

const honeyIt = process.env.EXPO_PUBLIC_BINGD_HONEY === '1' ? it : it.skip;
describe('Honey collection tiles', () => {
  honeyIt('put the score upper right, 5pt in, and speak only a real rank', async () => {
    const corner: PosterTile[] = [
      { id: 'h', title: 'Heat', year: 1995, score: 8.5, bucket: 'loved', scoreCorner: true, rankedPosition: 2 },
    ];
    const view = await render(<PosterGrid tiles={corner} onPressTile={() => {}} />);
    const pill = StyleSheet.flatten(
      view.getByTestId('poster-score-pill', { includeHiddenElements: true }).props.style,
    );
    expect(pill).toMatchObject({ top: 5, right: 5, backgroundColor: theme.semantic.score });
    expect(pill.bottom).toBeUndefined();
    expect(view.getByLabelText('Heat, 1995, scored 8.5 out of 10, ranked number 2')).toBeTruthy();
  });
});
