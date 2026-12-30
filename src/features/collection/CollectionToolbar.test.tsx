import { fireEvent, waitFor, within } from '@testing-library/react-native';
import { useState } from 'react';
import { BackHandler, StyleSheet, Text } from 'react-native';

import { expectRowFitsNarrow, naturalWidth } from '@/test-utils/narrow-row';
import { renderWithProviders } from '@/test-utils/render';
import { HONEY } from '@/ui/tokens/wine';
import { theme } from '@/ui/tokens';

import {
  CollectionView,
  initialViewState,
  type CollectionViewState,
} from './CollectionView';
import { COLLECTION_SORT_AXES, sortAxesFor, type CollectionItem, type CollectionSegment } from './filters';

/** Honey (B1225) draws no count for the whole collection: only a filtered one, "2 of 4". */
const HONEY_TOOLBAR = process.env.EXPO_PUBLIC_BINGD_HONEY === '1';

/**
 * **Collection's toolbar** (founder, marquee cohesion sprint, 2026-11-07): the marquee
 * (`Watched ▾`) on the left; Filters and Grid / List on the right; the count under them
 * with `My lists ›` beside it. All of it heads the list, so it scrolls with the titles.
 *
 * Filters opens one sheet with two parts. Sort applies on the press, as the old sort
 * menu did, and stays open so a second press reverses; the filters keep their Apply and
 * Clear all, because they always waited for Apply.
 */

const item = (n: number, overrides: Partial<CollectionItem> = {}): CollectionItem => ({
  mediaItemId: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
  title: `Film ${String(n).padStart(2, '0')}`,
  seriesTitle: null,
  kind: 'movie',
  year: 2000 + n,
  posterPath: null,
  genres: n % 2 === 0 ? ['Drama'] : ['Comedy'],
  language: 'en',
  runtimeMinutes: 90,
  score: 10 - n,
  bucket: 'loved',
  watchedOn: null,
  addedAt: new Date(Date.UTC(2020, 0, n)).toISOString(),
  ...overrides,
});

const ITEMS = [item(1), item(2), item(3), item(4)];

/** The view with its state held, as Collection holds it. */
function Harness({
  items = ITEMS,
  segment = 'watched',
  initial,
  onState,
  isFocused,
}: {
  items?: CollectionItem[];
  segment?: CollectionSegment;
  initial?: Partial<CollectionViewState>;
  onState?: (state: CollectionViewState) => void;
  isFocused?: () => boolean;
}) {
  const [state, setState] = useState<CollectionViewState>({ ...initialViewState(), mode: 'list', ...initial });
  return (
    <CollectionView
      items={items}
      segment={segment}
      state={state}
      onChange={(next) => {
        onState?.(next);
        setState(next);
      }}
      onPressItem={() => {}}
      empty={<Text>Empty here</Text>}
      countAccessory={<Text>My lists link</Text>}
      title={<Text>Watched marquee</Text>}
      lead={<Text>A prompt card</Text>}
      isFocused={isFocused}
    />
  );
}

const draw = (props: React.ComponentProps<typeof Harness> = {}) =>
  renderWithProviders(<Harness {...props} />);

/** What is behind an open sheet, which the screen reader (and so the query) is kept from. */
const BEHIND = { includeHiddenElements: true } as const;


describe('the toolbar', () => {
  it('is the marquee, one Filters action and a two-glyph view control, nothing else', async () => {
    const view = await draw();
    const bar = view.getByTestId('collection-toolbar');

    expect(within(bar).getByText('Watched marquee')).toBeTruthy();
    // Icon-only since FU1113-B: the word is spoken, never printed.
    expect(within(bar).queryByText(/^Filters/)).toBeNull();
    expect(within(bar).getByTestId('collection-filter-sort')).toBeTruthy();
    expect(within(bar).getAllByRole('radio').map((cell) => cell.props.accessibilityLabel)).toEqual([
      'Poster view',
      'List view',
    ]);
    expect(within(bar).getAllByRole('button')).toHaveLength(1);
    // The order in force is not printed beside Filters any more: the sheet names it.
    expect(view.queryByText(/Rating/)).toBeNull();
    expect(view.queryByText('Filter & Sort')).toBeNull();
  });

  it('says the order in force to a screen reader, and marks Filters selected only when on', async () => {
    const view = await draw();
    const action = view.getByTestId('collection-filter-sort');
    expect(action.props.accessibilityLabel).toBe(
      'Filters and sort. Sorted by Rating, highest first. No filters',
    );
    expect(action.props.accessibilityState).toMatchObject({ selected: false });
    const size = StyleSheet.flatten(
      typeof action.props.style === 'function' ? action.props.style({ pressed: false }) : action.props.style,
    );
    expect(size.width).toBe(theme.layout.minTapTarget);
    expect(size.height).toBe(theme.layout.minTapTarget);
  });

  /**
   * FU1113-C: one `BrowseControlsRow`. The tools never wrap and never shrink — every cell
   * keeps its 44pt target — and the marquee's side is what gives way on a narrow phone.
   */
  it('keeps the tools on one line and lets the marquee side give way', async () => {
    const view = await draw();
    const bar = view.getByTestId('collection-toolbar');
    expect(within(bar).getByText('Watched marquee')).toBeTruthy();
    if (HONEY) {
      // The new layout at this suite's enlarged text (fontScale 2) reflows: the tools keep
      // one line of their own and the marquee keeps its natural width (§65 QA).
      expect(StyleSheet.flatten(bar.props.style)).toMatchObject({ flexDirection: 'row', flexWrap: 'wrap' });
    } else {
      expect(StyleSheet.flatten(bar.props.style)).toMatchObject({ flexDirection: 'row', flexWrap: 'nowrap' });
      expect(StyleSheet.flatten(view.getByTestId('collection-toolbar-leading').props.style)).toMatchObject({
        flexShrink: 1,
        minWidth: 0,
      });
    }
    const tools = view.getByTestId('collection-toolbar-trailing');
    expect(StyleSheet.flatten(tools.props.style)).toMatchObject({ flexWrap: 'nowrap', flexShrink: 0 });
    // The Filters & Sort icon first, then Poster / List on the right gutter (founder QA
    // 11-14 §5; was the toggle first); no third button.
    expect(within(tools).getByTestId('collection-view-mode')).toBeTruthy();
    expect(within(tools).getByTestId('collection-filter-sort')).toBeTruthy();
    const json = JSON.stringify(view.toJSON());
    expect(json.indexOf('collection-filter-sort')).toBeLessThan(json.indexOf('collection-view-mode'));
  });

  it('heads the list: marquee, then the cards, then the count', async () => {
    const view = await draw();
    const heads = HONEY_TOOLBAR
      ? ['Watched marquee', 'A prompt card']
      : ['Watched marquee', 'A prompt card', '4 titles'];
    const order = heads.map((text) =>
      view.toJSON() ? JSON.stringify(view.toJSON()).indexOf(text) : -1,
    );
    expect(order.every((at) => at >= 0)).toBe(true);
    expect([...order].sort((x, y) => x - y)).toEqual(order);
    if (HONEY_TOOLBAR) {
      // Honey: the marquee, then the cards, and no count for the whole collection.
      expect(view.queryByTestId('collection-count')).toBeNull();
      expect(view.queryByText('4 titles')).toBeNull();
    }
  });

  it('draws the shared ViewModeToggle: each cell a 44pt target, the chosen one sunken', async () => {
    const view = await draw();
    for (const name of ['Poster view', 'List view']) {
      const cell = view.getByRole('radio', { name });
      const style = StyleSheet.flatten(
        typeof cell.props.style === 'function' ? cell.props.style({ pressed: false }) : cell.props.style,
      );
      // A real 44 × 44 target (Codex review, #288): no slop, the pill drawn inside it.
      expect(style.width).toBe(theme.layout.minTapTarget);
      expect(style.height).toBe(theme.layout.minTapTarget);
      expect(cell.props.hitSlop).toBeUndefined();
    }
    expect(
      StyleSheet.flatten(view.getByTestId('collection-view-mode-list-segment').props.style).backgroundColor,
    ).toBe(theme.surface.sunken);
    expect(view.getByRole('radio', { name: 'List view' }).props.accessibilityState).toMatchObject({
      selected: true,
    });
  });

  it('switches Grid and List and keeps the choice', async () => {
    const seen: CollectionViewState[] = [];
    const view = await draw({ onState: (state) => seen.push(state) });
    await fireEvent.press(view.getByRole('radio', { name: 'Poster view' }));
    expect(seen.at(-1)?.mode).toBe('poster');
    expect(view.getByRole('radio', { name: 'Poster view' }).props.accessibilityState).toMatchObject({
      selected: true,
    });
  });

  it('puts the count and the lists link on one row', async () => {
    const view = await draw();
    if (HONEY_TOOLBAR) {
      // Honey: no count for the whole collection, and the lists link still drawn.
      expect(view.queryByTestId('collection-count')).toBeNull();
    } else {
      expect(view.getByTestId('collection-count').props.children).toBe('4 titles');
    }
    expect(view.getByText('My lists link')).toBeTruthy();
  });

  it('keeps the marquee, the cards and the lists link above an empty collection', async () => {
    const view = await draw({ items: [] });
    expect(view.getByText('Empty here')).toBeTruthy();
    expect(view.getByText('My lists link')).toBeTruthy();
    expect(view.getByText('Watched marquee')).toBeTruthy();
    expect(view.getByText('A prompt card')).toBeTruthy();
    // Nothing to filter: no tools.
    expect(view.queryByText(/^Filters/)).toBeNull();
  });
});

describe('the Filter and sort sheet', () => {
  const openSheet = async (props: React.ComponentProps<typeof Harness> = {}) => {
    const view = await draw(props);
    await fireEvent.press(view.getByTestId('collection-filter-sort'));
    // P17: the inline panel opens with its sections closed; Sort is the 44pt row at its head.
    if (HONEY) await fireEvent.press(await waitFor(() => view.getByTestId('inline-sort-row')));
    await waitFor(() => expect(view.getByTestId('collection-sort-section')).toBeTruthy());
    return view;
  };

  it('has a Sort part and a Filter part, Sort first', async () => {
    const view = await openSheet();
    if (HONEY) {
      const facet = StyleSheet.flatten(view.getByTestId('inline-facet-genre').props.style);
      expect(facet).toMatchObject({ flexGrow: 1, borderRadius: theme.radius.control });
      expect(StyleSheet.flatten(view.getByTestId('inline-sort-row').props.style).borderRadius).toBe(theme.radius.full);
      expect(view.getByTestId('inline-filters')).toBeTruthy();
      const json = JSON.stringify(view.toJSON());
      expect(json.indexOf('inline-sort-row')).toBeLessThan(json.indexOf('inline-filter-summary'));
      expect(StyleSheet.flatten(view.getByTestId('inline-sort-row').props.style).minHeight).toBe(
        theme.layout.minTapTarget,
      );
      expect(StyleSheet.flatten(view.getByTestId('inline-filter-summary').props.style)).toMatchObject({
        flexDirection: 'row',
        justifyContent: 'center',
      });
      return;
    }
    const headers = view.getAllByRole('header').map((node) => node.props.children);
    expect(headers.indexOf('Sort')).toBeGreaterThanOrEqual(0);
    expect(headers.indexOf('Filter')).toBeGreaterThan(headers.indexOf('Sort'));
    if (HONEY) expect(view.getByTestId('inline-filters')).toBeTruthy();
    else expect(view.getByLabelText('Filter and sort your collection')).toBeTruthy();
  });

  it('scrolls Sort and Filter together, so neither can take the other\u2019s height', async () => {
    const view = await openSheet();
    if (HONEY) {
      // P17: one section open at a time, so neither can take the other's height; a long one
      // scrolls in its own bounded box, and Reset / Apply stay below it.
      await fireEvent.press(view.getByLabelText('Genre, 0 selected'));
      expect(view.queryByTestId('collection-sort-section')).toBeNull();
      const options = view.getByTestId('collection-filter-scroll');
      expect(within(options).getByRole('checkbox', { name: 'Drama, 2' })).toBeTruthy();
      expect(StyleSheet.flatten(options.props.style).maxHeight).toBeLessThanOrEqual(216);
      expect(within(options).queryByText('Apply')).toBeNull();
      const actions = view.getByTestId('inline-filter-actions');
      expect(within(actions).getByText('Reset')).toBeTruthy();
      expect(within(actions).getByText('Apply')).toBeTruthy();
      return;
    }
    const scroller = view.getByTestId('collection-filter-scroll');
    expect(within(scroller).getByTestId('collection-sort-section')).toBeTruthy();
    if (HONEY) await fireEvent.press(view.getByLabelText('Genre, 0 selected'));
    expect(within(scroller).getByRole('checkbox', { name: 'Drama, 2' })).toBeTruthy();
    // Free to shrink inside the sheet's cap; the footer stays outside the scroller.
    expect(StyleSheet.flatten(scroller.props.style).flexShrink).toBe(1);
    expect(within(scroller).queryByText('Apply')).toBeNull();
    expect(view.getByText('Apply')).toBeTruthy();
  });

  it('offers the sort choices this segment has, Rating first on Watched', async () => {
    const watchedView = await openSheet();
    const offered = within(watchedView.getByTestId('collection-sort-section'))
      .getAllByRole('radio')
      .map((radio) => radio.props.accessibilityLabel.split(',')[0]);
    expect(offered).toEqual(sortAxesFor('watched', { runtime: true }).map((spec) => spec.label));
  });

  it('offers no Rating on the Watchlist, which has no scores', async () => {
    const listView = await openSheet({ segment: 'watchlist', items: ITEMS.map((one) => ({ ...one, score: null })) });
    const labels = within(listView.getByTestId('collection-sort-section'))
      .getAllByRole('radio')
      .map((radio) => radio.props.accessibilityLabel.split(',')[0]);
    expect(labels).not.toContain(COLLECTION_SORT_AXES.rating.label);
    expect(labels[0]).toBe(COLLECTION_SORT_AXES.added.label);
  });

  it('applies a sort on the press, stays open, and reverses on a second press', async () => {
    const seen: CollectionViewState[] = [];
    const view = await openSheet({ onState: (state) => seen.push(state) });
    const section = () => view.getByTestId('collection-sort-section');

    await fireEvent.press(within(section()).getByRole('radio', { name: /^Title/ }));
    // Applied at once, with the sheet still up.
    expect(view.getByTestId('collection-sort-section')).toBeTruthy();
    expect(view.getByTestId('collection-filter-sort', BEHIND).props.accessibilityLabel).toMatch(/Sorted by Title/);

    await fireEvent.press(within(section()).getByRole('radio', { name: /^Title/ }));
    // The sheet shows the order in force: its radio is the selected one.
    expect(
      within(section()).getByRole('radio', { name: /^Title/ }).props.accessibilityState,
    ).toMatchObject({ selected: true });
    expect(seen.map((state) => state.sort)).toEqual([
      { axis: 'title', direction: 'asc' },
      { axis: 'title', direction: 'desc' },
    ]);
  });

  it('keeps filters as drafts until Apply, then says how many are on', async () => {
    const view = await openSheet();
    if (HONEY) await fireEvent.press(view.getByLabelText('Genre, 0 selected'));
    await fireEvent.press(view.getByRole('checkbox', { name: 'Drama, 2' }));
    // Not yet: the wall still holds all four.
    if (HONEY_TOOLBAR) {
      // Honey says so by drawing no count, and no filter is on yet.
      expect(view.queryByTestId('collection-count', BEHIND)).toBeNull();
      expect(view.queryByTestId('collection-filter-sort-count', BEHIND)).toBeNull();
    } else {
      expect(view.getByTestId('collection-count', BEHIND).props.children).toBe('4 titles');
    }

    await fireEvent.press(view.getByText('Apply'));
    await waitFor(() => expect(view.getByTestId('collection-count', BEHIND).props.children).toBe('2 of 4'));
    // On: the glyph's count bubble shows how many, in Maroon (FU1113-B).
    const count = view.getByTestId('collection-filter-sort-count', BEHIND);
    expect(StyleSheet.flatten(count.props.style).backgroundColor).toBe(theme.semantic.action);
    expect(within(count).getByText('1', BEHIND)).toBeTruthy();
    expect(view.getByTestId('collection-filter-sort', BEHIND).props.accessibilityLabel).toMatch(/1 filter on$/);
    expect(view.getByTestId('collection-filter-sort', BEHIND).props.accessibilityState).toMatchObject({
      selected: true,
    });
  });

  it('clears the filters with Clear all and Apply, leaving the sort alone', async () => {
    const view = await openSheet({
      initial: {
        filters: { ...initialViewState().filters, genres: ['Drama'] },
        sort: { axis: 'title', direction: 'asc' },
      },
    });
    if (HONEY_TOOLBAR) {
      // Honey: filtered, the count is drawn; cleared, it is not.
      expect(view.getByTestId('collection-count', BEHIND).props.children).toBe('2 of 4');
    }
    // P17: the compact panel's Reset; the sheet's Clear all.
    await fireEvent.press(view.getByText(HONEY ? 'Reset' : 'Clear all'));
    await fireEvent.press(view.getByText('Apply'));
    if (HONEY_TOOLBAR) {
      await waitFor(() => expect(view.queryByTestId('collection-count', BEHIND)).toBeNull());
    } else {
      await waitFor(() => expect(view.getByTestId('collection-count', BEHIND).props.children).toBe('4 titles'));
    }
    expect(view.queryByTestId('collection-filter-sort-count', BEHIND)).toBeNull();
    expect(view.getByTestId('collection-filter-sort', BEHIND).props.accessibilityLabel).toMatch(/Sorted by Title.*No filters$/);
  });

  it('reshuffles from Shuffle pressed again, closes the sheet, and has no toolbar button', async () => {
    const seen: CollectionViewState[] = [];
    const view = await openSheet({
      initial: { sort: { axis: 'shuffle', direction: 'desc' } },
      onState: (state) => seen.push(state),
    });
    expect(view.queryByTestId('collection-reshuffle', BEHIND)).toBeNull();
    await fireEvent.press(
      within(view.getByTestId('collection-sort-section')).getByRole('radio', { name: 'Shuffle' }),
    );
    expect(seen.at(-1)?.seed).toBeGreaterThan(1);
    await waitFor(() => expect(view.queryByTestId('collection-sort-section')).toBeNull());
    expect(view.queryByTestId('collection-reshuffle')).toBeNull();
  });
});

describe('the sort in force', () => {
  it('keeps the full name in the sheet and in what a screen reader hears', async () => {
    const view = await draw({ initial: { sort: { axis: 'watched', direction: 'desc' } } });
    await fireEvent.press(view.getByTestId('collection-filter-sort'));
    if (HONEY) {
      // P17: the panel's Sort row names the order in force before it is opened.
      const row = await waitFor(() => view.getByTestId('inline-sort-row'));
      expect(row.props.accessibilityLabel).toBe('Sort. Recently watched, newest first');
      expect(within(row).getByTestId('inline-sort-value')).toHaveTextContent('Recently watched');
      await fireEvent.press(row);
    }
    await waitFor(() => expect(view.getByTestId('collection-sort-section')).toBeTruthy());
    expect(view.getByTestId('collection-filter-sort', BEHIND).props.accessibilityLabel).toMatch(
      /Sorted by Recently watched, newest first/,
    );
    const offered = within(view.getByTestId('collection-sort-section'))
      .getAllByRole('radio')
      .map((radio) => radio.props.accessibilityLabel.split(',')[0]);
    expect(offered).toContain('Recently watched');
    expect(offered).not.toContain('Recent');
  });
});

describe('the trailing order with a filter on', () => {
  it('keeps the view toggle rightmost when Filters shows a count', async () => {
    const view = await draw({ initial: { filters: { ...initialViewState().filters, genres: ['Drama'] } } });
    const tools = view.getByTestId('collection-toolbar-trailing');
    expect(within(tools).getByTestId('collection-filter-sort-count', BEHIND)).toBeTruthy();
    const json = JSON.stringify(view.toJSON());
    expect(json.indexOf('collection-filter-sort')).toBeLessThan(json.indexOf('collection-view-mode'));
    // No Clear all on Collection: that is For You's alone.
    expect(within(tools).getAllByRole('button')).toHaveLength(1);
  });
});

describe('at 320pt and the largest text size (C9)', () => {
  // QA 11-14 §5: the same three targets, Filters first and the toggle rightmost (was the
  // toggle first). Swapping them changes no width, so the room is what it was.
  it('keeps the marquee, Filters and the view toggle on one line, each a 44pt target', async () => {
    const view = await draw();
    const { room, targets } = expectRowFitsNarrow(view.getByTestId, 'collection-toolbar');
    expect(targets.map((target) => target.label)).toEqual([
      'Filters and sort. Sorted by Rating, highest first. No filters',
      'Poster view',
      'List view',
    ]);
    // Room for the marquee's word beside them, before it has to truncate.
    expect(room).toBeGreaterThan(naturalWidth(view.getByTestId('collection-filter-sort'), 2) * 3);
  });
});

/**
 * **The compact in-page panel** (P17-4, new layout): one 44pt Sort row, one centred row of
 * filter summaries, one section open at a time, even Reset / Apply, and no Cancel row: a
 * touch outside and Android Back close it, and both discard the draft.
 */
(HONEY ? describe : describe.skip)('the inline panel (P17-4)', () => {
  type Handler = Parameters<typeof BackHandler.addEventListener>[1];
  const backHandlers: Handler[] = [];
  let backSpy: jest.SpyInstance;
  beforeEach(() => {
    backHandlers.length = 0;
    backSpy = jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_, handler) => {
      backHandlers.push(handler);
      return {
        remove: () => {
          const at = backHandlers.indexOf(handler);
          if (at >= 0) backHandlers.splice(at, 1);
        },
      };
    });
  });
  afterEach(() => backSpy.mockRestore());
  /** Android Back as the platform runs it: the newest handler first, until one says handled. */
  const pressBack = () =>
    [...backHandlers].reverse().some((handler) => (handler as () => boolean | null | undefined)() === true);
  const openPanel = async (props: React.ComponentProps<typeof Harness> = {}) => {
    const view = await draw(props);
    await fireEvent.press(view.getByTestId('collection-filter-sort'));
    await waitFor(() => expect(view.getByTestId('inline-filters')).toBeTruthy());
    return view;
  };

  it('has no Cancel row, and Reset and Apply share one row at equal widths', async () => {
    const view = await openPanel();
    expect(view.queryByText('Cancel')).toBeNull();
    expect(view.queryByLabelText('Close filters')).toBeNull();
    const actions = view.getByTestId('inline-filter-actions');
    expect(StyleSheet.flatten(actions.props.style).flexDirection).toBe('row');
    const cells = actions.props.children as { props: { style: unknown } }[];
    expect(cells).toHaveLength(2);
    for (const cell of cells) expect(StyleSheet.flatten(cell.props.style as never)).toMatchObject({ flex: 1 });
    expect(within(actions).getByText('Reset')).toBeTruthy();
    expect(within(actions).getByText('Apply')).toBeTruthy();
  });

  it('opens one section at a time, Sort among them, and says each filter in a word', async () => {
    const view = await openPanel();
    const summary = () => view.getByTestId('inline-facet-genre');
    expect(summary().props.accessibilityValue).toEqual({ text: 'Any' });
    await fireEvent.press(summary());
    await fireEvent.press(view.getByRole('checkbox', { name: 'Drama, 2' }));
    expect(summary().props.accessibilityValue).toEqual({ text: 'Drama' });
    await fireEvent.press(view.getByRole('checkbox', { name: /^Comedy/ }));
    // A multi-select reads as its first choice and how many more.
    expect(summary().props.accessibilityValue).toEqual({ text: 'Drama +1' });
    expect(summary().props.accessibilityLabel).toBe('Genre, 2 selected');
    // Sort opens in Genre's place, never beside it.
    await fireEvent.press(view.getByTestId('inline-sort-row'));
    expect(view.getByTestId('collection-sort-section')).toBeTruthy();
    expect(view.queryByRole('checkbox', { name: 'Drama, 2' })).toBeNull();
    expect(view.getByTestId('inline-sort-row').props.accessibilityState).toMatchObject({ expanded: true });
    // And the draft held across the switch.
    expect(summary().props.accessibilityValue).toEqual({ text: 'Drama +1' });
  });

  it('closes on a touch outside it and discards the draft; a touch inside keeps it', async () => {
    const seen: CollectionViewState[] = [];
    const view = await openPanel({ onState: (state) => seen.push(state) });
    await fireEvent.press(view.getByTestId('inline-facet-genre'));
    const drama = view.getByRole('checkbox', { name: 'Drama, 2' });
    // A touch that begins in the panel bubbles to the page with the same native event.
    const inside = { nativeEvent: { timestamp: 1, identifier: 0, pageX: 10, pageY: 10 } };
    await fireEvent(view.getByTestId('inline-filters'), 'touchStart', inside);
    await fireEvent(view.getByTestId('inline-filters').parent!, 'touchStart', inside);
    await fireEvent.press(drama);
    expect(view.getByTestId('inline-filters')).toBeTruthy();
    // Anywhere else on the page: a title row below the panel.
    const row = view.getAllByText(/^Film/, BEHIND)[0]!;
    await fireEvent(row, 'touchStart', { nativeEvent: { timestamp: 2, identifier: 0, pageX: 10, pageY: 500 } });
    await waitFor(() => expect(view.queryByTestId('inline-filters')).toBeNull());
    expect(seen).toEqual([]);
    // Reopened, the panel holds what was applied, not the abandoned draft.
    await fireEvent.press(view.getByTestId('collection-filter-sort'));
    expect(view.getByTestId('inline-facet-genre').props.accessibilityValue).toEqual({ text: 'Any' });
  });

  it('toggles closed from its own button, which a touch on is not an outside one', async () => {
    const view = await openPanel();
    const button = view.getByTestId('collection-filter-sort');
    const touch = { nativeEvent: { timestamp: 3, identifier: 0, pageX: 300, pageY: 20 } };
    await fireEvent(button.parent!, 'touchStart', touch);
    await fireEvent.press(button);
    await waitFor(() => expect(view.queryByTestId('inline-filters')).toBeNull());
  });

  it('closes on Android Back while this screen is on top, and leaves Back alone when covered', async () => {
    let focused = true;
    const view = await openPanel({ isFocused: () => focused });
    focused = false;
    expect(pressBack()).toBe(false);
    expect(view.getByTestId('inline-filters')).toBeTruthy();
    focused = true;
    expect(pressBack()).toBe(true);
    await waitFor(() => expect(view.queryByTestId('inline-filters')).toBeNull());
    // Closed, it holds Back no longer.
    expect(pressBack()).toBe(false);
  });
});
