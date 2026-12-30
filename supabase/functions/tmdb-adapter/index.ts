/**
 * tmdb-adapter — the sole holder of the TMDB key and the sole caller of TMDB (AD-8).
 *
 * Twelve actions, split by who may call them:
 *
 *   search    signed-in user   Titles TMDB knows and the local catalogue does not.
 *                              Writes them through, returns them Bingd-shaped.
 *                              One page per call, exact titles first.
 *   detail    signed-in user   Fills one title in: runtime, overview, artwork,
 *                              seasons, credits, trailers, certification. For a
 *                              season it also returns that season's episodes, off
 *                              the same response, for the Episodes tab.
 *   season-episodes
 *             signed-in user   One season's episodes on their own, for a tab whose
 *                              cache `detail` did not seed. Reads nothing into the
 *                              catalogue and writes nothing: episodes are display
 *                              metadata, never stored (PRD §10).
 *   watch-providers
 *             signed-in user   Where one title can be watched in one country, from
 *                              JustWatch by way of TMDB. Reads nothing and writes
 *                              nothing: availability is display metadata on the
 *                              provider's own clock, never stored.
 *   similar   signed-in user   Caches what TMDB associates with one title, as the
 *                              `similar` facet. The candidate source behind For You.
 *   person    signed-in user   Caches one person and the titles TMDB credits them
 *                              on, writing those titles into the catalogue first.
 *   search-people
 *             signed-in user   Performers TMDB knows by a name, for Cast search.
 *                              Writes nothing; ranks with the popular-performer index.
 *   trending  service_role     Refreshes the four trending provider_list_cache lists
 *                              and the popular.people index. The client reads that
 *                              table directly; this only fills it.
 *   enrich    service_role     Drains tmdb_enrich_due. The Wikidata seed has ids
 *                              and no artwork; this is what gives it posters.
 *   refresh   service_role     Drains media_refresh_due, which is what keeps
 *                              provider data inside PRD §19's six-month window.
 *   hydrate-seasons
 *             service_role     Walks season_hydration_due behind a cursor, re-reading
 *                              each series' whole season list. The scoped backfill for
 *                              the counts a stale deployment never wrote.
 *   release-refresh
 *             service_role     Re-reads the named release subjects (films and series
 *                              somebody explicitly cares about) and hands each read to
 *                              release_observe. Posted by the pg_cron release tick
 *                              (20260930000100). Notifies nobody.
 *
 * `detail` also offers its film and series reads to release_observe, which ignores any
 * title release awareness is not tracking. Best-effort: a failure there is logged and
 * never reaches the screen that asked for the detail.
 *
 * Errors use the BGnnn vocabulary from api.md §8 so the client can respond to a
 * class of failure rather than parse a message.
 */

import {
  adminClient,
  catalogueRow,
  countEnrichmentBacklog,
  dueForEnrichment,
  dueForRefresh,
  dueForSeasonHydration,
  claimFacet,
  claimPerson,
  noteRequest,
  observeRelease,
  observeReleaseFailure,
  putFacet,
  putList,
  putPeopleIndex,
  putPerson,
  readCatalogueKin,
  readCreditedTitles,
  readPeopleIndex,
  RateLimited,
  searchResultsFor,
  tmdbIdOf,
  upsertSeasons,
  upsertTitles,
  type CatalogueKin,
  UnknownFacet,
  type Db,
} from './store.ts';
import {
  castSearchResults,
  peopleIndexEntries,
  rankCast,
  creditsFacet,
  videosFacet,
  episodesOf,
  fromMovieDetail,
  fromSeasonDetail,
  fromSeriesDetail,
  movieReleaseObservation,
  personCredits,
  personRecord,
  seasonTarget,
  seasonsOf,
  seriesReleaseObservation,
  watchAvailability,
  type CastSearchResult,
  type Episode,
  type ReleaseObservation,
  type TitleRow,
  type WatchAvailability,
} from './normalize.ts';
import * as tmdb from './tmdb.ts';
import { MAX_SEARCH_PAGE, normalizeList, qualifierCues, searchTitlePage, type MatchCue } from './search.ts';
import { fillTitleBlend } from './similar-title.ts';
import { pageOneCastSearch, peopleFromSearch, withinDeadline, withKnownLanguages, type TitleCastMatch } from './title-cast.ts';
import { bearerToken, projectRefOf, serviceRoleResolverFromEnv, serviceRoleShapeProblem } from '../_shared/auth.ts';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

/**
 * TMDB's own guidance is to stay well inside about fifty requests a second, and a
 * batch of fifty issued at once is also fifty sockets from one isolate. Eight keeps
 * a hundred-title pass under ten seconds without approaching either limit.
 */
const BATCH_CONCURRENCY = 8;

/** One invocation's ceiling. A caller loops rather than asking for the world. */
const MAX_BATCH = 100;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json' },
  });

const fail = (code: string, message: string, status: number) =>
  json({ error: { code, message } }, status);

// ---------------------------------------------------------------------------
// Who is asking
// ---------------------------------------------------------------------------

type Caller = { kind: 'user'; id: string } | { kind: 'service' };

/**
 * The service-role decision, in `_shared/auth.ts` (IQA round 1, 2026-12-19; shared with
 * `push-sender` and `letterboxd-import` since round 2).
 *
 * It used to read the `role` claim with `atob` and trust it, which was safe only while
 * `verify_jwt = true` held on every deploy path. Now a token is the service role when it
 * **is** the injected `SUPABASE_SERVICE_ROLE_KEY` (constant-time), or when it is a
 * well-formed, unexpired, same-project JWT claiming `service_role` that **PostgREST itself
 * accepts**, which checks the signature this function cannot. Turning `verify_jwt` off no
 * longer makes the service-role actions forgeable. It is still on, as the first gate.
 *
 * One per isolate, so a confirmed token is not re-confirmed on every tick, and a refused one
 * is not re-asked about on every replay.
 */
const isServiceRole = serviceRoleResolverFromEnv();

async function resolveCaller(db: Db, req: Request): Promise<Caller | null> {
  const token = bearerToken(req.headers.get('Authorization'));
  if (!token) return null;

  // Recognised before `getUser`, which would resolve a service key to no user and
  // report it as an anonymous caller.
  if (await isServiceRole(token)) return { kind: 'service' };

  // Said out loud, without the token: an operator whose job starts failing with BG401
  // after this change needs to know it was the service-role check that refused.
  if (serviceRoleShapeProblem(token, { projectRef: projectRefOf(Deno.env.get('SUPABASE_URL')) }) === null) {
    console.warn('tmdb-adapter: a token claiming service_role was not confirmed by the platform');
  }

  const { data, error } = await db.auth.getUser(token);
  if (error || !data.user) return null;
  return { kind: 'user', id: data.user.id };
}

/**
 * The per-attempt charge for one user's invocation.
 *
 * Handed to `tmdb.ts`, which calls it immediately before every outbound attempt —
 * including retries, which is the part that took two rounds of review to get right.
 * A charged unit and an HTTP request are the same thing now.
 *
 * Never constructed for a service-role caller: `enrich`, `refresh` and `trending` are
 * operator jobs, and there is no user whose ceiling they belong against.
 */
const chargeTo = (db: Db, userId: string) => () => noteRequest(db, userId);

// ---------------------------------------------------------------------------
// search
// ---------------------------------------------------------------------------

async function handleSearch(
  db: Db,
  query: string,
  limit: number,
  userId: string,
  page = 1,
) {
  const trimmed = query.trim();
  // The same floor useTitleSearch applies. Below it every query matches half of
  // TMDB and spends a provider request to do it. Nothing is charged for a query that
  // returns here, because nothing is spent — it used to be charged before this line.
  if (trimmed.length < 2) return json({ results: [], page: 1, total_pages: 1 });

  // Charged per outbound attempt rather than per call: the search, the genre lists if
  // a result names a genre the shipped table does not know, and every retry of either.
  const charge = chargeTo(db, userId);

  // In sequence rather than beside the genre lists, because which genres it needs is
  // only known once the results are. One request for a search, not three — see
  // `KNOWN_GENRES` in tmdb.ts for the measurement that made that the fix.
  //
  // **One page per call** (2026-09-14). Page 1 is what a search asks for; a later page is
  // asked for only when the reader scrolls to the end of the list. TMDB's own
  // `total_pages` says whether one exists, capped at `MAX_SEARCH_PAGE`.
  // Started beside the provider request rather than after it: a database read, bounded by
  // its own deadline, so it adds no waiting a search did not already do.
  const performers = page === 1 ? popularPerformers(db) : Promise.resolve([]);
  // The provider half, including the one bounded extra request on page 1 (the exact-title
  // recovery, or a qualified search's retrieval): see `searchTitlePage` in search.ts.
  const { rows, totalPages, recovered, results, qualifier } = await searchTitlePage(trimmed, page, limit, {
    multi: (text, n) => tmdb.searchMulti(text, charge, n),
    movies: (text, patience, filters) => tmdb.searchKind('movie', text, charge, 1, patience, filters),
    genres: (list) => tmdb.genreNames(charge, tmdb.genreIdsOf(list)),
  });
  const rawPeople = results.filter((result) => result.media_type === 'person') as tmdb.TmdbPersonSearchResult[];
  const pagePeople = castSearchResults(rawPeople, MAX_CAST_CANDIDATES);

  /**
   * **A title and a cast member** ("Dune Zendaya", "Happy Days Tamannaah", #396), page 1
   * only, and only when no title on it accounts for every word typed: see `title-cast.ts`.
   * The performer comes from the index this search already reads, the people this page
   * already returned, or one /search/person request. Their acting credits come from the
   * person page's own cache (`handlePerson`): free when cached, one charged request
   * otherwise. A title is returned only when those credits name it. The whole of it is
   * bounded by `CAST_DEADLINE_MS`, so a slow provider never holds page 1 longer than that.
   *
   * A query read as a title plus a language or a year whose title is nowhere on the page
   * ("Nani Telugu") reads the words as a performer instead: their acting credits in that
   * original language or year (`qualifiedCastSearch`, B403Q). Never both searches, so the
   * qualifier word is never spent on a person search of its own.
   */
  const castSources = {
    performers: () => performers,
    searchPeople: async (name: string) => {
      const found = (await tmdb.searchPeople(name, charge, CAST_PATIENCE)).results;
      return peopleFromSearch(found, MAX_CAST_CANDIDATES);
    },
    credits: async (personId: number) => {
      await handlePerson(db, personId, userId, CAST_PATIENCE);
      return readCreditedTitles(db, personId);
    },
  };
  const cast: TitleCastMatch =
    page === 1
      ? await withinDeadline(
          pageOneCastSearch(trimmed, rows, qualifier, castSources, withKnownLanguages(pagePeople, rawPeople)),
          CAST_DEADLINE_MS,
          NO_CAST,
        )
      : NO_CAST;

  // Verified titles lead, as ordinary catalogue rows; the page follows, less any repeat.
  const verified = new Set(cast.ids);
  const stored = await storeKeyed(db, rows);
  const ids = [...cast.ids, ...stored.map((row) => row.id).filter((id) => !verified.has(id))];

  /**
   * **What matched, said on the row** (B403Q): the language a qualified search matched, and
   * the performer whose confirmed credits put a title here. Additive: a client that predates
   * it reads the result as before.
   */
  const cues = new Map<string, MatchCue>();
  const byLanguage = qualifierCues(rows, qualifier);
  for (const row of stored) {
    const cue = byLanguage.get(row.key);
    if (cue) cues.set(row.id, cue);
  }
  for (const id of cast.ids) {
    cues.set(id, {
      ...(cast.person ? { person: cast.person.name } : {}),
      ...(qualifier?.language ? { language: qualifier.language } : {}),
    });
  }

  return json({
    results: (await searchResultsFor(db, ids)).map((result) => {
      const cue = cues.get(result.id);
      return cue ? { ...result, match: cue } : result;
    }),
    page,
    total_pages: totalPages,
    /** How many exact titles the recovery request added. Zero when it was not made. */
    recovered,
    /**
     * The performers the same response named, for the Cast section under All.
     *
     * **Free.** /search/multi already returns people beside titles, and they used to be
     * dropped here — so surfacing Leonardo DiCaprio on a search for his name costs no
     * request beyond the title search that was being made anyway, and the per-account
     * ceiling is unchanged. The Cast chip's own `search-people` is the deeper list.
     *
     * Performers only, nothing written anywhere, ranked by `rankCast` with the popular-
     * performer index exactly as `search-people` ranks them — so the Cast preview under All
     * and the Cast chip agree on who comes first. The index is a database read, not a
     * provider request. Additive: a client that predates it reads `results` and nothing else.
     */
    // Page 1 only: the Cast section under All is built once, from the first answer.
    people:
      page === 1
        ? rankCast(
            trimmed,
            pagePeople,
            await performers,
            MAX_SEARCH_PEOPLE,
          )
        : [],
  });
}

/**
 * The title + cast fallback's patience (#396, Codex review). It is optional enrichment of a
 * page that has already been answered, so like the exact-title recovery it gets one attempt
 * per request and a short timeout, and the whole of it a deadline: a slow or failing
 * provider costs page 1 at most `CAST_DEADLINE_MS`, never three attempts of eight seconds.
 */
const CAST_PATIENCE: tmdb.RequestPatience = { retries: 0, timeoutMs: 3_000 };
const CAST_DEADLINE_MS = 4_000;
const NO_CAST: TitleCastMatch = { ids: [], person: null, title: null };

/** How many performers a title search hands back. The client shows at most three. */
const MAX_SEARCH_PEOPLE = 5;

/** Every performer one TMDB page can hold, considered before ranking cuts to a limit. */
const MAX_CAST_CANDIDATES = 20;

// ---------------------------------------------------------------------------
// The popular-performer index
// ---------------------------------------------------------------------------

/**
 * TMDB /person/popular pages the nightly refresh reads: 1,000 people.
 *
 * Measured 2026-09-14: the fiftieth page ends at popularity 3.6, and it held every star a
 * short name buried (DiCaprio #122, Robbie #257, Chalamet #389). Fifty requests a night per
 * project, on the service role, never a user's hourly ceiling.
 */
const POPULAR_PEOPLE_PAGES = 50;

/** Pages fetched at once. TMDB allows far more; five keeps a slow night polite. */
const POPULAR_PEOPLE_CONCURRENCY = 5;

/** An index older than this is not used: Cast search falls back to TMDB's own order. */
const PEOPLE_INDEX_MAX_AGE_MS = 14 * 24 * 60 * 60_000;

/** How long one isolate keeps the index it read, so a burst of searches reads it once. */
const PEOPLE_INDEX_MEMO_MS = 10 * 60_000;

/**
 * How long a search waits for the index before answering without it (independent review).
 * A cold isolate reads ~160 KB; a slow database must not become a slow search.
 */
const PEOPLE_INDEX_DEADLINE_MS = 800;

let peopleIndexMemo: { at: number; people: CastSearchResult[] } | null = null;
let peopleIndexLoading: Promise<CastSearchResult[]> | null = null;

/**
 * The popular-performer index, for ranking a Cast query. **Never fails a search**: a missing,
 * stale or unreadable index is an empty one, and the search answers in TMDB's order ranked by
 * name, which is what it did before the index existed.
 */
function popularPerformers(db: Db): Promise<CastSearchResult[]> {
  const now = Date.now();
  if (peopleIndexMemo && now - peopleIndexMemo.at < PEOPLE_INDEX_MEMO_MS) {
    return Promise.resolve(peopleIndexMemo.people);
  }

  // One read per isolate at a time; a read that outlives a search's deadline still lands
  // in the memo for the next search.
  peopleIndexLoading ??= (async () => {
    try {
      const row = await readPeopleIndex(db);
      const fetchedAt = row ? Date.parse(row.fetched_at) : Number.NaN;
      const people =
        row && Number.isFinite(fetchedAt) && Date.now() - fetchedAt < PEOPLE_INDEX_MAX_AGE_MS
          ? peopleIndexEntries(row.payload)
          : [];
      peopleIndexMemo = { at: Date.now(), people };
      return people;
    } catch (cause) {
      console.warn('tmdb-adapter popular performer index unavailable', (cause as Error).message);
      // Not memoised: the next search tries the read again.
      return [];
    } finally {
      peopleIndexLoading = null;
    }
  })();

  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<CastSearchResult[]>((resolve) => {
    timer = setTimeout(() => resolve([]), PEOPLE_INDEX_DEADLINE_MS);
  });
  return Promise.race([peopleIndexLoading, deadline]).finally(() => clearTimeout(timer));
}

/**
 * Reads TMDB's popular people into the index, all pages or none.
 *
 * A page that still fails after the request's own retries fails the whole refresh, and the
 * previous index keeps serving: an index with a hole in it would drop whoever was on the
 * missing page for a day, silently, which is worse than a day-old list.
 */
async function refreshPopularPerformers(db: Db): Promise<number> {
  const pages: tmdb.TmdbPersonSearchResult[][] = [];
  for (let first = 1; first <= POPULAR_PEOPLE_PAGES; first += POPULAR_PEOPLE_CONCURRENCY) {
    const batch = [];
    for (let page = first; page < first + POPULAR_PEOPLE_CONCURRENCY && page <= POPULAR_PEOPLE_PAGES; page++) {
      // One more attempt for a page before the whole refresh fails: `request` retries a
      // rate limit or a dropped connection, not a 5xx (independent review).
      batch.push(
        tmdb
          .popularPeople(page)
          .catch(() => tmdb.popularPeople(page))
          .then((answer) => answer.results ?? []),
      );
    }
    pages.push(...(await Promise.all(batch)));
  }

  const people = castSearchResults(pages.flat(), POPULAR_PEOPLE_PAGES * 20);
  await putPeopleIndex(db, people);
  peopleIndexMemo = null;
  return people.length;
}


/**
 * Writes the rows and hands back their Bingd ids in the order TMDB gave them.
 *
 * `INSERT ... RETURNING` makes no promise about row order once ON CONFLICT is
 * involved, and the provider's own ordering — relevance for a search, trend rank
 * for a trending list — is the only ordering signal these rows have. `popularity`
 * was written by this same request, so re-sorting on it would derive a worse copy
 * of the answer we were already handed.
 */
async function storeInOrder(db: Db, rows: TitleRow[]): Promise<string[]> {
  return (await storeKeyed(db, rows)).map((row) => row.id);
}

/** `storeInOrder`, keeping each id's `kind:tmdb_id`, so a search can say why a row matched. */
async function storeKeyed(db: Db, rows: TitleRow[]): Promise<{ id: string; key: string }[]> {
  const stored = await upsertTitles(db, rows);
  const byKey = new Map(stored.map((row) => [`${row.kind}:${row.tmdbId}`, row.id]));
  return rows.flatMap((row) => {
    const key = `${row.kind}:${row.tmdb_id}`;
    const id = byKey.get(key);
    return id ? [{ id, key }] : [];
  });
}

// ---------------------------------------------------------------------------
// trending
// ---------------------------------------------------------------------------

/**
 * The four trending lists `provider_list_cache` holds, and the TMDB route behind each. The fifth
 * row, `popular.people`, is written by `refreshPopularPerformers`.
 *
 * `series` on our side is `tv` on theirs. The key uses media_kind because that is
 * what the payload's rows are — see the header of 20260816000900.
 */
const TRENDING_LISTS = [
  { key: 'trending.movie.day', kind: 'movie', window: 'day' },
  { key: 'trending.movie.week', kind: 'movie', window: 'week' },
  { key: 'trending.series.day', kind: 'tv', window: 'day' },
  { key: 'trending.series.week', kind: 'tv', window: 'week' },
] as const;

/** One TMDB trending page. Asking for more would be a second request per list. */
const TRENDING_SIZE = 20;

/**
 * Refreshes all four trending lists, then the popular-performer index.
 *
 * The titles are written through `tmdb_upsert_titles` first and the cached payload
 * holds only their ids, so the poster and overview a trending row renders come from
 * `media_items` and expire on the retention clock rather than on this six-hour one.
 *
 * A list that fails is skipped rather than failing the call: three fresh lists and
 * one stale one is a better outcome than four stale ones, and the stale one still
 * has its previous payload to serve until it is refreshed.
 */
async function handleTrending(db: Db) {
  const genres = await tmdb.genreNames();
  const written: Record<string, number> = {};
  const failed: string[] = [];

  for (const list of TRENDING_LISTS) {
    try {
      const { results } = await tmdb.trending(list.kind, list.window);
      // The kind is asserted rather than read back. TMDB does send `media_type` on
      // these responses today, and a comment here used to say it "is not relied on"
      // — which was wrong, because `fromSearchResult` dropped any row without one.
      // The day TMDB stopped sending it, trending would have emptied silently.
      const ids = await storeInOrder(
        db,
        normalizeList(results, genres, TRENDING_SIZE, list.kind),
      );
      await putList(db, list.key, ids);
      written[list.key] = ids.length;
    } catch (cause) {
      console.error(`tmdb-adapter trending ${list.key} failed`, cause);
      failed.push(list.key);
    }
  }

  // The popular-performer index rides the same nightly job: another provider list that
  // belongs to no title. Its failure is reported like a list's, and the old index serves.
  try {
    written['popular.people'] = await refreshPopularPerformers(db);
  } catch (cause) {
    console.error('tmdb-adapter trending popular.people failed', cause);
    failed.push('popular.people');
  }

  return json({ action: 'trending', written, failed });
}

// ---------------------------------------------------------------------------
// similar
// ---------------------------------------------------------------------------

/** One TMDB page is twenty. More would be a second request for a longer tail. */
const SIMILAR_SIZE = 20;

/** How many same-language catalogue rows the title blend reads; it keeps the best ten. */
const CATALOGUE_ROWS = 60;

/** Genre ids by name, the way `media_items` stores them, for a catalogue row. */
const GENRE_IDS = new Map([...tmdb.knownGenres].map(([id, name]) => [name, id] as const));

/** A catalogue row back in the shape TMDB lists it, so the blend and the store treat it alike. */
function catalogueEntry(row: CatalogueKin, kind: 'movie' | 'tv'): tmdb.TmdbSearchResult {
  const isMovie = kind === 'movie';
  return {
    id: row.tmdb_id,
    media_type: kind,
    ...(isMovie
      ? { title: row.title, original_title: row.original_title ?? undefined, release_date: row.release_date ?? undefined }
      : { name: row.title, original_name: row.original_title ?? undefined, first_air_date: row.release_date ?? undefined }),
    overview: row.overview ?? undefined,
    poster_path: row.poster_path,
    backdrop_path: row.backdrop_path,
    original_language: row.original_language ?? undefined,
    genre_ids: row.genres.map((name) => GENRE_IDS.get(name)).filter((id): id is number => id !== undefined),
    popularity: row.popularity ?? undefined,
  };
}

/**
 * What TMDB associates with one title, cached as the `similar` facet.
 *
 * This is the candidate source behind For You. It is a **user** action, like `detail`
 * and unlike `trending`: a slate needs the titles associated with the handful of
 * films that person ranked highest, and nobody else's schedule knows which those are.
 * The cost is bounded on three sides — the client asks about at most six anchors,
 * `tmdb_claim_facet` lets exactly one caller in the world refresh a given facet at a
 * time, and every provider request this makes is charged to the caller's hourly
 * ceiling.
 *
 * "Every request" is the part that had to be fixed. Independent review found this
 * recording one and making three: the recommendations call, plus both genre lists on
 * a cold isolate. The ceiling is only a ceiling if it counts what actually goes out.
 *
 * A **season anchor resolves to its series**. TMDB has no season-level
 * recommendations, and the decision says discovery TV is series-level anyway. The
 * facet is written on the series row, which is where a later reader will look.
 */
async function handleSimilar(db: Db, mediaItemId: string, userId: string) {
  const row = await catalogueRow(db, mediaItemId);
  if (!row) return { id: mediaItemId, written: 0, reason: 'not_found' as const };

  // Where the facet belongs, which is not always what was asked about.
  const targetId = row.kind === 'season' ? row.parent_id : row.id;
  if (!targetId) return { id: mediaItemId, written: 0, reason: 'malformed_season' as const };

  // A season's parent is `not null` by constraint but is not constrained to *be* a
  // series, and this function is about to ask TMDB a /tv question about it. Ordinary
  // data cannot reach here — the adapter validates the parent when it inserts a
  // season — but the table does not enforce what this code assumes, so it is checked
  // rather than assumed. Raised by independent review.
  const target = targetId === row.id ? row : await catalogueRow(db, targetId);
  if (!target || (row.kind === 'season' && target.kind !== 'series')) {
    return { id: mediaItemId, written: 0, reason: 'malformed_season' as const };
  }

  const kind = row.kind === 'movie' ? 'movie' : 'tv';
  const tmdbId = row.kind === 'movie' ? row.tmdb_id : target.tmdb_id;
  // Checked before the claim, so a title TMDB cannot answer about does not hold a
  // two-minute claim that blocks nothing useful and expires into the same refusal.
  if (!tmdbId) return { id: targetId, written: 0, reason: 'no_tmdb_id' as const };

  // Atomic, and it subsumes the freshness check: losing means either the facet is
  // already good or somebody else is fetching it, and neither wants a second request.
  if (!(await claimFacet(db, targetId, 'similar'))) {
    return { id: targetId, written: 0, reason: 'cached' as const };
  }

  const charge = chargeTo(db, userId);
  const { results } = await tmdb.recommendations(kind, tmdbId, charge);
  const genres = await tmdb.genreNames(charge, tmdb.genreIdsOf(results));
  // `kind` as the fallback: /recommendations sends no `media_type` whatsoever, so
  // without it every row would be dropped and the facet would cache an empty list.
  const ids = await storeInOrder(db, normalizeList(results, genres, SIMILAR_SIZE, kind));

  // Written even when empty. An obscure title genuinely has no recommendations, and
  // caching that fact is what stops every slate rebuild asking TMDB again.
  await putFacet(db, targetId, 'similar', { ids });
  return { id: targetId, written: ids.length };
}

// ---------------------------------------------------------------------------
// similar-title (#398)
// ---------------------------------------------------------------------------

/**
 * Whether the title page's blended Similar is on: `app_config` key `similar.title_blend`,
 * `{"enabled": true}`. Off when the row is absent, unreadable or anything else, so the
 * safe state never depends on a migration having run.
 */
async function titleBlendEnabled(db: Db): Promise<boolean> {
  const { data, error } = await db
    .from('app_config')
    .select('value')
    .eq('key', 'similar.title_blend')
    .maybeSingle();
  if (error) return false;
  return (data?.value as { enabled?: unknown } | null)?.enabled === true;
}

/**
 * The title page's Similar list, cached as its **own** facet, `similar_title`.
 *
 * **For You and group picks are untouched by construction.** They read `similar`, which
 * `handleSimilar` alone writes, in TMDB's order. This writes a different facet and never
 * reads or rewrites that one, except to copy it while the switch is off.
 *
 * - **Switch off** (the default): the facet is a copy of `similar`'s ids, so the page shows
 *   what it shows today. `handleSimilar` fills `similar` if it is cold, and that is the only
 *   provider request.
 * - **Switch on**: `blendSimilar` over one detail request (keywords, recommendations and
 *   similar appended) and at most two `/discover` requests. At most three charged
 *   attempts under the same claim, cached for the facet's TTL. A failed call writes nothing.
 *
 * The facet has a TTL, so flipping the switch takes effect as entries expire. The release
 * runbook deletes the `similar_title` rows when it flips the switch either way.
 */
async function handleSimilarTitle(db: Db, mediaItemId: string, userId: string) {
  const row = await catalogueRow(db, mediaItemId);
  if (!row) return { id: mediaItemId, written: 0, reason: 'not_found' as const };
  const targetId = row.kind === 'season' ? row.parent_id : row.id;
  if (!targetId) return { id: mediaItemId, written: 0, reason: 'malformed_season' as const };
  const target = targetId === row.id ? row : await catalogueRow(db, targetId);
  if (!target || (row.kind === 'season' && target.kind !== 'series')) {
    return { id: mediaItemId, written: 0, reason: 'malformed_season' as const };
  }
  const kind = row.kind === 'movie' ? 'movie' : 'tv';
  const tmdbId = row.kind === 'movie' ? row.tmdb_id : target.tmdb_id;
  if (!tmdbId) return { id: targetId, written: 0, reason: 'no_tmdb_id' as const };

  const enabled = await titleBlendEnabled(db);

  if (!(await claimFacet(db, targetId, 'similar_title'))) {
    return { id: targetId, written: 0, reason: 'cached' as const };
  }

  if (!enabled) {
    // Today's list, unchanged: `similar`'s own ids, filled first if it is cold.
    await handleSimilar(db, mediaItemId, userId);
    const { data, error } = await db
      .from('media_cache')
      .select('payload')
      .eq('media_item_id', targetId)
      .eq('facet', 'similar')
      .maybeSingle();
    if (error) throw new Error(`media_cache: ${error.message}`);
    const copied = (data?.payload as { ids?: unknown } | null)?.ids;
    // Another caller holds `similar`'s own claim, so there is nothing to copy yet. Writing
    // `[]` here would cache "no similar titles" for a week. Leaving our claim to expire
    // shows the tab's "filling" state instead, with pull-to-refresh behind it.
    if (!Array.isArray(copied)) return { id: targetId, written: 0, reason: 'cached' as const };
    const ids = copied.filter((id): id is string => typeof id === 'string');
    await putFacet(db, targetId, 'similar_title', { ids, source: 'similar' });
    return { id: targetId, written: ids.length, source: 'similar' as const };
  }

  const charge = chargeTo(db, userId);
  // The built-in table keeps an unknown genre from triggering two extra requests.
  const blend = await fillTitleBlend<tmdb.TmdbSearchResult>(tmdbId, {
    kind,
    titleSignals: (patience) => tmdb.titleSignals(kind, tmdbId, charge, patience),
    discover: (filters, patience) => tmdb.discover(kind, filters, charge, patience),
    // Free: our own catalogue, for the films TMDB never tagged (B403Q).
    catalogue: async ({ language, terms }) =>
      (await readCatalogueKin(db, kind, language, terms, CATALOGUE_ROWS)).map((row) => catalogueEntry(row, kind)),
  });
  const ids = await storeInOrder(db, normalizeList(blend.entries, new Map(tmdb.knownGenres), SIMILAR_SIZE, kind));

  await putFacet(db, targetId, 'similar_title', { ids, source: 'blend', keywords: blend.keywords });
  return { id: targetId, written: ids.length, source: 'blend' as const };
}

// ---------------------------------------------------------------------------
// detail
// ---------------------------------------------------------------------------

/**
 * Fills in one catalogue row and returns whether anything was written.
 *
 * A season is enriched through its parent, because TMDB has no endpoint that
 * takes a season's own id: the route is /tv/{series}/season/{n}.
 *
 * **A season also returns its episodes.** That response already carries them — it is
 * where `episode_count` has come from since `20260820000400` — so handing the
 * normalized list back costs no additional provider request, and the season page
 * whose mount triggered this enrichment can seed its Episodes tab out of the answer
 * it was already waiting for. Nothing is stored; see `episodesOf`.
 */
async function enrichOne(
  db: Db,
  mediaItemId: string,
  // Present for `detail`, absent for the two maintenance batches: those run as
  // service_role against nobody's ceiling.
  charge?: tmdb.Charge,
  /**
   * Whether to normalize the season's episodes into the reply.
   *
   * True only for `detail`, which is a screen waiting for an answer. The
   * maintenance batches run a hundred seasons per invocation and render nothing, so
   * building two hundred episode objects per row there would be work whose only
   * consumer is the garbage collector. Gated explicitly rather than on `charge`
   * being present, which is a fact about billing and not about who is listening.
   */
  withEpisodes = false,
): Promise<{ enriched: boolean; reason?: string; episodes?: Episode[] }> {
  const row = await catalogueRow(db, mediaItemId);
  if (!row) return { enriched: false, reason: 'not_found' };

  if (row.kind === 'season') {
    if (!row.parent_id || row.season_number === null) {
      return { enriched: false, reason: 'malformed_season' };
    }
    const seriesTmdbId = await tmdbIdOf(db, row.parent_id);
    if (!seriesTmdbId) return { enriched: false, reason: 'no_tmdb_id' };

    const detail = await tmdb.seasonDetail(seriesTmdbId, row.season_number, charge);
    await upsertSeasons(db, row.parent_id, [fromSeasonDetail(detail)]);
    if (detail.credits) await putFacet(db, row.id, 'credits', creditsFacet(detail.credits));
    if (detail.videos) await putFacet(db, row.id, 'videos', videosFacet(detail.videos));
    // Additive, and only ever on a season. A client that predates the Episodes tab
    // reads `enriched` off this object and never looks at the rest, so the field is
    // invisible to every build already in the field.
    return withEpisodes ? { enriched: true, episodes: episodesOf(detail) } : { enriched: true };
  }

  if (!row.tmdb_id) return { enriched: false, reason: 'no_tmdb_id' };

  if (row.kind === 'movie') {
    const detail = await tmdb.movieDetail(row.tmdb_id, charge);
    const readAt = new Date().toISOString();
    await upsertTitles(db, [fromMovieDetail(detail)]);
    if (detail.credits) await putFacet(db, row.id, 'credits', creditsFacet(detail.credits));
    if (detail.videos) await putFacet(db, row.id, 'videos', videosFacet(detail.videos));
    await offerRelease(db, movieReleaseObservation(row.id, detail, readAt));
    return { enriched: true };
  }

  const detail = await tmdb.seriesDetail(row.tmdb_id, charge);
  const readAt = new Date().toISOString();
  const [stored] = await upsertTitles(db, [fromSeriesDetail(detail)]);
  if (stored) await upsertSeasons(db, stored.id, seasonsOf(detail));
  if (detail.credits) await putFacet(db, row.id, 'credits', creditsFacet(detail.credits));
  if (detail.videos) await putFacet(db, row.id, 'videos', videosFacet(detail.videos));
  await offerRelease(db, seriesReleaseObservation(row.id, detail, readAt));
  return { enriched: true };
}

/**
 * Offers a read the detail path already made to release awareness, which keeps it only
 * for a title it is tracking. **Best-effort, and never the screen's problem:** a detail
 * page must not fail because a release observation did. The scheduled refresh is the
 * mechanism; this only means a title opened on its release day is confirmed by the read
 * that opened it rather than waiting for the next tick.
 */
async function offerRelease(db: Db, observation: ReleaseObservation) {
  try {
    await observeRelease(db, observation);
  } catch (cause) {
    console.warn('tmdb-adapter release observe failed', (cause as Error).message);
  }
}

// ---------------------------------------------------------------------------
// release-refresh
// ---------------------------------------------------------------------------

/** One tick's ceiling. The SQL posts at most `release.refresh_batch` (40). */
const MAX_RELEASE_BATCH = 100;

/**
 * Four at a time rather than `BATCH_CONCURRENCY`: this runs every hour on a schedule, and
 * there is no screen waiting for it.
 */
const RELEASE_CONCURRENCY = 4;

/**
 * Reads one release subject and hands the read to `release_observe`. The catalogue write
 * comes first, so a season TMDB has just announced exists as a row before the observation
 * names it. Anything that goes wrong is recorded against the subject, which backs it off;
 * a failed read never touches release state.
 */
async function releaseRefreshOne(db: Db, id: string): Promise<'observed' | 'skipped' | 'failed'> {
  try {
    const row = await catalogueRow(db, id);
    if (!row || (row.kind !== 'movie' && row.kind !== 'series')) return 'skipped';
    if (!row.tmdb_id || row.tmdb_id <= 0) {
      await observeReleaseFailure(db, id, 'no_tmdb_id');
      return 'failed';
    }

    if (row.kind === 'movie') {
      const detail = await tmdb.movieReleaseDetail(row.tmdb_id);
      const readAt = new Date().toISOString();
      await upsertTitles(db, [fromMovieDetail(detail)]);
      await observeRelease(db, movieReleaseObservation(row.id, detail, readAt));
      return 'observed';
    }

    const detail = await tmdb.seriesReleaseDetail(row.tmdb_id);
    const readAt = new Date().toISOString();
    const [stored] = await upsertTitles(db, [fromSeriesDetail(detail)]);
    if (stored) await upsertSeasons(db, stored.id, seasonsOf(detail));
    await observeRelease(db, seriesReleaseObservation(row.id, detail, readAt));
    return 'observed';
  } catch (cause) {
    const message = cause instanceof tmdb.TmdbError
      ? `TMDB ${cause.status}`
      : (cause as Error).message ?? 'unknown';
    try {
      await observeReleaseFailure(db, id, message);
    } catch (inner) {
      console.error('tmdb-adapter release failure not recorded', (inner as Error).message);
    }
    return 'failed';
  }
}

async function releaseRefreshBatch(db: Db, ids: string[]) {
  const counts = { observed: 0, skipped: 0, failed: 0 };
  const queue = [...ids];
  const workers = Array.from({ length: Math.min(RELEASE_CONCURRENCY, queue.length) }, async () => {
    for (;;) {
      const id = queue.shift();
      if (!id) return;
      counts[await releaseRefreshOne(db, id)] += 1;
    }
  });
  await Promise.all(workers);
  return counts;
}

// ---------------------------------------------------------------------------
// season-episodes
// ---------------------------------------------------------------------------

/**
 * One season's episodes, for the Episodes tab, without touching the catalogue.
 *
 * **The fallback, not the usual path.** A season page enriches on mount and
 * `detail` already returns this same list off the same provider response, so the
 * common flow costs no request at all. This exists for the cases the seeding cannot
 * cover: an enrichment that failed silently, a row complete enough that `detail` was
 * never called, or a reader who opened the tab in a session where the seed was
 * evicted.
 *
 * **A user action, and charged.** It spends a provider request on somebody's behalf,
 * exactly like `detail`, `similar` and `person`, so it observes the same hourly
 * ceiling and there is deliberately no service-role path into it.
 *
 * **Nothing here is caller-controlled.** The body carries one Bingd uuid. The series
 * id and the season number are read out of `media_items`, which is the same trusted
 * resolution `enrichOne` performs, so no part of the outbound URL comes from the
 * request. That is the property worth stating: this is not a proxy.
 *
 * Read-only by design. `detail` is what keeps the catalogue current; a tab asking
 * what is in a season should not be a write.
 */
async function handleSeasonEpisodes(db: Db, mediaItemId: string, userId: string) {
  const row = await catalogueRow(db, mediaItemId);
  if (!row) return { id: mediaItemId, episodes: [], reason: 'not_found' as const };

  // Read before the target is resolved, and only when there is a parent to read.
  const parent = row.parent_id ? await catalogueRow(db, row.parent_id) : null;

  // Every refusal, in one pure function that tests can reach. Nothing below this
  // line comes from the request body.
  const target = seasonTarget(row, parent);
  if (!target.ok) return { id: mediaItemId, episodes: [], reason: target.reason };

  const detail = await tmdb.seasonDetail(
    target.seriesTmdbId,
    target.seasonNumber,
    // Charged per outbound attempt, retries included, exactly as `detail` is. There
    // is no path through this handler that reaches TMDB uncharged.
    chargeTo(db, userId),
  );
  return { id: mediaItemId, episodes: episodesOf(detail) };
}

// ---------------------------------------------------------------------------
// watch-providers
// ---------------------------------------------------------------------------

/**
 * Where one title can be watched, in one country, right now.
 *
 * **Read-only and stored nowhere**, exactly like `season-episodes` and for the same
 * reason: this is provider reference data a block on a screen renders, it moves on
 * the provider's schedule rather than ours, and persisting it would put a third
 * party's payload under PRD §19's retention window for every title anybody opens.
 * There is no facet, no cache table and no migration behind this action.
 *
 * **A user action, and charged.** It spends one provider request on somebody's
 * behalf, so it observes the same hourly ceiling `detail`, `similar`, `person` and
 * `season-episodes` observe, and there is deliberately no service-role path into it.
 *
 * **Nothing here is caller-controlled except the country.** The body carries one
 * Bingd uuid and a two-letter region; the TMDB id and — for a season — the series id
 * and season number are read out of `media_items`, so no part of the outbound URL
 * comes from the request. The region never reaches the URL at all: the route has no
 * region parameter, and `watchAvailability` uses the code to pick a key out of the
 * response. This is not a proxy.
 *
 * **One request per call, always.** A season asks the season route and stops there;
 * see `seasonWatchProviders` for why it does not fall back to its series.
 *
 * A title with no provider data for the region comes back with an empty list and no
 * link, which is a real answer rather than a failure — the client hides the block.
 */
async function handleWatchProviders(
  db: Db,
  mediaItemId: string,
  region: unknown,
  userId: string,
): Promise<
  ({ id: string; reason?: 'not_found' | 'no_tmdb_id' | 'malformed_season' } & Partial<
    WatchAvailability
  >)
> {
  const row = await catalogueRow(db, mediaItemId);
  if (!row) return { id: mediaItemId, reason: 'not_found' };

  const charge = chargeTo(db, userId);
  let payload;

  if (row.kind === 'season') {
    // The same trusted resolution `season-episodes` performs, through the same pure
    // function, so the three refusals are the ones already covered by tests.
    const parent = row.parent_id ? await catalogueRow(db, row.parent_id) : null;
    const target = seasonTarget(row, parent);
    if (!target.ok) {
      return {
        id: mediaItemId,
        // `not_a_season` is unreachable on this branch — the kind was just checked —
        // so the two the caller can actually see are named and the third is folded
        // into the malformed case rather than invented as a new code.
        reason: target.reason === 'no_tmdb_id' ? 'no_tmdb_id' : 'malformed_season',
      };
    }
    payload = await tmdb.seasonWatchProviders(target.seriesTmdbId, target.seasonNumber, charge);
  } else {
    if (!row.tmdb_id) return { id: mediaItemId, reason: 'no_tmdb_id' };
    payload =
      row.kind === 'movie'
        ? await tmdb.movieWatchProviders(row.tmdb_id, charge)
        : await tmdb.seriesWatchProviders(row.tmdb_id, charge);
  }

  return { id: mediaItemId, ...watchAvailability(payload, region) };
}

// ---------------------------------------------------------------------------
// person
// ---------------------------------------------------------------------------

/**
 * One person and the titles TMDB credits them on, cached in `person_cache`.
 *
 * A **user** action, like `detail` and `similar` and for the same reason: it is
 * triggered by somebody opening a screen, and no schedule knows which face they
 * tapped. Bounded on the same three sides — one page opens one person, the claim
 * lets exactly one caller in the world refresh a given person at a time, and every
 * provider request it makes is charged to the caller's hourly ceiling.
 *
 * The credited titles are written through `tmdb_upsert_titles` first, so the page
 * renders posters, years and titles out of `media_items` like every other surface in
 * the app, and a credit is a real catalogue row the reader can open, rank and add to
 * their watchlist. That write is the whole reason the person page stops being a view
 * of the reader's own catalogue: what it lists is now what TMDB knows, and opening
 * one of them is not an import step.
 */
async function handlePerson(
  db: Db,
  personId: number,
  userId: string,
  // The person page waits with the defaults; the title + cast search passes `CAST_PATIENCE`.
  patience?: tmdb.RequestPatience,
) {
  // Atomic, and it subsumes the freshness check: losing means either the row is
  // already good or somebody else is fetching it, and neither wants a second request.
  if (!(await claimPerson(db, personId))) {
    return { id: personId, written: 0, reason: 'cached' as const };
  }

  const charge = chargeTo(db, userId);
  const detail = await tmdb.personDetail(personId, charge, patience);
  const genres = await tmdb.genreNames(
    charge,
    tmdb.genreIdsOf([
      ...(detail.combined_credits?.cast ?? []),
      ...(detail.combined_credits?.crew ?? []),
    ]),
  );

  const { credits, total, castTotal, crewTotal, coverage } = personCredits(detail, genres);

  // Paired by key rather than by index. `storeInOrder` filters out rows that failed
  // to store, so its output is shorter than its input exactly when something went
  // wrong — and a positional join would then attach every later credit's character
  // name to the wrong film rather than dropping one.
  const stored = await upsertTitles(db, credits.map((credit) => credit.row));
  const idByKey = new Map(stored.map((row) => [`${row.kind}:${row.tmdbId}`, row.id]));

  const rows = credits
    .map((credit) => ({ credit, id: idByKey.get(`${credit.row.kind}:${credit.row.tmdb_id}`) }))
    .filter((entry): entry is { credit: (typeof credits)[number]; id: string } => Boolean(entry.id));

  await putPerson(db, personId, {
    person: personRecord(detail),
    credits: rows.map(({ credit, id }) => ({
      id,
      kind: credit.row.kind,
      role: credit.role,
      as: credit.as,
      // Additive. A client that predates the Cast/Crew split reads none of these four.
      crew_role: credit.crewRole,
      self: credit.self,
      // Additive, 2026-11-11: TMDB's confidence-weighted rating, or null below the vote
      // threshold. An older client ignores it.
      tmdb_score: credit.score,
    })),
    credit_total: total,
    cast_total: castTotal,
    crew_total: crewTotal,
    // Where each sort stops being complete (`KindCoverage`). Its absence is how the
    // client knows a row was cached before it existed, and says so rather than
    // presenting a date sort over the popularity caps as the whole career. Omitted too
    // when a credit failed to store: it is then in neither the list nor the record, and
    // a record that cannot see a loss must not be the one to say there was none.
    ...(rows.length === credits.length ? { coverage } : {}),
  });

  return { id: personId, written: rows.length, total };
}

// ---------------------------------------------------------------------------
// search-people
// ---------------------------------------------------------------------------

/**
 * Performers TMDB knows by a name, for the Cast filter on Search.
 *
 * **Read-only and stored nowhere**, like `watch-providers`. A result is a pointer to a
 * person page, and it is the page's own `person` action that caches a filmography and
 * writes the credited titles into the catalogue — so searching for somebody costs no
 * write, and tapping them costs what tapping a face in a cast strip always cost.
 *
 * **A user action, and charged**: one request, against the same hourly ceiling every
 * other screen-triggered fetch observes. The query is the only caller-controlled part of
 * the outbound URL, and it travels as a query parameter TMDB treats as text.
 */
async function handleSearchPeople(db: Db, query: string, limit: number, userId: string) {
  const trimmed = query.trim();
  // The same floor `search` applies, and for the same reason: nothing is spent below it.
  if (trimmed.length < 2) return json({ results: [] });

  const performers = popularPerformers(db);
  const { results } = await tmdb.searchPeople(trimmed, chargeTo(db, userId));
  // Ranked by name, then popularity, with the popular-performer index's name matches merged
  // in — see `rankCast`. The index is a database read: still one provider request a search.
  return json({
    results: rankCast(
      trimmed,
      castSearchResults(results, MAX_CAST_CANDIDATES),
      await performers,
      limit,
    ),
  });
}

// ---------------------------------------------------------------------------
// enrich and refresh
// ---------------------------------------------------------------------------

/**
 * Runs `enrichOne` over a batch, a few at a time.
 *
 * One title failing does not fail the batch. A maintenance pass over hundreds of
 * rows will meet a deleted TMDB id eventually, and abandoning the other ninety-nine
 * because of it would mean the pass never completes and the backlog never shrinks.
 */
async function enrichBatch(db: Db, ids: string[]) {
  const failures: { id: string; error: string }[] = [];
  let enriched = 0;
  let skipped = 0;

  const queue = [...ids];
  const workers = Array.from({ length: Math.min(BATCH_CONCURRENCY, queue.length) }, async () => {
    for (;;) {
      const id = queue.shift();
      if (!id) return;
      try {
        const result = await enrichOne(db, id);
        if (result.enriched) enriched += 1;
        else skipped += 1;
      } catch (cause) {
        failures.push({ id, error: (cause as Error).message });
      }
    }
  });

  await Promise.all(workers);
  return { enriched, skipped, failures };
}

// ---------------------------------------------------------------------------
// Entry
// ---------------------------------------------------------------------------

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return fail('BG400', 'POST only', 405);

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return fail('BG400', 'Body must be JSON', 400);
  }

  const action = String(body.action ?? '');
  const db = adminClient();

  const caller = await resolveCaller(db, req);
  if (!caller) return fail('BG401', 'Sign in to search titles', 401);

  try {
    switch (action) {
      case 'search': {
        if (caller.kind !== 'user') return fail('BG403', 'search is a user action', 403);
        const query = String(body.query ?? '');
        // Charged inside `handleSearch`, after the two-character floor and for every
        // request it actually makes — the genre lists included. It used to be charged
        // here, which billed a query too short to spend anything and under-billed one
        // that spent three. Both directions found by independent review.
        const limit = clamp(body.limit, 10, 1, 20);
        // A page past the cap is an empty answer, uncharged, rather than the last page's
        // answer under the wrong number: a client that dedupes across pages would cope, a
        // client that counts rows would not.
        const page = clamp(body.page, 1, 1, Number.MAX_SAFE_INTEGER);
        if (page > MAX_SEARCH_PAGE) {
          return json({ results: [], people: [], page, total_pages: MAX_SEARCH_PAGE, recovered: 0 });
        }
        return await handleSearch(db, query, limit, caller.id, page);
      }

      case 'detail': {
        if (caller.kind !== 'user') return fail('BG403', 'detail is a user action', 403);
        const id = String(body.mediaItemId ?? '');
        if (!id) return fail('BG400', 'mediaItemId is required', 400);
        // Charged per outbound attempt inside the TMDB client, retries included.
        // `withEpisodes`: this is a screen waiting, and a season's episodes ride back
        // on the response it is already waiting for.
        const result = await enrichOne(db, id, chargeTo(db, caller.id), true);
        if (!result.enriched && result.reason === 'not_found') {
          return fail('BG404', 'No such title', 404);
        }
        return json({ id, ...result });
      }

      // The Episodes tab's own fetch, for when `detail` did not seed it. A user
      // action and charged, like every other action a screen triggers.
      case 'season-episodes': {
        if (caller.kind !== 'user') {
          return fail('BG403', 'season-episodes is a user action', 403);
        }
        const id = String(body.mediaItemId ?? '');
        if (!id) return fail('BG400', 'mediaItemId is required', 400);
        const result = await handleSeasonEpisodes(db, id, caller.id);
        if (result.reason === 'not_found') return fail('BG404', 'No such title', 404);
        if (result.reason === 'not_a_season') {
          return fail('BG400', 'Episodes belong to a season', 400);
        }
        return json(result);
      }

      // Where a title can be watched. A user action and charged, like every other
      // action a screen triggers, and read-only like `season-episodes`: nothing about
      // availability is written to the catalogue.
      //
      // `region` is the device's own country when the phone reports one and `US`
      // otherwise. It is validated and defaulted inside `watchAvailability`, which is
      // also the only thing that reads it — the outbound URL is built from
      // `media_items` alone.
      case 'watch-providers': {
        if (caller.kind !== 'user') {
          return fail('BG403', 'watch-providers is a user action', 403);
        }
        const id = String(body.mediaItemId ?? '');
        if (!id) return fail('BG400', 'mediaItemId is required', 400);
        const result = await handleWatchProviders(db, id, body.region, caller.id);
        if (result.reason === 'not_found') return fail('BG404', 'No such title', 404);
        return json(result);
      }

      // A user action for the same reason detail is: what a slate needs depends on
      // what this person ranked, and no schedule knows that. Bounded by the client
      // asking for at most six anchors, by the facet cache serving every user after
      // the first, and by the same hourly ceiling search observes.
      case 'similar': {
        if (caller.kind !== 'user') return fail('BG403', 'similar is a user action', 403);
        const id = String(body.mediaItemId ?? '');
        if (!id) return fail('BG400', 'mediaItemId is required', 400);
        const result = await handleSimilar(db, id, caller.id);
        if (result.reason === 'not_found') return fail('BG404', 'No such title', 404);
        return json(result);
      }

      // The title page's own Similar (#398): a separate facet, so For You's `similar` is
      // never reordered. User-charged and claim-bounded exactly like `similar`.
      case 'similar-title': {
        if (caller.kind !== 'user') return fail('BG403', 'similar-title is a user action', 403);
        const id = String(body.mediaItemId ?? '');
        if (!id) return fail('BG400', 'mediaItemId is required', 400);
        let result: Awaited<ReturnType<typeof handleSimilarTitle>>;
        try {
          result = await handleSimilarTitle(db, id, caller.id);
        } catch (cause) {
          // A database without the facet: this adapter ahead of 20261212000100, or behind
          // its rollback. BG400 is the answer an adapter without the action gives, and the
          // client reads `similar` on it.
          //
          // Usually the claim is what refuses, and as the first write nothing has been
          // charged yet. If the rollback lands between the claim and the write (IQA round 2,
          // 2026-12-19), it is `putFacet` that refuses instead: the provider requests were
          // made and charged, nothing was cached, and the answer is the same BG400 rather
          // than a BG500 that would empty the tab. `index.test.ts` pins both.
          if (cause instanceof UnknownFacet && cause.facet === 'similar_title') {
            return fail('BG400', 'similar-title is not available on this backend', 400);
          }
          throw cause;
        }
        if (result.reason === 'not_found') return fail('BG404', 'No such title', 404);
        return json(result);
      }

      // Cast search. A user action and charged, and read-only like `watch-providers`.
      case 'search-people': {
        if (caller.kind !== 'user') return fail('BG403', 'search-people is a user action', 403);
        const limit = clamp(body.limit, 20, 1, 20);
        return await handleSearchPeople(db, String(body.query ?? ''), limit, caller.id);
      }

      // A user action, like detail and similar: somebody tapped a face, and no
      // schedule knows which. The person id is TMDB's own, which is what the cast
      // payload carries and what the route already uses.
      case 'person': {
        if (caller.kind !== 'user') return fail('BG403', 'person is a user action', 403);
        const personId = Number(body.personId);
        // A positive integer, not merely a finite number — which rules out the
        // decimals, negatives and exponent forms `Number.isFinite` waves through and
        // TMDB would 404 on after a charged request.
        if (!Number.isSafeInteger(personId) || personId <= 0) {
          return fail('BG400', 'personId must be a positive integer', 400);
        }
        return json(await handlePerson(db, personId, caller.id));
      }

      // service_role for the same reason enrich and refresh are: it spends four
      // provider requests plus eighty upserts in one call, and fifty more for the
      // popular-performer index, on a schedule, and no screen asks for it. Clients read the result straight from
      // provider_list_cache, which is world-readable.
      case 'trending': {
        if (caller.kind !== 'service') return fail('BG403', 'trending requires service role', 403);
        return await handleTrending(db);
      }

      // Maintenance. service_role only: all three spend provider quota in bulk, and
      // all three are jobs rather than anything a screen asks for.
      //
      // `hydrate-seasons` (20260903000100) is the scoped season backfill. It repairs a
      // series the only way a season list can be repaired — re-reading the series detail
      // and rewriting the whole list through `tmdb_upsert_seasons`, an upsert that
      // deletes nothing, so a ranking, a watch state and a season's progress all stay
      // attached to the row they were attached to.
      //
      // **It walks rather than drains.** `season_hydration_due` permanently contains a
      // series whose provider reports a season as having zero episodes, and one whose
      // provider has dropped a season it once named — so it never empties, and a
      // `remaining` over it could never reach zero. The caller carries `after`, the last
      // id of the previous page, and the pass is finished when a page comes back short.
      // `next` is what to send back; null means the walk is done.
      // Release awareness (20260930000100). service_role only, like the three below, and
      // always a named list: the pg_cron tick decides what is due, so there is no "drain
      // everything" form, and a missing or malformed `ids` reads nothing.
      case 'release-refresh': {
        if (caller.kind !== 'service') return fail('BG403', 'release-refresh requires service role', 403);
        const ids = idList(body.ids, MAX_RELEASE_BATCH) ?? [];
        const result = await releaseRefreshBatch(db, ids);
        return json({ action, attempted: ids.length, ...result });
      }

      case 'enrich':
      case 'refresh':
      case 'hydrate-seasons': {
        if (caller.kind !== 'service') return fail('BG403', `${action} requires service role`, 403);
        const limit = clamp(body.limit, 25, 1, MAX_BATCH);
        const after = typeof body.after === 'string' && body.after ? body.after : undefined;
        const due =
          action === 'enrich'
            ? await dueForEnrichment(db, limit, idList(body.ids, limit))
            : action === 'refresh'
              ? await dueForRefresh(db, limit)
              : await dueForSeasonHydration(db, limit, after);
        const result = await enrichBatch(db, due.map((row) => row.id));
        return json({
          action,
          attempted: due.length,
          ...result,
          // Not for a named batch: the import nudge calls this every minute, and an exact
          // count over the whole poster-less catalogue each time is a scan nobody reads.
          remaining:
            action === 'enrich' && body.ids === undefined
              ? await countEnrichmentBacklog(db)
              : undefined,
          // Present only for the walk, and only while there is more of it. `due.length <
          // limit` is the end: a short page cannot be followed by a full one over a set
          // ordered by a key nothing renumbers.
          next:
            action === 'hydrate-seasons' && due.length === limit
              ? (due[due.length - 1]?.id ?? null)
              : undefined,
        });
      }

      default:
        return fail('BG400', `Unknown action: ${action || '(none)'}`, 400);
    }
  } catch (cause) {
    if (cause instanceof RateLimited) {
      return fail('BG429', 'Too many searches. Try again shortly.', 429);
    }
    if (cause instanceof tmdb.TmdbError) {
      // 404 from TMDB is a title that does not exist there, which is a BG404 and
      // not a fault. Everything else upstream is a bad gateway from here.
      if (cause.status === 404) return fail('BG404', 'TMDB has no such title', 404);
      console.error('tmdb-adapter upstream failure', cause.message);
      return fail('BG502', 'The catalogue provider is unavailable', 502);
    }
    console.error('tmdb-adapter failure', cause);
    return fail('BG500', 'Something went wrong', 500);
  }
});

function clamp(value: unknown, fallback: number, min: number, max: number) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(Math.max(Math.trunc(parsed), min), max);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The `ids` an enrich call was narrowed to, or undefined for the whole backlog.
 *
 * Absent means what it always meant. Present but unusable (not an array, or nothing in it
 * that is a uuid) narrows to nothing rather than widening to everything: a caller that
 * named rows asked for those rows, and a malformed list must not become a drain of the
 * entire catalogue.
 */
function idList(value: unknown, limit: number): string[] | undefined {
  if (value === undefined || value === null) return undefined;
  if (!Array.isArray(value)) return [];
  return value
    .filter((id): id is string => typeof id === 'string' && UUID.test(id))
    .slice(0, limit);
}
