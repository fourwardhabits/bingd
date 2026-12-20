/**
 * letterboxd-import — the provider tier of the import matcher, and nothing else.
 *
 * ---------------------------------------------------------------------------
 * WHY THIS IS SO SMALL
 *
 * Matching a Letterboxd row to a bingd title is mostly a local question, and
 * `_import_match_batch` answers it in SQL: the shared film-URI cache first, then a catalogue
 * movie whose squashed title matches in exactly the export's year (`20260924000100`). A job
 * completes with or without this function; rows it cannot place simply end unmatched.
 *
 * What SQL cannot do is talk to TMDB. So this is the only part that does, and it is
 * deliberately the only part that holds a key.
 *
 * ---------------------------------------------------------------------------
 * AND WHY THE ACCOUNTING IS NOT IN HERE
 *
 * The claim, the per-row attempt ceiling and the terminal states live in
 * `_import_provider_claim` and `_import_provider_resolve`, where they can be tested
 * without a provider at all. This function is a loop between them. That split is the
 * reason the backoff behaviour has real coverage: a test can spend a row's three attempts
 * and watch it settle as unmatched without ever issuing an HTTP request.
 *
 * ---------------------------------------------------------------------------
 * SERVICE ROLE ONLY, AND THE CALLER IS THE DATABASE
 *
 * `_drain_import_jobs` posts here on a pg_cron tick, with the service key from the vault —
 * the same path `push-sender` uses. No device ever calls this and no device ever holds the
 * key that would let it: the client's whole surface is `import_create`, `import_stage`,
 * `import_ready` and `import_status`, all of which run as the caller under RLS.
 *
 * Since IQA round 2 (2026-12-19) "the service role" is decided by `_shared/auth.ts`, as in
 * `tmdb-adapter` and `push-sender`: the injected key, or a service-role JWT PostgREST itself
 * authenticates. Never a `role` claim on its own say-so.
 */

// The specifier this function has always deployed with, kept exactly so a lint rule
// cannot change which supabase-js the deploy resolves. `deno.json` here exists for the
// checks and the tests (IQA round 2), not to move this import.
// deno-lint-ignore no-import-prefix
import { createClient, type SupabaseClient } from 'jsr:@supabase/supabase-js@2';

import { bearerToken, projectRefOf, serviceRoleResolverFromEnv, serviceRoleShapeProblem } from '../_shared/auth.ts';

/**
 * The confidence rule lives in `match.mjs` — plain JavaScript with no imports, so that
 * `node --test` can exercise every branch of it on a machine with no Deno installed. It is
 * the only part of this function that makes a decision, and therefore the only part worth
 * a suite of its own.
 */
import {
  bucketFor,
  catalogueItem,
  catalogueSeries,
  decideFind,
  imdbKind,
  imdbTitleType,
  needsWindow,
  needsWindowOriginal,
  needsWindowTv,
  originalClaim,
  pick,
  pickOriginal,
  pickTv,
  releaseYearAgreeing,
} from './match.mjs';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json' },
  });

/**
 * TMDB's guidance is to stay well inside fifty requests a second. Eight at a time keeps a
 * batch under a couple of seconds without approaching it, and matches the concurrency the
 * catalogue adapter already settled on.
 */
const CONCURRENCY = 8;

/** One invocation's ceiling. The tick calls again while rows remain. */
const BATCH = 50;

export type Claim = {
  row_id: string;
  name: string;
  year: number | null;
  /**
   * 20261113000100. The job's provider: `imdb` routes the claim to `resolveImdb`, and
   * `letterboxd` (or the field's absence, against a database older than that migration)
   * keeps the Letterboxd path. The three fields below are null on a Letterboxd row.
   */
  provider?: string | null;
  imdb_id?: string | null;
  title_type?: string | null;
  original_title?: string | null;
};
export type ProviderResult = {
  id: number;
  title: string;
  release_date?: string | null;
  original_title?: string | null;
  overview?: string | null;
  poster_path?: string | null;
  backdrop_path?: string | null;
  original_language?: string | null;
  popularity?: number | null;
};

/**
 * One TMDB search for the claim's name, in one primary-release year (or none).
 *
 * `primary_release_year` is an exact filter, which is why one call is not always the whole
 * answer: a film whose TMDB year is one off the export's never appears in it. `resolveBatch`
 * asks for the neighbouring years when `needsWindow` says the exact year cannot settle it.
 */
async function search(
  claim: Claim,
  key: string,
  bearer: string | null,
  year: number | null = claim.year,
): Promise<ProviderResult[]> {
  const url = new URL('https://api.themoviedb.org/3/search/movie');
  url.searchParams.set('query', claim.name);
  url.searchParams.set('language', 'en-US');
  url.searchParams.set('include_adult', 'false');
  if (year !== null) url.searchParams.set('primary_release_year', String(year));
  if (!bearer) url.searchParams.set('api_key', key);

  const response = await fetch(url, {
    headers: bearer ? { Authorization: `Bearer ${bearer}` } : {},
  });

  // 429 is the provider asking for room. Throwing here leaves the row's status untouched
  // and its attempt spent, so the next tick retries it — which is the backoff: fewer rows
  // reach the provider per tick until it stops saying 429.
  if (response.status === 429) throw new Error('provider rate limited');
  if (!response.ok) throw new Error(`provider ${response.status}`);

  const body = await response.json();
  return Array.isArray(body?.results) ? body.results : [];
}

/**
 * Writes a resolved title through the catalogue adapter's own upsert, so a film the
 * provider found enters `media_items` exactly as a search would have put it there —
 * one row per (kind, tmdb_id), with the provenance the catalogue expects, and with the
 * poster the search returned. That last part was not true until `catalogueItem`; see it.
 */
async function upsert(
  db: SupabaseClient,
  result: ProviderResult,
  item: Record<string, unknown> = catalogueItem(result),
): Promise<string | null> {
  /**
   * **`p_items`, and `media_item_id`.** Both were wrong, and between them they meant the
   * provider tier could never resolve a single film.
   *
   * The argument was `p_titles`. PostgREST answers an argument mismatch with a 404, which
   * `error` catches and this function turns into `null` — indistinguishable here from "the
   * film could not be written". So every provider match was found, judged confident, and
   * then silently dropped: the row went back to `needs_provider`, spent its three attempts
   * and settled as unmatched. `remote-smoke.mjs` opens with a warning about exactly this
   * failure mode; it is easier to walk into than to read about.
   *
   * The returned column was wrong too — `tmdb_upsert_titles` returns
   * `(media_item_id, item_kind, provider_id)` and this read `.id`, so even with the
   * argument fixed it would have gone on returning null. Two mistakes that produce one
   * symptom, which is why the first fix alone would have looked like no fix at all.
   */
  const { data, error } = await db.rpc('tmdb_upsert_titles', {
    p_items: [item],
  });
  if (error) return null;
  return Array.isArray(data) && data.length > 0 ? (data[0].media_item_id ?? null) : null;
}

/** The same transport as `search`, so a 429 and a refusal throw identically. */
async function tmdbGet(
  path: string,
  params: Record<string, string>,
  key: string,
  bearer: string | null,
) {
  const url = new URL(`https://api.themoviedb.org/3${path}`);
  for (const [name, value] of Object.entries(params)) url.searchParams.set(name, value);
  if (!bearer) url.searchParams.set('api_key', key);
  const response = await fetch(url, {
    headers: bearer ? { Authorization: `Bearer ${bearer}` } : {},
  });
  if (response.status === 429) throw new Error('provider rate limited');
  if (!response.ok) throw new Error(`provider ${response.status}`);
  return await response.json();
}

/** One TMDB TV search, the TV twin of `search`. */
async function searchTv(
  claim: Claim,
  key: string,
  bearer: string | null,
  year: number | null = claim.year,
) {
  const params: Record<string, string> = {
    query: claim.name,
    language: 'en-US',
    include_adult: 'false',
  };
  if (year !== null) params.first_air_date_year = String(year);
  const body = await tmdbGet('/search/tv', params, key, bearer);
  return Array.isArray(body?.results) ? body.results : [];
}

type Outcome = {
  matched: boolean;
  empty: boolean;
  unconfident: boolean;
  unwritable: boolean;
  /**
   * 20261118000100. Which branch decided an IMDb claim: the /find outcome (`conflict_kind`,
   * `conflict_year`, `ambiguous`, `unsupported`, `match`, `none`), and for a match whether
   * its title corroborated it. Counted in the batch answer, never named: it is how an
   * operator tells from a staging reimport why a row ended where it did.
   */
  find?: string;
  corroboration?: string;
  searchedOriginal?: boolean;
  /**
   * 20261118000200. The ONE bucket this row ends in (`bucketFor`), from the status the
   * database settled, so the batch answer can never call a row matched that the re-check
   * refused. `mapping` says whether the shared id is eligible to be written (the database
   * still declines when another title already carries the id).
   */
  bucket?: string;
  mapping?: 'eligible' | 'withheld';
  rescuedByReleaseDate?: boolean;
};

/**
 * `_import_provider_resolve`, returning the status the database settled the row in
 * (20261118000200), or null when the call failed or the job had already settled.
 */
async function settle(db: SupabaseClient, params: Record<string, unknown>): Promise<string | null> {
  const { data, error } = await db.rpc('_import_provider_resolve', params);
  if (error) return null;
  return typeof data === 'string' ? data : null;
}

/**
 * **An IMDb claim** (20261113000100): the identifier first, a title second.
 *
 *   Tier 2  TMDB `/find/{tt}?external_source=imdb_id`. The one answer of the expected kind,
 *           dated within a year of the row, IS the title: a verified id outweighs a
 *           display-title difference (20261118000100, `verifiedIdentityAgrees`). It is the
 *           ONLY path that hands the database the id to remember (`p_imdb_id`). An episode
 *           is unsupported; a title of the other kind, one dated out of tolerance, or two
 *           of the kind are final non-matches.
 *   Tier 3  When /find knows nothing: the same conservative title-and-year search a
 *           Letterboxd row gets (`pick`), on `/search/movie` or `/search/tv` by the kind
 *           the IMDb type implies, and then once more by the row's IMDb Original Title when
 *           it has one (`pickOriginal`). Never by popularity; ambiguity stays unresolved. A
 *           title search proves nothing about the id, so it never writes it.
 *
 * Tier 1 (a catalogue title already carrying the id) ran in SQL before this was called.
 */
async function resolveImdb(
  db: SupabaseClient,
  claim: Claim,
  key: string,
  bearer: string | null,
): Promise<Outcome> {
  const outcome: Outcome = {
    matched: false,
    empty: false,
    unconfident: false,
    unwritable: false,
  };
  const kind = imdbKind(imdbTitleType(claim.title_type));

  if (kind === null || !claim.imdb_id) {
    const status = await settle(db, {
      p_row_id: claim.row_id,
      p_media_item_id: null,
      p_final: true,
      p_unsupported: kind === null,
    });
    outcome.bucket = bucketFor({ status });
    return outcome;
  }

  const found = await tmdbGet(
    `/find/${encodeURIComponent(claim.imdb_id)}`,
    { external_source: 'imdb_id', language: 'en-US' },
    key,
    bearer,
  );
  const decision = decideFind(claim, found);
  outcome.find =
    decision.outcome === 'conflict' ? `conflict_${decision.reason}` : decision.outcome;
  if (decision.outcome === 'match') outcome.corroboration = decision.corroboration;

  if (decision.outcome === 'unsupported') {
    const status = await settle(db, {
      p_row_id: claim.row_id,
      p_media_item_id: null,
      p_final: true,
      p_unsupported: true,
    });
    outcome.bucket = bucketFor({ status });
    return outcome;
  }

  /**
   * **A year conflict on a movie: every release date, once** (20261118000200).
   *
   * TMDB's primary date is one release among many and it moves (Hamilton: IMDb 2020, TMDB
   * 556574 now primary-dated 2025). Only here, and only for a movie (`/release_dates` is a
   * movie endpoint), the title's full release list is read; any date within a year of
   * IMDb's rescues the verified id. The agreeing year goes to the database as evidence
   * (`p_release_year`), because the catalogue keeps the primary date only. A rescued match
   * never writes the shared id: the catalogue's own date still disagrees, so Tier 1 could
   * not accept that mapping by itself.
   */
  let rescuedYear: number | null = null;
  if (
    decision.outcome === 'conflict' &&
    decision.reason === 'year' &&
    decision.kind === 'movie' &&
    typeof decision.result?.id === 'number'
  ) {
    const dates = await tmdbGet(`/movie/${decision.result.id}/release_dates`, {}, key, bearer);
    rescuedYear = releaseYearAgreeing(claim, dates);
    if (rescuedYear !== null) {
      outcome.find = 'conflict_year_rescued';
      outcome.rescuedByReleaseDate = true;
    }
  }

  if ((decision.outcome === 'conflict' && rescuedYear === null) || decision.outcome === 'ambiguous') {
    outcome.unconfident = true;
    const status = await settle(db, {
      p_row_id: claim.row_id,
      p_media_item_id: null,
      p_final: true,
    });
    outcome.bucket = bucketFor({ status });
    return outcome;
  }

  let chosen: ProviderResult | null = null;
  let verified = false;
  let final = false;

  if (decision.outcome === 'match' || rescuedYear !== null) {
    chosen = decision.result as ProviderResult;
    verified = true;
    outcome.mapping =
      decision.outcome === 'match' && decision.writesMapping ? 'eligible' : 'withheld';
  } else {
    const titleClaim: Claim = { row_id: claim.row_id, name: claim.name, year: claim.year };
    const searchFor = kind === 'series' ? searchTv : search;
    const choose = kind === 'series' ? pickTv : pick;
    const widen = kind === 'series' ? needsWindowTv : needsWindow;
    let results = await searchFor(titleClaim, key, bearer);
    if (titleClaim.year !== null && widen(titleClaim, results)) {
      const before = await searchFor(titleClaim, key, bearer, titleClaim.year - 1);
      const after = await searchFor(titleClaim, key, bearer, titleClaim.year + 1);
      results = [...results, ...before, ...after];
    }
    chosen = choose(titleClaim, results);

    /**
     * **Then by IMDb's Original Title** (20261118000100). The display-title search above is
     * the en-US one; a row whose IMDb title is a translation can still be found by the
     * title it was released under. Same strict `pick`, judged on the result's original
     * title, and only when the row has one that differs.
     */
    const byOriginal = originalClaim(claim);
    if (!chosen && byOriginal) {
      outcome.searchedOriginal = true;
      let more = await searchFor(byOriginal, key, bearer);
      if (byOriginal.year !== null && needsWindowOriginal(claim, more, kind)) {
        const before = await searchFor(byOriginal, key, bearer, byOriginal.year - 1);
        const after = await searchFor(byOriginal, key, bearer, byOriginal.year + 1);
        more = [...more, ...before, ...after];
      }
      chosen = pickOriginal(claim, more, kind);
      results = [...results, ...more];
    }

    if (!chosen) {
      if (results.length === 0) outcome.empty = true;
      else outcome.unconfident = true;
      final = results.length === 0;
    }
  }

  const mediaItemId = chosen
    ? await upsert(
        db,
        chosen,
        kind === 'series' ? catalogueSeries(chosen) : catalogueItem(chosen),
      )
    : null;
  if (chosen && !mediaItemId) outcome.unwritable = true;

  const params: Record<string, unknown> = {
    p_row_id: claim.row_id,
    p_media_item_id: mediaItemId,
    p_final: final,
    p_imdb_id: verified && mediaItemId ? claim.imdb_id : null,
  };
  // Sent only when it is evidence, so a database without 20261118000200 is never sent an
  // argument it does not know on the common path.
  if (rescuedYear !== null && mediaItemId) params.p_release_year = rescuedYear;
  const status = await settle(db, params);

  // 20261118000200: the database's answer, not ours. An undated /find hit the re-check
  // refused against a catalogue date is `unmatched` here, not `matched`.
  outcome.bucket = bucketFor({ status, placed: mediaItemId !== null });
  outcome.matched = outcome.bucket === 'matched' || outcome.bucket === 'matched_not_added';
  if (!outcome.matched) outcome.mapping = undefined;
  return outcome;
}

async function resolveBatch(db: SupabaseClient, key: string, bearer: string | null) {
  const { data: claims, error } = await db.rpc('_import_provider_claim', { p_limit: BATCH });
  if (error) throw new Error(error.message);
  if (!Array.isArray(claims) || claims.length === 0) return { claimed: 0, matched: 0 };

  let matched = 0;
  let rateLimited = false;
  /**
   * **Why nothing resolved, which used to be unanswerable.**
   *
   * Every failure below was swallowed into the same silence, so a provider refusing every
   * request looked exactly like a batch of films TMDB has never heard of: `matched: 0`,
   * rows back to `needs_provider`, attempts spent, nothing anywhere saying which. That cost
   * a staging afternoon — the credentials were wrong, the symptom was "no matches", and the
   * only way to tell the two apart was to reason about it.
   *
   * Counted and reported rather than logged, because the caller is a cron tick with nobody
   * reading its logs. The reasons are provider status codes and our own messages; no claim
   * name and no credential goes near them.
   */
  let failed = 0;
  const reasons = new Set<string>();
  /** Claims the provider had nothing for, and claims it had too much for. */
  const empty: number[] = [];
  const unconfident: number[] = [];
  let unwritable = 0;
  /** 20261118000100. IMDb branch counts (`Outcome.find`); counts only, never a title. */
  const imdb: Record<string, number> = {};
  const bump = (name: string | undefined) => {
    if (name) imdb[name] = (imdb[name] ?? 0) + 1;
  };
  /**
   * **Claims to hand back unasked** (independent review 83a).
   *
   * The claim spent each row's attempt. A row this invocation never sent — because it stopped
   * at a 429 — or that TMDB refused with 429 did nothing wrong, and three rate-limited
   * invocations used to settle it as unmatched without one request for it. Released at the
   * end: the attempt is refunded and the lease cleared.
   */
  const unasked: string[] = [];
  let dispatched = 0;

  for (let i = 0; i < claims.length; i += CONCURRENCY) {
    const slice = claims.slice(i, i + CONCURRENCY) as Claim[];
    dispatched = i + slice.length;

    await Promise.all(
      slice.map(async (claim) => {
        try {
          if (claim.provider === 'imdb') {
            const result = await resolveImdb(db, claim, key, bearer);
            if (result.empty) empty.push(0);
            if (result.unconfident) unconfident.push(1);
            if (result.unwritable) unwritable += 1;
            if (result.matched) matched += 1;
            bump(result.find && `find_${result.find}`);
            if (result.corroboration) bump(`verified_title_${result.corroboration}`);
            if (result.searchedOriginal) bump('searched_original_title');
            if (result.mapping) bump(`shared_id_${result.mapping}`);
            // Exactly one per claimed IMDb row; see `bucketFor`.
            bump(`row_${result.bucket ?? bucketFor({})}`);
            return;
          }
          let results = await search(claim, key, bearer);
          /**
           * **The neighbouring years, when the exact one cannot decide** (the Hamlet
           * report, 2026-09-18; `match.mjs` `pick`).
           *
           * Sequential rather than alongside the first, so the common case stays one request
           * and this slice never has more than `CONCURRENCY` in flight. A 429 from either
           * throws like any other and the row is handed back unasked below.
           */
          if (claim.year !== null && needsWindow(claim, results)) {
            const before = await search(claim, key, bearer, claim.year - 1);
            const after = await search(claim, key, bearer, claim.year + 1);
            results = [...results, ...before, ...after];
          }
          const chosen = pick(claim, results);
          // **"TMDB knew nothing" and "TMDB knew several" are different problems** and both
          // arrived as `matched: 0`. The first is an unknown film and nothing can be done;
          // the second is the ambiguity rule working, or a query that needs narrowing. A
          // tick that resolves nothing should say which of the two it met.
          if (!chosen) (results.length === 0 ? empty : unconfident).push(results.length);
          const mediaItemId = chosen ? await upsert(db, chosen) : null;
          // A confident result that could not be written is our problem, not the film
          // being unknown, and the two used to be the same number.
          if (chosen && !mediaItemId) unwritable += 1;
          /**
           * **`p_final` only when TMDB answered with no results at all** (20260917001700).
           *
           * The same query would get the same answer, so the row settles now instead of being
           * searched twice more — a film TMDB has never heard of used to cost three requests.
           * A non-empty answer that was not confident keeps the retry ladder (review 83a), and
           * so does a confident result that could not be written: that is our failure. A
           * thrown request never reaches this line; its lease lapses and it is offered again.
           */
          await db.rpc('_import_provider_resolve', {
            p_row_id: claim.row_id,
            p_media_item_id: mediaItemId,
            p_final: !chosen && results.length === 0,
          });
          if (mediaItemId) matched += 1;
        } catch (cause) {
          // The attempt is already spent by the claim. Leaving the row alone is the whole
          // of the retry: its lease lapses after two minutes and it is offered again, which is
          // also the backoff a rate-limited provider needs, until its third attempt.
          failed += 1;
          /**
           * **A classification, not the message.**
           *
           * `String(cause)` is not only the two errors thrown above: a transport failure in
           * Deno's `fetch` produces `TypeError: error sending request for url (…?query=<the
           * film's title>&…)`. Slicing that to 120 characters cuts the credential but keeps
           * roughly thirty characters of somebody's film title — and this answer travels to
           * `net.http_post`, landing in `net._http_response`, a table with none of the
           * retention discipline the rest of this feature has. A `Set` of fifty claims would
           * have carried fifty titles there.
           *
           * The operator needs to know *which kind* of failure, which is what these are.
           */
          /**
           * **Matched against the error's own prefix, not anywhere in it.**
           *
           * A loose `includes` reads the whole string — and on the transport path that
           * string embeds the request URL, so the film's own title is in it. A film called
           * *Rate Limited* would have aborted the rest of the batch, and one whose title
           * contained "provider 503" would have been filed as a provider error. Anchoring
           * to the message we threw is the difference between classifying our error and
           * pattern-matching somebody's library.
           */
          const text = String(cause);
          const status = /^(?:Error: )?provider (\d{3})$/.exec(text)?.[1];
          const limited = /^(?:Error: )?provider rate limited$/.test(text);
          reasons.add(limited ? 'rate_limited' : status ? `provider_${status}` : 'transport');
          if (limited) {
            rateLimited = true;
            unasked.push(claim.row_id);
          }
          if (claim.provider === 'imdb') bump(`row_${bucketFor({ threw: !limited, released: limited })}`);
        }
      }),
    );

    // Stop the invocation the moment the provider pushes back rather than working through
    // the rest of the batch collecting 429s.
    if (rateLimited) break;
  }

  for (const claim of (claims as Claim[]).slice(dispatched)) {
    unasked.push(claim.row_id);
    if (claim.provider === 'imdb') bump(`row_${bucketFor({ released: true })}`);
  }
  let released = 0;
  if (unasked.length > 0) {
    const { data } = await db.rpc('_import_provider_release', { p_row_ids: unasked });
    released = typeof data === 'number' ? data : 0;
  }

  return {
    claimed: claims.length,
    matched,
    failed,
    rateLimited,
    released,
    reasons: [...reasons],
    // Counts, not titles: this answer travels to a cron tick and a runbook, never to a person.
    noResults: empty.length,
    notConfident: unconfident.length,
    unwritable,
    imdb,
  };
}

/**
 * The service-role decision (`_shared/auth.ts`). One per isolate, so the cron tick's token is
 * not re-confirmed every minute. Built from the platform's variables when the isolate starts.
 */
const isServiceRole = serviceRoleResolverFromEnv();

Deno.serve(async (request: Request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: CORS });

  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  const url = Deno.env.get('SUPABASE_URL') ?? '';

  // ---------------------------------------------------------------------------
  // The database is the only caller, so anything that is not the service role is refused.
  //
  // It used to be enough for the token's payload to *say* `service_role` (IQA round 2
  // replaced that): with `verify_jwt` off, a hand-made token would have claimed rows, spent
  // provider requests and written `letterboxd_matches`, which every account shares. Now the
  // token must be the injected key (constant-time) or a service-role JWT PostgREST
  // authenticates, which still covers the platform injecting an `sb_secret_…` key while the
  // vault holds the legacy JWT.
  //
  // **An empty key matches nothing.** An earlier version tested
  // `authorization.includes(serviceKey)`, which is true of every string when `serviceKey`
  // is `''`. The shared check never compares against an empty key, and a missing key is
  // still answered BG500 below, after the caller has been checked.
  // ---------------------------------------------------------------------------
  const token = bearerToken(request.headers.get('Authorization'));

  if (!(await isServiceRole(token))) {
    if (token && serviceRoleShapeProblem(token, { projectRef: projectRefOf(url) }) === null) {
      console.warn('letterboxd-import: a token claiming service_role was not confirmed by the platform');
    }
    return json({ error: { code: 'BG403', message: 'service role required' } }, 403);
  }

  if (serviceKey === '' || url === '') {
    return json({ error: { code: 'BG500', message: 'function is not configured' } }, 500);
  }

  /**
   * **The names this repo actually sets**, which is not what this read before.
   *
   * It asked for `TMDB_READ_TOKEN`, a name that appears nowhere else: not in
   * `tmdb-adapter/tmdb.ts`, not in `supabase/functions/README.md`, and not in any deployed
   * project. The convention is `TMDB_ACCESS_TOKEN` for the v4 read token (a bearer header)
   * and `TMDB_API_KEY` for the v3 key (a query parameter), and staging has the first of
   * those set and has had since 2026-09-01.
   *
   * So on a project configured exactly as the README says, this function found no
   * credential and answered `no_provider` — silently, because that is the correct answer
   * for a project that genuinely has none. The provider tier would simply never have run,
   * and every title the local matcher could not place would have settled as unmatched with
   * nothing anywhere saying why.
   */
  const tmdbKey = Deno.env.get('TMDB_API_KEY') ?? '';
  const tmdbBearer = Deno.env.get('TMDB_ACCESS_TOKEN') ?? null;
  if (!tmdbKey && !tmdbBearer) {
    // Not an error. A project with no provider configured still imports; it places fewer
    // titles, and the rows say so.
    return json({ status: 'no_provider' });
  }

  const db = createClient(url, serviceKey, { auth: { persistSession: false } });

  try {
    return json({ status: 'ok', ...(await resolveBatch(db, tmdbKey, tmdbBearer)) });
  } catch (cause) {
    /**
     * **Bounded, for the same reason the per-claim reasons are classified.**
     *
     * This answer travels to `net.http_post` and lands in `net._http_response`, a table with
     * none of this feature's retention discipline. Only `resolveBatch`'s own throw reaches
     * here — the claim RPC failing — so no film title is in scope today: `search` and
     * `upsert` are the only places that see one and both sit inside the inner `try`. But
     * "no title today" is a property of where the throw comes from, not of this line, and
     * the length bound is what stops the next refactor making it untrue.
     */
    return json({ error: { code: 'BG500', message: String(cause).slice(0, 200) } }, 500);
  }
});
