import { onlineManager } from '@tanstack/react-query';
import { act, fireEvent, waitFor, within } from '@testing-library/react-native';
import { Pressable, Text as RNText, View } from 'react-native';
import { establishedVisibility } from '@/features/profile/use-profile-visibility';
import { useAccountWrites } from '@/features/settings/use-account';
import { renderWithProviders } from '@/test-utils/render';
import { REVIEW_AUDIENCE, WatchWriting } from './WatchWriting';

/**
 * The author, and the one read the review editor's audience line depends on.
 *
 * `mockVisibility` is what `profiles.visibility` answers for the author: a value, `'fail'`
 * for a read that errors, or `'hang'` for one that has not come back. `set_profile_visibility`
 * changes it the way the server would, so the real `useAccountWrites().setVisibility` (with
 * its real invalidation) is what moves the line, not a hand-written cache edit.
 */
let mockAuth: { status: 'ready'; profile: { id: string } } | { status: 'loading' } = {
  status: 'ready',
  profile: { id: 'author-1' },
};
let mockVisibility: 'public' | 'private' | 'fail' | 'hang' = 'public';
const mockVisibilityReads: string[] = [];

jest.mock('@/features/auth', () => ({
  useAuth: () => mockAuth,
}));

jest.mock('@/lib/supabase', () => ({
  supabase: {
    from: (table: string) => {
      const chain = {
        select: () => chain,
        eq: (_column: string, id: string) => {
          mockVisibilityReads.push(`${table}:${id}`);
          return chain;
        },
        single: () => {
          if (mockVisibility === 'hang') return new Promise(() => {});
          if (mockVisibility === 'fail')
            return Promise.resolve({
              data: null,
              error: { code: '08006', message: 'offline' },
            });
          return Promise.resolve({ data: { visibility: mockVisibility }, error: null });
        },
      };
      return chain;
    },
    rpc: (name: string, args: { p_visibility?: 'public' | 'private' }) => {
      if (name === 'set_profile_visibility' && args.p_visibility)
        mockVisibility = args.p_visibility;
      return Promise.resolve({ data: null, error: null });
    },
  },
  startSessionRefresh: () => () => {},
}));

let issued = 0;
jest.mock('expo-crypto', () => ({ randomUUID: () => `op-${(issued += 1)}` }));

beforeEach(() => {
  mockAuth = { status: 'ready', profile: { id: 'author-1' } };
  mockVisibility = 'public';
  mockVisibilityReads.length = 0;
});

/** Every node in document order, so "below" and "above" are checked rather than assumed. */
type Node = NonNullable<Awaited<ReturnType<typeof renderWithProviders>>['root']>;
function order(root: Node): Node[] {
  const out: Node[] = [];
  const walk = (node: Node) => {
    out.push(node);
    for (const child of node.children) if (typeof child !== 'string') walk(child);
  };
  walk(root);
  return out;
}
const before = (all: Node[], a: Node, b: Node) => all.indexOf(a) < all.indexOf(b);

it('pairs a one-line spoiler toggle with Save without losing the flag', async () => {
  const save = jest.fn();
  const view = await renderWithProviders(
    <WatchWriting note="A classic." visibility="public" spoilers={false} start onSave={save} />,
  );
  expect(view.getByTestId('writing-actions')).toHaveStyle({
    flexDirection: 'row',
    flexWrap: 'wrap',
  });
  expect(view.getByText('Spoilers')).toHaveProp('numberOfLines', 1);
  expect(view.getByText('Save review')).toHaveProp('numberOfLines', 1);
  await fireEvent.press(view.getByLabelText('Contains spoilers'));
  await fireEvent.press(view.getByText('Save review'));
  expect(save).toHaveBeenCalledWith({
    note: 'A classic.',
    visibility: 'public',
    spoilers: true,
  });
});

describe('the review editor', () => {
  it.each([['First watch'], ['This watch'], ['Rewatch · 12 Mar 2026']])(
    'goes from the header straight to the text with no %s line above it',
    async (context) => {
      const view = await renderWithProviders(
        <WatchWriting
          note=""
          visibility="public"
          spoilers={false}
          start
          context={context}
          onSave={jest.fn()}
        />,
      );
      await waitFor(() => expect(view.getByText(REVIEW_AUDIENCE.public)).toBeTruthy());

      expect(view.getAllByText('Write a review').length).toBeGreaterThan(0);
      expect(view.getByLabelText('Close editor')).toBeTruthy();
      expect(view.queryByText(context)).toBeNull();
      // The two-sentence paragraph is gone; the one line below the input replaces it.
      expect(view.queryByText(/can read reviews on public profiles/)).toBeNull();
      expect(view.queryByText(/only approved followers can read them/)).toBeNull();

      const all = order(view.root!);
      const header = view.getByRole('header');
      const close = view.getByLabelText('Close editor');
      const input = view.getByLabelText('bingd review');
      const hint = view.getByTestId('review-audience');
      const actions = view.getByTestId('writing-actions');
      expect(before(all, header, input)).toBe(true);
      expect(before(all, close, input)).toBe(true);
      expect(before(all, input, hint)).toBe(true);
      expect(before(all, hint, actions)).toBe(true);

      // Header row, then the input: the only words in between are Close.
      const between = all
        .slice(all.indexOf(header) + 1, all.indexOf(input))
        .filter((node) => String(node.type) === 'Text' && typeof node.children[0] === 'string')
        .map((node) => node.children.join(''));
      expect(between.filter((words) => words !== 'Write a review')).toEqual(['Close']);
    },
  );

  it('says anyone on bingd can read it when the author is public', async () => {
    const view = await renderWithProviders(
      <WatchWriting note="" visibility="public" spoilers={false} start onSave={jest.fn()} />,
    );
    const hint = await waitFor(() => view.getByText(REVIEW_AUDIENCE.public));
    expect(view.getByTestId('review-audience')).toHaveProp(
      'accessibilityLabel',
      'Who can read this review: Anyone on bingd',
    );
    // A statement, not a control: nothing to press, and no button role.
    expect(view.getByTestId('review-audience').props.accessibilityRole).toBeUndefined();
    expect(view.getByTestId('review-audience').props.onPress).toBeUndefined();
    expect(hint).toBeTruthy();
    expect(mockVisibilityReads).toEqual(['profiles:author-1']);
  });

  it('says approved followers only when the author is private', async () => {
    mockVisibility = 'private';
    const view = await renderWithProviders(
      <WatchWriting note="" visibility="public" spoilers={false} start onSave={jest.fn()} />,
    );
    await waitFor(() => expect(view.getByText(REVIEW_AUDIENCE.private)).toBeTruthy());
    expect(view.queryByText(REVIEW_AUDIENCE.public)).toBeNull();
  });

  it.each([
    ['still loading', () => (mockVisibility = 'hang')],
    ['the read failed', () => (mockVisibility = 'fail')],
    ['the session is not ready', () => (mockAuth = { status: 'loading' })],
  ])('never guesses while %s', async (_case, arrange) => {
    arrange();
    const view = await renderWithProviders(
      <WatchWriting note="" visibility="public" spoilers={false} start onSave={jest.fn()} />,
    );
    // Give a failure the chance to land before asserting it still says neither.
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(view.getByText(REVIEW_AUDIENCE.unknown)).toBeTruthy();
    expect(view.queryByText(REVIEW_AUDIENCE.public)).toBeNull();
    expect(view.queryByText(REVIEW_AUDIENCE.private)).toBeNull();
  });

  /**
   * **A refresh that cannot run is not an answer** (2026-12-31 review). Offline, a refresh
   * is *paused* rather than fetching, so a check on `isFetching` alone let a value that had
   * just been invalidated — a privacy change made in Settings — stand as the audience.
   */
  describe('offline', () => {
    afterEach(async () => {
      await act(async () => onlineManager.setOnline(true));
    });

    it('says it depends while the refresh after a change is paused, then says the new audience', async () => {
      const view = await renderWithProviders(
        <WatchWriting note="" visibility="public" spoilers={false} start onSave={jest.fn()} />,
      );
      await waitFor(() => expect(view.getByText(REVIEW_AUDIENCE.public)).toBeTruthy());

      await act(async () => onlineManager.setOnline(false));
      mockVisibility = 'private';
      // What `setVisibility` does after its write; not awaited, since it cannot finish offline.
      await act(async () => {
        void view.client.invalidateQueries({ queryKey: ['profile'] });
      });

      expect(view.client.getQueryState(['profile', 'author-1', 'visibility'])?.fetchStatus).toBe(
        'paused',
      );
      // TanStack batches its notifications onto the next tick.
      await waitFor(() => expect(view.getByText(REVIEW_AUDIENCE.unknown)).toBeTruthy());
      expect(view.queryByText(REVIEW_AUDIENCE.public)).toBeNull();

      await act(async () => onlineManager.setOnline(true));
      await waitFor(() => expect(view.getByText(REVIEW_AUDIENCE.private)).toBeTruthy());
    });

    it('says it depends when it opens offline over an old answer', async () => {
      const view = await renderWithProviders(
        <WatchWriting note="" visibility="public" spoilers={false} onSave={jest.fn()} />,
      );
      // An answer read earlier, by Settings say, and stale by the time the editor opens.
      view.client.setQueryData(['profile', 'author-1', 'visibility'], 'public');
      await act(async () => onlineManager.setOnline(false));

      await fireEvent.press(view.getByLabelText('bingd review'));

      expect(view.getByText(REVIEW_AUDIENCE.unknown)).toBeTruthy();
      expect(view.queryByText(REVIEW_AUDIENCE.public)).toBeNull();
      expect(mockVisibilityReads).toEqual([]);
    });
  });

  it('only calls an audience established when nothing is waiting to replace it', () => {
    const at = (over: Partial<Parameters<typeof establishedVisibility>[0]>) =>
      establishedVisibility({
        isSuccess: true,
        isStale: false,
        fetchStatus: 'idle',
        data: 'public',
        ...over,
      });
    expect(at({})).toBe('public');
    // Fresh and unchallenged stays current even offline: nothing is waiting to replace it.
    expect(at({ fetchStatus: 'paused' })).toBe('public');
    expect(at({ isStale: true })).toBe('public');
    expect(at({ isStale: true, fetchStatus: 'fetching' })).toBeNull();
    expect(at({ isStale: true, fetchStatus: 'paused' })).toBeNull();
    expect(at({ isSuccess: false, data: undefined })).toBeNull();
  });

  it('shows a privacy change made in Settings the next time it opens, without signing out', async () => {
    /** The editor's entry row beside the real Settings writer, in one query client. */
    function Harness() {
      const { setVisibility } = useAccountWrites();
      return (
        <View>
          <WatchWriting note="" visibility="public" spoilers={false} onSave={jest.fn()} />
          <Pressable
            accessibilityLabel="Go private"
            onPress={() => void setVisibility('private')}
          >
            <RNText>Go private</RNText>
          </Pressable>
        </View>
      );
    }
    const view = await renderWithProviders(<Harness />);

    await fireEvent.press(view.getByLabelText('bingd review'));
    await waitFor(() => expect(view.getByText(REVIEW_AUDIENCE.public)).toBeTruthy());
    await fireEvent.press(view.getByLabelText('Close editor'));
    expect(view.queryByTestId('review-audience')).toBeNull();

    await fireEvent.press(view.getByLabelText('Go private'));
    await fireEvent.press(view.getByLabelText('bingd review'));
    await waitFor(() => expect(view.getByText(REVIEW_AUDIENCE.private)).toBeTruthy());
    expect(view.queryByText(REVIEW_AUDIENCE.public)).toBeNull();
  });

  it('keeps the review and the private note apart, each with its own spoiler flag', async () => {
    const save = jest.fn();
    const view = await renderWithProviders(
      <WatchWriting
        note="Public words."
        memory="Only mine."
        visibility="public"
        spoilers
        onSave={save}
      />,
    );
    await fireEvent.press(view.getByLabelText('bingd review'));
    expect(view.getByDisplayValue('Public words.')).toBeTruthy();
    expect(view.queryByDisplayValue('Only mine.')).toBeNull();
    expect(view.getByLabelText('Contains spoilers')).toHaveProp('accessibilityState', {
      checked: true,
    });
    await fireEvent.changeText(view.getByDisplayValue('Public words.'), 'Edited review.');
    await fireEvent.press(view.getByText('Save review'));
    expect(save).toHaveBeenLastCalledWith(
      expect.objectContaining({ note: 'Edited review.', visibility: 'public', spoilers: true }),
    );
    expect(save.mock.calls[0][0]).toMatchObject({ memory: 'Only mine.' });
  });
});

describe('the private note', () => {
  it('keeps its watch context and has no audience line', async () => {
    const view = await renderWithProviders(
      <WatchWriting
        note=""
        visibility="private"
        spoilers={false}
        start
        context="This watch"
        onSave={jest.fn()}
      />,
    );
    expect(view.getAllByText('Private note').length).toBeGreaterThan(0);
    expect(view.getByText('This watch')).toBeTruthy();
    expect(view.queryByTestId('review-audience')).toBeNull();
    expect(view.queryByLabelText('Contains spoilers')).toBeNull();
    expect(view.getByText('Save private note')).toBeTruthy();
    // No read for a text nobody else can see.
    expect(mockVisibilityReads).toEqual([]);
  });

  it('opens from its own row with its own text, and the hint never follows it there', async () => {
    const view = await renderWithProviders(
      <WatchWriting
        note="Public words."
        memory="Only mine."
        visibility="public"
        spoilers={false}
        context="First watch"
        onSave={jest.fn()}
      />,
    );
    await fireEvent.press(view.getByLabelText('Private note'));
    const sheet = view.getByDisplayValue('Only mine.');
    expect(sheet).toBeTruthy();
    expect(view.getByText('First watch')).toBeTruthy();
    expect(view.queryByTestId('review-audience')).toBeNull();
    expect(
      within(view.getByTestId('writing-actions')).getByText('Save private note'),
    ).toBeTruthy();
  });
});
