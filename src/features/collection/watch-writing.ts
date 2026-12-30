import { supabase } from '@/lib/supabase';
import { interpret, newOperationId, type NoteVisibility, type WriteResult } from './writes';

/** Single entries use the original format. When both exist only the review
 * occupies the shareable slot and the second field is always owner-only. */
export type Writing = {
  note: string;
  visibility: NoteVisibility;
  spoilers: boolean;
  memory?: string;
};

export function destination(saved: Writing, target: NoteVisibility): Writing {
  return {
    // A previous app version may clear the review without knowing the private column.
    note:
      target === 'public'
        ? saved.visibility === 'public'
          ? saved.note
          : ''
        : saved.visibility === 'private' && saved.note
          ? saved.note
          : (saved.memory ?? ''),
    visibility: target,
    spoilers: target === 'public' && saved.visibility === 'public' && saved.spoilers,
  };
}

export function withEdit(saved: Writing, draft: Writing): Writing {
  const review = draft.visibility === 'public' ? draft : destination(saved, 'public');
  const personal = draft.visibility === 'private' ? draft : destination(saved, 'private');
  // Omit the extra key on a single entry. An explicit empty string is
  // needed only when clearing a previously saved second field.
  const publicText = review.note.trim();
  const privateText = personal.note.trim();
  const clear = saved.memory ? { memory: '' } : {};
  if (!publicText)
    return { note: privateText, visibility: 'private', spoilers: false, ...clear };
  return {
    note: publicText,
    visibility: 'public',
    spoilers: review.spoilers,
    ...(privateText ? { memory: privateText } : clear),
  };
}

export type PairChange = { before: Writing; after: Writing };
export async function saveWriting(
  target: { mediaItemId: string } | { watchEventId: string; companionIds?: string[] },
  { before, after }: PairChange,
): Promise<WriteResult & { noteVersion?: string }> {
  const { data, error } = await supabase.rpc('save_watch_writing', {
    p_operation_id: newOperationId(),
    p_media_item_id: 'mediaItemId' in target ? target.mediaItemId : null,
    p_watch_event_id: 'watchEventId' in target ? target.watchEventId : null,
    p_review: destination(after, 'public').note || null,
    p_private_note: destination(after, 'private').note || null,
    p_spoilers: after.visibility === 'public' && after.spoilers,
    p_expected_note: before.note || null,
    p_expected_memory: before.memory || null,
    p_expected_public: before.visibility === 'public',
    p_expected_spoilers: before.spoilers,
    p_companion_ids: 'watchEventId' in target ? (target.companionIds ?? null) : null,
  });
  if (error?.code === '55000')
    return {
      outcome: 'failed',
      conflict: true,
      message: 'Writing changed on another device. Reopen this watch to see the latest.',
    };
  if (error) return interpret(error);
  return { outcome: 'ok', noteVersion: data?.note_version ?? undefined };
}
