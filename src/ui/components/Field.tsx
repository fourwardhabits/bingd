import { Ionicons } from '@expo/vector-icons';
import { forwardRef, useId, useImperativeHandle, useRef, useState } from 'react';
import { Pressable, StyleSheet, TextInput, View, type TextInputProps } from 'react-native';

import { inputText, createThemedStyles, useTheme } from '../tokens';
import { useEnsureVisible } from './KeyboardScreen';
import { Text } from './Text';

export type FieldProps = Omit<TextInputProps, 'style' | 'placeholderTextColor'> & {
  label: string;
  /** Shown under the field. Announced to screen readers along with the label. */
  hint?: string;
  /**
   * Replaces the hint and is announced as an error. Colour is never the only
   * signal — the message itself carries the meaning (design-system.md §8).
   */
  error?: string;
};

export const Field = forwardRef<TextInput, FieldProps>(function Field(
  { label, hint, error, onFocus, ...rest },
  ref,
) {
  const theme = useTheme();
  const styles = useStyles();
  const id = useId();
  const description = error ?? hint;

  /**
   * **A password can be looked at** (founder, 2026-09-22).
   *
   * Hidden to start, and the eye only exists on a field that asked to be secure, so
   * every other field in the app is untouched. Toggling swaps `secureTextEntry` on the
   * same `TextInput`, so the value, the cursor and the keyboard all stay where they
   * were — this is not a second field swapped in. Nothing about signing in changes.
   */
  const secure = Boolean(rest.secureTextEntry);
  const [shown, setShown] = useState(false);

  /**
   * Kept locally as well as forwarded, so focusing this field can scroll it clear of
   * the keyboard whether or not the caller took a ref of its own.
   *
   * The founder's report was the bio in Edit Profile still being covered. Bottom padding
   * had made it *reachable* and nothing was making it *reached*: Android's own
   * scroll-to-focus is driven by the window resize that edge-to-edge does not perform.
   * Doing it from here rather than from each screen means every form in the app gets it,
   * including the ones nobody has device-tested yet.
   */
  const input = useRef<TextInput>(null);
  useImperativeHandle(ref, () => input.current as TextInput, []);

  // Null outside a `KeyboardScreen` — a field in a sheet, say, which rises with the
  // keyboard instead and has nothing to scroll.
  const ensureVisible = useEnsureVisible();

  // Typed off the prop rather than off an event type imported by name: React Native has
  // renamed the latter more than once and the former cannot drift from what it feeds.
  const handleFocus: NonNullable<TextInputProps['onFocus']> = (event) => {
    ensureVisible?.(input.current);
    onFocus?.(event);
  };

  return (
    <View style={styles.wrapper}>
      <Text variant="caption" tone="secondary" nativeID={`${id}-label`}>
        {label}
      </Text>
      <View style={styles.row}>
        <TextInput
          ref={input}
          // The error is spoken once, in the label; the hint only when there is no error,
          // which is also when the caption shows it (design-system v3 A.2 #26).
          accessibilityLabel={error ? `${label}. ${error}` : label}
          accessibilityLabelledBy={`${id}-label`}
          accessibilityHint={error ? undefined : hint}
          placeholderTextColor={theme.text.tertiary}
          onFocus={handleFocus}
          {...rest}
          // After `rest`, because both of these are this component's to decide: the eye
          // owns `secureTextEntry` once the caller has asked for one, and the field owns
          // its own padding.
          secureTextEntry={secure && !shown}
          style={[
            styles.input,
            rest.multiline && styles.inputMultiline,
            Boolean(error) && styles.inputError,
            secure && styles.inputSecure,
          ]}
        />
        {secure ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={
              shown ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`
            }
            accessibilityState={{ selected: shown }}
            hitSlop={theme.space[2]}
            style={styles.reveal}
            onPress={() => setShown((was) => !was)}
          >
            <Ionicons
              name={shown ? 'eye-off-outline' : 'eye-outline'}
              size={theme.layout.icon.md}
              color={theme.text.secondary}
            />
          </Pressable>
        ) : null}
      </View>
      {/* The hint caption is drawn, not spoken: the input says it as its hint.
          The error caption is hidden from VoiceOver only (`accessibilityElementsHidden` is
          iOS's), where the input's label already says it. TalkBack reads a populated
          EditText's text rather than its label (Codex P2 on #302), so on Android the error
          caption stays readable and is announced when it appears (`importantForAccessibility`
          and `accessibilityLiveRegion` are Android's). */}
      {description ? (
        <Text
          variant="caption"
          tone={error ? 'action' : 'tertiary'}
          importantForAccessibility={error ? 'yes' : 'no'}
          accessibilityLiveRegion={error ? 'polite' : undefined}
          accessibilityElementsHidden
        >
          {description}
        </Text>
      ) : null}
    </View>
  );
});

const useStyles = createThemedStyles((theme) => ({
  wrapper: { gap: theme.space[1] },
  row: { justifyContent: 'center' },
  // Room for the eye, so a long password never runs under it.
  inputSecure: { paddingRight: theme.layout.minTapTarget },
  reveal: {
    position: 'absolute',
    right: 0,
    width: theme.layout.minTapTarget,
    height: theme.layout.minTapTarget,
    alignItems: 'center',
    justifyContent: 'center',
  },
  input: {
    minHeight: theme.layout.buttonMinHeight,
    borderRadius: theme.radius.control,
    borderWidth: StyleSheet.hairlineWidth * 2,
    borderColor: theme.border.strong,
    backgroundColor: theme.surface.raised,
    paddingHorizontal: theme.space[3],
    color: theme.text.primary,
    // `inputText`, not `typography.body`: a line-height on a single-line iOS
    // TextInput sinks the text below the field's visual centre.
    ...inputText,
  },
  // Multiline opts back into vertical spacing: with `paddingVertical: 0` the
  // first line of the bio would touch the border.
  inputMultiline: { paddingVertical: theme.space[2], textAlignVertical: 'top' },
  inputError: { borderColor: theme.semantic.danger },
}));
