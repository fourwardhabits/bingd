import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { BackHandler, Keyboard, StyleSheet } from 'react-native';
import { theme } from '@/ui/tokens';

import { renderWithProviders } from '@/test-utils/render';

import GroupPicksScreen from '../../../app/group-picks';

import { backThroughGroup, GroupPicksSheet, type GroupBack } from './GroupPicksSheet';

/**
 * The Group Picks flow: choose people, get a list, and everything the list may and
 * may not say.
 *
 * The RPC is stood in for (group-picks.test.mjs is where the real arithmetic is
 * exercised against the real policies), so what this file owns is the sheet's side of
 * the contract: the picker step, the reasons, the displayed number being the viewer’s
 * score and never the internal one, filters that stay local and never re-run the
 * expensive call, and the analytics vocabulary carrying counts rather than people.
 */

const mockPush = jest.fn();
const mockTrack = jest.fn();
const mockSetWatchlist = jest.fn(async (_args: unknown) => ({ outcome: 'ok' as const }));
const mockRpc = jest.fn();

let mockRpcResults: Record<string, unknown> = {};
let mockFollowRows: unknown[] = [];
let mockMediaRows: unknown[] = [];

const mockBack = jest.fn();
let mockParams: Record<string, string> = {};
/** Whether this route is the focused screen; a pushed title or another tab makes it false. */
let mockFocused = true;
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  return {
    useRouter: () => ({ push: mockPush, replace: () => {}, back: mockBack }),
    useLocalSearchParams: () => mockParams,
    Stack: { Screen: () => null },
    // As the real hook: runs while focused, cleaned up on blur.
    useFocusEffect: (effect: () => void | (() => void)) => {
      const focused = mockFocused;
      useEffect(() => (focused ? effect() : undefined), [effect, focused]);
    },
  };
});
jest.mock('@/features/auth', () => ({ useCurrentProfile: () => ({ id: 'viewer-1' }) }));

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

jest.mock('@/features/collection/use-collection', () => ({
  ...jest.requireActual('@/features/collection/use-collection'),
  useWatchlist: () => ({ data: [] }),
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
              table === 'follows'
                ? mockFollowRows
                : table === 'media_items'
                  ? mockMediaRows
                  : [],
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

/** Renders, selects Abby and John, and asks for picks. */
beforeEach(() => {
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

/**
 * §65.2 #06, G: Group Picks as its own page (new layout). The route's body is the same
 * component in `presentation="page"`, so these drive the route itself.
 */
beforeEach(() => {
  mockBack.mockReset();
  mockParams = { medium: 'movies' };
  mockFocused = true;
});

const choose = async (...names: string[]) => {
  await screen.findByLabelText('Abby, @abby');
  for (const name of names)
    await fireEvent.press(screen.getByLabelText(`${name}, @${name.toLowerCase()}`));
};

describe('the Group Picks page', () => {
  it('is a page, not a sheet, with friend search and a visible selected row', async () => {
    await renderWithProviders(<GroupPicksScreen />);
    expect(screen.getByTestId('group-picks-page')).toBeTruthy();
    await screen.findByLabelText('Abby, @abby');
    expect(screen.getByPlaceholderText('Search your friends')).toBeTruthy();
    expect(screen.queryByTestId('group-selected-row')).toBeNull();

    await choose('Abby', 'John');
    const row = screen.getByTestId('group-selected-row');
    expect(within(row).getByLabelText('Remove Abby from the group')).toBeTruthy();
    expect(within(row).getByLabelText('Remove John from the group')).toBeTruthy();
    expect(screen.getByText('Get picks for 3')).toBeTruthy();
  });

  it('keeps the chosen people visible while a search hides their rows', async () => {
    await renderWithProviders(<GroupPicksScreen />);
    await choose('Abby');
    await fireEvent.changeText(screen.getByPlaceholderText('Search your friends'), 'mar');
    await waitFor(() => expect(screen.queryByLabelText('Abby, @abby')).toBeNull());
    expect(
      within(screen.getByTestId('group-selected-row')).getByLabelText(
        'Remove Abby from the group',
      ),
    ).toBeTruthy();
  });

  it('removes a person from the selected row', async () => {
    await renderWithProviders(<GroupPicksScreen />);
    await choose('Abby', 'John');
    await fireEvent.press(screen.getByLabelText('Remove Abby from the group'));
    expect(screen.queryByLabelText('Remove Abby from the group')).toBeNull();
    expect(screen.getByText('Get picks for 2')).toBeTruthy();
  });

  it('answers for the medium it was opened from', async () => {
    mockParams = { medium: 'tv' };
    await renderWithProviders(<GroupPicksScreen />);
    await choose('Abby');
    await fireEvent.press(screen.getByText('Get picks for 2'));
    await waitFor(() =>
      expect(mockRpc).toHaveBeenCalledWith(
        'group_picks',
        expect.objectContaining({ p_medium: 'tv' }),
      ),
    );
  });

  it('opens a result by pushing the title, and keeps the people, results and place underneath', async () => {
    await renderWithProviders(<GroupPicksScreen />);
    await choose('Abby', 'John');
    await fireEvent.press(screen.getByText('Get picks for 3'));
    const first = await screen.findByText('Game Night (2018)');
    expect(first.props.numberOfLines).toBeUndefined();
    expect(screen.queryByText('8.3')).toBeNull();
    expect(screen.queryByText('8.4')).toBeNull();
    expect(screen.getByText('Worth a rewatch').props.numberOfLines).toBeUndefined();
    await fireEvent.scroll(screen.getByTestId('group-picks-list'), {
      nativeEvent: {
        contentOffset: { x: 0, y: 240 },
        contentSize: { height: 900, width: 320 },
        layoutMeasurement: { height: 500, width: 320 },
      },
    });
    const calls = mockRpc.mock.calls.filter(([name]) => name === 'group_picks').length;

    await fireEvent.press(screen.getByText('Game Night (2018)'));
    expect(mockPush).toHaveBeenCalledWith('/title/m1');
    // Not an exit: the route stays, so Back from the title is this same page.
    expect(mockBack).not.toHaveBeenCalled();
    expect(screen.getByTestId('group-picks-page')).toBeTruthy();
    expect(screen.getByText('Game Night (2018)')).toBeTruthy();
    expect(screen.getByText('Abby')).toBeTruthy();
    expect(screen.getByText('John')).toBeTruthy();
    // The same list element (its offset is the native scroller's own), and no new request.
    expect(screen.getByTestId('group-picks-list')).toBeTruthy();
    expect(mockRpc.mock.calls.filter(([name]) => name === 'group_picks')).toHaveLength(calls);
  });

  it('Change people returns to choosing with the same people still chosen', async () => {
    await renderWithProviders(<GroupPicksScreen />);
    await choose('Abby', 'John');
    await fireEvent.press(screen.getByText('Get picks for 3'));
    await screen.findByText('Game Night (2018)');
    await fireEvent.press(screen.getByText('Change people'));
    expect(screen.getByLabelText('Remove Abby from the group')).toBeTruthy();
    expect(screen.getByLabelText('Remove John from the group')).toBeTruthy();
  });

  (process.env.EXPO_PUBLIC_BINGD_HONEY === '1' ? it : it.skip)(
    'opens its filters inline under the count, which Back and Change people close (BI3)',
    async () => {
      type Handler = Parameters<typeof BackHandler.addEventListener>[1];
      const handlers: Handler[] = [];
      const backSpy = jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_, handler) => {
        handlers.push(handler);
        return { remove: () => handlers.splice(handlers.indexOf(handler), 1) };
      });
      const dismissSpy = jest.spyOn(Keyboard, 'dismiss');
      try {
        await renderWithProviders(<GroupPicksScreen />);
        await choose('Abby', 'John');
        await fireEvent.press(screen.getByText('Get picks for 3'));
        expect(dismissSpy).toHaveBeenCalled();
        await screen.findByText('Game Night (2018)');

        await fireEvent.press(screen.getByText('Filters'));
        // On the page, above the results that stay: not a sheet over them.
        expect(screen.getByTestId('inline-filters')).toBeTruthy();
        expect(screen.getByText('Game Night (2018)')).toBeTruthy();
        expect(screen.getAllByLabelText(/^Genre, \d+ selected$/).length).toBeGreaterThan(0);

        // Android Back closes the panel and is consumed there.
        let consumed: boolean | null | undefined;
        await act(async () => {
          consumed = handlers.at(-1)?.({} as never);
        });
        expect(consumed).toBe(true);
        await waitFor(() => expect(screen.queryByTestId('inline-filters')).toBeNull());
        expect(mockBack).not.toHaveBeenCalled();

        // The chip toggles it, and a new choice of people starts with it shut.
        await fireEvent.press(screen.getByText('Filters'));
        expect(screen.getByTestId('inline-filters')).toBeTruthy();
        await fireEvent.press(screen.getByText('Filters'));
        expect(screen.queryByTestId('inline-filters')).toBeNull();
        await fireEvent.press(screen.getByText('Filters'));
        await fireEvent.press(screen.getByText('Change people'));
        await fireEvent.press(screen.getByText('Get picks for 3'));
        await screen.findByText('Game Night (2018)');
        expect(screen.queryByTestId('inline-filters')).toBeNull();
      } finally {
        backSpy.mockRestore();
        dismissSpy.mockRestore();
      }
    },
  );

  (process.env.EXPO_PUBLIC_BINGD_HONEY === '1' ? it : it.skip)(
    'answers Back for its panel only while focused: never over a pushed title or another tab (BI3)',
    async () => {
      const handlers: Parameters<typeof BackHandler.addEventListener>[1][] = [];
      const backSpy = jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_, handler) => {
        handlers.push(handler);
        return { remove: () => handlers.splice(handlers.indexOf(handler), 1) };
      });
      try {
        const view = await renderWithProviders(<GroupPicksScreen />);
        await choose('Abby');
        await fireEvent.press(screen.getByText('Get picks for 2'));
        await screen.findByText('Game Night (2018)');
        await fireEvent.press(screen.getByText('Filters'));
        expect(screen.getByTestId('inline-filters')).toBeTruthy();
        expect(handlers).toHaveLength(1);

        // A title pushed over the page: the listener goes with the focus, the panel stays.
        mockFocused = false;
        await view.rerender(<GroupPicksScreen />);
        expect(handlers).toHaveLength(0);
        expect(screen.getByTestId('inline-filters')).toBeTruthy();

        // Back on the page again: listening again, and Back closes the panel.
        mockFocused = true;
        await view.rerender(<GroupPicksScreen />);
        expect(handlers).toHaveLength(1);
        let consumed: boolean | null | undefined;
        await act(async () => {
          consumed = handlers.at(-1)?.({} as never);
        });
        expect(consumed).toBe(true);
        await waitFor(() => expect(screen.queryByTestId('inline-filters')).toBeNull());
        expect(handlers).toHaveLength(0);
      } finally {
        backSpy.mockRestore();
      }
    },
  );

  (process.env.EXPO_PUBLIC_BINGD_HONEY === '1' ? it : it.skip)(
    'inline on For You, hands its step to the screen: Back closes the filters, then the group (BI3)',
    async () => {
      const backSpy = jest.spyOn(BackHandler, 'addEventListener');
      const groupBack: { current: GroupBack | null } = { current: null };
      const onClose = jest.fn();
      // The For You screen's own handler, through the same helper it calls.
      const screenBack = () => backThroughGroup(groupBack, onClose);
      try {
        await renderWithProviders(
          <GroupPicksSheet presentation="page" viewerId="viewer-1" medium="movies" onClose={onClose} backRef={groupBack} />,
        );
        await choose('Abby');
        await fireEvent.press(screen.getByText('Get picks for 2'));
        await screen.findByText('Game Night (2018)');
        expect(groupBack.current).toBeNull();
        await fireEvent.press(screen.getByText('Filters'));
        expect(groupBack.current).not.toBeNull();
        // The page never listens itself here: the screen holds the one handler.
        expect(backSpy).not.toHaveBeenCalled();

        await act(async () => {
          expect(screenBack()).toBe(true);
        });
        await waitFor(() => expect(screen.queryByTestId('inline-filters')).toBeNull());
        expect(onClose).not.toHaveBeenCalled();
        expect(groupBack.current).toBeNull();

        await act(async () => {
          expect(screenBack()).toBe(true);
        });
        expect(onClose).toHaveBeenCalledTimes(1);
      } finally {
        backSpy.mockRestore();
      }
    },
  );

  /**
   * **In the For You tab, no Close and no inset of its own** (P17-4): the page fills what the
   * tab leaves, Find for a Group and Back are its exits, and the tab bar already stands on
   * the safe area. The standalone route keeps both (below).
   */
  (process.env.EXPO_PUBLIC_BINGD_HONEY === '1' ? it : it.skip)(
    'inline on For You, fills the tab with no Close and a compact footer; outside closes its filters',
    async () => {
      const groupBack: { current: GroupBack | null } = { current: null };
      await renderWithProviders(
        <GroupPicksSheet presentation="page" viewerId="viewer-1" medium="movies" onClose={jest.fn()} backRef={groupBack} />,
      );
      expect(StyleSheet.flatten(screen.getByTestId('group-picks-page').props.style).flex).toBe(1);
      await choose('Abby');
      const faces = screen.getByTestId('group-portrait-rail');
      expect(faces.props.horizontal).toBe(true);
      expect(within(faces).getByLabelText('Abby, @abby').props.accessibilityState.checked).toBe(true);
      expect(screen.getByPlaceholderText('Search your friends')).toBeTruthy();
      expect(screen.queryByTestId('dismiss-footer')).toBeNull();
      const footer = () => StyleSheet.flatten(screen.getByTestId('group-picks-page-footer').props.style);
      expect(footer().paddingBottom).toBe(theme.space[2]);
      await fireEvent.press(screen.getByText('Get picks for 2'));
      await screen.findByText('Game Night (2018)');
      // Results: Change people, still no Close.
      expect(screen.getByText('Change people')).toBeTruthy();
      expect(screen.queryByTestId('dismiss-footer')).toBeNull();
      // The filters close on a touch outside them, keeping the picks.
      await fireEvent.press(screen.getByText('Filters'));
      expect(screen.getByTestId('inline-filters')).toBeTruthy();
      await fireEvent(screen.getByText('Game Night (2018)'), 'touchStart', {
        nativeEvent: { timestamp: 9, identifier: 0, pageX: 20, pageY: 600 },
      });
      await waitFor(() => expect(screen.queryByTestId('inline-filters')).toBeNull());
      expect(screen.getByText('Game Night (2018)')).toBeTruthy();
    },
  );

  it('Close is the explicit exit: it leaves the page, which clears the group', async () => {
    const view = await renderWithProviders(<GroupPicksScreen />);
    await choose('Abby');
    await fireEvent.press(screen.getByTestId('dismiss-footer-press'));
    expect(mockBack).toHaveBeenCalledTimes(1);
    // A fresh visit to the route is a fresh group.
    await view.unmount();
    await renderWithProviders(<GroupPicksScreen />);
    await screen.findByLabelText('Abby, @abby');
    expect(screen.queryByTestId('group-selected-row')).toBeNull();
  });

  it('the sheet is unchanged: no selected row and no Change people', async () => {
    await renderWithProviders(
      <GroupPicksSheet viewerId="viewer-1" medium="movies" onClose={jest.fn()} />,
    );
    await choose('Abby', 'John');
    expect(screen.queryByTestId('group-selected-row')).toBeNull();
    expect(screen.queryByTestId('group-picks-page')).toBeNull();
    await fireEvent.press(screen.getByText('Get picks for 3'));
    await screen.findByText('Game Night (2018)');
    expect(screen.queryByText('Change people')).toBeNull();
  });
});
