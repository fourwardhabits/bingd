import { render } from '@testing-library/react-native';
import { StyleSheet, type TextStyle } from 'react-native';

import { theme } from '../tokens';
import { SectionHeader } from './SectionHeader';

const printed = (text: ReturnType<typeof render> extends Promise<infer V> ? V : never, label: string) =>
  StyleSheet.flatten(text.getByText(label).props.style) as TextStyle;

/**
 * **Reading the string is not enough here, which is how this shipped wrong.**
 *
 * `bingd AWARDS` is the founder's deliberate spelling, and a test reading the text node
 * finds exactly that. The `sectionHeader` token uppercases as a style, so what a reader saw
 * was `BINGD AWARDS`, on every platform, with every test passing. These read the style.
 */
describe('SectionHeader casing', () => {
  it('prints an exact-case title as given, with the token’s uppercasing undone', async () => {
    const view = await render(<SectionHeader title="bingd AWARDS" exactCase />);

    expect(printed(view, 'bingd AWARDS').textTransform).toBe('none');
  });

  it('leaves every other heading uppercase', async () => {
    const view = await render(<SectionHeader title="Top ranked" />);

    expect(printed(view, 'TOP RANKED').textTransform).toBe('uppercase');
  });

  it('gives a screen reader the readable spelling either way', async () => {
    const view = await render(<SectionHeader title="Top ranked" />);

    expect(view.getByLabelText('Top ranked')).toBeTruthy();
  });
});

/**
 * **Two roles** (heading system, 2026-11-22). `large` is a section heading — the Feed, both
 * profiles, the title page — and `standard`, the default, a group label inside a sheet, a
 * settings screen or a dense list. The default is the one that must not move: every
 * group label in the app is drawn by it.
 */
describe('SectionHeader roles', () => {
  it('keeps the group label at 12pt, unchanged', async () => {
    const view = await render(<SectionHeader title="Account" />);
    const style = printed(view, 'ACCOUNT');

    expect(style.fontSize).toBe(12);
    expect(style.lineHeight).toBe(16);
    expect(style.letterSpacing).toBe(0.6);
    expect(style.color).toBe(theme.semantic.action);
  });

  it('draws the section heading in Inter Semibold 13, Maroon, uppercase, 0.5 tracking', async () => {
    const view = await render(<SectionHeader title="Trending now" size="large" />);
    const style = printed(view, 'TRENDING NOW');

    expect(style.fontFamily).toBe(theme.typography.sectionHeading.fontFamily);
    expect(style.fontFamily).toBe(theme.typography.groupLabel.fontFamily);
    expect(style.fontSize).toBe(13);
    expect(style.lineHeight).toBe(18);
    expect(style.letterSpacing).toBe(0.5);
    expect(style.textTransform).toBe('uppercase');
    expect(style.color).toBe(theme.semantic.action);
  });

  it('is one step above the group label and well under the 15pt it replaced', () => {
    const { sectionHeading, groupLabel } = theme.typography;
    expect(sectionHeading.fontSize).toBeGreaterThan(groupLabel.fontSize);
    expect(sectionHeading.fontSize).toBeLessThan(15);
    // Quieter capitals: less tracking per point than either of the treatments before it.
    expect(sectionHeading.letterSpacing / sectionHeading.fontSize).toBeLessThan(0.7 / 15);
  });

  it('keeps bingd lower-case as a section heading', async () => {
    const view = await render(<SectionHeader title="bingd AWARDS" exactCase size="large" />);
    const style = printed(view, 'bingd AWARDS');

    expect(style.fontSize).toBe(13);
    expect(style.textTransform).toBe('none');
  });
});

/**
 * **`tight`** (final title refinement, 2026-11-06): the heading's own line rather than a
 * 44pt row, with the action's target kept by its slop — 20pt up into the section's seam
 * and 8pt down into the body's padding, never over a rail (independent reviews 1 and 2) —
 * and the row raised above the body drawn after it. Every other header keeps its 44pt row.
 */
describe('SectionHeader tight', () => {
  it('keeps a 44pt row by default', async () => {
    const view = await render(<SectionHeader title="Cast" actionLabel="See all" onPressAction={jest.fn()} />);

    expect(StyleSheet.flatten(view.getByLabelText('Cast').props.style).minHeight).toBe(
      theme.layout.minTapTarget,
    );
  });

  it('draws one line, raised over what follows, with a 46pt slop on the action', async () => {
    const onPress = jest.fn();
    const view = await render(
      <SectionHeader title="Cast" actionLabel="See all" onPressAction={onPress} tight />,
    );

    const row = StyleSheet.flatten(view.getByLabelText('Cast').props.style);
    expect(row.minHeight).toBe(0);
    expect(row.zIndex).toBe(1);
    const action = view.getByRole('button');
    // A footnote line (18pt) plus 20pt above and 8pt below.
    expect(action.props.hitSlop).toMatchObject({ top: 20, bottom: 8 });
    expect(18 + action.props.hitSlop.top + action.props.hitSlop.bottom).toBeGreaterThanOrEqual(
      theme.layout.minTapTarget,
    );
  });
});

/** `theme.layout.section` on the header (FU1113-B). */
describe('SectionHeader spacing', () => {
  const rowStyle = async (spacing?: React.ComponentProps<typeof SectionHeader>['spacing']) => {
    const view = await render(<SectionHeader title="Genre" spacing={spacing} />);
    return StyleSheet.flatten(view.getByLabelText('Genre').props.style);
  };

  it('adds nothing by default, so every existing header is unchanged', async () => {
    const style = await rowStyle();
    expect(style.marginTop).toBeUndefined();
    expect(style.marginBottom).toBeUndefined();
  });

  it('true: section.above over it, section.headingToControls under it', async () => {
    expect(await rowStyle(true)).toMatchObject({
      marginTop: theme.layout.section.above,
      marginBottom: theme.layout.section.headingToControls,
    });
  });

  it('picks named steps', async () => {
    expect(await rowStyle({ above: 'between', below: 'controlsToContent' })).toMatchObject({
      marginTop: theme.layout.section.between,
      marginBottom: theme.layout.section.controlsToContent,
    });
  });
});

/**
 * **A ceiling, only when asked** (header consistency, 2026-11-22). The Feed tab's headings
 * stop growing at the display ceiling; every other heading scales without one, as before.
 * `fit` is gone: it shrank a heading by however much it needed, which drew three headings
 * in one slot at three sizes.
 */
describe('SectionHeader text-size ceiling', () => {
  it('scales without a ceiling, and is never shrunk to fit, by default', async () => {
    const view = await render(<SectionHeader title="Top ranked" size="large" />);
    const text = view.getByText('TOP RANKED');

    expect(text.props.maxFontSizeMultiplier).toBeUndefined();
    expect(text.props.adjustsFontSizeToFit).toBeUndefined();
    expect(text.props.numberOfLines).toBeUndefined();
  });

  it('stops at the ceiling it is given, and still wraps rather than shrinking', async () => {
    const view = await render(
      <SectionHeader title="Discover people" size="large" maxScale={1.3} />,
    );
    const text = view.getByText('DISCOVER PEOPLE');

    expect(text.props.maxFontSizeMultiplier).toBe(1.3);
    expect(text.props.adjustsFontSizeToFit).toBeUndefined();
    expect(text.props.numberOfLines).toBeUndefined();
    expect(printed(view, 'DISCOVER PEOPLE').fontSize).toBe(13);
  });
});

/**
 * **An editorial heading keeps its distance from its action** (U4 review, new layout). At
 * 320 with 1.6x text "Recent activity" ended 1.6pt from "See all". With no rule drawn, the
 * action keeps 12pt from the heading, so the heading wraps first; a rule brings its own 12pt.
 * The minimal layout's headings are unchanged.
 */
const HONEY_LAYOUT = process.env.EXPO_PUBLIC_BINGD_HONEY === '1';
describe('SectionHeader editorial action', () => {
  const actionStyle = (view: Awaited<ReturnType<typeof render>>) =>
    StyleSheet.flatten(view.getByRole('button').props.style) as { marginLeft?: number };

  it('keeps 12pt between an editorial heading and its action when no rule is drawn', async () => {
    const view = await render(
      <SectionHeader
        title="Recent activity"
        editorial
        actionLabel="See all"
        onPressAction={jest.fn()}
      />,
    );
    expect(actionStyle(view).marginLeft).toBe(HONEY_LAYOUT ? theme.space[3] : undefined);
  });

  it('leaves the gap to the rule, and the minimal headings, as they were', async () => {
    const ruled = await render(
      <SectionHeader
        title="Recent activity"
        editorial
        rule
        actionLabel="See all"
        onPressAction={jest.fn()}
      />,
    );
    expect(actionStyle(ruled).marginLeft).toBeUndefined();
    const plain = await render(
      <SectionHeader
        title="Top ranked"
        size="large"
        actionLabel="See all"
        onPressAction={jest.fn()}
      />,
    );
    expect(actionStyle(plain).marginLeft).toBeUndefined();
  });
});
