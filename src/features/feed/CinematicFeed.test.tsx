import { fireEvent, waitFor, within } from '@testing-library/react-native';
import { Alert, BackHandler, StyleSheet, type TextStyle } from 'react-native';

import { renderWithProviders } from '@/test-utils/render';
import { theme } from '@/ui/tokens';

// Not colocated with the screen: everything under app/ is pulled into the bundle by
// expo-router's require.context. See app-directory.test.ts.
import FeedScreen from '../../../app/(tabs)/feed';
const HONEY_CINEMATIC = process.env.EXPO_PUBLIC_BINGD_HONEY === '1';

/**
 * ---------------------------------------------------------------------------
 * THE CINEMATIC FEED CARD (founder-approved direction, 2026-11-04)
 *
 * The Supabase boundary is mocked and everything above it is real — the read, the
 * hydration, the masking decision and the card — so each rule below is proved on the
 * same path a phone takes. The rules are the brief's, one `it` each:
 *
 *   · artwork prefers a backdrop, a season borrows its series', and with no wide image the
 *     poster is set at its own shape rather than stretched;
 *   · a published review is shown; no review means no review area at all;
 *   · the newest comment the reader may see is previewed in the *commenter's* name, never
 *     as though the actor wrote it, and a spoiler is masked by the thread's own rule;
 *   · a card with no comments makes no comment read at all;
 *   · the four actions keep their writes — heart on tap, the six on a long press, Save to
 *     the watchlist, Share into Recommend.
 */

const mockPush = jest.fn();
let mockRows: unknown[] = [];
let mockRpc: Record<string, unknown> = {};
let mockWatched: { media_item_id: string }[] = [];
let mockReactions: unknown[] = [];
type MockFn = (input: unknown) => unknown;
const mockRpcCalls: { name: string; args: Record<string, unknown> }[] = [];
const mockFromLog: string[] = [];
const mockFromCalls = (table: string) => mockFromLog.filter((name) => name === table).length;

jest.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: (name: string, args: Record<string, unknown>) => {
      mockRpcCalls.push({ name, args });
      const value = mockRpc[name];
      if (value instanceof Error) return Promise.resolve({ data: null, error: value });
      const data = typeof value === 'function' ? (value as MockFn)(args) : (value ?? []);
      return Promise.resolve({ data, error: null });
    },
    from: (table: string) => {
      mockFromLog.push(table);
      const chain: Record<string, unknown> = {};
      const result = () => {
        if (table === 'follows') {
          return Promise.resolve({ data: [{ followee_id: 'friend' }], error: null });
        }
        if (table === 'feed_events') return Promise.resolve({ data: mockRows, error: null });
        if (table === 'user_media') return Promise.resolve({ data: mockWatched, error: null });
        if (table === 'reactions') return Promise.resolve({ data: mockReactions, error: null });
        return Promise.resolve({ data: [], error: null });
      };
      Object.assign(chain, {
        select: () => chain,
        eq: () => chain,
        in: () => chain,
        gt: () => chain,
        or: () => chain,
        order: () => chain,
        range: () => chain,
        limit: () => result(),
        then: (resolve: (value: unknown) => unknown, reject?: (e: unknown) => unknown) =>
          result().then(resolve, reject),
      });
      return chain;
    },
  },
  startSessionRefresh: () => () => {},
}));

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: (...a: unknown[]) => mockPush(...a), setParams: () => {} }),
  useLocalSearchParams: () => ({}),
  useFocusEffect: (callback: () => void) => callback(),
  // The Feed is the focused screen in these suites, as `useFocusEffect` above treats it:
  // the real module exports this hook and the Feed's focus-gated children read it.
  useIsFocused: () => true,
  useNavigation: () => ({ addListener: () => () => {}, isFocused: () => true }),
}));

jest.mock('@/features/auth', () => ({
  useCurrentProfile: () => ({
    id: 'user-1',
    username: 'sai',
    display_name: 'Sai',
    avatar_path: null,
    avatarUri: null,
  }),
}));

jest.mock('@/lib/prefs', () => ({
  readPref: () => Promise.resolve(null),
  writePref: () => Promise.resolve(),
}));

jest.mock('@/lib/analytics', () => ({ track: () => {} }));

type Media = {
  kind: 'movie' | 'season' | 'series';
  title: string;
  poster_path?: string | null;
  backdrop_path?: string | null;
  season_number?: number | null;
  parent?: Record<string, unknown> | null;
};

const event = (
  id: string,
  type: string,
  media: Media | null,
  {
    actor = 'friend',
    username = 'ada',
    name = 'Ada',
    at = '2026-11-04T10:00:00Z',
    payload = {},
    mediaId = `film-${id}`,
  }: {
    actor?: string;
    username?: string;
    name?: string;
    at?: string;
    payload?: Record<string, unknown>;
    mediaId?: string;
  } = {},
) => ({
  id,
  type,
  actor_id: actor,
  media_item_id: media ? mediaId : null,
  created_at: at,
  causal_at: at,
  causal_step: 0,
  payload,
  media_items: media
    ? {
        release_date: '2023-07-21',
        genres: ['Drama'],
        runtime_minutes: 180,
        season_number: null,
        parent: null,
        poster_path: null,
        backdrop_path: null,
        ...media,
      }
    : null,
  profiles: { username, display_name: name, avatar_path: null },
});

const comment = (
  id: string,
  body: string | null,
  at: string,
  extra: Record<string, unknown> = {},
) => ({
  id,
  parent_id: null,
  author_id: 'commenter',
  username: 'theo',
  display_name: 'Theo',
  avatar_path: null,
  body,
  has_spoilers: false,
  created_at: at,
  edited_at: null,
  deleted_at: body === null ? at : null,
  reaction_count: 0,
  reacted_by_me: false,
  reaction_kinds: [],
  my_reaction: null,
  mentions: [],
  ...extra,
});

/** An action's word, with or without the count that follows it (`Liked`, `Liked 3`). */
const labelled = (word: string) => new RegExp(`^${word}(\\s\\(\\d+\\))?$`);

const imageUris = (json: unknown): string[] => {
  const out: string[] = [];
  const walk = (node: unknown) => {
    if (!node) return;
    if (Array.isArray(node)) {
      node.forEach(walk);
      return;
    }
    if (typeof node !== 'object') return;
    const n = node as { props?: Record<string, unknown>; children?: unknown[] };
    const source = n.props?.source;
    for (const entry of Array.isArray(source) ? source : [source]) {
      const uri = (entry as { uri?: string } | undefined)?.uri;
      if (uri) out.push(uri);
    }
    for (const child of n.children ?? []) walk(child);
  };
  walk(json);
  return out;
};

const textOf = (json: unknown): string => {
  const parts: string[] = [];
  const walk = (node: unknown) => {
    if (typeof node === 'string') {
      parts.push(node);
      return;
    }
    if (Array.isArray(node)) {
      node.forEach(walk);
      return;
    }
    if (!node || typeof node !== 'object') return;
    for (const child of (node as { children?: unknown[] }).children ?? []) walk(child);
  };
  walk(json);
  return parts.join(' ').replace(/\s+/g, ' ');
};

beforeEach(() => {
  mockRows = [];
  mockRpc = {};
  mockWatched = [];
  mockReactions = [];
  mockRpcCalls.length = 0;
  mockPush.mockClear();
  jest
    .spyOn(BackHandler, 'addEventListener')
    .mockImplementation((() => ({ remove: () => {} })) as never);
});

const OPPENHEIMER: Media = {
  kind: 'movie',
  title: 'Oppenheimer',
  poster_path: '/opp-poster.jpg',
  backdrop_path: '/opp-backdrop.jpg',
};

describe('artwork', () => {
  it('leads a ranking with the title’s backdrop and the score on it', async () => {
    mockRows = [
      event('e1', 'title_ranked', OPPENHEIMER, {
        payload: { score: 9.2, bucket: 'loved', category: 'movies', position: 3 },
      }),
    ];
    mockRpc.public_scores = [
      {
        user_id: 'friend',
        media_item_id: 'film-e1',
        score: 9.2,
        bucket: 'loved',
        position: 3,
        category: 'movies',
      },
    ];
    const view = await renderWithProviders(<FeedScreen />);
    await waitFor(() => expect(view.getByTestId('feed-card-score')).toBeTruthy());

    const uris = imageUris(view.toJSON());
    expect(uris.some((uri) => uri.endsWith('/w780/opp-backdrop.jpg'))).toBe(true);
    expect(view.queryByTestId('feed-card-poster-fallback')).toBeNull();
    expect(view.getByLabelText('9.2 out of 10, I liked it')).toBeTruthy();
  });

  it('borrows the series backdrop for a TV season, which has none of its own', async () => {
    mockRows = [
      event(
        'e2',
        'title_ranked',
        {
          kind: 'season',
          title: 'Season 1',
          season_number: 1,
          poster_path: '/tlou-s1.jpg',
          backdrop_path: null,
          parent: {
            title: 'The Last of Us',
            genres: ['Drama'],
            original_language: 'en',
            certification: 'TV-MA',
            backdrop_path: '/tlou-backdrop.jpg',
            poster_path: '/tlou.jpg',
          },
        },
        { payload: { score: 9.6, bucket: 'loved', category: 'tv_seasons' } },
      ),
    ];
    const view = await renderWithProviders(<FeedScreen />);
    // On the artwork itself, not after a wait on the sentence (the GroupedRankingRow race).
    await waitFor(() => {
      expect(view.getByText(/The Last of Us, S1/)).toBeTruthy();
      expect(imageUris(view.toJSON()).some((uri) => uri.endsWith('/tlou-backdrop.jpg'))).toBe(
        true,
      );
    });
  });

  it('sets the poster at its own shape when there is no wide image, never stretched', async () => {
    mockRows = [
      event('e3', 'title_logged', {
        kind: 'movie',
        title: 'Whiplash',
        poster_path: '/whip.jpg',
      }),
    ];
    const view = await renderWithProviders(<FeedScreen />);
    await waitFor(() => expect(view.getByTestId('feed-card-poster-fallback')).toBeTruthy());

    const uris = imageUris(view.toJSON());
    // The blurred field and the sharp poster are the same picture; no backdrop URL at all.
    expect(uris.filter((uri) => uri.endsWith('/whip.jpg')).length).toBeGreaterThanOrEqual(2);
    expect(uris.some((uri) => uri.includes('/w780/'))).toBe(false);
  });

  it('keeps a card for a title with no artwork at all', async () => {
    mockRows = [
      event('e4', 'title_logged', { kind: 'movie', title: 'Harold and the Unposted Print' }),
    ];
    const view = await renderWithProviders(<FeedScreen />);
    await waitFor(() => expect(view.getByTestId('feed-card-poster-fallback')).toBeTruthy());
    expect(view.getByTestId('feed-card-artwork')).toBeTruthy();
  });
});

describe('reviews', () => {
  it('shows a published review under the artwork', async () => {
    mockRows = [event('e1', 'title_ranked', OPPENHEIMER)];
    mockRpc.public_notes = [
      {
        user_id: 'friend',
        media_item_id: 'film-e1',
        note: 'Three hours that felt like one.',
        has_spoilers: false,
      },
    ];
    const view = await renderWithProviders(<FeedScreen />);
    await waitFor(() => expect(view.getByText(/Three hours that felt like one/)).toBeTruthy());
  });

  it('masks a spoiler review for a reader who has not seen the title', async () => {
    mockRows = [event('e1', 'title_ranked', OPPENHEIMER)];
    mockRpc.public_notes = [
      {
        user_id: 'friend',
        media_item_id: 'film-e1',
        note: 'The ending is a dream.',
        has_spoilers: true,
      },
    ];
    const view = await renderWithProviders(<FeedScreen />);
    await waitFor(() =>
      expect(view.getByLabelText(/Contains spoilers for Oppenheimer/)).toBeTruthy(),
    );
    expect(view.queryByText(/The ending is a dream/)).toBeNull();
  });

  it('keeps a review open once its reader has asked, the next time the Feed draws it', async () => {
    // B1225: the Feed keeps the review's own id, `user_media.id`, so the tap is
    // remembered for that review rather than for one mount of one card.
    mockRows = [event('e1', 'title_ranked', OPPENHEIMER)];
    mockRpc.public_notes = [
      {
        id: 'note-asked-e1',
        user_id: 'friend',
        media_item_id: 'film-e1',
        note: 'The test worked, and that was the problem.',
        has_spoilers: true,
      },
    ];
    const first = await renderWithProviders(<FeedScreen />);
    await fireEvent.press(
      await waitFor(() => first.getByLabelText(/Contains spoilers for Oppenheimer/)),
    );
    await waitFor(() => expect(first.getByText(/that was the problem/)).toBeTruthy());

    const again = await renderWithProviders(<FeedScreen />);

    await waitFor(() => expect(again.getByText(/that was the problem/)).toBeTruthy());
  });

  it('draws no review area at all without a review', async () => {
    mockRows = [event('e1', 'title_ranked', OPPENHEIMER)];
    const view = await renderWithProviders(<FeedScreen />);
    await waitFor(() => expect(view.getByTestId('feed-card-artwork')).toBeTruthy());
    expect(view.queryByText(/Contains spoilers/)).toBeNull();
    expect(view.queryByLabelText(/Show the whole review/)).toBeNull();
  });
});

/**
 * **No latest-comment line on the card in this Preview** (founder, 2026-11-04). Five rounds
 * of independent review each found another ordering in which a preview could show a
 * withdrawn or blocked comment, so the line was taken out for this candidate. The card
 * keeps its comment count and Comment control; the conversation is the only place a
 * comment's words appear, read exactly as on 505ae33.
 */
describe('comments on the card', () => {
  it('draws no comment text and reads no thread from the Feed', async () => {
    mockRows = [event('e1', 'title_ranked', OPPENHEIMER)];
    mockRpc.activity_comment_counts = [{ feed_event_id: 'e1', comment_count: 2 }];
    mockRpc.activity_comments = [
      comment('c1', 'Top 3?? We need to talk.', '2026-11-04T10:09:00Z'),
    ];
    const view = await renderWithProviders(<FeedScreen />);
    await waitFor(() =>
      expect(view.getByLabelText(/^2 comments on Ada's activity/)).toBeTruthy(),
    );

    expect(view.queryByText(/We need to talk/)).toBeNull();
    expect(mockRpcCalls.some((call) => call.name === 'activity_comments')).toBe(false);
  });

  it('opens the conversation from Comment, where the words are read', async () => {
    mockRows = [event('e1', 'title_ranked', OPPENHEIMER)];
    mockRpc.activity_comment_counts = [{ feed_event_id: 'e1', comment_count: 1 }];
    mockRpc.activity_comments = [
      comment('c1', 'Top 3?? We need to talk.', '2026-11-04T10:09:00Z'),
    ];
    const view = await renderWithProviders(<FeedScreen />);
    fireEvent.press(await waitFor(() => view.getByTestId('feed-card-comment')));

    await waitFor(() => expect(view.getByPlaceholderText('Add a comment')).toBeTruthy());
    await waitFor(() => expect(view.getByText(/We need to talk/)).toBeTruthy());
  });
});

describe('the actions', () => {
  /**
   * **The server's refusal of a self-reaction, through the real writer** (20261110000100).
   * Dead-safe handling: self-reactions are allowed (founder, 2026-11-11) and a server with
   * 20261115000100 never refuses one, but one that has 20261110000100 alone does. The
   * reader is told plainly, nothing crashes, and the reactions are read again.
   */
  it('says a refused self-reaction calmly, and reads the reactions again', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    mockRows = [event('e1', 'title_ranked', OPPENHEIMER)];
    mockRpc.set_reaction = Object.assign(new Error('cannot react to your own activity'), {
      code: '42501',
    });
    const view = await renderWithProviders(<FeedScreen />);
    const like = await waitFor(() => view.getByTestId('feed-card-like'));
    const reads = mockFromCalls('reactions');

    fireEvent.press(like);

    await waitFor(() =>
      expect(alert).toHaveBeenCalledWith('You can’t react to your own post.'),
    );
    expect(alert).not.toHaveBeenCalledWith('Could not save your reaction', expect.anything());
    await waitFor(() => expect(mockFromCalls('reactions')).toBeGreaterThan(reads));
    // Still a Like to press, and nothing claims a reaction that was never stored.
    expect(view.getByTestId('feed-card-like')).toBeTruthy();
    if (HONEY_CINEMATIC) {
      const like = view.getByTestId('feed-card-like');
      expect(within(like).queryByText('Like')).toBeNull();
      expect(like.props.accessibilityLabel).toMatch(/^React to /);
      expect(like.props.accessibilityState).toMatchObject({ selected: false });
    } else {
      expect(within(view.getByTestId('feed-card-like')).getByText('Like')).toBeTruthy();
    }
    alert.mockRestore();
  });

  it('likes on a tap, and opens the six on a long press', async () => {
    mockRows = [event('e1', 'title_ranked', OPPENHEIMER)];
    const view = await renderWithProviders(<FeedScreen />);
    const like = await waitFor(() => view.getByTestId('feed-card-like'));

    fireEvent.press(like);
    await waitFor(() =>
      expect(mockRpcCalls.find((call) => call.name === 'set_reaction')?.args).toMatchObject({
        p_feed_event_id: 'e1',
        p_kind: 'love',
      }),
    );

    fireEvent(like, 'longPress');
    await waitFor(() => expect(view.getByLabelText('Laugh')).toBeTruthy());
  });

  /**
   * **Every selected state is its emoji and its word** (founder, nav cohesion sprint,
   * 2026-11-06), a Like included: ❤️ Liked, not a filled Maroon heart. The stored kinds
   * are unchanged — `love` and `moved` are drawn Liked and Sad.
   */
  it.each([
    ['love', '❤️', 'Liked'],
    ['agree', '👍', 'Agree'],
    ['disagree', '👎', 'Disagree'],
    ['funny', '😂', 'Laugh'],
    ['wow', '😮', 'Wow'],
    ['moved', '😢', 'Sad'],
  ])('draws the viewer’s %s as %s %s, in Maroon, and says so', async (kind, glyph, word) => {
    mockRows = [event('e1', 'title_ranked', OPPENHEIMER)];
    mockReactions = [
      {
        feed_event_id: 'e1',
        user_id: 'user-1',
        kind,
        profiles: { id: 'user-1', username: 'sai', display_name: 'Sai', avatar_path: null },
      },
    ];
    const view = await renderWithProviders(<FeedScreen />);

    const like = await waitFor(() => {
      const control = view.getByTestId('feed-card-like');
      if (HONEY_CINEMATIC) {
        expect(control.props.accessibilityState).toMatchObject({ selected: true });
        expect(within(control).queryByText(labelled(word))).toBeNull();
      } else {
        expect(within(control).getByText(labelled(word))).toBeTruthy();
      }
      return control;
    });
    if (HONEY_CINEMATIC) {
      expect(within(like).getByText(glyph)).toBeTruthy();
      for (const node of within(like).getAllByText(/^\(\d+\)$/)) {
        expect((StyleSheet.flatten(node.props.style) as TextStyle).color).toBe(theme.semantic.action);
      }
    } else {
      expect(within(like).getByText(glyph)).toBeTruthy();
      expect(
        (StyleSheet.flatten(within(like).getByText(labelled(word)).props.style) as TextStyle)
          .color,
      ).toBe(theme.semantic.action);
    }
    expect(like.props.accessibilityLabel).toMatch(new RegExp(`^${word}\\. You reacted to `));
    expect(like.props.accessibilityState).toMatchObject({ selected: true });
    expect(within(like).queryByText('Like')).toBeNull();
  });

  it('shows who reacted above the actions', async () => {
    mockRows = [event('e1', 'title_ranked', OPPENHEIMER)];
    mockReactions = [
      {
        feed_event_id: 'e1',
        user_id: 'theo',
        kind: 'love',
        profiles: { id: 'theo', username: 'theo', display_name: 'Theo', avatar_path: null },
      },
      {
        feed_event_id: 'e1',
        user_id: 'priya',
        kind: 'funny',
        profiles: { id: 'priya', username: 'priyan', display_name: 'Priya', avatar_path: null },
      },
    ];
    const view = await renderWithProviders(<FeedScreen />);
    // Mixed kinds, so "reacted" rather than "like this"; with nothing to rank them by,
    // the tie falls to the id, which is stable.
    await waitFor(() =>
      expect(view.getByLabelText('Priya and 1 other reacted. See who reacted.')).toBeTruthy(),
    );
  });

  /**
   * **One social area** (post-QA sprint 2, 2026-11-05): the summary, a hairline, then the
   * actions — on the card's gutters, with nothing drawn for a post nobody reacted to.
   */
  const reactor = (user: string, kind: string) => ({
    feed_event_id: 'e1',
    user_id: user,
    kind,
    profiles: { id: user, username: user, display_name: user.toUpperCase(), avatar_path: null },
  });

  it('draws no summary with no reactions, just the actions', async () => {
    mockRows = [event('e1', 'title_ranked', OPPENHEIMER)];
    const view = await renderWithProviders(<FeedScreen />);
    await waitFor(() => expect(view.getByTestId('feed-card-like')).toBeTruthy());
    expect(view.queryByTestId('feed-card-reactions')).toBeNull();
    expect(view.queryByText(/reactions?$/)).toBeNull();
    if (HONEY_CINEMATIC) {
      const like = view.getByTestId('feed-card-like');
      expect(view.queryByText('Like')).toBeNull();
      expect(like.props.accessibilityLabel).toMatch(/^React to /);
      expect(like.props.accessibilityState).toMatchObject({ selected: false });
    } else {
      expect(view.getByText('Like')).toBeTruthy();
    }
  });

  it('names the one person who reacted, with their glyph and no line under it', async () => {
    mockRows = [event('e1', 'title_ranked', OPPENHEIMER)];
    mockReactions = [reactor('theo', 'wow')];
    const view = await renderWithProviders(<FeedScreen />);
    const summary = await waitFor(() => view.getByTestId('feed-card-reactions'));
    expect(within(summary).getByText('THEO reacted')).toBeTruthy();
    expect(within(summary).getByText('😮', { includeHiddenElements: true })).toBeTruthy();
    expect(summary.props.accessibilityLabel).toBe('THEO reacted. See who reacted.');
    // The summary and the actions are one group: nothing is drawn between them.
    expect(view.queryByTestId('feed-card-social-divider')).toBeNull();
  });

  it('clusters up to three kinds and counts every reaction', async () => {
    mockRows = [event('e1', 'title_ranked', OPPENHEIMER)];
    mockReactions = [
      reactor('theo', 'love'),
      reactor('priya', 'love'),
      reactor('ana', 'funny'),
      reactor('raj', 'wow'),
      reactor('kim', 'moved'),
    ];
    const view = await renderWithProviders(<FeedScreen />);
    const summary = await waitFor(() => view.getByTestId('feed-card-reactions'));
    expect(within(summary).getByText('ANA and 4 others reacted')).toBeTruthy();
    const glyphs = within(summary)
      .getAllByText(/^(❤️|👍|👎|😂|😮|😢)$/, { includeHiddenElements: true })
      .map((node) => node.props.children);
    expect(glyphs).toHaveLength(3);
    // Most common first.
    expect(glyphs[0]).toBe('❤️');
  });

  it('leads with the reader’s own reaction and names it on the control', async () => {
    mockRows = [event('e1', 'title_ranked', OPPENHEIMER)];
    mockReactions = [
      reactor('theo', 'love'),
      reactor('priya', 'love'),
      reactor('user-1', 'wow'),
    ];
    const view = await renderWithProviders(<FeedScreen />);
    const summary = await waitFor(() => view.getByTestId('feed-card-reactions'));
    const glyphs = within(summary)
      .getAllByText(/^(❤️|👍|👎|😂|😮|😢)$/, { includeHiddenElements: true })
      .map((node) => node.props.children);
    expect(glyphs[0]).toBe('😮');
    expect(within(summary).getByText('You, PRIYA and 1 other reacted')).toBeTruthy();

    const like = view.getByTestId('feed-card-like');
    expect(like.props.accessibilityState).toMatchObject({ selected: true });
    if (HONEY_CINEMATIC) {
      expect(within(like).queryByText(labelled('Wow'))).toBeNull();
      expect(within(like).getByText('😮')).toBeTruthy();
      expect(like.props.accessibilityLabel).toMatch(/^Wow\. You reacted to /);
    } else {
      expect(within(like).getByText(labelled('Wow'))).toBeTruthy();
    }
    // Long press still opens the six to change it.
    fireEvent(like, 'longPress');
    await waitFor(() => expect(view.getByLabelText('Laugh')).toBeTruthy());
  });

  /**
   * **The refined card** (founder spec 2026-11-22, Concept B): each post is a subtle
   * surface, white on Paper with a 1pt hairline outline and the card radius, and no shadow.
   * Cream between two cards replaces the rule between two posts.
   */
  it('draws each post on its own subtle card, cream between them, no shadow', async () => {
    mockRows = [
      event('e1', 'title_ranked', OPPENHEIMER),
      event('e2', 'title_ranked', OPPENHEIMER),
    ];
    mockReactions = [reactor('theo', 'love')];
    const view = await renderWithProviders(<FeedScreen />);
    const cards = await waitFor(() => {
      const found = view.getAllByTestId('feed-card');
      expect(found).toHaveLength(2);
      return found;
    });
    const first = StyleSheet.flatten(cards[0]!.props.style);
    const card = StyleSheet.flatten(cards[1]!.props.style);
    expect(card).toMatchObject({
      backgroundColor: theme.surface.raised,
      borderColor: theme.border.hairline,
      borderWidth: 1,
      borderRadius: theme.radius.card,
      marginHorizontal: theme.layout.gutter,
      marginBottom: theme.space[3],
      paddingTop: theme.space[3],
      gap: theme.space[3],
    });
    // No lift: a change of surface and a very light line, never a shadow.
    expect(card.shadowOpacity ?? 0).toBe(0);
    expect(card.elevation ?? 0).toBe(0);
    // No rule of its own any more: the outline is the boundary.
    expect(card.borderBottomColor ?? card.borderColor).toBe(theme.border.hairline);
    // The first post's card starts 8pt under RECENT ACTIVITY, so heading to avatar is the
    // 20pt it was (8 + the 12pt inset); every later one starts at the cream between cards.
    expect(first.marginTop).toBe(theme.space[2]);
    expect((first.marginTop as number) + (first.paddingTop as number)).toBe(theme.space[5]);
    expect(card.marginTop ?? 0).toBe(0);
  });

  it('names the laughing reaction Laugh everywhere, and still stores it as funny', async () => {
    mockRows = [event('e1', 'title_ranked', OPPENHEIMER)];
    mockReactions = [reactor('user-1', 'funny')];
    const view = await renderWithProviders(<FeedScreen />);
    // Waits for the reaction itself, not just the card: the card draws before the
    // reactions read lands, and under load the label was asserted in between.
    if (HONEY_CINEMATIC) {
      await waitFor(() => {
        const like = view.getByTestId('feed-card-like');
        expect(like.props.accessibilityLabel).toMatch(/^Laugh\. You reacted to /);
        expect(within(like).queryByText(labelled('Laugh'))).toBeNull();
      });
    } else {
      await waitFor(() =>
        expect(
          within(view.getByTestId('feed-card-like')).getByText(labelled('Laugh')),
        ).toBeTruthy(),
      );
    }
    expect(view.queryByText('Funny')).toBeNull();
  });

  it('opens the list of who reacted from anywhere on the summary', async () => {
    mockRows = [event('e1', 'title_ranked', OPPENHEIMER)];
    mockReactions = [reactor('theo', 'love'), reactor('priya', 'funny')];
    const view = await renderWithProviders(<FeedScreen />);
    fireEvent.press(await waitFor(() => view.getByTestId('feed-card-reactions')));
    await waitFor(() =>
      expect(view.getByLabelText('THEO, Liked. Open their profile.')).toBeTruthy(),
    );
  });

  /**
   * Changed on 2026-11-19 (founder: consistent engagement on every Feed post). The actions
   * were content-sized targets spread edge to edge, each landing its icon on the gutter;
   * they are now equal columns across the card, which is what every other post type draws.
   */
  it('puts the summary on the card inset and spreads the three actions across it, 44pt each', async () => {
    mockRows = [event('e1', 'title_ranked', OPPENHEIMER)];
    mockReactions = [reactor('theo', 'love')];
    const view = await renderWithProviders(<FeedScreen />);
    const summary = await waitFor(() => view.getByTestId('feed-card-reactions-line'));
    expect(StyleSheet.flatten(summary.props.style).marginHorizontal).toBe(theme.space[3]);
    // No Save under the artwork since 2026-11-22: the reader's bookmark is on it.
    if (HONEY_CINEMATIC) {
      expect(
        within(view.getByTestId('feed-card-actions')).getByTestId('feed-card-save'),
      ).toBeTruthy();
      expect(view.getAllByTestId('feed-card-save')).toHaveLength(1);
      for (const id of ['feed-card-like', 'feed-card-comment', 'feed-card-save', 'feed-card-share']) {
        const style = StyleSheet.flatten(view.getByTestId(id).props.style);
        expect(style.minHeight).toBeGreaterThanOrEqual(44);
        expect(style.minWidth).toBeGreaterThanOrEqual(44);
        // P17: four equal cells, not four content-sized ones spread apart.
        expect(style).toMatchObject({ flexGrow: 1, flexShrink: 1, flexBasis: 0 });
      }
    } else {
      expect(
        within(view.getByTestId('feed-card-actions')).queryByTestId('feed-card-save'),
      ).toBeNull();
      for (const id of ['feed-card-like', 'feed-card-comment', 'feed-card-share']) {
        const style = StyleSheet.flatten(view.getByTestId(id).props.style);
        expect(style.minHeight).toBeGreaterThanOrEqual(44);
        expect(style.minWidth).toBeGreaterThanOrEqual(44);
        // Sized to its words, never a third of the row (founder, 2026-11-23: nothing cut off).
        expect(style.flexGrow).toBe(0);
      }
    }
    const row = StyleSheet.flatten(view.getByTestId('feed-card-actions').props.style);
    expect(row).toMatchObject(
      HONEY_CINEMATIC
        ? // P17: four equal cells across the card, 4pt in from its edge.
          { flexDirection: 'row', paddingHorizontal: theme.space[1] }
        : { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: theme.space[3] },
    );
    if (HONEY_CINEMATIC) expect(row.justifyContent).toBeUndefined();
  });

  it('saves to the watchlist and shares into Recommend', async () => {
    mockRows = [event('e1', 'watchlist_added', OPPENHEIMER)];
    const view = await renderWithProviders(<FeedScreen />);
    await waitFor(() => expect(view.getByTestId('feed-card-save')).toBeTruthy());

    expect(textOf(view.toJSON())).toContain('to their watchlist');
    // A watchlist add states no score.
    expect(view.queryByTestId('feed-card-score')).toBeNull();

    fireEvent.press(view.getByTestId('feed-card-save'));
    await waitFor(() =>
      expect(mockRpcCalls.find((call) => call.name === 'set_watchlist')?.args).toMatchObject({
        p_media_item_id: 'film-e1',
        p_present: true,
      }),
    );

    expect(view.getByTestId('feed-card-share')).toBeTruthy();
  });

  /**
   * Changed on 2026-11-22 (founder): the reader's own bookmark is on every title's artwork,
   * their own posts included, since any title can be watchlisted. It sits top-right, the
   * author's score keeps bottom-right, and it is a 44pt target that never opens the title.
   */
  it('puts the reader’s bookmark on the artwork, on their own activity too', async () => {
    mockRows = [
      event('e1', 'title_ranked', OPPENHEIMER, {
        actor: 'user-1',
        username: 'sai',
        name: 'Sai',
      }),
    ];
    const view = await renderWithProviders(<FeedScreen />);
    const save = await waitFor(() => view.getByTestId('feed-card-save'));
    expect(save.props.accessibilityLabel).toBe('Add Oppenheimer to your watchlist');
    expect(save.props.accessibilityState).toMatchObject({ selected: false });
    if (HONEY_CINEMATIC) {
      expect(
        within(view.getByTestId('feed-card-actions')).queryAllByTestId('feed-card-save'),
      ).toHaveLength(1);
      const box = StyleSheet.flatten(save.props.style);
      expect(box.minWidth).toBeGreaterThanOrEqual(44);
      expect(box.minHeight).toBeGreaterThanOrEqual(44);
    } else {
      const box = StyleSheet.flatten(save.props.style);
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
    }
    fireEvent.press(save);
    await waitFor(() =>
      expect(mockRpcCalls.find((call) => call.name === 'set_watchlist')?.args).toMatchObject({
        p_media_item_id: 'film-e1',
        p_present: true,
      }),
    );
    expect(mockPush).not.toHaveBeenCalled();
  });

  /**
   * **You can react to your own post** (founder, 2026-11-11; 20261115000100). On the
   * reader's own post the Like is drawn as on any other, a reaction saves through the
   * ordinary writer with no alert, and it is counted and named the ordinary way.
   */
  describe('on the reader’s own post', () => {
    const own = () =>
      event('e1', 'title_ranked', OPPENHEIMER, {
        actor: 'user-1',
        username: 'sai',
        name: 'Sai',
      });

    it('offers the Like, and draws no summary when nobody has reacted', async () => {
      mockRows = [own()];
      const view = await renderWithProviders(<FeedScreen />);
      const like = await waitFor(() => view.getByTestId('feed-card-like'));
      if (HONEY_CINEMATIC) {
        expect(within(like).queryByText('Like')).toBeNull();
        expect(like.props.accessibilityLabel).toMatch(/^React to /);
        expect(like.props.accessibilityState).toMatchObject({ selected: false });
      } else {
        expect(within(like).getByText('Like')).toBeTruthy();
      }
      expect(view.queryByTestId('feed-card-reactions')).toBeNull();
    });

    it('saves the reader’s reaction, with no alert, and counts and names it', async () => {
      const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
      mockRows = [own()];
      mockReactions = [reactor('priya', 'love')];
      const view = await renderWithProviders(<FeedScreen />);
      await waitFor(() =>
        expect(view.getByLabelText('PRIYA likes this. See who reacted.')).toBeTruthy(),
      );

      // The server's answer to the next read; `useSetReaction` invalidates, so it is read.
      mockReactions = [reactor('priya', 'love'), reactor('user-1', 'love')];
      fireEvent.press(view.getByTestId('feed-card-like'));

      await waitFor(() =>
        expect(view.getByLabelText('You and PRIYA like this. See who reacted.')).toBeTruthy(),
      );
      expect(mockRpcCalls.find((call) => call.name === 'set_reaction')?.args).toMatchObject({
        p_feed_event_id: 'e1',
        p_kind: 'love',
      });
      if (HONEY_CINEMATIC) {
        const liked = view.getByTestId('feed-card-like');
        expect(within(liked).queryByText(labelled('Liked'))).toBeNull();
        expect(liked.props.accessibilityLabel).toMatch(/^Liked\. You reacted to /);
        expect(liked.props.accessibilityState).toMatchObject({ selected: true });
      } else {
        expect(
          within(view.getByTestId('feed-card-like')).getByText(labelled('Liked')),
        ).toBeTruthy();
      }
      expect(alert).not.toHaveBeenCalled();
      alert.mockRestore();
    });

    it('offers the picker on a long press', async () => {
      mockRows = [own()];
      const view = await renderWithProviders(<FeedScreen />);
      const like = await waitFor(() => view.getByTestId('feed-card-like'));
      expect(view.queryByLabelText(/Wow/)).toBeNull();
      fireEvent(like, 'longPress');
      await waitFor(() => expect(view.getByLabelText(/Wow/)).toBeTruthy());
    });

    it('counts and names a self-reaction from before the rule, and lists it', async () => {
      mockRows = [own()];
      mockReactions = [reactor('user-1', 'love'), reactor('priya', 'love')];
      const view = await renderWithProviders(<FeedScreen />);
      const summary = await waitFor(() =>
        view.getByLabelText('You and PRIYA like this. See who reacted.'),
      );
      if (HONEY_CINEMATIC) {
        const liked = view.getByTestId('feed-card-like');
        expect(within(liked).queryByText(labelled('Liked'))).toBeNull();
        expect(liked.props.accessibilityLabel).toMatch(/^Liked\. You reacted to /);
        expect(liked.props.accessibilityState).toMatchObject({ selected: true });
      } else {
        expect(
          within(view.getByTestId('feed-card-like')).getByText(labelled('Liked')),
        ).toBeTruthy();
      }
      fireEvent.press(summary);
      await waitFor(() =>
        expect(view.getByLabelText('PRIYA, Liked. Open their profile.')).toBeTruthy(),
      );
    });
  });

  it('says "like this" only when every reaction is a like', async () => {
    mockRows = [event('e1', 'title_ranked', OPPENHEIMER)];
    mockReactions = [reactor('theo', 'love'), reactor('priya', 'love'), reactor('ana', 'love')];
    const view = await renderWithProviders(<FeedScreen />);
    await waitFor(() =>
      expect(view.getByLabelText('ANA and 2 others like this. See who reacted.')).toBeTruthy(),
    );
  });

  it('draws the Like the same size whether it is set or not', async () => {
    mockRows = [
      event('e1', 'title_ranked', OPPENHEIMER),
      event('e2', 'title_ranked', OPPENHEIMER),
    ];
    mockReactions = [reactor('user-1', 'wow')];
    const view = await renderWithProviders(<FeedScreen />);
    const [set, unset] = await waitFor(() => {
      const likes = view.getAllByTestId('feed-card-like');
      if (HONEY_CINEMATIC) {
        expect(likes[0]!.props.accessibilityState).toMatchObject({ selected: true });
        expect(likes[1]!.props.accessibilityState).toMatchObject({ selected: false });
        expect(within(likes[0]!).queryByText(labelled('Wow'))).toBeNull();
        expect(within(likes[1]!).queryByText('Like')).toBeNull();
      } else {
        expect(within(likes[0]!).getByText(labelled('Wow'))).toBeTruthy();
        expect(within(likes[1]!).getByText('Like')).toBeTruthy();
      }
      return likes;
    });
    const slot = (like: typeof set) =>
      StyleSheet.flatten(within(like!).getByTestId('reaction-slot').props.style);

    expect(slot(set)).toEqual(slot(unset));
    expect(slot(unset).width).toBe(theme.layout.icon.sm);
  });

  it('names the reader once their reaction is saved and the read comes back', async () => {
    mockRows = [event('e1', 'title_ranked', OPPENHEIMER)];
    mockReactions = [reactor('theo', 'love')];
    const view = await renderWithProviders(<FeedScreen />);
    await waitFor(() =>
      expect(view.getByLabelText('THEO likes this. See who reacted.')).toBeTruthy(),
    );

    // The server's answer to the next read; `useSetReaction` invalidates, so it is read.
    mockReactions = [reactor('theo', 'love'), reactor('user-1', 'love')];
    fireEvent.press(view.getByTestId('feed-card-like'));
    await waitFor(() =>
      expect(view.getByLabelText('You and THEO like this. See who reacted.')).toBeTruthy(),
    );

    mockReactions = [reactor('theo', 'love')];
    fireEvent.press(view.getByTestId('feed-card-like'));
    await waitFor(() =>
      expect(view.getByLabelText('THEO likes this. See who reacted.')).toBeTruthy(),
    );
  });

  it('opens the title from the artwork', async () => {
    mockRows = [event('e1', 'title_ranked', OPPENHEIMER)];
    const view = await renderWithProviders(<FeedScreen />);
    fireEvent.press(await waitFor(() => view.getByTestId('feed-card-artwork')));
    expect(mockPush).toHaveBeenCalledWith('/title/film-e1');
  });
});

it('never truncates the sentence that holds a sitting’s “and N more”', async () => {
  mockRows = [
    event(
      'e1',
      'ranking_batch',
      {
        kind: 'movie',
        title: 'Keep Your Hands Off Eizouken! The Extended Edition',
        poster_path: '/k.jpg',
      },
      {
        name: 'Suraj Kandukuri',
        payload: { count: 3, sitting: 's-1' },
      },
    ),
  ];
  const view = await renderWithProviders(<FeedScreen />);
  const more = await waitFor(() => view.getByText('2 more'));
  // Every Text between the control and the card: none may clamp lines.
  type Node = { props?: Record<string, unknown>; parent?: Node | null };
  let node: Node | null = more as unknown as Node;
  while (node && node.props?.testID !== 'feed-scroll') {
    expect(node.props?.numberOfLines).toBeUndefined();
    node = node.parent ?? null;
  }
});

it('keeps the feed’s order, and awards keep their compact row', async () => {
  mockRows = [
    event('e1', 'title_ranked', OPPENHEIMER, { at: '2026-11-04T12:00:00Z' }),
    event('e2', 'award_earned', null, {
      at: '2026-11-04T11:00:00Z',
      payload: {
        award: 'movie-muncher',
        tier: 'bronze',
        award_name: 'Movie Muncher',
        tier_label: 'Bronze',
      },
    }),
    event(
      'e3',
      'watchlist_added',
      { kind: 'movie', title: 'Whiplash', poster_path: '/whip.jpg' },
      { at: '2026-11-04T10:00:00Z' },
    ),
  ];
  const view = await renderWithProviders(<FeedScreen />);
  await waitFor(() => expect(view.getAllByTestId('feed-card-artwork')).toHaveLength(2));

  const said = textOf(view.toJSON());
  expect(said.indexOf('Oppenheimer')).toBeLessThan(said.indexOf('earned the'));
  expect(said.indexOf('earned the')).toBeLessThan(said.indexOf('Whiplash'));
  // One activity, one card: nothing doubled.
  expect(
    within(view.getByTestId('feed-scroll')).getAllByLabelText(/^Oppenheimer, 2023/),
  ).toHaveLength(1);
});
