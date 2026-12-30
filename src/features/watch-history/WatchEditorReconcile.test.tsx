import { act, fireEvent } from '@testing-library/react-native';
import type { ComponentProps } from 'react';

import type { Person } from '@/features/collection/use-companions';
import { renderWithProviders } from '@/test-utils/render';

import { SHARING_CONFLICT, WatchRow, type WatchEdit, type WatchSaveResult } from './WatchRow';

/**
 * **A background refresh never turns the editor's untouched parts into edits** (L1m, shared).
 *
 * The editor's draft starts from the watch as it opened. The history refetches while it is
 * open (any collection change reconciles it), and the watch's props then move under the
 * draft. Save used to compare that stale draft with the new props, so a Save that changed
 * only the date also wrote back the sharing, spoiler flag or companions the editor had
 * opened with: a review made private on another device was published again.
 *
 * Each case renders the real row and editor, changes one thing as the reader would, has the
 * watch refresh underneath with something else changed, presses Save, and reads the exact
 * edit handed to the writer.
 */

const W2 = {
  id: 'w2',
  watchedOn: '2026-11-02',
  basis: 'logged',
  importRef: null,
  recordedAt: '2026-11-02T20:00:00Z',
} as const;
const NOTE = 'Better the second time.';
const ALEX: Person = { id: 'alex', username: 'alex', name: 'Alex', avatarUri: null };
const SAM: Person = { id: 'sam', username: 'sam', name: 'Sam', avatarUri: null };
const RIA: Person = { id: 'ria', username: 'ria', name: 'Ria', avatarUri: null };

type Props = ComponentProps<typeof WatchRow>;
const onSave = jest.fn<Promise<WatchSaveResult>, [WatchEdit]>();
const onDismissEdit = jest.fn();
/** `SaveButton` ignores a press within 600 ms of the last; each Save here is a second later. */
let clock = 1_000_000;

const row = (overrides: Partial<Props> = {}): Props => ({
  event: W2 as unknown as Props['event'],
  label: 'rewatch',
  note: NOTE,
  companions: [],
  shared: true,
  sharedSpoilers: false,
  people: [ALEX, SAM, RIA],
  onlyWatch: false,
  editing: true,
  onEdit: () => {},
  onDismissEdit,
  onSave,
  onRemove: () => {},
  ...overrides,
});

async function open(initial: Partial<Props>) {
  let props = row(initial);
  const view = await renderWithProviders(<WatchRow {...props} />);
  return {
    view,
    /** The same watch, read again from the server with these parts changed. */
    refresh: async (next: Partial<Props>) => {
      props = { ...props, ...next };
      await view.rerender(<WatchRow {...props} />);
    },
    save: async () => {
      clock += 1000;
      await act(async () => fireEvent.press(view.getByTestId('watch-save-w2')));
    },
    earlier: async () => {
      await act(async () => fireEvent.press(view.getByText('Watch date')));
      await act(async () => fireEvent.press(view.getByText('Earlier')));
    },
    note: async () => {
      await act(async () => fireEvent.press(view.getByText('Note')));
    },
  };
}

const lastEdit = () => onSave.mock.calls.at(-1)?.[0];

beforeEach(() => {
  onSave.mockReset();
  onSave.mockResolvedValue({ ok: true });
  onDismissEdit.mockReset();
  jest.spyOn(Date, 'now').mockImplementation(() => clock);
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('untouched parts follow the server', () => {
  it('shared → private elsewhere, then a date-only Save: the date alone, never public again', async () => {
    const editor = await open({ shared: true });
    await editor.earlier();
    await editor.refresh({ shared: false, note: NOTE });
    await editor.save();
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(lastEdit()).toEqual({ watchedOn: null });
  });

  it('private → public elsewhere: the date alone, never taken private', async () => {
    const editor = await open({ shared: false });
    await editor.earlier();
    await editor.refresh({ shared: true });
    await editor.save();
    expect(lastEdit()).toEqual({ watchedOn: null });
  });

  it('the spoiler flag changed elsewhere: the date alone, the flag not reverted', async () => {
    const editor = await open({ shared: true, sharedSpoilers: false });
    await editor.earlier();
    await editor.refresh({ sharedSpoilers: true });
    await editor.save();
    expect(lastEdit()).toEqual({ watchedOn: null });
  });

  it('companions changed elsewhere: the date alone, the companions not put back', async () => {
    const editor = await open({ companions: [ALEX] });
    await editor.earlier();
    await editor.refresh({ companions: [ALEX, SAM] });
    await editor.save();
    expect(lastEdit()).toEqual({ watchedOn: null });
  });

  it('the note changed elsewhere and untouched here: no note write, and a later edit expects the new one', async () => {
    const editor = await open({ shared: false });
    await editor.refresh({ note: 'Edited on the other phone.' });
    await editor.note();
    expect(editor.view.getByDisplayValue('Edited on the other phone.')).toBeTruthy();
    await act(async () =>
      fireEvent.changeText(
        editor.view.getByDisplayValue('Edited on the other phone.'),
        'Mine now.',
      ),
    );
    await editor.save();
    expect(lastEdit()).toEqual({
      details: { note: 'Mine now.', expectedNote: 'Edited on the other phone.' },
    });
  });

  it('the date changed elsewhere while untouched: nothing to write', async () => {
    const editor = await open({});
    await editor.refresh({
      event: { ...W2, watchedOn: '2026-10-30' } as unknown as Props['event'],
    });
    await editor.save();
    expect(onSave).not.toHaveBeenCalled();
  });
});

describe('the reader’s own changes', () => {
  it('companions: the reader’s addition lands on the new list, without undoing the server’s', async () => {
    const editor = await open({ companions: [ALEX] });
    await act(async () => fireEvent.press(editor.view.getByText('Who I watched with')));
    await act(async () => fireEvent.press(editor.view.getByLabelText(/Ria/)));
    await editor.refresh({ companions: [ALEX, SAM] });
    await editor.save();
    expect(lastEdit()).toEqual({
      details: { note: NOTE, companionIds: ['alex', 'sam', 'ria'], expectedNote: NOTE },
    });
  });

  it('a note edited here keeps the note it was written against, so a changed server note is refused there', async () => {
    const editor = await open({ shared: false });
    await editor.note();
    await act(async () => fireEvent.changeText(editor.view.getByDisplayValue(NOTE), 'Mine.'));
    await editor.refresh({ note: 'Theirs.' });
    await editor.save();
    expect(lastEdit()?.details).toEqual({ note: 'Mine.', expectedNote: NOTE });
  });

  it('sharing changed here and elsewhere: the first Save writes nothing and says so; the next writes what is shown', async () => {
    const editor = await open({ shared: true, sharedSpoilers: false });
    await editor.note();
    await act(async () =>
      fireEvent.press(editor.view.getByLabelText('This note contains spoilers')),
    );
    await editor.earlier();
    await editor.refresh({ shared: false });

    await editor.save();
    expect(onSave).not.toHaveBeenCalled();
    expect(editor.view.getByTestId('watch-editor-error-w2').props.children).toBe(
      SHARING_CONFLICT,
    );
    expect(onDismissEdit).not.toHaveBeenCalled();
    // The editor shows the watch as it is now: no longer shared.
    await editor.note();
    expect(
      editor.view.getByLabelText('Share this note as a public review').props.accessibilityState,
    ).toEqual(expect.objectContaining({ checked: false }));

    // Reconfirmed deliberately: Share back on, then Save.
    await act(async () =>
      fireEvent.press(editor.view.getByLabelText('Share this note as a public review')),
    );
    await editor.save();
    expect(lastEdit()).toEqual({
      watchedOn: null,
      sharing: { visibility: 'public', spoilers: true, note: NOTE },
    });
  });

  it('a conflict reconfirmed by saving again as shown keeps it private', async () => {
    const editor = await open({ shared: true, sharedSpoilers: false });
    await editor.note();
    await act(async () =>
      fireEvent.press(editor.view.getByLabelText('This note contains spoilers')),
    );
    await editor.refresh({ shared: false });
    await editor.save();
    expect(onSave).not.toHaveBeenCalled();
    await editor.save();
    // Nothing of sharing to write: the watch is private and the editor says private, so the
    // second Save closes the editor without a write.
    expect(onSave).not.toHaveBeenCalled();
    expect(onDismissEdit).toHaveBeenCalledTimes(1);
  });

  it('a refresh that agrees with what the reader chose is no conflict', async () => {
    const editor = await open({ shared: false });
    await editor.note();
    await act(async () =>
      fireEvent.press(editor.view.getByLabelText('Share this note as a public review')),
    );
    await editor.refresh({ shared: true });
    await editor.save();
    expect(onSave).not.toHaveBeenCalled();
    expect(editor.view.queryByTestId('watch-editor-error-w2')).toBeNull();
  });
});

describe('what stays as it was', () => {
  it('private by default: a note edit on an unshared watch shares nothing', async () => {
    const editor = await open({ shared: false });
    await editor.note();
    await act(async () =>
      fireEvent.changeText(editor.view.getByDisplayValue(NOTE), 'Still mine.'),
    );
    await editor.save();
    expect(lastEdit()).toEqual({ details: { note: 'Still mine.', expectedNote: NOTE } });
  });

  it('intentional share from the card: Save publishes it', async () => {
    const editor = await open({ shared: false, startSharing: true });
    await editor.save();
    expect(lastEdit()).toEqual({
      sharing: { visibility: 'public', spoilers: false, note: NOTE },
    });
  });

  it('a lost sharing answer (B1225): after the refresh shows it landed, the next Save still states it outright', async () => {
    const editor = await open({ shared: false });
    await editor.note();
    await act(async () =>
      fireEvent.press(editor.view.getByLabelText('Share this note as a public review')),
    );
    onSave.mockResolvedValueOnce({ ok: false, message: 'Could not save.', shareUnknown: true });
    await editor.save();
    expect(lastEdit()).toEqual({
      sharing: { visibility: 'public', spoilers: false, note: NOTE },
    });
    await editor.refresh({ shared: true });
    await editor.save();
    expect(onSave).toHaveBeenCalledTimes(2);
    expect(lastEdit()).toEqual({
      sharing: { visibility: 'public', spoilers: false, note: NOTE },
    });
  });
});
