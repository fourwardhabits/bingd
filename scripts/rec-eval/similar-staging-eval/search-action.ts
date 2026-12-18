/**
 * B403R-STAGING-EVAL: the optional fixed search challenge, for a COPY of tmdb-adapter only.
 *
 * Copied verbatim into the copy as `b403r-search-eval.ts` by
 * scripts/rec-eval/similar-staging-eval.mjs `generate --search`. It never belongs in
 * supabase/functions.
 *
 * It runs the candidate's own pure page-1 search (`searchTitlePage`) and cast step
 * (`pageOneCastSearch`) for the frozen queries alone, through `tmdb.ts`, with no user charge
 * and a single attempt each. What the real search reads or writes in the database is left out:
 * - the popular-performer index is not consulted (`performers` is empty);
 * - credits come from the provider's own person page, through the same `personCredits` the
 *   person page stores, filtered as `readCreditedTitles` filters them; nothing is stored;
 * - genre names come from the shipped table (no genre-list request).
 * It returns title, year, language and TMDB id per row, the cue a row would carry, the matched
 * performer, and request counts with HTTP statuses. It reads no setting or credential and
 * logs nothing.
 */
import * as search from './search.ts';
import * as cast from './title-cast.ts';
import { castSearchResults, personCredits } from './normalize.ts';
import type { TmdbPersonDetail, TmdbPersonSearchResult, TmdbSearchPage, TmdbSearchResult } from './tmdb.ts';
import { FROZEN } from './b403r-eval-frozen.ts';

export const STAGING_URL = 'https://fjxhcbowoxuzulwirzyr.supabase.co';
export const SEARCH_ACTION = 'search-eval-b403r';
const MAX_QUERIES = 2;
const ONE_ATTEMPT = { retries: 0 } as const;
const KEYS = new Set(['action', 'queries', 'adapter_tree', 'queries_sha256']);

type Patience = { retries?: number; timeoutMs?: number };
type Frozen = { adapter_tree: string; search?: { queries: string[]; queries_sha256: string; limit: number } };
const F = FROZEN as unknown as Frozen;

export type SearchDeps = {
  callerKind: 'user' | 'service';
  supabaseUrl: string | undefined;
  /** /search/multi as the candidate's `searchMulti` asks it, with a patience: the copy's reader. */
  multi: (query: string, page: number, patience: Patience) => Promise<TmdbSearchPage<TmdbSearchResult>>;
  searchKind: (kind: 'movie', query: string, charge: undefined, page: number, patience: Patience, filters?: { year?: number }) => Promise<TmdbSearchPage<TmdbSearchResult>>;
  searchPeople: (query: string, charge: undefined, patience: Patience) => Promise<{ results: TmdbPersonSearchResult[] }>;
  personDetail: (id: number, charge: undefined, patience: Patience) => Promise<TmdbPersonDetail>;
  knownGenres: Iterable<readonly [number, string]>;
  /** The adapter's own MAX_CAST_CANDIDATES, CAST_PATIENCE and CAST_DEADLINE_MS. */
  castCandidates: number;
  castPatience: Patience;
  castDeadlineMs: number;
  errorStatus: (cause: unknown) => number | null;
};

const refuse = (status: number, code: string, message: string, extra: Record<string, unknown> = {}) => ({
  status,
  payload: { error: { code, message }, ...extra },
});
const yearOf = (d: unknown) => {
  const y = Number(String(d ?? '').slice(0, 4));
  return Number.isInteger(y) && y > 0 ? y : null;
};

export async function runStagingSearchEval(body: unknown, deps: SearchDeps) {
  if (deps.callerKind !== 'service') return refuse(403, 'BG403', `${SEARCH_ACTION} requires service role`);
  if (deps.supabaseUrl !== STAGING_URL) return refuse(403, 'B403R_STAGING_ONLY', 'refusing: this eval runs on the staging project only');
  if (!F.search) return refuse(400, 'BG400', 'this copy was generated without the search challenge');
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return refuse(400, 'BG400', 'body must be an object');
  const b = body as Record<string, unknown>;
  const extra = Object.keys(b).filter((k) => !KEYS.has(k));
  if (extra.length) return refuse(400, 'BG400', `unexpected fields: ${extra.join(', ').slice(0, 80)}`);
  if (b.adapter_tree !== F.adapter_tree || b.queries_sha256 !== F.search.queries_sha256) {
    return refuse(409, 'B403R_STALE_CHALLENGE', 'adapter_tree and queries_sha256 must match this copy', {
      expected: { adapter_tree: F.adapter_tree, queries_sha256: F.search.queries_sha256 },
    });
  }
  const queries = b.queries;
  const all = F.search.queries;
  if (
    !Array.isArray(queries) || queries.length < 1 || queries.length > MAX_QUERIES || new Set(queries).size !== queries.length ||
    !queries.every((i) => Number.isInteger(i) && i >= 0 && i < all.length)
  ) {
    return refuse(400, 'BG400', `queries: 1 to ${MAX_QUERIES} distinct indexes into the frozen queries (0..${all.length - 1})`);
  }
  const results = [];
  for (const i of queries as number[]) results.push(await evalQuery(i, all[i], F.search.limit, deps));
  return {
    status: 200,
    payload: { action: SEARCH_ACTION, marker: 'B403R-STAGING-EVAL', staging: true, adapter_tree: F.adapter_tree, queries_sha256: F.search.queries_sha256, queries: results },
  };
}

type Call = 'multi' | 'movies' | 'searchPeople' | 'personDetail';

async function evalQuery(index: number, query: string, limit: number, deps: SearchDeps) {
  const calls = { multi: 0, movies: 0, searchPeople: 0, personDetail: 0, http_errors: [] as { call: Call; status: number | null }[] };
  const observe = async <T>(call: Call, run: () => Promise<T>): Promise<T> => {
    calls[call] += 1;
    try {
      return await run();
    } catch (cause) {
      calls.http_errors.push({ call, status: deps.errorStatus(cause) });
      throw cause;
    }
  };
  const genres = new Map(deps.knownGenres);
  const castPatience = { ...deps.castPatience, retries: 0 };

  let page: search.TitleSearch;
  try {
    page = await search.searchTitlePage(query, 1, limit, {
      multi: (text, n) => observe('multi', () => deps.multi(text, n, ONE_ATTEMPT)),
      movies: (text, patience, filters) => observe('movies', () => deps.searchKind('movie', text, undefined, 1, { ...patience, retries: 0 }, filters)),
      genres: async () => genres,
    });
  } catch (cause) {
    const http = calls.http_errors[0];
    return { index, query, status: 'error', error: { stage: 'search', kind: http ? 'http' : 'internal', http_status: http?.status ?? deps.errorStatus(cause) ?? undefined }, calls };
  }

  // The cast step as handleSearch runs it, from the provider alone.
  const rawPeople = page.results.filter((r) => r.media_type === 'person') as unknown as TmdbPersonSearchResult[];
  const pagePeople = cast.withKnownLanguages(castSearchResults(rawPeople, deps.castCandidates), rawPeople);
  const credited = new Map<string, cast.CreditedTitle & { tmdb_id: number }>();
  const provider: cast.TitleCastProvider = {
    performers: async () => [],
    searchPeople: async (name) => {
      const found = (await observe('searchPeople', () => deps.searchPeople(name, undefined, castPatience))).results;
      return cast.withKnownLanguages(castSearchResults(found, deps.castCandidates), found);
    },
    credits: async (personId) => {
      const detail = await observe('personDetail', () => deps.personDetail(personId, undefined, castPatience));
      const titles = personCredits(detail, genres).credits
        .filter((c) => c.row.kind === 'movie' && c.as === 'cast' && !c.self)
        .map((c) => ({
          id: `${c.row.kind}:${c.row.tmdb_id}`,
          tmdb_id: c.row.tmdb_id,
          kind: 'movie' as const,
          title: c.row.title,
          original_title: c.row.original_title,
          as: 'cast' as const,
          self: false,
          original_language: c.row.original_language,
          release_date: c.row.release_date,
        }));
      for (const t of titles) credited.set(t.id, t);
      return titles;
    },
  };
  const late = { ids: [], person: null, title: null, late: true } as cast.TitleCastMatch & { late?: boolean };
  const match = await cast.withinDeadline<cast.TitleCastMatch & { late?: boolean }>(
    cast.pageOneCastSearch(query, page.rows, page.qualifier, provider, pagePeople),
    deps.castDeadlineMs,
    late,
  );

  // The order handleSearch returns: confirmed titles first, then the page less repeats, each
  // with the cue its row would carry.
  const languageCues = typeof (search as Record<string, unknown>).qualifierCues === 'function'
    ? (search as unknown as { qualifierCues: (r: unknown, q: unknown) => Map<string, { language?: string }> }).qualifierCues(page.rows, page.qualifier)
    : new Map<string, { language?: string }>();
  const castCue = {
    ...(match.person ? { person: match.person.name } : {}),
    ...(page.qualifier?.language ? { language: page.qualifier.language } : {}),
  };
  const confirmed = match.ids.map((id) => credited.get(id)).filter((t): t is NonNullable<typeof t> => Boolean(t));
  const seen = new Set(confirmed.map((t) => t.id));
  const results = [
    ...confirmed.map((t) => [t.tmdb_id, t.title, yearOf(t.release_date), t.original_language ?? null, 'movie', castCue]),
    ...page.rows
      .filter((r) => !seen.has(`${r.kind}:${r.tmdb_id}`))
      .map((r) => {
        const cue = languageCues.get(`${r.kind}:${r.tmdb_id}`);
        return [r.tmdb_id, r.title, yearOf(r.release_date), r.original_language ?? null, r.kind, ...(cue ? [cue] : [])];
      }),
  ];
  return {
    index,
    query,
    status: 'ok',
    qualifier: page.qualifier ? { title: page.qualifier.title, language: page.qualifier.language ?? null, year: page.qualifier.year ?? null } : null,
    recovered: page.recovered,
    total_pages: page.totalPages,
    cast: {
      person: match.person ? { id: match.person.id, name: match.person.name } : null,
      title: match.title,
      titles: confirmed.map((t) => [t.tmdb_id, t.title, yearOf(t.release_date), t.original_language ?? null, 'movie']),
      deadline_hit: match.late === true,
    },
    results,
    calls,
  };
}
