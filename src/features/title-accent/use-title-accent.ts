import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import {
  accentKey,
  hydrateAccentCache,
  peekAccent,
  rememberAccent,
  type CachedHue,
} from './cache';
import { titleAccentEnabled } from './enabled';
import { accentFor, pairContext, type TitleAccent } from './pair';
import { ACCENT_POLICY } from './policy';
import { sampleArtwork, type VisibleCrop } from './sample';

type Theme = Parameters<typeof pairContext>[0];

/** One sample per artwork and crop at a time, however many screens ask. */
const pending = new Map<string, Promise<CachedHue | undefined>>();

function sampleOnce(key: string, uri: string, crop: VisibleCrop) {
  let work = pending.get(key);
  if (!work) {
    work = hydrateAccentCache()
      .then(() => {
        const known = peekAccent(key);
        return known !== undefined ? known : sampleArtwork(uri, crop);
      })
      .then((hue) => {
        if (hue !== undefined) rememberAccent(key, hue);
        return hue;
      })
      .finally(() => pending.delete(key));
    pending.set(key, work);
  }
  return work;
}

/**
 * **The crop, as the cache knows it: its rule** (`VisibleCrop.rule`: the layout and the
 * hero's treatment), not its measured aspect. Distinct rules are distinct crops. The immersive
 * band is measured again once the page knows its viewport, and within its rule its aspect
 * only ranges about 1.27–1.42 (the classic frame is fixed at 16:9), so keying on the
 * measurement reset the accent mid-open and missed the cache on every re-measure (L5a; fixed
 * in L5b). The sample itself reads the aspect as drawn at load.
 */
export function cropKey(crop: VisibleCrop): string {
  return crop.rule;
}

/** Sample only a file already on disk while navigation starts. */
export function warmBackdrop(uri: string, aspect: number) {
  if (!titleAccentEnabled()) return;
  const crop = { rule: 'immersive-backdrop', aspect, anchor: 'center' as const };
  const key = accentKey(uri, crop.rule);
  if (peekAccent(key) === undefined) void sampleOnce(key, uri, crop);
}

/**
 * **The title's accent, from the artwork its hero shows** (§65.4).
 *
 * - Remembered: there on the first frame, with no blend.
 * - A cold open reserves only the tinted controls until a single deadline measured
 *   from the first render with artwork. The page and artwork can appear immediately.
 *   A sample arriving later is stored for the next open.
 * - The device's copy of the cache counts as remembered when it is read in time.
 * - Another title (A → B), or other artwork: the earlier answer is dropped, never drawn on
 *   the later one; it is still kept for its own next open.
 * - The Light and Dark pairs are made from one source hue, so a mode change never samples.
 * - Off (`titleAccentEnabled`), no artwork, a weak signal, a failure or an offline cache
 *   miss: `accent` is null and the theme's own colour stays.
 */
export function useTitleAccent({
  uri,
  crop,
  theme,
  pressedOpacity,
}: {
  uri: string | null;
  crop: VisibleCrop;
  theme: Theme;
  pressedOpacity: number;
}): {
  accent: TitleAccent | null;
  pending: boolean;
  /** Whether the accent arrived after the first frame, and so blends. */
  animate: boolean;
  /** For the hero's image: its artwork is on screen. Absent when the accent is off. */
  onArtworkLoad: (() => void) | undefined;
} {
  const enabled = titleAccentEnabled();
  const key = enabled && uri ? accentKey(uri, cropKey(crop)) : null;
  const [state, setState] = useState(() => ({
    key,
    scheme: theme.scheme,
    hue: key ? peekAccent(key) : undefined,
    animate: false,
  }));
  if (state.key !== key) {
    setState({ key, scheme: theme.scheme, hue: key ? peekAccent(key) : undefined, animate: false });
  } else if (state.scheme !== theme.scheme) {
    // The Dark wash mounts on a switch from Light. A known hue must appear immediately
    // even if it originally blended in, including a second trip through Light.
    setState({ ...state, scheme: theme.scheme, animate: false });
  }
  const opened = useRef(0);
  const known = state.key === key && state.hue !== undefined;

  // The device's copy, read once per session: in time, it is as good as remembered.
  useEffect(() => {
    if (!key || known) return;
    opened.current = Date.now();
    let live = true;
    // Settle to the normal action if the hero never loads. Late samples are cache-only.
    const timeout = setTimeout(() => {
      setState((now) => now.key === key && now.hue === undefined ? { ...now, hue: null } : now);
    }, ACCENT_POLICY.blendWindowMs);
    void hydrateAccentCache().then(async () => {
      // Join a tap-time sample, if one is running. A cache miss here is retried
      // by the artwork load handler once the local file exists.
      const work = pending.get(key);
      if (work) await work;
      const hue = peekAccent(key);
      if (!live || hue === undefined) return;
      if (Date.now() - opened.current > ACCENT_POLICY.blendWindowMs) return;
      setState((now) =>
        now.key === key && now.hue === undefined ? { ...now, hue, animate: true } : now,
      );
    });
    return () => {
      clearTimeout(timeout);
      live = false;
    };
  }, [key, known]);

  const latest = useRef(key);
  useEffect(() => {
    latest.current = key;
  }, [key]);

  const onArtworkLoad = useCallback(() => {
    if (!key || !uri) return;
    const startedAt = opened.current;
    if (known && peekAccent(key) !== undefined) return;
    void sampleOnce(key, uri, crop).then((hue) => {
      // Gone to another title, or too late to blend with the artwork: next open.
      if (latest.current !== key || opened.current !== startedAt) return;
      const resolved = Date.now() - startedAt > ACCENT_POLICY.blendWindowMs ? null : hue ?? null;
      setState((now) =>
        now.key === key && now.hue === undefined ? { ...now, hue: resolved, animate: !!resolved } : now,
      );
    });
  }, [key, uri, crop, known]);

  const hue = state.key === key ? state.hue : undefined;
  const accent = useMemo(
    () => (hue ? accentFor(hue, pairContext(theme, pressedOpacity)) : null),
    [hue, theme, pressedOpacity],
  );
  return { accent, pending: !!key && !known, animate: state.animate, onArtworkLoad: enabled ? onArtworkLoad : undefined };
}

export function resetTitleAccentForTests() {
  pending.clear();
}
