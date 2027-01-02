import { useState } from 'react';
import { Alert, Pressable, ScrollView, View } from 'react-native';
import { useAuth } from '@/features/auth';
import {
  establishedVisibility,
  useProfileVisibility,
} from '@/features/profile/use-profile-visibility';
import { Button, EDIT_ICON_NAME, Sheet, SheetRow, Text } from '@/ui/components';
import { useTheme } from '@/ui/tokens';
import { NoteInput } from './NoteComposer';
import { watchNoteLength } from '../watch-history/watch-history';
import type { NoteVisibility } from './writes';

import { destination, withEdit, type Writing } from './watch-writing';
type Props = Writing & {
  context?: string;
  disabledReason?: string;
  readOnly?: boolean;
  start?: boolean;
  initialTarget?: NoteVisibility | null;
  maxLength?: number;
  allowReview?: boolean;
  allowPrivate?: boolean;
  hint?: string;
  onSave: (draft: Writing) => void;
};

export const REVIEW_AUDIENCE = {
  public: 'Anyone on bingd',
  private: 'Approved followers only',
  unknown: 'Audience depends on profile privacy',
} as const;

/**
 * Who can read a review, from the author's profile visibility as it stands now.
 *
 * `draft.visibility === 'public'` only says this is the review rather than the private note.
 * The readers are decided by the author's profile: everyone when it is public, approved
 * followers when it is private. That comes from the same `['profile', id, 'visibility']`
 * read the privacy settings use, so a change there is what this line shows the next time
 * the editor opens. Until that read has a current answer — still loading, failed, or an
 * old value being checked again — the line says it depends rather than guessing either way.
 */
function ReviewAudience() {
  const auth = useAuth();
  const visibility = useProfileVisibility(auth.status === 'ready' ? auth.profile.id : null);
  // Running or paused (offline), a refresh of a stale value means it is not known yet.
  const current = establishedVisibility(visibility);
  const label = current ? REVIEW_AUDIENCE[current] : REVIEW_AUDIENCE.unknown;
  return (
    <Text
      testID="review-audience"
      variant="footnote"
      tone="secondary"
      accessibilityLabel={`Who can read this review: ${label}`}
    >
      {label}
    </Text>
  );
}

/** Open only the selected text. The other one never seeds this editor. */
export function WatchWriting({
  note,
  memory,
  initialTarget,
  visibility,
  spoilers,
  context,
  disabledReason,
  readOnly,
  start,
  maxLength,
  allowReview = true,
  allowPrivate = true,
  hint,
  onSave,
}: Props) {
  const theme = useTheme();
  // An older client can take the review private, leaving two private texts.
  // Do not silently choose one or let a write erase the other.
  const conflict = Boolean(memory && note && visibility === 'private');
  const saved = { note, visibility, spoilers, memory };
  const [draft, setDraft] = useState<Writing | null>(
    start && !conflict ? destination(saved, initialTarget ?? visibility) : null,
  );
  const original = destination(saved, draft?.visibility ?? visibility);
  const written = !!original.note.trim();
  function close() {
    if (draft && (draft.note !== original.note || draft.spoilers !== original.spoilers)) {
      Alert.alert('Discard changes?', 'Your saved writing will stay as it was.', [
        { text: 'Keep editing', style: 'cancel' },
        { text: 'Discard', style: 'destructive', onPress: () => setDraft(null) },
      ]);
    } else setDraft(null);
  }
  const count = watchNoteLength(draft?.note ?? '');
  const overflow = maxLength !== undefined && count > maxLength;
  const save = () => {
    if (!draft || readOnly || conflict || disabledReason || overflow) return;
    const commit = () => {
      onSave(withEdit(saved, draft));
      setDraft(null);
    };
    if (written && !draft.note.trim())
      Alert.alert(
        draft.visibility === 'public' ? 'Remove review?' : 'Remove private note?',
        'Only this text will be removed.',
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Remove', style: 'destructive', onPress: commit },
        ],
      );
    else commit();
  };
  const review = draft?.visibility === 'public';
  const row = (target: NoteVisibility) => (
    <SheetRow
      divided
      icon={target === 'public' ? 'chatbubble-outline' : EDIT_ICON_NAME}
      accessibilityLabel={target === 'public' ? 'bingd review' : 'Private note'}
      label={target === 'public' ? 'bingd review' : 'Private note'}
      value={destination(saved, target).note.trim() ? 'Edit' : 'Add'}
      disabledReason={conflict ? 'Two private entries' : disabledReason}
      onPress={
        disabledReason || conflict ? undefined : () => setDraft(destination(saved, target))
      }
    />
  );
  return (
    <>
      {allowReview && row('public')}
      {allowPrivate && row('private')}
      {conflict && (
        <Text variant="footnote">Two private entries are saved. Neither has been changed.</Text>
      )}
      {hint ? (
        <Text
          testID="note-claims-caption"
          variant="footnote"
          tone="secondary"
          style={{ marginHorizontal: theme.layout.gutter }}
        >
          {hint}
        </Text>
      ) : null}
      {draft && (
        <Sheet visible onClose={close} label={review ? 'Write a review' : 'Private note'}>
          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ paddingHorizontal: theme.layout.gutter, gap: 12 }}
          >
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
              }}
            >
              <Text variant="headline" accessibilityRole="header">
                {review ? 'Write a review' : 'Private note'}
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close editor"
                onPress={close}
                style={{ paddingVertical: 12 }}
              >
                <Text tone="action">Close</Text>
              </Pressable>
            </View>
            {/* The review goes straight to its text: which watch it is belongs to the note. */}
            {context && !review && (
              <Text variant="footnote" tone="secondary">
                {context}
              </Text>
            )}
            <NoteInput
              label={review ? 'bingd review' : 'Private note'}
              autoFocus={!readOnly}
              editable={!readOnly}
              value={draft.note}
              onChangeText={(value) => setDraft({ ...draft, note: value })}
              onBlur={() => {}}
            />
            {maxLength !== undefined && count >= maxLength - 100 && (
              <Text variant="footnote" tone={overflow ? 'action' : 'secondary'}>
                {count}/{maxLength}
              </Text>
            )}
            {review && <ReviewAudience />}
            <View
              testID="writing-actions"
              style={review ? { flexDirection: 'row', flexWrap: 'wrap', gap: 10 } : undefined}
            >
              {review && (
                <Pressable
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: draft.spoilers }}
                  accessibilityLabel="Contains spoilers"
                  disabled={readOnly}
                  onPress={() => setDraft({ ...draft, spoilers: !draft.spoilers })}
                  style={({ pressed }) => ({
                    maxWidth: '100%',
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 9,
                    borderRadius: 10,
                    borderWidth: 1,
                    borderColor: theme.semantic.action,
                    minHeight: theme.layout.buttonMinHeight,
                    paddingHorizontal: 12,
                    paddingVertical: 8,
                    opacity: pressed ? 0.7 : 1,
                  })}
                >
                  <View
                    style={{
                      width: 19,
                      height: 19,
                      borderRadius: 5,
                      borderWidth: 1.5,
                      borderColor: theme.semantic.action,
                      backgroundColor: draft.spoilers ? theme.semantic.action : 'transparent',
                      justifyContent: 'center',
                      alignItems: 'center',
                    }}
                  >
                    {draft.spoilers && (
                      <Text
                        style={{ color: theme.surface.base, fontSize: 14, lineHeight: 16 }}
                        allowFontScaling={false}
                      >
                        ✓
                      </Text>
                    )}
                  </View>
                  <Text
                    variant="headline"
                    tone="action"
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.85}
                    style={{ flexShrink: 1 }}
                  >
                    Spoilers
                  </Text>
                </Pressable>
              )}
              <Button
                stretch={review}
                fit={review}
                inset={review ? 'snug' : 'standard'}
                label={review ? 'Save review' : 'Save private note'}
                onPress={save}
                disabled={
                  readOnly || overflow || !!disabledReason || (!written && !draft.note.trim())
                }
              />
            </View>
          </ScrollView>
        </Sheet>
      )}
    </>
  );
}
