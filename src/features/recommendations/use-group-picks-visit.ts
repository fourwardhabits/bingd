import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';

import type { CollectionFilters } from '@/features/collection/filters';

import type { Medium } from './use-for-you';

/**
 * **The temporary group, held across a title visit** (§62 open defect 2, §65.2 #06).
 *
 * Group Picks is ephemeral by design: one group per opening, nothing named or saved. What
 * it must not be is *spent by looking at a result*. Opening a title used to close the sheet
 * and drop the people, the answer and the place in the list, so Back landed on a bare For You
 * wall and the reader had to choose everybody again.
 *
 * The session is the whole of what the reader built: who is chosen, the frozen member list
 * the answer was asked for, the sheet's own filters, how far down the results they were, and
 * the medium the answer belongs to. It is only ever held in memory, by the screen that owns
 * the group, and only between leaving for a title and coming back.
 */
export type GroupPicksSession = {
  selected: string[];
  confirmed: string[] | null;
  filters: CollectionFilters;
  scrollY: number;
  medium: Medium;
};

export type GroupPicksVisit = {
  /** Whether the group surface should be showing. */
  open: boolean;
  /** The group to reopen on, or null for a clean start. */
  resume: GroupPicksSession | null;
  /** The shortcut: always a new, empty group. */
  start: () => void;
  /** A result was opened: hide the group and bring it back when this screen is focused. */
  leaveForTitle: (session: GroupPicksSession) => void;
  /** Any explicit exit — Close, a tab reselect, Top Rated: the group is gone. */
  close: () => void;
};

/**
 * The screen's side of the contract. Layout-independent: the original sheet and the new
 * full-page route both report a session through `leaveForTitle`, and both reopen from
 * `resume`, so removing the visual layer keeps the fix.
 */
export function useGroupPicksVisit(): GroupPicksVisit {
  const [open, setOpen] = useState(false);
  const [resume, setResume] = useState<GroupPicksSession | null>(null);
  /** Set between leaving for a title and the next focus of this screen. */
  const awaitingReturn = useRef(false);

  useFocusEffect(
    useCallback(() => {
      if (!awaitingReturn.current) return;
      awaitingReturn.current = false;
      setOpen(true);
    }, []),
  );

  const start = useCallback(() => {
    awaitingReturn.current = false;
    setResume(null);
    setOpen(true);
  }, []);

  const leaveForTitle = useCallback((session: GroupPicksSession) => {
    setResume(session);
    awaitingReturn.current = true;
    setOpen(false);
  }, []);

  const close = useCallback(() => {
    awaitingReturn.current = false;
    setResume(null);
    setOpen(false);
  }, []);

  return { open, resume, start, leaveForTitle, close };
}
