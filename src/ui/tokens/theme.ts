import { createContext, useContext } from 'react';
import { StyleSheet } from 'react-native';

import { duration, elevation, layout, poster, radius, space } from './layout';
import { PALETTES, type Palette } from './palettes';
import { typography } from './typography';
import { HONEY } from './wine';

/**
 * The page palette is fixed at startup. Components use context for local surfaces,
 * including the maroon masthead and shelf. Module-level layout reads use `theme`.
 */
const shared = {
  typography,
  space,
  layout,
  radius,
  elevation,
  duration,
  poster,
} as const;

export type Theme = typeof shared & Palette;

const THEMES: Record<Palette['name'], Theme> = {
  paper: { ...shared, ...PALETTES.paper },
  light: { ...shared, ...PALETTES.light },
  dark: { ...shared, ...PALETTES.dark },
  mastheadLight: { ...shared, ...PALETTES.mastheadLight },
  mastheadDark: { ...shared, ...PALETTES.mastheadDark },
  shelfLight: { ...shared, ...PALETTES.shelfLight },
  shelfDark: { ...shared, ...PALETTES.shelfDark },
};

/**
 * The Wine surface theme for a page in `scheme` (§68): the masthead or the Trending shelf.
 * New layout only; the minimal layout draws neither.
 */
export const wineSurfaceTheme = (surface: 'masthead' | 'shelf', scheme: 'light' | 'dark') =>
  THEMES[`${surface}${scheme === 'dark' ? 'Dark' : 'Light'}`];

export const themeNamed = (name: Palette['name']): Theme => THEMES[name];

/** Retained for compatibility with previous imports. */
export const LEGACY_SCHEME = 'light';
export const INITIAL_THEME: Theme = HONEY ? THEMES.light : THEMES.paper;

let current: Theme = INITIAL_THEME;

/** Called by the provider during its render, before any child reads a colour. */
export function setCurrentTheme(next: Theme) {
  current = next;
}

export function currentTheme(): Theme {
  return current;
}

/** The module object: always the current palette. Prefer `useTheme()` in a component. */
export const theme: Theme = new Proxy({} as Theme, {
  get: (_, key) => current[key as keyof Theme],
  has: (_, key) => key in current,
  ownKeys: () => Reflect.ownKeys(current),
  getOwnPropertyDescriptor: (_, key) => {
    const descriptor = Reflect.getOwnPropertyDescriptor(current, key);
    return descriptor ? { ...descriptor, configurable: true } : undefined;
  },
});

export const ThemeContext = createContext<Theme>(INITIAL_THEME);

/** The palette this component is drawn in. Re-renders the component when it changes. */
export const useTheme = (): Theme => useContext(ThemeContext);

/**
 * A stylesheet per palette, read through a hook:
 *
 *     const useStyles = createThemedStyles((theme) => ({ root: { … } }));
 *     function Thing() { const styles = useStyles(); … }
 *
 * Each palette's sheet is built once and kept, so a component receives the identical
 * object on every render until the appearance changes — memoisation holds — and a
 * different object the moment it does.
 */
export function createThemedStyles<T extends StyleSheet.NamedStyles<T>>(
  factory: (theme: Theme) => T & StyleSheet.NamedStyles<any>,
): () => T {
  const sheets = new Map<Palette['name'], T>();
  const sheetFor = (palette: Theme): T => {
    let sheet = sheets.get(palette.name);
    if (!sheet) {
      sheet = StyleSheet.create(factory(palette));
      sheets.set(palette.name, sheet);
    }
    return sheet;
  };
  return function useThemedStyles() {
    return sheetFor(useTheme());
  };
}
