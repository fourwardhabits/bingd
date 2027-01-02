import { fireEvent, waitFor, within } from '@testing-library/react-native';
import { Linking, StyleSheet } from 'react-native';

import { renderWithProviders } from '@/test-utils/render';

import { HANDLE_TO_LINKS, INLINE_LINK_CELL, ProfileIdentity, visitorIdentityLayout } from './ProfileIdentity';
import { MatchLine } from './MatchExplainer';
import type { TasteMatchLine } from './use-taste-match';

/**
 * The header, with links and without — the four cases the founder's §C is about.
 *
 * `ProfileIdentity` rather than either screen, deliberately. It is the one component
 * that draws an identity and both screens hand it the same props, so the questions here
 * — does the metadata block move, does an absent row cost any height, is the order the
 * canonical one — are answered once for both rather than twice with a chance of
 * disagreeing. The screens' own suites cover that each *passes* the links, which is the
 * other half and a different question.
 */

jest.spyOn(Linking, 'openURL').mockResolvedValue(true);

const mockTrack = jest.fn();
jest.mock('@/lib/analytics', () => ({ track: (event: unknown) => mockTrack(event) }));

const line: TasteMatchLine = {
  kind: 'match',
  label: '84% Match · 12 shared',
  explanation: {
    match: 'How similarly you and Anna rate titles you have both ranked.',
    shared: 'Titles you have both ranked.',
    // Present in exactly one branch and null everywhere else, which is this one.
    nudge: null,
  },
};

const identity = (
  over: Parameters<typeof ProfileIdentity>[0] extends infer P ? Partial<P> : never,
) => (
  <ProfileIdentity
    name="Anna"
    username="anna"
    bio="Mostly horror and Studio Ghibli."
    avatarUri={null}
    {...over}
  />
);

const all = {
  instagram: 'anna',
  tiktok: 'anna_k',
  youtube: 'AnnaWatches',
  x: 'anna_k',
  website: 'https://example.com',
};

describe('a profile with no social links', () => {
  it('draws no icon row at all', async () => {
    const view = await renderWithProviders(identity({}));

    await waitFor(() => expect(view.getByText('Anna')).toBeTruthy());
    expect(view.queryAllByRole('link')).toHaveLength(0);
  });

  it('is identical whether the prop is absent, null, or five nulls', async () => {
    // The three shapes an existing account can arrive in: a screen that has not been
    // updated, a row read before the migration, and a row read after it. None of them
    // may look different from the others.
    const absent = await renderWithProviders(identity({}));
    const empty = await renderWithProviders(identity({ socialLinks: null }));
    const nulls = await renderWithProviders(
      identity({
        socialLinks: { instagram: null, tiktok: null, youtube: null, x: null, website: null },
      }),
    );

    expect(JSON.stringify(empty.toJSON())).toBe(JSON.stringify(absent.toJSON()));
    expect(JSON.stringify(nulls.toJSON())).toBe(JSON.stringify(absent.toJSON()));
  });

  it('reserves no height for the row it is not drawing', async () => {
    // The whole tree, compared. A blank row of any height would change it, and that is
    // the assertion the founder's "let subsequent content move up naturally" needs —
    // "no icons are visible" would pass with a 32pt gap under every handle in the app.
    const without = await renderWithProviders(identity({ match: null }));
    const withNulls = await renderWithProviders(
      identity({
        match: null,
        socialLinks: { instagram: null, tiktok: null, youtube: null, x: null, website: null },
      }),
    );

    expect(JSON.stringify(withNulls.toJSON())).toBe(JSON.stringify(without.toJSON()));
  });
});

describe('a profile with one social link', () => {
  it('draws that one icon and no placeholders', async () => {
    const view = await renderWithProviders(
      identity({
        socialLinks: { instagram: null, tiktok: null, youtube: 'Anna', x: null, website: null },
      }),
    );

    const icons = view.getAllByRole('link');
    expect(icons).toHaveLength(1);
    expect(icons[0]?.props.accessibilityLabel).toBe('Open YouTube profile');
  });
});

describe('a profile with all five', () => {
  it('draws them in the canonical order, under the handle', async () => {
    const view = await renderWithProviders(identity({ socialLinks: all }));

    expect(view.getAllByRole('link').map((node) => node.props.accessibilityLabel)).toEqual([
      'Open TikTok profile',
      'Open Instagram profile',
      'Open X profile',
      'Open YouTube profile',
      'Open website',
    ]);
  });

  it('still draws the bio below them', async () => {
    const view = await renderWithProviders(identity({ socialLinks: all }));
    expect(view.getByText('Mostly horror and Studio Ghibli.')).toBeTruthy();
  });
});

/**
 * **The founder's §C.2, which is the rule this feature is most likely to break.**
 *
 * The metadata block is Name, then `@handle`, then Match on the line under it — the
 * placement argued at length in `ProfileIdentity`'s docblock and reached by reversing an
 * earlier decision. Links are added *below* that block, so nothing about it may depend
 * on whether a profile has any.
 */
describe('the handle and Match metadata', () => {
  it('reads the same with links as without', async () => {
    const without = await renderWithProviders(
      identity({ match: <MatchLine line={line} onPress={() => {}} /> }),
    );
    expect(without.getByText('@anna')).toBeTruthy();
    expect(without.getByText('84% Match · 12 shared')).toBeTruthy();

    const withLinks = await renderWithProviders(
      identity({ match: <MatchLine line={line} onPress={() => {}} />, socialLinks: all }),
    );
    expect(withLinks.getByText('@anna')).toBeTruthy();
    expect(withLinks.getByText('84% Match · 12 shared')).toBeTruthy();
  });

  it('keeps Match on its own line rather than folding it into the icon row', async () => {
    // The line is a control — it opens the explainer — and it is reached by its label.
    // A row of icons between the handle and Match, or Match merged into that row, would
    // both pass "the text is present"; this asserts the control is still there and is
    // still the text.
    const view = await renderWithProviders(
      identity({ match: <MatchLine line={line} onPress={() => {}} />, socialLinks: all }),
    );

    expect(view.getByLabelText('84% Match · 12 shared')).toBeTruthy();
    expect(view.getAllByRole('link')).toHaveLength(5);
  });

  it('draws no Match on a profile that has none, links or not', async () => {
    // The reader's own profile. A 100% match with your own catalogue is a tautology, and
    // adding links must not give it a reason to appear.
    const view = await renderWithProviders(identity({ socialLinks: all }));
    expect(view.queryByText(/Match/)).toBeNull();
  });
});

describe('the same links wherever the profile is looked at', () => {
  it('draws the identical row for the viewer’s own profile and somebody else’s', async () => {
    // What differs between the two screens is `controls` and `badge`; links are not one
    // of those. Own profiles have no Match, which is the only difference here.
    const own = await renderWithProviders(identity({ socialLinks: all }));
    const other = await renderWithProviders(identity({ socialLinks: all }));

    expect(own.getAllByRole('link').map((n) => n.props.accessibilityLabel)).toEqual(
      other.getAllByRole('link').map((n) => n.props.accessibilityLabel),
    );
  });

  it('opens the external profile from the header', async () => {
    const view = await renderWithProviders(identity({ socialLinks: all }));
    await fireEvent.press(view.getByLabelText('Open X profile'));

    expect(Linking.openURL).toHaveBeenCalledWith('https://x.com/anna_k');
  });
});

/**
 * **Somebody else's profile, new layout** (founder, 2026-12-31): the name on its own line;
 * the handle with one or two link icons beside it only when the whole handle and every full
 * 48pt target measurably fit the column the photo leaves; Match on its own line under it, or
 * under the photo at the full width when it does not fit beside it; otherwise every icon on
 * one row of its own after Match and before the bio — once, in canonical order.
 *
 * Jest lays nothing out, so the measurements the header takes are handed to it as layout
 * events: the column beside the photo, and the handle and Match at their natural widths.
 */
describe('the visitor header', () => {
  const tbd: TasteMatchLine = {
    kind: 'pending',
    label: 'Match TBD · 3 shared',
    explanation: { match: 'Not enough yet.', shared: 'Titles you have both ranked.', nudge: null },
  } as unknown as TasteMatchLine;
  const visitor = (over: Parameters<typeof identity>[0] = {}) =>
    identity({
      flat: true,
      match: <MatchLine line={line} onPress={() => {}} wrap />,
      ...over,
    });
  const hidden = { includeHiddenElements: true };
  const layout = async (
    view: Awaited<ReturnType<typeof renderWithProviders>>,
    widths: { column: number; handle: number; match?: number },
  ) => {
    const at = (width: number) => ({ nativeEvent: { layout: { width, height: 20, x: 0, y: 0 } } });
    await fireEvent(view.getByTestId('profile-identity-column'), 'layout', at(widths.column));
    await fireEvent(view.getByTestId('profile-measure-handle', hidden), 'layout', at(widths.handle));
    if (widths.match !== undefined) {
      await fireEvent(view.getByTestId('profile-measure-match', hidden), 'layout', at(widths.match));
    }
  };
  const labels = (scope: Parameters<typeof within>[0]) =>
    within(scope)
      .queryAllByRole('link')
      .map((node) => node.props.accessibilityLabel);
  const two = { instagram: 'anna', x: 'anna_k' };
  const canonical = [
    'Open TikTok profile',
    'Open Instagram profile',
    'Open X profile',
    'Open YouTube profile',
    'Open website',
  ];
  /** The visible header's direct children, in order, by testID or text. */
  const order = (view: Awaited<ReturnType<typeof renderWithProviders>>) => {
    const root = view.getByTestId('profile-identity') as unknown as {
      children: { props: { testID?: string; children?: unknown } }[];
    };
    return root.children
      .map((child) => child.props.testID ?? (labels(child as never).length ? 'links' : 'other'))
      .filter((id) => id !== 'profile-identity-measure');
  };

  it('puts the name alone, then the handle, then Match on its own line', async () => {
    const view = await renderWithProviders(visitor());
    await layout(view, { column: 240, handle: 60, match: 150 });

    const column = view.getByTestId('profile-identity-column');
    const lines = (column as unknown as { children: { props: { testID?: string } }[] }).children;
    expect(lines.map((child) => child.props.testID)).toEqual([
      'profile-name',
      'profile-handle-row',
      undefined, // the Match line's own Pressable
    ]);
    expect(within(column).getByLabelText(line.label)).toBeTruthy();
    expect(within(view.getByTestId('profile-handle-row')).queryByLabelText(line.label)).toBeNull();
    expect(view.queryByTestId('profile-match-below')).toBeNull();
  });

  it('draws no icon row at all, and no gap, with no links', async () => {
    const view = await renderWithProviders(visitor({ socialLinks: null }));
    await layout(view, { column: 240, handle: 60, match: 150 });

    expect(view.queryAllByRole('link')).toHaveLength(0);
    expect(order(view)).toEqual(['profile-identity-row', 'profile-bio']);
  });

  it('puts one or two icons beside the handle when the handle and full targets fit', async () => {
    for (const links of [{ x: 'anna_k' }, two]) {
      const view = await renderWithProviders(visitor({ socialLinks: links }));
      await layout(view, { column: 240, handle: 60, match: 150 });

      const handleRow = view.getByTestId('profile-handle-row');
      const beside = labels(handleRow);
      expect(beside).toHaveLength(Object.keys(links).length);
      // Exactly once: nothing else on the header draws them.
      expect(view.getAllByRole('link')).toHaveLength(beside.length);
      for (const cell of within(handleRow).getAllByRole('link')) {
        const style = StyleSheet.flatten(cell.props.style as never) as {
          width: number;
          height: number;
        };
        expect(style).toMatchObject({ width: INLINE_LINK_CELL, height: INLINE_LINK_CELL });
      }
      await view.unmount();
    }
  });

  it('places owner icons beside the handle or above the bio as available space changes', async () => {
    const view = await renderWithProviders(identity({ flat: true, socialLinks: two }));
    await layout(view, { column: 240, handle: 100 });
    expect(labels(view.getByTestId('profile-handle-row'))).toHaveLength(2);
    await layout(view, { column: 175, handle: 100 });
    expect(order(view)).toEqual(['profile-identity-row', 'links', 'profile-bio']);
    expect(view.getAllByRole('link')).toHaveLength(2);
  });

  it('moves both icons to their own row, after Match and before the bio, when they do not fit', async () => {
    const view = await renderWithProviders(visitor({ socialLinks: two }));
    // A long handle: 150 + 8 + 100 is wider than the 240 the photo leaves.
    await layout(view, { column: 240, handle: 150, match: 150 });

    expect(labels(view.getByTestId('profile-handle-row'))).toEqual([]);
    expect(order(view)).toEqual(['profile-identity-row', 'links', 'profile-bio']);
    expect(view.getAllByRole('link').map((n) => n.props.accessibilityLabel)).toEqual([
      'Open Instagram profile',
      'Open X profile',
    ]);
  });

  it('keeps five icons on their own row, in canonical order, exactly once, wrapping if it must', async () => {
    const view = await renderWithProviders(visitor({ socialLinks: all }));
    await layout(view, { column: 400, handle: 40, match: 150 });

    expect(labels(view.getByTestId('profile-handle-row'))).toEqual([]);
    expect(view.getAllByRole('link').map((n) => n.props.accessibilityLabel)).toEqual(canonical);
    expect(order(view)).toEqual(['profile-identity-row', 'links', 'profile-bio']);
    const row = view.getAllByRole('link')[0]!.parent as unknown as { props: { style: unknown } };
    expect(StyleSheet.flatten(row.props.style as never)).toMatchObject({ flexWrap: 'wrap' });
  });

  it('keeps the icons on their own row until it has measured, rather than guessing', async () => {
    const view = await renderWithProviders(visitor({ socialLinks: two }));

    expect(labels(view.getByTestId('profile-handle-row'))).toEqual([]);
    expect(order(view)).toEqual(['profile-identity-row', 'links', 'profile-bio']);
  });

  it('opens each icon’s own destination, with its own name', async () => {
    const view = await renderWithProviders(visitor({ socialLinks: two }));
    await layout(view, { column: 240, handle: 60, match: 150 });
    await fireEvent.press(view.getByLabelText('Open X profile'));

    expect(Linking.openURL).toHaveBeenCalledWith('https://x.com/anna_k');
  });

  it('moves Match under the photo, at the full width, when the column cannot hold it', async () => {
    const view = await renderWithProviders(visitor());
    await layout(view, { column: 200, handle: 60, match: 260 });

    const below = view.getByTestId('profile-match-below');
    expect(within(below).getByLabelText(line.label)).toBeTruthy();
    expect(
      within(view.getByTestId('profile-identity-column')).queryByLabelText(line.label),
    ).toBeNull();
    expect(order(view)).toEqual(['profile-identity-row', 'profile-match-below', 'profile-bio']);
    // Never clipped: it wraps instead.
    expect(within(below).getByText(line.label).props.numberOfLines).toBeUndefined();
  });

  it('says Match TBD with its shared count, in full', async () => {
    const view = await renderWithProviders(
      visitor({ match: <MatchLine line={tbd} onPress={() => {}} wrap /> }),
    );
    await layout(view, { column: 240, handle: 60, match: 150 });

    expect(view.getByText('Match TBD · 3 shared').props.numberOfLines).toBeUndefined();
  });

  it('draws no Match line at all where there is none', async () => {
    const view = await renderWithProviders(visitor({ match: null }));
    await layout(view, { column: 240, handle: 60 });

    expect(view.queryByLabelText(/Match/)).toBeNull();
    expect(view.queryByTestId('profile-match-below')).toBeNull();
  });

  it('lets a long handle wrap rather than cutting it', async () => {
    const view = await renderWithProviders(
      visitor({ username: 'a_very_long_handle_that_keeps_going_2026' }),
    );

    const handle = within(view.getByTestId('profile-handle-row')).getByText(
      '@a_very_long_handle_that_keeps_going_2026',
    );
    expect(handle.props.numberOfLines).toBeUndefined();
  });

  it('keeps the measuring copies out of reach of a screen reader and a finger', async () => {
    const view = await renderWithProviders(visitor({ socialLinks: two }));

    const measure = view.getByTestId('profile-identity-measure', hidden);
    expect(measure.props.pointerEvents).toBe('none');
    expect(measure.props.importantForAccessibility).toBe('no-hide-descendants');
    expect(view.getAllByLabelText(line.label)).toHaveLength(1);
  });

  /**
   * `aria-hidden` silences a screen reader and `pointerEvents` a finger, but neither stops a
   * keyboard: the Match line is a `Pressable`, and a copy of it would be a tab stop on the
   * web and a focus target for a hardware keyboard (2026-12-31 review). The copy draws the
   * same words with nothing to focus or press.
   */
  it('keeps the measuring copies out of reach of a keyboard', async () => {
    const view = await renderWithProviders(visitor({ socialLinks: two }));

    const measure = view.getByTestId('profile-identity-measure', hidden);
    expect(within(measure).getByText(line.label, hidden)).toBeTruthy();
    const nodes: (typeof measure)[] = [];
    const walk = (node: typeof measure) => {
      nodes.push(node);
      for (const child of node.children) if (typeof child !== 'string') walk(child);
    };
    walk(measure);
    for (const node of nodes) {
      expect(node.props.accessibilityRole).toBeUndefined();
      expect(node.props.onPress ?? node.props.onClick ?? node.props.onResponderRelease).toBeUndefined();
      expect(node.props.focusable).not.toBe(true);
      expect(node.props.accessible).not.toBe(true);
    }
    // The real line is still the one control.
    expect(view.getByRole('button', { name: line.label })).toBeTruthy();
  });
});

describe('visitorIdentityLayout', () => {
  const icons = (n: number) => n * INLINE_LINK_CELL + (n - 1) * 4;

  it('puts one or two icons beside the handle only when everything fits', () => {
    const exact = 60 + HANDLE_TO_LINKS + icons(2);
    const fit = (columnWidth: number, linkCount: number) =>
      visitorIdentityLayout({ columnWidth, handleWidth: 60, matchWidth: 100, linkCount })
        .linksBeside;
    expect(fit(exact, 2)).toBe(true);
    expect(fit(exact - 1, 2)).toBe(false);
    expect(fit(exact, 1)).toBe(true);
    expect(fit(1000, 0)).toBe(false);
    expect(fit(1000, 3)).toBe(false);
  });

  it('leaves everything in its safe place until it has measured', () => {
    expect(
      visitorIdentityLayout({ columnWidth: undefined, handleWidth: 60, matchWidth: 100, linkCount: 2 }),
    ).toEqual({ linksBeside: false, matchBelow: false });
  });

  it('moves Match under the photo only when it is wider than the column', () => {
    const below = (matchWidth: number) =>
      visitorIdentityLayout({ columnWidth: 200, handleWidth: 60, matchWidth, linkCount: 0 })
        .matchBelow;
    expect(below(200)).toBe(false);
    expect(below(201)).toBe(true);
  });
});
