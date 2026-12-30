import { brand } from '@/ui/tokens/color';
import { act, render, screen } from '@testing-library/react-native';
import { Platform } from 'react-native';

import { MastheadCap } from '../components/MastheadCap';
import { AppearanceProvider } from './AppearanceProvider';

jest.mock('../tokens/wine', () => ({ ...jest.requireActual('../tokens/wine'), HONEY: true }));

let mockFocused = true;
let mockAvailable = true;
let mockExit: () => void;
const mockWait = jest.fn(() => new Promise<void>((resolve) => { mockExit = resolve; }));
jest.mock('expo', () => ({
  ...jest.requireActual('expo'),
  requireOptionalNativeModule: (name: string) =>
    name === 'BingdSplash' && mockAvailable ? { waitForExit: mockWait } : null,
}));
jest.mock('expo-router', () => ({ useIsFocused: () => mockFocused }));
jest.mock('expo-status-bar', () => {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return { StatusBar: ({ style }: { style: string }) => <View testID={style} /> };
});

const page = () => (
  <AppearanceProvider>
    <MastheadCap height={47} />
  </AppearanceProvider>
);

beforeEach(() => {
  mockFocused = true;
  mockAvailable = true;
  Object.defineProperty(Platform, 'OS', { configurable: true, value: 'android' });
  Object.defineProperty(Platform, 'Version', { configurable: true, value: 35 });
});

it('keeps dark icons on the cream splash until native removal, then lights the focused cap', async () => {
  await render(page());
  expect(screen.getByTestId('masthead-cap')).toHaveStyle({ height: 47, backgroundColor: brand.maroon });
  expect(screen.getByTestId('dark')).toBeTruthy();
  expect(screen.queryByTestId('light')).toBeNull();
  await act(async () => mockExit());
  expect(screen.getByTestId('light')).toBeTruthy();
});

it('keeps immediate focused masthead icons on Android 14', async () => {
  Object.defineProperty(Platform, 'Version', { configurable: true, value: 34 });
  await render(page());
  expect(screen.getByTestId('light')).toBeTruthy();
});

it('respects focus lost during launch and restored on Back', async () => {
  const view = await render(page());
  mockFocused = false;
  await view.rerender(page());
  await act(async () => mockExit());
  expect(screen.queryByTestId('light')).toBeNull();
  expect(screen.getByTestId('dark')).toBeTruthy();
  mockFocused = true;
  await view.rerender(page());
  expect(screen.getByTestId('light')).toBeTruthy();
});

it('ignores a stale completion after a fresh mount', async () => {
  const previous = await render(page());
  const staleExit = mockExit;
  await previous.unmount();
  await render(page());
  await act(async () => staleExit());
  expect(screen.queryByTestId('light')).toBeNull();
  await act(async () => mockExit());
  expect(screen.getByTestId('light')).toBeTruthy();
});

it.each(['missing', 'throw', 'reject', 'already exited'])(
  'keeps normal route icons when the observer is %s',
  async (condition) => {
    if (condition === 'missing') mockAvailable = false;
    if (condition === 'throw') mockWait.mockImplementationOnce(() => { throw Error('unavailable'); });
    if (condition === 'reject') mockWait.mockRejectedValueOnce(Error('activity destroyed'));
    if (condition === 'already exited') mockWait.mockResolvedValueOnce(undefined);
    await render(page());
    expect(screen.getByTestId('light')).toBeTruthy();
  },
);
