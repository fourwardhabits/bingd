import { act, renderHook } from '@testing-library/react-native';

import { emptyFilters } from '@/features/collection/filters';

import { useGroupPicksVisit, type GroupPicksSession } from './use-group-picks-visit';

/**
 * §62 open defect 2, at the screen's side: the For You tab owns the temporary group while a
 * title is open over it, reopens the sheet when it is focused again, and forgets the group on
 * any explicit exit.
 */
let mockFocus: (() => void) | null = null;
jest.mock('expo-router', () => ({
  useFocusEffect: (effect: () => void) => {
    mockFocus = effect;
  },
}));

const session: GroupPicksSession = {
  selected: ['u-abby', 'u-john'],
  confirmed: ['u-abby', 'u-john'],
  filters: emptyFilters(),
  scrollY: 240,
  medium: 'movies',
};

const focus = () =>
  act(async () => {
    mockFocus?.();
  });

it('reopens on the same group when the tab is focused again after a title', async () => {
  const { result } = await renderHook(() => useGroupPicksVisit());
  await act(async () => result.current.start());
  expect(result.current.open).toBe(true);
  expect(result.current.resume).toBeNull();

  await act(async () => result.current.leaveForTitle(session));
  expect(result.current.open).toBe(false);

  await focus();
  expect(result.current.open).toBe(true);
  expect(result.current.resume).toEqual(session);

  // A later focus without a title visit in between does not reopen anything.
  await act(async () => result.current.close());
  await focus();
  expect(result.current.open).toBe(false);
  expect(result.current.resume).toBeNull();
});

it('forgets the group on explicit exit even while a title is open', async () => {
  const { result } = await renderHook(() => useGroupPicksVisit());
  await act(async () => result.current.start());
  await act(async () => result.current.leaveForTitle(session));
  await act(async () => result.current.close());
  await focus();
  expect(result.current.open).toBe(false);
  expect(result.current.resume).toBeNull();
});

it('starts clean every time it is opened from the shortcut', async () => {
  const { result } = await renderHook(() => useGroupPicksVisit());
  await act(async () => result.current.start());
  await act(async () => result.current.leaveForTitle(session));
  await focus();
  await act(async () => result.current.close());
  await act(async () => result.current.start());
  expect(result.current.resume).toBeNull();
});
