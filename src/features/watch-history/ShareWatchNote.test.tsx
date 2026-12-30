import { act, fireEvent, waitFor } from '@testing-library/react-native';
import { Alert, type AlertButton } from 'react-native';

import type { Postgrest } from '@/test-utils/postgrest';
import { renderWithProviders } from '@/test-utils/render';

// Imported from `app/` by path, as the other Watch History suites do: a test file inside
// `app/` would be picked up by expo-router's require.context (app-directory.test.ts).
import WatchHistoryScreen from '../../../app/title/[id]/history';

/**
 * **B5 — Share as a review, from a watch's note.**
 *
 * The screen's half: which cards offer it, what it hands the title's composer, what it
 * asks before that composer would replace a review, and that none of it writes anything.
 * The composer's half — the draft held unwritten until *Share as a review*, then saved
 * through `save_note` — is `LogSheet.seed.test.tsx`, so the log sheet is recorded here
 * rather than drawn, as `WatchHistoryScreen.test.tsx` records it.
 *
 * The watches are the PostgREST stand-in's, so "the watch note is unchanged" is the stored
 * row read back, not a mock repeating itself.
 */

const mockBack = jest.fn();
jest.mock('expo-router', () => ({
  useLocalSearchParams: () => ({ id: 'film-1' }),
  useRouter: () => ({
    back: mockBack,
    replace: jest.fn(),
    push: jest.fn(),
    canGoBack: () => true,
  }),
  Stack: { Screen: () => null },
}));

type SheetProps = Record<string, unknown> & { title?: unknown };
const mockLogSheet: { props: SheetProps | null } = { props: null };
jest.mock('@/features/collection/LogSheet', () => ({
  LogSheet: (props: SheetProps) => {
    mockLogSheet.props = props;
    return null;
  },
}));
jest.mock('@/features/ranking/RankingSheet', () => ({ RankingSheet: () => null }));
jest.mock('@/features/awards/celebration-queue', () => ({
  useCelebrationHandoff: () => jest.fn(),
}));
const FILM = {
  id: 'film-1',
  title: 'Top Gun: Maverick',
  year: 2022,
  posterUri: null,
  kind: 'movie',
};
jest.mock('@/features/watch-history/use-history-title', () => ({
  useHistoryTitle: () => ({ data: FILM }),
}));
jest.mock('@/features/auth/session', () => ({
  useCurrentProfile: () => ({ id: 'user-1', username: 'qa_a', display_name: 'QA account A' }),
}));
jest.mock('@/lib/analytics', () => ({ track: jest.fn() }));
jest.mock('@/features/collection/use-companions', () => ({
  ...jest.requireActual('@/features/collection/use-companions'),
  useTaggablePeople: () => ({ data: [], isPending: false }),
}));

/** The title's note as the log state reads it; each test sets what is stored. */
const mockTitleNote: { note: string; noteVisibility: 'public' | 'private' } = {
  note: '',
  noteVisibility: 'private',
};
jest.mock('@/features/collection/use-log-state', () => ({
  useLogState: () => ({
    data: {
      note: mockTitleNote.note,
      noteVisibility: mockTitleNote.noteVisibility,
      noteSpoilers: false,
      noteVersion: '2026-11-01T00:00:00Z',
      ranked: true,
    },
  }),
}));

jest.mock('@/lib/supabase', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { createPostgrest } = require('@/test-utils/postgrest');
  const client = createPostgrest();
  (globalThis as { __pg?: unknown }).__pg = client;
  return {
    supabase: { from: client.from, rpc: client.rpc },
    startSessionRefresh: () => () => {},
  };
});

const pg = () => (globalThis as unknown as { __pg: Postgrest }).__pg;

const WATCH_NOTE = 'Third time, on the big screen, and it still lands.';

const eventRow = (id: string, watchedOn: string, note: string | null) => ({
  id,
  media_item_id: 'film-1',
  watched_on: watchedOn,
  basis: 'reader',
  import_ref: null,
  recorded_at: `${watchedOn}T20:00:00Z`,
  note,
  companions: [],
});


let alert: jest.SpyInstance;
/** The buttons of the last alert, by label. */

beforeEach(() => {
  const db = pg();
  for (const key of Object.keys(db.tables)) delete db.tables[key];
  db.rpcCalls.length = 0;
  db.broken.clear();
  db.tables.watch_events = [
    eventRow('w1', '2022-06-01', null),
    eventRow('w2', '2026-10-24', WATCH_NOTE),
  ];
  db.tables.ranking_placements = [];
  db.tables.feed_events = [];
  mockTitleNote.note = '';
  mockTitleNote.noteVisibility = 'private';
  mockLogSheet.props = null;
  alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
});

afterEach(() => alert.mockRestore());

const loaded = async () => {
  const view = await renderWithProviders(<WatchHistoryScreen />);
  await waitFor(() => expect(view.getByTestId('watch-row-w2')).toBeTruthy());
  return view;
};

describe('Share as a review, from a watch’s note (B5, per watch since B403R)', () => {
  it('is offered on a card with a saved, unshared note, beside its other acts, and only there', async () => {
    const view = await loaded();
    expect(view.getByTestId('watch-share-w2')).toBeTruthy();
    expect(view.getByTestId('watch-share-w2').props.accessibilityLabel).toMatch(
      /^Share this watch’s note as a review/,
    );
    // No note, nothing to share.
    expect(view.queryByTestId('watch-share-w1')).toBeNull();

    // Not while an editor is open: on that card the editor replaces the action line, and
    // on the others it would close the editor over its draft.
    await fireEvent.press(view.getByTestId('watch-edit-w1'));
    expect(view.queryByTestId('watch-share-w2')).toBeNull();
  });

  it('is not offered on a watch that is already shared', async () => {
    const rows = pg().tables.watch_events as Record<string, unknown>[];
    rows[1] = { ...rows[1], note_visibility: 'public' };
    const view = await loaded();
    expect(view.queryByTestId('watch-share-w2')).toBeNull();
  });

  it('opens this watch’s own editor with Share on: no question, no write, never the title’s composer', async () => {
    mockTitleNote.note = 'A different review, from the first time.';
    mockTitleNote.noteVisibility = 'public';
    const view = await loaded();
    await fireEvent.press(view.getByTestId('watch-share-w2'));

    await waitFor(() => expect(view.getByTestId('watch-editor-w2')).toBeTruthy());
    expect(
      view.getByLabelText('Share this note as a public review').props.accessibilityState,
    ).toMatchObject({ checked: true });
    expect(alert).not.toHaveBeenCalled();
    expect(mockLogSheet.props?.seedNote ?? null).toBeNull();
    expect(pg().rpcCalls).toEqual([]);
  });

  it('Save from there shares this watch only', async () => {
    const view = await loaded();
    await fireEvent.press(view.getByTestId('watch-share-w2'));
    await waitFor(() => expect(view.getByTestId('watch-editor-w2')).toBeTruthy());
    await fireEvent.press(view.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(view.queryByTestId('watch-editor-w2')).toBeNull());
    expect(pg().rpcCalls.map((call) => call.name)).toEqual(['set_watch_sharing']);
    expect(pg().rpcCalls[0]?.args).toMatchObject({ p_watch_event_id: 'w2', p_visibility: 'public' });
  });

  it('Cancel shares nothing, and the next open is as saved', async () => {
    const view = await loaded();
    await fireEvent.press(view.getByTestId('watch-share-w2'));
    await waitFor(() => expect(view.getByTestId('watch-editor-w2')).toBeTruthy());
    await fireEvent.press(view.getByRole('button', { name: 'Cancel' }));
    expect(pg().rpcCalls).toEqual([]);
    await fireEvent.press(view.getByTestId('watch-edit-w2'));
    await fireEvent.press(view.getByLabelText(/^Note/));
    expect(
      view.getByLabelText('Share this note as a public review').props.accessibilityState,
    ).toMatchObject({ checked: false });
  });
});

/**
 * **A share the reader discarded is not offered again** (L1p, shared). *Share as a review*
 * opens a watch's editor with Share on and is remembered for that watch; Rerank closed the
 * editor without forgetting it, so the next ordinary Edit opened with Share on again and a
 * date-only Save published the note.
 */
describe('Share as a review, discarded through Rerank (L1p)', () => {
  it('Share → Rerank → Discard → close the ranking → Edit: Share off, and a date-only Save shares nothing', async () => {
    const view = await loaded();
    await fireEvent.press(view.getByTestId('watch-share-w2'));
    await waitFor(() => expect(view.getByTestId('watch-editor-w2')).toBeTruthy());

    await fireEvent.press(view.getByTestId('watch-rerank-w2'));
    const buttons = (alert.mock.calls.at(-1)?.[2] ?? []) as AlertButton[];
    expect(buttons.map((button) => button.text)).toEqual(['Cancel', 'Discard', 'Save']);
    await act(async () => buttons.find((button) => button.text === 'Discard')?.onPress?.());
    await waitFor(() => expect(mockLogSheet.props?.title).toBeTruthy());
    expect(view.queryByTestId('watch-editor-w2')).toBeNull();

    await act(async () => (mockLogSheet.props?.onClose as () => void)());
    await fireEvent.press(view.getByTestId('watch-edit-w2'));
    await fireEvent.press(view.getByLabelText(/^Note/));
    expect(
      view.getByLabelText('Share this note as a public review').props.accessibilityState,
    ).toMatchObject({ checked: false });

    await fireEvent.press(view.getByText('Watch date'));
    await fireEvent.press(view.getByText('Earlier'));
    await fireEvent.press(view.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(view.queryByTestId('watch-editor-w2')).toBeNull());
    expect(pg().rpcCalls.map((call) => call.name)).not.toContain('set_watch_sharing');
  });
});
