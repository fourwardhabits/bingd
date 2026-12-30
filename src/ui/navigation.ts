import { useMemo } from 'react';

import { INITIAL_THEME, useTheme, type Theme } from './tokens';

/**
 * The word on the back control.
 *
 * A constant so the regression test can assert against the value the stack actually
 * uses rather than against a second copy of the string, which is the usual way a test
 * like this stops testing anything.
 */
export const BACK_LABEL = 'Back';

/**
 * What the root stack gives every screen it pushes.
 *
 * ---------------------------------------------------------------------------
 * WHY `headerBackTitle` IS HERE AND NOT ON THE SCREENS
 *
 * The founder's iPhone showed `‹ (tabs)` in the header of a title page. That is not a
 * typo or a stray string — it is React Navigation working exactly as documented. On
 * iOS the native stack labels the back button with **the previous route's title**, and
 * the route behind every pushed screen in this app is the tab group. A group's title
 * defaults to its route name, and this router spells route groups with parentheses. So
 * the fallback for a screen that does not name its own back label is the router's
 * internal directory name, rendered at the top of the app.
 *
 * Five screens had already been given `headerBackTitle: 'Back'` one at a time, which is
 * why only some paths showed it: `/u/[username]`, `/person/[id]` and the Settings
 * screens set it and were fine, while `title/[id]` and `lists/[id]` did not and were
 * not. That is the shape of defect that comes back — the next screen somebody adds
 * inherits the leak, and it is invisible on Android, which is where most of the
 * day-to-day testing happens.
 *
 * So the default lives on the stack. A screen may still override it; none has to, and
 * one that forgets now gets a correct label rather than a directory name.
 *
 * `'Back'` rather than a bare chevron because that is what this app already does on the
 * five screens that got it right, and a navigation convention that differs by screen is
 * worse than either choice made consistently.
 */
export const rootStackScreenOptionsFor = (palette: Theme) =>
  ({
    headerShown: false,
    headerBackTitle: BACK_LABEL,
    contentStyle: { backgroundColor: palette.surface.base },
    headerStyle: { backgroundColor: palette.surface.base },
    headerTintColor: palette.text.primary,
  }) as const;

/** The options at launch, for code that reads them outside a component. */
export const rootStackScreenOptions = rootStackScreenOptionsFor(INITIAL_THEME);

/**
 * The stack's options in the current appearance (§65.3): headers, the content behind a
 * transition and the Back tint repaint with everything else. One object per palette, so
 * the navigator is not handed new options on unrelated renders.
 */
export function useRootStackScreenOptions() {
  const palette = useTheme();
  return useMemo(() => rootStackScreenOptionsFor(palette), [palette]);
}

/**
 * Anything that looks like a router-internal identifier rather than a name for a
 * person.
 *
 * Expo Router spells groups `(tabs)` and dynamic segments `[id]`, so a bracket of any
 * kind in a user-facing navigation string means a route name has escaped into the
 * interface. Deliberately broader than the string that actually leaked: `(tabs)` was
 * the instance, and the defect is the class.
 */
export const INTERNAL_ROUTE_MARKERS = /[()[\]]/;

/**
 * The title each root route carries, which on iOS is also the back label of whatever
 * is pushed *on top of* it.
 *
 * Declared here rather than inline in the layout so it can be asserted: the invariant
 * is that no entry is a route name, and an invariant nothing checks is a convention.
 *
 * The two groups are `''` on purpose and are the belt to `headerBackTitle`'s braces.
 * Neither shows a header — so the empty string is never drawn as a title — and if the
 * back label above were ever removed, the worst this could degrade to is a bare
 * chevron rather than the router's directory name.
 */
export const ROOT_SCREEN_TITLES = {
  '(tabs)': '',
  '(auth)': '',
  'title/[id]': 'Title',
  'u/[username]': 'Profile',
  /** Reached from a cast strip. The screen sets the person's name once it resolves. */
  'person/[id]': '',
  /**
   * The management screen (`app/lists/index.tsx`), reached from Collection's title row
   * and from `Manage ›` on the owner's own profile.
   *
   * **"My lists", not "Lists"**, which is the same decision the Collection action
   * carries and for the same reason (§I): beside a list of somebody's lists, the bare
   * word does not say whose. It is also the back label of any list pushed from here,
   * where "‹ My lists" is the right thing to promise.
   */
  'lists/index': 'My lists',
  'lists/[id]': 'List',
  /**
   * `See all` from a profile's Lists shelf. The screen replaces this with the owner's
   * name once the route param resolves; this is what a push shows in the meantime.
   */
  'lists/by/[userId]': 'Lists',
  /**
   * Where a comment or reply notification lands (`app/activity/[id].tsx`).
   *
   * "Comments" rather than "Activity", which is what the route is called: the reader
   * arrived because somebody said something to them, and the screen's subject is the
   * conversation. It is also the back label of anything pushed on top — a profile opened
   * from a comment's author — where "‹ Comments" is the right thing to promise.
   */
  'activity/[id]': 'Comments',
  /** A profile's full activity, from Recent activity's See all (§65.2 #04). */
  'activity/by/[userId]': 'Activity',
  /**
   * The award payoff (`app/awards/celebrate.tsx`), reached from a ranking that crossed
   * a tier and from the congratulations in the inbox.
   *
   * Titled rather than blank because it is a modal with a header. It said "Award", which
   * named a category rather than the product; the founder corrected it to the brand. The
   * award's own name is on the card, where it is the message rather than chrome.
   */
  'awards/celebrate': 'bingd Awards',
  settings: 'Settings',
  /** The ranking session (backlog + Refine). Headerless; this is only ever a back label. */
  'rank-session': 'Rank',
  /** A Search category's shelf (§65.2 #03). The screen titles itself with the shelf's name. */
  'search/[category]': 'Search',
  /** Group Picks as its own page (§65.2 #06); the founder's wording for the feature. */
  'group-picks': 'Find for a Group',
} as const;
