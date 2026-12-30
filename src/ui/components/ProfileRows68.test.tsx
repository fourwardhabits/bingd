import { fireEvent, render, within } from '@testing-library/react-native';
import { StyleSheet, type ViewStyle } from 'react-native';

import { ProfileCover } from '@/features/profile/ProfileCover';
import { theme } from '../tokens';
import { HONEY } from '../tokens/wine';
import { ActivityRow } from './ActivityRow';
import { PosterGrid, type PosterTile } from './PosterWall';
import { scoreBadgeMetrics } from './ScoreBadge';
import { StatRow } from './StatRow';

/**
 * §68 C, the profile's own rows and art (new layout; the minimal layout keeps the sentence,
 * the face and the card).
 */
const it68 = HONEY ? it : it.skip;
const hidden = { includeHiddenElements: true };
const flat = (node: { props: { style?: unknown } }) =>
  StyleSheet.flatten(node.props.style as ViewStyle) as ViewStyle;

const row = (extra: Partial<React.ComponentProps<typeof ActivityRow>> = {}) => ({
  actorName: 'QA Refine G3',
  actorAvatarUri: 'https://image.example/me.jpg',
  verb: 'ranked',
  title: 'Marty Supreme',
  year: 2025,
  posterUri: 'https://image.example/marty.jpg',
  watchLabel: '2nd watch',
  score: 9.1,
  bucket: 'loved' as const,
  timeLabel: '8d ago',
  onPressTitle: jest.fn(),
  ...extra,
});

describe('a profile-scoped activity row', () => {
  it68('drops the face on the poster and reads title, watch and year, act, score', async () => {
    const onPressTitle = jest.fn();
    const view = await render(<ActivityRow {...row({ onPressTitle })} scoped />);
    // No second copy of the person on their own page: no chip, no profile button.
    expect(view.queryByRole('button', { name: "QA Refine G3's profile" })).toBeNull();
    expect(view.queryByText('QA Refine G3')).toBeNull();
    const copy = view.getByTestId('activity-scoped-copy');
    expect(within(copy).getByText('Marty Supreme')).toBeTruthy();
    expect(within(copy).getByTestId('activity-watch-label').props.children).toBe(
      '2nd watch · 2025',
    );
    expect(within(copy).getByTestId('activity-act').props.children).toBe('Ranked');
    expect(view.getByLabelText(/^9\.1 out of 10/)).toBeTruthy();
    // The whole poster opens the title.
    fireEvent.press(view.getByRole('button', { name: /^Marty Supreme, 2025/ }));
    expect(onPressTitle).toHaveBeenCalledTimes(1);
  });

  it68('keeps two viewings of the same film distinct', async () => {
    const view = await render(
      <>
        <ActivityRow
          {...row({ score: 9.1, watchLabel: '2nd watch', timeLabel: '8d ago' })}
          scoped
        />
        <ActivityRow
          {...row({ score: 10, watchLabel: null, timeLabel: '12/8/2026', note: 'Xhiduxns' })}
          scoped
        />
      </>,
    );
    expect(view.getAllByText('Marty Supreme')).toHaveLength(2);
    expect(view.getByLabelText(/^9\.1 out of 10/)).toBeTruthy();
    expect(view.getByLabelText(/^10\.0 out of 10|^10 out of 10/)).toBeTruthy();
    expect(
      view.getAllByTestId('activity-watch-label').map((node) => node.props.children),
    ).toEqual(['2nd watch · 2025', '2025']);
    expect(view.getByText('Xhiduxns')).toBeTruthy();
  });

  it68('draws each viewing’s score as the filled rectangle, white on maroon, 10.0 included (P17)', async () => {
    const view = await render(
      <>
        <ActivityRow {...row({ score: 9.1 })} scoped />
        <ActivityRow {...row({ score: 10, watchLabel: null })} scoped />
      </>,
    );
    const badges = view.getAllByTestId('activity-score');
    expect(badges).toHaveLength(2);
    for (const [badge, digits] of [
      [badges[0]!, '9.1'],
      [badges[1]!, '10.0'],
    ] as const) {
      const circle = within(badge).getByLabelText(new RegExp(`^${digits.replace('.', '\\.')} out of 10`));
      expect(flat(circle)).toMatchObject({
        backgroundColor: theme.semantic.score,
        width: scoreBadgeMetrics('md').width,
        height: scoreBadgeMetrics('md').diameter,
      });
      const ink = flat(within(badge).getByText(digits, hidden));
      expect(ink).toMatchObject({
        color: theme.semantic.scoreInk,
        fontFamily: 'LilitaOne_400Regular',
        includeFontPadding: false,
      });
    }
  });

  it68('keeps companions and the "+ 1 more" link', async () => {
    const onMore = jest.fn();
    const view = await render(
      <ActivityRow
        {...row({
          title: 'Fargo',
          year: 2014,
          watchLabel: null,
          companions: ['Anna'],
          tailAction: { connector: '+', label: '1 more', onPress: onMore },
        })}
        scoped
      />,
    );
    expect(view.getByText('Anna')).toBeTruthy();
    fireEvent.press(view.getByTestId('activity-tail-link'));
    expect(onMore).toHaveBeenCalled();
  });

  it('keeps the sentence and the face in a mixed list', async () => {
    const view = await render(<ActivityRow {...row()} onPressActor={jest.fn()} />);
    expect(view.getByRole('button', { name: "QA Refine G3's profile" })).toBeTruthy();
    expect(view.queryByTestId('activity-scoped-copy')).toBeNull();
  });
});

describe('the profile cover', () => {
  it68('centres the art and lays nothing over it', async () => {
    const view = await render(
      <ProfileCover cover={{ uri: 'https://image.example/dune.jpg', source: 'chosen' }} />,
    );
    const art = view.getByTestId('profile-cover-art', hidden);
    // Centred in the whole visible area (Preview 12 pinned it to the top).
    const position: unknown = art.props.contentPosition;
    expect(['"center"', '{"top":"50%","left":"50%"}']).toContain(JSON.stringify(position));
    // The art alone: no translucent bands, and (§68, Suraj's U4 review) no Cover control or
    // edit hit area on it; the owner chooses the cover from Edit profile.
    const cover = view.getByTestId('profile-cover', hidden);
    const layers = cover.children.filter((child) => typeof child !== 'string');
    expect(layers).toHaveLength(1);
    expect(within(cover).queryAllByRole('button', hidden)).toHaveLength(0);
  });
});

describe('the compact on-art score', () => {
  const tile = (id: string, score: number, extra: Partial<PosterTile> = {}): PosterTile => ({
    id,
    title: id,
    posterUri: null,
    score,
    scoreCorner: true,
    season: null,
    ...extra,
  });

  it68('is the same chip in the same corner for 7.4, 7.0 and 10.0, in the score face', async () => {
    const view = await render(
      <PosterGrid
        tiles={[tile('a', 7.4), tile('b', 7), tile('c', 10)]}
        onPressTile={jest.fn()}
      />,
    );
    const chips = view.getAllByTestId('poster-score-pill', hidden);
    expect(chips).toHaveLength(3);
    const styles = chips.map(flat);
    for (const style of styles) {
      expect(style.top).toBe(styles[0]!.top);
      expect(style.right).toBe(styles[0]!.right);
      expect(style.bottom).toBeUndefined();
      expect(style.backgroundColor).toBe(styles[0]!.backgroundColor);
    }
    expect(chips.map((chip) => within(chip).getByText(/\d/, hidden).props.children)).toEqual([
      '7.4',
      '7.0',
      '10.0',
    ]);
    for (const chip of chips) {
      expect((flat(within(chip).getByText(/\d/, hidden)) as Record<string, unknown>).fontFamily).toBe('LilitaOne_400Regular');
    }
  });
});

describe('the flat identity’s figures', () => {
  const stats = [
    { label: 'Followers', value: '1' },
    { label: 'Following', value: '1' },
    { label: 'Movies', value: '22' },
    { label: 'TV shows', value: '16' },
  ];

  it('stand open between the page’s rules: no outline, no dividers, larger numbers', async () => {
    const view = await render(<StatRow bare centered stats={stats} />);
    expect(view.queryAllByTestId('stat-rule')).toHaveLength(0);
    const row = view.getByLabelText('Movies: 22').parent!;
    expect(StyleSheet.flatten(row.props.style).borderWidth).toBeUndefined();
    const value = view.getByText('22');
    expect(StyleSheet.flatten(value.props.style).fontSize).toBe(22);
    // Same cells, same accessible pairs, same order as the framed row.
    expect(view.getAllByLabelText(/^(Followers|Following|Movies|TV shows): /)).toHaveLength(4);
  });

  it('the framed row elsewhere is unchanged', async () => {
    const view = await render(<StatRow centered stats={stats} />);
    // Dividers between cells (three in one row, two in the enlarged-text grid).
    expect(view.queryAllByTestId('stat-rule').length).toBeGreaterThan(0);
    expect(StyleSheet.flatten(view.getByText('22').props.style).fontSize).toBe(17);
  });
});
