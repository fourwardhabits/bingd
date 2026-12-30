import { Ionicons } from '@expo/vector-icons';
import { Pressable, Switch, StyleSheet, TextInput, View } from 'react-native';

import { Text, ToggleChip } from '@/ui/components';
import { theme, createThemedStyles, useTheme } from '@/ui/tokens';

import type { NoteVisibility } from './writes';

/**
 * The one note composer, and the reason it is a file rather than a block inside `LogSheet`.
 *
 * Founder decision, 2026-09-25: *"The Note experience should be consistent anywhere the user
 * creates/edits the note associated with a watch — initial log/rank, Another watch, Watch
 * History → edit watch."* The two rewatch surfaces had been built against a different object
 * (`watch_events.note`, owner-only by schema), so they drew the field without the claims that
 * make writing publishable. Extracting the composer is what stops that happening a third
 * time: there is now exactly one place the field and its two chips are written down.
 *
 * What it edits is always `user_media.note` — the title's one note, private by default,
 * published only by the explicit chip. `watch_events.note` is untouched and stays owner-only.
 */

/** The field itself. One name, whether or not it is shared — the chip says that. */
export function NoteInput({
  value,
  label,
  onChangeText,
  onBlur,
  editable = true,
  autoFocus = false,
}: {
  value: string;
  /** "Note". One field, one name; whether it is shared is the chip's job to say. */
  label: string;
  onChangeText: (next: string) => void;
  onBlur: () => void;
  /** False while the caller's save is in flight, so nothing typed then is dropped. */
  editable?: boolean;
  /** Focus as it mounts: a door that named writing ("Write a review") lands in the field. */
  autoFocus?: boolean;
}) {
  const theme = useTheme();
  const styles = useStyles();
  return (
    <TextInput
      accessibilityLabel={label}
      autoFocus={autoFocus}
      editable={editable}
      value={value}
      onChangeText={onChangeText}
      onBlur={onBlur}
      multiline
      maxLength={2000}
      placeholder="What did you think?"
      placeholderTextColor={theme.text.tertiary}
      style={styles.noteInput}
    />
  );
}

/**
 * The two claims about a piece of writing, and the line that says what they mean.
 *
 * Both sit with the field they describe rather than in a settings screen, because both are
 * decisions about this piece of writing and are only ever made while writing it.
 *
 * **Publishing is the positive state of "Share as a review", never the absence of a
 * negative.** The control once read "Only me" and was off by default, so the way to keep a
 * note to yourself was to notice a chip and tick it — and the way to publish was to do
 * nothing at all. Naming the act that has consequences is what makes the default safe to
 * leave alone, and it is why no caller may pre-set this to `public` for writing that
 * already exists.
 */
export function NoteClaims({
  visibility,
  spoilers,
  onVisibility,
  onSpoilers,
  caption,
}: {
  visibility: NoteVisibility;
  spoilers: boolean;
  onVisibility: (next: NoteVisibility) => void;
  onSpoilers: (next: boolean) => void;
  /**
   * The line under the chips, when the default would say the wrong thing. Watch History's
   * editor passes its own (2026-11-16): there, Share publishes a copy as the title's
   * review and the watch's own note stays private, which the default does not say.
   */
  caption?: string;
}) {
  const styles = useStyles();
  return (
    <>
      <View style={styles.noteClaims}>
        <ToggleChip
          verticalSlop={FIRST_CHIP_SLOP}
          icon={spoilers ? 'eye-off' : 'eye-off-outline'}
          label="Contains spoilers"
          on={spoilers}
          accessibilityLabel="This note contains spoilers"
          onToggle={() => onSpoilers(!spoilers)}
        />
        <ToggleChip
          verticalSlop={SECOND_CHIP_SLOP}
          icon={visibility === 'public' ? 'people' : 'people-outline'}
          label="Share as a review"
          on={visibility === 'public'}
          accessibilityLabel="Share this note as a public review"
          onToggle={() => onVisibility(visibility === 'public' ? 'private' : 'public')}
        />
      </View>
      <Text variant="caption" tone="tertiary" testID="note-claims-caption">
        {caption ?? noteClaimsCaption(visibility, spoilers)}
      </Text>
    </>
  );
}

/** What the caption under the claims says, when the caller does not say it. */
export function noteClaimsCaption(visibility: NoteVisibility, spoilers: boolean) {
  return visibility === 'private'
    ? 'Only you can read this.'
    : spoilers
      ? 'Shown with your rating, hidden from every other reader until they tap Show.'
      : 'Shown with your rating on your profile and in your friends’ feeds.';
}

/**
 * **Share as review, as its own row** (P17, owner review, new layout).
 *
 * The log page's rows read *Watched with · Watch date · Note · Share as review*, aligned:
 * the same icon column, label and value as `SheetRow divided`. Sharing is a separate,
 * explicit tap on this row (a checkbox, the same name and state as the chip it replaces),
 * never a side effect of writing; its value says *Private* or *Public* on screen before a
 * word is typed. The spoiler claim and the caption sit under it, always visible, so the
 * reader sees what sharing will show. `disabledReason` keeps it present but inert while
 * what is stored is still being read.
 */
export function NoteShareRow({
  visibility,
  spoilers,
  onVisibility,
  onSpoilers,
  caption,
  logOnly, onLogOnly, canLogOnly,
  preparingReview = false,
  disabledReason,
}: {
  visibility: NoteVisibility;
  spoilers: boolean;
  onVisibility: (next: NoteVisibility) => void;
  onSpoilers: (next: boolean) => void;
  caption?: string;
  logOnly?: boolean; onLogOnly?: () => void; canLogOnly?:boolean;
  preparingReview?: boolean;
  disabledReason?: string;
}) {
  const styles = useStyles();
  const theme = useTheme();
  const on = visibility === 'public';
  const disabled = Boolean(disabledReason);
  return (
    <View testID="note-share-row" style={{ gap: 8, paddingVertical: 8 }}>
      <View accessibilityRole="radiogroup" style={{ flexDirection:'row',gap:6,flexWrap:'wrap' }}>
        {(['log','public', 'private'] as const).map((value) => {
          if (value==='log' && (!onLogOnly || preparingReview)) return null;
          const active = value==='log' ? !!logOnly : !logOnly && visibility===value;
          const blocked=disabled || (value==='log' && !canLogOnly);
          return (
            <Pressable
              key={value}
              accessibilityRole="radio"
              accessibilityState={{ checked: active, disabled: blocked }}
              accessibilityHint={value==='public' ? 'Share as a public review' : value==='log' ? 'Log without writing. Clear the text first.' : 'Keep this note private'}
              disabled={blocked}
              onPress={() => value==='log'?onLogOnly?.():onVisibility(value)}
              style={{
                flexGrow:1,flexBasis:88, opacity:blocked?0.55:1,
                minHeight: 44,
                borderRadius: 10,
                alignItems: 'center',
                justifyContent: 'center',
                padding: 6,
                backgroundColor: active ? theme.semantic.action : theme.surface.base,
                borderWidth: 1,
                borderColor: theme.semantic.action,
              }}
            >
              <Text
                variant="callout"
                tone={active ? 'inverse' : 'action'}
                style={{ textAlign: 'center' }}
              >
                {value==='log'?'Binged':value === 'public' ? 'Review' : 'Private note'}
              </Text>
            </Pressable>
          );
        })}
      </View>
      {on || preparingReview ? (
        <View style={styles.shareRow}>
          <Text variant="callout" style={[styles.shareLabel,{textAlign:"right"}]}>
            Contains spoilers
          </Text>
          <Switch
            accessibilityLabel="This note contains spoilers"
            disabled={disabled}
            value={spoilers}
            trackColor={{ true: theme.semantic.action }}
            onValueChange={onSpoilers}
          />
        </View>
      ) : null}
      {caption || disabledReason ? (
        <Text variant="caption" tone="secondary" testID="note-claims-caption">
          {caption ?? disabledReason}
        </Text>
      ) : null}
    </View>
  );
}

/**
 * **Each claim answers 44pt, on one line or two, and nothing on screen moves** (A11Y-44,
 * design-system v3 A.2 #12).
 *
 * The chips are 32pt and sat in a row with no vertical padding, so RN clipped their slop
 * to the row and they answered 32. Both callers (LogSheet's note and Watch details) put
 * this row in a column with `space[2]` between the field, the row and the caption, and
 * that space was empty. The row now takes it as its own box: `space[2]` of padding above
 * and below, handed back by the same negative margin, so the chips are drawn exactly where
 * they were and the row's box reaches the field above and the caption below without
 * covering either. Requires a parent `gap` of at least `space[2]`, which both have.
 *
 * At 320 and 360pt the two chips do not fit on one line (about 334pt for 328) and wrap,
 * `space[2]` apart. Symmetric slop would cross in that gap, so it is split by place: the
 * first chip takes the row's top padding and half the gap below it, the second half the
 * gap above it and the row's bottom padding. That is 8 + 32 + 4 and 4 + 32 + 8, 44pt each,
 * on one line or two; wrapped, the two meet in the middle of the gap and never cross.
 */
const FIRST_CHIP_SLOP = { top: theme.space[2], bottom: theme.space[1] };
const SECOND_CHIP_SLOP = { top: theme.space[1], bottom: theme.space[2] };

const useStyles = createThemedStyles((theme) => ({
  // `SheetRow divided`, measure for measure, so the four log rows line up.
  shareRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.space[3],
    minHeight: 48,
    marginHorizontal: theme.layout.gutter,
  },
  shareLabel: { flex: 1 },
  shareValue: { flex: 1, textAlign: 'right' },
  shareClaims: {
    marginHorizontal: theme.layout.gutter,
    paddingTop: theme.space[1],
    paddingBottom: theme.space[3],
    gap: theme.space[2],
    borderBottomWidth: StyleSheet.hairlineWidth * 2,
    borderBottomColor: theme.border.hairline,
  },
  pressed: { opacity: 0.6 },
  noteClaims: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: theme.space[2],
    paddingVertical: theme.space[2],
    marginVertical: -theme.space[2],
  },
  noteInput: {
    minHeight: 88,
    borderRadius: theme.radius.control,
    borderWidth: StyleSheet.hairlineWidth * 2,
    borderColor: theme.border.strong,
    backgroundColor: theme.surface.raised,
    padding: theme.space[3],
    textAlignVertical: 'top',
    color: theme.text.primary,
    ...theme.typography.body,
  },
}));
