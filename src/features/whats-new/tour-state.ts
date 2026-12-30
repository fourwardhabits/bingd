import { useEffect, useSyncExternalStore } from 'react';

import { withGrace } from '@/lib/grace';
import { readPref, writePref } from '@/lib/prefs';
import { supabase } from '@/lib/supabase';

import { WHATS_NEW_RELEASE } from './release';

/**
 * **The returning tour's state** (§68 §4).
 *
 * Two things, kept apart on purpose:
 *
 * 1. **Where a person is in the tour, on this device.** The step they reached, per account,
 *    so a tour that yields to a link, a notification or an account switch resumes at the
 *    same step on the next safe opening. Local, and never a claim about the account.
 *
 * 2. **Whether this account should be shown the tour at all, and whether it finished.** That
 *    is a fact about the account, not the device. The local `whatsNew.seen` marker cannot
 *    answer it: first-run setup pre-marks it, a reinstall or a second device has none, and a
 *    late read looks like an absent one. Absent local data is never read as "returning".
 *    The answer has to come from the server, from account history at a fixed rollout
 *    boundary, with completion recorded there once for both devices.
 *
 * Staging has no such record today (no tour column, no routine; the app does not read
 * `profiles.created_at`), so the automatic tour is **deferred**: it opens only when
 * `EXPO_PUBLIC_BINGD_TOUR_AUTO=1` *and* the server answers "eligible, not done". With the
 * switch off (the default) nothing is read or written remotely and the tour never opens on
 * its own. Manual replay from Settings → What's new works either way. The backend
 * requirement is written up, with its tests, in `docs/proposals/s68-tour-state/`.
 */
export type TourStep = 1 | 2;
// Keep release 65's persisted ordinals stable. The retired first step resumes at Search.
type StoredStep = 1 | 2 | 3;
const fromStoredStep = (step: unknown): TourStep | null =>
  step === 3 ? 2 : step === 1 || step === 2 ? 1 : null;
const toStoredStep = (step: TourStep): StoredStep => (step === 1 ? 2 : 3);
export type TourEligibility = 'unknown' | 'eligible' | 'exempt';
export type TourRecord = { eligibility: TourEligibility; step: TourStep | null; done: boolean };
export type TourOutcome = 'done' | 'skipped';

const STEP_KEY = 'whatsNew.tourStep';
const READ_GRACE_MS = 1500;
const UNKNOWN: TourRecord = { eligibility: 'unknown', step: null, done: false };

/** Read at call time, so a test (or a private build) can turn it on. Off by default. */
export const tourAutoEnabled = () => process.env.EXPO_PUBLIC_BINGD_TOUR_AUTO === '1';

// ---------------------------------------------------------------------------------------
// The server's answer (proposal). Read and written only with the switch on; any failure —
// the routine missing, offline, a late or malformed answer — is `unknown`, which defers.

export type TourBackend = {
  read: () => Promise<unknown>;
  write: (step: StoredStep | null, outcome: TourOutcome | null) => Promise<unknown>;
};

/** The proposed routines (`docs/proposals/s68-tour-state/`). Not on any backend today. */
const rpcBackend: TourBackend = {
  read: async () => {
    const { data, error } = await supabase.rpc('refresh_tour_state', {
      for_release: WHATS_NEW_RELEASE,
    });
    if (error) throw error;
    return data;
  },
  write: async (step, outcome) => {
    const { error } = await supabase.rpc('record_tour_progress', {
      for_release: WHATS_NEW_RELEASE,
      at_step: step,
      with_outcome: outcome,
    });
    if (error) throw error;
  },
};
let backend: TourBackend = rpcBackend;

/** Tests stand in for the proposed routines; `null` restores them. */
export function setTourBackendForTests(next: TourBackend | null) {
  backend = next ?? rpcBackend;
}

/** Never throws, synchronously or not: a missing routine is the same as no answer. */
const send = (step: StoredStep | null, outcome: TourOutcome | null) =>
  new Promise<unknown>((resolve) => resolve(backend.write(step, outcome))).catch(() => {});

export function parseTourRecord(raw: unknown): TourRecord {
  const row = Array.isArray(raw) ? raw[0] : raw;
  if (!row || typeof row !== 'object') return UNKNOWN;
  const value = row as { eligible?: unknown; step?: unknown; done?: unknown };
  if (typeof value.eligible !== 'boolean') return UNKNOWN;
  // A missing, null or non-boolean `done` is no answer at all, even beside `eligible: true`:
  // reading it as "not done" would open the tour for an account that may have finished it.
  if (typeof value.done !== 'boolean') return UNKNOWN;
  return {
    eligibility: value.eligible ? 'eligible' : 'exempt',
    step: fromStoredStep(value.step),
    done: value.done,
  };
}

const records = new Map<string, TourRecord>();
const recordReads = new Map<string, Promise<void>>();
const steps = new Map<string, TourStep | null>();
const stepReads = new Map<string, Promise<void>>();
const listeners = new Set<() => void>();
const publish = () => {
  for (const listener of listeners) listener();
};
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

function readRecord(userId: string): Promise<void> {
  const existing = recordReads.get(userId);
  if (existing) return existing;
  const read = withGrace(
    new Promise<unknown>((resolve) => resolve(backend.read())),
    READ_GRACE_MS,
    null,
  )
    .then(parseTourRecord)
    .catch(() => UNKNOWN)
    .then((record) => {
      // A completion recorded while the read was in flight wins.
      if (records.get(userId)?.done) return;
      records.set(userId, record);
      publish();
    });
  recordReads.set(userId, read);
  return read;
}

function readStep(userId: string): Promise<void> {
  const existing = stepReads.get(userId);
  if (existing) return existing;
  const read = withGrace(readPref<unknown>(`${userId}.${STEP_KEY}`), READ_GRACE_MS, null)
    .catch(() => null)
    .then((stored) => {
      if (steps.has(userId)) return;
      const value = stored as { release?: unknown; step?: unknown } | null;
      steps.set(
        userId,
        value && value.release === WHATS_NEW_RELEASE ? fromStoredStep(value.step) : null,
      );
      publish();
    });
  stepReads.set(userId, read);
  return read;
}

/**
 * The account's record, `unknown` until read and always `unknown` with the switch off (no
 * request is made).
 */
export function useTourRecord(userId: string | null): TourRecord {
  const auto = tourAutoEnabled();
  useEffect(() => {
    if (userId && auto) void readRecord(userId);
  }, [userId, auto]);
  return useSyncExternalStore(
    subscribe,
    () => (userId && auto ? (records.get(userId) ?? UNKNOWN) : UNKNOWN),
    () => UNKNOWN,
  );
}

/** The step this account reached on this device: `undefined` while reading, `null` if none. */
export function useSavedTourStep(userId: string | null): TourStep | null | undefined {
  useEffect(() => {
    if (userId) void readStep(userId);
  }, [userId]);
  return useSyncExternalStore(
    subscribe,
    () => (userId ? (steps.has(userId) ? steps.get(userId) : undefined) : null),
    () => undefined,
  );
}

/** Each step change, so a tour that yields resumes where it was, for this account only. */
export async function saveTourStep(userId: string, step: TourStep): Promise<void> {
  steps.set(userId, step);
  const record = records.get(userId);
  if (record) records.set(userId, { ...record, step });
  publish();
  const stored = toStoredStep(step);
  await writePref(`${userId}.${STEP_KEY}`, { release: WHATS_NEW_RELEASE, step: stored }).catch(() => {
    // Not written: the tour starts again at step 1 next time, never at another account's.
  });
  if (tourAutoEnabled()) await send(stored, null);
}

/**
 * Done or a deliberate Skip, and nothing else: closing because a link arrived, the screen
 * lost focus or the account changed is not completion. Writes the server record only with
 * the switch on; the local marker keeps this device from asking again either way.
 */
export async function completeTour(userId: string, outcome: TourOutcome): Promise<void> {
  const current = records.get(userId) ?? UNKNOWN;
  records.set(userId, { ...current, step: null, done: true });
  steps.set(userId, null);
  publish();
  await writePref(`${userId}.${STEP_KEY}`, null).catch(() => {});
  if (tourAutoEnabled()) await send(null, outcome);
}

export function resetTourStateForTests() {
  records.clear();
  recordReads.clear();
  steps.clear();
  stepReads.clear();
  backend = rpcBackend;
  publish();
}
