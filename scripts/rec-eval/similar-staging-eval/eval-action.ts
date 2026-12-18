/**
 * B403R-STAGING-EVAL: a temporary, staging-only eval action for a COPY of tmdb-adapter.
 *
 * Copied verbatim into the copy as `b403r-staging-eval.ts` by
 * scripts/rec-eval/similar-staging-eval.mjs. It never belongs in supabase/functions.
 *
 * It runs the candidate's own `fillTitleBlend` over the same `tmdb.ts` requests the adapter
 * makes. Every request is a single attempt with no user charge. It observes the provider
 * answers through the provider callbacks, so the evidence is what the blend actually saw.
 * It holds no database client, reads no setting or credential, keeps nothing and logs nothing.
 * The adapter passes in every dependency (`Deps`).
 */
import { adultIds, blendSimilar, fillTitleBlend, MAX_COLD_ATTEMPTS, storableIn, thematicKeywords } from './similar-title.ts';
import type { BlendEntry, BlendLists, Keyword } from './similar-title.ts';
import { FROZEN } from './b403r-eval-frozen.ts';

export const STAGING_URL = 'https://fjxhcbowoxuzulwirzyr.supabase.co';
export const ACTION = 'similar-eval-b403r';
const MAX_SEEDS = 3;
const MAX_SEARCH_PAGES = 2;
const ONE_ATTEMPT = { retries: 0 };
const KEYS = new Set(['action', 'seeds', 'adapter_tree', 'eval_set_sha256']);
const LEGS = ['recommendations', 'similar', 'keywordGlobal', 'keywordLanguage', 'genreLanguage'] as const;

type Entry = BlendEntry & { original_title?: unknown; release_date?: unknown };
type Row = { tmdb_id: number; title: string; release_date: string | null; original_language: string | null };
type Patience = { retries?: number; timeoutMs?: number };
type Want = { title: string; year: number; lang: string };
type Film = Want & { expect?: Want[] };
type Stage = 'identity' | 'label' | 'blend';

export type Deps = {
  callerKind: 'user' | 'service';
  supabaseUrl: string | undefined;
  searchKind: (kind: 'movie', query: string, charge: undefined, page: number, patience: Patience) => Promise<{ results?: Entry[]; total_pages?: number }>;
  // deno-lint-ignore no-explicit-any
  titleSignals: (kind: 'movie', id: number, charge: undefined, patience: Patience) => Promise<any>;
  discover: (kind: 'movie', filters: Record<string, string>, charge: undefined, patience: Patience) => Promise<{ results?: Entry[] }>;
  display: (entries: Entry[]) => Row[];
  errorStatus: (cause: unknown) => number | null;
};

const refuse = (status: number, code: string, message: string, extra: Record<string, unknown> = {}) => ({
  status,
  payload: { error: { code, message }, ...extra },
});

const norm = (s: unknown) => String(s ?? '').trim().toLowerCase();
const yearOf = (d: unknown) => {
  const y = Number(String(d ?? '').slice(0, 4));
  return Number.isInteger(y) && y > 0 ? y : null;
};
// The eval script's identity rule: title (localized or original), year AND original language.
const matches = (r: Entry | undefined, want: Want) =>
  Boolean(r) &&
  (norm(r!.title) === norm(want.title) || norm(r!.original_title) === norm(want.title)) &&
  String(r!.release_date ?? '').startsWith(String(want.year)) &&
  r!.original_language === want.lang &&
  (r!.media_type ?? 'movie') === 'movie';
const brief = (r: Entry) => [r.id, String(r.title ?? r.original_title ?? ''), yearOf(r.release_date), r.original_language ?? null];
const briefRow = (r: Row) => [r.tmdb_id, r.title, yearOf(r.release_date), r.original_language];
const legOf = (f: Record<string, string>) =>
  f.with_keywords ? (f.with_original_language ? 'keywordLanguage' : 'keywordGlobal') : f.with_genres ? 'genreLanguage' : 'unknown';

export async function runStagingSimilarEval(body: unknown, deps: Deps) {
  // The adapter already refused a non-service caller; this repeats it so the module cannot be wired without it.
  if (deps.callerKind !== 'service') return refuse(403, 'BG403', `${ACTION} requires service role`);
  if (deps.supabaseUrl !== STAGING_URL) return refuse(403, 'B403R_STAGING_ONLY', 'refusing: this eval runs on the staging project only');
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return refuse(400, 'BG400', 'body must be an object');
  const b = body as Record<string, unknown>;
  const extra = Object.keys(b).filter((k) => !KEYS.has(k));
  if (extra.length) return refuse(400, 'BG400', `unexpected fields: ${extra.join(', ').slice(0, 80)}`);
  if (b.adapter_tree !== FROZEN.adapter_tree || b.eval_set_sha256 !== FROZEN.eval_set_sha256) {
    return refuse(409, 'B403R_STALE_CHALLENGE', 'adapter_tree and eval_set_sha256 must match this copy', {
      expected: { adapter_tree: FROZEN.adapter_tree, eval_set_sha256: FROZEN.eval_set_sha256 },
    });
  }
  const set = FROZEN.eval_set as Film[];
  const seeds = b.seeds;
  if (
    !Array.isArray(seeds) || seeds.length < 1 || seeds.length > MAX_SEEDS || new Set(seeds).size !== seeds.length ||
    !seeds.every((i) => Number.isInteger(i) && i >= 0 && i < set.length)
  ) {
    return refuse(400, 'BG400', `seeds: 1 to ${MAX_SEEDS} distinct indexes into the frozen eval set (0..${set.length - 1})`);
  }

  const results = [];
  for (const i of seeds as number[]) results.push(await evalSeed(i, set[i], deps));
  return {
    status: 200,
    payload: {
      action: ACTION,
      marker: 'B403R-STAGING-EVAL',
      staging: true,
      generator: FROZEN.generator,
      candidate_commit: FROZEN.candidate_commit,
      adapter_tree: FROZEN.adapter_tree,
      eval_set_sha256: FROZEN.eval_set_sha256,
      eval_set_size: set.length,
      budget_limit: MAX_COLD_ATTEMPTS,
      seeds: results,
    },
  };
}

async function evalSeed(seed: number, film: Film, deps: Deps) {
  const requests = { blend: 0, eval_only: 0, http_errors: [] as { stage: Stage; call: string; status: number | null }[] };
  const observe = async <T>(stage: Stage, call: string, run: () => Promise<T>): Promise<T> => {
    if (stage === 'blend') requests.blend += 1;
    else requests.eval_only += 1;
    try {
      return await run();
    } catch (cause) {
      requests.http_errors.push({ stage, call, status: deps.errorStatus(cause) });
      throw cause;
    }
  };
  const want = { title: film.title, year: film.year, lang: film.lang };
  const head = { seed, film: want };
  const failed = (stage: string, kind: string, more: Record<string, unknown> = {}) => ({ ...head, status: 'error', error: { stage, kind, ...more }, requests });

  // Identity: the eval script's rule, through the adapter's own search. Eval-only requests.
  const found = await find(want, 'identity', deps, observe);
  if (!found.hit) return failed('identity', found.kind!, { http_status: found.http_status ?? undefined, pages: found.pages });
  const id = found.hit.id;
  const identity = { id, title: String(found.hit.title ?? ''), original_title: String(found.hit.original_title ?? ''), year: film.year, lang: film.lang, pages: found.pages };

  // The candidate's blend, exactly as the adapter calls it, with the answers recorded on the way.
  // deno-lint-ignore no-explicit-any
  let signals: any = null;
  const discovered: { leg: string; filters: Record<string, string>; results: Entry[] | null }[] = [];
  let entries: Entry[];
  try {
    const blend = await fillTitleBlend<Entry>(id, {
      kind: 'movie',
      titleSignals: (patience) => observe('blend', 'titleSignals', async () => (signals = await deps.titleSignals('movie', id, undefined, patience))),
      discover: (filters, patience) => {
        const slot = { leg: legOf(filters), filters: { ...filters }, results: null as Entry[] | null };
        discovered.push(slot);
        return observe('blend', 'discover', async () => {
          const answer = await deps.discover('movie', filters, undefined, patience);
          slot.results = answer?.results ?? [];
          return answer;
        });
      },
    });
    entries = blend.entries;
  } catch (cause) {
    const http = requests.http_errors.find((e) => e.stage === 'blend');
    const message = String((cause as Error)?.message ?? '');
    const kind = http ? 'http' : message.startsWith('similar-title: cold attempt budget') ? 'budget' : message.startsWith('similar-title: detail for') ? 'mismatch' : 'internal';
    return failed('blend', kind, { http_status: http?.status ?? undefined, identity });
  }

  // The detail must be the film asked for, as in the eval script.
  const titled = signals?.title != null || signals?.original_title != null;
  if (
    signals?.id !== id || signals?.original_language !== film.lang ||
    (titled && norm(signals.title) !== norm(film.title) && norm(signals.original_title) !== norm(film.title)) ||
    (signals?.release_date && !String(signals.release_date).startsWith(String(film.year)))
  ) {
    return failed('detail', 'mismatch', { identity, detail: signals ? brief(signals) : null });
  }

  // Evidence: the legs as the blend built them, the scores that explain the order, and a consistency check.
  const rawKeywords: Keyword[] = signals.keywords?.keywords ?? signals.keywords?.results ?? [];
  const legs: { [K in keyof BlendLists]: Entry[] } = {
    recommendations: storableIn<Entry>('movie', signals.recommendations?.results),
    similar: storableIn<Entry>('movie', signals.similar?.results),
    keywordGlobal: [],
    keywordLanguage: [],
    genreLanguage: [],
  };
  for (const d of discovered) if (d.leg in legs && d.results) legs[d.leg as keyof BlendLists] = storableIn<Entry>('movie', d.results);
  const lang = signals.original_language ?? null;
  const genreIds = (signals.genres ?? []).map((g: { id: number }) => g.id).filter(Number.isSafeInteger);
  const recomputed = blendSimilar({ id, genreIds, originalLanguage: lang }, legs);
  const consistent = recomputed.length === entries.length && recomputed.every((s, i) => s.id === entries[i].id);
  const scored = new Map(recomputed.map((s) => [s.id, s]));
  const adult = adultIds(legs);
  const positions = (eid: number) =>
    LEGS.flatMap((leg) => {
      const at = legs[leg].findIndex((r) => r.id === eid);
      return at >= 0 ? [{ leg, rank: at + 1 }] : [];
    });

  const after = deps.display(entries);
  const before = deps.display(signals.recommendations?.results ?? []);
  const a9 = after.slice(0, 9);
  const b9 = before.slice(0, 9);
  const sameAfter = a9.filter((r) => r.original_language === lang).length;
  const crossBefore = b9.some((r) => r.original_language !== lang);

  // Expected kin: identity from the pool when it is there, else the adapter's search (eval-only).
  const pool = LEGS.flatMap((leg) => legs[leg]);
  const expected = [];
  for (const label of film.expect ?? []) {
    const ids = [...new Set(pool.filter((r) => matches(r, label)).map((r) => r.id))];
    let lid: number | null = ids.length === 1 ? ids[0] : null;
    let unresolved: string | null = ids.length > 1 ? 'conflict' : null;
    if (ids.length === 0) {
      const l = await find(label, 'label', deps, observe);
      if (l.hit) lid = l.hit.id;
      else unresolved = 'unresolved';
    }
    if (lid !== null && pool.some((r) => r.id === lid && !matches(r, label))) unresolved = 'conflict';
    if (unresolved || lid === null) {
      expected.push({ want: label, id: lid, diagnosis: unresolved ?? 'unresolved', rank_after: null, in_top6: false, in_top9: false, in_before_top9: false, pool: [], via_keywords: false });
      continue;
    }
    const at = after.findIndex((r) => r.tmdb_id === lid);
    const rank = at >= 0 ? at + 1 : null;
    const where = positions(lid);
    const inTop9 = rank !== null && rank <= 9;
    expected.push({
      want: label,
      id: lid,
      diagnosis: inTop9 ? 'hit' : adult.has(lid) ? 'excluded_adult' : where.length ? 'ranking' : 'recall',
      rank_after: rank,
      rank_blend: entries.findIndex((r) => r.id === lid) + 1 || null,
      in_top6: rank !== null && rank <= 6,
      in_top9: inTop9,
      in_before_top9: b9.some((r) => r.tmdb_id === lid),
      pool: where,
      via_keywords: where.some((p) => p.leg === 'keywordGlobal' || p.leg === 'keywordLanguage'),
      score: scored.get(lid) ?? null,
    });
  }

  return {
    ...head,
    status: 'ok',
    identity,
    provider: {
      lang,
      genres: genreIds,
      keywords_raw: rawKeywords.length,
      keywords_used: thematicKeywords(rawKeywords).map((k) => [k, String(rawKeywords.find((x) => x.id === k)?.name ?? '')]),
      recommendations: (signals.recommendations?.results ?? []).map(brief),
      similar: (signals.similar?.results ?? []).map(brief),
      discover: discovered.map((d) => ({ leg: d.leg, filters: d.filters, results: (d.results ?? []).map(brief) })),
    },
    blend: {
      consistent,
      order: entries.map((r) => ({ ...Object.fromEntries(['id', 'title', 'year', 'lang'].map((k, j) => [k, brief(r)[j]])), score: scored.get(r.id)?.score ?? null, why: scored.get(r.id)?.why ?? null, legs: positions(r.id) })),
    },
    after: after.map(briefRow),
    before: before.map(briefRow),
    metrics: {
      kept: b9.filter((r) => a9.some((x) => x.tmdb_id === r.tmdb_id)).length,
      same_lang_after: sameAfter,
      same_lang_before: b9.filter((r) => r.original_language === lang).length,
      n_after: a9.length,
      n_before: b9.length,
      cross_lang_before: crossBefore,
      collapse: film.lang !== 'en' && crossBefore && a9.length === 9 && sameAfter === 9,
    },
    expected,
    requests,
  };
}

async function find(
  want: Want,
  stage: Stage,
  deps: Deps,
  observe: <T>(stage: Stage, call: string, run: () => Promise<T>) => Promise<T>,
): Promise<{ hit?: Entry; pages: number; kind?: string; http_status?: number | null }> {
  for (let page = 1; page <= MAX_SEARCH_PAGES; page += 1) {
    let answer;
    try {
      answer = await observe(stage, 'search', () => deps.searchKind('movie', want.title, undefined, page, ONE_ATTEMPT));
    } catch (cause) {
      return { pages: page, kind: 'http', http_status: deps.errorStatus(cause) };
    }
    const exact = [...new Map((answer?.results ?? []).filter((r) => matches(r, want)).map((r) => [r.id, r])).values()];
    if (exact.length === 1) return { hit: exact[0], pages: page };
    if (exact.length > 1) return { pages: page, kind: 'ambiguous' };
    if (!answer?.total_pages || page >= answer.total_pages) return { pages: page, kind: 'not_found' };
  }
  return { pages: MAX_SEARCH_PAGES, kind: 'not_found' };
}
