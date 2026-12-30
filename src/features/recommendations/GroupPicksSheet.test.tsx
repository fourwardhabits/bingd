import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { Alert, StyleSheet } from 'react-native';

import { parentView, searchFieldSite, type Host } from '@/test-utils/hit-rect';
import { renderWithProviders } from '@/test-utils/render';
import { emptyFilters } from '@/features/collection/filters';
import { HONEY } from '@/ui/tokens/wine';

import { GroupPicksSheet, type GroupPicksSheetProps } from './GroupPicksSheet';

jest.mock('@/features/collection/use-score', () => ({
  useMyScores: () => ({ data: new Map([['m2', { score: 7.6, bucket: 'loved' }]]) }),
}));

/**
 * The Group Picks flow: choose people, get a list, and everything the list may and
 * may not say.
 *
 * The RPC is stood in for (group-picks.test.mjs is where the real arithmetic is
 * exercised against the real policies), so what this file owns is the sheet's side of
 * the contract: the picker step, the reasons, the displayed number being the viewer’s
 * score and never the group’s, filters that stay local and never re-run the
 * expensive call, and the analytics vocabulary carrying counts rather than people.
 */

const mockPush = jest.fn();
const mockTrack = jest.fn();
const mockSetWatchlist = jest.fn(async (_args: unknown) => ({ outcome: 'ok' as const }));
const mockRpc = jest.fn();

let mockRpcResults: Record<string, unknown> = {};
let mockFollowRows: unknown[] = [];
let mockMediaRows: unknown[] = [];

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, replace: () => {}, back: () => {} }),
  // The sheet registers no Back listener of its own; the page's is focus-scoped (BI3).
  useFocusEffect: () => {},
}));

jest.mock('@/lib/analytics', () => ({
  ...jest.requireActual('@/lib/analytics'),
  track: (event: unknown) => mockTrack(event),
}));

jest.mock('@/features/collection/writes', () => ({
  newOperationId: () => 'op-1',
  mustReconcile: () => false,
  setWatchlist: (args: unknown) => mockSetWatchlist(args),
}));

jest.mock('@/features/collection/invalidate', () => ({
  invalidateAfterWatchlistChange: () => {},
}));

/**
 * The watchlist as `useWatchlist` answers it: read, settled and empty unless a test says
 * otherwise (L1l — a bookmark decides only from a settled read, so the stand-in says so).
 */
const settledWatchlist = (): Record<string, unknown> => ({
  data: [],
  isSuccess: true,
  isError: false,
  isFetching: false,
  refetch: jest.fn(),
});
let mockWatchlist: Record<string, unknown> = {};
jest.mock('@/features/collection/use-collection', () => ({
  ...jest.requireActual('@/features/collection/use-collection'),
  useWatchlist: () => mockWatchlist,
}));

jest.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: (name: string, args: unknown) => {
      mockRpc(name, args);
      const result = mockRpcResults[name];
      if (result instanceof Promise) return result;
      return Promise.resolve({ data: result ?? null, error: null });
    },
    from: (table: string) => {
      const chain = {
        select: () => chain,
        eq: () => chain,
        gt: () => chain,
        in: () => chain,
        limit: () => chain,
        order: () => chain,
        then: (resolve: (value: unknown) => unknown) =>
          resolve({
            data:
              table === 'follows' ? mockFollowRows : table === 'media_items' ? mockMediaRows : [],
            error: null,
          }),
      };
      return chain;
    },
  },
}));

const followRow = (id: string, username: string, name: string) => ({
  follower_id: 'viewer-1',
  followee_id: id,
  followee: { id, username, display_name: name, avatar_path: null, status: 'active' },
});

const mediaRow = (
  id: string,
  title: string,
  { genre = 'Comedy', year = '2020-01-01' }: { genre?: string; year?: string } = {},
) => ({
  id,
  title,
  release_date: year,
  poster_path: null,
  kind: 'movie',
  genres: [genre],
  original_language: 'en',
  popularity: 10,
});

const pickRow = (id: string, groupScore: number, over: Record<string, unknown> = {}) => ({
  media_item_id: id,
  saved_count: 0,
  watched_count: 0,
  rewatch: false,
  source: 'group',
  group_score: groupScore,
  community_score: null,
  ...over,
});

const props = () => ({
  viewerId: 'viewer-1',
  medium: 'movies' as 'movies' | 'tv',
  onClose: jest.fn(),
});

/** Renders, selects Abby and John, and asks for picks. */
const openResults = async (
  sheetProps: ReturnType<typeof props> & Partial<GroupPicksSheetProps> = props(),
) => {
  await renderWithProviders(<GroupPicksSheet {...sheetProps} />);
  await screen.findByLabelText('Abby, @abby');
  await fireEvent.press(screen.getByLabelText('Abby, @abby'));
  await fireEvent.press(screen.getByLabelText('John, @john'));
  await fireEvent.press(screen.getByText('Get picks for 3'));
  return sheetProps;
};

beforeEach(() => {
  mockWatchlist = settledWatchlist();
  mockPush.mockReset();
  mockTrack.mockReset();
  mockRpc.mockReset();
  mockSetWatchlist.mockClear();
  mockFollowRows = [
    followRow('u-abby', 'abby', 'Abby'),
    followRow('u-john', 'john', 'John'),
    followRow('u-maria', 'maria', 'Maria'),
  ];
  mockMediaRows = [
    mediaRow('m1', 'Game Night', { genre: 'Comedy', year: '2018-02-01' }),
    mediaRow('m2', 'The Menu', { genre: 'Horror', year: '2022-11-01' }),
    mediaRow('m3', 'Palm Springs', { genre: 'Comedy', year: '2019-07-01' }),
    mediaRow('m4', 'Wave of Now', { genre: 'Drama', year: '2021-03-01' }),
  ];
  mockRpcResults = {
    group_picks: {
      status: 'ok',
      effective_member_count: 3,
      picks: [
        pickRow('m1', 0.8, { saved_count: 3, source: 'saved', community_score: 8.4 }),
        pickRow('m2', 0.5),
        pickRow('m3', 0.45, {
          rewatch: true,
          watched_count: 1,
          source: 'rewatch',
          community_score: 8.3,
        }),
        pickRow('m4', 0.15, { source: 'trending' }),
      ],
    },
  };
});

describe('choosing the group', () => {
  it('pins the reader and asks who is watching', async () => {
    await renderWithProviders(<GroupPicksSheet {...props()} />);
    expect(screen.getByText("Who's watching?")).toBeTruthy();

    const you = await screen.findByLabelText('You');
    expect(you.props.accessibilityState.checked).toBe(true);
    expect(you.props.accessibilityState.disabled).toBe(true);
  });

  it('is headed Group Recommendations, and says what it does before asking who is in it', async () => {
    /**
     * **The founder's first-screen finding** (physical QA, 2026-09-08): the sheet opened on
     * a title, a question and a list of faces, assuming the reader knew what it does. One
     * sentence, above the question and not in place of it.
     *
     * **Group Recommendations** (title-page sprint, 2026-11-06), after Group Picks and Watch
     * Together, with the founder's sentence, which names no medium.
     */
    await renderWithProviders(<GroupPicksSheet {...props()} />);

    expect(screen.getByText('Group Recommendations')).toBeTruthy();
    for (const old of ['Group Picks', 'Watch Together']) {
      expect(screen.queryByText(old)).toBeNull();
    }
    expect(
      screen.getByText('Choose who’s watching, and get recommendations based on everyone’s tastes.'),
    ).toBeTruthy();
    // The instruction for the control underneath survives it.
    expect(screen.getByText("Who's watching?")).toBeTruthy();
  });

  /**
   * **One scroller above the action** (independent review 2, 2026-11-06): at a large text
   * size on a short phone the heading and sentence crowded a bounded list of rows down to
   * nothing and pushed the action out of the sheet. The intro and the rows scroll together
   * and give way first; the action is outside them.
   */
  it('scrolls the intro and the rows together, and keeps the action outside them', async () => {
    await renderWithProviders(<GroupPicksSheet {...props()} />);
    await waitFor(() => expect(screen.getByText('Abby')).toBeTruthy());

    const choosing = screen.getByTestId('group-choosing');
    expect(StyleSheet.flatten(choosing.props.style)).toMatchObject({ flexShrink: 1 });
    // Everything a reader chooses with is inside it…
    expect(within(choosing).getByText('Group Recommendations')).toBeTruthy();
    expect(within(choosing).getByText('Abby')).toBeTruthy();
    // …and the action is not.
    expect(within(choosing).queryByRole('button', { name: /get picks/i })).toBeNull();
    expect(screen.getByRole('button', { name: /get picks/i })).toBeTruthy();
  });

  it('says the same sentence when it was opened from the TV wall', async () => {
    // It promises no medium, so it is true over a list of series too. The wall still
    // decides what the server is asked for.
    await renderWithProviders(<GroupPicksSheet {...props()} medium="tv" />);

    expect(
      screen.getByText('Choose who’s watching, and get recommendations based on everyone’s tastes.'),
    ).toBeTruthy();
    expect(screen.queryByText(/movies/)).toBeNull();
  });

  it('asks for a second person rather than offering to work for one', async () => {
    /**
     * **`Get picks for 1` read as broken** (founder, physical QA, 2026-09-08).
     *
     * The reader is in seat one from the moment the sheet opens, so the disabled button
     * offered to do the thing, for the number of people currently chosen, and refused —
     * which looks like a bug rather than an unmet requirement, and leaves the rule to be
     * inferred from a greyed-out number.
     *
     * The rule itself is untouched: two people, `GROUP_PICKS_MIN_MEMBERS`, exactly as
     * `selected.size === 0` enforced before it had a name.
     */
    await renderWithProviders(<GroupPicksSheet {...props()} />);
    await screen.findByLabelText('Abby, @abby');

    const cta = screen.getByRole('button', { name: 'Add someone to get picks' });
    expect(cta.props.accessibilityState.disabled).toBe(true);
    // The number that looked like a promise is gone from the disabled state entirely.
    expect(screen.queryByText('Get picks for 1')).toBeNull();

    await fireEvent.press(screen.getByLabelText('Abby, @abby'));
    const armed = screen.getByRole('button', { name: 'Get picks for 2' });
    expect(armed.props.accessibilityState.disabled).toBe(false);
    expect(screen.queryByText('Add someone to get picks')).toBeNull();
  });

  it('goes back to asking if the group falls below two again', async () => {
    // Deselecting is the same state arrived at from the other direction, and a label
    // computed at mount rather than from the current size would miss it.
    await renderWithProviders(<GroupPicksSheet {...props()} />);
    await screen.findByLabelText('Abby, @abby');

    await fireEvent.press(screen.getByLabelText('Abby, @abby'));
    expect(screen.getByText('Get picks for 2')).toBeTruthy();

    await fireEvent.press(screen.getByLabelText('Abby, @abby'));
    expect(screen.getByRole('button', { name: 'Add someone to get picks' })).toBeTruthy();
  });

  it('counts the reader in the button label', async () => {
    await renderWithProviders(<GroupPicksSheet {...props()} />);
    await screen.findByLabelText('Abby, @abby');
    await fireEvent.press(screen.getByLabelText('Abby, @abby'));
    await fireEvent.press(screen.getByLabelText('John, @john'));
    expect(screen.getByText('Get picks for 3')).toBeTruthy();
  });

  it('asks the server for exactly the chosen people and the wall medium', async () => {
    await openResults();
    await waitFor(() => expect(mockRpc).toHaveBeenCalled());
    const [name, args] = mockRpc.mock.calls[0] as [string, Record<string, unknown>];
    expect(name).toBe('group_picks');
    expect((args.p_member_ids as string[]).sort()).toEqual(['u-abby', 'u-john']);
    expect(args.p_medium).toBe('movies');
  });

  it('answers for TV when opened from the TV wall', async () => {
    await openResults({ ...props(), medium: 'tv' as const });
    await waitFor(() => expect(mockRpc).toHaveBeenCalled());
    const [, args] = mockRpc.mock.calls[0] as [string, Record<string, unknown>];
    expect(args.p_medium).toBe('tv');
  });

  it('says so when there is nobody to watch with', async () => {
    mockFollowRows = [];
    await renderWithProviders(<GroupPicksSheet {...props()} />);
    expect(await screen.findByText('Nobody to watch with yet')).toBeTruthy();
    expect(screen.queryByText(/^Get picks/)).toBeNull();
  });
});

/**
 * **The clear button answers 44 × 44 here, and the field has not moved** (A11Y-44,
 * design-system v3 A.2 #11). `SearchField`'s box is now 44pt around the 40pt field it
 * draws; PeoplePicker gives the extra 4pt back from space already around the field (the
 * header's `space[3]` padding above, its own `space[2]` above the people), so the drawn
 * field is where it was. Laid out from the rendered styles (`hit-rect.ts`).
 */
describe('the people search field', () => {
  it('gives Clear a 44pt target and keeps the field where it was', async () => {
    await renderWithProviders(<GroupPicksSheet {...props()} />);
    await waitFor(() => expect(screen.getByText('Abby')).toBeTruthy());
    await fireEvent.changeText(screen.getByPlaceholderText('Search your friends'), 'a');
    const input = screen.getByPlaceholderText('Search your friends') as unknown as Host;
    // input → drawn field → SearchField → PeoplePicker's search → the scroller's content.
    let root = input;
    for (let i = 0; i < 4; i += 1) root = parentView(root);
    const site = searchFieldSite(root, input, 360);

    expect(site.clear.height).toBeGreaterThanOrEqual(44);
    expect(site.clear.width).toBeGreaterThanOrEqual(44);
    expect(site.row.height).toBe(40);
    expect(site.spaceAbove).toBe(12);
    expect(site.spaceBelow).toBe(8);
    expect(site.insideParent).toBe(true);
  });
});

describe('the results', () => {
  it('names the group and counts the picks', async () => {
    await openResults();
    expect(await screen.findByText('Game Night (2018)')).toBeTruthy();
    expect(screen.getByText('You')).toBeTruthy();
    expect(screen.getByText('Abby')).toBeTruthy();
    expect(screen.getByText('John')).toBeTruthy();
    expect(screen.getByText('4 picks')).toBeTruthy();
  });

  it('gives each row its one honest reason', async () => {
    await openResults();
    expect(await screen.findByText('3 people saved this')).toBeTruthy();
    expect(screen.getByText('Fits the group')).toBeTruthy();
    expect(screen.getByText('Worth a rewatch')).toBeTruthy();
    expect(screen.getByText('Trending now')).toBeTruthy();
  });

  it('shows only a personal ranking, even when another viewer has already watched the title', async () => {
    await openResults();
    expect(await screen.findByText('7.6')).toBeTruthy();
    expect(screen.queryByText('8.4')).toBeNull();
    expect(screen.queryByText('8.3')).toBeNull();
    // The internal ranking numbers exist on every pick and must appear nowhere.
    expect(screen.queryByText('0.8')).toBeNull();
    expect(screen.queryByText('0.5')).toBeNull();
    expect(screen.queryByText('0.45')).toBeNull();
  });

  it('opens a row into the title page, closing the sheet first', async () => {
    const sheetProps = await openResults();
    await fireEvent.press(await screen.findByText('Game Night (2018)'));
    expect(sheetProps.onClose).toHaveBeenCalled();
    expect(mockPush).toHaveBeenCalledWith('/title/m1');
  });

  it('saves a pick to the watchlist under the group_picks surface', async () => {
    await openResults();
    await screen.findByText('Game Night (2018)');
    await fireEvent.press(screen.getByLabelText('Add Game Night to your watchlist'));
    await waitFor(() =>
      expect(mockTrack).toHaveBeenCalledWith({
        name: 'watchlist_added',
        props: { surface: 'group_picks' },
      }),
    );
  });

  describe('a bookmark before the watchlist is known (L1l)', () => {
    it('is not offered while the first read is out, and a tap writes nothing', async () => {
      mockWatchlist = {
        ...settledWatchlist(),
        data: undefined,
        isSuccess: false,
        isFetching: true,
      };
      await openResults();
      const add = await screen.findByLabelText('Add Game Night to your watchlist');
      expect(add.props.accessibilityState).toEqual(expect.objectContaining({ disabled: true }));
      await fireEvent.press(add);
      expect(mockSetWatchlist).not.toHaveBeenCalled();
    });

    it('a failed read is asked again, and says so, rather than written past', async () => {
      const refetch = jest.fn();
      mockWatchlist = {
        ...settledWatchlist(),
        data: undefined,
        isSuccess: false,
        isError: true,
        refetch,
      };
      const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
      try {
        await openResults();
        await fireEvent.press(await screen.findByLabelText('Add Game Night to your watchlist'));
        expect(mockSetWatchlist).not.toHaveBeenCalled();
        expect(refetch).toHaveBeenCalledTimes(1);
        expect(alert).toHaveBeenCalledWith(
          'Could not load your watchlist',
          'Check your connection and try again.',
        );
      } finally {
        alert.mockRestore();
      }
    });
  });

  it('lets the count, Filters and Clear all wrap at large text in the new layout (L3l)', async () => {
    await openResults();
    await screen.findByText('Game Night (2018)');
    const row = StyleSheet.flatten(screen.getByTestId('group-picks-count-row').props.style);
    // Wrapping costs nothing when the row fits; the minimal layout keeps its row as it was.
    expect(row.flexWrap).toBe(HONEY ? 'wrap' : undefined);
    expect(row.flexDirection).toBe('row');
  });

  it('says the quiet line when nothing rests on a shared save', async () => {
    mockRpcResults.group_picks = {
      status: 'ok',
      effective_member_count: 3,
      picks: [pickRow('m2', 0.5), pickRow('m3', 0.45)],
    };
    await openResults();
    await screen.findByText('The Menu (2022)');
    expect(
      screen.getByText("Nobody has saved the same titles yet, so these come from everyone's taste."),
    ).toBeTruthy();
  });

  it('offers honest emptiness when the group has nothing to pick from', async () => {
    mockRpcResults.group_picks = { status: 'ok', effective_member_count: 3, picks: [] };
    await openResults();
    expect(await screen.findByText('Nothing to pick yet')).toBeTruthy();
  });

  it('shows the error state with a way back when the RPC is unavailable', async () => {
    // The pre-migration client, or a plain network failure: the sheet must land on an
    // honest error rather than a crash or a skeleton that never ends.
    mockRpcResults.group_picks = Promise.resolve({
      data: null,
      error: { code: '42883', message: 'function group_picks does not exist' },
    });
    await openResults();
    expect(await screen.findByText('Could not get picks')).toBeTruthy();
    expect(screen.getByText('Try again')).toBeTruthy();
  });

  it('reads an unrecognised payload as the empty state rather than crashing', async () => {
    mockRpcResults.group_picks = { status: 'ok', effective_member_count: 3, picks: 'garbage' };
    await openResults();
    expect(await screen.findByText('Nothing to pick yet')).toBeTruthy();
  });
});

describe('filters', () => {
  it('narrows client-side without re-running the expensive call', async () => {
    await openResults();
    await screen.findByText('Game Night (2018)');
    expect(mockRpc).toHaveBeenCalledTimes(1);

    await fireEvent.press(screen.getByText('Filters'));
    await screen.findByText('Comedy');
    await fireEvent.press(screen.getByText('Comedy'));
    await fireEvent.press(screen.getByText('Apply'));

    await waitFor(() => expect(screen.queryByText('The Menu (2022)')).toBeNull());
    expect(screen.getByText('Game Night (2018)')).toBeTruthy();
    expect(screen.getByText('Palm Springs (2019)')).toBeTruthy();
    expect(screen.getByText('2 picks')).toBeTruthy();
    expect(mockRpc).toHaveBeenCalledTimes(1);
  });

  it('shows the few that match rather than padding past a filter', async () => {
    await openResults();
    await screen.findByText('Game Night (2018)');
    await fireEvent.press(screen.getByText('Filters'));
    await screen.findByText('Horror');
    await fireEvent.press(screen.getByText('Horror'));
    await fireEvent.press(screen.getByText('Apply'));

    await waitFor(() => expect(screen.getByText('1 pick')).toBeTruthy());
    expect(screen.getByText('The Menu (2022)')).toBeTruthy();
    expect(screen.queryByText('Game Night (2018)')).toBeNull();
  });

  it('shows the filter empty state with a way back', async () => {
    await openResults();
    await screen.findByText('Game Night (2018)');
    await fireEvent.press(screen.getByText('Filters'));
    await screen.findByText('Comedy');
    await fireEvent.press(screen.getByText('Comedy'));
    await fireEvent.press(screen.getByText('2020s'));
    await fireEvent.press(screen.getByText('Apply'));

    expect(await screen.findByText('Nothing matches your filters')).toBeTruthy();
    const clears = screen.getAllByText('Clear all');
    await fireEvent.press(clears[clears.length - 1]!);
    expect(await screen.findByText('Game Night (2018)')).toBeTruthy();
  });
});

describe('analytics', () => {
  it('emits one generation event carrying counts and never a person', async () => {
    await openResults();
    await screen.findByText('Game Night (2018)');

    await waitFor(() => {
      const generated = mockTrack.mock.calls
        .map(([event]) => event as { name: string; props?: Record<string, unknown> })
        .filter((event) => event.name === 'group_picks_generated');
      expect(generated).toHaveLength(1);
      expect(generated[0]!.props).toEqual({
        group_size: 3,
        result_count: 4,
        source_mix: 'saved:1|group:1|rewatch:1|trending:1',
        filter_count: 0,
      });
    });
  });

  it('does not emit a second generation when filters change', async () => {
    await openResults();
    await screen.findByText('Game Night (2018)');
    await fireEvent.press(screen.getByText('Filters'));
    await screen.findByText('Comedy');
    await fireEvent.press(screen.getByText('Comedy'));
    await fireEvent.press(screen.getByText('Apply'));
    await waitFor(() => expect(screen.queryByText('The Menu (2022)')).toBeNull());

    const generated = mockTrack.mock.calls
      .map(([event]) => event as { name: string })
      .filter((event) => event.name === 'group_picks_generated');
    expect(generated).toHaveLength(1);
  });

  it('emits the position, and only the position, when a row is opened', async () => {
    await openResults();
    await fireEvent.press(await screen.findByText('Palm Springs (2019)'));

    const opened = mockTrack.mock.calls
      .map(([event]) => event as { name: string; props?: Record<string, unknown> })
      .find((event) => event.name === 'group_picks_result_opened');
    expect(opened?.props).toEqual({ position: 3 });
  });

  it('never lets a member id or name into any event', async () => {
    await openResults();
    await screen.findByText('Game Night (2018)');
    await fireEvent.press(screen.getByText('Game Night (2018)'));

    const raw = JSON.stringify(mockTrack.mock.calls);
    for (const leak of ['u-abby', 'u-john', 'viewer-1', 'Abby', 'abby', 'John']) {
      expect(raw).not.toContain(leak);
    }
  });
});

/**
 * **The shared sheet structure** (founder spec §4, 2026-11-13): the standard header, the
 * CTA pinned in the footer with the quiet Close under it, and a results list that shrinks
 * to the room above the footer rather than to a fixed cap. The CTA's behaviour and the
 * recommendation logic are not this test's subject and are unchanged.
 */
describe('the sheet around it', () => {
  it('pins the CTA and the Close footer below the picker, outside its scroll', async () => {
    const sheetProps = props();
    await renderWithProviders(<GroupPicksSheet {...sheetProps} />);
    await waitFor(() => expect(screen.getByText('Abby')).toBeTruthy());

    const footer = screen.getByTestId('sheet-footer');
    expect(within(footer).getByRole('button', { name: /add someone|get picks/i })).toBeTruthy();
    expect(within(footer).getByRole('button', { name: 'Close' })).toBeTruthy();
    expect(within(screen.getByTestId('group-choosing')).queryByRole('button', { name: 'Close' })).toBeNull();

    await fireEvent.press(within(footer).getByRole('button', { name: 'Close' }));
    expect(sheetProps.onClose).toHaveBeenCalledTimes(1);
  });

  it('closes from the results with the same footer, and caps no list height', async () => {
    const sheetProps = await openResults();
    await waitFor(() => expect(screen.getByTestId('group-picks-list')).toBeTruthy());

    const list = StyleSheet.flatten(screen.getByTestId('group-picks-list').props.style);
    expect(list.maxHeight).toBeUndefined();
    expect(list.flexShrink).toBe(1);
    expect(screen.getAllByRole('button', { name: 'Close' })).toHaveLength(1);

    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    expect(sheetProps.onClose).toHaveBeenCalledTimes(1);
  });

  it('heads both steps with the shared serif sheet title', async () => {
    await renderWithProviders(<GroupPicksSheet {...props()} />);
    expect(screen.getByRole('header', { name: 'Group Recommendations' })).toBeTruthy();
  });
});

/**
 * §62 open defect 2: opening a result used to spend the group. With `onLeaveForTitle` the
 * sheet hands its temporary group to the screen instead of closing, and a sheet mounted
 * again with that session opens on the same people, results and filters. Explicit Close is
 * unchanged.
 */
describe('a title visit keeps the group (§62)', () => {
  it('hands over the group instead of closing when a result is opened', async () => {
    const onLeaveForTitle = jest.fn();
    const sheetProps = { ...props(), onLeaveForTitle };
    await openResults(sheetProps);
    await fireEvent.press(await screen.findByText('Game Night (2018)'));
    expect(sheetProps.onClose).not.toHaveBeenCalled();
    expect(onLeaveForTitle).toHaveBeenCalledTimes(1);
    const session = onLeaveForTitle.mock.calls[0][0];
    expect(session.selected.sort()).toEqual(['u-abby', 'u-john']);
    expect(session.confirmed.sort()).toEqual(['u-abby', 'u-john']);
    expect(session.medium).toBe('movies');
    expect(typeof session.scrollY).toBe('number');
    expect(mockPush).toHaveBeenCalledWith('/title/m1');
  });

  it('opens again on the same group and results, without asking for picks again', async () => {
    const onLeaveForTitle = jest.fn();
    const first = { ...props(), onLeaveForTitle };
    await openResults(first);
    await fireEvent.press(await screen.findByText('Game Night (2018)'));
    const session = onLeaveForTitle.mock.calls[0][0];
    await screen.unmount();

    const again = { ...props(), onLeaveForTitle, resume: session };
    await renderWithProviders(<GroupPicksSheet {...again} />);
    expect(await screen.findByText('Game Night (2018)')).toBeTruthy();
    expect(screen.getByText('Abby')).toBeTruthy();
    expect(screen.getByText('John')).toBeTruthy();
    expect(screen.queryByText('Get picks for 3')).toBeNull();
  });

  it('ignores a session from the other medium and starts clean', async () => {
    const session = {
      selected: ['u-abby'],
      confirmed: ['u-abby'],
      filters: emptyFilters(),
      scrollY: 0,
      medium: 'tv' as const,
    };
    await renderWithProviders(<GroupPicksSheet {...props()} resume={session} />);
    expect(await screen.findByText('Add someone to get picks')).toBeTruthy();
  });

  it('still closes from the explicit Close with a session in hand', async () => {
    const onLeaveForTitle = jest.fn();
    const sheetProps = await openResults({ ...props(), onLeaveForTitle });
    await waitFor(() => expect(screen.getByTestId('group-picks-list')).toBeTruthy());
    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    expect(sheetProps.onClose).toHaveBeenCalledTimes(1);
    expect(onLeaveForTitle).not.toHaveBeenCalled();
  });
});


describe('the group is ephemeral', () => {
  it('forgets everything when the sheet closes and reopens', async () => {
    const first = await openResults();
    await screen.findByText('Game Night (2018)');
    // Awaited: an unawaited unmount lands in whichever test runs next (L1c).
    await screen.unmount();

    await renderWithProviders(<GroupPicksSheet {...first} />);
    expect(await screen.findByText("Who's watching?")).toBeTruthy();
    const abby = await screen.findByLabelText('Abby, @abby');
    expect(abby.props.accessibilityState.checked).toBe(false);
  });
});
