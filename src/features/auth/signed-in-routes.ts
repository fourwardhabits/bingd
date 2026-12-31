/**
 * **Routes under `Stack.Protected` that the file tree alone would leave outside it** (L1o).
 *
 * expo-router serves every file under `app/`, declared or not, and only a declared screen
 * is inside `app/_layout.tsx`'s `Stack.Protected guard={signedIn}`. `settings` there is
 * Settings' own index; the screens it opens are routes of their own (`settings/account`,
 * …), and so is a title's history beside `title/[id]`. None of them was declared, so a
 * session ending while one was open (Sign out or Delete account inside Account itself, an
 * expired refresh token anywhere) left it on screen: it re-rendered with no profile, and
 * `useCurrentProfile()` threw into the error boundary instead of the navigator taking the
 * reader to sign-in.
 *
 * Every route here opens with `useCurrentProfile()`; `signed-in-routes.test.ts` checks
 * that every route file which does is inside the guard, so the next one added is too.
 * Settings' other screens (Appearance, What's new) read no profile.
 */
export const SIGNED_IN_NESTED_ROUTES = [
  'settings/account',
  'settings/import',
  'settings/profile',
  'settings/privacy',
  'settings/notifications',
  'settings/notification-preferences',
  'title/[id]/history',
] as const;
