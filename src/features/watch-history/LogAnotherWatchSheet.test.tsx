import { act, fireEvent, waitFor } from '@testing-library/react-native';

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
}));

jest.mock('@/lib/analytics', () => ({ track: jest.fn() }));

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

    await fireEvent.press(view.getByLabelText(/^Note/));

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

    await fireEvent.press(view.getByLabelText(/^Note/));

    await waitFor(() => expect(view.getByLabelText('Share this note as a public review')).toBeTruthy());
    expect(view.getByLabelText('Share this note as a public review').props.accessibilityState).toMatchObject({
      checked: false,
    });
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
    await fireEvent.press(view.getByLabelText(/^Note/));
    await fireEvent.changeText(view.getByPlaceholderText('What did you think?'), 'Better second time.');
    await fireEvent.press(view.getByLabelText('Share this note as a public review'));
    await fireEvent.press(view.getByLabelText('This note contains spoilers'));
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
    await fireEvent.press(view.getByLabelText(/^Note/));
    await fireEvent.press(view.getByLabelText('Share this note as a public review'));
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
    await fireEvent.press(view.getByLabelText(/^Note/));
    await fireEvent.changeText(view.getByPlaceholderText('What did you think?'), 'Kept private for now.');
    await fireEvent.press(view.getByLabelText('Share this note as a public review'));
    await fireEvent.press(view.getByLabelText('I liked it'));

    await waitFor(() => expect(view.getByText(/saved, but its note wasn’t shared/)).toBeTruthy());
    expect(onRank).not.toHaveBeenCalled();

    await fireEvent.press(view.getByLabelText('I liked it'));
    await waitFor(() => expect(onRank).toHaveBeenCalledWith('w-new', expect.anything()));
    // The same viewing: replayed under the same operation, never a second watch.
    expect(mockRewatch.mock.calls.map((call) => (call[0] as { operationId: string }).operationId)).toEqual([
      'op-rewatch',
      'op-rewatch',
    ]);
    expect(mockShare).toHaveBeenCalledTimes(2);
  });

  it('sends the note with this watch, in the same call, and never writes the review', async () => {
    titleHasPublicReview();
    const view = await draw();

    await fireEvent.press(view.getByLabelText(/^Note/));
    await fireEvent.changeText(view.getByPlaceholderText('What did you think?'), 'Better second time.');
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

    await fireEvent.press(view.getByLabelText(/^Note/));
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

    await fireEvent.press(view.getByLabelText(/^Note/));
    await fireEvent.changeText(view.getByPlaceholderText('What did you think?'), 'Held up.');
    await fireEvent.press(view.getByLabelText('It was fine'));
    await waitFor(() => expect(view.getByTestId('rewatch-error')).toBeTruthy());
    expect(view.getByDisplayValue('Held up.')).toBeTruthy();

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
    await fireEvent.press(view.getByLabelText(/^Note/));
    await fireEvent.changeText(view.getByPlaceholderText('What did you think?'), 'Held up.');
    await fireEvent.press(view.getByLabelText('It was fine'));
    await waitFor(() => expect(view.getByTestId('rewatch-error')).toBeTruthy());
    expect(view.getByPlaceholderText('What did you think?').props.editable).toBe(false);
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
    await fireEvent.press(view.getByLabelText(/^Note/));
    await fireEvent.changeText(view.getByPlaceholderText('What did you think?'), 'Held up.');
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
