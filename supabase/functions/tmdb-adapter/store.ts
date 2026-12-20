/**
 * Everything the adapter writes, and the only SQL it knows.
 *
 * The writes themselves are the four functions in 20260815000000, called as RPCs
 * for the same reason the client uses RPCs: `media_items_tmdb` is a partial unique
 * index that PostgREST's `.upsert()` cannot infer, and `media_cache.expires_at`
 * has to be derived from `app_config` rather than computed here.
 *
 * This module runs as `service_role`, which bypasses RLS. Nothing in it takes a
 * user id from the request body — the caller's identity is resolved from their JWT
 * in `index.ts` and passed down, so a client cannot spend somebody else's quota by
 * naming them.
 */

import { createClient, type SupabaseClient } from '@supabase/supabase-js';

import type { CastSearchResult, ReleaseObservation, SeasonRow, TitleRow } from './normalize.ts';
import type { CreditedTitle } from './title-cast.ts';

export type Db = SupabaseClient;

export function adminClient(): Db {
  const url = Deno.env.get('SUPABASE_URL');
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !key) throw new Error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set');

  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/** What the catalogue write path answers with: a Bingd id for a TMDB one. */
export type StoredTitle = { id: string; kind: 'movie' | 'series'; tmdbId: number };

export async function upsertTitles(db: Db, rows: TitleRow[]): Promise<StoredTitle[]> {
  if (!rows.length) return [];

  const { data, error } = await db.rpc('tmdb_upsert_titles', { p_items: rows });
  if (error) throw new Error(`tmdb_upsert_titles: ${error.message}`);

  return ((data ?? []) as {
    media_item_id: string;
    item_kind: 'movie' | 'series';
    provider_id: number;
  }[]).map((row) => ({ id: row.media_item_id, kind: row.item_kind, tmdbId: row.provider_id }));
}

export async function upsertSeasons(db: Db, parentId: string, rows: SeasonRow[]) {
  if (!rows.length) return [];

  const { data, error } = await db.rpc('tmdb_upsert_seasons', {
    p_parent_id: parentId,
    p_seasons: rows,
  });
  if (error) throw new Error(`tmdb_upsert_seasons: ${error.message}`);

  return ((data ?? []) as { media_item_id: string; season_no: number }[]).map((row) => ({
    id: row.media_item_id,
    seasonNumber: row.season_no,
  }));
}

/**
 * Replaces one provider list whole.
 *
 * Whole rather than merged is the property the table depends on: a trending list is
 * an ordering, and merging two orderings leaves titles in it that TMDB has stopped
 * featuring. See the header of 20260816000900.
 */
export async function putList(db: Db, listKey: string, ids: string[]) {
  const { error } = await db.rpc('tmdb_put_list', {
    p_list_key: listKey,
    p_payload: { ids },
  });
  if (error) throw new Error(`tmdb_put_list: ${error.message}`);
}

/** Replaces the popular-performer index whole. See 20260919000100. */
export async function putPeopleIndex(db: Db, people: readonly CastSearchResult[]) {
  const { error } = await db.rpc('tmdb_put_people_index', { p_payload: { people } });
  if (error) throw new Error(`tmdb_put_people_index: ${error.message}`);
}

/** The popular-performer index row as stored, or null when there is none yet. */
export async function readPeopleIndex(db: Db) {
  const { data, error } = await db
    .from('provider_list_cache')
    .select('payload, fetched_at')
    .eq('list_key', 'popular.people')
    .maybeSingle();
  if (error) throw new Error(`popular.people: ${error.message}`);
  return data as { payload: unknown; fetched_at: string } | null;
}

/**
 * Claims the right to spend a provider request refreshing one facet.
 *
 * True to exactly one caller while the facet is absent or expired; false to everyone
 * else, including everyone who arrives while the winner is still fetching. See
 * `20260816001000` — the mechanism is `media_cache`'s own primary key, and it
 * replaced a read-then-write check whose comment claimed a guarantee it did not have.
 *
 * A read-then-write check cannot do this. Two accounts opening For You on the same
 * anchor at the same moment both see it stale and both spend, and the per-user hourly
 * ceiling is no help at all because they are different users — which is precisely the
 * population that shares an anchor.
 */
/**
 * The database does not know this facet: `media_cache_known_facet` refused it.
 *
 * Its own class because it is a deployment state rather than a fault. An adapter that
 * writes `similar_title` (#398) can meet a database without it: deployed ahead of
 * 20261212000100, or left running after `rollback-20261212000100.sql`. The `similar-title`
 * action answers that with BG400, which the client already treats as "this backend has no
 * title-page facet" and reads `similar` instead, rather than with a BG500 that empties the tab.
 */
export class UnknownFacet extends Error {
  constructor(readonly facet: string) {
    super(`media_cache does not accept the facet "${facet}"`);
    this.name = 'UnknownFacet';
  }
}

/**
 * Postgres `check_violation`, on the one check constraint `media_cache` has.
 *
 * **Why `message`** (verified in IQA round 2, 2026-12-19). PostgREST forwards a Postgres
 * error as `{code, message, details, hint}`: the SQLSTATE, the primary message, DETAIL and
 * HINT. The supabase-js this function pins (2.58.0, postgrest-js 1.21.4) hands that body
 * back as `error` unchanged on any non-2xx answer. For this violation real Postgres puts the
 * constraint's name in the primary message (`new row for relation "media_cache" violates
 * check constraint "media_cache_known_facet"`); DETAIL is the failing row and HINT is empty,
 * and the separate `constraint` field is not forwarded at all. Pinned at both ends:
 * `supabase/tests/similar-title-facet.test.mjs` against Postgres for the claim and the
 * write, and `index.test.ts` through the real client with that body
 * (`testdata/postgrest-check-violation.json`).
 */
function isUnknownFacet(error: { code?: string; message?: string }): boolean {
  return error.code === '23514' && String(error.message ?? '').includes('media_cache_known_facet');
}

export async function claimFacet(db: Db, mediaItemId: string, facet: string) {
  const { data, error } = await db.rpc('tmdb_claim_facet', {
    p_media_item_id: mediaItemId,
    p_facet: facet,
  });
  if (error) {
    if (isUnknownFacet(error)) throw new UnknownFacet(facet);
    throw new Error(`tmdb_claim_facet: ${error.message}`);
  }
  return data === true;
}

export async function putFacet(db: Db, mediaItemId: string, facet: string, payload: unknown) {
  const { error } = await db.rpc('tmdb_put_facet', {
    p_media_item_id: mediaItemId,
    p_facet: facet,
    p_payload: payload,
  });
  if (error) {
    if (isUnknownFacet(error)) throw new UnknownFacet(facet);
    throw new Error(`tmdb_put_facet: ${error.message}`);
  }
}

/**
 * The person equivalents of `claimFacet` and `putFacet`.
 *
 * Separate functions rather than a widened facet writer because `person_cache` is a
 * separate table with a key of its own — a person is not a facet of any title. The
 * mechanism is identical and 20260817000500 records why the table had to be.
 */
export async function claimPerson(db: Db, personId: number) {
  const { data, error } = await db.rpc('tmdb_claim_person', { p_person_id: personId });
  if (error) throw new Error(`tmdb_claim_person: ${error.message}`);
  return data === true;
}

export async function putPerson(db: Db, personId: number, payload: unknown) {
  const { error } = await db.rpc('tmdb_put_person', {
    p_person_id: personId,
    p_payload: payload,
  });
  if (error) throw new Error(`tmdb_put_person: ${error.message}`);
}

/** A catalogue row the title blend can rank: what `media_items` keeps of a search result. */
export type CatalogueKin = {
  tmdb_id: number;
  title: string;
  original_title: string | null;
  release_date: string | null;
  overview: string | null;
  poster_path: string | null;
  backdrop_path: string | null;
  original_language: string | null;
  genres: string[];
  popularity: number | null;
};

/**
 * Titles of one kind already in our catalogue, in one original language, whose synopsis
 * contains any of `terms` (B403Q): the title blend's free same-language leg. One database
 * read; no provider request. `terms` are `plotTerms` words, letters only, so they cannot
 * break out of the filter. Unordered: the blend ranks them by the words they share.
 */
export async function readCatalogueKin(
  db: Db,
  kind: 'movie' | 'tv',
  language: string,
  terms: readonly string[],
  limit: number,
): Promise<CatalogueKin[]> {
  const words = terms.filter((term) => /^\p{L}+$/u.test(term));
  if (!words.length) return [];
  const { data, error } = await db
    .from('media_items')
    .select('tmdb_id, title, original_title, release_date, overview, poster_path, backdrop_path, original_language, genres, popularity')
    .eq('kind', kind === 'movie' ? 'movie' : 'series')
    .eq('original_language', language)
    .not('tmdb_id', 'is', null)
    .or(words.map((word) => `overview.ilike.*${word}*`).join(','))
    .limit(limit);
  if (error) throw new Error(`media_items: ${error.message}`);
  return (data ?? []) as CatalogueKin[];
}

/**
 * One performer's cached movie acting credits with their catalogue titles, for the
 * title + cast search (`title-cast.ts`). Two database reads; no provider request.
 * Empty when the person has no cached row yet.
 */
export async function readCreditedTitles(db: Db, personId: number): Promise<CreditedTitle[]> {
  const { data, error } = await db
    .from('person_cache')
    .select('payload')
    .eq('tmdb_person_id', personId)
    .maybeSingle();
  if (error) throw new Error(`person_cache: ${error.message}`);
  const credits = ((data?.payload as { credits?: unknown } | null)?.credits ?? []) as {
    id?: string;
    kind?: string;
    as?: string;
    self?: boolean;
  }[];
  const acted = credits.filter((credit) => credit.kind === 'movie' && credit.as === 'cast' && !credit.self && credit.id);
  if (!acted.length) return [];

  const { data: items, error: itemsError } = await db
    .from('media_items')
    .select('id, title, original_title, original_language, release_date')
    .in('id', acted.map((credit) => credit.id as string));
  if (itemsError) throw new Error(`media_items: ${itemsError.message}`);
  type Item = {
    id: string;
    title: string;
    original_title: string | null;
    original_language: string | null;
    release_date: string | null;
  };
  const byId = new Map(((items ?? []) as Item[]).map((row) => [row.id, row]));
  return acted.flatMap((credit) => {
    const item = byId.get(credit.id as string);
    return item
      ? [
          {
            id: item.id,
            kind: 'movie' as const,
            title: item.title,
            original_title: item.original_title,
            as: 'cast' as const,
            self: false,
            original_language: item.original_language,
            release_date: item.release_date,
          },
        ]
      : [];
  });
}

/**
 * Counts requests against the caller's hourly ceiling.
 *
 * 53400 is `configuration_limit_exceeded`, which api.md §8 maps to BG429 — and
 * which PostgREST would otherwise render as a 500, the caveat that section spells
 * out. Translating it here is what makes the mapping true for this surface.
 *
 * **One call, one outbound HTTP attempt.** This is not called per action; it is handed
 * to `tmdb.ts` as a `Charge` and invoked immediately before every `fetch`, retries
 * included. Two rounds of independent review were needed to get there. The first
 * version charged once per action and made up to three requests — the call plus both
 * genre lists on a cold isolate. The second predicted the genre cost and charged that
 * many, which was right about logical requests and still wrong about HTTP ones,
 * because `MAX_RETRIES` is 2 and a failing TMDB turns one logical request into three
 * attempts. A ceiling that counts something other than what leaves the machine is not
 * a ceiling.
 */
export class RateLimited extends Error {}

export async function noteRequest(db: Db, userId: string) {
  const { error } = await db.rpc('tmdb_note_request', { p_user_id: userId });
  if (!error) return;
  if (error.code === '53400') throw new RateLimited('TMDB request limit reached');
  throw new Error(`tmdb_note_request: ${error.message}`);
}

// ---------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------

/**
 * Hands one TMDB read to the release state machine (20260930000100). Every decision is
 * the SQL's; an untracked subject is answered `untracked` and nothing is written.
 */
export async function observeRelease(db: Db, observation: ReleaseObservation) {
  const { data, error } = await db.rpc('release_observe', { p_obs: observation });
  if (error) throw new Error(`release_observe: ${error.message}`);
  return data as { status: string };
}

/** A failed read of a tracked subject: backs it off, and never touches release state. */
export async function observeReleaseFailure(db: Db, mediaItemId: string, message: string) {
  const { error } = await db.rpc('release_observe_failure', {
    p_media_item_id: mediaItemId,
    p_error: message.slice(0, 300),
  });
  if (error) throw new Error(`release_observe_failure: ${error.message}`);
}

export type CatalogueRow = {
  id: string;
  kind: 'movie' | 'series' | 'season';
  tmdb_id: number | null;
  parent_id: string | null;
  season_number: number | null;
};

export async function catalogueRow(db: Db, id: string): Promise<CatalogueRow | null> {
  const { data, error } = await db
    .from('media_items')
    .select('id, kind, tmdb_id, parent_id, season_number')
    .eq('id', id)
    .maybeSingle();
  if (error) throw new Error(`media_items: ${error.message}`);
  return (data as CatalogueRow) ?? null;
}

export async function tmdbIdOf(db: Db, id: string): Promise<number | null> {
  const { data, error } = await db
    .from('media_items')
    .select('tmdb_id')
    .eq('id', id)
    .maybeSingle();
  if (error) throw new Error(`media_items: ${error.message}`);
  return (data?.tmdb_id as number | null) ?? null;
}

/**
 * The shape `useTitleSearch` already renders, built here so a remote result and a
 * local one are the same object on the client and can be merged without a mapper.
 */
export type SearchResult = {
  id: string;
  kind: 'movie' | 'series' | 'season';
  title: string;
  release_date: string | null;
  poster_path: string | null;
  provenance: 'tmdb' | 'wikidata' | 'manual';
  genres: string[];
  runtime_minutes: number | null;
  season_count?: number;
};

export async function searchResultsFor(db: Db, ids: string[]): Promise<SearchResult[]> {
  if (!ids.length) return [];

  const { data, error } = await db
    .from('media_items')
    .select('id, kind, title, release_date, poster_path, provenance, genres, runtime_minutes')
    .in('id', ids);
  if (error) throw new Error(`media_items: ${error.message}`);

  const rows = (data ?? []) as Omit<SearchResult, 'season_count'>[];
  const seriesIds = rows.filter((row) => row.kind === 'series').map((row) => row.id);

  const counts = new Map<string, number>();
  if (seriesIds.length) {
    const { data: seasons, error: seasonError } = await db
      .from('media_items')
      .select('parent_id')
      .eq('kind', 'season')
      .in('parent_id', seriesIds);
    if (seasonError) throw new Error(`media_items seasons: ${seasonError.message}`);
    for (const season of (seasons ?? []) as { parent_id: string }[]) {
      counts.set(season.parent_id, (counts.get(season.parent_id) ?? 0) + 1);
    }
  }

  // Restored to the order TMDB returned them in, which is its relevance ranking
  // and the only ordering signal a freshly written row has — `popularity` is
  // set by this same request, so sorting on it here would just re-derive a worse
  // version of the order we were already given.
  const byId = new Map(rows.map((row) => [row.id, row]));
  return ids
    .map((id) => byId.get(id))
    .filter((row): row is Omit<SearchResult, 'season_count'> => Boolean(row))
    .map((row) => ({
      ...row,
      season_count: row.kind === 'series' ? (counts.get(row.id) ?? 0) : undefined,
    }));
}

/**
 * Ids a maintenance pass should enrich next.
 *
 * `only` narrows the pass to named rows, and is still intersected with the view: a row
 * that stopped being due between the caller choosing it and this read is skipped rather
 * than fetched again. The import worker is the caller that names rows
 * (`_import_enrich_nudge`), so the posters of films somebody just imported are not queued
 * behind the whole catalogue's backlog.
 */
export async function dueForEnrichment(db: Db, limit: number, only?: readonly string[]) {
  if (only && only.length === 0) return [];
  let query = db.from('tmdb_enrich_due').select('id, kind, tmdb_id');
  if (only) query = query.in('id', [...only]);
  const { data, error } = await query.limit(limit);
  if (error) throw new Error(`tmdb_enrich_due: ${error.message}`);
  return (data ?? []) as { id: string; kind: 'movie' | 'series'; tmdb_id: number }[];
}

export async function dueForRefresh(db: Db, limit: number) {
  const { data, error } = await db
    .from('media_refresh_due')
    .select('id, kind, tmdb_id')
    .limit(limit);
  if (error) throw new Error(`media_refresh_due: ${error.message}`);
  return (data ?? []) as { id: string; kind: 'movie' | 'series' | 'season'; tmdb_id: number }[];
}

/**
 * The next page of series that may be owed a season re-read, in id order.
 *
 * The drain for the scoped season backfill (`20260903000100`). One detail call per
 * series rewrites the whole season list through `tmdb_upsert_seasons`, so the pass
 * repairs two things at once: the counts that never arrived, and any season the provider
 * has published since the list was last written.
 *
 * **A cursor, and not a queue that empties.** Two kinds of season row stay in
 * `season_hydration_due` however many times they are hydrated — one the provider reports
 * as having zero episodes, and one the provider has dropped from its answer entirely —
 * so waiting for the view to go empty is waiting for something that will not happen, and
 * a `remaining` count over it can never reach zero. Termination is a property of the
 * *walk* instead: a finite set, ordered by id, visited once. `after` is the last id of
 * the previous page.
 *
 * A view rather than a filter written here, for the reason `media_refresh_due` is one —
 * the definition of "owed" belongs beside the schema it is about, where the DB suite can
 * assert it.
 */
export async function dueForSeasonHydration(db: Db, limit: number, after?: string) {
  let query = db.from('season_hydration_due').select('id, kind, tmdb_id').order('id').limit(limit);
  if (after) query = query.gt('id', after);

  const { data, error } = await query;
  if (error) throw new Error(`season_hydration_due: ${error.message}`);
  return (data ?? []) as { id: string; kind: 'series'; tmdb_id: number }[];
}

export async function countEnrichmentBacklog(db: Db) {
  const { count, error } = await db
    .from('tmdb_enrich_due')
    .select('id', { count: 'exact', head: true });
  if (error) throw new Error(`tmdb_enrich_due count: ${error.message}`);
  return count ?? 0;
}
