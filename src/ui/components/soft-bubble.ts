import type { Theme } from '../tokens/theme';

/**
 * **One soft background for comments and reviews** (§65.2 #07, Preserve.md B/C): the same
 * bubble under a comment in a thread and a review on a title or in See all, so someone's
 * writing looks like one thing wherever it is read. New layout only; the minimal layout
 * keeps its rows and cards.
 *
 * - **Dark:** the sunken surface, which differs from the page and from a sheet and is the
 *   surface every Dark text tone is measured on (5.4:1 at the lowest).
 * - **Light:** a faint ink tint, not the sunken surface: Light's sunken is Parchment, which
 *   review surfaces deliberately never wear (ReviewCard.test, F1), and a tint shows on the
 *   page and on a white sheet alike. Text contrast on it is asserted in soft-bubble.test.ts.
 *
 * No border and no shadow: soft, not a card.
 */
export const softBubbleColor = (theme: Theme) =>
  theme.scheme === 'dark' ? theme.surface.sunken : theme.ink(0.045);

export const softBubble = (theme: Theme) =>
  ({
    backgroundColor: softBubbleColor(theme),
    borderRadius: theme.radius.card,
    paddingHorizontal: theme.space[3],
    paddingVertical: theme.space[2],
  }) as const;

/** A marked (deep-linked or replied-to) bubble: the focus ring around it. */
export const markedBubble = (theme: Theme) =>
  ({
    borderWidth: 2,
    borderColor: theme.semantic.focusRing,
  }) as const;
