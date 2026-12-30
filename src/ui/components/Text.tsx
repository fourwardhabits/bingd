import { Text as RNText, type TextProps as RNTextProps, type TextStyle } from 'react-native';

import { editorialInk } from './editorial-ink';
import { HONEY } from '../tokens/wine';
import { useTheme } from '../tokens';
import type { TypographyToken } from '../tokens';

type Tone = 'primary' | 'secondary' | 'tertiary' | 'inverse' | 'onFill' | 'action';

export type TextProps = RNTextProps & {
  variant?: TypographyToken;
  tone?: Tone;
  /** Identifies the page or work in ink, or introduces a section in maroon.
   * Independent of type size, so smaller screens keep the same hierarchy. */
  heading?: 'page' | 'media' | 'section';
};

/**
 * The only text primitive. Screens do not use react-native's Text directly,
 * because that is how a font family or a non-token colour slips in.
 *
 * Dynamic Type scaling is inherited from the token: display sizes cap at 130%,
 * everything else scales without a ceiling (design-system.md §4).
 */
export function Text({
  variant = 'body',
  tone = 'primary',
  heading,
  style,
  ...rest
}: TextProps) {
  const theme = useTheme();
  const toneColor =
    tone === 'action' ? theme.semantic.action : theme.text[tone as keyof typeof theme.text];

  const emphasis =
    !HONEY || !heading
      ? undefined
      : heading === 'section'
        ? theme.scheme === 'light'
          ? editorialInk
          : { color: theme.text.primary }
        : { color: theme.text.primary, fontFamily: 'PlayfairDisplay_700Bold' };

  const {
    maxFontSizeMultiplier,
    ...typeStyle
  }: TextStyle & {
    maxFontSizeMultiplier?: number;
  } = theme.typography[variant];

  return (
    <RNText
      maxFontSizeMultiplier={maxFontSizeMultiplier}
      style={[typeStyle, { color: toneColor }, style, emphasis]}
      {...rest}
    />
  );
}

/** Keep each decimal in the same font and line box as the digits. */
export function displayScore(value: string) {
  return value;
}
