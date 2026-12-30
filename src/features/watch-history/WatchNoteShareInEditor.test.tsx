import { act, fireEvent, waitFor, within } from '@testing-library/react-native';
import { Alert } from 'react-native';

import type { Postgrest } from '@/test-utils/postgrest';
import { renderWithProviders } from '@/test-utils/render';

// Imported from `app/` by path, as the other Watch History suites do: a test file inside
// `app/` would be picked up by expo-router's require.context (app-directory.test.ts).
import WatchHistoryScreen from '../../../app/title/[id]/history';

/**
 * **Share a watch's note as a review, from the editor** (founder QA, 2026-11-16).
 *
 * *Edit watch → Note* carries the composer's two claims, both off when it opens. Save writes
 * this watch's own note (`set_watch_details`) and — only when *Share as a review* is on — then
 * publishes a copy as the title's review (`save_note`, public, with the spoiler choice), after
 * asking when that would replace a different stored note. The watch's note stays private and
 * the two are never tied together afterwards. Runs the real screen and writers against the
 * PostgREST stand-in; `set_watch_details` is applied to its `watch_events`, `save_note` is
 * recorded (its row and version checks are `supabase/tests`').
 */

const mockBack = jest.fn();
/** The route's params: `edit` names a watch to open, as the title page's Edit sends it. */
let mockParams: Record<string, string> = { id: 'film-1' };
jest.mock('expo-router', () => ({
  useLocalSearchParams: () => mockParams,
  useRouter: () => ({
    back: mockBack,
    replace: jest.fn(),
    push: jest.fn(),
    canGoBack: () => true,
  }),
  Stack: { Screen: () => null },
}));

// The rating and comparison sheets are the title page's own; nothing here opens them.
/** The LogSheet's props on each draw: what Edit review opens, without drawing the sheet. */
const mockLogSheet = jest.fn();
jest.mock('@/features/collection/LogSheet', () => ({
  LogSheet: (props: unknown) => {
    mockLogSheet(props);
    return null;
  },
}));
jest.mock('@/features/ranking/RankingSheet', () => ({ RankingSheet: () => null }));
jest.mock('@/features/awards/celebration-queue', () => ({
  useCelebrationHandoff: () => jest.fn(),
}));
jest.mock('@/features/watch-history/use-history-title', () => ({
  useHistoryTitle: () => ({
    data: {
      id: 'film-1',
      title: 'Top Gun: Maverick',
      year: 2022,
      posterUri: null,
      kind: 'movie',
    },
  }),
}));
jest.mock('@/features/auth/session', () => ({
  useCurrentProfile: () => ({ id: 'user-1', username: 'qa_a', display_name: 'QA account A' }),
}));
jest.mock('@/lib/analytics', () => ({ track: jest.fn() }));
const mockInvalidate = jest.fn();
jest.mock('@/features/collection/invalidate', () => {
  const actual = jest.requireActual('@/features/collection/invalidate');
  return {
    ...actual,
    invalidateAfterCollectionChange: (...args: unknown[]) => {
      mockInvalidate(...args);
      return actual.invalidateAfterCollectionChange(...args);
    },
  };
});
jest.mock('@/features/collection/use-companions', () => ({
  ...jest.requireActual('@/features/collection/use-companions'),
  useTaggablePeople: () => ({
    data: [{ id: 'friend-1', username: 'qa_b', name: 'QA account B', avatarUri: null }],
    isPending: false,
  }),
}));
/**
 * The title's review, as the log state reads it: public and spoiler-flagged, so a watch
 * editor that still read it would show it, and one that still wrote it would republish it.
 */
const mockTitleNote: { note: string; visibility: 'public' | 'private' } = {
  note: '',
  visibility: 'private',
};
/** False while the title's log state is still loading (or failed): no data at all. */
let mockLogLoaded = true;
jest.mock('@/features/collection/use-log-state', () => ({
  useLogState: () => ({
    data: !mockLogLoaded
      ? undefined
      : {
          note: mockTitleNote.note,
          noteVisibility: mockTitleNote.visibility,
          noteSpoilers: false,
          noteVersion: '2026-11-01T00:00:00Z',
          ranked: true,
        },
  }),
}));

/**
 * PostgREST, with `set_watch_details` applied to `watch_events` as the function applies it
 * (`_apply_watch_details`, 20261014000100): the note trimmed, empty is null; companions
 * replaced only when an array is sent. Every other function is only recorded.
 */
jest.mock('@/lib/supabase', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { createPostgrest } = require('@/test-utils/postgrest');
  const client = createPostgrest();
  (globalThis as { __pg?: unknown }).__pg = client;
  const profiles: Record<string, unknown> = {
    'friend-1': {
      id: 'friend-1',
      username: 'qa_b',
      display_name: 'QA account B',
      avatar_path: null,
    },
  };
  const rpc = (name: string, args: Record<string, unknown> = {}): Promise<unknown> => {
    // A test can hold the write open (`hold`), to see what the editor does meanwhile.
    const held = (globalThis as { __held?: Promise<void> | null }).__held;
    if (name === 'set_watch_details' && held) {
      (globalThis as { __held?: Promise<void> | null }).__held = null;
      return held.then(() => rpc(name, args));
    }
    // A test can have the next call to one function land, then lose its answer (B1225).
    const lost = globalThis as { __landThenDrop?: { name: string; land: () => void } | null };
    if (lost.__landThenDrop && lost.__landThenDrop.name === name) {
      const { land } = lost.__landThenDrop;
      lost.__landThenDrop = null;
      land();
      client.rpcCalls.push({ name, args });
      return Promise.reject(new Error('connection dropped'));
    }
    // A test can have the next `save_note` refused as a version conflict (its 55000).
    const g = globalThis as { __conflictOnce?: (() => void) | null };
    if ((name === 'save_note' || name === 'set_watch_sharing') && g.__conflictOnce) {
      g.__conflictOnce(); // what the server now holds, for the re-read to find
      g.__conflictOnce = null;
      client.rpcCalls.push({ name, args });
      return Promise.resolve({ data: null, error: { code: '55000', message: 'note changed' } });
    }
    if (name === 'set_watch_details' && !client.broken.has(name)) {
      const rows = client.tables.watch_events as Record<string, unknown>[];
      const index = rows.findIndex((row) => row.id === args.p_watch_event_id);
      if (index < 0) {
        client.rpcCalls.push({ name, args });
        return Promise.resolve({
          data: null,
          error: { code: 'P0002', message: 'no such watch' },
        });
      }
      // The note the editor opened on, compared as the server does (B403R R28).
      const expected = args.p_expected_note;
      if (
        typeof expected === 'string' &&
        ((rows[index]!.note as string | null) ?? '') !== expected.trim()
      ) {
        client.rpcCalls.push({ name, args });
        return Promise.resolve({ data: null, error: { code: '55000', message: 'note changed' } });
      }
      const note =
        typeof args.p_note === 'string' && args.p_note.trim() ? args.p_note.trim() : null;
      const companionIds = args.p_companion_ids as string[] | null;
      rows[index] = {
        ...rows[index],
        note,
        ...(companionIds
          ? { companions: companionIds.map((id) => ({ companion: profiles[id] ?? null })) }
          : {}),
      };
    }
    return client.rpc(name, args);
  };
  return { supabase: { from: client.from, rpc }, startSessionRefresh: () => () => {} };
});

const pg = () => (globalThis as unknown as { __pg: Postgrest }).__pg;

const THIRD_NOTE = 'Third time, on the big screen, and it still lands.';
const REVIEW = {
  user_id: 'user-1',
  media_item_id: 'film-1',
  note: 'The title review.',
  note_visibility: 'public',
  note_spoilers: true,
};

const eventRow = (
  id: string,
  watchedOn: string,
  extra: { note?: string | null; companions?: unknown[]; shared?: boolean; spoilers?: boolean } = {},
) => ({
  id,
  note_visibility: extra.shared ? 'public' : 'private',
  note_has_spoilers: extra.spoilers ?? false,
  media_item_id: 'film-1',
  watched_on: watchedOn,
  basis: 'reader',
  import_ref: null,
  recorded_at: `${watchedOn}T20:00:00Z`,
  note: extra.note ?? null,
  companions: extra.companions ?? [],
});

/** Three watches of one title, the third with QA account B and its own note. */
const seedThreeWatches = () => {
  const db = pg();
  db.tables.watch_events = [
    eventRow('w1', '2022-06-01', { note: 'First time, opening weekend.' }),
    eventRow('w2', '2024-03-10'),
    eventRow('w3', '2026-10-24', {
      note: THIRD_NOTE,
      companions: [
        {
          companion: {
            id: 'friend-1',
            username: 'qa_b',
            display_name: 'QA account B',
            avatar_path: null,
          },
        },
      ],
    }),
  ];
  db.tables.ranking_placements = [
    {
      id: 'p1',
      media_item_id: 'film-1',
      kind: 'first',
      outcome: 'placed',
      position: 2,
      category_size: 11,
      from_position: null,
      score: '9.2',
      bucket: 'loved',
      watch_event_id: null,
      created_at: '2022-06-01T20:01:00Z',
    },
  ];
  db.tables.feed_events = [
    {
      actor_id: 'user-1',
      media_item_id: 'film-1',
      type: 'title_ranked',
      payload: { score: 9.2, bucket: 'loved', watch_event_id: null },
      created_at: '2022-06-01T20:01:00Z',
    },
  ];
  db.tables.user_media = [{ ...REVIEW }];
};

const notes = () =>
  Object.fromEntries(
    (pg().tables.watch_events as { id: string; note: string | null }[]).map((row) => [
      row.id,
      row.note,
    ]),
  );

type View = Awaited<ReturnType<typeof renderWithProviders>>;

const open = async (view: View, id: string) => {
  await fireEvent.press(view.getByTestId(`watch-edit-${id}`));
  const editor = within(view.getByTestId(`watch-editor-${id}`));
  await fireEvent.press(editor.getByLabelText(/^Note/));
  return editor;
};

/** The note field inside one watch's editor. */
const field = (editor: ReturnType<typeof within>) =>
  within(editor.getByTestId('watch-note-editor')).getByLabelText('Note');

const save = async (view: View, id: string) =>
  fireEvent.press(
    within(view.getByTestId(`watch-editor-${id}`)).getByRole('button', { name: 'Save' }),
  );

const loaded = async () => {
  const view = await renderWithProviders(<WatchHistoryScreen />);
  await waitFor(() => expect(view.getByTestId('watch-row-w1')).toBeTruthy());
  return view;
};

let alert: jest.SpyInstance;

beforeEach(() => {
  const db = pg();
  for (const key of Object.keys(db.tables)) delete db.tables[key];
  db.rpcCalls.length = 0;
  db.broken.clear();
  seedThreeWatches();
  mockTitleNote.note = '';
  mockTitleNote.visibility = 'private';
  mockLogLoaded = true;
  (globalThis as { __conflictOnce?: (() => void) | null }).__conflictOnce = null;
  (globalThis as { __landThenDrop?: unknown }).__landThenDrop = null;
  alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
});

afterEach(() => alert.mockRestore());

const calls = (name: string) => pg().rpcCalls.filter((call) => call.name === name);
const shareChip = (editor: ReturnType<typeof within>) =>
  editor.getByLabelText('Share this note as a public review');
const spoilerChip = (editor: ReturnType<typeof within>) =>
  editor.getByLabelText('This note contains spoilers');
const failureText = (view: View, id: string) =>
  within(view.getByTestId(`watch-editor-${id}`)).queryByText(
    /saved on this watch|Write a note/,
  );

describe('Share as this watch’s review, decided in the editor (B403R)', () => {
  it('shows both claims before the note has ever been saved, both off', async () => {
    const view = await loaded();
    const editor = await open(view, 'w2'); // a watch with no note
    expect(field(editor).props.value).toBe('');
    expect(shareChip(editor).props.accessibilityState).toMatchObject({ checked: false });
    expect(spoilerChip(editor).props.accessibilityState).toMatchObject({ checked: false });
    expect(editor.getByTestId('note-claims-caption').props.children).toBe(
      'Only you see this note.',
    );
  });

  it('a private save writes this watch only: nothing is shared, no title review is touched', async () => {
    const view = await loaded();
    const editor = await open(view, 'w2');
    await fireEvent.changeText(field(editor), 'Just for me.');
    await save(view, 'w2');
    await waitFor(() => expect(view.queryByTestId('watch-editor-w2')).toBeNull());
    expect(pg().rpcCalls.map((call) => call.name)).toEqual(['set_watch_details']);
  });

  it('Share + Save writes the note, then shares this watch with its spoiler flag; never save_note', async () => {
    const view = await loaded();
    const editor = await open(view, 'w2');
    await fireEvent.changeText(field(editor), 'Better on the second watch.');
    await fireEvent.press(shareChip(editor));
    await fireEvent.press(spoilerChip(editor));
    expect(editor.getByTestId('note-claims-caption').props.children).toMatch(
      /review of this watch, hidden from every other reader until they tap Show/,
    );
    await save(view, 'w2');
    await waitFor(() => expect(view.queryByTestId('watch-editor-w2')).toBeNull());

    expect(pg().rpcCalls.map((call) => call.name)).toEqual(['set_watch_details', 'set_watch_sharing']);
    expect(notes().w2).toBe('Better on the second watch.');
    expect(calls('set_watch_sharing')[0]?.args).toMatchObject({
      p_watch_event_id: 'w2',
      p_visibility: 'public',
      p_spoilers: true,
      // The text it means to publish: the note just saved.
      p_expected_note: 'Better on the second watch.',
    });
  });

  it('never asks to replace the title’s review: another watch’s review is a different review', async () => {
    mockTitleNote.note = 'My review from the first time.';
    mockTitleNote.visibility = 'public';
    const view = await loaded();
    const editor = await open(view, 'w2');
    await fireEvent.changeText(field(editor), 'Second time.');
    await fireEvent.press(shareChip(editor));
    await save(view, 'w2');
    await waitFor(() => expect(view.queryByTestId('watch-editor-w2')).toBeNull());
    expect(alert).not.toHaveBeenCalled();
    expect(calls('save_note')).toHaveLength(0);
  });

  it('sharing an unchanged saved note shares it without rewriting the watch', async () => {
    const view = await loaded();
    const editor = await open(view, 'w3');
    await fireEvent.press(shareChip(editor));
    await save(view, 'w3');
    await waitFor(() => expect(view.queryByTestId('watch-editor-w3')).toBeNull());
    expect(pg().rpcCalls.map((call) => call.name)).toEqual(['set_watch_sharing']);
    expect(calls('set_watch_sharing')[0]?.args).toMatchObject({
      p_visibility: 'public',
      p_spoilers: false,
      p_expected_note: THIRD_NOTE,
    });
  });

  it('opens a shared watch as shared, and an edit to its text shares it again', async () => {
    pg().tables.watch_events = [
      eventRow('w1', '2022-06-01', { note: 'Shared one.', shared: true, spoilers: true }),
    ];
    const view = await loaded();
    const editor = await open(view, 'w1');
    expect(shareChip(editor).props.accessibilityState).toMatchObject({ checked: true });
    expect(spoilerChip(editor).props.accessibilityState).toMatchObject({ checked: true });
    await fireEvent.changeText(field(editor), 'Shared one, edited.');
    await save(view, 'w1');
    await waitFor(() => expect(view.queryByTestId('watch-editor-w1')).toBeNull());
    // The server takes any text change private; the editor shares it again, deliberately.
    expect(pg().rpcCalls.map((call) => call.name)).toEqual(['set_watch_details', 'set_watch_sharing']);
    expect(calls('set_watch_sharing')[0]?.args).toMatchObject({ p_visibility: 'public', p_spoilers: true });
  });

  it('turning Share off takes this watch’s review back, and only that', async () => {
    pg().tables.watch_events = [eventRow('w1', '2022-06-01', { note: 'Shared one.', shared: true })];
    const view = await loaded();
    const editor = await open(view, 'w1');
    await fireEvent.press(shareChip(editor));
    await save(view, 'w1');
    await waitFor(() => expect(view.queryByTestId('watch-editor-w1')).toBeNull());
    expect(pg().rpcCalls.map((call) => call.name)).toEqual(['set_watch_sharing']);
    expect(calls('set_watch_sharing')[0]?.args).toMatchObject({ p_visibility: 'private' });
  });

  it('a failed share keeps the saved note, says it was not shared, and Save shares it once', async () => {
    pg().broken.add('set_watch_sharing');
    const view = await loaded();
    const editor = await open(view, 'w2');
    await fireEvent.changeText(field(editor), 'Second chance.');
    await fireEvent.press(shareChip(editor));
    await save(view, 'w2');

    await waitFor(() => expect(failureText(view, 'w2')).toBeTruthy());
    expect(failureText(view, 'w2')?.props.children).toMatch(/saved on this watch/);
    expect(notes().w2).toBe('Second chance.');

    pg().broken.delete('set_watch_sharing');
    pg().rpcCalls.length = 0;
    await act(() => new Promise((resolve) => setTimeout(resolve, 650)));
    await save(view, 'w2');
    await waitFor(() => expect(view.queryByTestId('watch-editor-w2')).toBeNull());
    expect(pg().rpcCalls.map((call) => call.name)).toEqual(['set_watch_sharing']);
  });

  it('a share whose answer is lost is not a failed save, and Share off then makes this watch private (B1225)', async () => {
    (globalThis as { __landThenDrop?: unknown }).__landThenDrop = {
      name: 'set_watch_sharing',
      // The share lands on the server; only its answer is lost.
      land: () => {
        const rows = pg().tables.watch_events as Record<string, unknown>[];
        rows.find((row) => row.id === 'w2')!.note_visibility = 'public';
      },
    };
    const view = await loaded();
    const editor = await open(view, 'w2');
    await fireEvent.changeText(field(editor), 'Second chance.');
    await fireEvent.press(shareChip(editor));
    await save(view, 'w2');

    await waitFor(() => expect(failureText(view, 'w2')).toBeTruthy());
    expect(failureText(view, 'w2')?.props.children).toMatch(/couldn’t confirm it was shared/);
    expect(notes().w2).toBe('Second chance.');

    // Unsure, the reader turns Share off: no "only you" until a write says so.
    const again = within(view.getByTestId('watch-editor-w2'));
    await fireEvent.press(shareChip(again));
    expect(again.getByTestId('note-claims-caption').props.children).toBe(
      'It may be shared now. Save makes it private.',
    );

    pg().rpcCalls.length = 0;
    await act(() => new Promise((resolve) => setTimeout(resolve, 650)));
    await save(view, 'w2');
    await waitFor(() => expect(view.queryByTestId('watch-editor-w2')).toBeNull());
    expect(pg().rpcCalls.map((call) => call.name)).toEqual(['set_watch_sharing']);
    expect(calls('set_watch_sharing')[0]?.args).toMatchObject({
      p_watch_event_id: 'w2',
      p_visibility: 'private',
    });
  });

  /**
   * **Near the limit, the count and no privacy claim it cannot keep** (B1225 C). Private, it
   * says "Only you see this note · 900/1000"; shared, or unsure after a lost sharing answer,
   * the count alone.
   */
  it('near the limit says only the count while shared or unsure, and who sees it while private', async () => {
    (globalThis as { __landThenDrop?: unknown }).__landThenDrop = {
      name: 'set_watch_sharing',
      land: () => {
        const rows = pg().tables.watch_events as Record<string, unknown>[];
        rows.find((row) => row.id === 'w2')!.note_visibility = 'public';
      },
    };
    const view = await loaded();
    const editor = await open(view, 'w2');
    const hint = () =>
      within(view.getByTestId('watch-editor-w2')).getByTestId('watch-note-private-hint').props
        .children;
    await fireEvent.changeText(field(editor), 'x'.repeat(900));
    expect(hint()).toBe('Only you see this note · 900/1000');

    await fireEvent.press(shareChip(editor));
    expect(hint()).toBe('900/1000');

    await save(view, 'w2');
    await waitFor(() => expect(failureText(view, 'w2')).toBeTruthy());
    const again = within(view.getByTestId('watch-editor-w2'));
    await fireEvent.press(shareChip(again));
    expect(again.getByTestId('note-claims-caption').props.children).toBe(
      'It may be shared now. Save makes it private.',
    );
    expect(hint()).toBe('900/1000');
    expect(again.queryAllByText(/Only you see this note/)).toHaveLength(0);
  });

  it('a note changed on another device is not shared: it says so, keeps the draft and re-reads', async () => {
    (globalThis as { __conflictOnce?: (() => void) | null }).__conflictOnce = () => {};
    const view = await loaded();
    const editor = await open(view, 'w3');
    await fireEvent.press(shareChip(editor));
    mockInvalidate.mockClear();
    await save(view, 'w3');
    await waitFor(() =>
      expect(within(view.getByTestId('watch-editor-w3')).getByText(/changed on another device/)).toBeTruthy(),
    );
    expect(field(within(view.getByTestId('watch-editor-w3'))).props.value).toBe(THIRD_NOTE);
    expect(mockInvalidate).toHaveBeenCalled();
  });

  it('offers no second review on the watch the title’s review belongs to', async () => {
    pg().tables.user_media = [{ user_id: 'user-1', media_item_id: 'film-1', note_watch_event_id: 'w1' }];
    const view = await loaded();
    expect(view.queryByTestId('watch-share-w1')).toBeNull();
    const editor = await open(view, 'w1');
    expect(editor.queryByLabelText('Share this note as a public review')).toBeNull();
    expect(editor.getByText(/your review of this title belongs to this watch/i)).toBeTruthy();
    // Another watch still can.
    await fireEvent.press(
      within(view.getByTestId('watch-editor-w1')).getByRole('button', { name: 'Cancel' }),
    );
    const other = await open(view, 'w3');
    expect(shareChip(other)).toBeTruthy();
  });

  it('Share with no text asks for a note instead of sharing an empty review', async () => {
    const view = await loaded();
    const editor = await open(view, 'w2');
    await fireEvent.press(shareChip(editor));
    await save(view, 'w2');
    await waitFor(() => expect(failureText(view, 'w2')).toBeTruthy());
    expect(pg().rpcCalls).toEqual([]);
  });

  it('Cancel drops the draft and the choices: nothing written, and the next open is as saved', async () => {
    const view = await loaded();
    const editor = await open(view, 'w2');
    await fireEvent.changeText(field(editor), 'Never mind.');
    await fireEvent.press(shareChip(editor));
    await fireEvent.press(
      within(view.getByTestId('watch-editor-w2')).getByRole('button', { name: 'Cancel' }),
    );
    expect(pg().rpcCalls).toEqual([]);
    const again = await open(view, 'w2');
    expect(field(again).props.value).toBe('');
    expect(shareChip(again).props.accessibilityState).toMatchObject({ checked: false });
  });
});

/**
 * **Every watch shows its own review in Watch History** (B403R R22; the founder's first
 * issue, "reviews are not showing in the watches tab"). The title's review A belongs to
 * the watch it was written at, and is drawn there even when that watch has no note of its
 * own. A shared B and a private C are each their own, labelled. A and a personal note on
 * the same watch are two things, each labelled; editing one never writes the other.
 */
describe('each watch shows its own review (B403R R22)', () => {
  const A = 'A: the ending';
  const B = 'B: kinder second time';
  const C = 'C: only for me';

  const seedMarty = ({ personal = null as string | null, anchor = 'w1' as string | null } = {}) => {
    const db = pg();
    db.tables.watch_events = [
      eventRow('w1', '2026-12-01', { note: personal }),
      eventRow('w2', '2026-12-08', { note: B, shared: true }),
      eventRow('w3', '2026-12-15', { note: C }),
    ];
    db.tables.ranking_placements = [
      {
        id: 'p1',
        media_item_id: 'film-1',
        kind: 'first',
        outcome: 'placed',
        position: 1,
        category_size: 4,
        from_position: null,
        score: '10.0',
        bucket: 'loved',
        watch_event_id: null,
        created_at: '2026-12-01T20:01:00Z',
      },
      {
        id: 'p2',
        media_item_id: 'film-1',
        kind: 'rewatch',
        outcome: 'placed',
        position: 2,
        category_size: 4,
        from_position: 1,
        score: '9.1',
        bucket: 'loved',
        watch_event_id: 'w2',
        created_at: '2026-12-08T20:01:00Z',
      },
    ];
    db.tables.feed_events = [];
    db.tables.user_media = [
      {
        user_id: 'user-1',
        media_item_id: 'film-1',
        note: A,
        note_visibility: 'public',
        note_has_spoilers: true,
        note_watch_event_id: anchor,
      },
    ];
  };

  const card = (view: View, id: string) => within(view.getByTestId(`watch-row-${id}`));

  it('draws A on its own watch, which has no note of its own, labelled with its sharing', async () => {
    seedMarty();
    const view = await loaded();
    expect(card(view, 'w1').getByText(A)).toBeTruthy();
    expect(card(view, 'w1').getByTestId('watch-review-label-w1').props.children).toBe(
      'Your review · Public · Spoilers',
    );
    expect(card(view, 'w1').getByTestId('watch-score-w1')).toBeTruthy();
    // Each other watch is its own, and A is drawn once.
    expect(card(view, 'w2').getByText(B)).toBeTruthy();
    expect(card(view, 'w2').getByTestId('watch-note-label-w2').props.children).toBe(
      'Your review · Public',
    );
    expect(card(view, 'w3').getByText(C)).toBeTruthy();
    expect(card(view, 'w3').getByTestId('watch-note-label-w3').props.children).toBe(
      'Private note',
    );
    expect(view.getAllByText(A)).toHaveLength(1);
  });

  it('keeps A and a personal note on the same watch apart: both labelled, and editing the note leaves A', async () => {
    seedMarty({ personal: 'Popcorn and a full house.' });
    const view = await loaded();
    expect(card(view, 'w1').getByText(A)).toBeTruthy();
    expect(card(view, 'w1').getByText('Popcorn and a full house.')).toBeTruthy();
    expect(card(view, 'w1').getByTestId('watch-note-label-w1').props.children).toBe(
      'Private note',
    );

    // The watch editor holds this watch's own note, never A.
    const editor = await open(view, 'w1');
    expect(field(editor).props.value).toBe('Popcorn and a full house.');
    await fireEvent.changeText(field(editor), 'Popcorn, a full house, and a late train.');
    await save(view, 'w1');
    await waitFor(() => expect(view.queryByTestId('watch-editor-w1')).toBeNull());

    const names = pg().rpcCalls.map((call) => call.name);
    expect(names).toContain('set_watch_details');
    expect(names).not.toContain('save_note');
    expect(names).not.toContain('set_watch_sharing');
    expect((pg().tables.user_media as { note: string }[])[0]!.note).toBe(A);
    await waitFor(() =>
      expect(card(view, 'w1').getByText('Popcorn, a full house, and a late train.')).toBeTruthy(),
    );
    expect(card(view, 'w1').getByText(A)).toBeTruthy();
  });

  it('opens A in the title’s own review composer from Edit review, never the watch editor', async () => {
    seedMarty();
    const view = await loaded();
    mockLogSheet.mockClear();
    await fireEvent.press(card(view, 'w1').getByTestId('watch-edit-review-w1'));
    await waitFor(() =>
      expect(mockLogSheet).toHaveBeenLastCalledWith(
        expect.objectContaining({
          title: expect.objectContaining({ id: 'film-1' }),
          noteIntent: 'review',
          openWriting: 'public',
        }),
      ),
    );
    expect(view.queryByTestId('watch-editor-w1')).toBeNull();
    expect(pg().rpcCalls).toEqual([]);
  });

  it('draws an unplaced review on no watch, rather than guessing one', async () => {
    seedMarty({ anchor: null });
    const view = await loaded();
    expect(view.queryByText(A)).toBeNull();
    expect(view.queryByTestId('watch-edit-review-w1')).toBeNull();
    expect(card(view, 'w2').getByText(B)).toBeTruthy();
  });

  it('draws the watches as before when the review read fails, as on an older server', async () => {
    seedMarty();
    pg().broken.add('user_media');
    const view = await loaded();
    expect(view.queryByText(A)).toBeNull();
    expect(card(view, 'w3').getByText(C)).toBeTruthy();
  });
});

describe('opened on one watch, and saved against what it opened on (B403R)', () => {
  afterEach(() => {
    mockParams = { id: 'film-1' };
  });

  it('opens the watch the route names, with that watch’s own text, once', async () => {
    seedThreeWatches();
    mockParams = { id: 'film-1', edit: 'w3' };
    const view = await loaded();
    const editor = await waitFor(() => within(view.getByTestId('watch-editor-w3')));
    await fireEvent.press(editor.getByLabelText(/^Note/));
    expect(field(editor).props.value).toBe(THIRD_NOTE);
    expect(view.queryByTestId('watch-editor-w1')).toBeNull();
    await fireEvent.press(editor.getByRole('button', { name: 'Cancel' }));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(view.queryByTestId('watch-editor-w3')).toBeNull();
  });

  it('opens nothing when the route names a watch that is not here', async () => {
    seedThreeWatches();
    mockParams = { id: 'film-1', edit: 'gone' };
    const view = await loaded();
    expect(view.queryByTestId(/^watch-editor-/)).toBeNull();
  });

  it('refuses details saved against a note another device has since changed, and shares nothing', async () => {
    seedThreeWatches();
    const view = await loaded();
    const editor = await open(view, 'w3');
    // Device 2 saves a private Y while this editor is open on the third note.
    const rows = pg().tables.watch_events as { id: string; note: string | null }[];
    rows.find((row) => row.id === 'w3')!.note = 'Y: private now';
    await fireEvent.changeText(field(editor), `${THIRD_NOTE} Again.`);
    await fireEvent.press(shareChip(editor));
    await save(view, 'w3');
    await waitFor(() =>
      expect(
        within(view.getByTestId('watch-editor-w3')).getByText(/changed on another device/),
      ).toBeTruthy(),
    );
    const details = pg().rpcCalls.find((call) => call.name === 'set_watch_details');
    expect(details?.args).toMatchObject({ p_expected_note: THIRD_NOTE });
    expect(pg().rpcCalls.map((call) => call.name)).not.toContain('set_watch_sharing');
    expect(notes().w3).toBe('Y: private now');
    // The draft stays in the editor.
    expect(field(within(view.getByTestId('watch-editor-w3'))).props.value).toBe(
      `${THIRD_NOTE} Again.`,
    );
  });
});
