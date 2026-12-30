import { fireEvent, waitFor } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { renderWithProviders } from '@/test-utils/render';
import { theme } from '@/ui/tokens';
import { HONEY } from '@/ui/tokens/wine';

import { RankingSheet, type RankingSheetProps } from './RankingSheet';

/**
 * The controls under the two posters, and the way out of the reveal.
 *
 * Its own file rather than more of `RankingSheet.test.tsx`, which is already 900 lines
 * about the *session* — what each RPC is called with, what a lost reply means, what a
 * cancelled sheet owes the server. Nothing here is about any of that. These are
 * assertions about what a control looks like and what it is called, and mixing the two
 * kinds makes both harder to find.
 *
 * The mocks are deliberately a copy of that file's rather than a shared helper: a
 * fixture two suites edit is a fixture that grows a flag per suite, and this one is
 * fifteen lines.
 */

const mockRpc = jest.fn();
const mockPivotRead = jest.fn();
const mockRecallRead = jest.fn();
const mockCreditsRead = jest.fn();
const mockEpisodes = jest.fn();

/**
 * **The comparison at 320pt and 1.6× text** (BI3 visual review): Undo and Can't decide one
 * height, a longer name gets its third line, the two names (and so the two Details) level,
 * the two posters one width, and nothing pushed off a short phone.
 */
let mockWindow = { width: 320, height: 640, scale: 2, fontScale: 1.6 };
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => mockWindow,
}));

jest.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: (...args: unknown[]) => mockRpc(...args),
    from: () => ({
      // The comparison card and the recall sheet both read `media_items` and ask for
      // different shapes, so the column list is the honest discriminator — a mock that
      // dispatched on the table name would pass even if the two collapsed onto one key.
      select: (columns: string) => ({
        eq: () => ({
          single: () => (columns.includes('overview') ? mockRecallRead() : mockPivotRead()),
          eq: () => ({ maybeSingle: () => mockCreditsRead() }),
        }),
        then: (resolve: (value: unknown) => unknown) => resolve({ count: 1, error: null }),
      }),
    }),
  },
  startSessionRefresh: () => () => {},
}));

// `useSeasonEpisodes`' fallback fetch, reached only through the recall sheet on a
// season. Every other test in this file compares films and never touches it.
jest.mock('@/lib/tmdb-adapter', () => ({
  fetchSeasonEpisodes: () => mockEpisodes(),
}));

jest.mock('@/features/auth', () => ({
  useCurrentProfile: () => ({ id: 'user-1', username: 'sai', display_name: 'Sai' }),
}));

let issuedIds = 0;
jest.mock('expo-crypto', () => ({ randomUUID: () => `op-${(issuedIds += 1)}` }));

const SESSION = 'session-1';
const subject = {
  id: 'film-a',
  title: 'Film A',
  bucket: 'loved' as const,
  posterUri: null,
  kind: 'movie' as const,
};

const comparison = {
  data: { done: false, session_id: SESSION, pivot: 'film-p' },
  error: null,
};

const placement = {
  data: {
    done: true,
    position: 3,
    category: 'movies',
    bucket: 'loved',
    score: 8.7,
    adjustable: false,
  },
  error: null,
};

const answering = (...responses: unknown[]) => {
  let index = 0;
  mockRpc.mockImplementation(() =>
    Promise.resolve(responses[Math.min(index++, responses.length - 1)]),
  );
};

const callsTo = (fn: string) => mockRpc.mock.calls.filter(([name]) => name === fn);

/**
 * What a screen reader is told when the placement lands.
 *
 * The numeral itself is `accessibilityElementsHidden` — the panel above it carries a
 * summary label with the whole sentence, and hearing "8.7" twice is worse than hearing
 * it once — so this is the honest way to wait for the reveal.
 */
beforeEach(() => {
  mockRpc.mockReset();
  mockPivotRead.mockReset();
  mockPivotRead.mockResolvedValue({
    data: { id: 'film-p', kind: 'movie', title: 'Film P', poster_path: null },
    error: null,
  });
  mockRecallRead.mockReset();
  mockRecallRead.mockResolvedValue({
    data: {
      id: 'film-p',
      kind: 'movie',
      title: 'Film P',
      season_number: null,
      release_date: '1998-01-01',
      runtime_minutes: 117,
      episode_count: null,
      overview: 'A courier misplaces a briefcase.',
      poster_path: null,
      backdrop_path: null,
      genres: ['Thriller'],
      certification: 'R',
      parent: null,
    },
    error: null,
  });
  mockEpisodes.mockReset();
  mockEpisodes.mockResolvedValue([]);
  mockCreditsRead.mockReset();
  mockCreditsRead.mockResolvedValue({
    data: {
      payload: {
        cast: [{ id: 1, name: 'A Name' }],
        crew: [{ name: 'A Director', job: 'Director' }],
      },
    },
    error: null,
  });
});

const openSheet = async (props: Partial<RankingSheetProps> = {}) => {
  const onClose = jest.fn();
  const view = await renderWithProviders(
    <RankingSheet subject={subject} onClose={onClose} surface="search" {...props} />,
  );

  return {
    ...view,
    onClose,
    card: (title: string) => view.getByLabelText(`Choose ${title}`),
    /** A card is not answerable until the opponent is on screen. */
    ready: async (title: string) =>
      waitFor(() =>
        expect(view.getByLabelText(`Choose ${title}`).props.accessibilityState.disabled).toBe(
          false,
        ),
      ),
  };
};

const flat = (style: unknown) => StyleSheet.flatten(style as never) as Record<string, unknown>;

(HONEY ? describe : describe.skip)('the comparison at large text on a narrow phone (new layout)', () => {
  beforeEach(() => {
    mockWindow = { width: 320, height: 640, scale: 2, fontScale: 1.6 };
    mockPivotRead.mockResolvedValue({
      data: {
        id: 'film-p',
        kind: 'movie',
        title: 'The Assassination of Jesse James by the Coward Robert Ford',
        poster_path: null,
      },
      error: null,
    });
  });

  const opened = async () => {
    answering(comparison);
    const sheet = await openSheet();
    await sheet.ready('The Assassination of Jesse James by the Coward Robert Ford');
    return sheet;
  };

  it('draws Undo and Can\u2019t decide one height: the row stretches both to its tallest', async () => {
    const sheet = await opened();
    expect(flat(sheet.getByTestId('ranking-controls').props.style).alignItems).toBe('stretch');
    const undo = flat(sheet.getByLabelText('Undo the last comparison').props.style);
    const skip = flat(sheet.getByLabelText("Can't decide between these").props.style);
    for (const style of [undo, skip]) {
      expect(style).toMatchObject({ flexGrow: 1, alignSelf: 'stretch' });
    }
    expect(undo.minHeight).toBe(skip.minHeight);
    // Both still labelled in full, neither clamped to one line.
    expect(sheet.getByText('Undo')).toBeTruthy();
    expect(sheet.getByText("Can't decide").props.numberOfLines).toBeUndefined();
  });

  it('gives a long name a third line, in a box as tall on both cards so the info buttons stay level', async () => {
    const sheet = await opened();
    const boxes = sheet.getAllByTestId('ranking-card-title');
    expect(boxes).toHaveLength(2);
    const tall = 3 * theme.typography.callout.lineHeight * 1.6;
    for (const box of boxes) {
      expect(flat(box.props.style).minHeight).toBe(tall);
    }
    expect(sheet.getByText('The Assassination of Jesse James by the Coward Robert Ford').props.numberOfLines).toBe(3);
    // P17: the info buttons ride the posters' corners, so nothing under the titles moves.
    expect(sheet.getAllByTestId('ranking-card-info')).toHaveLength(2);
    expect(sheet.queryByText('Details')).toBeNull();
  });

  it('keeps the two posters one width, and smaller, so the controls stay on a short phone', async () => {
    const sheet = await opened();
    const widths = sheet
      .getAllByTestId('ranking-card-title')
      .map((box) => box.parent?.parent?.parent)
      .map((card) => flat(card?.props.style).maxWidth);
    expect(widths[0]).toBe(widths[1]);
    const room = 320 - theme.layout.gutter * 2 - theme.space[2] * 2 - 2;
    const expected = Math.max(
      theme.poster.md.width,
      Math.min(Math.floor(room / 2), Math.floor(640 * 0.3 * theme.layout.aspect.poster), 180),
    );
    expect(widths[0]).toBe(expected);
    expect(sheet.getByLabelText('Undo the last comparison')).toBeTruthy();
    expect(sheet.getByLabelText("Can't decide between these")).toBeTruthy();
  });

  it('keeps two lines and the taller posters at the default text size', async () => {
    mockWindow = { width: 320, height: 640, scale: 2, fontScale: 1 };
    const sheet = await opened();
    for (const box of sheet.getAllByTestId('ranking-card-title')) {
      expect(flat(box.props.style).minHeight).toBe(2 * theme.typography.callout.lineHeight);
    }
    expect(
      sheet.getByText('The Assassination of Jesse James by the Coward Robert Ford').props.numberOfLines,
    ).toBe(2);
  });
});
