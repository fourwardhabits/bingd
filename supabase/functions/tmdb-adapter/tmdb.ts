/**
 * The only place in Bingd that speaks to TMDB, and the only place the key is read.
 *
 * AD-8 makes that a structural claim rather than a convention: nothing else in the
 * repository imports this file, no client bundle contains the token, and swapping
 * providers means rewriting this module and `normalize.ts` and nothing else.
 *
 * Two credentials are accepted and the order of preference is deliberate.
 * `TMDB_ACCESS_TOKEN` is the v4 read access token and goes in a bearer header;
 * `TMDB_API_KEY` is the v3 key and goes in a query parameter. They authenticate the
 * same account, so the difference is entirely about where the secret ends up: a
 * query parameter is written to request logs, proxy logs and error traces, and a
 * header is not. Set the token and the key becomes dead configuration.
 *
 * Both are supported rather than just the better one because TMDB shows them
 * side by side on the same settings page, and a deployment that has only the key to
 * hand should work rather than fail with an error about which secret was expected.
 */

import { discoverQuery, TITLE_SIGNALS_QUERY } from './similar-title.ts';

const BASE = 'https://api.themoviedb.org/3';

/**
 * TMDB is a hard dependency with no published SLA, so a request that has stopped
 * answering has to fail rather than hold an Edge Function invocation open until the
 * platform kills it — which would surface to the user as a timeout with no message.
 */
const REQUEST_TIMEOUT_MS = 8_000;

/** 429 is the only status worth retrying. A 404 will still be a 404. */
const MAX_RETRIES = 2;

export class TmdbError extends Error {
  // A plain field rather than a constructor parameter property, so this file stays inside
  // the TypeScript that Node can strip: `similar-eval.test.mjs` imports it to compare this
  // client's blend requests with the eval's (IQA round 2).
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
    this.name = 'TmdbError';
  }
}

function credential(): { header?: string; apiKey?: string } {
  const token = Deno.env.get('TMDB_ACCESS_TOKEN');
  if (token) return { header: `Bearer ${token}` };

  const key = Deno.env.get('TMDB_API_KEY');
  if (key) return { apiKey: key };

  // Loud, and at the first request rather than as an empty result set. A missing
  // credential here reads as "TMDB has no record of this film" everywhere downstream.
  throw new TmdbError(
    'Neither TMDB_ACCESS_TOKEN nor TMDB_API_KEY is set. Add one with `supabase secrets set`.',
    500,
  );
}

/**
 * Called immediately before every outbound attempt, and allowed to refuse.
 *
 * This exists because a *charged request* and an *HTTP request* were not the same
 * thing, and the per-user ceiling was counting the first while TMDB sees the second.
 * With `MAX_RETRIES = 2`, one charged unit could be three attempts — so a hundred and
 * twenty an hour was three hundred and sixty. Independent review found it twice: once
 * for the genre lists, and again here after the first fix charged the right number of
 * *logical* requests.
 *
 * Threaded as a parameter rather than kept in module state, because one isolate
 * serves several invocations at once and a module-level counter would charge one
 * user's retries to whoever happened to be next.
 *
 * Undefined for the service-role paths. `enrich`, `refresh` and `trending` are
 * operator jobs against no user's ceiling.
 */
export type Charge = () => Promise<void>;

/**
 * How patient one call is. The defaults are for a request a screen needs; a best-effort
 * request (the exact-title recovery) passes no retries and a short timeout, so a slow
 * provider costs it one attempt and a few seconds rather than three attempts and half a
 * minute.
 */
export type RequestPatience = { retries?: number; timeoutMs?: number };

async function request<T>(
  path: string,
  params: Record<string, string> = {},
  charge?: Charge,
  { retries = MAX_RETRIES, timeoutMs = REQUEST_TIMEOUT_MS }: RequestPatience = {},
): Promise<T> {
  const auth = credential();

  const url = new URL(`${BASE}${path}`);
  url.searchParams.set('language', 'en-US');
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  if (auth.apiKey) url.searchParams.set('api_key', auth.apiKey);

  for (let attempt = 0; ; attempt += 1) {
    const timeout = AbortSignal.timeout(timeoutMs);

    // Before the attempt, so a caller at their ceiling is refused rather than
    // discovering it afterwards — and so a retry storm is charged as it happens.
    // Throwing here (RateLimited) leaves the loop and surfaces as BG429.
    if (charge) await charge();

    let response: Response;
    try {
      response = await fetch(url, {
        headers: {
          ...(auth.header ? { Authorization: auth.header } : {}),
          Accept: 'application/json',
        },
        signal: timeout,
      });
    } catch (cause) {
      if (attempt < retries) continue;
      throw new TmdbError(`TMDB request failed: ${(cause as Error).message}`, 504);
    }

    if (response.status === 429 && attempt < retries) {
      // TMDB sends Retry-After in seconds. Absent, back off a beat rather than
      // immediately re-entering the limit we were just refused by.
      const wait = Number(response.headers.get('Retry-After') ?? '1');
      await new Promise((resolve) => setTimeout(resolve, Math.min(wait, 5) * 1000));
      continue;
    }

    if (!response.ok) {
      const body = await response.text().catch(() => '');
      throw new TmdbError(
        `TMDB ${response.status} for ${path}${body ? `: ${body.slice(0, 200)}` : ''}`,
        response.status,
      );
    }

    return (await response.json()) as T;
  }
}

// ---------------------------------------------------------------------------
// Genre names
//
// Search results carry genre_ids and detail responses carry full genre objects,
// so the two paths would otherwise disagree about what a film's genres are. The
// two lists are about forty rows that change perhaps yearly.
// ---------------------------------------------------------------------------

type GenreList = { genres: { id: number; name: string }[] };

/**
 * TMDB's movie and TV genre lists, merged, as the provider publishes them in English.
 *
 * **Shipped with the function rather than fetched per isolate** (2026-09-13). The lists
 * used to be fetched once per isolate and kept, on the theory that a cold start was rare.
 * Measured on staging it was the ordinary case: eight consecutive searches from one
 * account each cost **three** charged requests — the search plus both lists — because
 * almost every invocation landed on an isolate that had never fetched them. The hourly
 * ceiling of 120 was therefore about forty searches, and a third of the provider traffic
 * this function generated was two lists that had not changed in years.
 *
 * Checked the day it was written against every genre name staging's catalogue holds
 * (27 distinct names, across 36 movie and series pairings — all present here, none
 * missing). An id shared by
 * both lists — Animation, Comedy, Crime, Documentary, Drama, Family, Mystery, Western —
 * has the same name in both, which is what lets them be one map.
 *
 * **Still correct if TMDB adds a genre.** `genreNames` is given the ids a response
 * actually carries, and one this table does not know sends it to the provider for the
 * live lists, charged exactly as before. The table is a shortcut for the known case,
 * never a claim that the provider cannot change.
 */
const KNOWN_GENRES: ReadonlyMap<number, string> = new Map([
  // Movie list.
  [28, 'Action'],
  [12, 'Adventure'],
  [16, 'Animation'],
  [35, 'Comedy'],
  [80, 'Crime'],
  [99, 'Documentary'],
  [18, 'Drama'],
  [10751, 'Family'],
  [14, 'Fantasy'],
  [36, 'History'],
  [27, 'Horror'],
  [10402, 'Music'],
  [9648, 'Mystery'],
  [10749, 'Romance'],
  [878, 'Science Fiction'],
  [10770, 'TV Movie'],
  [53, 'Thriller'],
  [10752, 'War'],
  [37, 'Western'],
  // TV list, less the ids it shares with the movie list.
  [10759, 'Action & Adventure'],
  [10762, 'Kids'],
  [10763, 'News'],
  [10764, 'Reality'],
  [10765, 'Sci-Fi & Fantasy'],
  [10766, 'Soap'],
  [10767, 'Talk'],
  [10768, 'War & Politics'],
]);

/** Exported for the test that pins it. Nothing else should read the table directly. */
export const knownGenres = KNOWN_GENRES;

/** The live lists, once this isolate has had a reason to fetch them. */
let genreCache: Map<number, string> | null = null;

/** Every genre id a page of search-shaped results mentions. */
export function genreIdsOf(entries: readonly { genre_ids?: number[] }[]): number[] {
  return entries.flatMap((entry) => entry.genre_ids ?? []);
}

/**
 * The genre id → name map for a response.
 *
 * `ids` is what the response actually carries. When every one of them is in the shipped
 * table this costs nothing — no request and no charge — which is every response TMDB
 * has sent since the table was written. When one is not, or when no ids are given at
 * all (the service-role trending job, which is uncharged and so doubles as a nightly
 * drift check), the live lists are fetched as they always were.
 */
export async function genreNames(
  charge?: Charge,
  ids?: Iterable<number>,
): Promise<Map<number, string>> {
  if (genreCache) return genreCache;

  if (ids) {
    let known = true;
    for (const id of ids) {
      if (!KNOWN_GENRES.has(id)) {
        known = false;
        break;
      }
    }
    if (known) return KNOWN_GENRES as Map<number, string>;
  }

  // Charged only when it actually fetches, which is what threading the charger all
  // the way down buys: nothing upstream has to predict whether this isolate is warm.
  const [movie, tv] = await Promise.all([
    request<GenreList>('/genre/movie/list', {}, charge),
    request<GenreList>('/genre/tv/list', {}, charge),
  ]);

  const map = new Map<number, string>();
  for (const genre of [...movie.genres, ...tv.genres]) map.set(genre.id, genre.name);

  // Said out loud in the function log, because the table only stays true if somebody
  // notices the day it stops being.
  for (const [id, name] of map) {
    if (KNOWN_GENRES.get(id) !== name) {
      console.warn(`tmdb-adapter genre table drift: ${id} is "${name}" at TMDB`);
    }
  }

  genreCache = map;
  return map;
}

// ---------------------------------------------------------------------------
// The four calls the adapter makes
// ---------------------------------------------------------------------------

export type TmdbSearchResult = {
  id: number;
  media_type: 'movie' | 'tv' | 'person';
  title?: string;
  name?: string;
  original_title?: string;
  original_name?: string;
  release_date?: string;
  first_air_date?: string;
  overview?: string;
  poster_path?: string | null;
  backdrop_path?: string | null;
  original_language?: string;
  genre_ids?: number[];
  popularity?: number;
};

export type TmdbCredits = {
  cast?: { id: number; name: string; character?: string; profile_path?: string | null }[];
  crew?: { id: number; name: string; job?: string; department?: string }[];
};

/**
 * Trailers and clips, appended alongside credits since 2026-08-16.
 *
 * `key` is a site-specific id rather than a URL — YouTube's watch id, for the
 * overwhelming majority — for the same reason poster paths are stored as paths: the
 * URL form is a rendering decision, and storing one freezes it.
 */
export type TmdbVideos = {
  results?: {
    id: string;
    key: string;
    name: string;
    site: string;
    type: string;
    official?: boolean;
    published_at?: string;
  }[];
};

/**
 * What a title is rated, which TMDB publishes in two entirely different shapes.
 *
 * A **movie** has `release_dates`, a list per country of *release events* — theatrical,
 * digital, physical — each of which may carry a certification, and several of which
 * routinely carry an empty one. So finding a film's rating means walking a country's
 * releases and taking the first that has anything.
 *
 * A **series** has `content_ratings`, one flat rating per country. Simpler, and
 * deliberately a different type here rather than a union: the two are not the same
 * thing wearing different clothes, and a single type would need a comment explaining
 * which half applies.
 */
export type TmdbReleaseDates = {
  results?: {
    iso_3166_1: string;
    release_dates?: { certification?: string; type?: number; release_date?: string }[];
  }[];
};

export type TmdbContentRatings = {
  results?: { iso_3166_1: string; rating?: string }[];
};

export type TmdbMovieDetail = {
  id: number;
  title: string;
  original_title?: string;
  release_date?: string;
  runtime?: number | null;
  overview?: string;
  poster_path?: string | null;
  backdrop_path?: string | null;
  original_language?: string;
  genres?: { id: number; name: string }[];
  popularity?: number;
  credits?: TmdbCredits;
  videos?: TmdbVideos;
  release_dates?: TmdbReleaseDates;
  /**
   * `Rumored`, `Planned`, `In Production`, `Post Production`, `Released` or `Canceled`.
   * Read by release awareness only (20260930000100), which withdraws a canceled film's
   * release and otherwise keys on the US type-3 date in `release_dates`, never on this.
   */
  status?: string | null;
};

export type TmdbSeriesDetail = {
  id: number;
  name: string;
  original_name?: string;
  first_air_date?: string;
  episode_run_time?: number[];
  overview?: string;
  poster_path?: string | null;
  backdrop_path?: string | null;
  original_language?: string;
  genres?: { id: number; name: string }[];
  popularity?: number;
  credits?: TmdbCredits;
  videos?: TmdbVideos;
  content_ratings?: TmdbContentRatings;
  /**
   * Release awareness (20260930000100). `status` is `Returning Series`, `In Production`,
   * `Planned`, `Pilot`, `Ended` or `Canceled`; it sets how often a series is re-read and
   * withdraws a canceled show's unaired seasons. `next_episode_to_air` is kept as a fact
   * alongside the season list and decides nothing: a season's premiere is its own
   * `air_date` below, and no episode is ever tracked.
   */
  status?: string | null;
  in_production?: boolean | null;
  next_episode_to_air?: {
    season_number?: number | null;
    episode_number?: number | null;
    air_date?: string | null;
  } | null;
  seasons?: {
    id: number;
    season_number: number;
    name?: string;
    air_date?: string | null;
    overview?: string;
    poster_path?: string | null;
    /**
     * How many episodes the season has, which TMDB publishes here and nowhere
     * cheaper. The season *detail* route does not carry a count — it carries the
     * episodes themselves — so this list, on a response the adapter already
     * fetches for its titles and its seasons, is where the number for
     * `media_items.episode_count` comes from (`20260820000400`).
     */
    episode_count?: number | null;
  }[];
};

/**
 * One episode of a season, as far as Bingd reads it.
 *
 * **Six fields, and the type is the boundary.** TMDB sends roughly twenty per
 * episode — vote averages, guest stars, a full crew list, production codes — and
 * declaring only these six is what stops the rest reaching `normalize.ts` at all.
 * The Episodes tab exists so a reader can recognise a season they already watched,
 * and nothing outside this list serves that.
 *
 * Every field is optional and nullable because the provider treats them that way:
 * an unaired episode routinely has no runtime, no still and an empty overview, and
 * TMDB sends `''` for a date it does not have. `episodesOf` is where each of those
 * becomes a null Bingd can render around.
 */
export type TmdbEpisode = {
  episode_number?: number | null;
  name?: string | null;
  air_date?: string | null;
  runtime?: number | null;
  still_path?: string | null;
  overview?: string | null;
};

export type TmdbSeasonDetail = {
  id: number;
  season_number: number;
  name?: string;
  air_date?: string | null;
  overview?: string;
  poster_path?: string | null;
  credits?: TmdbCredits;
  videos?: TmdbVideos;
  /**
   * The season's episodes, which this route returns in full and the series list
   * does not.
   *
   * Counted for `media_items.episode_count` (`20260820000400`) and, since the
   * Episodes tab, also normalized by `episodesOf` and returned to the client.
   * **Still never stored.** There is no episode table and no `episodes` facet: this
   * is reference metadata a season page renders, not user state, and persisting it
   * would put provider text and image paths under PRD §19's retention window for
   * every season anybody opens.
   *
   * Typed as `unknown[]` rather than `TmdbEpisode[]` on purpose. This is the raw
   * provider array and its elements are not guaranteed to be objects at all;
   * `episodesOf` is the only thing allowed to make a claim about what is in it, and
   * an `unknown` here is what forces every reader through that check.
   */
  episodes?: unknown[];
};

/**
 * One page of a TMDB search, with the provider's own pagination.
 *
 * `total_pages` is TMDB's figure and is what says whether a next page exists. TMDB serves
 * at most page 500 and twenty results a page, so the adapter caps how deep a reader can
 * go well before that (see `MAX_SEARCH_PAGE` in index.ts).
 */
export type TmdbSearchPage<T> = {
  results: T[];
  page?: number;
  total_pages?: number;
  total_results?: number;
};

export function searchMulti(
  query: string,
  charge?: Charge,
  page = 1,
): Promise<TmdbSearchPage<TmdbSearchResult>> {
  return request(
    '/search/multi',
    { query, include_adult: 'false', page: String(page) },
    charge,
  );
}

/** The single-kind searches: films only, or series only. Search-shaped results, no `media_type`. */
export function searchKind(
  kind: 'movie' | 'tv',
  query: string,
  charge?: Charge,
  page = 1,
  patience?: RequestPatience,
  // TMDB's own year filter: the primary release year of a film, the first-air year of a
  // series. Used only by a search that named a year ("MAD 2023").
  filters?: { year?: number },
): Promise<TmdbSearchPage<TmdbSearchResult>> {
  const params: Record<string, string> = { query, include_adult: 'false', page: String(page) };
  if (filters?.year) params[kind === 'movie' ? 'primary_release_year' : 'first_air_date_year'] = String(filters.year);
  return request(`/search/${kind}`, params, charge, patience);
}

/**
 * What TMDB is featuring right now.
 *
 * The results are search-shaped — genre_ids rather than genre objects, no runtime —
 * so `fromSearchResult` normalizes them and the genre map is needed here too.
 *
 * This takes the kind rather than inferring it, and the caller passes that kind on to
 * `normalizeList` as the fallback for a missing `media_type`. TMDB does send one on
 * these responses; nothing here depends on it continuing to.
 */
export function trending(
  kind: 'movie' | 'tv',
  window: 'day' | 'week',
): Promise<{ results: TmdbSearchResult[] }> {
  return request(`/trending/${kind}/${window}`);
}

/**
 * What TMDB associates with one title.
 *
 * `/recommendations` rather than `/similar`, deliberately. TMDB's "similar" is
 * computed from shared keywords and genres; "recommendations" is derived from what
 * people who engaged with this title went on to engage with, and is much the better
 * of the two for the job here. The facet it lands in is called `similar` because that
 * is what the closed set in `20260813000400` already contains, and adding a name to
 * a check constraint is a migration for no behavioural gain.
 *
 * Results are search-shaped and carry **no** `media_type` at all, which is why the
 * caller must pass the kind it asked for.
 */
export function recommendations(
  kind: 'movie' | 'tv',
  id: number,
  charge?: Charge,
): Promise<{ results: TmdbSearchResult[] }> {
  return request(`/${kind}/${id}/recommendations`, {}, charge);
}

/**
 * What the title page's Similar blend reads about its source, in **one** request (#398).
 *
 * `append_to_response` returns the keywords, `/recommendations` and `/similar` with the
 * detail, so the blend's two provider lists and its theme cost what `similar` alone cost.
 * A movie sends `keywords.keywords`; a series sends `keywords.results`.
 */
export type TmdbTitleSignals = {
  id: number;
  original_language?: string;
  overview?: string;
  genres?: { id: number; name?: string }[];
  keywords?: { keywords?: { id: number; name: string }[]; results?: { id: number; name: string }[] };
  recommendations?: { results?: TmdbSearchResult[] };
  similar?: { results?: TmdbSearchResult[] };
};

export function titleSignals(
  kind: 'movie' | 'tv',
  id: number,
  charge: Charge | undefined,
  patience: RequestPatience,
): Promise<TmdbTitleSignals> {
  return request(`/${kind}/${id}`, { ...TITLE_SIGNALS_QUERY }, charge, patience);
}

/**
 * One page of `/discover`, for the blend's recall legs. Never adult; most-voted first, so a
 * keyword shared by one obscure upload does not lead. The caller supplies the filters.
 */
export function discover(
  kind: 'movie' | 'tv',
  filters: Record<string, string>,
  charge: Charge | undefined,
  patience: RequestPatience,
): Promise<{ results: TmdbSearchResult[] }> {
  // The query is `similar-title.ts`'s, shared with the eval (IQA round 2).
  return request(`/discover/${kind}`, discoverQuery(filters), charge, patience);
}

export function movieDetail(id: number, charge?: Charge): Promise<TmdbMovieDetail> {
  // One HTTP request, not three: `append_to_response` is TMDB's own mechanism for
  // exactly that, so credits, videos and the certification cost nothing beyond the
  // detail call that was being made anyway. A separate endpoint would be a second
  // charged request for data the first one hands over for free.
  //
  // `reviews` was appended here until 2026-08-17 and is not any more: the Reviews tab
  // is Bingd's own public Notes now, so TMDB's had no reader, and asking for data
  // nothing renders is a retention obligation for nothing (`20260817001000`).
  return request(
    `/movie/${id}`,
    { append_to_response: 'credits,videos,release_dates' },
    charge,
  );
}

export function seriesDetail(id: number, charge?: Charge): Promise<TmdbSeriesDetail> {
  // `content_ratings` rather than `release_dates`: a series is rated once per country
  // and a film is rated per release event. Different shapes, different endpoints, and
  // `normalize.ts` reads each with its own function rather than a union.
  return request(
    `/tv/${id}`,
    { append_to_response: 'credits,videos,content_ratings' },
    charge,
  );
}

/**
 * The two reads the scheduled release refresh makes (`release-refresh`, 20260930000100).
 *
 * Leaner than `movieDetail` / `seriesDetail` on purpose: the refresh re-reads the same
 * subjects on a cadence and renders nothing, so credits and trailers would be payload
 * with no reader. A film still appends `release_dates`, the per-country release events
 * the detail call has always fetched and, until this, thrown away after reading one
 * certification. A series needs no append: its status and every season's `air_date` are
 * on the base response. One request each, uncharged (service_role).
 */
export function movieReleaseDetail(id: number): Promise<TmdbMovieDetail> {
  return request(`/movie/${id}`, { append_to_response: 'release_dates' });
}

export function seriesReleaseDetail(id: number): Promise<TmdbSeriesDetail> {
  return request(`/tv/${id}`);
}

export function seasonDetail(
  seriesId: number,
  seasonNumber: number,
  charge?: Charge,
): Promise<TmdbSeasonDetail> {
  // No reviews. TMDB has no season-level reviews endpoint, and /tv/{id}/reviews
  // returns reviews of the *series* — attributing those to "Season 2" would put
  // somebody's words about a whole show under the wrong heading. See the header of
  // 20260817000500.
  return request(
    `/tv/${seriesId}/season/${seasonNumber}`,
    { append_to_response: 'credits,videos' },
    charge,
  );
}

/**
 * A person and everything TMDB credits them on.
 *
 * `combined_credits` is one appended response rather than the two separate
 * /person/{id}/movie_credits and /tv_credits calls, for the same reason detail
 * appends credits: it is free where they would be two more charged requests.
 *
 * The entries are search-shaped — `media_type`, `genre_ids`, `poster_path`,
 * `release_date` or `first_air_date` — so `fromSearchResult` normalizes them
 * unchanged. What they carry *in addition* is the part that belongs to the pairing
 * rather than to the film: `character` for a cast credit, `job` for a crew one.
 */
export type TmdbPersonCreditEntry = TmdbSearchResult & {
  credit_id?: string;
  character?: string | null;
  job?: string | null;
  department?: string | null;
  episode_count?: number | null;
  /**
   * TMDB's audience rating for the title (0–10) and how many votes it rests on. Read by
   * `personCredits` for the person page's TMDB-rating sort, and only ever through
   * `tmdbScore`, which refuses a rating too thin to mean anything.
   */
  vote_average?: number | null;
  vote_count?: number | null;
};

export type TmdbPersonDetail = {
  id: number;
  name: string;
  biography?: string | null;
  birthday?: string | null;
  deathday?: string | null;
  place_of_birth?: string | null;
  known_for_department?: string | null;
  profile_path?: string | null;
  popularity?: number;
  combined_credits?: {
    cast?: TmdbPersonCreditEntry[];
    crew?: TmdbPersonCreditEntry[];
  };
};

export function personDetail(
  id: number,
  charge?: Charge,
  patience?: RequestPatience,
): Promise<TmdbPersonDetail> {
  return request(`/person/${id}`, { append_to_response: 'combined_credits' }, charge, patience);
}

/**
 * One result of /search/person, as far as Cast search reads it.
 *
 * `known_for` is TMDB's own two-or-three most recognisable titles for the person,
 * search-shaped, and it arrives on the same response — so a result row can say *which*
 * Chris this is without a second request.
 */
export type TmdbPersonSearchResult = {
  id: number;
  name?: string | null;
  adult?: boolean;
  profile_path?: string | null;
  known_for_department?: string | null;
  popularity?: number;
  known_for?: {
    media_type?: string;
    title?: string | null;
    name?: string | null;
    original_language?: string | null;
  }[];
};

export function searchPeople(
  query: string,
  charge?: Charge,
  patience?: RequestPatience,
): Promise<{ results: TmdbPersonSearchResult[] }> {
  return request('/search/person', { query, include_adult: 'false', page: '1' }, charge, patience);
}

/**
 * One page of TMDB's most popular people, most popular first.
 *
 * Read only by the nightly trending refresh, into the popular-performer index Cast search
 * merges (20260919000100). The same result shape as /search/person.
 */
export function popularPeople(page: number): Promise<TmdbSearchPage<TmdbPersonSearchResult>> {
  return request('/person/popular', { page: String(page) });
}

// ---------------------------------------------------------------------------
// Where to watch
//
// TMDB republishes JustWatch's availability data on a `/watch/providers` route
// hanging off each title, and it is the one part of the API whose terms name a
// third party: "In order to use this data you must attribute the source of the
// data as JustWatch." The attribution lives on the screens that draw it.
//
// Three routes rather than one, because a season is not addressable any other way —
// exactly the shape `seasonDetail` already has, and for the same reason.
// ---------------------------------------------------------------------------

/**
 * One service, as TMDB publishes it inside a country's bucket.
 *
 * Four fields and every one of them optional, because this type is the boundary:
 * declaring only these is what stops `display_priority`, the ordering hint, and
 * anything TMDB adds later from reaching a screen. `normalize.ts` is the only
 * reader, and it drops an entry that cannot say who it is.
 */
export type TmdbWatchProvider = {
  provider_id?: number | null;
  provider_name?: string | null;
  logo_path?: string | null;
};

/**
 * The whole response: a country code to what is available in it.
 *
 * **Every country at once**, whatever `language` is set to — the route has no
 * region parameter, so the filtering is ours. A film on ten services in forty
 * markets is a large object, and none of it is stored or forwarded: the adapter
 * reads exactly one country's bucket and returns that.
 *
 * The three offer arrays are `unknown[]`, like `TmdbSeasonDetail.episodes` and for
 * the same reason: their elements are not guaranteed to be objects, and typing
 * them here would let a reader spread one without checking. `free` and `ads` are
 * deliberately absent — see `watchAvailability`.
 */
export type TmdbWatchProviders = {
  results?: Record<
    string,
    | {
        link?: string | null;
        flatrate?: unknown[];
        rent?: unknown[];
        buy?: unknown[];
      }
    | undefined
  >;
};

export function movieWatchProviders(id: number, charge?: Charge): Promise<TmdbWatchProviders> {
  return request(`/movie/${id}/watch/providers`, {}, charge);
}

export function seriesWatchProviders(id: number, charge?: Charge): Promise<TmdbWatchProviders> {
  return request(`/tv/${id}/watch/providers`, {}, charge);
}

/**
 * One season's availability.
 *
 * **Season-specific, with no fall back to the series**, which was considered and
 * rejected. A season is Bingd's rankable TV unit, so this is the page most TV
 * readers are on — and answering it with the *show's* availability would say
 * Season 1 is on Netflix when it is Season 3 that is. Saying nothing is the
 * honest answer to a question the provider has no data for, and it is the same
 * rule the score circle follows below its sample floor.
 */
export function seasonWatchProviders(
  seriesId: number,
  seasonNumber: number,
  charge?: Charge,
): Promise<TmdbWatchProviders> {
  return request(`/tv/${seriesId}/season/${seasonNumber}/watch/providers`, {}, charge);
}
