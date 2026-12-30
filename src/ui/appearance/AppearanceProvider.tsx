import { StatusBar } from 'expo-status-bar';
import * as SystemUI from 'expo-system-ui';
import { useEffect, type ReactNode } from 'react';
import { Appearance } from 'react-native';

import { isProduction } from '@/lib/env';

import { HONEY } from '../tokens/wine';
import { INITIAL_THEME, setCurrentTheme, ThemeContext, type Theme } from '../tokens';

import { RoutesVisible, useRoutesVisible } from './RouteStatusBar';

/** One standard Light layout. The minimal recovery layout retains Paper. */
export function useResolvedTheme(): Theme {
  return INITIAL_THEME;
}

/** Neither device changes nor legacy preferences can change the page or native chrome. */
export function AppearanceProvider({ children }: { children: ReactNode }) {
  const resolved = useResolvedTheme();
  setCurrentTheme(resolved);

  const visible = useRoutesVisible();
  const base = resolved.surface.base;
  useEffect(() => {
    Appearance.setColorScheme('light');
    SystemUI.setBackgroundColorAsync(base).catch(() => {});
  }, [base]);

  return (
    <ThemeContext.Provider value={resolved}>
      <StatusBar style={!visible && HONEY && isProduction ? 'light' : resolved.statusBar} />
      <RoutesVisible.Provider value={visible}>{children}</RoutesVisible.Provider>
    </ThemeContext.Provider>
  );
}
