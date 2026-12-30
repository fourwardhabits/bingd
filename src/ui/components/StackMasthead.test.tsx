jest.mock('expo-router', () => ({ useIsFocused: () => true, router: { replace: jest.fn() } }));
import { renderWithProviders } from '@/test-utils/render';
import type { NativeStackHeaderProps } from 'expo-router';
import { fireEvent, screen } from '@testing-library/react-native';
import { StackMasthead, usesMasthead } from './StackMasthead';
import { Text } from './Text';
it.each([
  'settings',
  'settings/index',
  'settings/notifications',
  'settings/notification-preferences',
  'settings/account',
  'settings/privacy',
  'settings/import',
  'settings/profile',
  'awards/book',
  'search/[category]',
  'u/[username]',
  'activity/[id]',
])('keeps back and actions with a single page title on %s', async (name) => {
  const goBack = jest.fn();
  const props = {
    navigation: { goBack, canGoBack: () => true },
    route: { name },
    options: { title: 'Heading', headerRight: () => <Text>Action</Text> },
  } as unknown as NativeStackHeaderProps;
  expect(usesMasthead(name)).toBe(true);
  await renderWithProviders(<StackMasthead {...props} />);
  expect(screen.getByTestId('app-header')).toBeTruthy();
  expect(screen.getByText('Action')).toBeTruthy();
  expect(!!screen.queryByText('Heading')).toBe(
    ['settings/profile', 'activity/[id]'].includes(name),
  );
  await fireEvent.press(screen.getByTestId('app-header-back'));
  expect(goBack).toHaveBeenCalledTimes(1);
});
it.each(['rank-session', 'title/[id]', 'awards/celebrate', 'onboarding/taste', 'lists/[id]'])(
  'leaves immersive route %s alone',
  (name) => expect(usesMasthead(name)).toBe(false),
);
