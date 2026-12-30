import { saveWriting } from '../collection/watch-writing';
import { editWatchEvent, setWatchSharing, newOperationId, setWatchDetails } from './writes';
import type { WriteResult } from '../collection/writes';
import type { WatchEdit, WatchSaveResult } from './WatchRow';
export const saveWatchEdit = async (
  eventId: string,
  edit: WatchEdit,
  reconcile: () => void,
): Promise<WatchSaveResult> => {
  if (edit.watchedOn === undefined && !edit.details && !edit.sharing && !edit.writing) return { ok: true };

  const results: WriteResult[] = [];
  /** Set when this watch's own writes landed and only its sharing did not. */
  let shareFailure: string | null = null;
  /** The sharing write failed in a way that may still have committed (a dropped reply). */
  let shareUnknown = false;
  /** The note changed elsewhere since this screen read it (55000): re-read before a retry. */
  let shareStale = false;
  try {
    if (edit.watchedOn !== undefined) {
      results.push(
        await editWatchEvent({
          operationId: newOperationId(),
          watchEventId: eventId,
          watchedOn: edit.watchedOn,
          // The reader is looking at this row and typed into it. Nothing here is
          // defaulted, so nothing here is `today_default` (§D.6 path 13).
          basis: edit.watchedOn === null ? 'none' : 'reader',
        }),
      );
    }
    // A refused date stops here: the note and companions are not written behind it.
    if (edit.writing && !results.some((result) => result.outcome === 'failed')) {
      const saved = await saveWriting(
        { watchEventId: eventId, companionIds: edit.writing.companionIds },
        edit.writing,
      );
      results.push(saved);
      if (saved.outcome === 'failed' && saved.conflict) shareStale = true;
    }
    if (edit.details && !results.some((result) => result.outcome === 'failed')) {
      const details = await setWatchDetails({
        operationId: newOperationId(),
        watchEventId: eventId,
        note: edit.details.note,
        companionIds: edit.details.companionIds,
        expectedNote: edit.details.expectedNote,
      });
      results.push(details);
      // Changed on another device since this editor opened: nothing was written, and the
      // card is re-read so the reader sees what is there now. The draft stays.
      if (details.outcome === 'failed' && details.conflict) shareStale = true;
    }
    /**
     * Then, only when everything above landed, **this watch's own review** (B403R): shared
     * or taken back on this `watch_event_id`, never the title's review and never another
     * watch's, so there is nothing to replace and nothing to ask. A failure leaves this
     * watch's note saved and says exactly that; a retry sends only this write.
     */
    if (edit.sharing && !results.some((result) => result.outcome === 'failed')) {
      // A thrown request is a lost answer, not a refusal: it may have landed (B1225).
      const shared = await setWatchSharing({
        operationId: newOperationId(),
        watchEventId: eventId,
        visibility: edit.sharing.visibility,
        spoilers: edit.sharing.spoilers,
        expectedNote: edit.sharing.note,
      }).catch(() => null);
      if (!shared || shared.outcome === 'failed') {
        shareFailure = shared?.outcome === 'failed' ? shared.message : '';
        shareUnknown = !shared || shared.changed === true;
        // Changed on another device: re-read it so the editor's next Save is current.
        shareStale = shared?.conflict === true;
      } else {
        results.push(shared);
      }
    }
  } catch {
    // A thrown write may still have landed: refresh, so a retry is judged on what is there
    // and not refused as another device's change (B1225).
    results.push({ outcome: 'failed', message: 'Could not save this watch.', changed: true });
  }
  // `mustReconcile`'s rule, inline: a write that landed, or may have, refreshes the caches.
  if (
    shareUnknown ||
    shareStale ||
    results.some((result) => result.outcome !== 'failed' || result.changed === true)
  ) {
    reconcile();
  }
  const failed = results.find((result) => result.outcome === 'failed');
  if (failed?.outcome === 'failed') return { ok: false, message: failed.message };
  if (shareFailure !== null) {
    const verb = edit.sharing?.visibility === 'public' ? 'shared as a review' : 'made private';
    return {
      ok: false,
      // The editor then states this watch's sharing outright on its next Save (B1225).
      ...(shareUnknown ? { shareUnknown: true as const } : {}),
      message: shareUnknown
        ? `Your note is saved on this watch. We couldn’t confirm it was ${verb}; save again to make sure.`
        : shareStale
          ? shareFailure
          : `Your note is saved on this watch, but it wasn’t ${verb}. ${shareFailure}`,
    };
  }
  return { ok: true };
};
