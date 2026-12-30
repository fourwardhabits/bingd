import { HONEY } from '@/ui/tokens/wine';
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import SearchCategoryScreen from '../../../app/search/[category]';

import { SEARCH_CATEGORIES } from './categories';
import { launchCategories, discoveryMix } from './category-order';
import { SearchDiscovery } from './SearchDiscovery';
import { theme } from '@/ui/tokens';

/**
 * §65.2 #03: Recent → Popular → Categories → Browse genres under the field, a compact
 * history that opens out on focus, Popular from the cached public Trending list, and a
 * category shelf that is never a dead end.
 */
// Fixed launch order for layout and interaction fixtures. The real mix still selects the eight.
jest.mock('./category-order',()=>{
 const actual=jest.requireActual('./category-order');
 return {...actual,launchCategories:()=>{
 const {SEARCH_CATEGORIES}=jest.requireActual('./categories');
 if(!jest.requireActual('@/ui/tokens/wine').HONEY)return actual.launchCategories();
 const featured=['food-classics','desert-epics','weekend-binge','under-100'];
 return [...SEARCH_CATEGORIES].sort((a,b)=>Number(featured.includes(b.id))-Number(featured.includes(a.id)));
 }};
});

const mockTrending = { data: { items: [] as unknown[], stale: false } };
jest.mock('@/features/trending/use-trending', () => ({ useTrending: () => mockTrending }));

const mockShelf = {
  current: {
    isPending: false,
    isError: false,
    data: { items: [] as unknown[], empty: false },
    refetch: jest.fn(),
  },
};
const mockShelfCalls: unknown[][] = [];
jest.mock('@/features/search/use-search-category', () => ({
  useDiscovery: () => ({ data: { 'on-repeat': Array(15).fill(1), 'crowd-favorites': Array(15).fill(1) } }),
  useSearchCategory: (...args: unknown[]) => {
    mockShelfCalls.push(args);
    return mockShelf.current;
  },
}));

const mockRouter = { push: jest.fn(), replace: jest.fn() };
let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => ({
  Stack: { Screen: () => null },
  useRouter: () => mockRouter,
  useLocalSearchParams: () => mockParams,
}));
jest.mock('@/features/auth', () => ({ useCurrentProfile: () => ({ id: 'viewer-1' }) }));
// The one batched catalogue read for the cards' stills (see `use-category-art.test.ts`).
let mockArt: Record<string, string> = {};
jest.mock('@/features/search/use-category-art', () => ({ useCategoryArt: () => mockArt }));
let mockWindow: { width: number; height: number; scale: number; fontScale: number } | undefined;
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => {
  const actual = jest.requireActual('react-native/Libraries/Utilities/useWindowDimensions');
  return {
    __esModule: true,
    default: () => mockWindow ?? (actual.default ?? actual)(),
  };
});
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  SafeAreaView: ({ children }: { children: unknown }) => children,
}));

const handlers = () => ({
  onPickRecent: jest.fn(),
  onClearRecent: jest.fn(),
  onOpenTitle: jest.fn(),
  onOpenCategory: jest.fn(),
});

beforeEach(() => {
  mockTrending.data.items = [
    {
      mediaItemId: 'm1',
      kind: 'movie',
      rank: 0,
      title: 'Dune: Part Two',
      year: 2024,
      posterPath: '/d.jpg',
    },
    {
      mediaItemId: 's1',
      kind: 'series',
      rank: 0,
      title: 'The Bear',
      year: 2022,
      posterPath: '/b.jpg',
    },
  ];
  mockRouter.push.mockClear();
  mockRouter.replace.mockClear();
  mockShelfCalls.length = 0;
  mockArt = {};
});

it('orders Recent searches, Popular, Browse genres, then Categories', async () => {
  await render(<SearchDiscovery recent={['dune']} expanded={false} {...handlers()} />);
  // Tree order is reading order.
  const ids = screen
    .getAllByTestId(/^search-(recent|popular|categories|genres)$/)
    .map((node) => node.props.testID);
  expect([...new Set(ids)]).toEqual([
    'search-recent',
    'search-popular',
    ...(HONEY ? [] : ['search-genres']),
    'search-categories',
  ]);
});

it('keeps history to one compact row until the field is focused, and keeps Clear', async () => {
  const props = handlers();
  const view = await render(
    <SearchDiscovery recent={['dune', 'mad telugu']} expanded={false} {...props} />,
  );
  expect(screen.getByTestId('search-recent-compact')).toBeTruthy();
  await view.rerender(<SearchDiscovery recent={['dune', 'mad telugu']} expanded {...props} />);
  expect(screen.queryByTestId('search-recent-compact')).toBeNull();
  expect(screen.getAllByLabelText(/Search again for/)).toHaveLength(2);
  await act(async () => fireEvent.press(screen.getByText('Clear')));
  expect(props.onClearRecent).toHaveBeenCalled();
});

it('hides an empty history', async () => {
  await render(<SearchDiscovery recent={[]} expanded {...handlers()} />);
  expect(screen.queryByTestId('search-recent')).toBeNull();
});

it('labels Popular as trending, never as searches, and opens the title', async () => {
  const props = handlers();
  await render(<SearchDiscovery recent={[]} expanded={false} {...props} />);
  const popular = screen.getByTestId('search-popular');
  expect(within(popular).getByLabelText('Popular')).toBeTruthy();
  expect(within(popular).queryByText(/search/i)).toBeNull();
  expect(screen.getByTestId('search-popular-s1').props.accessibilityHint).toMatch(
    /^Trending this week/,
  );
  await act(async () => fireEvent.press(screen.getByTestId('search-popular-s1')));
  expect(props.onOpenTitle).toHaveBeenCalledWith('s1');
});

it('offers every required category and a stable genre list', async () => {
  const props = handlers();
  await render(<SearchDiscovery recent={[]} expanded={false} {...props} />);
  if (HONEY) {
    expect(screen.queryByTestId('search-genres')).toBeNull();
    expect(screen.getByTestId('search-category-weekend-binge').props.accessibilityLabel).toBe('Short Series, Big Stories');
    expect(screen.queryByTestId('search-category-saved-this-week')).toBeNull();
    expect(screen.getByTestId('search-category-crowd-favorites')).toBeTruthy();
    expect(screen.getByTestId('search-category-food-classics')).toBeTruthy();
    return;
  }
  for (const id of [
    'on-repeat',
    'weekend-binge',
    'under-100',
    'desert-epics',
    'food-classics',
  ]) {
    expect(screen.getByTestId(`search-category-${id}`)).toBeTruthy();
  }
  expect(screen.queryByText(/language/i)).toBeNull();
  await act(async () => fireEvent.press(screen.getByTestId('search-genre-Science Fiction')));
  expect(props.onOpenCategory).toHaveBeenCalledWith('genre:Science Fiction');
});

describe('a category shelf', () => {
  it('shows the shelf for the viewer and opens a title', async () => {
    mockParams = { category: 'food-classics' };
    mockShelf.current = {
      isPending: false,
      isError: false,
      data: {
        items: [
          { id: 'bear', kind: 'series', title: 'The Bear', year: 2022, posterPath: null },
        ],
        empty: false,
      },
      refetch: jest.fn(),
    };
    await render(<SearchCategoryScreen />);
    expect((mockShelfCalls[0]![0] as { id: string }).id).toBe('food-classics');
    expect(mockShelfCalls[0]![1]).toBe('viewer-1');
    await act(async () => fireEvent.press(screen.getByLabelText(/The Bear/)));
    expect(mockRouter.push).toHaveBeenCalledWith('/title/bear');
  });

  it('explains an empty On Repeat and offers another category', async () => {
    mockParams = { category: 'on-repeat' };
    mockShelf.current = {
      isPending: false,
      isError: false,
      data: { items: [], empty: true },
      refetch: jest.fn(),
    };
    await render(<SearchCategoryScreen />);
    if (HONEY) {
      expect(screen.getByText(/Nothing in On Repeat yet/)).toBeTruthy();
      return;
    }
    expect(screen.getByText('Log a rewatch and it will show up here.')).toBeTruthy();
    await act(async () => fireEvent.press(screen.getByText('See Under 100 Minutes')));
    expect(mockRouter.replace).toHaveBeenCalledWith('/search/under-100');
  });
});

/**
 * §68 D: "Dexter: Resurrection" broke inside a word under its poster on the phone. The
 * caption now breaks between words, ends with an ellipsis when a word cannot fit its line,
 * and the button keeps the full title as its spoken label.
 */
/**
 * §68 (Suraj's U4 review, site v9): the cached Popular titles as wrapping outline chips
 * above Categories, each a 44-unit target in the action colour, one line, the year only
 * where two titles share a name, and the full title and year as the spoken label. Fails on
 * the poster row it replaces, which had no chip row.
 */
it('draws Popular as wrapping outline chips, the year only where two share a title', async () => {
  mockTrending.data.items = [
    { mediaItemId: 'd1', kind: 'movie', rank: 0, title: 'Dune', year: 2021, posterPath: null },
    { mediaItemId: 'd2', kind: 'movie', rank: 1, title: 'Dune', year: 1984, posterPath: null },
    {
      mediaItemId: 'ol',
      kind: 'movie',
      rank: 2,
      title: 'The Only Living Boy in New York',
      year: 2017,
      posterPath: null,
    },
  ];
  await render(<SearchDiscovery recent={[]} expanded={false} {...handlers()} />);
  const row = StyleSheet.flatten(screen.getByTestId('search-popular-chips').props.style);
  expect(row.flexDirection).toBe('row');
  expect(row.flexWrap).toBe('wrap');
  expect(screen.getByText('Dune (2021)')).toBeTruthy();
  expect(screen.getByText('Dune (1984)')).toBeTruthy();
  const long = screen.getByText(HONEY ? 'The Only Living Boy in…' : 'The Only Living Boy in New York');
  expect(long.props.numberOfLines).toBe(1);
  const chip = screen.getByTestId('search-popular-ol');
  expect(chip.props.accessibilityLabel).toBe('The Only Living Boy in New York, 2017');
  const style = StyleSheet.flatten(chip.props.style);
  expect(style.minHeight).toBeGreaterThanOrEqual(theme.layout.minTapTarget);
  expect(style.borderWidth).toBe(1);
  expect(style.borderColor).toBe(theme.semantic.action);
  expect(style.borderRadius).toBe(theme.radius.full);
  expect(StyleSheet.flatten(long.props.style).color).toBe(theme.semantic.action);
});

it('makes more room for a long Popular label without reducing its size or hit area', async () => {
  mockWindow = { width: 320, height: 640, scale: 2, fontScale: 1.6 };
  try {
    mockTrending.data.items = [
      { mediaItemId: 'gb', kind: 'movie', rank: 0, title: 'The Grand Budapest Hotel', year: 2014, posterPath: null },
    ];
    await render(<SearchDiscovery recent={[]} expanded={false} {...handlers()} />);
    const chip = screen.getByTestId('search-popular-gb');
    expect(chip.props.accessibilityLabel).toBe('The Grand Budapest Hotel, 2014');
    expect(StyleSheet.flatten(chip.props.style).paddingHorizontal).toBe(8);
    expect(StyleSheet.flatten(chip.props.style).minHeight).toBeGreaterThanOrEqual(44);
    expect(screen.getByText(HONEY ? 'The Grand Budapest Hote…' : 'The Grand Budapest Hotel').props.allowFontScaling).not.toBe(false);
  } finally {
    mockWindow = undefined;
  }
});

/**
 * §68 site v9: two image-led columns at 390. Each 174 card insets a 158 × 94 landscape
 * still by 8, then 8 more, then the title at Figtree 14; radius 10. The description is the
 * card's hint, not its text. Fails on the stacked text cards this replaces.
 */
describe('the category cards', () => {
  afterEach(() => {
    mockWindow = undefined;
  });

  it('lay out two columns at 390 with the study’s geometry', async () => {
    mockWindow = { width: 390, height: 844, scale: 3, fontScale: 1 };
    await render(<SearchDiscovery recent={[]} expanded={false} {...handlers()} />);
    expect(screen.getByTestId('search-categories-2-up')).toBeTruthy();
    const card = screen.getByTestId('search-category-desert-epics');
    const style = StyleSheet.flatten(card.props.style);
    expect(style.width).toBe(174);
    expect(style.padding).toBe(8);
    expect(style.gap).toBe(8);
    expect(style.borderRadius).toBe(10);
    const still = StyleSheet.flatten(
      screen.getByTestId('search-category-art-desert-epics').props.style,
    );
    expect(still.width).toBe(158);
    expect(still.height).toBeCloseTo(94, 5);
    const title = within(card).getByText(HONEY ? 'Across the Desert' : 'Desert Epics');
    const type = StyleSheet.flatten(title.props.style);
    expect(type.fontSize).toBe(14);
    expect(type.fontFamily).toBe(theme.typography.headline.fontFamily);
    expect(card.props.accessibilityLabel).toBe(HONEY ? 'Across the Desert' : 'Desert Epics');
    expect(card.props.accessibilityHint).toBe(HONEY ? 'Cross the dunes with travelers, soldiers and survivors.' : 'Sand, scale and long horizons');
    expect(screen.queryByText('Sand, scale and long horizons')).toBeNull();
    const grid = StyleSheet.flatten(screen.getByTestId('search-categories-2-up').props.style);
    expect(grid.gap).toBe(10);
    expect(grid.paddingHorizontal).toBe(16);
  });

  it('keeps two columns at 320 and 1.6x text, and goes to one only when a word would not fit', async () => {
    mockWindow = { width: 320, height: 640, scale: 2, fontScale: 1.6 };
    const view = await render(<SearchDiscovery recent={[]} expanded={false} {...handlers()} />);
    if (HONEY) {
      expect(screen.getByTestId('search-categories-1-up')).toBeTruthy();
      expect(screen.getByText('Under 100 Minutes').props.numberOfLines).toBeUndefined();
      return;
    }
    expect(screen.getByTestId('search-categories-2-up')).toBeTruthy();
    expect(
      StyleSheet.flatten(screen.getByTestId('search-category-on-repeat').props.style).width,
    ).toBe(139);
    // Titles wrap inside their card rather than clipping.
    expect(
      within(screen.getByTestId('search-category-under-100')).getByText('Under 100 Minutes')
        .props.numberOfLines,
    ).toBeUndefined();
    mockWindow = { width: 320, height: 640, scale: 2, fontScale: 3 };
    await view.rerender(<SearchDiscovery recent={[]} expanded={false} {...handlers()} />);
    expect(screen.getByTestId('search-categories-1-up')).toBeTruthy();
  });

  it('shows a curated category’s still over its graphic, and the drawn graphic for the rest', async () => {
    mockArt = { 'desert-epics': 'https://image.tmdb.org/t/p/w780/lawrence.jpg' };
    await render(<SearchDiscovery recent={[]} expanded={false} {...handlers()} />);
    if (HONEY) {
      expect(screen.getByTestId('search-category-still-desert-epics').props.source).not.toEqual({ uri: mockArt['desert-epics'] });
      expect(screen.getByTestId('search-category-still-on-repeat')).toBeTruthy();
      return;
    }
    const desert = screen.getByTestId('search-category-art-desert-epics');
    expect(
      [within(desert).getByTestId('search-category-still-desert-epics').props.source].flat()[0],
    ).toEqual({
      uri: 'https://image.tmdb.org/t/p/w780/lawrence.jpg',
    });
    // The graphic stays underneath, so a still that never loads leaves no empty box.
    expect(
      within(desert).getByTestId('search-category-graphic-desert-epics', {
        includeHiddenElements: true,
      }),
    ).toBeTruthy();
    for (const id of ['on-repeat', 'weekend-binge', 'under-100', 'food-classics']) {
      const art = screen.getByTestId(`search-category-art-${id}`);
      expect(within(art).queryByTestId(`search-category-still-${id}`)).toBeNull();
      expect(
        within(art).getByTestId(`search-category-graphic-${id}`, {
          includeHiddenElements: true,
        }),
      ).toBeTruthy();
    }
  });

  /**
   * R5 data finding: the first three cards. Weekend Binge and Under 100 Minutes take their
   * representative stills (Moon Knight, 12 Angry Men) from the one batched read; On Repeat
   * stays drawn, with nothing read from anybody's history. Order and names unchanged.
   */
  it('keeps each still and graphic with its category in the launch order', async () => {
    mockArt = {
      'weekend-binge': 'https://image.tmdb.org/t/p/w780/moon-knight.jpg',
      'under-100': 'https://image.tmdb.org/t/p/w780/twelve-angry-men.jpg',
    };
    await render(<SearchDiscovery recent={[]} expanded={false} {...handlers()} />);
    const grid = screen.getByTestId('search-categories-2-up');
    const ids = within(grid)
      .getAllByRole('button')
      .map((card) => String(card.props.testID).replace('search-category-', ''));
    if (HONEY) {
      const cards = discoveryMix(launchCategories(),id=>['on-repeat','crowd-favorites'].includes(id));
      expect(ids).toEqual(cards.map(c=>c.id));
      for (const c of cards) expect([screen.getByTestId('search-category-still-'+c.id).props.source].flat()[0].uri).toContain(c.backdropPath);
      return;
    }
    expect(ids).toEqual(launchCategories().map((category) => category.id));
    expect([...ids].sort()).toEqual(SEARCH_CATEGORIES.map((category) => category.id).sort());
    const stillOf = (id: string) =>
      within(screen.getByTestId(`search-category-art-${id}`)).queryByTestId(
        `search-category-still-${id}`,
      );
    expect([stillOf('weekend-binge')!.props.source].flat()[0]).toEqual({
      uri: 'https://image.tmdb.org/t/p/w780/moon-knight.jpg',
    });
    expect([stillOf('under-100')!.props.source].flat()[0]).toEqual({
      uri: 'https://image.tmdb.org/t/p/w780/twelve-angry-men.jpg',
    });
    expect(stillOf('on-repeat')).toBeNull();
    expect(
      screen.getByTestId('search-category-graphic-on-repeat', { includeHiddenElements: true }),
    ).toBeTruthy();
  });

  it('drops a still that fails to load, leaving the card’s graphic', async () => {
    mockArt = { 'under-100': 'https://image.tmdb.org/t/p/w780/broken.jpg' };
    await render(<SearchDiscovery recent={[]} expanded={false} {...handlers()} />);
    const art = screen.getByTestId('search-category-art-under-100');
    await fireEvent(within(art).getByTestId('search-category-still-under-100'), 'error', {
      nativeEvent: { error: 'failed' },
    });
    expect(within(art).queryByTestId('search-category-still-under-100')).toBeNull();
    expect(
      within(art).getByTestId('search-category-graphic-under-100', {
        includeHiddenElements: true,
      }),
    ).toBeTruthy();
    // The card itself stays a working, named control.
    expect(screen.getByTestId('search-category-under-100').props.accessibilityLabel).toBe(
      'Under 100 Minutes',
    );
  });

  it('draws the same fallback for a category every time', async () => {
    const first = await render(
      <SearchDiscovery recent={[]} expanded={false} {...handlers()} />,
    );
    const drawn = (id: string) =>
      JSON.stringify(
        screen.getByTestId(`search-category-graphic-${id}`, { includeHiddenElements: true })
          .props.style,
      );
    const before = ['on-repeat', HONEY ? 'food-classics' : 'weekend-binge'].map(drawn);
    expect(before[0]).not.toBe(before[1]);
    await first.unmount();
    await render(<SearchDiscovery recent={[]} expanded={false} {...handlers()} />);
    expect(['on-repeat', HONEY ? 'food-classics' : 'weekend-binge'].map(drawn)).toEqual(before);
  });

  it('opens each category’s own shelf', async () => {
    const props = handlers();
    await render(<SearchDiscovery recent={[]} expanded={false} {...props} />);
    await act(async () => fireEvent.press(screen.getByTestId('search-category-on-repeat')));
    expect(props.onOpenCategory).toHaveBeenLastCalledWith('on-repeat');
    await act(async () => fireEvent.press(screen.getByTestId('search-category-food-classics')));
    expect(props.onOpenCategory).toHaveBeenLastCalledWith('food-classics');
  });
});

// §68 target 13: the Search sections carry the same sentence-case serif headings as the
// Feed in the new layout; the minimal layout keeps its labels.
it('titles its sections in sentence case, in the editorial face on the new layout', async () => {
  const { HONEY } = jest.requireActual('@/ui/tokens/wine');
  await render(<SearchDiscovery recent={['dune']} expanded={false} {...handlers()} />);
  for (const title of ['Recent searches', 'Popular', ...(HONEY ? ['bingd. Categories'] : ['Categories', 'Browse genres'])]) {
    // The spoken name is the same in both layouts.
    expect(screen.getByLabelText(title).props.accessibilityRole).toBe('header');
    if (HONEY) {
      const style = StyleSheet.flatten(screen.getByText(title).props.style);
      // Site v9: Search's section titles at 21 (title3), the Feed's at 22.
      expect(style.fontFamily).toBe(theme.typography.title3.fontFamily);
      expect(style.fontSize).toBe(21);
      expect(style.textTransform ?? 'none').toBe('none');
    } else {
      const style = StyleSheet.flatten(screen.getByText(title.toUpperCase()).props.style);
      expect(style.fontFamily).not.toBe(theme.typography.title2.fontFamily);
    }
  }
});
