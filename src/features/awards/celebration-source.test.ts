import { QueryClient } from '@tanstack/react-query';
import { celebrationPostersQuery, needsAwardFacts } from './celebration-source';

const mockFrom = jest.fn();
jest.mock('@/lib/supabase', () => ({ supabase: { from: (table: string) => mockFrom(table) } }));

it('uses the small wall query for Replay and the full breakdown for mixed sets', () => {
  expect(needsAwardFacts(['play-it-again'])).toBe(false);
  expect(needsAwardFacts(['quick-flick', 'animated-comedy', 'reels-2000'])).toBe(false);
  expect(needsAwardFacts(['play-it-again', 'movie-muncher'])).toBe(true);
  expect(needsAwardFacts(['season-ticket'])).toBe(true);
});

it('prefetches once for an owner and omits private notes, friends and missing posters', async () => {
  const query = {
    select: jest.fn().mockReturnThis(),
    eq: jest.fn().mockReturnThis(),
    order: jest.fn().mockReturnThis(),
    limit: jest.fn().mockResolvedValue({
      data: [
        {
          media_item_id: 'a',
          watched_on: '2026-12-28',
          media_items: { kind: 'movie', poster_path: '/a.jpg' },
        },
        { media_item_id: 'b', watched_on: null, media_items: null },
      ],
      error: null,
    }),
  };
  mockFrom.mockReturnValue(query);
  const client = new QueryClient();
  await client.prefetchQuery(celebrationPostersQuery('owner'));
  expect(await client.fetchQuery(celebrationPostersQuery('owner'))).toEqual([
    { mediaItemId: 'a', watchedOn: '2026-12-28', posterPath: '/a.jpg' },
  ]);
  expect(mockFrom).toHaveBeenCalledTimes(1);
  expect(mockFrom).toHaveBeenCalledWith('user_media');
  expect(query.eq).toHaveBeenCalledWith('user_id', 'owner');
  expect(query.select).toHaveBeenCalledWith(
    'media_item_id, watched_on, media_items(kind, poster_path)',
  );
  expect(client.getQueryData(celebrationPostersQuery('other').queryKey)).toBeUndefined();
  client.clear();
});
