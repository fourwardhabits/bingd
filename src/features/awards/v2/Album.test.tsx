import { editorial as shades } from '@/ui/tokens/color';
import { HONEY } from '@/ui/tokens/wine';
import { fireEvent, screen } from '@testing-library/react-native';
import { renderWithProviders } from '@/test-utils/render';
import { album, featured, progress, moveFirst, type Book } from './model';
import { awardArt } from './assets';
import { Album, Display, FeaturedEditor, savePins } from './Album';
import { editorial } from '../../search/editorial';
import { shuffled } from '../../search/category-order';

const mockBook: Book = {
  pins: ['movie-muncher'],
  counts: { 'movie-muncher': 7, 'two-screen-life': 3 },
  earned: { 'movie-muncher': 1, 'one-done': 2 },
};
const mockRpc = jest.fn(async (..._args: unknown[]) => ({ data: mockBook, error: null }));
const mockPush = jest.fn();
jest.mock('@/lib/supabase', () => ({
  supabase: { rpc: (...args: unknown[]) => mockRpc(...args) },
}));
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));
it('ships four visual states and three ascending milestones per award', () => {
  expect(new Set(album.map((a) => a.key)).size).toBe(100);
  expect(Object.keys(awardArt)).toHaveLength(400);
  for (const a of album) {
    expect(a.targets).toHaveLength(3);
    expect(a.targets[0]!).toBeLessThan(a.targets[1]!);
    expect(a.targets[1]!).toBeLessThan(a.targets[2]!);
    for (const t of ['locked', ...a.tierKeys])
        expect(awardArt).toHaveProperty(a.key + '-' + t);
  }
  expect(progress(album[2]!, mockBook)).toBe('5 / 5 movies  ·  3 / 5 seasons');
});
it('orders pinned first, never duplicates, and caps the profile at five', () => {
  expect(featured(mockBook).map((a) => a.key)).toEqual(['movie-muncher', 'one-done']);
  expect(moveFirst(['a', 'b', 'c'], 'c')).toEqual(['c', 'a', 'b']);
  expect(
    featured({
      ...mockBook,
      pins: [],
      earned: Object.fromEntries(album.map((a) => [a.key, 3])),
    }),
  ).toHaveLength(5);
});
it('preserves automatic order behind valid pins and never pads with unearned awards', () => {
  const keys = album.slice(0, 7).map(a => a.key);
  const earned = Object.fromEntries(keys.map((key, i) => [key, i % 3 + 1]));
  const row = (pins: string[]) => featured({ pins, earned, counts: {} }).map(a => a.key);
  expect(row([])).toEqual([keys[2], keys[5], keys[1], keys[4], keys[0]]);
  expect(row([keys[6]!])).toEqual([keys[6], keys[2], keys[5], keys[1], keys[4]]);
  expect(row(['stale', keys[1]!, keys[1]!, album[8]!.key, keys[3]!]))
    .toEqual([keys[1], keys[3], keys[2], keys[5], keys[4]]);
  expect(row(keys)).toEqual(keys.slice(0, 5));
  expect(featured({ pins: keys, earned: {}, counts: {} })).toEqual([]);
});
it('provides 145 editorial shelves with fixed art plus five live shelves and shuffles without replacement', () => {
  expect(editorial.filter((c) => c.rule.kind === 'activity')).toHaveLength(5);
  expect(new Set(shuffled(editorial).map((c) => c.id)).size).toBe(150);
  for (const c of editorial) {
    expect(c.backdropPath).toBeTruthy();
    if (c.rule.kind === 'curated') expect(c.rule.titles.length).toBeGreaterThanOrEqual(15);
  }
});
it('sorts without hiding awards and opens the detail route', async () => {
  await renderWithProviders(<Album userId="me" viewerId="me" />);
  const heading = await screen.findByText('bingd Awards (2)');
  expect(screen.getAllByTestId(/^illustration-/)[0]?.props.testID).toBe('illustration-movie-muncher-bronze');
  expect(heading).toBeTruthy();
  if (HONEY) expect(heading).toHaveStyle({ color: shades.ink });
  await fireEvent.press(await screen.findByLabelText('Sort awards'));
  await fireEvent.press(screen.getByTestId('inline-sort-row'));
  await fireEvent.press(screen.getByText('Earned first'));
  await fireEvent.press(screen.getByText('Apply'));
  expect(screen.queryByText('First Stamp')).toBeTruthy();
  await fireEvent.press(screen.getByText('Small Pop'));
  expect(mockPush).toHaveBeenCalledWith({
    pathname: '/awards/book',
    params: { user: 'me', key: 'movie-muncher' },
  });
  await fireEvent.press(await screen.findByLabelText('Sort awards'));
  await fireEvent.press(screen.getByTestId('inline-sort-row'));
  await fireEvent.press(screen.getByText('Unearned first'));
  await fireEvent.press(screen.getByText('Apply'));
  expect(screen.getByText('First Stamp')).toBeTruthy();
  expect(screen.queryByText('Small Pop')).toBeTruthy();
});
it('keeps pin selections local until save', async () => {
  const change = jest.fn();
  await renderWithProviders(<FeaturedEditor userId="me" onChange={change} disabled={false} />);
  await fireEvent.press(await screen.findByText('Choose'));
  await fireEvent.press(screen.getByText('+ Pin'));
  expect(change).toHaveBeenCalledWith(['movie-muncher', 'one-done']);
  expect(mockRpc.mock.calls.some((call) => call[0] === 'save_award_pins_v2')).toBe(false);
  await savePins([]);
  expect(mockRpc).toHaveBeenCalledWith('save_award_pins_v2', { p_keys: [] });
});
it('uses the full awards page from the profile', async () => {
  await renderWithProviders(<Display userId="me" viewerId="me" onSeeAll={jest.fn()} />);
  expect(await screen.findByTestId('illustration-one-done-silver')).toBeTruthy();
  await fireEvent.press(await screen.findByText('See all'));
  expect(mockPush).toHaveBeenCalledWith({ pathname: '/awards/book', params: { user: 'me' } });
});

it('shows Spark, the next tier target and all three criteria without a second award name', async () => {
  mockRpc.mockResolvedValueOnce({
    data: { pins: [], counts: { 'boom-club': 12 }, earned: { 'boom-club': 1 } },
    error: null,
  });
  await renderWithProviders(<Album viewerId="me" userId="me" award="boom-club" />);
  expect(await screen.findByText('12 of 25 to Silver')).toBeTruthy();
  expect(screen.getAllByText('Spark')).toHaveLength(2);
  expect(screen.queryByText('Boom Club')).toBeNull();
  expect(screen.getByText('Big Bang')).toBeTruthy();
  expect(screen.getByLabelText('Silver locked')).toBeTruthy();
  expect(screen.getByLabelText('Gold locked')).toBeTruthy();
  expect(screen.getByLabelText('Bronze earned')).toBeTruthy();
  expect(screen.getByText('Blockbuster')).toBeTruthy();
  expect(screen.getByText('Pin to profile')).toBeTruthy();
});
it('requires a slot choice before a sixth pin and preserves the four untouched slots', async () => {
  const keys = album.slice(0, 6).map((a) => a.key);
  const pins = keys.slice(0, 5);
  const change = jest.fn();
  mockRpc.mockClear();
  mockRpc.mockResolvedValueOnce({
    data: { pins, counts: {}, earned: Object.fromEntries(keys.map((k) => [k, 2])) },
    error: null,
  });
  await renderWithProviders(<FeaturedEditor userId="me" disabled={false} onChange={change} />);
  await fireEvent.press(await screen.findByText('Choose'));
  await fireEvent.press(screen.getByLabelText('Pin ' + album[5]!.titles[1]));
  expect(change).not.toHaveBeenCalled();
  expect(screen.getAllByText('Replace')).toHaveLength(5);
  await fireEvent.press(screen.getAllByText('Replace')[2]!);
  expect(change).toHaveBeenCalledWith([keys[0], keys[1], keys[5], keys[3], keys[4]]);
  expect(mockRpc.mock.calls.some((call) => call[0] === 'save_award_pins_v2')).toBe(false);
});

it('uses distinct titles, and never offers a one-action award', () => {
  expect(new Set(album.flatMap((a) => a.titles)).size).toBe(300);
  for (const track of album) {
    expect(Math.min(...track.targets, ...(track.movieTargets ?? []))).toBeGreaterThanOrEqual(5);
  }
});
it('shows a new award with its own earned tier, next threshold and pin option', async () => {
  mockRpc.mockResolvedValueOnce({
    data: { pins: [], counts: { 'rom-com': 6 }, earned: { 'rom-com': 1 } },
    error: null,
  });
  await renderWithProviders(<Album viewerId="me" userId="me" award="rom-com" />);
  expect(await screen.findByText('6 of 15 to Silver')).toBeTruthy();
  expect(screen.getAllByTestId('illustration-rom-com-bronze')).toHaveLength(2);
  expect(screen.getByText('Watched 5 movies tagged both Romance and Comedy')).toBeTruthy();
  expect(screen.getByText('Pin to profile')).toBeTruthy();
});

it('opens a visitor album in tier order and preserves catalog order within each tier', async () => {
  mockRpc.mockResolvedValueOnce({
    data: {
      pins: ['movie-muncher'],
      counts: { 'movie-muncher': 478, 'two-screen-life': 33 },
      earned: { 'season-ticket': 3, 'movie-muncher': 1, 'one-done': 3, 'season-snacker': 2 },
    },
    error: null,
  });
  await renderWithProviders(<Album userId="other" viewerId="me" />);
  expect(await screen.findByText('bingd Awards (4)')).toBeTruthy();
  const firstFive = () =>
    screen.getAllByTestId(/^illustration-/).slice(0, 5).map((el) => el.props.testID);
  const tierOrder = [
    'illustration-one-done-gold',
    'illustration-season-ticket-gold',
    'illustration-season-snacker-silver',
    'illustration-movie-muncher-bronze',
    'illustration-invite-instigator-locked',
  ];
  expect(firstFive()).toEqual(tierOrder);
  expect(screen.queryByText(/to Silver|to Gold|Gold earned|478/)).toBeNull();

  await fireEvent.press(screen.getByLabelText('Sort awards'));
  await fireEvent.press(screen.getByLabelText('Sort, Earned first'));
  await fireEvent.press(screen.getByText('Default'));
  await fireEvent.press(screen.getByText('Apply'));
  expect(firstFive()[0]).toBe('illustration-movie-muncher-bronze');
  await fireEvent.press(screen.getByLabelText('Sort awards'));
  await fireEvent.press(screen.getByText('Reset'));
  await fireEvent.press(screen.getByText('Apply'));
  expect(firstFive()).toEqual(tierOrder);

  await fireEvent.press(screen.getByText('Channel Hopper'));
  expect(mockPush).toHaveBeenCalledWith({
    pathname: '/awards/book',
    params: { user: 'other', key: 'two-screen-life' },
  });
});

it('shows the locked catalog with no visible unlocks and counts only earned awards', async () => {
  mockRpc.mockResolvedValueOnce({ data: { counts: {}, earned: {}, pins: [] }, error: null });
  await renderWithProviders(<Album userId="other" viewerId="me" />);
  expect(await screen.findByText('bingd Awards (0)')).toBeTruthy();
  expect(screen.getByTestId('illustration-movie-muncher-locked')).toBeTruthy();
  expect(screen.getByText('First Stamp')).toBeTruthy();
  expect(screen.queryByText('No awards to show here yet.')).toBeNull();
});

it('opens a visitor’s locked award with criteria but no private progress or pin actions', async () => {
  await renderWithProviders(<Album userId="other" viewerId="me" award="two-screen-life" />);
  expect(await screen.findByLabelText('Bronze locked')).toBeTruthy();
  expect(screen.getByLabelText('Silver locked')).toBeTruthy();
  expect(screen.getByLabelText('Gold locked')).toBeTruthy();
  expect(screen.getByText('Both Worlds')).toBeTruthy();
  expect(screen.queryByText(/of 5 movies|to Bronze|pin to profile/i)).toBeNull();
});

it('keeps a visitor’s earned detail read-only even for a pinned award', async () => {
  await renderWithProviders(<Album userId="other" viewerId="me" award="movie-muncher" />);
  expect(await screen.findByLabelText('Bronze earned')).toBeTruthy();
  expect(screen.getByLabelText('Silver locked')).toBeTruthy();
  expect(screen.queryByText(/to Silver|pin from profile|pin to profile/i)).toBeNull();
});
