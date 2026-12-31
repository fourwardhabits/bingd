import { act, fireEvent } from '@testing-library/react-native';
import type { ComponentProps } from 'react';
import { Alert, type AlertButton } from 'react-native';

import { renderWithProviders } from '@/test-utils/render';

import {
  HELD_PRIVATE,
  PROMPT_CONFLICT,
  WatchRow,
  type WatchEdit,
  type WatchSaveResult,
} from './WatchRow';

/**
 * **A draft is never published by a refresh, nor by a stale answer** (L1p, shared).
 *
 * Two holes left after L1m, each rendered here with the real row and editor:
 *   1. A private watch's note changed here with Share off, then the same watch read again
 *      shared (made public elsewhere): Share followed the server, so Save published the
 *      draft the reader never chose to share. A refresh over a draft also dropped its
 *      spoiler claim.
 *   2. Rerank's "Save changes?" answered after the watch changed under it: Save wrote the
 *      edit captured when the question was asked, so it republished a watch made private
 *      or dropped a spoiler flag set since, and it acted even after the editor had gone.
 *
 * Each case reads the exact edit handed to the writer, and whether the ranking opened.
 */

const W2 = {
  id: 'w2',
  watchedOn: '2026-11-02',
  basis: 'logged',
  importRef: null,
  recordedAt: '2026-11-02T20:00:00Z',
} as const;
const ORIGINAL = 'Better the second time.';
const DRAFT = 'Better the second time, and it has a twist.';

type Props = ComponentProps<typeof WatchRow>;
const onSave = jest.fn<Promise<WatchSaveResult>, [WatchEdit]>();
const onDismissEdit = jest.fn();
const onEditRanking = jest.fn();
/** `SaveButton` ignores a press within 600 ms of the last; each Save here is a second later. */
let clock = 2_000_000;

const row = (overrides: Partial<Props> = {}): Props => ({
  event: W2 as unknown as Props['event'],
  label: 'rewatch',
  note: ORIGINAL,
  companions: [],
  shared: false,
  sharedSpoilers: false,
  people: [],
  onlyWatch: false,
  editing: true,
  onEdit: () => {},
  onDismissEdit,
  onSave,
  onRemove: () => {},
  onEditRanking,
  ...overrides,
});

let alert: jest.SpyInstance;
/** The buttons of the last native confirm, pressed by label as the reader would. */
const confirm = () => {
  const buttons = (alert.mock.calls.at(-1)?.[2] ?? []) as AlertButton[];
  return {
    texts: buttons.map((button) => button.text),
    press: async (text: string) => {
      await act(async () => {
        buttons.find((button) => button.text === text)?.onPress?.();
      });
      // The answer's write and the ranking after it.
      await act(async () => {});
    },
  };
};

async function open(initial: Partial<Props>) {
  let props = row(initial);
  const view = await renderWithProviders(<WatchRow {...props} />);
  const share = () => view.getByLabelText('Share this note as a public review');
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
    /** Opens the Note row, or closes it when open. */
    note: async () => {
      await act(async () => fireEvent.press(view.getByText('Note')));
    },
    type: async (from: string, to: string) => {
      await act(async () => fireEvent.changeText(view.getByDisplayValue(from), to));
    },
    share,
    shareOn: () => share().props.accessibilityState?.checked === true,
    rerank: async () => {
      await act(async () => fireEvent.press(view.getByTestId('watch-rerank-w2')));
    },
    failure: () => view.queryByTestId('watch-editor-error-w2')?.props.children ?? null,
  };
}

const lastEdit = () => onSave.mock.calls.at(-1)?.[0];

beforeEach(() => {
  onSave.mockReset();
  onSave.mockResolvedValue({ ok: true });
  onDismissEdit.mockReset();
  onEditRanking.mockReset();
  alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  jest.spyOn(Date, 'now').mockImplementation(() => clock);
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('a draft stays private unless this reader shares it', () => {
  it('private watch, note changed with Share off, then shared elsewhere with the same text: Save writes the draft privately', async () => {
    const editor = await open({ shared: false });
    await editor.note();
    await editor.type(ORIGINAL, DRAFT);
    await editor.refresh({ shared: true });

    expect(editor.shareOn()).toBe(false);
    expect(editor.view.getByText(HELD_PRIVATE)).toBeTruthy();
    await editor.save();
    // The note alone: a changed note is taken private by the server, and nothing shares it.
    expect(lastEdit()).toEqual({ details: { note: DRAFT, expectedNote: ORIGINAL } });
    expect(onDismissEdit).toHaveBeenCalledTimes(1);
  });

  it('the same with the Note row closed before the refresh', async () => {
    const editor = await open({ shared: false });
    await editor.note();
    await editor.type(ORIGINAL, DRAFT);
    await editor.note();
    expect(editor.view.queryByDisplayValue(DRAFT)).toBeNull();
    await editor.refresh({ shared: true, sharedSpoilers: true });

    await editor.save();
    expect(lastEdit()).toEqual({ details: { note: DRAFT, expectedNote: ORIGINAL } });
    expect(lastEdit()?.sharing).toBeUndefined();
  });

  it('held private, then the reader turns Share on: Save publishes the draft, spoiler claim kept', async () => {
    const editor = await open({ shared: false });
    await editor.note();
    await editor.type(ORIGINAL, DRAFT);
    await editor.refresh({ shared: true, sharedSpoilers: true });

    await act(async () => fireEvent.press(editor.share()));
    expect(editor.shareOn()).toBe(true);
    expect(editor.view.queryByText(HELD_PRIVATE)).toBeNull();
    await editor.save();
    expect(lastEdit()).toEqual({
      details: { note: DRAFT, expectedNote: ORIGINAL },
      sharing: { visibility: 'public', spoilers: true, note: DRAFT },
    });
  });

  it('held private, the draft put back to the shared text: Save leaves the review as the server has it', async () => {
    const editor = await open({ shared: false });
    await editor.note();
    await editor.type(ORIGINAL, DRAFT);
    await editor.refresh({ shared: true });
    await editor.type(DRAFT, ORIGINAL);

    await editor.save();
    // Neither published by this editor nor taken private behind the reader's back.
    expect(onSave).not.toHaveBeenCalled();
    expect(onDismissEdit).toHaveBeenCalledTimes(1);
  });

  it('a shared draft keeps its spoiler claim when the server drops it', async () => {
    const editor = await open({ shared: true, sharedSpoilers: true });
    await editor.note();
    await editor.type(ORIGINAL, DRAFT);
    await editor.refresh({ sharedSpoilers: false });

    expect(
      editor.view.getByLabelText('This note contains spoilers').props.accessibilityState,
    ).toEqual(expect.objectContaining({ checked: true }));
    await editor.save();
    expect(lastEdit()?.sharing).toEqual({ visibility: 'public', spoilers: true, note: DRAFT });
  });

  it('with no draft, sharing still follows the server (L1m unchanged)', async () => {
    const editor = await open({ shared: false });
    await editor.refresh({ shared: true, sharedSpoilers: true });
    await editor.note();
    expect(editor.shareOn()).toBe(true);
    expect(editor.view.queryByText(HELD_PRIVATE)).toBeNull();
    await editor.save();
    expect(onSave).not.toHaveBeenCalled();
  });
});

describe('Rerank’s question is answered with the editor as it is then', () => {
  it('sharing made private while the question is open: Save writes nothing, opens nothing, and says why', async () => {
    const editor = await open({ shared: true });
    await editor.note();
    await editor.type(ORIGINAL, DRAFT);
    await editor.rerank();
    expect(confirm().texts).toEqual(['Cancel', 'Discard', 'Save']);

    await editor.refresh({ shared: false });
    await confirm().press('Save');
    expect(onSave).not.toHaveBeenCalled();
    expect(onEditRanking).not.toHaveBeenCalled();
    expect(editor.failure()).toBe(PROMPT_CONFLICT);
    expect(onDismissEdit).not.toHaveBeenCalled();

    // Saved again as it now stands: the draft, private, with no share written.
    await editor.save();
    expect(lastEdit()).toEqual({ details: { note: DRAFT, expectedNote: ORIGINAL } });
  });

  it('a spoiler claim set while the question is open: the old answer cannot drop it', async () => {
    const editor = await open({ shared: true, sharedSpoilers: false });
    await editor.note();
    await editor.type(ORIGINAL, DRAFT);
    await editor.rerank();

    await editor.refresh({ sharedSpoilers: true });
    await confirm().press('Save');
    expect(onSave).not.toHaveBeenCalled();
    expect(onEditRanking).not.toHaveBeenCalled();
    expect(editor.failure()).toBe(PROMPT_CONFLICT);

    await editor.save();
    expect(lastEdit()?.sharing).toEqual({ visibility: 'public', spoilers: true, note: DRAFT });
  });

  it('the editor gone before the answer: neither Save nor Discard writes or opens anything', async () => {
    const editor = await open({ shared: true });
    await editor.note();
    await editor.type(ORIGINAL, DRAFT);
    await editor.rerank();
    const asked = confirm();

    await editor.refresh({ editing: false });
    expect(editor.view.queryByTestId('watch-editor-w2')).toBeNull();
    await asked.press('Save');
    await asked.press('Discard');
    expect(onSave).not.toHaveBeenCalled();
    expect(onEditRanking).not.toHaveBeenCalled();
  });

  it('nothing changed under it: Save writes once and opens the ranking once', async () => {
    const editor = await open({ shared: true });
    await editor.note();
    await editor.type(ORIGINAL, DRAFT);
    await editor.rerank();

    await confirm().press('Save');
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(lastEdit()).toEqual({
      details: { note: DRAFT, expectedNote: ORIGINAL },
      sharing: { visibility: 'public', spoilers: false, note: DRAFT },
    });
    expect(onEditRanking).toHaveBeenCalledTimes(1);
  });

  it('nothing changed under it: Discard writes nothing and opens the ranking once', async () => {
    const editor = await open({ shared: false });
    await editor.note();
    await editor.type(ORIGINAL, DRAFT);
    await editor.rerank();

    await confirm().press('Discard');
    expect(onSave).not.toHaveBeenCalled();
    expect(onEditRanking).toHaveBeenCalledTimes(1);
  });
});

describe('an independent memory for this viewing', () => {
  it('adds a private memory to a shared rewatch without changing either review claim', async () => {
    const editor = await open({ shared: true, sharedSpoilers: true });
    await fireEvent.press(editor.view.getByRole('button', { name: 'Private note' }));
    const input = editor.view.getByPlaceholderText('What did you think?');
    expect(input.props.value).toBe('');
    await fireEvent.changeText(input, 'Birthday');
    await fireEvent.press(editor.view.getByText('Save private note'));
    await editor.save();
    expect(lastEdit()).toEqual({
      writing: {
        before: { note: ORIGINAL, visibility: 'public', spoilers: true, memory: '' },
        after: { note: ORIGINAL, visibility: 'public', spoilers: true, memory: 'Birthday' },
      },
    });
    expect(alert).not.toHaveBeenCalled();
  });
  it('opens both saved texts separately and removes only the selected one', async () => {
    const editor = await open({ shared: true, memory: 'Birthday' });
    expect(editor.view.getByText('Birthday')).toBeTruthy();
    await fireEvent.press(editor.view.getByRole('button', { name: 'Private note' }));
    expect(editor.view.getByDisplayValue('Birthday')).toBeTruthy();
    await fireEvent.press(editor.view.getByLabelText('Close editor'));
    await fireEvent.press(editor.view.getByRole('button', { name: 'bingd review' }));
    await editor.type(ORIGINAL, '');
    await fireEvent.press(editor.view.getByText('Save review'));
    await confirm().press('Remove');
    await editor.save();
    expect(lastEdit()?.writing?.after).toEqual({
      note: 'Birthday', visibility: 'private', spoilers: false, memory: '',
    });
    expect(lastEdit()?.sharing).toBeUndefined();
  });
});
