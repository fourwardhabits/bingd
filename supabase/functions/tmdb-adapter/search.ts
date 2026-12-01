import {
  exactTitleFirst,
  fromSearchResult,
  matchesQualifier,
  parseTitleQualifier,
  qualifiedTitleOrder,
  titleKey,
  wantsExactRecovery,
  type TitleQualifier,
  type TitleRow,
} from './normalize.ts';
import type { RequestPatience, TmdbSearchPage, TmdbSearchResult } from './tmdb.ts';

/**
 * The provider half of a title search: which TMDB requests one page of a search makes, and
 * the order of what comes back. Separate from `index.ts` so the requests can be counted in
 * a test; `handleSearch` hands it the real `tmdb.ts` calls, already charged.
 */
export type SearchProvider = {
  /** /search/multi, one page. */
  multi(query: string, page: number): Promise<TmdbSearchPage<TmdbSearchResult>>;
  /** /search/movie page 1, best effort (one attempt, a short timeout). */
  movies(
    query: string,
    patience: RequestPatience,
    filters?: { year?: number },
  ): Promise<TmdbSearchPage<TmdbSearchResult>>;
  /** Genre names for these results: free unless one is unknown (see `tmdb.genreNames`). */
  genres(results: TmdbSearchResult[]): Promise<Map<number, string>>;
};

export type TitleSearch = {
  rows: TitleRow[];
  totalPages: number;
  /** How many titles the one extra request added. Zero when it was not made. */
  recovered: number;
  /** The /search/multi results, people included, for the Cast preview. */
  results: TmdbSearchResult[];
  /** Set when the query was read as a title plus a language or a year. */
  qualifier: TitleQualifier | null;
};

/**
 * The deepest search page a reader can scroll to: ten pages, two hundred results.
 *
 * Every page is a charged request a reader asked for by reaching the end of the list, so
 * this is a bound on a runaway, not a budget anybody spends. Past it the list ends.
 */
export const MAX_SEARCH_PAGE = 10;

/** At most this many titles are added by the one extra request. */
export const MAX_RECOVERED = 5;

/** How long the best-effort extra request may take before page 1 is answered without it. */
export const RECOVERY_TIMEOUT_MS = 3_000;

const BEST_EFFORT: RequestPatience = { retries: 0, timeoutMs: RECOVERY_TIMEOUT_MS };

/**
 * One page of a title search.
 *
 * **An ordinary query is exactly what it was:** one /search/multi request, and on page 1 at
 * most one /search/movie request for a missing exact title (`wantsExactRecovery`), then
 * exact titles first.
 *
 * **A qualified query** ("MAD Telugu", "MAD 2023", see `parseTitleQualifier`) asks TMDB for
 * the title alone, on every page, so pagination is the title's own. TMDB has no idea what
 * "Telugu" means in a title search: "MAD Telugu" matches nothing. Then:
 *
 * - The order is `qualifiedTitleOrder`: the literal title typed, then *MAD* in Telugu (or
 *   of 2023), then the other films called *MAD*, then the rest. Nothing is dropped.
 * - On page 1 only, if no title of that name and language or year is on the page and TMDB
 *   has more pages, **one** best-effort /search/movie request, the same request and the
 *   same budget as the exact-title recovery it stands in for. A year goes to TMDB as its
 *   own `primary_release_year` filter. Only titles of that name *and* that language or
 *   year are kept from it.
 *
 * So no search makes more than two provider requests on page 1, or more than one on any
 * later page, whichever kind it is.
 */
export async function searchTitlePage(
  query: string,
  page: number,
  limit: number,
  provider: SearchProvider,
  now: Date = new Date(),
): Promise<TitleSearch> {
  const trimmed = query.trim();
  const qualifier = parseTitleQualifier(trimmed, now);
  const asked = qualifier ? qualifier.title : trimmed;

  const answer = await provider.multi(asked, page);
  const totalPages = Math.min(Math.max(answer.total_pages ?? 1, 1), MAX_SEARCH_PAGE);
  let rows = normalizeList(answer.results, await provider.genres(answer.results), limit);

  let recovered = 0;
  const wantsMore =
    page === 1 &&
    (qualifier
      ? wantsQualifiedRecovery(trimmed, qualifier, rows, answer.total_pages ?? 1)
      : wantsExactRecovery(trimmed, rows, answer.total_pages ?? 1));
  if (wantsMore) {
    // **Best effort, and never at page 1's expense** (independent review, 2026-09-14). Page
    // 1 has already been paid for and answered; a request refused by the hourly ceiling,
    // timed out or failed any other way leaves that answer exactly as it was.
    try {
      const movies = await provider.movies(
        asked,
        BEST_EFFORT,
        qualifier?.year ? { year: qualifier.year } : undefined,
      );
      const key = titleKey(asked);
      const named = movies.results.filter((result) => titleKey(result.title) === key);
      if (named.length) {
        const known = new Set(rows.map((row) => `${row.kind}:${row.tmdb_id}`));
        // An ordinary query caps before the dedup, exactly as it always has. A qualified one
        // filters by language or year first, so it reads the whole page before capping.
        const extra = normalizeList(
          named,
          await provider.genres(named),
          qualifier ? limit : MAX_RECOVERED,
          'movie',
        )
          .filter((row) => !known.has(`${row.kind}:${row.tmdb_id}`))
          .filter((row) => !qualifier || matchesQualifier(row, qualifier))
          .slice(0, MAX_RECOVERED);
        recovered = extra.length;
        rows = [...extra, ...rows];
      }
    } catch (cause) {
      console.warn('tmdb-adapter exact-title recovery skipped', (cause as Error).message);
    }
  }

  rows = qualifier
    ? qualifiedTitleOrder(rows, trimmed, qualifier)
    : exactTitleFirst(rows, trimmed);
  return { rows, totalPages, recovered, results: answer.results, qualifier };
}

/**
 * Whether a qualified search spends its one extra request. Only when page 1 has neither the
 * literal title typed nor a title of that name in that language or year, and TMDB has more
 * pages to have buried it in.
 */
function wantsQualifiedRecovery(
  query: string,
  qualifier: TitleQualifier,
  rows: readonly TitleRow[],
  totalPages: number,
): boolean {
  if (totalPages <= 1) return false;
  const literal = titleKey(query);
  const named = titleKey(qualifier.title);
  return !rows.some((row) => {
    const key = titleKey(row.title);
    return key === literal || (key === named && matchesQualifier(row, qualifier));
  });
}

/**
 * Search-shaped results into title rows, deduplicated and capped.
 *
 * The dedup is not tidiness: /search/multi can repeat an id across media types, and
 * a trending page can repeat one outright. Either way the upsert would hit the same
 * row twice in one statement, which Postgres refuses with "ON CONFLICT DO UPDATE
 * command cannot affect row a second time".
 */
export function normalizeList(
  results: TmdbSearchResult[],
  genres: Map<number, string>,
  limit: number,
  // The kind to fall back on when the response omits `media_type`, which the
  // single-kind endpoints are entitled to do and /movie/{id}/recommendations always
  // does. Omitted for /search/multi, where a missing type means a person.
  assume?: 'movie' | 'tv',
): TitleRow[] {
  const rows: TitleRow[] = [];
  const seen = new Set<string>();
  for (const result of results) {
    const row = fromSearchResult(result, genres, assume);
    if (!row) continue;
    const key = `${row.kind}:${row.tmdb_id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    rows.push(row);
    if (rows.length >= limit) break;
  }
  return rows;
}
