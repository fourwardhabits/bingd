import { useCallback, useRef } from 'react';
import type { GestureResponderEvent } from 'react-native';

type TouchKey = object | string;

/**
 * The one touch a bubbling `touchStart` carries to every handler on its path. React Native
 * hands each ancestor the same event; its native timestamp, finger and point name it even
 * where the wrapper object is not shared.
 */
const keyOf = (event: GestureResponderEvent): TouchKey => {
  const native = event?.nativeEvent as
    | Partial<{ timestamp: number; identifier: string | number; pageX: number; pageY: number }>
    | undefined;
  if (native && typeof native.timestamp === 'number') {
    return `${native.timestamp}:${native.identifier ?? ''}:${native.pageX ?? ''}:${native.pageY ?? ''}`;
  }
  return native ?? event ?? {};
};

/**
 * **A touch outside an in-page panel closes it** (P17-4, owner spec: "outside and back discard
 * drafts").
 *
 * The page's container listens to every `touchStart` beneath it without taking the touch, so
 * the press, scroll or drag it begins still happens. The panel, and the button that toggles
 * it, mark the touches that began inside them first (a child's handler runs before its
 * ancestor's), and every other touch closes the panel. Closing never applies: the panel's
 * draft is local to it and goes with it.
 */
export function useOutsideDismiss(open: boolean, dismiss: () => void) {
  const inside = useRef<TouchKey | null>(null);
  const onTouchInside = useCallback((event: GestureResponderEvent) => {
    inside.current = keyOf(event);
  }, []);
  const onTouchStart = useCallback(
    (event: GestureResponderEvent) => {
      const within = inside.current !== null && inside.current === keyOf(event);
      inside.current = null;
      if (open && !within) dismiss();
    },
    [open, dismiss],
  );
  return { onTouchInside, containerProps: open ? { onTouchStart } : null };
}
