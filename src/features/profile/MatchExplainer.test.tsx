import { fireEvent, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { renderWithProviders } from '@/test-utils/render';
import { theme } from '@/ui/tokens';

import { MatchExplainer, MatchLine } from './MatchExplainer';
import type { TasteMatchLine } from './use-taste-match';

const line = {
  kind: 'match',
  label: '89% Match · 42 shared',
  explanation: {
    match: 'How similarly you and Ravi rate titles you have both ranked.',
    shared: 'Titles you have both ranked.',
    nudge: null,
  },
} satisfies TasteMatchLine;

type HostNode = { props: Record<string, unknown>; parent: HostNode | null };

/**
 * **The words sit in the sheet gutter** (2026-09-14, the same omission the founder found on
 * the genres sheet). `Sheet` pads nothing horizontally, so the body has to.
 */
it('puts the explanation inside the sheet gutter, under the handle', async () => {
  await renderWithProviders(<MatchExplainer visible onClose={() => {}} line={line} />);

  let at = screen.getByText(line.explanation.match) as unknown as HostNode | null;
  let body: Record<string, unknown> | undefined;
  for (; at; at = at.parent) {
    const style = StyleSheet.flatten(at.props?.style as never) as Record<string, unknown>;
    if (style?.paddingHorizontal !== undefined) {
      body = style;
      break;
    }
  }
  expect(body).toMatchObject({
    paddingHorizontal: theme.layout.gutter,
    paddingTop: theme.space[2],
  });
});

/**
 * **The line itself** (2026-12-31): the whole label, the explanation one tap away, Maroon
 * for a score and grey for TBD — and wrapping only where a caller asks, which the visitor
 * header does so `· 42 shared` is never clipped at large text.
 */
describe('the Match line', () => {
  const tbd = {
    ...line,
    kind: 'pending',
    label: 'Match TBD · 3 shared',
  } as unknown as TasteMatchLine;

  it('says the whole label on one line by default, in Maroon, and opens the explanation', async () => {
    const onPress = jest.fn();
    await renderWithProviders(<MatchLine line={line} onPress={onPress} />);

    const text = screen.getByText('89% Match · 42 shared');
    expect(text.props.numberOfLines).toBe(1);
    expect(StyleSheet.flatten(text.props.style).color).toBe(theme.semantic.action);
    await fireEvent.press(screen.getByLabelText('89% Match · 42 shared'));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('wraps instead of clipping when asked to', async () => {
    await renderWithProviders(<MatchLine line={line} onPress={() => {}} wrap />);

    expect(screen.getByText('89% Match · 42 shared').props.numberOfLines).toBeUndefined();
  });

  it('says TBD with its shared count in the quieter tone', async () => {
    await renderWithProviders(<MatchLine line={tbd} onPress={() => {}} wrap />);

    const text = screen.getByText('Match TBD · 3 shared');
    expect(StyleSheet.flatten(text.props.style).color).toBe(theme.text.tertiary);
  });
});
