/**
 * B403R-STAGING-EVAL: a temporary, staging-only eval action for a COPY of tmdb-adapter.
 *
 * Copied verbatim into the copy as `b403r-staging-eval.ts` by
 * scripts/rec-eval/similar-staging-eval.mjs. It never belongs in supabase/functions.
 *
 * It runs the candidate's own `fillTitleBlend` through the candidate's own provider object
 * from `handleSimilarTitle`, verbatim apart from having no user charge. Every provider call is
 * observed on the way, whatever the candidate names its discovery functions, so the evidence
 * is what the blend actually saw.
 *
 * It returns each film in the candidate eval script's row shape, so the candidate's own
 * `gates()` scores the live run like its offline run. It reads no setting or credential,
 * keeps nothing and logs nothing. The adapter passes in every dependency (`Deps`). Each
 * request is the candidate's single attempt.
 *
 * A provider entry that reads the catalogue (frozen as `catalog` by the generator) gets the
 * adapter's client only through `readOnlyCatalog`: `from()` on the frozen public catalogue
 * tables, then a select chain. Every other method, table or client member throws.
 */
import * as blend from './similar-title.ts';
import type { BlendEntry, BlendLists, BlendProvider, Keyword } from './similar-title.ts';
import { FROZEN } from './b403r-eval-frozen.ts';

export const STAGING_URL = 'https://fjxhcbowoxuzulwirzyr.supabase.co';
export const ACTION = 'similar-eval-b403r';
const MAX_SEEDS = 3;
// One page where the candidate's search takes the year, as the eval script reads it; else two.
const SEARCH_PAGES = (FROZEN as { search_pages?: number }).search_pages === 1 ? 1 : 2;
const ONE_ATTEMPT = { retries: 0 } as const;
const KEYS = new Set(['action', 'seeds', 'adapter_tree', 'eval_set_sha256']);

type Entry = BlendEntry & { original_title?: unknown; release_date?: unknown; overview?: unknown };
type Row = { tmdb_id: number; title: string; release_date: string | null; original_language: string | null };
type Patience = { retries?: number; timeoutMs?: number };
type Want = { title: string; year: number; lang: string; within?: number };
type Film = Want & { expect?: Want[]; avoid?: Want[] };
type Stage = 'identity' | 'label' | 'blend' | 'catalog';
// deno-lint-ignore no-explicit-any
type Answer = any;
// The candidate's own provider type, so each entry of its literal is typed as in the candidate.
// deno-lint-ignore no-explicit-any
type Provider = BlendProvider<any>;

export type Deps = {
  callerKind: 'user' | 'service';
  supabaseUrl: string | undefined;
  searchKind: (kind: 'movie', query: string, charge: undefined, page: number, patience: Patience, filters?: { year?: number }) => Promise<{ results?: Entry[]; total_pages?: number }>;
  /** The candidate's provider from handleSimilarTitle, verbatim, with `charge` bound to undefined. */
  provider: (kind: 'movie', tmdbId: number) => Provider;
  display: (entries: Entry[]) => Row[];
  errorStatus: (cause: unknown) => number | null;
  /** The copy's `/keyword/{id}` reader for the frozen topic ids; wired only when there are some. */
  keyword?: (id: number, patience: Patience) => Promise<{ id?: number; name?: string }>;
};

// Optional exports differ between candidates; read them without assuming either.
const optional = blend as unknown as Record<string, unknown>;
type Plan = { leg: keyof BlendLists; filters: Record<string, string> }[] & { keywords?: number };
const discoveryPlan = optional.discoveryPlan as ((k: number[], l: string | null, g: number[], t: number[]) => Plan) | undefined;
const plotTerms = optional.plotTerms as ((t: unknown) => Set<string>) | undefined;
const synopsisTopics = optional.synopsisTopics as ((t: unknown) => number[]) | undefined;
type Topic = { id: number; words: string[] };
const TOPICS = ((FROZEN as { topics?: Topic[] }).topics ?? []) as Topic[];
/** How many catalogue rows fillTitleBlend keeps (its `CATALOGUE_KEEP`; `consistent` checks it). */
const CATALOGUE_KEEP = 10;

const ROLES = ((FROZEN as { provider?: { keys?: Record<string, string> } }).provider?.keys ?? {}) as Record<string, string>;

// --- The catalogue guard ----------------------------------------------------

const READS = new Set(['select', 'eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'in', 'is', 'not', 'like', 'ilike', 'contains', 'containedBy', 'overlaps', 'match', 'filter', 'or', 'order', 'limit', 'range', 'maybeSingle', 'single', 'returns']);
const SETTLE = new Set(['then', 'catch', 'finally']);
// deno-lint-ignore no-explicit-any
type Builder = any;

/**
 * The adapter's client narrowed to reading the named public catalogue tables. Only `from` is
 * exposed; after it, only select and filter methods, each returning the guard again.
 */
export function readOnlyCatalog(db: { from: (table: string) => Builder }, tables: readonly string[]) {
  const guard = (builder: Builder, table: string): Builder =>
    new Proxy(builder, {
      get(target, prop) {
        if (typeof prop === 'string' && SETTLE.has(prop)) {
          const settle = target[prop];
          return typeof settle === 'function' ? settle.bind(target) : settle;
        }
        if (typeof prop === 'string' && READS.has(prop) && typeof target[prop] === 'function') {
          return (...args: unknown[]) => guard(target[prop](...args), table);
        }
        throw new Error(`B403R_READ_ONLY: ${String(prop)} on ${table}`);
      },
    });
  return Object.freeze({
    from(table: string) {
      if (!tables.includes(table)) throw new Error(`B403R_READ_ONLY: ${table} is not public catalogue`);
      return guard(db.from(table), table);
    },
  });
}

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
// A catalogue row: its TMDB id where it has one, title, year, language; nothing else.
const briefAny = (r: Record<string, unknown>) => [r.tmdb_id ?? r.id ?? null, String(r.title ?? r.original_title ?? ''), yearOf(r.release_date), r.original_language ?? null];
// The eval script's display form, for the row it scores.
const titleOf = (r: Entry) => `${String(r.title ?? '?')} (${String(r.release_date ?? '').slice(0, 4) || '—'}, ${r.original_language ?? '?'})`;
const briefRow = (r: Row) => [r.tmdb_id, r.title, yearOf(r.release_date), r.original_language];
const legOf = (f: Record<string, string> | undefined): keyof BlendLists | 'unknown' =>
  f?.with_keywords ? (f.with_original_language ? 'keywordLanguage' : 'keywordGlobal') : f?.with_genres ? 'genreLanguage' : 'unknown';
const sameFilters = (a: Record<string, string> | undefined, b: Record<string, string>) =>
  Boolean(a) && Object.keys(a!).length === Object.keys(b).length && Object.entries(b).every(([k, v]) => a![k] === v);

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

  // topicVocabulary: the eval script's /keyword/{id} check, once per run, with seed 0.
  const topics = (seeds as number[]).includes(0) && TOPICS.length ? await checkTopics(deps) : null;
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
      budget_limit: blend.MAX_COLD_ATTEMPTS,
      topics,
      seeds: results,
    },
  };
}

/** The eval script's `checkTopics`: a topic passes when its keyword's own name is one of its words. */
async function checkTopics(deps: Deps) {
  const http_errors: { stage: 'topics'; call: 'keyword'; status: number | null }[] = [];
  const checked = [];
  for (const { id, words } of TOPICS) {
    try {
      if (!deps.keyword) throw new Error('no keyword reader wired');
      const name = (await deps.keyword(id, ONE_ATTEMPT))?.name ?? null;
      checked.push({ id, words, name, pass: typeof name === 'string' && words.includes(name.trim().toLowerCase()) });
    } catch (cause) {
      const status = deps.errorStatus(cause);
      http_errors.push({ stage: 'topics', call: 'keyword', status });
      checked.push({ id, words, name: null, pass: false, error: status === null ? 'unavailable' : `HTTP ${status}` });
    }
  }
  return { checked, requests: TOPICS.length, http_errors };
}

type Observe = <T>(stage: Stage, call: string, run: () => Promise<T>) => Promise<T>;

async function evalSeed(seed: number, film: Film, deps: Deps) {
  // blend: provider requests the cold fill makes (the eval script's adapterCalls); catalog:
  // catalogue reads it makes; eval_only: identity, labels and recall evidence.
  const requests = { blend: 0, catalog: 0, eval_only: 0, http_errors: [] as { stage: Stage; call: string; status: number | null }[] };
  const observe: Observe = async (stage, call, run) => {
    if (stage === 'blend') requests.blend += 1;
    else if (stage === 'catalog') requests.catalog += 1;
    else requests.eval_only += 1;
    try {
      return await run();
    } catch (cause) {
      requests.http_errors.push({ stage, call, status: deps.errorStatus(cause) });
      throw cause;
    }
  };
  // An error row in the eval script's shape: the run is incomplete, and why.
  const failed = (stage: string, kind: string, more: Record<string, unknown> = {}) => ({
    seed,
    film,
    status: 'error',
    error: { stage, kind, ...more },
    row: { film, error: `${stage}: ${kind}${more.http_status ? ` (HTTP ${more.http_status})` : ''}` },
    requests,
  });

  // Identity: the eval script's rule, through the adapter's own search. Eval-only requests.
  const found = await find(film, 'identity', deps, observe);
  if (!found.hit) return failed('identity', found.kind!, { http_status: found.http_status ?? undefined, pages: found.pages });
  const id = found.hit.id;
  const identity = { id, title: String(found.hit.title ?? ''), original_title: String(found.hit.original_title ?? ''), year: film.year, lang: film.lang, pages: found.pages };

  // The candidate's blend through the candidate's provider, every call observed.
  let signals: Answer = null;
  const calls: { fn: string; filters?: Record<string, string>; ask?: unknown; results: Entry[] | null }[] = [];
  const stageOf = (fn: string): Stage => (ROLES[fn] === 'catalog' ? 'catalog' : 'blend');
  const raw = deps.provider('movie', id);
  const observed: Record<string, unknown> = {};
  for (const [fn, value] of Object.entries(raw)) {
    if (typeof value !== 'function') {
      observed[fn] = value;
      continue;
    }
    observed[fn] = (...args: unknown[]) => {
      const call = {
        fn,
        filters: fn === 'discover' && typeof args[0] === 'object' && args[0] ? { ...(args[0] as Record<string, string>) } : undefined,
        // A catalogue read's question: the source's language and synopsis words, nothing else.
        ask: ROLES[fn] === 'catalog' ? JSON.parse(JSON.stringify(args[0] ?? null)) : undefined,
        results: null as Entry[] | null,
      };
      calls.push(call);
      return observe(stageOf(fn), fn, async () => {
        const answer = await (value as (...a: unknown[]) => Promise<Answer>)(...args);
        if (fn === 'titleSignals') signals = answer;
        else call.results = Array.isArray(answer?.results) ? answer.results : Array.isArray(answer) ? answer : null;
        return answer;
      });
    };
  }
  let entries: Entry[];
  try {
    entries = (await blend.fillTitleBlend<Entry>(id, observed as unknown as BlendProvider<Entry>)).entries;
  } catch (cause) {
    const http = requests.http_errors.find((e) => e.stage === 'blend');
    const catalog = requests.http_errors.find((e) => e.stage === 'catalog');
    const message = String((cause as Error)?.message ?? '');
    const kind = http ? 'http' : catalog ? 'catalog' : message.startsWith('similar-title: cold attempt budget') ? 'budget' : message.startsWith('similar-title: detail for') ? 'mismatch' : 'internal';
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

  // The legs as the blend built them: the candidate's own plan when it exports one.
  const rawKeywords: Keyword[] = signals.keywords?.keywords ?? signals.keywords?.results ?? [];
  const keywords = blend.thematicKeywords(rawKeywords);
  const lang: string | null = signals.original_language ?? null;
  const genreIds: number[] = (signals.genres ?? []).map((g: { id: number }) => g.id).filter(Number.isSafeInteger);
  const legs: { [K in keyof BlendLists]: Entry[] } & Record<string, Entry[]> = {
    recommendations: blend.storableIn<Entry>('movie', signals.recommendations?.results),
    similar: blend.storableIn<Entry>('movie', signals.similar?.results),
    keywordGlobal: [],
    keywordLanguage: [],
    genreLanguage: [],
  };
  const discovered = calls.filter((c) => c.fn === 'discover');
  const overview = typeof signals.overview === 'string' ? signals.overview : null;
  const topics = synopsisTopics ? synopsisTopics(overview) : [];
  const plan = discoveryPlan ? discoveryPlan(keywords, lang, genreIds, topics) : null;
  const planMatches = plan ? plan.length === discovered.length && plan.every((p, i) => sameFilters(discovered[i].filters, p.filters)) : null;
  discovered.forEach((c, i) => {
    const leg = planMatches ? plan![i].leg : legOf(c.filters);
    if (leg !== 'unknown' && c.results) legs[leg] = blend.storableIn<Entry>('movie', c.results);
  });
  // A catalogue leg, under its provider name, as fillTitleBlend keeps it (its unexported
  // `byShared`): rows sharing a synopsis word with the source, most shared first, the first
  // CATALOGUE_KEEP. `consistent` below says whether this reading still matches the candidate.
  const sourceTerms = plotTerms ? plotTerms(overview) : null;
  const kept = (rows: Entry[]) =>
    !sourceTerms ? rows : rows
      .map((row, at) => ({ row, at, shared: [...plotTerms!(row.overview)].filter((t) => sourceTerms.has(t)).length }))
      .filter((x) => x.shared > 0)
      .sort((a, b) => b.shared - a.shared || a.at - b.at)
      .slice(0, CATALOGUE_KEEP)
      .map((x) => x.row);
  const catalogueCalls = calls.filter((x) => ROLES[x.fn] === 'catalog');
  for (const c of catalogueCalls) legs[c.fn] = kept(blend.storableIn<Entry>('movie', c.results ?? []));
  // The candidate's own scoring, from the source shape its fillTitleBlend passes (a variable, so
  // a candidate whose source type has fewer fields still reads it).
  const keywordCount = typeof plan?.keywords === 'number' ? plan.keywords : keywords.length;
  const source = { id, genreIds, originalLanguage: lang, overview, keywordCount };
  const recomputed = blend.blendSimilar(source, legs);
  const consistent = recomputed.length === entries.length && recomputed.every((s, i) => s.id === entries[i].id);
  const scored = new Map(recomputed.map((s) => [s.id, s]));
  const adult = blend.adultIds(legs);
  const positions = (eid: number) =>
    Object.keys(legs).flatMap((leg) => {
      const at = legs[leg].findIndex((r) => r.id === eid);
      return at >= 0 ? [{ leg, rank: at + 1 }] : [];
    });

  // The same answers without the catalogue: what the provider-only eval script measures.
  const providerLegs = Object.fromEntries(Object.entries(legs).filter(([leg]) => ROLES[leg] !== 'catalog')) as typeof legs;
  const providerOrder = catalogueCalls.length ? blend.blendSimilar(source, providerLegs) : recomputed;
  const firstOf = (lists: Record<string, Entry[]>) => {
    const byId = new Map<number, Entry>();
    for (const list of Object.values(lists)) for (const r of list) if (!byId.has(r.id)) byId.set(r.id, r);
    return byId;
  };
  const providerById = firstOf(providerLegs);
  const providerAdult = blend.adultIds(providerLegs);

  // The eval script's nines: source, adult-anywhere, unnamed and repeated ids excluded.
  const topNine = (list: readonly (Entry | undefined)[], adultSet: ReadonlySet<number>) => {
    const seen = new Set<number>();
    const out: Entry[] = [];
    for (const r of list) {
      if (!r || !Number.isSafeInteger(r.id) || r.id === id || r.adult || adultSet.has(r.id) || seen.has(r.id)) continue;
      seen.add(r.id);
      out.push(r);
      if (out.length === 9) break;
    }
    return out;
  };
  const before = topNine(legs.recommendations, adult);
  const after = topNine(entries, adult);
  const pool = Object.values(legs).flat();
  const providerBefore = topNine(legs.recommendations, providerAdult);
  const providerAfter = topNine(providerOrder.map((s) => providerById.get(s.id)), providerAdult);
  const providerPool = Object.values(providerLegs).flat();
  const sourceKw = new Set(blend.thematicKeywords(rawKeywords, Infinity));
  const sourceGenres = new Set(genreIds);

  // Every label resolved by search, as the eval script does; a miss read as recall or ranking,
  // with and without the catalogue. One recall read per label at most, shared by both readings.
  const expected = [];
  const providerExpected = [];
  for (const want of film.expect ?? []) {
    const label = await find(want, 'label', deps, observe);
    if (!label.hit) {
      const missing = { want, error: `label ${label.kind}`, inBefore: false, inAfter: false, rank: null, diagnosis: 'unresolved', page2: null };
      expected.push(missing);
      providerExpected.push(missing);
      continue;
    }
    const lid = label.hit.id;
    const reading = (nineBefore: Entry[], nineAfter: Entry[], inPool: Entry[], adultSet: ReadonlySet<number>) => {
      const evidence = (list: readonly Entry[]) => blend.storableIn<Entry>('movie', list).filter((r) => r.id === lid && !r.adult && !adultSet.has(r.id));
      const has = (list: readonly Entry[]) => evidence(list).some((r) => matches(r, want));
      if (evidence(inPool).some((r) => !matches(r, want))) {
        return { want, id: lid, error: `conflicting evidence for TMDB ${lid}`, inBefore: false, inAfter: false, rank: null, diagnosis: 'conflict', page2: null } as Record<string, unknown>;
      }
      const at = nineAfter.findIndex((r) => r.id === lid && matches(r, want));
      const inAfter = has(nineAfter);
      return { want, id: lid, inBefore: has(nineBefore), inAfter, rank: at >= 0 ? at + 1 : null, diagnosis: inAfter ? 'hit' : has(inPool) ? 'ranking' : 'recall', page2: null } as Record<string, unknown>;
    };
    const entry = reading(before, after, pool, adult);
    const offline = reading(providerBefore, providerAfter, providerPool, providerAdult);
    const where = positions(lid);
    if (!entry.error) {
      entry.evidence = {
        pool: where,
        rank_blend: entries.findIndex((r) => r.id === lid) + 1 || null,
        via_keywords: where.some((p) => p.leg === 'keywordGlobal' || p.leg === 'keywordLanguage'),
        via_catalogue: where.some((p) => ROLES[p.leg] === 'catalog'),
        in_catalogue_raw: catalogueCalls.some((c) => (c.results ?? []).some((r) => r.id === lid)),
        score: scored.get(lid) ?? null,
        plot_shared: sourceTerms ? [...plotTerms!(pool.find((r) => r.id === lid)?.overview)].filter((t) => sourceTerms.has(t)).slice(0, 12) : null,
      };
    }
    if (entry.diagnosis === 'recall' || offline.diagnosis === 'recall') {
      // Outside a pool: what retrieval would have needed to reach it (one eval-only read).
      let retrieval: Record<string, unknown>;
      try {
        const d: Answer = await observe('label', 'titleSignals', () => deps.provider('movie', lid).titleSignals(ONE_ATTEMPT));
        const theirs = new Set(blend.thematicKeywords(d?.keywords?.keywords ?? d?.keywords?.results ?? [], Infinity));
        retrieval = {
          sharedKeywords: [...sourceKw].filter((k) => theirs.has(k)),
          sharedGenres: (d?.genres ?? []).map((g: { id: number }) => g.id).filter((g: number) => sourceGenres.has(g)),
          sameLanguage: d?.original_language === lang,
          voteCount: d?.vote_count ?? null,
        };
      } catch (cause) {
        retrieval = { error: 'http', http_status: deps.errorStatus(cause) };
      }
      if (entry.diagnosis === 'recall') entry.retrieval = retrieval;
      if (offline.diagnosis === 'recall') offline.retrieval = retrieval;
    }
    expected.push(entry);
    providerExpected.push(offline);
  }
  const identityRow = { id, title: titleOf(found.hit), original_title: found.hit.original_title ?? null };
  const rowOf = (nineBefore: Entry[], nineAfter: Entry[], order: typeof recomputed, size: number, labels: unknown[]) => ({
    film,
    identity: identityRow,
    keywords: keywords.length,
    pool: size,
    adapterCalls: requests.blend,
    before: { titles: nineBefore.map(titleOf), ids: nineBefore.map((r) => r.id) },
    after: { titles: nineAfter.map(titleOf), ids: nineAfter.map((r) => r.id), why: order.slice(0, 9).map((s) => s.why) },
    stability: nineBefore.filter((r) => nineAfter.some((a) => a.id === r.id)).length,
    crossLanguage: nineAfter.filter((r) => r.original_language !== lang).length,
    expected: labels,
    avoided: (film.avoid ?? []).filter((bad) => nineAfter.some((r) => matches(r, bad))),
  });

  const crossBefore = before.some((r) => r.original_language !== lang);
  const sameAfter = after.filter((r) => r.original_language === lang).length;
  const facetAfter = deps.display(entries);
  const facetBefore = deps.display(signals.recommendations?.results ?? []);
  return {
    seed,
    film,
    status: 'ok',
    identity,
    // The candidate eval script's row, for its own gates(): the adapter as deployed, catalogue included.
    row: rowOf(before, after, recomputed, firstOf(legs).size, expected),
    // The same answers without the catalogue leg: the provider-only reading the eval script makes.
    rowProviderOnly: rowOf(providerBefore, providerAfter, providerOrder, providerById.size, providerExpected),
    // B403R's own check beside the candidate's gates: a non-English film with cross-language
    // kin before must not turn into nine of its own language (docs/release/similar-title/README.md).
    language: { cross_before: crossBefore, same_after: sameAfter, collapse: film.lang !== 'en' && crossBefore && after.length === 9 && sameAfter === 9 },
    evidence: {
      lang,
      genres: genreIds,
      keywords_raw: rawKeywords.length,
      keywords_used: keywords.map((k) => [k, String(rawKeywords.find((x) => x.id === k)?.name ?? '')]),
      recommendations: (signals.recommendations?.results ?? []).map(brief),
      similar: (signals.similar?.results ?? []).map(brief),
      calls: calls.map((c) => ({
        fn: c.fn,
        role: ROLES[c.fn] ?? 'tmdb',
        leg: c.fn === 'discover' ? (planMatches ? plan![discovered.indexOf(c)].leg : legOf(c.filters)) : undefined,
        filters: c.filters,
        results: c.fn === 'titleSignals' ? undefined : (c.results ?? []).map((r) => (ROLES[c.fn] === 'catalog' ? briefAny(r) : brief(r))),
      })),
      plan_matches: planMatches,
      topics,
      keyword_count: keywordCount,
      catalogue: catalogueCalls.length
        ? { ask: catalogueCalls[0].ask, raw: (catalogueCalls[0].results ?? []).map((r) => briefAny(r as Record<string, unknown>)), kept: legs[catalogueCalls[0].fn].map(brief) }
        : null,
      consistent,
      order: entries.map((r) => ({ entry: brief(r), score: scored.get(r.id)?.score ?? null, why: scored.get(r.id)?.why ?? null, legs: positions(r.id) })),
      facet_after: facetAfter.map(briefRow),
      facet_before: facetBefore.map(briefRow),
    },
    requests,
  };
}

async function find(
  want: Want,
  stage: Stage,
  deps: Deps,
  observe: Observe,
): Promise<{ hit?: Entry; pages: number; kind?: string; http_status?: number | null }> {
  for (let page = 1; page <= SEARCH_PAGES; page += 1) {
    let answer;
    try {
      // The year filter where the candidate's searchKind takes one; ignored by one that does not.
      answer = await observe(stage, 'search', () => deps.searchKind('movie', want.title, undefined, page, ONE_ATTEMPT, { year: want.year }));
    } catch (cause) {
      return { pages: page, kind: 'http', http_status: deps.errorStatus(cause) };
    }
    const exact = [...new Map((answer?.results ?? []).filter((r) => matches(r, want)).map((r) => [r.id, r])).values()];
    if (exact.length === 1) return { hit: exact[0], pages: page };
    if (exact.length > 1) return { pages: page, kind: 'ambiguous' };
    if (!answer?.total_pages || page >= answer.total_pages) return { pages: page, kind: 'not_found' };
  }
  return { pages: SEARCH_PAGES, kind: 'not_found' };
}
