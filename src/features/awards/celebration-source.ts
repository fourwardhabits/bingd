import { after, readAllByKey } from '@/lib/read-all';
import { supabase } from '@/lib/supabase';
import { AWARD_TRACKS } from './tracks';

// Older tracks support a full "See titles" breakdown. The other celebrations
// only use the collection for their backdrop, so skip unrelated social queries.
export function needsAwardFacts(keys: readonly string[]) {
  return keys.some(
    (key) => key === 'season-ticket' || AWARD_TRACKS.some((track) => track.key === key),
  );
}

type WallRow = {
  media_item_id: string;
  watched_on: string | null;
  media_items: { kind: string; poster_path: string | null } | null;
};

export function celebrationPostersQuery(owner: string) {
  return {
    queryKey: ['awards', owner, owner, 'celebration-posters'],
    staleTime: 60_000,
    queryFn: async () => {
      const result = await readAllByKey<WallRow>(
        (cursor, limit) =>
          after(
            supabase
              .from('user_media')
              .select('media_item_id, watched_on, media_items(kind, poster_path)')
              .eq('user_id', owner),
            'media_item_id',
            cursor,
          )
            .order('media_item_id', { ascending: true })
            .limit(limit),
        (row) => [row.media_item_id],
      );
      if (result.error) throw result.error;
      return (result.data ?? []).flatMap((row) => {
        const media = row.media_items;
        if (!media?.poster_path || (media.kind !== 'movie' && media.kind !== 'season'))
          return [];
        return [
          {
            mediaItemId: row.media_item_id,
            watchedOn: row.watched_on,
            posterPath: media.poster_path,
          },
        ];
      });
    },
  };
}
