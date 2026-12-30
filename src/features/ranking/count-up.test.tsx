import { act, render, renderHook, screen, within } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { theme } from '@/ui/tokens';

import { createCountUpLedger, useCount, useCountUp } from './count-up';
import { RankedSummary, RankedSummaryRow, type RankedSummaryTitle } from './RankedSummary';

/**
 * **A newly earned score counts up from 0.0, once, and respects reduced motion** (§65.2 #05,
 * Preserve.md E), on the reveal's hook and on the completion summary that rank-session and
 * Refine end on.
 */

let mockHoney = true;
jest.mock('@/ui/tokens/wine', () => {
  const actual = jest.requireActual('@/ui/tokens/wine');
  // A live getter: a getter inside an object spread would be read once.
  return Object.defineProperty({ ...actual }, 'HONEY', { get: () => mockHoney });
});

let mockMotion = { reduced: false, known: true };
jest.mock('@/ui/motion', () => ({
  ...jest.requireActual('@/ui/motion'),
  useReducedMotionState: () => mockMotion,
}));

const DURATION = theme.duration.revealCount;

beforeEach(() => {
  jest.useFakeTimers();
  mockHoney = true;
  mockMotion = { reduced: false, known: true };
});
afterEach(() => {
  jest.useRealTimers();
});

const advance = async (ms: number) => {
  await act(async () => {
    jest.advanceTimersByTime(ms);
  });
};

describe('the count (the reveal and the summary share it)', () => {
  it('starts at 0.0, rises without stepping back, and lands on the score', async () => {
    const { result } = await renderHook(() => useCount(8.7, 0));
    expect(result.current.value).toBe(0);
    expect(result.current.ready).toBe(true);
    const seen: number[] = [result.current.value];
    for (let t = 0; t < DURATION + 100; t += 50) {
      await advance(50);
      seen.push(result.current.value);
    }
    expect(seen.at(-1)).toBe(8.7);
    for (let i = 1; i < seen.length; i += 1)
      expect(seen[i]!).toBeGreaterThanOrEqual(seen[i - 1]!);
    // Something in between was drawn: it is a count, not a jump.
    expect(seen.some((v) => v > 0 && v < 8.7)).toBe(true);
  });

  it('runs once: a re-render after it lands never starts it again', async () => {
    const { result, rerender } = await renderHook(
      ({ score }: { score: number }) => useCount(score, 0),
      {
        initialProps: { score: 8.7 },
      },
    );
    await advance(DURATION + 100);
    expect(result.current.value).toBe(8.7);
    await rerender({ score: 8.7 });
    expect(result.current.value).toBe(8.7);
    // A later move changes the number: it shows the new one, without counting from 0.0.
    await rerender({ score: 8.6 });
    expect(result.current.value).toBe(8.6);
    await advance(50);
    expect(result.current.value).toBe(8.6);
  });

  it('waits for the reduced-motion answer before counting', async () => {
    mockMotion = { reduced: false, known: false };
    const { result, rerender } = await renderHook(() => useCount(8.7, 0));
    expect(result.current.ready).toBe(false);
    await advance(DURATION + 100);
    // Nothing ran while unknown.
    expect(result.current.value).toBe(0);
    mockMotion = { reduced: false, known: true };
    await rerender({});
    expect(result.current.ready).toBe(true);
    expect(result.current.value).toBe(0);
    await advance(DURATION + 100);
    expect(result.current.value).toBe(8.7);
  });

  it('goes straight to the score under reduced motion, and never shows a value on the way', async () => {
    mockMotion = { reduced: true, known: true };
    const { result } = await renderHook(() => useCount(8.7, 0));
    expect(result.current.value).toBe(8.7);
    await advance(DURATION + 100);
    expect(result.current.value).toBe(8.7);
  });

  it('stops on the score when reduced motion is turned on part way, and does not replay when it is turned off', async () => {
    const { result, rerender } = await renderHook(() => useCount(8.7, 0));
    await advance(DURATION / 4);
    expect(result.current.value).toBeLessThan(8.7);
    mockMotion = { reduced: true, known: true };
    await rerender({});
    expect(result.current.value).toBe(8.7);
    mockMotion = { reduced: false, known: true };
    await rerender({});
    expect(result.current.value).toBe(8.7);
    await advance(50);
    expect(result.current.value).toBe(8.7);
  });

  it('keeps the minimal reveal as it was: from the floor it is given, with no wait', async () => {
    mockHoney = false;
    mockMotion = { reduced: false, known: false };
    const { result } = await renderHook(() => useCountUp(4.2, 3.5));
    expect(result.current).toBe(3.5);
    await advance(DURATION + 100);
    expect(result.current).toBeCloseTo(4.2, 5);
  });
});

const HEAT: RankedSummaryTitle = {
  mediaItemId: 'heat',
  title: 'Heat',
  posterPath: null,
  position: 16,
  score: 8.7,
  bucket: 'loved',
};

const drawnScore = () =>
  within(screen.getByTestId('ranked-summary-count')).getByText(/^\d+\.\d$/).props.children;

const summary = (ledger?: ReturnType<typeof createCountUpLedger>) => (
  <RankedSummary
    heading="1 title ranked"
    titles={[HEAT]}
    medium="movies"
    actions={null}
    countUp={ledger}
  />
);

describe('the completion summary', () => {
  it('counts a newly earned score from 0.0 to its score, while a screen reader hears only the score', async () => {
    await render(summary(createCountUpLedger()));
    expect(drawnScore()).toBe('0.0');
    expect(screen.getByLabelText('8.7 out of 10, I liked it')).toBeTruthy();
    await advance(DURATION / 3);
    expect(Number(drawnScore())).toBeGreaterThan(0);
    expect(Number(drawnScore())).toBeLessThan(8.7);
    expect(screen.getByLabelText('8.7 out of 10, I liked it')).toBeTruthy();
    await advance(DURATION);
    expect(drawnScore()).toBe('8.7');
  });

  it('counts once per sitting: the next summary of the same sitting shows the score', async () => {
    const ledger = createCountUpLedger();
    const first = await render(summary(ledger));
    await advance(DURATION / 4);
    await first.unmount();
    // Keep ranking, then the summary again: the same ledger, a fresh mount.
    await render(summary(ledger));
    expect(screen.queryByTestId('ranked-summary-count')).toBeNull();
    expect(screen.getByText('8.7')).toBeTruthy();
  });

  it('draws nothing until the reduced-motion answer is in, then only the score when motion is reduced', async () => {
    mockMotion = { reduced: true, known: false };
    const view = await render(summary(createCountUpLedger()));
    expect(
      StyleSheet.flatten(screen.getByTestId('ranked-summary-count').props.style),
    ).toMatchObject({
      opacity: 0,
    });
    mockMotion = { reduced: true, known: true };
    await view.rerender(summary(createCountUpLedger()));
    expect(
      StyleSheet.flatten(screen.getByTestId('ranked-summary-count').props.style) ?? {},
    ).not.toMatchObject({
      opacity: 0,
    });
    expect(drawnScore()).toBe('8.7');
  });

  it('never counts without a sitting (the Feed batch sheet), nor in the minimal layout', async () => {
    const row = await render(<RankedSummaryRow title={HEAT} medium="movies" />);
    expect(screen.queryByTestId('ranked-summary-count')).toBeNull();
    expect(screen.getByText('8.7')).toBeTruthy();
    await row.unmount();

    mockHoney = false;
    await render(summary(createCountUpLedger()));
    expect(screen.queryByTestId('ranked-summary-count')).toBeNull();
    expect(screen.getByText('8.7')).toBeTruthy();
  });
});
