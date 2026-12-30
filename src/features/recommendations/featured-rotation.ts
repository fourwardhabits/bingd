// Most recent first. Appearing as a regular poster does not use a featured turn.
export const FEATURE_BREAK = 8;

export function rememberFeature(history: readonly string[], id: string): string[] {
  return [id, ...history.filter((previous) => previous !== id)].slice(0, FEATURE_BREAK);
}

/** The highest ranked fresh first-page candidate, or the least recent for small pools. */
export function chooseFeature(
  tiles: readonly { id: string }[],
  history: readonly string[],
  pageSize: number,
): number {
  let oldest = -1;
  let best = -1;
  for (let i = 0; i < Math.min(tiles.length, pageSize); i++) {
    const age = history.indexOf(tiles[i]!.id);
    if (age < 0) return i;
    if (age > oldest) {
      best = i;
      oldest = age;
    }
  }
  return best;
}
