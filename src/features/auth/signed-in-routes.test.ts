import { readdirSync, readFileSync, statSync } from 'fs';
import { join, relative } from 'path';

import { SIGNED_IN_NESTED_ROUTES } from './signed-in-routes';

/**
 * **Every route that opens with `useCurrentProfile()` is inside the signed-in guard** (L1o).
 *
 * A route file outside `Stack.Protected guard={signedIn}` stays mounted when the session
 * ends, re-renders with no profile, and throws. Six such routes were found by a real-router
 * test (Settings' own screens and a title's history); this reads the route tree and the root
 * layout so a route added later cannot open the same hole.
 */
const APP = join(__dirname, '../../../app');

const routeFiles = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return routeFiles(path);
    return /\.tsx$/.test(name) && !/\.test\.tsx$/.test(name) ? [path] : [];
  });

/** `app/settings/index.tsx` → `settings`; `app/title/[id]/history.tsx` → `title/[id]/history`. */
const routeName = (path: string) =>
  relative(APP, path)
    .replace(/\.tsx$/, '')
    .replace(/\/index$/, '');

/** The screen names declared inside the root layout's signed-in guard. */
const guarded = (() => {
  const layout = readFileSync(join(APP, '_layout.tsx'), 'utf8');
  const blocks = layout.split('<Stack.Protected guard={signedIn}>').slice(1);
  const names = new Set<string>();
  for (const block of blocks) {
    const body = block.slice(0, block.indexOf('</Stack.Protected>'));
    // The nested routes count only where the layout draws them inside the guard.
    if (body.includes('SIGNED_IN_NESTED_ROUTES.map'))
      SIGNED_IN_NESTED_ROUTES.forEach((n) => names.add(n));
    for (const match of body.matchAll(/name="([^"]+)"/g))
      names.add(match[1]!.replace(/\/index$/, ''));
  }
  return names;
})();

/** Inside the guard by its own name, or as a child of a group that is. */
const covered = (name: string) =>
  guarded.has(name) ||
  [...guarded].some((group) => group.startsWith('(') && name.startsWith(`${group}/`));

it('reads the guard: the layout still declares its signed-in block, with the nested routes in it', () => {
  expect(guarded.has('(tabs)')).toBe(true);
  expect(guarded.has('settings')).toBe(true);
  for (const route of SIGNED_IN_NESTED_ROUTES) expect(guarded.has(route)).toBe(true);
});

it('every nested route named is a real route file', () => {
  const names = new Set(routeFiles(APP).map(routeName));
  for (const route of SIGNED_IN_NESTED_ROUTES) expect(names).toContain(route);
});

it('every route that reads the signed-in profile is inside the guard', () => {
  const outside = routeFiles(APP)
    .filter((path) => !/\/_layout\.tsx$|\/\+not-found\.tsx$/.test(path))
    .filter((path) => /useCurrentProfile\(/.test(readFileSync(path, 'utf8')))
    .map(routeName)
    .filter((name) => !covered(name));
  expect(outside).toEqual([]);
});
