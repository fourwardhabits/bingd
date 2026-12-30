import { act, fireEvent } from '@testing-library/react-native';
import { Stack, useRouter } from 'expo-router';
import { renderRouter, screen } from 'expo-router/testing-library';
import { Component, useSyncExternalStore, type ReactNode } from 'react';
import { Pressable, Text } from 'react-native';

import { SIGNED_IN_NESTED_ROUTES } from './signed-in-routes';

/**
 * **A session that ends on a nested signed-in screen leaves it** (L1o, real router).
 *
 * The root layout's guard, as `app/_layout.tsx` declares it: `(auth)` outside, and inside
 * `Stack.Protected guard={signedIn}` the tabs, `settings` (Settings' index) and the nested
 * routes from `SIGNED_IN_NESTED_ROUTES`. Each screen stands in for its route and does what
 * the real one does first: read the signed-in profile, which throws outside a session.
 *
 * Before L1o, ending the session on Settings' index went to sign-in, and on Account,
 * Profile, Privacy, Notifications, Notification preferences or a title's history the
 * screen stayed, re-rendered and threw.
 */
const session = {
  signedIn: true,
  listeners: new Set<() => void>(),
  set(next: boolean) {
    this.signedIn = next;
    this.listeners.forEach((listener) => listener());
  },
};
const useSignedIn = () =>
  useSyncExternalStore(
    (listener) => {
      session.listeners.add(listener);
      return () => session.listeners.delete(listener);
    },
    () => session.signedIn,
  );

const thrown: string[] = [];
class Boundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  override state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  override componentDidCatch(error: Error) {
    thrown.push(error.message);
  }
  override render() {
    return this.state.error ? <Text>Something went wrong</Text> : this.props.children;
  }
}

/** What every one of these screens does first: `useCurrentProfile()`. */
const ProfileScreen = (name: string) =>
  function Screen() {
    if (!useSignedIn()) throw new Error(`${name}: useCurrentProfile outside a ready session`);
    return <Text>{`on ${name}`}</Text>;
  };

function RootLayout() {
  const signedIn = useSignedIn();
  return (
    <Boundary>
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="(auth)" />
        <Stack.Protected guard={signedIn}>
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="title/[id]" />
          <Stack.Screen name="settings" options={{ presentation: 'modal' }} />
          {SIGNED_IN_NESTED_ROUTES.map((name) => (
            <Stack.Screen key={name} name={name} />
          ))}
        </Stack.Protected>
      </Stack>
    </Boundary>
  );
}

/**
 * Account as it signs out: `await signOut()` and then its own `router.replace('/')`
 * (`app/settings/account.tsx`), from a screen the guard removes in between.
 */
function AccountScreen() {
  const router = useRouter();
  if (!useSignedIn())
    throw new Error('settings/account: useCurrentProfile outside a ready session');
  return (
    <Pressable
      accessibilityRole="button"
      onPress={async () => {
        session.set(false);
        await Promise.resolve();
        router.replace('/');
      }}
    >
      <Text>on settings/account</Text>
    </Pressable>
  );
}

const ROUTES = {
  _layout: RootLayout,
  index: () => <Text>Starting</Text>,
  '(auth)/_layout': () => <Stack screenOptions={{ headerShown: false }} />,
  '(auth)/sign-in': () => <Text>Sign in</Text>,
  '(tabs)/_layout': () => <Stack screenOptions={{ headerShown: false }} />,
  '(tabs)/index': ProfileScreen('feed'),
  'title/[id]': ProfileScreen('title'),
  'settings/index': ProfileScreen('settings'),
  ...Object.fromEntries(SIGNED_IN_NESTED_ROUTES.map((name) => [name, ProfileScreen(name)])),
};
const WITH_ACCOUNT = { ...ROUTES, 'settings/account': AccountScreen };

const PATHS: Record<string, string> = {
  settings: '/settings',
  ...Object.fromEntries(
    SIGNED_IN_NESTED_ROUTES.map((name) => [name, `/${name.replace('[id]', 'film-1')}`]),
  ),
};

/** `renderRouter` is a promise under RNTL 14; the path readers live on that promise. */
async function mount(initialUrl: string, routes: typeof ROUTES = ROUTES) {
  const pending = renderRouter(routes, { initialUrl }) as unknown as Promise<unknown> & {
    getPathname(): string;
  };
  await pending;
  await act(async () => {});
  return { pathname: () => pending.getPathname() };
}

beforeEach(() => {
  session.signedIn = true;
  thrown.length = 0;
  jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  jest.restoreAllMocks();
});

it.each(Object.keys(PATHS))(
  'the session ends on %s: the reader is on sign-in, nothing throws',
  async (name) => {
    const view = await mount(PATHS[name]!);
    expect(screen.getByText(`on ${name}`)).toBeTruthy();
    expect(view.pathname()).toBe(PATHS[name]);

    await act(async () => session.set(false));
    await act(async () => {});
    expect(thrown).toEqual([]);
    expect(screen.queryByText('Something went wrong')).toBeNull();
    expect(screen.queryByText(`on ${name}`)).toBeNull();
    expect(screen.getByText('Sign in')).toBeTruthy();
    expect(view.pathname()).toBe('/sign-in');
  },
);

it('a nested screen pushed over Settings goes too, with Settings under it', async () => {
  const view = await mount('/settings');
  const { router } = jest.requireActual('expo-router') as typeof import('expo-router');
  await act(async () => router.push('/settings/account'));
  expect(screen.getByText('on settings/account')).toBeTruthy();

  await act(async () => session.set(false));
  await act(async () => {});
  expect(thrown).toEqual([]);
  expect(view.pathname()).toBe('/sign-in');
  expect(screen.queryByText(/^on /)).toBeNull();
});

it('Account signing out inside itself: it leaves, and its own replace afterwards throws nothing', async () => {
  const view = await mount('/settings/account', WITH_ACCOUNT);
  await act(async () => fireEvent.press(screen.getByText('on settings/account')));
  await act(async () => {});
  expect(thrown).toEqual([]);
  expect(screen.queryByText('on settings/account')).toBeNull();
  // The app's start screen, where `useAuthRouting` takes a signed-out reader on to sign-in.
  expect(view.pathname()).toBe('/');
});
