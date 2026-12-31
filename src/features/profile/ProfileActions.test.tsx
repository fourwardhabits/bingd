import { render } from '@testing-library/react-native';
import { StyleSheet, useWindowDimensions } from 'react-native';

import { fontFile } from '@/test-utils/font-files';
import { Button } from '@/ui/components';
import { theme } from '@/ui/tokens';

import { ProfileActions, VISITOR_PAIR_EM, visitorPairFitsRow } from './ProfileActions';

// The visitor pair decides row or stack from the window; everything else ignores it.
jest.mock('react-native/Libraries/Utilities/useWindowDimensions');
const windowOf = (width: number, fontScale: number) =>
  (useWindowDimensions as unknown as jest.Mock).mockReturnValue({
    width,
    height: 844,
    scale: 3,
    fontScale,
  });
beforeEach(() => windowOf(390, 1));

/**
 * The profile's header row: `[ Share Profile ] [ Invite friends ]`.
 *
 * **Two defects paid for this file, and they still apply to the row's new contents.**
 *
 * The first was a label on two lines, photographed on a physical iPhone. The row is two
 * equal halves inside the page gutter; at 375pt each half is 167pt, and a label at `md`
 * — 17pt semibold plus `space[5]` of padding either side — needs about 162. It fitted by
 * five points on the founder's device and did not fit at all on the narrower widths this
 * app supports, or at any Dynamic Type size above default, so the button wrapped and
 * grew to 68pt beside a 48pt neighbour. `Button`'s `fit` caps the line, shrinks rather
 * than clips, and trims the side padding so the shrink almost never engages.
 *
 * The second was drift. Each profile screen drew this pair itself, so the same object
 * was filled Maroon on the owner's profile and outlined grey on everybody else's — one
 * tap apart. The row is a component now and neither screen has an opinion about it.
 *
 * **What changed on 2026-09-06.** The trailing half was `bingd. Awards`, which now has a
 * section of its own on the profile with its own See all into the same sheet — so the
 * button was a duplicate affordance holding the more valuable of the two slots. Invite
 * friends came up out of the full-width row beneath it and took the place.
 *
 * The trailing half is a slot rather than a fixed button, because it is the one thing in
 * this row that depends on who is looking: Invite friends on your own profile, nothing
 * at all on somebody else's. A stub stands in for it here — `InviteFriendsButton` mints
 * a real invite link when pressed and has tests of its own — so that these assertions
 * are about the row.
 */

const invite = <Button label="Invite friends" fit onPress={() => {}} />;

const open = () => render(<ProfileActions onShare={() => {}} trailing={invite} />);
const openAlone = () => render(<ProfileActions onShare={() => {}} />);

type View = Awaited<ReturnType<typeof open>>;

const trailing = (view: View) => view.getByRole('button', { name: 'Invite friends' });
const share = (view: View) => view.getByRole('button', { name: 'Share Profile' });

/** The label node inside a button, which is where the line rules live. */
const labelOf = (view: View, label: string) => view.getByText(label);

describe('the row survives a narrow phone', () => {
  it('will not wrap either label to a second line', async () => {
    const view = await open();

    // The founder's screenshot, as a rule. One line, always.
    expect(labelOf(view, 'Share Profile').props.numberOfLines).toBe(1);
    expect(labelOf(view, 'Invite friends').props.numberOfLines).toBe(1);
  });

  it('shrinks rather than clipping when the column is too narrow', async () => {
    const view = await open();
    const label = labelOf(view, 'Share Profile');

    // `numberOfLines` alone truncates, which trades a two-line button for "Share Prof…".
    // Neither is acceptable, so the type scales instead.
    expect(label.props.adjustsFontSizeToFit).toBe(true);
    expect(label.props.minimumFontScale).toBe(0.85);
  });

  it('keeps the shrink from engaging at ordinary widths, by giving the label room', async () => {
    const view = await open();
    const style = StyleSheet.flatten(share(view).props.style);

    // 24pt of side padding rather than 40 is what makes the label fit at its natural
    // size down to about 330pt. A floor of 0.85 that had to work at every width would
    // be a visibly smaller button.
    expect(style.paddingHorizontal).toBe(theme.space[3]);
    expect(style.paddingHorizontal).toBeLessThan(theme.space[5]);
  });

  it('does not scale so far that the pair stops matching', async () => {
    const view = await open();

    // Below 85% one label reads visibly smaller than the other beside it, which is the
    // defect this is fixing rather than a smaller version of it. A label that cannot fit
    // at 85% is too long for this slot, and that is a copy decision.
    expect(labelOf(view, 'Share Profile').props.minimumFontScale).toBeGreaterThanOrEqual(0.85);
  });
});

describe('one treatment for one object', () => {
  it('outlines Share and lets the trailing act take the fill', async () => {
    const view = await open();

    // One filled control per row. The fill is the only thing on a profile competing with
    // the poster wall below it, so it is spent on the growth act — Share Profile is what
    // you do with people who are already here, Invite friends is how anybody new
    // arrives.
    expect(StyleSheet.flatten(share(view).props.style).backgroundColor).toBe(
      theme.surface.raised,
    );
    expect(StyleSheet.flatten(trailing(view).props.style).backgroundColor).toBe(
      theme.semantic.action,
    );
  });

  it('keeps the two the same height', async () => {
    const view = await open();

    // A wrapped label is what made them different heights. This is the assertion that
    // would have caught the founder's screenshot.
    const a = StyleSheet.flatten(share(view).props.style);
    const b = StyleSheet.flatten(trailing(view).props.style);
    expect(a.minHeight).toBe(b.minHeight);
    expect(a.minHeight).toBe(theme.layout.buttonMinHeight);
  });

  it('orders Share first and the trailing act second', async () => {
    const view = await open();

    // Share Profile is what a profile is *for* — the thing you hand somebody so they can
    // follow you. Both screens read the same way because both render this component.
    // `Button` takes its accessible name from the label it renders, so the order is
    // read off the rendered text rather than off a prop nothing sets.
    const labels = view
      .getAllByText(/^(Share Profile|Invite friends)$/)
      .map((node) => node.props.children);
    expect(labels).toEqual(['Share Profile', 'Invite friends']);
  });

  it('gives the two equal halves of the row', async () => {
    const view = await open();

    for (const button of [share(view), trailing(view)]) {
      expect(StyleSheet.flatten(button.parent?.props?.style).flex).toBe(1);
    }
  });
});

describe('somebody else’s profile, where there is nothing to invite them to', () => {
  it('draws Share alone rather than half a row and a gap', async () => {
    const view = await openAlone();

    expect(view.queryByRole('button', { name: 'Invite friends' })).toBeNull();
    expect(view.getByRole('button', { name: 'Share Profile' })).toBeTruthy();
  });

  it('still gives Share its own flexed half, so the row is one full-width control', async () => {
    const view = await openAlone();

    // `flex: 1` with one child is the whole row. The half is not conditional — a
    // slot that changed its own layout when its sibling vanished is a second layout
    // to keep correct.
    expect(StyleSheet.flatten(share(view).parent?.props?.style).flex).toBe(1);
  });
});

/**
 * **The owner's compact pair** (founder, marquee cohesion sprint, 2026-11-07): two buttons
 * that hug their labels at the small size, each a 44pt target, rather than two halves.
 */
describe('compact', () => {
  it('draws Share Profile small, with the rest of its 44pt target in slop, and keeps the fill for the trailing act', async () => {
    const view = await render(<ProfileActions compact onShare={() => {}} trailing={invite} />);
    const row = StyleSheet.flatten(view.getByTestId('profile-actions-compact').props.style);
    expect(row.flexDirection).toBe('row');
    const share = view.getByRole('button', { name: 'Share Profile' });
    const style = StyleSheet.flatten(
      typeof share.props.style === 'function' ? share.props.style({ pressed: false }) : share.props.style,
    );
    expect(style.minHeight).toBe(36);
    expect(style.flex).toBeUndefined();
    expect(style.minHeight + share.props.hitSlop.top + share.props.hitSlop.bottom).toBe(
      theme.layout.minTapTarget,
    );
  });
});

/**
 * **Somebody else's profile in the new layout** (founder, 2026-12-31): Share profile on the
 * left in the Maroon outline, the relationship on the right, two equal halves of one height
 * — stacked at the full width, Share first, where the labels would not fit, rather than
 * shrinking either one.
 */
describe('the visitor pair', () => {
  const follow = <Button label="Follow" onPress={() => {}} />;
  const openPair = () =>
    render(<ProfileActions visitor onShare={() => {}} trailing={follow} />);
  const shareOf = (view: View) => view.getByRole('button', { name: 'Share profile' });

  it('puts Share profile left and the relationship right, in equal halves', async () => {
    const view = await openPair();

    const pair = view.getByTestId('profile-actions-pair');
    expect(StyleSheet.flatten(pair.props.style)).toMatchObject({
      flexDirection: 'row',
      gap: theme.space[2],
    });
    const [left, right] = pair.children as unknown as { props: { style: unknown } }[];
    expect(StyleSheet.flatten(left!.props.style as never)).toMatchObject({ flex: 1 });
    expect(StyleSheet.flatten(right!.props.style as never)).toMatchObject({ flex: 1 });
    // Reading order is drawing order: Share, then the relationship.
    const buttons = view.getAllByRole('button');
    expect(buttons).toHaveLength(2);
    expect(buttons[0]).toBe(shareOf(view));
    expect(buttons[1]).toBe(view.getByRole('button', { name: 'Follow' }));
  });

  it('outlines Share profile in Maroon at the regular height, never shrinking its label', async () => {
    const view = await openPair();

    const style = StyleSheet.flatten(shareOf(view).props.style);
    expect(style.borderColor).toBe(theme.semantic.action);
    expect(style.borderWidth).toBe(2);
    expect(style.minHeight).toBe(theme.layout.buttonMinHeight);
    expect(view.getByText('Share profile').props.adjustsFontSizeToFit).toBe(false);
    expect(shareOf(view).props.testID).toBe('profile-share');
  });

  it('stacks Share profile over the relationship when the labels do not fit', async () => {
    windowOf(320, 2);
    const view = await openPair();

    const pair = view.getByTestId('profile-actions-pair');
    expect(StyleSheet.flatten(pair.props.style).flexDirection).toBeUndefined();
    expect(view.getAllByRole('button')[0]).toBe(shareOf(view));
  });

  it('draws Share alone with no empty half when there is no relationship to offer', async () => {
    const view = await render(<ProfileActions visitor onShare={() => {}} />);

    expect(view.getByTestId('profile-actions-pair').children).toHaveLength(1);
  });

  it('fits side by side on phones at ordinary text, and stacks at large text', () => {
    for (const width of [320, 360, 390, 430]) expect(visitorPairFitsRow(width, 1)).toBe(true);
    expect(visitorPairFitsRow(390, 1.3)).toBe(true);
    expect(visitorPairFitsRow(390, 1.5)).toBe(false);
    for (const width of [320, 360, 390, 430]) expect(visitorPairFitsRow(width, 2)).toBe(false);
  });

  /** Against the faces themselves, as `ActionPair.test.tsx` measures its table. */
  it('never measures a label narrower than either face draws it', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const fs = require('fs') as typeof import('fs');
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const path = require('path') as typeof import('path');
    const ems = (family: string, label: string) => {
      const font = fs.readFileSync(path.join(process.cwd(), fontFile(family)));
      const u16 = (o: number) => font.readUInt16BE(o);
      const tables: Record<string, number> = {};
      for (let i = 0; i < u16(4); i++) {
        tables[font.toString('latin1', 12 + 16 * i, 16 + 16 * i)] = font.readUInt32BE(
          20 + 16 * i,
        );
      }
      const unitsPerEm = u16(tables.head! + 18);
      const metrics = u16(tables.hhea! + 34);
      const advance = (glyph: number) => u16(tables.hmtx! + 4 * Math.min(glyph, metrics - 1));
      const cmap = tables.cmap!;
      let format4 = -1;
      for (let i = 0; i < u16(cmap + 2) && format4 < 0; i++) {
        const sub = cmap + font.readUInt32BE(cmap + 8 + 8 * i);
        if (u16(sub) === 4) format4 = sub;
      }
      const segments = u16(format4 + 6) / 2;
      const glyphOf = (code: number) => {
        for (let k = 0; k < segments; k++) {
          const end = u16(format4 + 14 + 2 * k);
          if (code > end) continue;
          const start = u16(format4 + 16 + 2 * segments + 2 * k);
          if (code < start) return 0;
          const delta = font.readInt16BE(format4 + 16 + 4 * segments + 2 * k);
          const rangeAt = format4 + 16 + 6 * segments + 2 * k;
          const range = u16(rangeAt);
          if (range === 0) return (code + delta) & 0xffff;
          const glyph = u16(rangeAt + range + 2 * (code - start));
          return glyph ? (glyph + delta) & 0xffff : 0;
        }
        return 0;
      };
      return (
        [...label].reduce((sum, ch) => sum + advance(glyphOf(ch.charCodeAt(0))), 0) / unitsPerEm
      );
    };

    for (const family of ['Inter_600SemiBold', 'Figtree_700Bold']) {
      for (const [label, em] of Object.entries(VISITOR_PAIR_EM)) {
        expect(ems(family, label)).toBeLessThanOrEqual(em + 0.0005);
      }
      // Requested is the widest relationship label, so the row is sized for every state.
      for (const label of ['Follow', 'Following']) {
        expect(ems(family, label)).toBeLessThanOrEqual(VISITOR_PAIR_EM.Requested);
      }
    }
  });
});
