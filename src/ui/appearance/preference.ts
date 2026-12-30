import { useSyncExternalStore } from 'react';

import { withGrace } from '@/lib/grace';
import { readPref, writePref } from '@/lib/prefs';

/**
 * Device-local §65 data retained for recovery. Startup still reads these keys,
 * but the presentation never depends on them. No active route writes a choice.
 */
export type AppearancePreference = 'system' | 'light' | 'dark';

const PREF = 'appearance';
/** Whether the first-run choice has been offered, so Skip is not asked again. */
const OFFERED_PREF = 'appearance.offered';

/** A preference read must not hold the first frame hostage (`lib/grace.ts`). */
const READ_GRACE_MS = 1500;

type State = { hydrated: boolean; preference: AppearancePreference | null; offered: boolean };

let state: State = { hydrated: false, preference: null, offered: false };
const listeners = new Set<() => void>();

const publish = (next: State) => {
  state = next;
  for (const listener of listeners) listener();
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

const isPreference = (value: unknown): value is AppearancePreference =>
  value === 'system' || value === 'light' || value === 'dark';

let hydrating: Promise<void> | null = null;

// Preserve the existing bounded read. A missing or slow value changes no visible layout.
export function hydrateAppearance(): Promise<void> {
  if (state.hydrated) return Promise.resolve();
  hydrating ??= (async () => {
    const [stored, offered] = await Promise.all([
      withGrace(readPref<unknown>(PREF), READ_GRACE_MS, null).catch(() => null),
      withGrace(readPref<unknown>(OFFERED_PREF), READ_GRACE_MS, null).catch(() => null),
    ]);
    // A choice made while the read was in flight wins over the stored one.
    if (state.hydrated) return;
    publish({
      hydrated: true,
      preference: isPreference(stored) ? stored : null,
      offered: offered === true || isPreference(stored),
    });
  })();
  return hydrating;
}

// Retained for the disconnected legacy controls and storage tests.
export async function setAppearance(next: AppearancePreference): Promise<void> {
  publish({ hydrated: true, preference: next, offered: true });
  await Promise.all([writePref(PREF, next), writePref(OFFERED_PREF, true)]).catch(() => {
    // A failed legacy write leaves only the in-memory value.
  });
}

export function useAppearanceState(): State {
  return useSyncExternalStore(subscribe, () => state, () => state);
}

export const useAppearancePreference = () => useAppearanceState().preference;

export const readAppearanceState = (): State => state;

// Historical interpretation of archived preferences. Never used by AppearanceProvider.
export function resolveScheme(
  preference: AppearancePreference | null,
  device: 'light' | 'dark' | 'unspecified' | null | undefined,
  legacy: 'light' | 'dark',
): 'light' | 'dark' {
  if (preference === 'light' || preference === 'dark') return preference;
  if (preference === 'system') return device === 'dark' ? 'dark' : 'light';
  return legacy;
}

export function resetAppearanceForTests(next: Partial<State> = {}) {
  hydrating = null;
  publish({ hydrated: true, preference: null, offered: false, ...next });
}
