import { act, fireEvent, waitFor } from '@testing-library/react-native';
import { useState } from 'react';
import { Text } from 'react-native';

import {
  forgetSpoilerReveals,
  type SpoilerIdentity,
  type SpoilerRevealStorage,
  setSpoilerRevealStorageForTests,
} from '@/features/collection/spoiler-reveals';
import { renderWithProviders } from '@/test-utils/render';

import { SpoilerNote } from './SpoilerNote';

/**
 * **A reveal is remembered, for exactly what was revealed** (B1225).
 *
 * Every other author's spoiler is a tap now, whatever the reader has watched, so the tap
 * has to count: one tap opens that review or comment for that reader on every surface,
 * across navigation and a restart on this device. What is asserted here is the other half
 * as much as that one — it never opens for another account, for edited words, for a row
 * reused for different writing, for an unknown reader, or because storage was slow, wrong
 * or missing, and the device never holds anything readable.
 *
 * The device is a stand-in with the real one's shape. `forgetSpoilerReveals()` is a cold
 * start: this session's memory goes, and what the device stored stays.
 */

const VIEWER = 'viewer-7f3a';
const OTHER_VIEWER = 'viewer-c41d';
const WORDS = 'Neil lets Waingro go at the hotel.';
const EDITED = 'Neil goes back for Waingro.';

const label = (title: string, noun = 'review') =>
  `Contains spoilers for ${title}. Show the ${noun}.`;
const review = (id: string, viewerId: string | null = VIEWER): SpoilerIdentity => ({
  viewerId,
  kind: 'review',
  id,
});

/** A stand-in for SHA-256 with its shape: 64 hex digits, different for different input. */
const digest = async (input: string) => {
  let out = '';
  for (let seed = 0; seed < 8; seed += 1) {
    let hash = 0x811c9dc5 ^ seed;
    for (let index = 0; index < input.length; index += 1) {
      hash ^= input.charCodeAt(index);
      hash = Math.imul(hash, 0x01000193);
    }
    out += (hash >>> 0).toString(16).padStart(8, '0');
  }
  return out;
};
let installs = 0;
const uuid = () => {
  installs += 1;
  return `00000000-0000-4000-8000-${installs.toString(16).padStart(12, '0')}`;
};

/** One device's storage: what it holds, and a way to hold its reads back. */
function device(overrides: Partial<SpoilerRevealStorage> = {}) {
  const rows = new Map<string, string>();
  let gate: Promise<void> | null = null;
  const storage = {
    getItem: jest.fn(async (key: string) => {
      if (gate) await gate;
      return rows.get(key) ?? null;
    }),
    setItem: jest.fn(async (key: string, value: string) => {
      rows.set(key, value);
    }),
    sha256: jest.fn(digest),
    randomUUID: jest.fn(uuid),
    ...overrides,
  };
  setSpoilerRevealStorageForTests(storage);
  return {
    rows,
    storage,
    reveals: () => [...rows.values()].filter((value) => value === '1').length,
    /** Every read waits until the returned function is called. */
    holdReads: () => {
      let release = () => {};
      gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      return () => {
        gate = null;
        release();
      };
    },
  };
}

/** Lets every answer already on its way land. */
const settle = () =>
  act(async () => {
    for (let tick = 0; tick < 50; tick += 1) await Promise.resolve();
  });

function Note({
  identity,
  text = WORDS,
  masked = true,
  title = 'Heat',
  noun,
}: {
  identity?: SpoilerIdentity | null;
  text?: string;
  masked?: boolean;
  title?: string;
  noun?: string;
}) {
  return (
    <SpoilerNote
      text={text}
      hasSpoilers
      masked={masked}
      titleForLabel={title}
      noun={noun}
      identity={identity}
    />
  );
}

/**
 * One mounted row whose writing a press replaces: a reused list row, an edit landing, an
 * account changing under a screen that stayed up. Driven by a press, not `rerender`, so
 * what is asserted is the component keeping — or dropping — its own state.
 */
function ReusedRow({ steps }: { steps: { identity?: SpoilerIdentity | null; text: string }[] }) {
  const [at, setAt] = useState(0);
  const step = steps[at]!;

  return (
    <>
      <Text onPress={() => setAt((current) => current + 1)}>next</Text>
      <Note identity={step.identity} text={step.text} />
    </>
  );
}

beforeEach(() => {
  forgetSpoilerReveals();
});

afterEach(() => {
  setSpoilerRevealStorageForTests(undefined);
});

describe('a remembered reveal', () => {
  it('opens every mounted copy of one review at once, and only that review', async () => {
    device();
    const view = await renderWithProviders(
      <>
        <Note identity={review('review-a')} />
        <Note identity={review('review-a')} />
        {/* Another viewing, written with the very same words: its own reveal. */}
        <Note identity={review('review-b')} />
      </>,
    );
    expect(view.getAllByLabelText(label('Heat'))).toHaveLength(3);

    await fireEvent.press(view.getAllByLabelText(label('Heat'))[0]!);

    expect(view.getAllByText(WORDS)).toHaveLength(2);
    expect(view.getAllByLabelText(label('Heat'))).toHaveLength(1);
  });

  it('is still open on the next screen that draws it', async () => {
    device();
    const here = await renderWithProviders(<Note identity={review('review-a')} />);
    await fireEvent.press(here.getByLabelText(label('Heat')));

    const next = await renderWithProviders(<Note identity={review('review-a')} />);

    expect(next.getByText(WORDS)).toBeTruthy();
  });

  it('is still open after a restart, and masked with no words in the tree until the device answers', async () => {
    const phone = device();
    const before = await renderWithProviders(<Note identity={review('review-a')} />);
    await fireEvent.press(before.getByLabelText(label('Heat')));
    await waitFor(() => expect(phone.reveals()).toBe(1));

    forgetSpoilerReveals();
    const release = phone.holdReads();
    const after = await renderWithProviders(<Note identity={review('review-a')} />);

    // Not yet known is masked: no words for a screen reader, a selection or a font metric.
    expect(after.getByLabelText(label('Heat'))).toBeTruthy();
    expect(after.queryByText(WORDS, { includeHiddenElements: true })).toBeNull();

    await act(async () => {
      release();
    });
    await waitFor(() => expect(after.getByText(WORDS)).toBeTruthy());
  });

  it('never opens for another account on this device, before or after a restart', async () => {
    const phone = device();
    const mine = await renderWithProviders(<Note identity={review('review-a', VIEWER)} />);
    await fireEvent.press(mine.getByLabelText(label('Heat')));
    await waitFor(() => expect(phone.reveals()).toBe(1));

    const theirs = await renderWithProviders(<Note identity={review('review-a', OTHER_VIEWER)} />);
    expect(theirs.queryByText(WORDS)).toBeNull();

    forgetSpoilerReveals();
    const later = await renderWithProviders(
      <>
        <Note identity={review('review-a', VIEWER)} />
        <Note identity={review('review-a', OTHER_VIEWER)} title="Ronin" />
      </>,
    );

    // The first account's reveal comes back from the device; the second never had one.
    await waitFor(() => expect(later.queryByLabelText(label('Heat'))).toBeNull());
    expect(later.getByLabelText(label('Ronin'))).toBeTruthy();
    expect(later.getAllByText(WORDS)).toHaveLength(1);
  });

  it('masks a mounted note again when it is handed to another account', async () => {
    device();
    const view = await renderWithProviders(
      <ReusedRow
        steps={[
          { identity: review('review-a', VIEWER), text: WORDS },
          { identity: review('review-a', OTHER_VIEWER), text: WORDS },
        ]}
      />,
    );
    await fireEvent.press(view.getByLabelText(label('Heat')));
    expect(view.getByText(WORDS)).toBeTruthy();

    await fireEvent.press(view.getByText('next'));

    expect(view.queryByText(WORDS)).toBeNull();
    expect(view.getByLabelText(label('Heat'))).toBeTruthy();
  });

  it('masks a mounted note again when its words are edited, and remembers the words it opened', async () => {
    device();
    const view = await renderWithProviders(
      <ReusedRow
        steps={[
          { identity: review('review-a'), text: WORDS },
          { identity: review('review-a'), text: EDITED },
          { identity: review('review-a'), text: WORDS },
        ]}
      />,
    );
    await fireEvent.press(view.getByLabelText(label('Heat')));

    await fireEvent.press(view.getByText('next'));
    expect(view.queryByText(EDITED)).toBeNull();
    expect(view.getByLabelText(label('Heat'))).toBeTruthy();

    // Back to the words this reader did open: those are still open.
    await fireEvent.press(view.getByText('next'));
    expect(view.getByText(WORDS)).toBeTruthy();
  });

  it('masks a reused row showing different writing with the very same words', async () => {
    device();
    const view = await renderWithProviders(
      <ReusedRow
        steps={[
          { identity: review('watch-1'), text: WORDS },
          { identity: review('watch-2'), text: WORDS },
        ]}
      />,
    );
    await fireEvent.press(view.getByLabelText(label('Heat')));
    expect(view.getByText(WORDS)).toBeTruthy();

    await fireEvent.press(view.getByText('next'));

    expect(view.queryByText(WORDS)).toBeNull();
  });

  it('keeps a comment and a review with the same id apart', async () => {
    device();
    const view = await renderWithProviders(
      <>
        <Note identity={{ viewerId: VIEWER, kind: 'comment', id: 'shared' }} noun="comment" />
        <Note identity={review('shared')} />
      </>,
    );

    await fireEvent.press(view.getByLabelText(label('Heat', 'comment')));

    expect(view.getAllByText(WORDS)).toHaveLength(1);
    expect(view.getByLabelText(label('Heat'))).toBeTruthy();
  });

  it('remembers nothing for an unknown reader: this mount only, nothing read or written', async () => {
    const phone = device();
    const view = await renderWithProviders(
      <>
        <Note identity={review('review-a', '')} />
        <Note identity={review('review-a', '')} title="Ronin" />
      </>,
    );

    await fireEvent.press(view.getByLabelText(label('Heat')));
    await settle();

    expect(view.getAllByText(WORDS)).toHaveLength(1);
    expect(view.getByLabelText(label('Ronin'))).toBeTruthy();
    const next = await renderWithProviders(<Note identity={review('review-a', '')} />);
    expect(next.queryByText(WORDS)).toBeNull();
    expect(phone.storage.getItem).not.toHaveBeenCalled();
    expect(phone.storage.setItem).not.toHaveBeenCalled();
  });

  it('without an identity, opens this mount and these words only', async () => {
    device();
    const view = await renderWithProviders(
      <>
        <ReusedRow steps={[{ text: WORDS }, { text: EDITED }]} />
        <Note title="Ronin" />
      </>,
    );

    await fireEvent.press(view.getByLabelText(label('Heat')));
    expect(view.getAllByText(WORDS)).toHaveLength(1);
    expect(view.getByLabelText(label('Ronin'))).toBeTruthy();

    await fireEvent.press(view.getByText('next'));
    expect(view.queryByText(EDITED)).toBeNull();
  });
});

describe('storage that cannot be had', () => {
  it('falls back to this session when the device refuses, and is masked after a restart', async () => {
    const refused = jest.fn(async () => {
      throw new Error('disk I/O error');
    });
    const phone = device({ getItem: refused, setItem: refused });
    const here = await renderWithProviders(<Note identity={review('review-a')} />);
    await fireEvent.press(here.getByLabelText(label('Heat')));
    expect(here.getByText(WORDS)).toBeTruthy();

    const next = await renderWithProviders(<Note identity={review('review-a')} />);
    expect(next.getByText(WORDS)).toBeTruthy();

    forgetSpoilerReveals();
    const cold = await renderWithProviders(<Note identity={review('review-a')} />);
    await settle();
    expect(phone.storage.getItem).toHaveBeenCalled();
    expect(cold.queryByText(WORDS)).toBeNull();
    expect(cold.getByLabelText(label('Heat'))).toBeTruthy();
  });

  it('keeps nothing when the digest is not one, and is masked after a restart', async () => {
    const phone = device({ sha256: jest.fn(async () => 'not-a-digest') });
    const here = await renderWithProviders(<Note identity={review('review-a')} />);
    await fireEvent.press(here.getByLabelText(label('Heat')));
    await settle();

    expect(phone.storage.sha256).toHaveBeenCalled();
    expect(phone.reveals()).toBe(0);
    const next = await renderWithProviders(<Note identity={review('review-a')} />);
    expect(next.getByText(WORDS)).toBeTruthy();

    forgetSpoilerReveals();
    const cold = await renderWithProviders(<Note identity={review('review-a')} />);
    await settle();
    expect(cold.queryByText(WORDS)).toBeNull();
  });
});

describe('answers that arrive late', () => {
  it('is not closed again by a slow "not revealed" answer that lands after the tap', async () => {
    const phone = device();
    const release = phone.holdReads();
    const view = await renderWithProviders(<Note identity={review('review-a')} />);

    await fireEvent.press(view.getByLabelText(label('Heat')));
    expect(view.getByText(WORDS)).toBeTruthy();

    await act(async () => {
      release();
    });
    await waitFor(() => expect(phone.reveals()).toBe(1));
    expect(view.getByText(WORDS)).toBeTruthy();
  });

  it('does not let a late answer for the previous review open the one a reused row now shows', async () => {
    const phone = device();
    const earlier = await renderWithProviders(<Note identity={review('review-a')} />);
    await fireEvent.press(earlier.getByLabelText(label('Heat')));
    await waitFor(() => expect(phone.reveals()).toBe(1));

    forgetSpoilerReveals();
    const release = phone.holdReads();
    const view = await renderWithProviders(
      <>
        <ReusedRow
          steps={[
            { identity: review('review-a'), text: WORDS },
            { identity: review('review-b'), text: WORDS },
          ]}
        />
        {/* The same review the row first showed: the answer has landed once this opens. */}
        <Note identity={review('review-a')} title="Ronin" />
      </>,
    );
    await fireEvent.press(view.getByText('next'));

    await act(async () => {
      release();
    });
    await waitFor(() => expect(view.queryByLabelText(label('Ronin'))).toBeNull());
    expect(view.getByLabelText(label('Heat'))).toBeTruthy();
    expect(view.getAllByText(WORDS)).toHaveLength(1);
  });
});

describe('what the device holds', () => {
  it('keeps nothing readable, and one salt however many reveals', async () => {
    const phone = device();
    const view = await renderWithProviders(
      <>
        <Note identity={review('review-5e2c')} />
        <Note identity={review('review-9b71')} title="Ronin" />
      </>,
    );

    // Two at once, which is also the race for the install's salt.
    await fireEvent.press(view.getByLabelText(label('Heat')));
    await fireEvent.press(view.getByLabelText(label('Ronin')));
    await waitFor(() => expect(phone.reveals()).toBe(2));

    const stored = [...phone.rows].flat().join('\n');
    for (const readable of [VIEWER, 'review-5e2c', 'review-9b71', WORDS, 'Waingro']) {
      expect(stored).not.toContain(readable);
    }
    // Two reveals and one salt, written once each, and nothing else.
    expect(phone.rows.size).toBe(3);
    expect(phone.storage.setItem).toHaveBeenCalledTimes(3);
    expect(phone.storage.randomUUID).toHaveBeenCalledTimes(1);
  });

  it('leaves writing that is not masked alone: nothing read, nothing written', async () => {
    const phone = device();
    const view = await renderWithProviders(<Note identity={review('review-a')} masked={false} />);
    await settle();

    expect(view.getByText(WORDS)).toBeTruthy();
    expect(phone.storage.getItem).not.toHaveBeenCalled();
    expect(phone.storage.setItem).not.toHaveBeenCalled();
  });
});
