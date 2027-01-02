import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { StyleSheet } from 'react-native';

import { renderWithProviders } from '@/test-utils/render';

import { ThemeContext, themeNamed } from '@/ui/tokens';
import { HONEY } from '@/ui/tokens/wine';

import { GoalsSection } from './GoalsSection';

let mockWindow = { width: 390, height: 844, scale: 3, fontScale: 1 };
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => mockWindow,
}));

/**
 * Independent review, 2026-08-16: **opening Edit and saving deleted both goals.**
 *
 * `GoalSheet` seeds its draft with a `useState` initializer, which runs on mount and
 * never again. The sheet was mounted alongside the section — while the goals query
 * was still in flight — so it seeded itself from `{}`. By the time the user could
 * press Edit the fields were already blank, and an empty field is how that sheet says
 * "remove this goal". Saving an untouched form destroyed the data it was showing.
 *
 * The fix is to mount the sheet only while it is open. The test that proves it is
 * therefore about *timing*: the goals must arrive after the first render, exactly as
 * they do in the app, or the bug does not reproduce.
 */

const mockRpcCalls: { name: string; args: Record<string, unknown> }[] = [];
const mockTables: Record<string, unknown[]> = {};
/** When set, reads never settle — the state the screen is in on a cold open. */
let mockNeverSettles = false;
/** When set, reads come back as a Postgres error — the state a flaky network leaves. */
let mockFails = false;
/** Reads served, so a retry can be shown to have re-issued a real request. */
let mockReads = 0;

jest.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: (name: string, args: Record<string, unknown>) => {
      mockRpcCalls.push({ name, args });
      return Promise.resolve({ data: null, error: null });
    },
    from: (table: string) => {
      const answer = (): Promise<unknown> => {
        mockReads += 1;
        if (mockNeverSettles) return new Promise(() => {});
        return mockFails
          ? Promise.resolve({ data: null, error: { code: '08006', message: 'connection failure' } })
          : Promise.resolve({ data: mockTables[table] ?? [], error: null });
      };
      const chain = {
        select: () => chain,
        eq: () => chain,
        gte: () => chain,
        lte: () => chain,
        // The goal read pages to exhaustion by keyset now (`lib/read-all.ts`), so the
        // stand-in has to carry the two calls that does — one page is enough for these.
        order: () => chain,
        limit: () => chain,
        then: (resolve: (value: unknown) => unknown) => answer().then(resolve),
      };
      return chain;
    },
  },
  startSessionRefresh: () => () => {},
}));

beforeEach(() => {
  mockWindow = { width: 390, height: 844, scale: 3, fontScale: 1 };
  mockRpcCalls.length = 0;
  for (const key of Object.keys(mockTables)) delete mockTables[key];
  mockNeverSettles = false;
  mockFails = false;
  mockReads = 0;
});

describe('editing a goal that arrived after the first render', () => {
  beforeEach(() => {
    mockTables.watch_goals = [{ category: 'movies', target: 52 }];
    mockTables.goal_watch_events = [];
  });

  it('opens the sheet on the stored target rather than on a blank field', async () => {
    await renderWithProviders(<GoalsSection userId="user-1" year={2026} />);
    await waitFor(() => expect(screen.getByText('Edit')).toBeTruthy());

    await fireEvent.press(screen.getByText('Edit'));

    expect(screen.getByDisplayValue('52')).toBeTruthy();
  });

  it('writes nothing when the user saves without changing anything', async () => {
    // The destructive path. Under the old shape the draft was blank, so Save sent
    // `set_watch_goal(2026, 'movies', null)` — the clear.
    await renderWithProviders(<GoalsSection userId="user-1" year={2026} />);
    await waitFor(() => expect(screen.getByText('Edit')).toBeTruthy());

    await fireEvent.press(screen.getByText('Edit'));
    await fireEvent.press(screen.getByText('Save'));

    await waitFor(() => expect(screen.queryByText('Save')).toBeNull());
    expect(mockRpcCalls).toEqual([]);
  });

  it('forgets an abandoned draft', async () => {
    await renderWithProviders(<GoalsSection userId="user-1" year={2026} />);
    await waitFor(() => expect(screen.getByText('Edit')).toBeTruthy());

    await fireEvent.press(screen.getByText('Edit'));
    await fireEvent.changeText(screen.getByDisplayValue('52'), '');
    await fireEvent.press(screen.getByText('Cancel'));
    await fireEvent.press(screen.getByText('Edit'));

    // Cleared, cancelled, reopened. The field must show the goal that is still set,
    // not the removal the user walked away from.
    expect(screen.getByDisplayValue('52')).toBeTruthy();
  });

  it('still writes a change the user actually made', async () => {
    await renderWithProviders(<GoalsSection userId="user-1" year={2026} />);
    await waitFor(() => expect(screen.getByText('Edit')).toBeTruthy());

    await fireEvent.press(screen.getByText('Edit'));
    await fireEvent.changeText(screen.getByDisplayValue('52'), '60');
    await fireEvent.press(screen.getByText('Save'));

    await waitFor(() => expect(mockRpcCalls).toHaveLength(1));
    expect(mockRpcCalls[0]).toEqual({
      name: 'set_watch_goal',
      args: { p_year: 2026, p_category: 'movies', p_target: 60 },
    });
  });

  it('clears a goal when the user empties the field on purpose', async () => {
    await renderWithProviders(<GoalsSection userId="user-1" year={2026} />);
    await waitFor(() => expect(screen.getByText('Edit')).toBeTruthy());

    await fireEvent.press(screen.getByText('Edit'));
    await fireEvent.changeText(screen.getByDisplayValue('52'), '');
    await fireEvent.press(screen.getByText('Save'));

    await waitFor(() => expect(mockRpcCalls).toHaveLength(1));
    expect(mockRpcCalls[0]?.args).toEqual({
      p_year: 2026,
      p_category: 'movies',
      p_target: null,
    });
  });
});

describe('when the goals change on the server while the sheet is open', () => {
  /**
   * The second finding from the same review. The draft was seeded from the targets at
   * open, but Save compared it against the *live* prop — so a refetch bringing 60 in
   * behind an open sheet made an untouched Save conclude the user had changed 60 to
   * 52, reverting a change made on another device from a form nobody typed into.
   */
  beforeEach(() => {
    mockTables.watch_goals = [{ category: 'movies', target: 52 }];
    mockTables.goal_watch_events = [];
  });

  const openThenRefetchTo = async (target: number) => {
    const { client } = await renderWithProviders(<GoalsSection userId="user-1" year={2026} />);
    await waitFor(() => expect(screen.getByText('Edit')).toBeTruthy());
    await fireEvent.press(screen.getByText('Edit'));

    mockTables.watch_goals = [{ category: 'movies', target }];
    await client.invalidateQueries({ queryKey: ['goals', 'user-1', 2026] });
    // `includeHiddenElements`, because the open sheet is a modal and everything
    // behind it — the bar this is waiting on — is hidden from the accessibility
    // tree by `accessibilityViewIsModal`, which is exactly right of the sheet and
    // exactly wrong for a query that wants to know the refetch landed.
    await waitFor(() =>
      expect(screen.getByText(`0 of ${target} movies`, { includeHiddenElements: true })).toBeTruthy(),
    );
  };

  it('leaves the draft where the user left it', async () => {
    await openThenRefetchTo(60);

    // An editor that rewrote the field under the user's hands would be worse than
    // the bug. The draft is theirs until they close it.
    expect(screen.getByDisplayValue('52')).toBeTruthy();
  });

  it('writes nothing when the user saves without having touched it', async () => {
    await openThenRefetchTo(60);
    await fireEvent.press(screen.getByText('Save'));

    await waitFor(() => expect(screen.queryByText('Save')).toBeNull());
    expect(mockRpcCalls).toEqual([]);
  });

  it('still writes what the user actually typed', async () => {
    await openThenRefetchTo(60);
    await fireEvent.changeText(screen.getByDisplayValue('52'), '75');
    await fireEvent.press(screen.getByText('Save'));

    await waitFor(() => expect(mockRpcCalls).toHaveLength(1));
    expect(mockRpcCalls[0]?.args).toEqual({
      p_year: 2026,
      p_category: 'movies',
      p_target: 75,
    });
  });
});

describe('before the goals have arrived', () => {
  it('offers no Edit control at all', async () => {
    // The other half of the same defect: "Edit" over an unknown current value opens a
    // sheet that can only guess. It appears once the read has landed.
    mockNeverSettles = true;

    await renderWithProviders(<GoalsSection userId="user-1" year={2026} />);

    expect(screen.queryByText('Edit')).toBeNull();
  });
});

/**
 * The founder's TestFlight report: Your 2026 stayed a skeleton indefinitely.
 *
 * The section already told the truth about a failed read — it was the one surface on the
 * profile that did — but it told it and then offered nothing to do about it. "Try again"
 * with nothing to try it with means leaving the tab and coming back, which is not an
 * instruction anybody reads off a sentence.
 */
describe('when the goals cannot be read', () => {
  beforeEach(() => {
    mockTables.watch_goals = [{ category: 'movies', target: 52 }];
    mockTables.goal_watch_events = [];
  });

  it('says so, and offers something to do about it', async () => {
    mockFails = true;

    await renderWithProviders(<GoalsSection userId="user-1" year={2026} />);

    await waitFor(() => expect(screen.getByText('Could not load your goals')).toBeTruthy());
    expect(screen.getByText('Try again')).toBeTruthy();
    // Not a skeleton and not the invitation: the reader has a goal, and this section
    // failing to read it is a different sentence from their not having set one.
    expect(screen.queryByText('Set a goal')).toBeNull();
    // The server's own words stay off the screen.
    expect(screen.queryByText(/08006|connection failure/)).toBeNull();
  });

  it('re-issues the read when the reader tries again', async () => {
    mockFails = true;

    await renderWithProviders(<GoalsSection userId="user-1" year={2026} />);
    await waitFor(() => expect(screen.getByText('Try again')).toBeTruthy());
    const before = mockReads;

    mockFails = false;
    await fireEvent.press(screen.getByText('Try again'));

    // The goal that was there all along. A retry that re-rendered the cached failure
    // would leave this waiting forever, which is what makes the read count worth taking.
    await waitFor(() => expect(screen.getByText('0 of 52 movies')).toBeTruthy());
    expect(mockReads).toBeGreaterThan(before);
    expect(screen.queryByText('Could not load your goals')).toBeNull();
  });
});

describe('with no goal set', () => {
  it('offers to take one', async () => {
    mockTables.watch_goals = [];
    mockTables.goal_watch_events = [];

    await renderWithProviders(<GoalsSection userId="user-1" year={2026} />);

    await waitFor(() => expect(screen.getByText('Set a goal')).toBeTruthy());
    expect(screen.queryByText('Edit')).toBeNull();
    // An offer, not an apology — the read landed and said there is nothing set.
    expect(screen.queryByText('Could not load your goals')).toBeNull();
  });
});

/**
 * **One Save, with the field still focused** (2026-09-16).
 *
 * The device report was a Save that only lowered the keyboard, and a second Save that
 * worked. The cause is the scroller the section is mounted in, and it is pinned where
 * that scroller lives (`ProfileScreen.test.tsx`). These pin the half that belongs here:
 * with a field focused and typed into, a single press of Save writes the goal and closes
 * the sheet, on both the path that creates a goal and the path that edits one — so
 * nothing in the sheet itself waits for a blur, a keyboard event or a second render
 * before it will submit.
 */
describe('saving with the keyboard up', () => {
  it('creates a goal from one press of Save', async () => {
    mockTables.watch_goals = [];
    mockTables.goal_watch_events = [];
    await renderWithProviders(<GoalsSection userId="user-1" year={2026} />);
    await waitFor(() => expect(screen.getByText('Set a goal')).toBeTruthy());
    await fireEvent.press(screen.getByText('Set a goal'));

    const movies = screen.getByLabelText('Movies');
    await fireEvent(movies, 'focus');
    await fireEvent.changeText(movies, '24');
    await fireEvent.press(screen.getByText('Save'));

    await waitFor(() => expect(screen.queryByText('Save')).toBeNull());
    expect(mockRpcCalls).toEqual([
      { name: 'set_watch_goal', args: { p_year: 2026, p_category: 'movies', p_target: 24 } },
    ]);
  });

  it('edits a goal from one press of Save', async () => {
    mockTables.watch_goals = [{ category: 'movies', target: 52 }];
    mockTables.goal_watch_events = [];
    await renderWithProviders(<GoalsSection userId="user-1" year={2026} />);
    await waitFor(() => expect(screen.getByText('Edit')).toBeTruthy());
    await fireEvent.press(screen.getByText('Edit'));

    const movies = screen.getByDisplayValue('52');
    await fireEvent(movies, 'focus');
    await fireEvent.changeText(movies, '60');
    await fireEvent.press(screen.getByText('Save'));

    await waitFor(() => expect(screen.queryByText('Save')).toBeNull());
    expect(mockRpcCalls).toEqual([
      { name: 'set_watch_goal', args: { p_year: 2026, p_category: 'movies', p_target: 60 } },
    ]);
  });
});

/**
 * The founder's correction: a progress row opens into the titles behind the number.
 *
 * The property worth testing is not that a sheet opens — it is that the sheet shows
 * *exactly* what was counted. `qualifyingWatches` is the one traversal that produces
 * both, so the fixture below deliberately includes every kind of row the rules throw
 * away and asserts that the list and the count agree about all of them.
 */
describe('opening a goal into the titles behind it', () => {
  /**
   * One VIEWING, not one collection row (T4, 20261006000100).
   *
   * The goal reads `goal_watch_events` now, so a title can legitimately appear more than
   * once — which is the whole correction: a film watched in 2025 and rewatched in 2026
   * is two rows and two true years, where the cached date held only the later one. The
   * event id is what the read pages on.
   */
  const watch = (
    id: string,
    title: string,
    kind: 'movie' | 'season' | 'series',
    watchedOn: string | null,
  ) => ({
    id: `event-${id}-${watchedOn ?? 'undated'}`,
    media_item_id: id,
    watched_on: watchedOn,
    media_items: { kind, title, poster_path: null },
  });

  beforeEach(() => {
    mockTables.watch_goals = [
      { category: 'movies', target: 52 },
      { category: 'tv_seasons', target: 10 },
    ];
    mockTables.goal_watch_events = [
      watch('m1', 'Sinners', 'movie', '2026-03-04'),
      watch('m2', 'Heat', 'movie', '2026-01-20'),
      // Rule 2: no watch date, so it counts for nothing and must not be listed.
      watch('m3', 'Undated Film', 'movie', null),
      // Rule 1: the watch date is the only clock, and this one is last year's.
      watch('m4', 'Last Year Film', 'movie', '2025-12-31'),
      // Rule 3: a series is neither a movie nor a season.
      watch('s1', 'Severance', 'series', '2026-02-02'),
      watch('s2', 'Severance, S2', 'season', '2026-02-03'),
    ];
  });

  const openMovies = async (onPressTitle = jest.fn()) => {
    await renderWithProviders(
      <GoalsSection userId="user-1" year={2026} onPressTitle={onPressTitle} />,
    );
    await waitFor(() => expect(screen.getByText('2 of 52 movies')).toBeTruthy());
    await fireEvent.press(screen.getByLabelText('Movies, 2 of 52 movies'));
    return onPressTitle;
  };

  (HONEY ? it : it.skip)('edits only Movies without closing the detail', async () => {
    await openMovies();
    mockRpcCalls.length=0;
    await fireEvent.press(screen.getByTestId('goal-sheet-edit'));
    await fireEvent.changeText(screen.getByDisplayValue('52'),'0');
    expect(screen.getByRole('button',{name:'Save'})).toBeDisabled();
    await fireEvent.changeText(screen.getByDisplayValue('0'),'45');
    await fireEvent.press(screen.getByRole('button',{name:'Save'}));
    await waitFor(()=>expect(screen.getByTestId('goal-sheet-edit')).toBeTruthy());
    expect(mockRpcCalls).toEqual([{name:'set_watch_goal',args:{p_year:2026,p_category:'movies',p_target:45}}]);
    expect(screen.getByText('Sinners')).toBeTruthy();
  });

  it('lists exactly the titles that counted, and nothing the rules refused', async () => {
    await openMovies();

    expect(screen.getByText('Sinners')).toBeTruthy();
    expect(screen.getByText('Heat')).toBeTruthy();
    // Each of these is one of the four rules, and each would be a number the reader
    // could not reconcile with the list under it.
    expect(screen.queryByText('Undated Film')).toBeNull();
    expect(screen.queryByText('Last Year Film')).toBeNull();
    expect(screen.queryByText('Severance')).toBeNull();
    expect(screen.queryByText('Severance, S2')).toBeNull();
  });

  it('counts the seasons goal from seasons alone', async () => {
    await renderWithProviders(
      <GoalsSection userId="user-1" year={2026} onPressTitle={jest.fn()} />,
    );
    await waitFor(() => expect(screen.getByText('1 of 10 seasons')).toBeTruthy());

    // "TV" is the goal's label; "seasons" stays the counted unit beside it.
    await fireEvent.press(screen.getByLabelText('TV, 1 of 10 seasons'));

    expect(screen.getByText('Severance, S2')).toBeTruthy();
    expect(screen.queryByText('Sinners')).toBeNull();
  });

  it('leads to the title, which is the only place a watch can be changed', async () => {
    // There are no exclusions on the sheet itself. The way to change what counted is
    // to change the watch, and every row goes to where that is done.
    const onPressTitle = await openMovies();

    await fireEvent.press(screen.getByText('Sinners'));

    expect(onPressTitle).toHaveBeenCalledWith('m1');
  });

  it('opens as a full page under a back bar in the new layout, a sheet with Close otherwise', async () => {
    await openMovies();
    if (HONEY) {
      // P17-5: the back bar names the goal; no large title, no Close at the foot.
      const header = screen.getByTestId('goal-page-header');
      expect(within(header).queryByText('Movies')).toBeNull();
      expect(within(screen.getByTestId('goal-sheet-progress')).getByText('Movies')).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Close' })).toBeNull();
      expect(screen.getByTestId('goal-sheet-progress')).toBeTruthy();
      await fireEvent.press(screen.getByRole('button', { name: 'Back to your profile' }));
    } else {
      expect(screen.queryByTestId('goal-page-header')).toBeNull();
      expect(screen.getByText('Movies in 2026')).toBeTruthy();
      await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    }
    await waitFor(() => expect(screen.queryByText('Sinners')).toBeNull());
  });

  it('does not offer the drill-down where there is nowhere to go', async () => {
    await renderWithProviders(<GoalsSection userId="user-1" year={2026} />);
    await waitFor(() => expect(screen.getByText('2 of 52 movies')).toBeTruthy());

    // A row that looks tappable and is not is worse than one that never offered. It
    // stays a progressbar, which is what it is when it does nothing.
    expect(screen.queryByRole('button', { name: 'Movies, 2 of 52 movies' })).toBeNull();
    expect(screen.getByLabelText('Movies, 2 of 52 movies').props.accessibilityRole).toBe(
      'progressbar',
    );
  });
});

/**
 * **The invitation gets the whole width** (founder, marquee cohesion sprint, 2026-11-07):
 * the sentence above, Set a goal under it as a small button with a 44pt target.
 */
describe('the invitation', () => {
  beforeEach(() => {
    mockTables.watch_goals = [];
    mockTables.goal_watch_events = [];
  });

  it.each([
    [320, 1, 'light'],
    [390, 1, 'light'],
    [320, 1.6, 'light'],
    [390, 1.6, 'light'],
    [430, 2, 'light'],
    [390, 1, 'dark'],
  ] as const)('fits the owner action at %i / %s in %s', async (width, fontScale, name) => {
    mockWindow = { ...mockWindow, width, fontScale };
    await renderWithProviders(
      <ThemeContext.Provider value={themeNamed(name)}>
        <GoalsSection userId="user-1" streakUserId="user-1" year={2026} headingSize="large" />
      </ThemeContext.Provider>,
    );
    const button = await screen.findByRole('button', { name: 'Set a goal' });
    if (HONEY) {
      const row = screen.getByLabelText('Your 2026');
      expect(row.props.accessibilityRole).toBe('header');
      expect(within(row).getByText('Your 2026')).toBeTruthy();
      expect(within(row).getByRole('button', { name: 'Set a goal' })).toBe(button);
      expect(button).toHaveStyle({ minHeight: 44 });
      expect(StyleSheet.flatten(button.props.style).borderWidth).toBeUndefined();
      expect(row).toHaveStyle({ flexDirection: 'row', flexWrap: 'wrap' });
      expect(StyleSheet.flatten(button.props.style).marginLeft).toBeUndefined();
      expect(screen.queryByTestId('goals-prompt-row')).toBeNull();
    } else {
      expect(within(screen.getByTestId('goals-prompt-row')).getByText('Set a goal')).toBeTruthy();
    }
    expect(screen.getByText(/Set a goal for how many films/)).toBeTruthy();
    await fireEvent.press(button);
    expect(screen.getByLabelText('Movies')).toBeTruthy();
    expect(mockRpcCalls).toEqual([]);
  });

  it('puts Set a goal under its sentence, small, with a 44pt target', async () => {
    await renderWithProviders(<GoalsSection userId="user-1" year={2026} />);
    const label = await waitFor(() => screen.getByText('Set a goal'));
    const copy = screen.getByText(/Set a goal for how many films/);
    // A column: the sentence's row holds nothing beside it.
    expect(StyleSheet.flatten(copy.parent!.props.style)?.flexDirection).not.toBe('row');
    let button = label.parent;
    while (button && button.props.accessibilityRole !== 'button') button = button.parent;
    const style = StyleSheet.flatten(
      typeof button!.props.style === 'function' ? button!.props.style({ pressed: false }) : button!.props.style,
    );
    expect(style.minHeight + button!.props.hitSlop.top + button!.props.hitSlop.bottom).toBe(44);
  });
});
