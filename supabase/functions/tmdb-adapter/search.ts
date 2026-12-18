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
 * **A qualified query** ("MAD Telugu", "MAD 2023", see `parseTitleQualifier`) is searched
 * **as typed first**, the same /search/multi request, on every page, as an ordinary query
 * (Codex review, 2026-12-01). The suffix is only a reading of what was typed, never a reason
 * to stop asking for it: *Wonder Woman 1984* is a title, and so is anything else ending in a
 * year or a language word.
 *
 * - If page 1 has the typed words as a title of their own, the query is a title and goes
 *   the ordinary way, recovery included. Nothing below happens. A longer title that only
 *   contains them does not count.
 * - Otherwise, on page 1 only, **one** best-effort /search/movie request for the title alone
 *   ("MAD"), a year going to TMDB as its own `primary_release_year` filter. That is the same
 *   request and the same budget as the exact-title recovery it stands in for. The films
 *   named the title are added at the top, in `qualifiedTitleOrder`: that language or year
 *   first, then the other films of that name. Nothing on the page is dropped.
 * - It is skipped when page 1 already has a title of that name in that language or year;
 *   the page is then only reordered.
 *
 * Later pages are the literal query's own, so pagination is exactly what it was. No search
 * makes more than two provider requests on page 1, or more than one on any later page.
 */
export async function searchTitlePage(
  query: string,
  page: number,
  limit: number,
  provider: SearchProvider,
  now: Date = new Date(),
): Promise<TitleSearch> {
  const trimmed = query.trim();
  const answer = await provider.multi(trimmed, page);
  const totalPages = Math.min(Math.max(answer.total_pages ?? 1, 1), MAX_SEARCH_PAGE);
  let rows = normalizeList(answer.results, await provider.genres(answer.results), limit);

  // Read as title + qualifier only when the query as typed found no title of its own.
  const parsed = parseTitleQualifier(trimmed, now);
  const qualifier = parsed && !accountsFor(rows, trimmed) ? parsed : null;

  let recovered = 0;
  if (page === 1 && qualifier) {
    if (!rows.some((row) => isQualifiedMatch(row, qualifier))) {
      try {
        const movies = await provider.movies(
          qualifier.title,
          BEST_EFFORT,
          qualifier.year ? { year: qualifier.year } : undefined,
        );
        const key = titleKey(qualifier.title);
        const named = movies.results.filter((result) => titleKey(result.title) === key);
        if (named.length) {
          const known = new Set(rows.map((row) => `${row.kind}:${row.tmdb_id}`));
          const extra = qualifiedTitleOrder(
            normalizeList(named, await provider.genres(named), limit, 'movie').filter(
              (row) => !known.has(`${row.kind}:${row.tmdb_id}`),
            ),
            trimmed,
            qualifier,
          );
          recovered = extra.length;
          rows = [...extra, ...rows];
        }
      } catch (cause) {
        console.warn('tmdb-adapter qualified retrieval skipped', (cause as Error).message);
      }
    }
  } else if (page === 1 && wantsExactRecovery(trimmed, rows, answer.total_pages ?? 1)) {
    // **Best effort, and never at page 1's expense** (independent review, 2026-09-14). Page
    // 1 has already been paid for and answered; a request refused by the hourly ceiling,
    // timed out or failed any other way leaves that answer exactly as it was.
    try {
      const movies = await provider.movies(trimmed, BEST_EFFORT);
      const key = titleKey(trimmed);
      const exact = movies.results.filter((result) => titleKey(result.title) === key);
      if (exact.length) {
        const known = new Set(rows.map((row) => `${row.kind}:${row.tmdb_id}`));
        const extra = normalizeList(
          exact,
          await provider.genres(exact),
          MAX_RECOVERED,
          'movie',
        ).filter((row) => !known.has(`${row.kind}:${row.tmdb_id}`));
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
 * Whether a page has the typed words as a title of their own: *Wonder Woman 1984* for
 * "Wonder Woman 1984". A longer title that merely contains them is not that title, and does
 * not cancel the qualifier (live, B403Q: "François Pirette : Mad In Belgium 2023" was the
 * whole page for "MAD 2023").
 */
function accountsFor(rows: readonly { title: string }[], query: string): boolean {
  const typed = titleKey(query);
  return rows.some((row) => titleKey(row.title) === typed);
}

/** A title of the qualifier's name, in its language or from its year. */
function isQualifiedMatch(row: TitleRow, qualifier: TitleQualifier): boolean {
  return titleKey(row.title) === titleKey(qualifier.title) && matchesQualifier(row, qualifier);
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

/** Why a result is on the page when its title alone does not say: shown on the row. */
export type MatchCue = { language?: string; person?: string };

/**
 * The visible cue a qualified search owes its reader (B403Q): the rows named the title *in
 * the language typed* say that language, keyed `kind:tmdb_id`. A year is on every row
 * already, and an ordinary search explains itself, so neither has a cue.
 */
export function qualifierCues(
  rows: readonly TitleRow[],
  qualifier: TitleQualifier | null,
): Map<string, MatchCue> {
  const cues = new Map<string, MatchCue>();
  if (!qualifier?.language) return cues;
  for (const row of rows) {
    if (isQualifiedMatch(row, qualifier)) cues.set(`${row.kind}:${row.tmdb_id}`, { language: qualifier.language });
  }
  return cues;
}
