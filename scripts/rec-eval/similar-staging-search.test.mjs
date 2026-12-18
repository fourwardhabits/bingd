/**
 * B403R: the optional fixed search challenge in the temporary staging-only copy.
 *
 *   B403R_CANDIDATE=<clean candidate checkout> node --test scripts/rec-eval/similar-staging-search.test.mjs
 *
 * Offline. Generates the copy with `--search` from the candidate, then drives the search
 * module with fake providers. Skipped for a candidate without `searchTitlePage` and
 * `pageOneCastSearch`. Nothing here deploys, invokes or reads anything remote.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { MARK, SEARCH_QUERIES, STAGING_URL, generate, uninstrument } from './similar-staging-eval.mjs';

const repo = process.env.B403R_CANDIDATE ? resolve(process.env.B403R_CANDIDATE) : fileURLToPath(new URL('../..', import.meta.url));
const ADAPTER = join(repo, 'supabase/functions/tmdb-adapter');
const read = (p) => readFileSync(p, 'utf8');
const supported = existsSync(join(ADAPTER, 'title-cast.ts')) && /export async function searchTitlePage\(/.test(existsSync(join(ADAPTER, 'search.ts')) ? read(join(ADAPTER, 'search.ts')) : '') && /export function pageOneCastSearch\(/.test(read(join(ADAPTER, 'title-cast.ts')));

let out;
let manifest;
let mod;
const copy = () => join(out, 'copy/supabase/functions/tmdb-adapter');

before(async () => {
  if (!supported) return;
  out = mkdtempSync(join(tmpdir(), 'b403r-search-'));
  manifest = await generate({ candidate: repo, out: join(out, 'copy'), search: true });
  mod = await import(join(copy(), 'b403r-search-eval.ts'));
});
after(() => out && rmSync(out, { recursive: true, force: true }));

// ---------------------------------------------------------------------------
// Fixtures: TMDB-shaped answers for "Happy Days Tamannaah" and "Nani Telugu".
// ---------------------------------------------------------------------------

const film = (id, title, date, lang) => ({ id, media_type: 'movie', title, original_title: title, release_date: date, original_language: lang, genre_ids: [35], popularity: 10 });
const HAPPY = film(900002, 'Happy Days', '2007-10-02', 'te');
const MAD = film(900001, 'MAD', '2023-10-06', 'te');
const person = (id, name, langs, popularity = 20) => ({ id, name, known_for_department: 'Acting', popularity, known_for: langs.map((l) => ({ title: `x-${l}`, original_language: l })) });
const TAMANNAAH = person(800001, 'Tamannaah Bhatia', ['te', 'ta']);
const NANI = person(800002, 'Nani', ['te']);
const castCredit = (f) => ({ ...f, character: 'Lead' });

function fake({ multiFails = null } = {}) {
  const calls = [];
  const err = (status) => Object.assign(new Error('TMDB 429: token secret-token-xyz'), { status });
  const patienceOk = (p) => assert.equal(p?.retries, 0, 'single attempt');
  return {
    calls,
    deps: {
      callerKind: 'service',
      supabaseUrl: STAGING_URL,
      async multi(query, page, patience) {
        calls.push(['multi', query]);
        patienceOk(patience);
        if (multiFails) throw err(multiFails);
        const q = query.toLowerCase();
        // A namesake the cast step does not confirm stays an ordinary page row.
        const results = q.startsWith('happy days') ? [HAPPY, film(900003, 'Happy Days', '2020-01-01', 'en')] : [];
        return { results, page, total_pages: 1 };
      },
      async searchKind(kind, query, charge, page, patience, filters) {
        calls.push(['movies', query, filters?.year ?? null]);
        assert.equal(charge, undefined, 'no user charge');
        patienceOk(patience);
        return { results: [], page: 1, total_pages: 1 };
      },
      async searchPeople(name, charge, patience) {
        calls.push(['searchPeople', name]);
        assert.equal(charge, undefined);
        patienceOk(patience);
        return { results: /tamannaah/i.test(name) ? [TAMANNAAH] : /nani/i.test(name) ? [NANI] : [] };
      },
      async personDetail(id, charge, patience) {
        calls.push(['personDetail', id]);
        assert.equal(charge, undefined);
        patienceOk(patience);
        const cast = id === TAMANNAAH.id ? [castCredit(HAPPY)] : [castCredit(MAD), castCredit(film(900009, 'Jersey', '2019-04-19', 'te')), castCredit(film(900010, 'Hi Nanna', '2023-12-07', 'hi'))];
        return { id, name: 'x', combined_credits: { cast, crew: [] } };
      },
      knownGenres: [[35, 'Comedy']],
      castCandidates: 20,
      castPatience: { retries: 0, timeoutMs: 3000 },
      castDeadlineMs: 4000,
      errorStatus: (cause) => (typeof cause?.status === 'number' ? cause.status : null),
    },
  };
}

const challenge = (extra = {}) => ({ action: 'search-eval-b403r', queries: [0], adapter_tree: manifest.adapter_tree, queries_sha256: manifest.search.queries_sha256, ...extra });
const at = (q) => SEARCH_QUERIES.indexOf(q);

describe('the search challenge', { skip: !supported && 'the candidate has no searchTitlePage / pageOneCastSearch' }, () => {
  it('freezes exactly the eight queries, the app limit and the cast bounds', () => {
    assert.deepEqual(SEARCH_QUERIES, ['MAD', 'mad telugu', 'MAD 2023', 'Happy Days Telugu', 'Happy Days Tamannaah', 'Don Shah Rukh Khan', 'Nani Telugu', 'Dune Zendaya']);
    assert.deepEqual(manifest.search.queries, SEARCH_QUERIES);
    assert.equal(manifest.search.limit, 20);
  });

  it('refuses before any request: caller, environment, stale challenge, batch shape', async () => {
    const bad = [
      [{}, { callerKind: 'user' }, 403],
      [{}, { supabaseUrl: 'https://abheeqyjzekiowkztfxv.supabase.co' }, 403],
      [{}, { supabaseUrl: `${STAGING_URL}/` }, 403],
      [{ adapter_tree: '0'.repeat(40) }, {}, 409],
      [{ queries_sha256: 'f'.repeat(64) }, {}, 409],
      [{ queries: [] }, {}, 400],
      [{ queries: [8] }, {}, 400],
      [{ queries: [0, 1, 2] }, {}, 400],
      [{ queries: [1, 1] }, {}, 400],
      [{ queries: ['MAD'] }, {}, 400],
      [{ query: 'anything' }, {}, 400],
    ];
    for (const [body, deps, status] of bad) {
      const f = fake();
      const r = await mod.runStagingSearchEval(challenge(body), { ...f.deps, ...deps });
      assert.equal(r.status, status, JSON.stringify(body) + JSON.stringify(deps));
      assert.deepEqual(f.calls, []);
    }
  });

  it("a title + cast query: the candidate's own search, the performer and credits from the provider", async () => {
    const f = fake();
    const r = await mod.runStagingSearchEval(challenge({ queries: [at('Happy Days Tamannaah')] }), f.deps);
    assert.equal(r.status, 200);
    const [q] = r.payload.queries;
    assert.equal(q.status, 'ok', JSON.stringify(q.error));
    assert.equal(q.query, 'Happy Days Tamannaah');
    assert.deepEqual(q.cast.person, { id: TAMANNAAH.id, name: 'Tamannaah Bhatia' });
    assert.deepEqual(q.cast.titles, [[HAPPY.id, 'Happy Days', 2007, 'te', 'movie']]);
    assert.deepEqual(q.results, [[HAPPY.id, 'Happy Days', 2007, 'te', 'movie', { person: 'Tamannaah Bhatia' }], [900003, 'Happy Days', 2020, 'en', 'movie']]);
    assert.deepEqual(f.calls.map((c) => c[0]).filter((c) => c !== 'movies'), ['multi', 'searchPeople', 'personDetail']);
    assert.equal(q.calls.multi, 1);
    assert.equal(q.calls.personDetail, 1);
    assert.deepEqual(q.calls.http_errors, []);
  });

  it('a performer + language query: their credits in that language, with the cue', async () => {
    const f = fake();
    const r = await mod.runStagingSearchEval(challenge({ queries: [at('Nani Telugu')] }), f.deps);
    const [q] = r.payload.queries;
    assert.equal(q.status, 'ok', JSON.stringify(q.error));
    assert.deepEqual(q.qualifier, { title: 'Nani', language: 'te', year: null });
    assert.deepEqual(q.cast.person, { id: NANI.id, name: 'Nani' });
    assert.deepEqual(q.cast.titles.map((t) => t[1]).sort(), ['Jersey', 'MAD']);
    assert.deepEqual(q.results.find((x) => x[1] === 'MAD')[5], { person: 'Nani', language: 'te' });
  });

  it('only title, year, language, id, the cue and the matched actor leave the module', async () => {
    const f = fake();
    const r = await mod.runStagingSearchEval(challenge({ queries: [at('Happy Days Tamannaah'), at('Nani Telugu')] }), f.deps);
    const text = JSON.stringify(r.payload);
    assert.doesNotMatch(text, /known_for|popularity|character|poster|overview|x-te/);
    for (const q of r.payload.queries) for (const row of [...q.results, ...q.cast.titles]) assert.ok(row.length <= 6 && Number.isInteger(row[0]));
  });

  it('an HTTP error is its own status, one attempt, and no provider message', async () => {
    const f = fake({ multiFails: 429 });
    const r = await mod.runStagingSearchEval(challenge({ queries: [0] }), f.deps);
    const [q] = r.payload.queries;
    assert.equal(q.status, 'error');
    assert.equal(q.error.http_status, 429);
    assert.deepEqual(f.calls.map((c) => c[0]), ['multi']);
    assert.doesNotMatch(JSON.stringify(r.payload), /secret-token-xyz/);
  });

  it('the copy: one marked case and import, a single-attempt /search/multi with the candidate params, nothing else changed', () => {
    for (const f of ['index.ts', 'tmdb.ts']) assert.equal(uninstrument(read(join(copy(), f))), read(join(ADAPTER, f)), f);
    const index = read(join(copy(), 'index.ts'));
    const hunk = index.split(`// ${MARK} begin`)[1].split(`// ${MARK} end`)[0];
    assert.ok(hunk.indexOf("case 'search-eval-b403r'") > 0);
    const searchCase = hunk.slice(hunk.indexOf("case 'search-eval-b403r'"));
    const check = searchCase.indexOf("if (caller.kind !== 'service') return fail('BG403'");
    assert.ok(check >= 0 && check < searchCase.indexOf('runStagingSearchEval('), 'the service check, before the eval');
    assert.doesNotMatch(hunk, /\.from\(|\.rpc\(|handlePerson|popularPerformers|readCreditedTitles|storeKeyed|storeInOrder|chargeTo/);
    const params = /export function searchMulti\([\s\S]*?return request\(\s*'\/search\/multi',\s*(\{[^}]*\}),/.exec(read(join(ADAPTER, 'tmdb.ts')))[1];
    const tm = read(join(copy(), 'tmdb.ts')).split(`// ${MARK} begin`)[1];
    assert.ok(tm.includes(`request<TmdbSearchPage<TmdbSearchResult>>('/search/multi', ${params}, undefined, patience)`));
    const src = read(join(copy(), 'b403r-search-eval.ts'));
    assert.doesNotMatch(src, /Deno\.|fetch\(|\.from\(|\.rpc\(|insert|upsert|TMDB_ACCESS_TOKEN|TMDB_API_KEY|SERVICE_ROLE|Authorization|console\./);
  });
});

describe('the copy\'s /search/multi reader', { skip: !supported && 'the candidate has no searchTitlePage / pageOneCastSearch' }, () => {
  it('one single-attempt GET of a frozen query, page 1; anything else refused before a request', () => {
    // The copy's real tmdb.ts (its class syntax needs Node's type transform), with a stub fetch
    // and a fake token string: no network, no credential.
    const probe = `
      const urls = [];
      globalThis.Deno = { env: { get: (k) => (k === 'TMDB_ACCESS_TOKEN' ? 'fake-test-value' : undefined) } };
      globalThis.fetch = async (url) => {
        const u = new URL(String(url));
        urls.push(u.pathname + '?' + ['query', 'include_adult', 'page'].map((k) => k + '=' + u.searchParams.get(k)).join('&'));
        return new Response(JSON.stringify({ results: [], page: 1, total_pages: 1 }), { status: urls.length > 1 ? 503 : 200, headers: { 'content-type': 'application/json' } });
      };
      const tm = await import(${JSON.stringify(join(out ?? '', 'copy/supabase/functions/tmdb-adapter/tmdb.ts'))});
      const out = { ok: await tm.b403rSearchMulti('Dune Zendaya', 1, { retries: 0 }) };
      out.other = await tm.b403rSearchMulti('anything else', 1, { retries: 0 }).then(() => 'resolved', (e) => e.message);
      out.page2 = await tm.b403rSearchMulti('Dune Zendaya', 2, { retries: 0 }).then(() => 'resolved', (e) => e.message);
      out.again = await tm.b403rSearchMulti('MAD', 1, { retries: 0 }).then(() => 'resolved', (e) => e.status);
      out.urls = urls;
      console.log(JSON.stringify(out));`;
    const r = JSON.parse(execFileSync(process.execPath, ['--experimental-transform-types', '--no-warnings', '--input-type=module', '-e', probe], { encoding: 'utf8' }));
    assert.deepEqual(r.ok, { results: [], page: 1, total_pages: 1 });
    assert.match(r.other, /B403R_SEARCH_ONLY/);
    assert.match(r.page2, /B403R_SEARCH_ONLY/);
    assert.equal(r.again, 503);
    assert.deepEqual(r.urls, ['/3/search/multi?query=Dune Zendaya&include_adult=false&page=1', '/3/search/multi?query=MAD&include_adult=false&page=1'], 'no request for a refused query, no retry after a 503');
  });
});

describe('without --search', () => {
  it('the copy has no search action, module or reader', async (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'b403r-nosearch-'));
    try {
      await generate({ candidate: repo, out: join(dir, 'copy') });
      const a = join(dir, 'copy/supabase/functions/tmdb-adapter');
      assert.equal(existsSync(join(a, 'b403r-search-eval.ts')), false);
      assert.doesNotMatch(read(join(a, 'index.ts')), /search-eval-b403r/);
      assert.doesNotMatch(read(join(a, 'tmdb.ts')), /b403rSearchMulti/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
