const newEditor = process.env.EXPO_PUBLIC_BINGD_HONEY === '1';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { renderWithProviders } from '@/test-utils/render';

import { LogAnotherWatchSheet } from './LogAnotherWatchSheet';

/**
 * *Another watch*, and the note it writes (founder item 11, 2026-09-25; B401 R, 2026-12-15).
 *
 * B401 R reverses item 11's routing. The Note row here is **this viewing's own note**
 * (`watch_events.note`): empty when the sheet opens, owner-only by schema, and saved in the
 * same `log_rewatch_with_details` call as the viewing. The title's review (`user_media.note`,
 * `save_note`) is never read or written from this sheet; publishing a review stays an
 * explicit act in Watch History's *Edit watch*.
 *
 * The reader's commit here is still **choosing a bucket**, not a Save button, so the note
 * travels with that press.
 */

jest.mock('@/features/auth/session', () => ({
  useCurrentProfile: () => ({ id: 'user-1', username: 'sai', display_name: 'Sai' }),
  // The review editor's audience line reads the author's visibility through the session.
  useAuth: () => ({ status: 'ready', profile: { id: 'user-1', username: 'sai', display_name: 'Sai' } }),
}));

jest.mock('@/lib/analytics', () => ({ track: jest.fn() }));

/**
 * The author's profile visibility, as the review editor's audience line reads it. Mocked here
 * because this suite has no Supabase stand-in, and the real read would leave the machine.
 */
let mockAuthorVisibility: 'public' | 'private' = 'public';
jest.mock('@/features/profile/use-profile-visibility', () => ({
  // The real rule for when an answer counts as established; only the read is stood in for.
  ...jest.requireActual('@/features/profile/use-profile-visibility'),
  useProfileVisibility: () => ({
    isSuccess: true,
    isFetching: false,
    isStale: false,
    fetchStatus: 'idle',
    data: mockAuthorVisibility,
  }),
}));
beforeEach(() => {
  mockAuthorVisibility = 'public';
});

/** The reader's mutuals, as `useTaggablePeople` answers. Empty unless a test sets it. */
let mockPeople: { id: string; username: string; name: string; avatarUri: null }[] = [];
jest.mock('@/features/collection/use-companions', () => ({
  ...jest.requireActual('@/features/collection/use-companions'),
  useTaggablePeople: () => ({ data: mockPeople, isPending: false }),
}));

const mockRewatch = jest.fn((_input: unknown) =>
  Promise.resolve({ outcome: 'ok', watchEventId: 'w-new' }),
);
const mockNewOperationId = jest.fn(() => 'op-rewatch');
const mockShare = jest.fn((_input: unknown) => Promise.resolve({ outcome: 'ok' }));
jest.mock('./writes', () => ({
  logRewatch: (input: unknown) => mockRewatch(input),
  setWatchSharing: (input: unknown) => mockShare(input),
  newOperationId: () => mockNewOperationId(),
}));

const mockSaveNote = jest.fn((_input: unknown) =>
  Promise.resolve({ outcome: 'ok', noteVersion: '2026-09-25T00:00:00Z' }),
);
jest.mock('@/features/collection/writes', () => ({
  saveNote: (input: unknown) => mockSaveNote(input),
  newOperationId: () => 'op-note',
}));

const mockLogState = jest.fn(() => ({
  data: {
    note: '',
    noteVisibility: 'private' as const,
    noteSpoilers: false,
    noteVersion: null,
  },
}));
jest.mock('@/features/collection/use-log-state', () => ({
  useLogState: (...args: unknown[]) => mockLogState(...(args as [])),
}));

/** The local store behind the remembered Share choice (`note-visibility-pref`). */
const mockPrefs = new Map<string, unknown>();
jest.mock('@/lib/prefs', () => ({
  readPref: (name: string) => Promise.resolve(mockPrefs.get(name) ?? null),
  writePref: (name: string, value: unknown) => {
    mockPrefs.set(name, value);
    return Promise.resolve();
  },
}));

beforeEach(() => {
  mockPeople = [];
  mockPrefs.clear();
  mockRewatch.mockClear();
  mockShare.mockClear();
  mockSaveNote.mockClear();
  // B401 R: every test starts on a title with no note; a test that needs a review says so.
  mockLogState.mockClear();
  mockNewOperationId.mockImplementation(() => 'op-rewatch');
  mockLogState.mockImplementation(() => ({
    data: { note: '', noteVisibility: 'private' as const, noteSpoilers: false, noteVersion: null },
  }));
});

const draw = () =>
  renderWithProviders(
    <LogAnotherWatchSheet
      open
      title="The Operative"
      mediaItemId="film-1"
      onClose={() => {}}
      onRank={() => {}}
      onSaved={() => {}}
    />,
  );

/** The title already has a public review with spoilers, written at the first viewing. */
const REVIEW = 'Review from the first viewing.';
const titleHasPublicReview = () =>
  mockLogState.mockImplementation(
    () =>
      ({
        data: {
          note: REVIEW,
          noteVisibility: 'public',
          noteSpoilers: true,
          noteVersion: '2026-09-01T00:00:00Z',
        },
      }) as never,
  );

/** Lets pending promises run, so a write that must not happen has had its chance. */
const settle = () =>
  act(
    () =>
      new Promise<void>((resolve) => {
        setTimeout(resolve, 50);
      }),
  );

/**
 * **The note this viewing keeps** (B401 R, 2026-12-15): empty when the sheet opens, owner-only,
 * and sent with the watch it belongs to. RED on f71b42c, where this sheet edits and saves the
 * title's review instead. The last test is preservation (GREEN on f71b42c).
 */
describe('the note this viewing keeps', () => {
  it('opens empty, without the review the title already has', async () => {
    titleHasPublicReview();
    const view = await draw();

    await fireEvent.press(view.getByLabelText(newEditor?"Private note":/^Note/));

    await waitFor(() =>
      expect(view.getByPlaceholderText('What did you think?').props.value ?? '').toBe(''),
    );
    expect(view.queryByDisplayValue(REVIEW)).toBeNull();
    // Opening a composer is not an act: nothing is written until the reader commits.
    expect(mockSaveNote).not.toHaveBeenCalled();
    expect(mockRewatch).not.toHaveBeenCalled();
  });

  it('offers Share and Spoilers for this watch, both off, even for a reader who usually shares', async () => {
    mockPrefs.set('user-1.notes.share-choice', 'public');
    const view = await draw();

    await fireEvent.press(view.getByLabelText(newEditor?'bingd review':/^Note/));
    if(newEditor){expect(view.getByLabelText('Contains spoilers').props.accessibilityState.checked).toBe(false);return;}
    await waitFor(() => expect((newEditor ? view.getByRole('radio',{name:'Review'}) : view.getByLabelText('Share this note as a public review'))).toBeTruthy());
    expect((newEditor ? view.getByRole('radio',{name:'Review'}) : view.getByLabelText('Share this note as a public review')).props.accessibilityState).toMatchObject({
      checked: false,
    });
    if (newEditor) {
      expect(view.queryByLabelText('This note contains spoilers')).toBeNull();
      return;
    }
    expect(view.getByLabelText('This note contains spoilers').props.accessibilityState).toMatchObject({
      checked: false,
    });
  });

  it('shares this new watch after it is saved, with its spoiler flag and text, then ranks', async () => {
    titleHasPublicReview();
    const onRank = jest.fn();
    const view = await renderWithProviders(
      <LogAnotherWatchSheet open title="The Operative" mediaItemId="film-1" onClose={() => {}} onRank={onRank} onSaved={() => {}} />,
    );
    await fireEvent.press(view.getByLabelText(newEditor?'bingd review':/^Note/));
    await fireEvent.changeText(view.getByPlaceholderText('What did you think?'), 'Better second time.');
    if(newEditor){
      await fireEvent.press(view.getByLabelText('Contains spoilers'));
      await fireEvent.press(view.getByText('Save review'));
      expect(mockRewatch).not.toHaveBeenCalled();
      expect(mockShare).not.toHaveBeenCalled();
    } else {
      await fireEvent.press(view.getByLabelText('Share this note as a public review'));
      await fireEvent.press(view.getByLabelText('This note contains spoilers'));
    }
    await fireEvent.press(view.getByLabelText('I liked it'));

    await waitFor(() => expect(onRank).toHaveBeenCalledWith('w-new', expect.anything()));
    expect(mockShare).toHaveBeenCalledTimes(1);
    expect(mockShare.mock.calls[0]![0]).toMatchObject({
      watchEventId: 'w-new',
      visibility: 'public',
      spoilers: true,
      expectedNote: 'Better second time.',
    });
    expect(mockSaveNote).not.toHaveBeenCalled();
  });

  it('asks for a note before sharing an empty one, and saves nothing', async () => {
    const view = await draw();
    await fireEvent.press(view.getByLabelText(newEditor?'bingd review':/^Note/));
    if(newEditor){expect(view.getByRole('button',{name:'Save review'})).toBeDisabled();expect(mockRewatch).not.toHaveBeenCalled();expect(mockShare).not.toHaveBeenCalled();return;}
    await fireEvent.press((newEditor ? view.getByRole('radio',{name:'Review'}) : view.getByLabelText('Share this note as a public review')));
    await fireEvent.press(view.getByLabelText('I liked it'));
    await waitFor(() => expect(view.getByText(/Write a note to share it as a review/)).toBeTruthy());
    expect(mockRewatch).not.toHaveBeenCalled();
    expect(mockShare).not.toHaveBeenCalled();
  });

  it('a failed share keeps the sheet, says the watch is saved privately, and a retry shares then ranks', async () => {
    mockShare.mockImplementationOnce(() => Promise.resolve({ outcome: 'failed', message: 'Network down.' }));
    const onRank = jest.fn();
    const view = await renderWithProviders(
      <LogAnotherWatchSheet open title="The Operative" mediaItemId="film-1" onClose={() => {}} onRank={onRank} onSaved={() => {}} />,
    );
    await fireEvent.press(view.getByLabelText(newEditor?'bingd review':/^Note/));
    await fireEvent.changeText(view.getByPlaceholderText('What did you think?'), 'Kept private for now.');
    if(newEditor) await fireEvent.press(view.getByText('Save review'));else await fireEvent.press((newEditor ? view.getByRole('radio',{name:'Review'}) : view.getByLabelText('Share this note as a public review')));
    await fireEvent.press(view.getByLabelText('I liked it'));

    await waitFor(() => expect(view.getByText(/saved, but its note wasn’t shared/)).toBeTruthy());
    expect(onRank).not.toHaveBeenCalled();

    await fireEvent.press(view.getByLabelText('I liked it'));
    await waitFor(() => expect(onRank).toHaveBeenCalledWith('w-new', expect.anything()));
    // The same viewing, kept by its id: never logged again, so never a second watch and
    // never a replay that drops what changed (B1225).
    expect(mockRewatch).toHaveBeenCalledTimes(1);
    expect(mockShare).toHaveBeenCalledTimes(2);
    expect(mockShare.mock.calls[1]![0]).toMatchObject({
      watchEventId: 'w-new',
      visibility: 'public',
      expectedNote: 'Kept private for now.',
    });
  });

  it('sends the note with this watch, in the same call, and never writes the review', async () => {
    titleHasPublicReview();
    const view = await draw();

    await fireEvent.press(view.getByLabelText(newEditor?'Private note':/^Note/));
    await fireEvent.changeText(view.getByPlaceholderText('What did you think?'), 'Better second time.');
    if(newEditor) await fireEvent.press(view.getByText('Save private note'));
    await fireEvent.press(view.getByLabelText('I liked it'));

    await waitFor(() => expect(mockRewatch).toHaveBeenCalledTimes(1));
    expect(mockRewatch.mock.calls[0]![0]).toMatchObject({
      mediaItemId: 'film-1',
      note: 'Better second time.',
    });
    expect(mockSaveNote).not.toHaveBeenCalled();
    expect(mockPrefs.has('user-1.notes.share-choice')).toBe(false);
  });

  it('writes nothing when the reader leaves the note without choosing a band', async () => {
    titleHasPublicReview();
    const view = await draw();

    await fireEvent.press(view.getByLabelText(newEditor?'Private note':/^Note/));
    await fireEvent.changeText(view.getByPlaceholderText('What did you think?'), 'Changed my mind.');
    await fireEvent(view.getByPlaceholderText('What did you think?'), 'blur');
    await settle();

    expect(mockSaveNote).not.toHaveBeenCalled();
    expect(mockRewatch).not.toHaveBeenCalled();
  });

  it('keeps the typed note when the save fails, and sends it again on retry', async () => {
    mockRewatch.mockImplementationOnce(
      () => Promise.resolve({ outcome: 'failed', message: 'Could not save this watch.' }) as never,
    );
    const view = await draw();

    await fireEvent.press(view.getByLabelText(newEditor?'Private note':/^Note/));
    await fireEvent.changeText(view.getByPlaceholderText('What did you think?'), 'Held up.');
    if(newEditor) await fireEvent.press(view.getByText('Save private note'));
    await fireEvent.press(view.getByLabelText('It was fine'));
    await waitFor(() => expect(view.getByTestId('rewatch-error')).toBeTruthy());
    if(newEditor) expect(view.getByRole('button',{name:'Private note'})).toHaveTextContent(/Private noteEdit/);else     expect(view.getByDisplayValue('Held up.')).toBeTruthy();

    await fireEvent.press(view.getByLabelText('It was fine'));
    await waitFor(() => expect(mockRewatch).toHaveBeenCalledTimes(2));
    expect(mockRewatch.mock.calls[1]![0]).toMatchObject({ note: 'Held up.' });
  });

  const drawWith = (props: Partial<Parameters<typeof LogAnotherWatchSheet>[0]>) =>
    renderWithProviders(
      <LogAnotherWatchSheet open title="The Operative" mediaItemId="film-1" onClose={() => {}} onRank={() => {}} onSaved={() => {}} {...props} />,
    );

  it('dispatches one save for two presses in the same render', async () => {
    const view = await draw();
    const band = view.getByLabelText('It was fine');
    await act(async () => {
      await Promise.all([fireEvent.press(band), fireEvent.press(band)]);
    });
    await settle();
    expect(mockRewatch).toHaveBeenCalledTimes(1);
  });

  it('records but does not rank a save that returns after the sheet is gone', async () => {
    let release: (value: unknown) => void = () => {};
    mockRewatch.mockImplementationOnce(() => new Promise((resolve) => { release = resolve; }) as never);
    const onRank = jest.fn();
    const onSaved = jest.fn();
    const view = await drawWith({ onRank, onSaved });
    await fireEvent.press(view.getByLabelText('It was fine'));
    await waitFor(() => expect(mockRewatch).toHaveBeenCalled());
    await view.unmount();
    await act(async () => release({ outcome: 'ok', watchEventId: 'w-new' }));
    expect(onRank).not.toHaveBeenCalled();
    expect(onSaved).toHaveBeenCalledTimes(1);
    // No re-rank follows, so the caller refreshes now rather than holding for one (B403R P).
    expect(onSaved).toHaveBeenCalledWith({ ranking: false });
  });

  it('tells the caller a re-rank follows, so it can hold its refresh for it (B403R P)', async () => {
    mockRewatch.mockResolvedValueOnce({ outcome: 'ok', watchEventId: 'w-new' } as never);
    const onRank = jest.fn();
    const onSaved = jest.fn();
    const view = await drawWith({ onRank, onSaved });
    await fireEvent.press(view.getByLabelText('It was fine'));
    await waitFor(() => expect(onRank).toHaveBeenCalledWith('w-new', 'fine'));
    expect(onSaved).toHaveBeenCalledTimes(1);
    expect(onSaved).toHaveBeenCalledWith({ ranking: true });
  });

  it('retries an uncertain save under the same operation, with the details frozen', async () => {
    let n = 0;
    mockNewOperationId.mockImplementation(() => `op-${(n += 1)}`);
    mockRewatch.mockImplementationOnce(() => Promise.reject(new Error('timeout')) as never);
    const view = await draw();
    await fireEvent.press(view.getByLabelText(newEditor?'Private note':/^Note/));
    await fireEvent.changeText(view.getByPlaceholderText('What did you think?'), 'Held up.');
    if(newEditor) await fireEvent.press(view.getByText('Save private note'));
    await fireEvent.press(view.getByLabelText('It was fine'));
    await waitFor(() => expect(view.getByTestId('rewatch-error')).toBeTruthy());
    if(newEditor) expect(view.getByRole('button',{name:'Private note'})).toBeDisabled();else     expect(view.getByPlaceholderText('What did you think?').props.editable).toBe(false);
    await fireEvent.press(view.getByLabelText('It was fine'));
    await waitFor(() => expect(mockRewatch).toHaveBeenCalledTimes(2));
    expect(mockRewatch.mock.calls[1]![0]).toMatchObject({ operationId: 'op-1', note: 'Held up.' });
  });

  it('unlocks details after a definite refusal so a lapsed tag can be removed', async () => {
    let n = 0;
    mockNewOperationId.mockImplementation(() => `op-${(n += 1)}`);
    mockPeople = [{ id: 'u1', username: 'anna', name: 'Anna', avatarUri: null }];
    mockRewatch.mockImplementationOnce(
      () => Promise.resolve({ outcome: 'failed', message: 'You can only tag people who follow you back.' }) as never,
    );
    const onSaved = jest.fn();
    const view = await drawWith({ onSaved });
    await fireEvent.press(view.getByLabelText(/Who I watched with/));
    await fireEvent.press(view.getByLabelText('Anna'));
    await fireEvent.press(view.getByLabelText('It was fine'));
    await waitFor(() => expect(view.getByText('You can only tag people who follow you back.')).toBeTruthy());
    await fireEvent.press(view.getByLabelText('Remove Anna'));
    expect(view.queryByLabelText('Remove Anna')).toBeNull();
    await fireEvent.press(view.getByLabelText('It was fine'));
    await waitFor(() => expect(mockRewatch).toHaveBeenCalledTimes(2));
    expect(mockRewatch.mock.calls[1]![0]).toMatchObject({ operationId: 'op-2', companionIds: [] });
    expect(onSaved).toHaveBeenCalledTimes(1);
  });

  it('keeps a tagged person who is no longer taggable removable, without their name', async () => {
    let n = 0;
    mockNewOperationId.mockImplementation(() => `op-${(n += 1)}`);
    mockPeople = [{ id: 'u1', username: 'anna', name: 'Anna', avatarUri: null }];
    mockRewatch.mockImplementationOnce(() => {
      mockPeople = [];
      return Promise.resolve({
        outcome: 'failed',
        message: 'Someone you tagged can no longer be tagged. Remove them to save this watch.',
      }) as never;
    });

    const view = await draw();
    await fireEvent.press(view.getByLabelText(newEditor?'Private note':/^Note/));
    await fireEvent.changeText(view.getByPlaceholderText('What did you think?'), 'Held up.');
    if(newEditor) await fireEvent.press(view.getByText('Save private note'));
    await fireEvent.press(view.getByLabelText(/Who I watched with/));
    await fireEvent.press(view.getByLabelText('Anna'));
    await fireEvent.press(view.getByLabelText('It was fine'));
    await waitFor(() => expect(view.getByTestId('rewatch-error')).toBeTruthy());
    expect(view.queryByText('Anna')).toBeNull();
    await fireEvent.press(view.getByLabelText('Remove Unavailable person'));
    expect(view.queryByLabelText('Remove Unavailable person')).toBeNull();
    await fireEvent.press(view.getByLabelText('It was fine'));
    await waitFor(() => expect(mockRewatch).toHaveBeenCalledTimes(2));
    expect(mockRewatch.mock.calls[1]![0]).toMatchObject({
      operationId: 'op-2',
      companionIds: [],
      note: 'Held up.',
    });
  });

  it('refreshes after an uncertain failure and never ranks', async () => {
    mockRewatch.mockImplementationOnce(
      () => Promise.resolve({ outcome: 'failed', message: 'Network error', changed: true }) as never,
    );
    const onRank = jest.fn();
    const onSaved = jest.fn();
    const view = await drawWith({ onRank, onSaved });
    await fireEvent.press(view.getByLabelText('It was fine'));
    await waitFor(() => expect(view.getByTestId('rewatch-retry-hint')).toBeTruthy());
    expect(onSaved).toHaveBeenCalledTimes(1);
    expect(onSaved.mock.calls[0]![0]?.ranking ?? false).toBe(false);
    expect(onRank).not.toHaveBeenCalled();
  });

  it('refreshes after a thrown save that returns once the sheet is gone', async () => {
    let fail: (error: unknown) => void = () => {};
    mockRewatch.mockImplementationOnce(() => new Promise((_, reject) => { fail = reject; }) as never);
    const onRank = jest.fn();
    const onSaved = jest.fn();
    const view = await drawWith({ onRank, onSaved });
    await fireEvent.press(view.getByLabelText('It was fine'));
    await waitFor(() => expect(mockRewatch).toHaveBeenCalled());
    await view.unmount();
    await act(async () => fail(new Error('timeout')));
    expect(onSaved).toHaveBeenCalledTimes(1);
    expect(onRank).not.toHaveBeenCalled();
  });

  it('keeps the operation and the freeze when a refusal follows an uncertain try', async () => {
    let n = 0;
    mockNewOperationId.mockImplementation(() => `op-${(n += 1)}`);
    mockRewatch
      .mockImplementationOnce(() => Promise.reject(new Error('timeout')) as never)
      .mockImplementationOnce(() => Promise.resolve({ outcome: 'failed', message: 'Refused.' }) as never);
    const view = await draw();
    await fireEvent.press(view.getByLabelText('It was fine'));
    await waitFor(() => expect(view.getByTestId('rewatch-error')).toBeTruthy());
    await fireEvent.press(view.getByLabelText('It was fine'));
    await waitFor(() => expect(mockRewatch).toHaveBeenCalledTimes(2));
    expect(view.getByTestId('rewatch-retry-hint')).toBeTruthy();
    await fireEvent.press(view.getByLabelText('It was fine'));
    await waitFor(() => expect(mockRewatch).toHaveBeenCalledTimes(3));
    expect(mockRewatch.mock.calls.map(([input]) => (input as { operationId: string }).operationId)).toEqual([
      'op-1', 'op-1', 'op-1',
    ]);
  });

  it('dispatches nothing more after a known success', async () => {
    const view = await draw();
    await fireEvent.press(view.getByLabelText('It was fine'));
    await waitFor(() => expect(mockRewatch).toHaveBeenCalledTimes(1));
    await settle();
    await fireEvent.press(view.getByLabelText('It was fine'));
    await settle();
    expect(mockRewatch).toHaveBeenCalledTimes(1);
  });

  it('logs one watch when a band is pressed twice during a save', async () => {
    let release: (value: unknown) => void = () => {};
    mockRewatch.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = resolve;
        }) as never,
    );
    const view = await draw();

    await fireEvent.press(view.getByLabelText('It was fine'));
    await fireEvent.press(view.getByLabelText('It was fine'));
    await waitFor(() => expect(mockRewatch).toHaveBeenCalled());
    await act(async () => release({ outcome: 'ok', watchEventId: 'w-new' }));
    await settle();

    expect(mockRewatch).toHaveBeenCalledTimes(1);
  });
});

/**
 * **Who I watched with, in the draft this sheet saves on a bucket press** (founder QA,
 * 2026-11-19). The searchable picker is the log sheet's; what is this sheet's own is that a
 * tag is a draft until the watch is saved, so a failed save must keep the people chosen.
 */
describe('who I watched with, as a draft', () => {
  const person = (id: string, name: string, username = name.toLowerCase()) => ({
    id,
    username,
    name,
    avatarUri: null,
  });

  it('searches, keeps several chosen in view, and saves them with the watch', async () => {
    mockPeople = [person('u1', 'Anna'), person('u2', 'Raj', 'rajk'), person('u3', 'Zoë')];
    const view = await draw();
    await fireEvent.press(view.getByLabelText(/Who I watched with/));

    await fireEvent.press(view.getByLabelText('Anna'));
    await fireEvent.changeText(view.getByTestId('companion-search'), '@RAJK');
    expect(view.queryByLabelText('Anna')).toBeNull();
    await fireEvent.press(view.getByLabelText('Raj'));

    // Both stay visible as chips while the list is filtered to one name.
    expect(view.getByLabelText('Remove Anna')).toBeTruthy();
    expect(view.getByLabelText('Remove Raj')).toBeTruthy();
    expect(view.getByTestId('companion-count').props.children).toBe('2 of 10 selected');

    await fireEvent.press(view.getByLabelText('It was fine'));
    await waitFor(() => expect(mockRewatch).toHaveBeenCalledTimes(1));
    expect(mockRewatch.mock.calls[0]![0]).toMatchObject({ companionIds: ['u1', 'u2'] });
  });

  it('keeps the chosen people when the save fails, and sends them again on retry', async () => {
    mockPeople = [person('u1', 'Anna'), person('u2', 'Raj')];
    mockRewatch.mockImplementationOnce(
      () =>
        Promise.resolve({
          outcome: 'failed',
          message: 'You can only tag people who follow you back.',
        }) as never,
    );
    const view = await draw();
    await fireEvent.press(view.getByLabelText(/Who I watched with/));
    await fireEvent.press(view.getByLabelText('Anna'));
    await fireEvent.press(view.getByLabelText('Raj'));

    await fireEvent.press(view.getByLabelText('It was fine'));
    await waitFor(() =>
      expect(view.getByText('You can only tag people who follow you back.')).toBeTruthy(),
    );
    expect(view.getByLabelText('Remove Anna')).toBeTruthy();
    expect(view.getByLabelText('Remove Raj')).toBeTruthy();

    await fireEvent.press(view.getByLabelText('It was fine'));
    await waitFor(() => expect(mockRewatch).toHaveBeenCalledTimes(2));
    expect(mockRewatch.mock.calls[1]![0]).toMatchObject({ companionIds: ['u1', 'u2'] });
  });

  it('removes a person from the chip as well as from the row', async () => {
    mockPeople = [person('u1', 'Anna'), person('u2', 'Raj')];
    const view = await draw();
    await fireEvent.press(view.getByLabelText(/Who I watched with/));
    await fireEvent.press(view.getByLabelText('Anna'));
    await fireEvent.press(view.getByLabelText('Remove Anna'));

    expect(view.queryByLabelText('Remove Anna')).toBeNull();
    await fireEvent.press(view.getByLabelText('It was fine'));
    await waitFor(() => expect(mockRewatch).toHaveBeenCalledTimes(1));
    expect(mockRewatch.mock.calls[0]![0]).toMatchObject({ companionIds: [] });
  });
});

/**
 * **A share whose answer is lost** (B1225). The watch is saved; whether its note went public
 * is not known. The sheet keeps that watch by its id, freezes the details it was saved with,
 * never calls the note unshared or private until a sharing write says so, and ranks only once
 * this watch's sharing is what the reader chose. RED before B1225's implementation.
 */
describe('a share whose answer is lost (B1225)', () => {
  const sharing = async (onRank: jest.Mock) => {
    const view = await renderWithProviders(
      <LogAnotherWatchSheet open title="The Operative" mediaItemId="film-1" onClose={() => {}} onRank={onRank} onSaved={() => {}} />,
    );
    await fireEvent.press(view.getByLabelText(newEditor?'bingd review':/^Note/));
    await fireEvent.changeText(view.getByPlaceholderText('What did you think?'), 'Maybe public now.');
    if(newEditor) await fireEvent.press(view.getByText('Save review'));else await fireEvent.press((newEditor ? view.getByRole('radio',{name:'Review'}) : view.getByLabelText('Share this note as a public review')));
    await fireEvent.press(view.getByLabelText('I liked it'));
    return view;
  };
  const shareChip = (view: Awaited<ReturnType<typeof sharing>>) =>
    (newEditor ? view.getByRole('radio',{name:'Review'}) : view.getByLabelText('Share this note as a public review'));

  async function makePrivate(view:Awaited<ReturnType<typeof sharing>>){
    if(!newEditor) return fireEvent.press(shareChip(view));
    await fireEvent.press(view.getByText('Keep as a private note'));
  }
  it('does not call the note unshared, and freezes the details it was saved with', async () => {
    mockShare.mockImplementationOnce(() => Promise.reject(new Error('connection dropped')) as never);
    const onRank = jest.fn();
    const view = await sharing(onRank);

    await waitFor(() => expect(view.getByTestId('rewatch-error')).toBeTruthy());
    expect(view.getByTestId('rewatch-error').props.children).toMatch(
      /couldn’t confirm whether its note was shared/,
    );
    expect(view.queryByText(/wasn’t shared/)).toBeNull();
    expect(onRank).not.toHaveBeenCalled();
    // Saved as typed: frozen, so nothing typed now could be dropped by a retry.
    if(newEditor) await fireEvent.press(view.getByRole('button',{name:'bingd review'}));
    expect(view.getByPlaceholderText('What did you think?').props.editable).toBe(false);
  });

  it('Share off then makes this same watch private before it ranks, with no second log', async () => {
    mockShare.mockImplementationOnce(() => Promise.reject(new Error('connection dropped')) as never);
    const onRank = jest.fn();
    const view = await sharing(onRank);
    await waitFor(() => expect(view.getByTestId('rewatch-error')).toBeTruthy());

    await makePrivate(view);
    if(newEditor)expect(view.getByRole('button',{name:'Private note'})).toHaveTextContent(/Private noteEdit/);else expect(shareChip(view).props.accessibilityState).toMatchObject({ checked: false });
    // Never "only you" while it may be public.
    expect(view.getByTestId('note-claims-caption').props.children).toBe(
      'It may be shared now. Choose a band to make it private.',
    );

    await fireEvent.press(view.getByLabelText('I liked it'));
    await waitFor(() => expect(onRank).toHaveBeenCalledWith('w-new', expect.anything()));
    expect(mockRewatch).toHaveBeenCalledTimes(1);
    expect(mockShare).toHaveBeenCalledTimes(2);
    expect(mockShare.mock.calls[1]![0]).toMatchObject({ watchEventId: 'w-new', visibility: 'private' });
  });

  it('treats a refusal that may have landed as unknown, and does not rank while making it private fails', async () => {
    mockShare
      .mockImplementationOnce(
        () => Promise.resolve({ outcome: 'failed', message: 'Network error', changed: true }) as never,
      )
      .mockImplementationOnce(() => Promise.reject(new Error('connection dropped')) as never);
    const onRank = jest.fn();
    const view = await sharing(onRank);
    await waitFor(() => expect(view.getByTestId('rewatch-error')).toBeTruthy());
    expect(view.getByTestId('rewatch-error').props.children).toMatch(/couldn’t confirm whether/);

    await makePrivate(view);
    await fireEvent.press(view.getByLabelText('I liked it'));
    await waitFor(() => expect(mockShare).toHaveBeenCalledTimes(2));
    await waitFor(() =>
      expect(view.getByTestId('rewatch-error').props.children).toMatch(
        /couldn’t confirm its note is private/,
      ),
    );
    expect(mockShare.mock.calls[1]![0]).toMatchObject({ watchEventId: 'w-new', visibility: 'private' });
    expect(onRank).not.toHaveBeenCalled();
    expect(mockRewatch).toHaveBeenCalledTimes(1);
  });

  it('after a definite refusal, Share off ranks at once: the note is known to be private', async () => {
    mockShare.mockImplementationOnce(
      () => Promise.resolve({ outcome: 'failed', message: 'Refused.' }) as never,
    );
    const onRank = jest.fn();
    const view = await sharing(onRank);
    await waitFor(() => expect(view.getByText(/saved, but its note wasn’t shared/)).toBeTruthy());

    await makePrivate(view);
    if (newEditor) expect(view.getByRole('button',{name:'Private note'})).toHaveTextContent(/Private noteEdit/);
    else expect(view.getByTestId('note-claims-caption').props.children).toBe('Only you see this note.');
    await fireEvent.press(view.getByLabelText('I liked it'));
    await waitFor(() => expect(onRank).toHaveBeenCalledWith('w-new', expect.anything()));
    expect(mockRewatch).toHaveBeenCalledTimes(1);
    expect(mockShare).toHaveBeenCalledTimes(1);
  });

  /**
   * **Near the limit, the count and no privacy claim it cannot keep** (B1225 C). Private, it
   * says "Only you see this note · 900/1000"; shared, or unsure after a lost sharing answer,
   * the count alone.
   */
  it('near the limit says only the count while shared or unsure, and who sees it while private', async () => {
    mockShare.mockImplementationOnce(() => Promise.reject(new Error('connection dropped')) as never);
    const view = await renderWithProviders(
      <LogAnotherWatchSheet open title="The Operative" mediaItemId="film-1" onClose={() => {}} onRank={jest.fn()} onSaved={() => {}} />,
    );
    const hint = () => view.getByTestId('watch-note-private-hint').props.children;
    await fireEvent.press(view.getByLabelText(newEditor?'bingd review':/^Note/));
    await fireEvent.changeText(view.getByPlaceholderText('What did you think?'), 'x'.repeat(900));
    if(newEditor) {
      expect(view.getByText('900/1000')).toBeTruthy();
      await fireEvent.changeText(view.getByPlaceholderText('What did you think?'),'x'.repeat(1001));
      expect(view.getByRole('button',{name:'Save review'})).toBeDisabled();
      await fireEvent.changeText(view.getByPlaceholderText('What did you think?'),'x'.repeat(900));
      await fireEvent.press(view.getByText('Save review'));
      await fireEvent.press(view.getByLabelText('I liked it'));
      await waitFor(()=>expect(view.getByTestId('rewatch-error')).toBeTruthy());
      await makePrivate(view);
      expect(view.getByText('It may be shared now. Choose a band to make it private.')).toBeTruthy();
      expect(view.queryAllByText(/Only you see this note/)).toHaveLength(0);
      return;
    }
    expect(hint()).toBe(newEditor?'900/1000':'Only you see this note · 900/1000');

    await makePrivate(view);
    expect(hint()).toBe('900/1000');

    await fireEvent.press(view.getByLabelText('I liked it'));
    await waitFor(() => expect(view.getByTestId('rewatch-error')).toBeTruthy());
    await makePrivate(view);
    expect(view.getByTestId('note-claims-caption').props.children).toBe(
      'It may be shared now. Choose a band to make it private.',
    );
    expect(hint()).toBe('900/1000');
    expect(view.queryAllByText(/Only you see this note/)).toHaveLength(0);
  });
});

/**
 * **P17, new layout: the log page, the same as logging a title** (owner review). A full
 * page under the same artwork head and back bar; *Watched with · Watch date · Note · Share
 * as review*, then How was it? last. Share is off for every new viewing, its own row, and
 * nothing is written until a band is chosen.
 */
(process.env.EXPO_PUBLIC_BINGD_HONEY === '1' ? describe : describe.skip)(
  'the log page (P17, new layout)',
  () => {
    it('is a full page with the log head, one back control, rows first and the bands last', async () => {
      const onClose = jest.fn();
      const view = await renderWithProviders(
        <LogAnotherWatchSheet
          open
          title="The Operative"
          mediaItemId="film-1"
          posterUri="https://example.test/p.jpg"
          backdropUri="https://example.test/b.jpg"
          subtitle="2024"
          onClose={onClose}
          onRank={() => {}}
          onSaved={() => {}}
        />,
      );
      expect(view.getByTestId('log-artwork-head')).toBeTruthy();
      expect(view.queryByText('Log rewatch')).toBeNull();
      expect(view.getByRole('header', { name: 'The Operative' })).toBeTruthy();
      expect(view.getByText('2024')).toBeTruthy();
      expect(JSON.stringify(view.getByTestId('log-artwork').props.source)).toContain('b.jpg');
      const body = StyleSheet.flatten(view.getByTestId('sheet-body').props.style);
      expect(body.flex).toBe(1);
      const drawn = JSON.stringify(screen.toJSON());
      const order = ['Watch date', 'Watched with', 'bingd review', 'Private note', 'How was it?'].map(
        (label) => drawn.indexOf(JSON.stringify([label])),
      );
      for (const index of order) expect(index).toBeGreaterThanOrEqual(0);
      expect([...order].sort((a, b) => a - b)).toEqual(order);
      expect(view.getAllByRole('button', { name: 'Close' })).toHaveLength(1);
      await fireEvent.press(view.getByTestId('log-page-back'));
      expect(onClose).toHaveBeenCalledTimes(1);
      expect(mockRewatch).not.toHaveBeenCalled();
    });

    it('keeps Share off for this viewing, on its own row, until the reader taps it', async () => {
      mockPrefs.set('user-1.notes.share-choice', 'public');
      const view = await draw();
      expect(view.queryByLabelText('Contains spoilers')).toBeNull();
      await fireEvent.press(view.getByRole('button',{name:'bingd review'}));
      expect(view.getByLabelText('Contains spoilers').props.accessibilityState.checked).toBe(false);
      // Choosing is not saving: the share is written with the watch, after a band.
      await settle();
      expect(mockShare).not.toHaveBeenCalled();
      expect(mockRewatch).not.toHaveBeenCalled();
    });
  },
);

(newEditor?describe:describe.skip)('Preview 20 watch privacy',()=>{
  it('logs both parts together on one rewatch without a second sharing call',async()=>{
    const view=await draw();
    await fireEvent.press(view.getByLabelText('Private note'));
    await fireEvent.changeText(view.getByPlaceholderText('What did you think?'),'Movie night');
    await fireEvent.press(view.getByText('Save private note'));
    await fireEvent.press(view.getByLabelText('bingd review'));
    expect(view.getByPlaceholderText('What did you think?').props.value).toBe('');
    await fireEvent.changeText(view.getByPlaceholderText('What did you think?'),'A classic');
    await fireEvent.press(view.getByText('Save review'));
    await fireEvent.press(view.getByLabelText('I liked it'));
    await waitFor(()=>expect(mockRewatch).toHaveBeenCalledTimes(1));
    expect(mockRewatch.mock.calls[0]![0]).toMatchObject({note:'A classic',memory:'Movie night'});
    expect(mockShare).not.toHaveBeenCalled();
  });
  it('keeps a private sixth watch separate from a previous review on a double tap',async()=>{
    titleHasPublicReview();
    const onRank=jest.fn();
    const view=await renderWithProviders(<LogAnotherWatchSheet open title="Marty Supreme" mediaItemId="film-1" count={5} rank="#2 in Movies" onClose={jest.fn()} onSaved={jest.fn()} onRank={onRank}/>);
    expect(view.getByText('Your 6th watch · Currently #2 in Movies')).toBeTruthy();
    await fireEvent.press(view.getByLabelText('Private note'));
    expect(view.queryByLabelText('Contains spoilers')).toBeNull();
    await fireEvent.changeText(view.getByPlaceholderText('What did you think?'),'Draft for six');
    await fireEvent.press(view.getByText('Save private note'));
    expect(mockRewatch).not.toHaveBeenCalled();
    await fireEvent.press(view.getByLabelText('I liked it'));
    await fireEvent.press(view.getByLabelText('I liked it'));
    await waitFor(()=>expect(onRank).toHaveBeenCalledTimes(1));
    expect(mockRewatch).toHaveBeenCalledTimes(1);
    expect(mockRewatch.mock.calls[0]![0]).toMatchObject({note:'Draft for six'});
    expect(mockShare).not.toHaveBeenCalled();
    expect(mockSaveNote).not.toHaveBeenCalled();
  });
  it('holds writing on an uncertain save, reuses the same operation and never copies it into a review',async()=>{
    const view=await draw();
    mockRewatch.mockRejectedValueOnce(new Error('offline'));
    await fireEvent.press(view.getByLabelText('Private note'));
    await fireEvent.changeText(view.getByPlaceholderText('What did you think?'),'Retry this');
    await fireEvent.press(view.getByText('Save private note'));
    await fireEvent.press(view.getByLabelText('I liked it'));
    expect(await view.findByTestId('rewatch-retry-hint')).toBeTruthy();
    await fireEvent.press(view.getByLabelText('I liked it'));
    expect(mockRewatch).toHaveBeenCalledTimes(2);
    expect(mockRewatch.mock.calls[0]).toEqual(mockRewatch.mock.calls[1]);
    expect(mockShare).not.toHaveBeenCalled();
  });
});

/**
 * **The rewatch's review opens on its text** (31 Dec 2026). The editor goes from its header
 * straight to the input: "Your 6th watch" belongs to the private note, not to the review, and
 * the one line under the input says who can read it from the author's profile visibility.
 */
(newEditor ? describe : describe.skip)('the rewatch review editor', () => {
  type Node = NonNullable<Awaited<ReturnType<typeof renderWithProviders>>['root']>;
  const flat = (root: Node) => {
    const out: Node[] = [];
    const walk = (node: Node) => {
      out.push(node);
      for (const child of node.children) if (typeof child !== 'string') walk(child);
    };
    walk(root);
    return out;
  };
  /** The words the editor draws between its header and its input. */
  const aboveInput = (view: Awaited<ReturnType<typeof renderWithProviders>>, header: string) => {
    const all = flat(view.root!);
    const head = view.getAllByRole('header').find((node) => node.props.children === header)!;
    const input = view.getByPlaceholderText('What did you think?');
    return all
      .slice(all.indexOf(head) + 1, all.indexOf(input))
      .filter((node) => String(node.type) === 'Text' && typeof node.children[0] === 'string')
      .map((node) => node.children.join(''));
  };
  const sixth = () =>
    renderWithProviders(
      <LogAnotherWatchSheet
        open
        title="Marty Supreme"
        mediaItemId="film-1"
        count={5}
        onClose={jest.fn()}
        onSaved={jest.fn()}
        onRank={jest.fn()}
      />,
    );

  it('on a private profile: no watch line above the text, and approved followers below it', async () => {
    mockAuthorVisibility = 'private';
    const view = await sixth();
    await fireEvent.press(view.getByRole('button', { name: 'bingd review' }));

    expect(aboveInput(view, 'Write a review')).toEqual(['Close']);
    const all = flat(view.root!);
    const input = view.getByPlaceholderText('What did you think?');
    const hint = view.getByTestId('review-audience');
    expect(hint).toHaveTextContent('Approved followers only');
    expect(all.indexOf(input)).toBeLessThan(all.indexOf(hint));
    expect(all.indexOf(hint)).toBeLessThan(all.indexOf(view.getByTestId('writing-actions')));
    expect(view.getByLabelText('Contains spoilers')).toBeTruthy();
    expect(view.getByText('Save review')).toBeTruthy();
  });

  it('on a public profile says anyone on bingd', async () => {
    const view = await sixth();
    await fireEvent.press(view.getByRole('button', { name: 'bingd review' }));
    expect(view.getByTestId('review-audience')).toHaveTextContent('Anyone on bingd');
  });

  it('keeps the watch line on the private note, with no audience line', async () => {
    const view = await sixth();
    await fireEvent.press(view.getByRole('button', { name: 'Private note' }));
    expect(aboveInput(view, 'Private note')).toEqual(['Close', 'Your 6th watch']);
    expect(view.queryByTestId('review-audience')).toBeNull();
  });
});
