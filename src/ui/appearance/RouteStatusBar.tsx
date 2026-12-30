import { requireOptionalNativeModule } from 'expo';
import { StatusBar } from 'expo-status-bar';
import { createContext, useContext, useEffect, useState, type ComponentProps } from 'react';
import { Platform } from 'react-native';

import { HONEY } from '../tokens/wine';

type SplashObserver = { waitForExit(): Promise<void> };

function observer() {
  if (!HONEY || Platform.OS !== 'android' || Platform.Version < 35) return null;
  return requireOptionalNativeModule<SplashObserver>('BingdSplash');
}

export const RoutesVisible = createContext(true);

export function useRoutesVisible() {
  const [splash] = useState(observer);
  const [visible, setVisible] = useState(!splash);
  useEffect(() => {
    if (!splash) return;
    let active = true;
    const release = () => {
      if (active) setVisible(true);
    };
    // Expo's hideAsync releases pre-draw. It doesn't report view removal.
    // Never make rendering or hiding the splash depend on the observer.
    try {
      splash.waitForExit().then(release, release);
    } catch {
      release();
    }
    return () => {
      active = false;
    };
  }, [splash]);
  return visible;
}

// Keep the provider's dark glyphs over Paper. Once visible, only the
// currently focused route mounts its override, in normal RN stack order.
export function RouteStatusBar(props: ComponentProps<typeof StatusBar>) {
  return useContext(RoutesVisible) ? <StatusBar {...props} /> : null;
}
