import { useIsFocused } from 'expo-router';
import { useEffect, useState } from 'react';

import { HONEY } from '@/ui/tokens/wine';

import { markWhatsNewSeen, useWhatsNewState } from './seen';
import {
  completeTour,
  saveTourStep,
  tourAutoEnabled,
  useSavedTourStep,
  useTourRecord,
  type TourOutcome,
} from './tour-state';
import { TourModal } from './TourModal';

/**
 * **What's new on the Feed** (§25 → §68). Per account: keyed by user, so another account
 * signing in on the same mounted Feed starts from nothing and is never recorded as having
 * finished a tour it was not shown (C16). A link that arrives while it is up wins (C16).
 * First-run setup still pre-marks the release (`FirstRunMarksWhatsNew`).
 */
export function WhatsNewSheet(props: { userId: string; pendingLink: boolean }) {
  return <WhatsNewSheetFor key={props.userId} {...props} />;
}

/**
 * **The returning tour, opened on its own** (§68 §4). Was §25's sheet of release notes,
 * shown once per account per release whenever this device had no local marker.
 *
 * That rule read absent local data as "returning": a reinstall, a second device or a late
 * read showed the notes to anyone. Now the tour opens on its own only when
 *
 * - the private switch is on (`EXPO_PUBLIC_BINGD_TOUR_AUTO=1`, off by default), and
 * - the server says this account is eligible (it predates the refresh) and has not finished
 *   the tour (`useTourRecord`; deferred while unknown, offline or unsupported), and
 * - this device has not already marked the release seen (existing opt-outs hold), and
 * - the Feed is focused with no link pending (a link always wins, even arriving while open).
 *
 * With the switch off, which is how this build ships, it never opens on its own; Settings →
 * What's new replays it. Yielding to a link, losing focus or switching account closes it
 * without completing; the step reached is kept for this account and the next safe opening
 * resumes there. Done and Skip complete it, locally and (with the switch on) on the server.
 */
function WhatsNewSheetFor({ userId, pendingLink }: { userId: string; pendingLink: boolean }) {
  const focused = useIsFocused();
  const auto = HONEY && tourAutoEnabled();
  const local = useWhatsNewState(auto ? userId : null);
  const record = useTourRecord(auto ? userId : null);
  const savedStep = useSavedTourStep(auto ? userId : null);
  const [opened, setOpened] = useState(false);
  const [closed, setClosed] = useState(false);
  // Latched: a Feed reached by a link this session waits for a later open, even once the
  // link's parameters have been consumed.
  const [heldForLink, setHeldForLink] = useState(pendingLink);
  if (pendingLink && !heldForLink) setHeldForLink(true);

  const due =
    auto &&
    record.eligibility === 'eligible' &&
    !record.done &&
    local === 'due' &&
    savedStep !== undefined &&
    focused &&
    !heldForLink;
  if (due && !opened) setOpened(true);
  // Taken away while open (a notification, a link), or a link arriving on this Feed while
  // open: closed for this visit, not completed.
  if (opened && !closed && (!focused || heldForLink)) setClosed(true);

  if (!opened || closed) return null;

  const finish = (outcome: TourOutcome) => {
    setClosed(true);
    void markWhatsNewSeen(userId);
    void completeTour(userId, outcome);
  };

  return (
    <TourModal
      visible
      initialStep={record.step ?? savedStep ?? 1}
      onStep={(step) => void saveTourStep(userId, step)}
      onFinish={finish}
    />
  );
}

export function FirstRunMarksWhatsNew({ userId }: { userId: string }) {
  useEffect(() => {
    void markWhatsNewSeen(userId);
  }, [userId]);
  return null;
}
