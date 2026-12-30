import { FunctionsHttpError } from '@supabase/supabase-js';

import { productGenres } from './media-metadata';
import { supabase } from './supabase';

/**
 * The client half of the `tmdb-adapter` Edge Function.
 *
 * **This file holds no credential and talks to no provider.** It posts to a
 * function on Bingd's own Supabase project, which is the sole holder of the TMDB
 * key (AD-8). The distinction is the whole point of the architecture decision, so
 * it is worth stating where someone might otherwise add a fetch to api.themoviedb.org
 * "just for search": a key in the client bundle is a key published, and PRD §19
 * makes that a non-negotiable.
 *
 * What comes back is Bingd-shaped — `media_items` rows with Bingd uuids, already
 * written to the catalogue — so a remote result and a local one are the same object
 * and the caller does not know which is which.
 */

export type AdapterSearchResult = {
  id: string;
  kind: 'movie' | 'series' | 'season';
  title: string;
  release_date: string | null;
  poster_path: string | null;
  provenance: 'tmdb' | 'wikidata' | 'manual';
  genres: string[];
  runtime_minutes: number | null;
  season_count?: number;
  /**
   * Why the adapter put this row here when its title alone does not say (B403Q): the
   * original language a qualified search matched ("MAD Telugu"), the performer whose
   * confirmed credits name it ("Happy Days Tamannaah"), or both ("Nani Telugu").
   */
  match?: { person?: string; language?: string };
};

/** The BGnnn vocabulary from api.md §8, as far as this surface can produce it. */
export class AdapterError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'AdapterError';
  }

  /** True where retrying the same request is pointless and a message is owed. */
  get isRateLimit() {
    return this.code === 'BG429';
  }
}

async function invoke<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke('tmdb-adapter', { body });

  if (!error) return data as T;

  // supabase-js reports a non-2xx as an error whose body it has not read, so the
  // structured code the function sent is one await away and easy to drop on the
  // floor. Without this every failure reads as "Edge Function returned a non-2xx
  // status code", which tells a user nothing and tells Sentry less.
  if (error instanceof FunctionsHttpError) {
    try {
      const payload = (await error.context.json()) as { error?: { code?: string; message?: string } };
      if (payload?.error?.code) {
        throw new AdapterError(payload.error.code, payload.error.message ?? error.message);
      }
    } catch (parsed) {
      if (parsed instanceof AdapterError) throw parsed;
    }
  }

  throw new AdapterError('BG500', error.message);
}

/**
 * The product genres for adapter results, resolved here rather than at a screen.
 *
 * **The founder's photograph, 2026-08-30: the title page said Anime and the search row
 * for the same film said Animation.** The local half of search already normalised — it
 * reads `media_items` itself and goes through `productGenres` — but the provider half
 * returns the adapter's own rows, whose `genres` are the catalogue column verbatim, and
 * the merge in `useTitleSearch` prefers the remote copy for a title present in both. So
 * the moment a search reached TMDB, every row on the screen reverted to raw labels.
 *
 * Fixed at the adapter boundary and not at the screen, because that is the one place
 * every present and future caller of {@link searchProvider} passes through. The rule
 * itself is unchanged and lives where it already lived: `lib/media-metadata`.
 *
 * The extra input is `original_language`, which the adapter's payload does not carry and
 * the predicate needs, so this reads it back from `media_items` — a table read against
 * ids the adapter has just written, on a path that has already spent a provider request.
 * A failed or partial lookup leaves that row's genres exactly as they arrived: a search
 * result missing one label is a worse row, and a search that fails because a genre could
 * not be decorated is a worse product.
 */
async function withProductGenres(rows: AdapterSearchResult[]): Promise<AdapterSearchResult[]> {
  if (!rows.length) return rows;

  const { data, error } = await supabase
    .from('media_items')
    .select('id, kind, genres, original_language')
    .in(
      'id',
      rows.map((row) => row.id),
    );
  if (error || !data) return rows;

  const metaById = new Map(
    (data as { id: string; kind: string; genres: string[] | null; original_language: string | null }[]).map(
      (row) => [row.id, row],
    ),
  );

  return rows.map((row) => {
    const meta = metaById.get(row.id);
    if (!meta) return row;
    return {
      ...row,
      // A search result is a film or a series, never a season, so there is no parent to
      // inherit from and the subject is the row itself — the same reasoning the local
      // pass states.
      genres: productGenres({
        kind: meta.kind as 'movie' | 'series' | 'season',
        genres: meta.genres,
        language: meta.original_language,
      }),
    };
  });
}

/**
 * Titles TMDB knows about, written into the catalogue as a side effect.
 *
 * Every result already exists in `media_items` by the time this resolves, which is
 * what lets the caller push straight to `/title/{id}` — there is no "import this
 * title" step, and no id that means something only to TMDB.
 *
 * Genres come back as **product** genres — see {@link withProductGenres}.
 */
export async function searchProvider(query: string, limit = 10) {
  return (await searchProviderWithPeople(query, limit)).titles;
}

/**
 * The same search, with the performers the provider named alongside the titles.
 *
 * **No extra request.** TMDB's multi-search answers with titles and people together, and the
 * adapter now hands the people back instead of discarding them, so the Cast section under
 * All costs nothing beyond the title search it rides on. `people` is empty from an adapter
 * that predates it.
 */
export async function searchProviderWithPeople(
  query: string,
  limit = 10,
  page = 1,
): Promise<ProviderSearchPage> {
  const data = await invoke<{
    results?: AdapterSearchResult[];
    people?: RawCastPerson[];
    page?: number;
    total_pages?: number;
  }>({
    action: 'search',
    query,
    limit,
    // Sent only past the first page, so a page-1 request is byte-for-byte what it was.
    ...(page > 1 ? { page } : {}),
  });
  return {
    titles: await withProductGenres(data.results ?? []),
    people: (data.people ?? []).map(castPersonOf),
    page: typeof data.page === 'number' ? data.page : page,
    // An adapter that predates pagination sends no count: one page, as it always was.
    totalPages: typeof data.total_pages === 'number' ? data.total_pages : 1,
  };
}

/** One page of provider search results, with the provider's own page count. */
export type ProviderSearchPage = {
  titles: AdapterSearchResult[];
  people: CastSearchResult[];
  page: number;
  totalPages: number;
};

/** A performer as the adapter sends one, from either search. */
type RawCastPerson = {
  id: number;
  name: string;
  profile_path: string | null;
  known_for?: string[];
  popularity?: number | null;
};

const castPersonOf = (person: RawCastPerson): CastSearchResult => ({
  id: person.id,
  name: person.name,
  profilePath: person.profile_path ?? null,
  knownFor: person.known_for ?? [],
  popularity: typeof person.popularity === 'number' ? person.popularity : null,
});

/**
 * One performer, as a Cast search row draws them.
 *
 * `id` is TMDB's person id — there is no Bingd person (20260817000500) — and it is what
 * `/person/{id}` routes on, so a result opens the same page a face in a cast strip opens.
 */
export type CastSearchResult = {
  id: number;
  name: string;
  profilePath: string | null;
  /** Up to three titles TMDB says they are known for, to tell namesakes apart. */
  knownFor: string[];
  /**
   * TMDB's person popularity, or null. Compared only with another person's, to keep an
   * obscure namesake out of the All tab; never with a title's or an account's relevance.
   */
  popularity: number | null;
};

/**
 * Performers TMDB knows by a name. The Cast filter on Search.
 *
 * **Performers only**: the adapter keeps people TMDB lists as known for Acting, because
 * the control is labelled Cast. **Read-only**: nothing is written to the catalogue or to
 * `person_cache` — opening a result is what caches their filmography. One provider
 * request per call, charged to the reader's hourly ceiling.
 */
export async function searchCast(query: string, limit = 20): Promise<CastSearchResult[]> {
  const data = await invoke<{ results?: RawCastPerson[] }>({
    action: 'search-people',
    query,
    limit,
  });
  return (data.results ?? []).map(castPersonOf);
}

/**
 * One episode of a season, as the Episodes tab renders it.
 *
 * Informational metadata and nothing else. An episode is not a `media_items` row, is
 * not rankable and is not loggable (PRD §10); this exists so a reader can recognise
 * which season of a show they actually watched. Every field but the number is
 * nullable, because the provider treats them that way and the row draws around
 * whatever is missing.
 */
export type TitleEpisode = {
  episode_number: number;
  title: string | null;
  air_date: string | null;
  runtime_minutes: number | null;
  still_path: string | null;
  overview: string | null;
};

/**
 * Fills one title in: runtime, overview, artwork, credits, and a series' seasons.
 *
 * Returns whether anything was written, so a caller can avoid invalidating a query
 * that would come back identical.
 *
 * **For a season it also returns that season's episodes**, which the adapter reads
 * off the very same provider response it was already fetching. `use-enrichment`
 * seeds the Episodes cache from this, which is why opening the tab on an ordinary
 * season page costs no provider request of its own.
 */
export async function enrichTitle(mediaItemId: string) {
  const data = await invoke<{
    enriched: boolean;
    reason?: string;
    episodes?: TitleEpisode[];
  }>({
    action: 'detail',
    mediaItemId,
  });
  return data;
}

/**
 * One season's episodes, asked for on their own.
 *
 * The Episodes tab's fallback. `enrichTitle` already carries this list on the
 * response a season page waits for on mount, so this runs only when that seeding did
 * not happen — an enrichment that failed silently, or a row already complete enough
 * that `detail` was never called.
 *
 * The caller passes the season's Bingd id and nothing else. The series id and the
 * season number are read out of `media_items` inside the adapter, so no part of the
 * provider URL comes from this client, and the TMDB credential stays where AD-8 puts
 * it.
 */
export async function fetchSeasonEpisodes(mediaItemId: string) {
  const data = await invoke<{ id: string; episodes: TitleEpisode[]; reason?: string }>({
    action: 'season-episodes',
    mediaItemId,
  });
  return data.episodes ?? [];
}

/** How a title can be watched. Three, and TMDB's `flatrate` is Bingd's `stream`. */
export type WatchOffer = 'stream' | 'rent' | 'buy';

/**
 * One streaming service, and every way this title is offered on it.
 *
 * A service offered two ways — Apple TV rents and sells almost everything — is one
 * entry carrying both, not two rows with the same logo. `logo_path` is TMDB's path
 * form, like every other image in the app; `src/lib/images.ts` turns it into a URL.
 *
 * There is deliberately **no per-service link**. TMDB's payload carries none, so a
 * logo opens nothing: building `netflix.com/title/…` out of a provider name would be
 * a guess presented to the reader as a destination.
 */
export type WatchProvider = {
  provider_id: number;
  name: string;
  logo_path: string | null;
  offers: WatchOffer[];
};

export type WatchAvailability = {
  /** The country actually answered for, which may not be the one the device asked about. */
  region: string;
  /** TMDB's own watch-options page for this title in this region, or null. */
  link: string | null;
  providers: WatchProvider[];
};

/**
 * Where one title can be watched, from JustWatch by way of TMDB.
 *
 * **Read-only.** Unlike `similar` and `person` this caches nothing server-side and
 * writes nothing to the catalogue: availability moves on the provider's schedule, and
 * the only cache is this device's own query entry. One provider request per call,
 * charged to the reader's hourly ceiling like every other screen-triggered fetch.
 *
 * The caller passes the title's Bingd id and a country code. The country is used to
 * pick one bucket out of the response — the route has no region parameter — and the
 * TMDB id, series id and season number all come out of `media_items` inside the
 * adapter, so no part of the outbound URL comes from here.
 *
 * An empty `providers` list is a real answer: TMDB has nothing for this title in this
 * market. The caller draws nothing rather than an empty state.
 */
export async function fetchWatchProviders(
  mediaItemId: string,
  region: string,
): Promise<WatchAvailability> {
  const data = await invoke<Partial<WatchAvailability> & { reason?: string }>({
    action: 'watch-providers',
    mediaItemId,
    region,
  });
  return {
    region: data.region ?? region,
    link: data.link ?? null,
    providers: data.providers ?? [],
  };
}

/**
 * Caches what TMDB associates with one title, as the `similar` facet.
 *
 * The candidate source behind For You. The client reads the facet from `media_cache`
 * directly — it is catalogue data and world-readable — and only calls this when the
 * facet is missing or expired, so a warm slate costs no provider request at all. The
 * adapter re-checks freshness before spending one anyway, because a client's guard is
 * an optimisation and the server's is a limit.
 *
 * `id` is what the facet was written against, which is **not** always what was asked
 * about: a season resolves to its series, because TMDB has no season-level
 * recommendations.
 */
export async function cacheSimilar(mediaItemId: string) {
  return invoke<{ id: string; written: number; reason?: string }>({
    action: 'similar',
    mediaItemId,
  });
}

/**
 * Caches the **title page's** Similar list, as the `similar_title` facet (#398).
 *
 * Separate from `cacheSimilar` on purpose: `similar` is For You's candidate source and
 * keeps TMDB's order, and this list may be blended. The adapter's `similar.title_blend`
 * switch decides which; while it is off, this facet is a copy of `similar`. An adapter
 * deployed before this action answers BG400, and the Similar tab then falls back to
 * `similar` (see `use-similar-titles.ts`).
 */
export async function cacheSimilarTitle(mediaItemId: string) {
  return invoke<{ id: string; written: number; reason?: string; source?: 'similar' | 'blend' }>({
    action: 'similar-title',
    mediaItemId,
  });
}

/**
 * Caches one person and the titles TMDB credits them on.
 *
 * `personId` is TMDB's, not a Bingd uuid — there is no Bingd person, deliberately
 * (20260817000500). It is what a `credits` payload carries and what `/person/{id}`
 * already routes on.
 *
 * Every credited title is written into `media_items` as a side effect, which is what
 * makes the person page a discovery surface rather than a filtered view of the
 * reader's own catalogue: a film they have never heard of is a real catalogue row by
 * the time it appears, so opening it, ranking it or saving it needs no import step.
 *
 * The client reads `person_cache` directly — it is catalogue data and world-readable
 * — and only calls this when the row is missing or expired. The adapter re-checks
 * before spending a provider request anyway, because a client's guard is an
 * optimisation and the server's is a limit.
 */
export async function cachePerson(personId: number) {
  return invoke<{ id: number; written: number; total?: number; reason?: string }>({
    action: 'person',
    personId,
  });
}
