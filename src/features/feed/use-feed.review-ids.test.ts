import { applyWatchReviews, attachNotes, type FeedItem } from './use-feed';

jest.mock('@/lib/supabase', () => ({
  supabase: { rpc: (...args: unknown[]) => mockRpc(...args) },
}));

const mockRpc = jest.fn();

/**
 * **The Feed keeps the name of the review it shows** (B1225).
 *
 * A remembered reveal is about one review, and every other surface — the title page, a
 * profile — reads a review by its own id: `user_media.id` for the title's review,
 * `watch_events.id` for one viewing's. The Feed's adapter used to keep the words and
 * drop the id, so the same review could not be recognised from one screen to the next.
 * The id must also go wherever the words go: a post's name is the name of the review it
 * actually shows, never one it was offered and did not take.
 */

const post = (id: string, overrides: Partial<FeedItem> = {}) =>
  ({
    id,
    actorId: 'author',
    mediaItemId: 'film-1',
    isRewatch: false,
    note: null,
    ...overrides,
  }) as FeedItem;

beforeEach(() => {
  mockRpc.mockReset();
});

describe('the title review on a post', () => {
  it('is named by its user_media id', async () => {
    mockRpc.mockResolvedValue({
      data: [
        {
          id: 'um-1',
          user_id: 'author',
          media_item_id: 'film-1',
          note: 'The top falls.',
          has_spoilers: true,
        },
      ],
      error: null,
    });
    const items = [post('post-1')];

    await attachNotes(items);

    expect(items[0]!.note).toEqual({ text: 'The top falls.', hasSpoilers: true });
    expect(items[0]!.noteId).toBe('um-1');
  });

  it('goes unnamed, and is never given a neighbour’s name, when the server sends none', async () => {
    mockRpc.mockResolvedValue({
      data: [
        { user_id: 'author', media_item_id: 'film-1', note: 'No id here.', has_spoilers: true },
      ],
      error: null,
    });
    const items = [post('post-1', { noteId: 'stale' })];

    await attachNotes(items);

    expect(items[0]!.note?.text).toBe('No id here.');
    expect(items[0]!.noteId).toBeUndefined();
  });
});

describe('one viewing’s review on a post', () => {
  it('is named by its watch_events id, so two viewings in the same words are two reviews', () => {
    const items = [post('post-1', { isRewatch: true }), post('post-2', { isRewatch: true })];

    applyWatchReviews(items, [
      { event_id: 'post-1', watch_event_id: 'w-1', note: 'Same words.', has_spoilers: true },
      { event_id: 'post-2', watch_event_id: 'w-2', note: 'Same words.', has_spoilers: true },
    ]);

    expect(items.map((item) => item.note?.text)).toEqual(['Same words.', 'Same words.']);
    expect(items.map((item) => item.noteId)).toEqual(['w-1', 'w-2']);
  });

  it('replaces the title review’s name along with its words on a rewatch post', () => {
    const items = [
      post('post-2', {
        isRewatch: true,
        note: { text: 'Title review.', hasSpoilers: false },
        noteId: 'um-1',
      }),
    ];

    applyWatchReviews(items, [
      { event_id: 'post-2', watch_event_id: 'w-2', note: 'Second time.', has_spoilers: true },
    ]);

    expect(items[0]!.note).toEqual({ text: 'Second time.', hasSpoilers: true });
    expect(items[0]!.noteId).toBe('w-2');
  });

  it('leaves a first post that keeps the title review with that review’s name', () => {
    const items = [
      post('post-1', { note: { text: 'Title review.', hasSpoilers: true }, noteId: 'um-1' }),
    ];

    applyWatchReviews(items, [
      { event_id: 'post-1', watch_event_id: 'w-1', note: 'First viewing.', has_spoilers: false },
    ]);

    expect(items[0]!.note?.text).toBe('Title review.');
    expect(items[0]!.noteId).toBe('um-1');
  });
});
