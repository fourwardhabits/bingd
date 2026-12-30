import {
  DMSerifDisplay_400Regular,
  DMSerifDisplay_400Regular_Italic,
} from '@expo-google-fonts/dm-serif-display';
import { Inter_400Regular, Inter_500Medium, Inter_600SemiBold } from '@expo-google-fonts/inter';
import * as Sentry from '@sentry/react-native';
import { QueryClientProvider } from '@tanstack/react-query';
import { useFonts } from 'expo-font';
import { Stack, useNavigationContainerRef, useSegments } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { AppState, Platform } from 'react-native';
import { useEffect, useState } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import {
  AuthProvider,
  AuthStatusOverlay,
  RouteErrorBoundary,
  useAuth,
  useAuthRouting,
} from '@/features/auth';
import { SIGNED_IN_NESTED_ROUTES } from '@/features/auth/signed-in-routes';
import { useResumePendingInvite } from '@/features/invite';
import { prepareCategories } from '@/features/search/category-order';
import { hydrateTitleLayout } from '@/features/title/title-layout';
import { configurePushPresentation } from '@/features/notifications/push';
import { usePush } from '@/features/notifications/use-push';
import { useReportDeviceContext } from '@/features/notifications/use-report-device-context';
import { initAnalytics } from '@/lib/analytics';
import { lastRouteSeen, note, tally } from '@/lib/flight-recorder';
import { watchQueries } from '@/lib/flight-queries';
import { persistLastSession } from '@/lib/flight-persistence';
import { reportBrandFontFailure, startIconFont } from '@/lib/fonts';
import { initMonitoring, navigationIntegration } from '@/lib/monitoring';
import { createQueryClient, startQueryFocusTracking } from '@/lib/query';
import { isSafeToReload, useUpdateChecks } from '@/lib/updates';
import { AppearanceProvider, hydrateAppearance, useAppearanceState } from '@/ui/appearance';
import { STUDY_FONT_ASSETS } from '@/ui/tokens/study-fonts';
import { hydrateAccentCache } from '@/features/title-accent/cache';
import { titleAccentEnabled } from '@/features/title-accent/enabled';
import { HONEY } from '@/ui/tokens/wine';
import { StackMasthead, usesMasthead } from '@/ui/components/StackMasthead';
import { ROOT_SCREEN_TITLES, useRootStackScreenOptions } from '@/ui/navigation';

// Before the first render, so a crash during startup is still reported. Both
// calls are no-ops when their keys are absent, which is how the project runs
// with no Sentry or PostHog account at all.
initMonitoring();
initAnalytics();

/**
 * How a push behaves when it arrives, which has to be decided before one can.
 *
 * At module scope beside the two above, and for the same reason: a notification can be
 * delivered to a cold-started process before the first render, and a handler registered
 * in an effect would be registered too late to say what happens to it. It asks for
 * nothing and prompts for nothing — see `usePush`, which is the half that runs under the
 * session.
 */
configurePushPresentation();

// Avoid a fade through a dark masthead while the Paper splash still owns the icons.
if (HONEY && Platform.OS === 'android' && Platform.Version >= 35) {
  SplashScreen.setOptions({ duration: 0 });
}
SplashScreen.preventAutoHideAsync().catch(() => {
  // Already hidden, or the module is unavailable in this environment.
});

function RootLayout() {
  // Bundled as local assets and never fetched at runtime — the failure the
  // brand SVGs currently have (PRD §5).
  const [fontsLoaded, fontError] = useFonts({
    DMSerifDisplay_400Regular,
    DMSerifDisplay_400Regular_Italic,
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    // §68: the owner's study fonts, local assets, the new layout only.
    ...(HONEY ? STUDY_FONT_ASSETS : {}),
  });

  const [queryClient] = useState(createQueryClient);
  const navigationRef = useNavigationContainerRef();

  // The title-page choice, read at launch rather than when the first title page asks, so a
  // reader who chose Original is shown Original from the first page (release pass,
  // 2026-11-07). The page also waits for it before loading anything from YouTube.
  useEffect(() => {
    void hydrateTitleLayout();
    if (HONEY) void prepareCategories();
    if (titleAccentEnabled()) void hydrateAccentCache();
  }, []);

  // The appearance, read before the first frame so the splash hands over to the chosen
  // palette rather than flashing the legacy one (§65.3). Bounded: a slow read is the
  // legacy look, never a held splash.
  const { hydrated: appearanceHydrated } = useAppearanceState();
  useEffect(() => {
    void hydrateAppearance();
  }, []);

  // Gives Sentry the route names behind an error. Paths carry ids rather than
  // titles, and query strings are stripped before send (monitoring.ts).
  useEffect(() => {
    if (navigationRef?.current) {
      navigationIntegration.registerNavigationContainer(navigationRef);
    }
  }, [navigationRef]);

  // `app_opened` used to be emitted here and has been removed. PostHog's own
  // `captureAppLifecycleEvents` already sends Application Opened for the same launch,
  // and it gets the background-to-foreground case right where a mount effect does not.
  // Two events for one launch is the duplicate-capture problem in miniature.

  // Without this, `refetchOnWindowFocus` cannot fire at all on a phone — see
  // `startQueryFocusTracking`.
  useEffect(() => startQueryFocusTracking(), []);
  /**
   * Where a query begins, which the network log cannot see: `fetchWithAuth` awaits the
   * session *before* it calls the app’s fetch, so a request stalled there never reaches the
   * recorder. Pairing this against the network log is what tells “never ran” from “ran and
   * never left”. See `lib/flight-queries.ts`.
   */
  useEffect(() => watchQueries(queryClient), [queryClient]);

  useEffect(() => {
    if ((fontsLoaded || fontError) && appearanceHydrated) {
      SplashScreen.hideAsync().catch(() => {});
    }
  }, [fontsLoaded, fontError, appearanceHydrated]);

  /**
   * A font that would not load used to be a silence — both of them. See `lib/fonts.ts`,
   * which holds the reasoning and the one rule that matters here: **neither of these may
   * be awaited by the gate below.** The brand fonts already render the app on failure;
   * the icon font must not be able to hold it back at all.
   */
  useEffect(() => {
    if (fontError) reportBrandFontFailure(fontError);
  }, [fontError]);

  useEffect(() => startIconFont(), []);

  /**
   * The app’s own lifecycle, recorded.
   *
   * `app.mounts` counts root mounts — more than one in a session means the tree is being
   * torn down and rebuilt, which is a thermal answer and a crash-adjacent answer at once.
   * The AppState line is what makes the previous-session tail possible: it is the last
   * moment this process reliably gets before iOS may stop scheduling it.
   */
  useEffect(() => {
    tally('app.mounts');
    note('app', 'mount');

    const subscription = AppState.addEventListener('change', (next) => {
      note('app', 'state', next);
      // **`background` only, not "anything but active".** iOS emits `inactive` on the way
      // to `background` — and again for a notification banner or the app switcher — so the
      // looser test wrote two or more times per departure. Review 51's nit, and the whole
      // claim of this module is one write. Not awaited: iOS gives a backgrounding app a
      // moment and holding it is not this app's business.
      if (next === 'background') void persistLastSession(lastRouteSeen());
    });
    return () => subscription.remove();
  }, []);

  if ((!fontsLoaded && !fontError) || !appearanceHydrated) {
    return null;
  }

  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <SafeAreaProvider>
          <AppearanceProvider>
            <Navigation />
          </AppearanceProvider>
        </SafeAreaProvider>
      </AuthProvider>
    </QueryClientProvider>
  );
}

/**
 * Separate from RootLayout only so `useAuthRouting` sits below AuthProvider. It
 * keeps the visible route and the auth state in agreement in one place, rather
 * than each screen deciding whether it should be showing (session.tsx).
 */
function Navigation() {
  useAuthRouting();
  /**
   * Whether the routes that assume an account may be mounted at all.
   *
   * Every screen behind this gate opens with `useCurrentProfile()`, which **throws**
   * outside a `ready` session — deliberately, so those screens need no null checks. The
   * cost, which the founder found by signing out, is that the throw is reachable:
   * `supabase.auth.signOut()` emits its state change while one of them is still
   * mounted, so the context flips and the screen re-renders and raises, in the same
   * commit, before `useAuthRouting`'s effect can move anybody. With no error boundary
   * anywhere in the app that unmounted the whole tree and left a blank screen — and
   * "sometimes" only because it raced the `router.replace` in the sign-out handler.
   *
   * `Stack.Protected` removes those screens from the navigator in the same render the
   * status changes, so the throw is not reached rather than merely survived. It covers
   * the involuntary exits too, which no handler could: an expired refresh token and
   * `delete_account` both end a session with nobody having pressed Sign out.
   *
   * `(auth)` is deliberately outside it. That group is where a signed-out person
   * belongs, and gating it would leave the router with nowhere to send them.
   *
   * ---------------------------------------------------------------------------
   * **THE GUARD IS NOT THE WHOLE ANSWER, AND `resolved` IS THE REST OF IT**
   *
   * A guard alone has to choose between two wrong things while the session is still
   * loading, which independent reviews 43 and 43b found in turn.
   *
   * Guard on `ready` and the protected routes are absent for the first few hundred
   * milliseconds of *every* launch — so a launch carrying a URL (`bingd://activity/…`, a
   * shared `/u/` link) has that URL arrive while the route it names does not exist. The
   * navigator resolves it somewhere else and nothing brings it back.
   *
   * Guard on `!== 'signed-out'` instead and the routes are present, but they render with
   * no profile: `useCurrentProfile` throws, `RouteErrorBoundary` catches, and recovering
   * unmounts and remounts the navigator underneath the deep link. Better than the blank
   * screen it replaced, and still not a mechanism anybody should rely on.
   *
   * The mistake in both is the same: trying to answer "which routes exist" while the
   * question "who is this" has no answer yet. So the navigator is not mounted at all
   * until it does. **This file already does exactly that one screen up** — `RootLayout`
   * returns null until the fonts resolve — and deep links have always survived it,
   * because the URL lives in the router's store rather than in the navigator's state.
   *
   * Once mounted, `signedIn` is a settled fact and the guard is simple.
   */
  const auth = useAuth();
  /**
   * `loading` is not knowing; `error` is knowing that we could not find out. Neither is a
   * state any route below can be drawn in, and `AuthStatusOverlay` renders both — a
   * loading screen and a retry — over the space the navigator would occupy, so the person
   * sees the same thing they saw before.
   */
  const resolved = auth.status !== 'loading' && auth.status !== 'error';
  const signedIn = auth.status === 'ready';
  /**
   * An invitation opened before there was an account to show it to.
   *
   * Here rather than in the signup screen because there are three ways to reach a ready
   * session and only one of them passes through that screen — see the hook. It reads
   * device storage on each transition into `ready` and does nothing on the launches,
   * which are almost all of them, where there is nothing held. It brings the person back
   * to the invitation and never accepts one for them.
   */
  useResumePendingInvite();
  /**
   * The push lifecycle: register a device that already has permission, follow a token
   * that rolls, refresh the inbox on arrival, route a tap, and nudge the sender when the
   * app comes forward.
   *
   * Here rather than in a screen because two of those are process-wide — a tap can start
   * the app cold, and a token can roll on any screen — and because it must sit under
   * `AuthProvider`, whose session is what a registration belongs to. **It never asks for
   * permission**; that is `offerPushPermission`, called from the two social moments PRD
   * §15 names.
   */
  usePush();
  /**
   * The device's timezone and region, once per signed-in account per run, for release
   * awareness's local send window (docs/product/release-awareness.md, decision 5). Here
   * beside `usePush` because it belongs to the session rather than to any screen. Silent:
   * no UI, and a failure is dropped.
   */
  useReportDeviceContext();
  /**
   * Over-the-air updates, reloaded on a foreground return only when that loses nothing.
   *
   * Here rather than in `RootLayout` because the answer needs the session and the route,
   * and only this component sees both. Signed out, creating a profile, or anywhere in the
   * first-run steps, an update downloads and waits for the next safe moment or the next
   * cold start — see `isSafeToReload`. A fresh install's first trip to Mail for its code
   * is what this protects, and why it has to ship embedded in a binary (`lib/updates.ts`).
   */
  const [group] = useSegments() as readonly (string | undefined)[];
  useUpdateChecks(isSafeToReload(auth.status, group));
  const stackOptions = useRootStackScreenOptions();

  return (
    <>
      {/* `headerBackTitle` is in `rootStackScreenOptions`, and the reason it had to
          move there is the `‹ (tabs)` the founder photographed on a title page — see
          `ui/navigation.ts`. The titles come from `ROOT_SCREEN_TITLES` for the same
          reason: on iOS a route's title is the back label of whatever is pushed on top
          of it, so they are an invariant worth asserting rather than seven strings
          spread down a JSX tree. */}
      {/* Not mounted until the session has resolved. See `resolved` above: this is the
          same withholding `RootLayout` already does for the fonts, and for the same
          reason — a tree that cannot be drawn correctly yet should not be drawn. The
          URL survives it, because the router's store holds the destination and the
          navigator derives its state from that store when it mounts. */}
      {resolved ? (
        <RouteErrorBoundary resetKey={auth.status}>
          <Stack screenOptions={HONEY ? ({route}) => usesMasthead(route.name) ? {...stackOptions, header: props => <StackMasthead {...props} />} : stackOptions : stackOptions}>
            {/* Always available, and the only group that is: it is where a signed-out
              person belongs, and it is also what `onboarding` status routes to. */}
            <Stack.Screen name="(auth)" options={{ title: ROOT_SCREEN_TITLES['(auth)'] }} />

            <Stack.Protected guard={signedIn}>
              <Stack.Screen name="(tabs)" options={{ title: ROOT_SCREEN_TITLES['(tabs)'] }} />
              <Stack.Screen
                name="title/[id]"
                options={{ headerShown: true, title: ROOT_SCREEN_TITLES['title/[id]'] }}
              />
              <Stack.Screen
                name="u/[username]"
                options={{ headerShown: true, title: ROOT_SCREEN_TITLES['u/[username]'] }}
              />
              {/* Reached from a cast strip. The header title is set by the screen once
                the person resolves, so it is empty here rather than "Person". */}
              <Stack.Screen
                name="person/[id]"
                options={{ headerShown: true, title: ROOT_SCREEN_TITLES['person/[id]'] }}
              />
              {/* The My lists management screen, reached from Collection's title row
                and from `Manage ›` on the owner's own profile. Declared for the same
                reason its neighbours are: on iOS a route's title is the back label of
                whatever is pushed on top of it, and an undeclared route's is its
                directory name — which here would spell `lists` over the top of a list. */}
              <Stack.Screen
                name="lists/index"
                // No stack header: the page draws the bingd. header with a back chevron and its
                // own MY LISTS label (founder Preview QA, 2026-11-07). The title stays declared:
                // it is the back label of a list pushed on top.
                options={{ headerShown: false, title: ROOT_SCREEN_TITLES['lists/index'] }}
              />
              <Stack.Screen
                name="lists/[id]"
                options={{ headerShown: true, title: ROOT_SCREEN_TITLES['lists/[id]'] }}
              />
              {/* `See all` from a profile's Lists shelf. The screen names the owner on
                its own header once the param resolves; this is the fallback until then. */}
              <Stack.Screen
                name="lists/by/[userId]"
                options={{ headerShown: true, title: ROOT_SCREEN_TITLES['lists/by/[userId]'] }}
              />
              {/* Where a comment or reply notification lands. Declared here rather than
                left to the file tree so it carries `ROOT_SCREEN_TITLES` like its
                neighbours — on iOS a route's title is the back label of whatever is
                pushed on top of it, and an undeclared route's is its directory name. */}
              <Stack.Screen
                name="activity/[id]"
                options={{ headerShown: true, title: ROOT_SCREEN_TITLES['activity/[id]'] }}
              />
              {/* A profile's full activity: where the new layout's five rows lead (§65.2 #04). */}
              <Stack.Screen
                name="activity/by/[userId]"
                options={{ headerShown: true, title: ROOT_SCREEN_TITLES['activity/by/[userId]'] }}
              />
              {/* The ranking session: the unranked backlog and Refine (unified design,
                2026-09-21). No native header: the screen draws its own Close, title and
                progress, because the comparison below it is the whole screen and a second
                bar would push the two posters down. */}
              <Stack.Screen
                name="rank-session"
                options={{ headerShown: false, title: ROOT_SCREEN_TITLES['rank-session'] }}
              />
              {/* No header and no back: it is the first thing a new account sees, and
                there is nowhere behind it to return to. Leaving is an explicit choice
                made on the screen itself. */}
              <Stack.Screen name="onboarding/taste" options={{ headerShown: false }} />
              {/* ---------------------------------------------------------------
                  **The rest of the first-run flow, and it belongs in here beside
                  `taste` rather than outside it.**

                  They were added as files and never declared, which does not stop
                  expo-router serving them — it builds its tree from the directory —
                  but it does leave them outside this guard. Every one of them opens
                  with `useCurrentProfile()`, which throws outside a `ready` session,
                  so the exact hole the long note above says `Stack.Protected` closes
                  was open again for five of the six onboarding screens.

                  The reachable case is not a crafted link. It is the involuntary exit
                  named above — an expired refresh token, `delete_account` — landing on
                  somebody who is *sitting* on People or the notification question,
                  which is where a new account spends minutes at a time reading and
                  choosing. The context flips, the screen re-renders and raises in the
                  same commit, and `useAuthRouting`'s effect has not run yet. On
                  `taste` that person loses a screen; on these they lost the tree to an
                  error boundary.

                  Motivations and *How bingd. helps* are no longer in this block. They
                  run before the profile exists now, and have a guard of their own
                  below.

                  Declared individually rather than as a group because there is no
                  `onboarding/_layout.tsx` and adding one to carry a guard this file
                  already owns would put the same decision in two places. */}
              {/* The optional Letterboxd step (2026-09-13), between the payoff and People.
                  Inside the guard for the reason above: it opens with
                  `useCurrentProfile()` too. */}
              <Stack.Screen name="onboarding/letterboxd" options={{ headerShown: false }} />
              <Stack.Screen name="onboarding/people" options={{ headerShown: false }} />
              <Stack.Screen name="onboarding/notifications" options={{ headerShown: false }} />
              {/* A modal, like Settings, and for the same reason: it is a thing that
                  happens *over* whatever the reader was doing rather than a place they
                  navigated to. Dismissed by Done, by the back gesture, and by Android's
                  hardware back — all three land back where the ranking left them,
                  because the navigator does that for a presented screen without this
                  file having to say so. */}
              <Stack.Screen
                name="awards/book"
                options={{ headerShown: true, title: 'bingd.' }}
              />
              <Stack.Screen
                name="awards/celebrate"
                options={{
                  presentation: 'modal',
                  headerShown: true,
                  title: ROOT_SCREEN_TITLES['awards/celebrate'],
                }}
              />
              <Stack.Screen
                name="search/[category]"
                options={{ headerShown: true, title: ROOT_SCREEN_TITLES['search/[category]'] }}
              />
              <Stack.Screen
                name="group-picks"
                options={{ headerShown: true, title: ROOT_SCREEN_TITLES['group-picks'] }}
              />
              <Stack.Screen
                name="settings"
                options={{
                  presentation: 'modal',
                  headerShown: true,
                  title: ROOT_SCREEN_TITLES.settings,
                }}
              />
              {/* Settings' own screens and a title's history: routes of their own that
                  open with `useCurrentProfile()`, so they belong inside this guard too
                  (L1o, `signed-in-routes.ts`). Declared without options: they keep the
                  stack's defaults and their own titles, as they had undeclared. */}
              {SIGNED_IN_NESTED_ROUTES.map((name) => (
                <Stack.Screen key={name} name={name} />
              ))}
            </Stack.Protected>
          </Stack>
        </RouteErrorBoundary>
      ) : null}
      {/* Outside the boundary, so the two states that are not a place in the app are
          still explained even if the navigator underneath them stopped. */}
      <AuthStatusOverlay />
      {/* Diagnostics is deliberately **not** mounted here.

          It was, and on the founder’s device tapping it did nothing: `settings` is a
          `Stack.Screen` with `presentation: 'modal'`, so react-native-screens gives it its
          own view controller, and a React Native `<Modal>` mounted at the root presents from
          the root controller — which is already presenting Settings. iOS refuses, and the
          sheet is invisible. Every other sheet in this app is rendered inside the screen that
          opens it, which is why this was the only one that failed.

          `DiagnosticsSheet` is now rendered by each entry point instead. */}
    </>
  );
}

// Sentry.wrap is what catches render errors in the tree below it. It is a no-op
// when Sentry was never initialised.
export default Sentry.wrap(RootLayout);
