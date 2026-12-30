import { StyleSheet } from 'react-native';

/**
 * Structural checks for a sheet's scroll region (C17). The test renderer computes no
 * layout, so overlap itself is a device or web-adapter measurement; what a test can hold
 * fixed is the structure that prevents it: the words inside a ScrollView that may shrink,
 * the actions outside it, and gutters on both.
 */
type Node = { type: unknown; parent: Node | null; props: Record<string, unknown> };

/** The nearest host ScrollView above a node, if any. */
export function scrollAncestor(node: Node): Node | null {
  for (let at = node.parent; at; at = at.parent) {
    if (at.type === 'RCTScrollView') return at;
  }
  return null;
}

export const flat = (style: unknown) =>
  (StyleSheet.flatten(style as never) ?? {}) as Record<string, unknown>;
