import { useQuery } from '@tanstack/react-query';

import { avatarUri } from '@/lib/images';
import { compactName } from '@/lib/titles';
import { queryKeys } from '@/lib/query';
import { supabase } from '@/lib/supabase';

import type { ProfileSocialLinks } from './social-links';

/**
 * The columns, as one string literal.
 *
 * Not assembled with `+`, and not a template: `supabase-js` parses the select list at
 * the *type* level, so a concatenation widens to `string`, the parse fails, and the row
 * comes back as `GenericStringError` — every field read off it then being an error whose
 * message says nothing about the cause.
 */
const PUBLIC_PROFILE_COLUMNS =
  'id, username, display_name, bio, avatar_path, created_at, link_instagram, link_tiktok, link_youtube, link_x, link_website';

export type PublicProfile = {
  id: string;
  username: string;
  name: string;
  /** The line they wrote about themselves, under the handle. Null until they do. */
  bio: string | null;
  avatarUri: string | null;
  memberSince: string | null;
  followers: number;
  following: number;
  /** Ranked titles only, for the Taste Match line. Not what the stat row shows. */
  rankedMovies: number;
  rankedSeasons: number;
  /** The stat row's Movies and TV: the watched collection, imports included. */
  watchedMovies: number;
  watchedSeasons: number;
  /**
   * The five optional links, drawn as icons under the handle (20260921000100).
   *
   * Read from `public_profiles` with the bio and through the same gate, which is the
   * whole of the privacy rule for them: this hook adds no visibility logic of its own,
   * and a private account the viewer may not read does not return a row at all. All
   * five are null for every account that existed before the migration.
   */
  socialLinks: ProfileSocialLinks;
};

/**
 * The stat row's Movies and TV: the watched collection, imported history included.
 *
 * **Not the ranked count** (founder, 2026-09-12). A Letterboxd import brings a history in
 * without ranking any of it, and a profile that said "Movies: 5" beside twenty-five watched
 * films was misreporting the account. `profile_title_counts` counts distinct watched titles
 * united with ranked ones, so a title that is both counts once, through the same
 * `can_i_view` gate the rankings already sit behind.
 *
 * Only these two numbers moved. The ranked counts are still read where rankings are what is
 * meant: the Taste Match line on somebody else's profile.
 */
async function watchedCounts(userId: string): Promise<{ movies: number; tv: number }> {
  const { data, error } = await supabase.rpc('profile_title_counts', { p_user: userId });
  if (error) throw error;
  const row = (Array.isArray(data) ? data[0] : data) as { movies?: number; tv?: number } | null;
  return { movies: row?.movies ?? 0, tv: row?.tv ?? 0 };
}

/** The ranked counts, for when `watchedCounts` cannot be read. */
async function rankedCounts(userId: string): Promise<{ movies: number; tv: number }> {
  const count = (category: 'movies' | 'tv_seasons') =>
    supabase
      .from('rankings')
      .select('*', { count: 'exact', head: true })
      .eq('user_id', userId)
      .eq('category', category);
  const [movies, seasons] = await Promise.all([count('movies'), count('tv_seasons')]);
  if (movies.error) throw movies.error;
  if (seasons.error) throw seasons.error;
  return { movies: movies.count ?? 0, tv: seasons.count ?? 0 };
}

/**
 * Somebody else's profile, by username.
 *
 * Every read here is one the schema already authorises, and the shape of that is the
 * point: this hook adds no visibility logic of its own, because a second copy of the
 * rule is a second thing to get wrong.
 *
 *   `public_profiles`   a `security_invoker` view over `profiles`, so `profiles_read`
 *                       applies and a private account the viewer does not follow
 *                       simply does not come back.
 *   `rankings`          `rankings_read` is `can_i_view(user_id)`.
 *   `follows`           counts of approved rows, which `follows_read` permits for a
 *                       viewable pair.
 *
 * A profile that resolves to nothing is not distinguished from one that does not
 * exist. PRD §16 asks for exactly that: a 404 for a private account is itself a
 * disclosure that the account is there.
 *
 * Deliberately absent: `user_media`. The Logged collection inherits profile
 * visibility (PRD §22), but its row carries the watch date and the note, which do
 * not — so a public profile is built from `rankings`, which carries neither, and
 * notes arrive separately through `public_notes` where visibility is per note.
 */
export function usePublicProfile(username: string | null) {
  return useQuery({
    queryKey: queryKeys.profile(username ?? ''),
    enabled: Boolean(username),
    queryFn: async (): Promise<PublicProfile | null> => {
      const { data: profile, error } = await supabase
        .from('public_profiles')
        .select(PUBLIC_PROFILE_COLUMNS)
        .eq('username', username!)
        .maybeSingle();
      if (error) throw error;
      if (!profile) return null;

      const id = profile.id as string;

      const [followers, following, movies, seasons, watched] = await Promise.all([
        supabase
          .from('follows')
          .select('*', { count: 'exact', head: true })
          .eq('followee_id', id)
          .eq('state', 'approved'),
        supabase
          .from('follows')
          .select('*', { count: 'exact', head: true })
          .eq('follower_id', id)
          .eq('state', 'approved'),
        supabase
          .from('rankings')
          .select('*', { count: 'exact', head: true })
          .eq('user_id', id)
          .eq('category', 'movies'),
        supabase
          .from('rankings')
          .select('*', { count: 'exact', head: true })
          .eq('user_id', id)
          .eq('category', 'tv_seasons'),
        /**
         * Degrades to the ranked counts rather than failing the profile (independent review).
         * The header is somebody else's whole profile; a count that could not be read is not a
         * reason to show "Could not load this profile" over a person who loaded fine.
         */
        watchedCounts(id).catch(() => null),
      ]);

      return {
        id,
        username: profile.username as string,
        name: (profile.display_name as string | null) || (profile.username as string),
        bio: (profile.bio as string | null) ?? null,
        socialLinks: {
          instagram: (profile.link_instagram as string | null) ?? null,
          tiktok: (profile.link_tiktok as string | null) ?? null,
          youtube: (profile.link_youtube as string | null) ?? null,
          x: (profile.link_x as string | null) ?? null,
          website: (profile.link_website as string | null) ?? null,
        },
        avatarUri: avatarUri(profile.avatar_path as string | null),
        memberSince: (profile.created_at as string | null) ?? null,
        followers: followers.count ?? 0,
        following: following.count ?? 0,
        rankedMovies: movies.count ?? 0,
        rankedSeasons: seasons.count ?? 0,
        watchedMovies: watched?.movies ?? movies.count ?? 0,
        watchedSeasons: watched?.tv ?? seasons.count ?? 0,
      };
    },
  });
}

export type ProfileNote = {
  /**
   * The `user_media` row this review is written on, and its report subject.
   *
   * 20260825000100 gave the row a name so a review could be reported at all: the row
   * is keyed by `(user_id, media_item_id)` and `reports.subject_id` is one uuid, so
   * reporting by title would have made two authors' reviews of one film collide on the
   * one-open-report index and silently drop the second complaint.
   */
  id: string;
  mediaItemId: string;
  title: string;
  seriesTitle: string | null;
  kind: 'movie' | 'series' | 'season';
  posterPath: string | null;
  note: string;
  hasSpoilers: boolean;
  updatedAt: string | null;
  /**
   * Which viewing the review was written at (B403R). A watch review's `id` is its
   * `watch_events` id, which is also its report subject. Null on an older server.
   */
  watchNumber: number | null;
};

/**
 * A person's public notes, newest first.
 *
 * `public_notes` returns the note columns and the media item's id, and nothing about
 * the title — it projects five columns of `user_media` on purpose, and widening it to
 * join the catalogue would put a second table inside a function whose justification
 * is how little it exposes. So the titles are a second read of `media_items`, which
 * is world-readable.
 */
export function useProfileNotes(userId: string | null) {
  return useQuery({
    queryKey: ['profile-notes', userId],
    enabled: Boolean(userId),
    queryFn: async (): Promise<ProfileNote[]> => {
      // A review for each watch (B403R): the title review and each shared watch review,
      // public only. An older server without it answers the title reviews, as before.
      const args = { p_user_ids: [userId], p_media_item_ids: null, p_limit: 100 };
      let read = await supabase.rpc('public_reviews_v2', args);
      if (read.error?.code === 'PGRST202' || read.error?.code === '42883') {
        read = await supabase.rpc('public_notes', args);
      }
      const { data, error } = read;
      if (error) throw error;

      const notes = (data ?? []) as {
        id: string;
        media_item_id: string;
        note: string;
        has_spoilers: boolean;
        updated_at: string | null;
        watch_number?: number | null;
      }[];
      if (!notes.length) return [];

      const { data: media, error: mediaError } = await supabase
        .from('media_items')
        .select('id, kind, title, poster_path, parent:parent_id(title)')
        .in('id', [...new Set(notes.map((note) => note.media_item_id))]);
      if (mediaError) throw mediaError;

      const byId = new Map(
        (
          (media ?? []) as unknown as {
            id: string;
            kind: ProfileNote['kind'];
            title: string;
            poster_path: string | null;
            parent: { title: string } | { title: string }[] | null;
          }[]
        ).map((item) => [item.id, item]),
      );

      return notes
        .map((note) => {
          const item = byId.get(note.media_item_id);
          if (!item) return null;
          const parent = Array.isArray(item.parent) ? item.parent[0] : item.parent;
          return {
            id: note.id,
            mediaItemId: note.media_item_id,
            title: item.title,
            seriesTitle: parent?.title ?? null,
            kind: item.kind,
            posterPath: item.poster_path,
            note: note.note,
            hasSpoilers: note.has_spoilers,
            updatedAt: note.updated_at,
            watchNumber: note.watch_number ?? null,
          };
        })
        .filter(Boolean) as ProfileNote[];
    },
  });
}

/**
 * How many titles the profile shelf asks for.
 *
 * Twelve, which is between three and four screens of the shelf at its measured width —
 * `PosterShelf` solves for three cards plus a 0.7 peek on a normal phone, so a twelve-item
 * shelf scrolls about three times. Enough that scrolling has somewhere to go, short enough
 * that the read is one indexed page rather than somebody's entire backlog: the profile is a
 * glance at what they want to watch next, and Collection is where the whole list lives.
 */
export const PROFILE_WATCHLIST_LIMIT = 12;

export type ProfileWatchlistEntry = {
  mediaItemId: string;
  /** Already compacted for a season: `The Last of Us, S1`. */
  title: string;
  kind: 'movie' | 'series' | 'season';
  seriesTitle: string | null;
  seasonNumber: number | null;
  posterPath: string | null;
  year: number | null;
};

const yearOf = (date: string | null) => (date ? Number(date.slice(0, 4)) : null);

/**
 * Somebody's watchlist, bounded, most recently added first.
 *
 * ## Why this is not `useWatchlist`
 *
 * `collection/use-collection.ts` already reads this table and stays the canonical hook for
 * the *owner's* watchlist — Collection, the Feed's saved set and Queue Dragon all read it,
 * and it pages through **every** row on purpose, because a set missing its thousand-and-first
 * member draws the wrong bookmark on a row.
 *
 * That is the wrong read for a profile shelf. Twelve posters do not justify paging a
 * stranger's entire backlog, and on somebody else's profile that is exactly what it would
 * do. So this is a second *read* of the same canonical table — the relationship
 * `useProfileNotes` already has to `public_notes` — and deliberately not a second copy of
 * the state: nothing here caches membership, and every write still goes through
 * `set_watchlist`. `invalidateAfterWatchlistChange` invalidates this key alongside the
 * collection one, so saving a title on any surface moves the shelf on the next read.
 *
 * ## Privacy
 *
 * There is no visibility check in this function, and that is the design. `watchlist_read`
 * (`20260820000200`) is `can_i_view(user_id)`, the same oracle `rankings_read` uses, so a
 * profile the viewer may not see returns **zero rows** — not an error, not a count, not a
 * poster. The section hides itself on an empty result, so an unviewable profile and a
 * genuinely empty watchlist are indistinguishable from the outside, which is what PRD §16
 * asks for everywhere else.
 *
 * A client-side `if (isPrivate)` was the alternative and is strictly worse: it is a second
 * copy of a rule that already exists, and the rows would have crossed the wire before it ran.
 *
 * ## Movie / Season semantics
 *
 * `parent:parent_id(title)` is the same self-join every other title read uses, and
 * `compactName` turns a season into `Series, S2` here rather than at each call site. A
 * **series** row can be watchlisted — `20260814001131` is explicit that a series is
 * watchlistable but never loggable — so `kind` is carried through rather than assumed to be
 * one of two.
 */
export function useProfileWatchlist(userId: string | null, limit = PROFILE_WATCHLIST_LIMIT) {
  return useQuery({
    queryKey: ['profile-watchlist', userId, limit],
    enabled: Boolean(userId),
    queryFn: async (): Promise<ProfileWatchlistEntry[]> => {
      const { data, error } = await supabase
        .from('watchlist')
        .select(
          'media_item_id, created_at, media_items(kind, title, season_number, release_date, poster_path, parent:parent_id(title))',
        )
        .eq('user_id', userId!)
        // Most recently added first: "what they want to watch next" is a statement about
        // the recent end of the list, not about all of it. `media_item_id` breaks the tie so
        // two titles saved in the same millisecond cannot swap places between reads and
        // re-key the shelf.
        .order('created_at', { ascending: false })
        .order('media_item_id', { ascending: true })
        .limit(limit);
      if (error) throw error;

      return (
        (data ?? []) as unknown as {
          media_item_id: string;
          media_items: {
            kind: ProfileWatchlistEntry['kind'];
            title: string;
            season_number: number | null;
            release_date: string | null;
            poster_path: string | null;
            parent: { title: string } | { title: string }[] | null;
          } | null;
        }[]
      )
        .map((row) => {
          const item = row.media_items;
          // A watchlist row whose catalogue row has gone is not a poster. The foreign key
          // makes it unlikely, but an embed can come back null and a shelf that renders
          // `undefined` is worse than a shelf one item shorter.
          if (!item) return null;
          const parent = Array.isArray(item.parent) ? item.parent[0] : item.parent;
          const seriesTitle = parent?.title ?? null;
          return {
            mediaItemId: row.media_item_id,
            title:
              compactName({
                kind: item.kind,
                title: item.title,
                seriesTitle,
                seasonNumber: item.season_number ?? null,
              }) ?? item.title,
            kind: item.kind,
            seriesTitle,
            seasonNumber: item.season_number ?? null,
            posterPath: item.poster_path,
            year: yearOf(item.release_date),
          } satisfies ProfileWatchlistEntry;
        })
        .filter((entry): entry is ProfileWatchlistEntry => entry !== null);
    },
  });
}

/**
 * The four numbers a profile header shows, for the viewer's own account.
 *
 * `usePublicProfile` reads them through `public_profiles` for somebody else. The own
 * profile cannot use that path — it already has the identity from the session and
 * looking itself up by handle would be a round trip to learn what it knows — so this
 * fetches the counts alone, in the same shape, and `ProfileIdentity` cannot tell which
 * screen it is on.
 *
 * Four rather than the five the own profile used to show. Followers, Following, Movies
 * and TV seasons describe the account as a collection; Watchlist is the reader's own
 * working state and belongs in Collection, where it can be acted on. At five columns a
 * three-digit number wrapped.
 *
 * Movies and TV are the watched collection, imports included, since 2026-09-12. See
 * `watchedCounts`.
 */
export function useProfileStats(userId: string) {
  return useQuery({
    queryKey: queryKeys.profileStats(userId),
    queryFn: async () => {
      const [followers, following, watched] = await Promise.all([
        supabase
          .from('follows')
          .select('*', { count: 'exact', head: true })
          .eq('followee_id', userId)
          .eq('state', 'approved'),
        supabase
          .from('follows')
          .select('*', { count: 'exact', head: true })
          .eq('follower_id', userId)
          .eq('state', 'approved'),
        /**
         * Degrades to the ranked counts, as the public profile does (independent review,
         * 2026-09-14). A bundle that reaches a backend without `profile_title_counts` must not
         * fail Followers and Following with it; the ranked counts are what this row showed
         * before the watched collection existed.
         */
        watchedCounts(userId).catch(() => rankedCounts(userId)),
      ]);

      if (followers.error) throw followers.error;
      if (following.error) throw following.error;

      return {
        followers: followers.count ?? 0,
        following: following.count ?? 0,
        movies: watched.movies,
        seasons: watched.tv,
      };
    },
  });
}

/**
 * The minimum needed to draw somebody the viewer may not read.
 *
 * **Discovery is worthless if the row leads nowhere.** `20260819000100` made a private
 * account findable by name; before this hook, tapping one landed on "This profile is not
 * available" — the same answer as a handle nobody has taken — with no way to ask. That
 * turned the private setting from a door into a wall, which is the thing the migration
 * exists to stop.
 *
 * `profile_identity` answers for **every** discoverable account, public ones included,
 * and that is deliberate rather than convenient: a screen that only reached for it when
 * `public_profiles` came back empty would make "which call succeeded" a report of
 * somebody's visibility setting to anybody watching the network.
 *
 * It carries identity and nothing else — handle, display name, avatar, visibility. The
 * collection, the activity, the counts, the notes and the goals all stay behind
 * `can_view_profile`, which this migration did not touch.
 */
export type ProfileIdentitySummary = {
  id: string;
  username: string;
  name: string;
  avatarUri: string | null;
  visibility: 'public' | 'private';
};

export function useProfileIdentity(username: string | null) {
  return useQuery({
    queryKey: ['profile-identity', username ?? ''],
    enabled: Boolean(username),
    queryFn: async (): Promise<ProfileIdentitySummary | null> => {
      const { data, error } = await supabase.rpc('profile_identity', { p_username: username });
      if (error) throw error;

      // A set-returning function comes back as an array; nobody by that handle, or an
      // account this viewer may not find, is an empty one.
      const row = (Array.isArray(data) ? data[0] : data) as
        | {
            id: string;
            username: string;
            display_name: string | null;
            avatar_path: string | null;
            visibility: 'public' | 'private';
          }
        | undefined;
      if (!row) return null;

      return {
        id: row.id,
        username: row.username,
        name: row.display_name || row.username,
        avatarUri: avatarUri(row.avatar_path),
        visibility: row.visibility,
      };
    },
  });
}
