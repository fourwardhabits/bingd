/**
 * The #398 eval harness, offline: a fake TMDB that answers every route the harness
 * uses, with **synthetic** data. It proves the harness runs end to end, counts
 * requests, and classifies an expected title's absence correctly as a recall or a
 * ranking miss. It says nothing about real quality; the live run does.
 *
 * IQA round 1 (2026-12-19) added everything below the first test: the miss
 * classification against the blend's real pool, title matching, identity confidence,
 * per-film isolation, retries and timeouts, the staging guard, the command line, and
 * that no secret reaches an error, a report or the JSON.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  assertStagingTarget,
  main,
  matches,
  normalTitle,
  parseCli,
  redact,
  report,
  runEval,
  stagingCheck,
  tmdbClient,
  UsageError,
} from './similar-eval.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const SCRIPT = join(here, 'similar-eval.mjs');

const PROD = 'abheeqyjzekiowkztfxv';
const STAGING = 'fjxhcbowoxuzulwirzyr';

const film = (id, title, year, lang, genre_ids) => ({
  id,
  title,
  original_title: title,
  release_date: `${year}-06-01`,
  original_language: lang,
  genre_ids,
});

const SRC = film(1, 'Campus', 2023, 'te', [35, 18]);
const KIN = film(2, 'Old Campus', 2007, 'te', [18]);
const NOISE = Array.from({ length: 10 }, (_, i) => film(100 + i, `Noise ${i}`, 2010, 'en', [35, 10749]));
const DEEP = film(3, 'Deep Cut', 2001, 'te', [18]);

const ok = (body, status = 200, headers = {}) =>
  Promise.resolve({ ok: status >= 200 && status < 300, status, headers: new Headers(headers), json: async () => body });

/** A fake TMDB. `overrides` maps a path (or `path?param=value`) to a body or a function. */
function fakeTmdb(overrides = {}) {
  const seen = [];
  const fetchImpl = (url) => {
    const u = new URL(url);
    seen.push(u);
    const p = u.pathname.replace('/3', '');
    for (const [key, value] of Object.entries(overrides)) {
      const [path, query] = key.split('?');
      if (path !== p) continue;
      if (query) {
        const [k, v] = query.split('=');
        if (u.searchParams.get(k) !== v) continue;
      }
      return typeof value === 'function' ? value(u) : ok(value);
    }
    if (p === '/search/movie') return ok({ results: u.searchParams.get('query') === 'Campus' ? [SRC] : [KIN] });
    if (p === '/movie/1')
      return ok({
        id: 1,
        original_language: 'te',
        genres: [{ id: 35 }, { id: 18 }],
        keywords: { keywords: [{ id: 7, name: 'college' }, { id: 8, name: 'duringcreditsstinger' }] },
        recommendations: { results: NOISE },
        similar: { results: NOISE.slice(5) },
      });
    if (p === '/movie/2')
      return ok({ id: 2, original_language: 'te', genres: [{ id: 18 }], keywords: { keywords: [] }, recommendations: { results: NOISE }, similar: { results: [] } });
    if (p === '/discover/movie') {
      if (u.searchParams.get('with_original_language') === 'te' && u.searchParams.get('with_keywords')) return ok({ results: [KIN] });
      if (u.searchParams.get('with_genres')) return ok({ results: [] });
      return ok({ results: [NOISE[0]] });
    }
    if (/^\/movie\/\d+\/keywords$/.test(p)) return ok({ keywords: p === '/movie/2/keywords' ? [{ id: 7, name: 'college' }] : [] });
    if (/\/(recommendations|similar)$/.test(p)) return ok({ results: [] });
    throw new Error(`unexpected ${p}`);
  };
  return { fetchImpl, seen };
}

const noSleep = () => Promise.resolve();

test('runs end to end, finds the kin film after and not before, and labels misses', async () => {
  const { fetchImpl } = fakeTmdb();
  const tmdb = tmdbClient({ token: 'x', fetchImpl, sleep: noSleep });
  const result = await runEval({
    tmdb,
    set: [
      { title: 'Campus', year: 2023, lang: 'te', expect: [{ title: 'Old Campus', year: 2007 }, { title: 'Nowhere', year: 2001 }] },
    ],
  });
  const [row] = result.rows;
  assert.equal(row.identity.id, 1);
  assert.equal(row.identity.confidence, 'exact');
  assert.equal(row.adapterCalls, 3, 'detail + two discovers, the adapter bound');
  const [kin, lost] = row.expected;
  assert.deepEqual([kin.inBefore, kin.inAfter], [false, true]);
  assert.equal(lost.diagnosis, 'recall');
  assert.ok(result.stats.requests > 3);
  const md = report(result);
  assert.match(md, /expected hits in top 9 \| 0\/2 \| 1\/2/);
  assert.match(md, /\*\*recall\*\* miss/);
  assert.match(md, /max 3, bound 3/);
});

test('REGRESSION: a title only on page 2 of the provider lists is a recall miss, not a ranking miss', async () => {
  // The blend reads page 1 only, so it never saw DEEP. The old harness looked at pages 1–2
  // and called this "ranking", sending the investigation to the weights instead of recall.
  const { fetchImpl } = fakeTmdb({ '/movie/1/recommendations?page=2': { results: [DEEP] } });
  const tmdb = tmdbClient({ token: 'x', fetchImpl, sleep: noSleep });
  const result = await runEval({ tmdb, set: [{ title: 'Campus', year: 2023, lang: 'te', expect: [{ title: 'Deep Cut', year: 2001 }] }] });
  const [miss] = result.rows[0].expected;
  assert.equal(miss.diagnosis, 'recall');
  assert.equal(miss.deeper, true);
  assert.match(report(result), /\*\*recall\*\* miss \(page 2 of the provider lists has it\)/);
});

test('a title the blend scored but placed below the nine is a ranking miss', async () => {
  // Thirty same-genre, same-language films ahead of it in the language leg.
  const crowd = Array.from({ length: 30 }, (_, i) => film(500 + i, `Crowd ${i}`, 2015, 'te', [35, 18]));
  const late = film(900, 'Late Entry', 1999, 'en', [10749]);
  const { fetchImpl } = fakeTmdb({
    '/discover/movie?with_original_language=te': { results: crowd },
    '/movie/1': {
      id: 1,
      original_language: 'te',
      genres: [{ id: 35 }, { id: 18 }],
      keywords: { keywords: [{ id: 7, name: 'college' }] },
      recommendations: { results: [...NOISE, late] },
      similar: { results: [] },
    },
  });
  const tmdb = tmdbClient({ token: 'x', fetchImpl, sleep: noSleep });
  const result = await runEval({ tmdb, set: [{ title: 'Campus', year: 2023, lang: 'te', expect: [{ title: 'Late Entry', year: 1999 }] }] });
  assert.equal(result.rows[0].expected[0].diagnosis, 'ranking');
});

test('expected titles match on either TMDB title, folding case, accents and apostrophes', () => {
  const amelie = { title: 'Amelie', original_title: 'Le Fabuleux Destin d’Amélie Poulain', release_date: '2001-04-25' };
  assert.ok(matches(amelie, { title: 'AMÉLIE', year: 2001 }));
  assert.ok(matches(amelie, { title: "Le Fabuleux Destin d'Amélie Poulain", year: 2001 }));
  assert.ok(matches({ title: 'Howl’s Moving Castle', release_date: '2004-09-09' }, { title: "Howl's Moving Castle", year: 2004 }));
  assert.ok(!matches({ title: 'Howl’s Moving Castle', release_date: '2005-09-09' }, { title: "Howl's Moving Castle", year: 2004 }), 'year still counts');
  assert.ok(!matches({ title: 'Mad Max', release_date: '2023-01-01' }, { title: 'MAD', year: 2023 }), 'whole title, not a prefix');
  assert.equal(normalTitle('  Baahubali 2: The Conclusion '), 'baahubali 2 the conclusion');
});

test('an identity resolved outside the language is flagged and kept out of the aggregates', async () => {
  const stranger = film(77, 'Campus', 2023, 'en', [99]);
  const { fetchImpl } = fakeTmdb({
    '/search/movie?query=Campus': { results: [stranger] },
    '/movie/77': { id: 77, original_language: 'en', genres: [{ id: 99 }], keywords: { keywords: [] }, recommendations: { results: [KIN] }, similar: { results: [] } },
  });
  const tmdb = tmdbClient({ token: 'x', fetchImpl, sleep: noSleep });
  const result = await runEval({ tmdb, set: [{ title: 'Campus', year: 2023, lang: 'te', expect: [{ title: 'Old Campus', year: 2007 }] }] });
  assert.equal(result.rows[0].identity.confidence, 'unverified');
  const md = report(result);
  assert.match(md, /Films: 0\/1 counted \(1 unverified identity, 0 failed\)/);
  assert.match(md, /expected hits in top 9 \| 0\/0 \| 0\/0/, 'its accidental hit is not counted');
  assert.match(md, /identity \*\*unverified\*\*/);
});

test('one film failing is that film’s row; the run carries on', async () => {
  const { fetchImpl } = fakeTmdb({ '/movie/2': () => ok({ status_message: 'nope' }, 404) });
  const tmdb = tmdbClient({ token: 'x', fetchImpl, sleep: noSleep });
  const result = await runEval({
    tmdb,
    set: [
      { title: 'Old Campus', year: 2007, lang: 'te' },
      { title: 'Campus', year: 2023, lang: 'te' },
    ],
  });
  assert.match(result.rows[0].error, /TMDB 404 for \/movie\/2/);
  assert.equal(result.rows[1].identity.id, 1);
  assert.match(report(result), /\*\*Failed:\*\* Old Campus \(2007\)/);
});

test('the client retries 429 (honouring Retry-After), 5xx and network errors, then gives up', async () => {
  const waits = [];
  const sleep = (ms) => {
    waits.push(ms);
    return Promise.resolve();
  };
  let n = 0;
  const flaky = () => {
    n += 1;
    if (n === 1) return ok({}, 429, { 'Retry-After': '3' });
    if (n === 2) return Promise.reject(Object.assign(new TypeError('fetch failed'), { code: 'ECONNRESET' }));
    if (n === 3) return ok({}, 503);
    return ok({ fine: true });
  };
  const tmdb = tmdbClient({ token: 'x', fetchImpl: flaky, sleep });
  assert.deepEqual(await tmdb.get('/movie/1'), { fine: true });
  assert.equal(tmdb.stats().requests, 4, 'every attempt is counted');
  assert.equal(waits[0], 3000, 'Retry-After honoured');

  const down = tmdbClient({ token: 'x', fetchImpl: () => ok({}, 503), sleep: noSleep, retries: 2 });
  await assert.rejects(down.get('/movie/1'), /TMDB 503 for \/movie\/1/);
  assert.equal(down.stats().requests, 3);

  const notFound = tmdbClient({ token: 'x', fetchImpl: () => ok({}, 404), sleep: noSleep });
  await assert.rejects(notFound.get('/movie/1'), /TMDB 404/);
  assert.equal(notFound.stats().requests, 1, 'a 404 is not retried');
});

test('each attempt times out instead of hanging the run', async () => {
  // A real hung request holds a socket, which keeps Node's event loop alive until the
  // timeout fires. This fake holds a timer for the same reason. Without it the test passed
  // on Node 24 and was cancelled on Node 22 (CI's), where `AbortSignal.timeout` alone does
  // not keep the loop alive: "Promise resolution is still pending but the event loop has
  // already resolved" (IQA round 2, found by running the suite on 22.18.0 and 22.24.0).
  const hang = (_url, init) =>
    new Promise((_resolve, reject) => {
      const socket = setInterval(() => {}, 1_000);
      init.signal.addEventListener('abort', () => {
        clearInterval(socket);
        reject(init.signal.reason);
      });
    });
  const tmdb = tmdbClient({ token: 'x', fetchImpl: hang, timeoutMs: 20, retries: 1, sleep: noSleep });
  await assert.rejects(tmdb.get('/movie/1'), /timed out after 20 ms/);
  assert.equal(tmdb.stats().requests, 2);
});

test('an api_key never reaches an error message, a report or the JSON', async () => {
  const SECRET = 'tmdb-api-key-SECRET-1234';
  const env = { TMDB_API_KEY: SECRET };
  // The URL carries the key as a query parameter; the error must not.
  const leaky = (url) => Promise.reject(new TypeError(`fetch failed for ${url}`));
  const tmdb = tmdbClient({ apiKey: SECRET, token: undefined, fetchImpl: leaky, sleep: noSleep, retries: 0 });
  const err = await tmdb.get('/movie/1').catch((e) => e);
  assert.ok(!err.message.includes(SECRET), err.message);

  assert.equal(redact(`x ${SECRET} y`, env), 'x [TMDB_API_KEY redacted] y');
  const out = [];
  const code = await main(['--out', '-'], env, { stdout: (m) => out.push(m), stderr: (m) => out.push(m) });
  assert.equal(code, 2);
  assert.ok(out.every((line) => !line.includes(SECRET)));
});

test('the staging guard: staging or local only, Production refused by URL or by key, and never echoes the key', () => {
  const key = 'eyJhbGciOiJIUzI1NiJ9.' + Buffer.from(JSON.stringify({ role: 'service_role', ref: STAGING })).toString('base64url') + '.sig';
  const prodKey = 'eyJhbGciOiJIUzI1NiJ9.' + Buffer.from(JSON.stringify({ role: 'service_role', ref: PROD })).toString('base64url') + '.sig';

  assert.deepEqual(assertStagingTarget(`https://${STAGING}.supabase.co`, key), { url: `https://${STAGING}.supabase.co`, local: false });
  assert.equal(assertStagingTarget('http://127.0.0.1:54321', 'local-key').local, true);
  assert.equal(assertStagingTarget(`https://${STAGING}.supabase.co`, 'sb_secret_opaque').local, false);
  // A local Supabase as the CLI prints it (127.0.0.1), as people type it (localhost), and over
  // IPv6, with the CLI's own demo service key (IQA round 2).
  const localDemoKey = 'eyJhbGciOiJIUzI1NiJ9.' + Buffer.from(JSON.stringify({ iss: 'supabase-demo', role: 'service_role' })).toString('base64url') + '.sig';
  for (const url of ['http://127.0.0.1:54321', 'http://127.0.0.1:54321/', 'http://localhost:54321', 'http://LOCALHOST:54321', 'http://[::1]:54321', 'https://127.0.0.1:54321']) {
    assert.deepEqual(assertStagingTarget(url, localDemoKey), { url: new URL(url).origin, local: true }, url);
  }

  const refusals = [
    [`https://${PROD}.supabase.co`, key, /Production project/],
    [`https://${PROD.toUpperCase()}.supabase.co`, key, /Production project/],
    [`https://${PROD}.supabase.co/rest/v1`, key, /Production project/],
    [`https://proxy.example.com/${PROD}`, key, /Production project/],
    ['https://api.bingd.app', key, /only the staging project/],
    [`https://otherprojectref00000.supabase.co`, key, /only the staging project/],
    [`http://${STAGING}.supabase.co`, key, /https only/],
    [`https://${STAGING}.supabase.co`, prodKey, /Production key/],
    [`https://${STAGING}.supabase.co`, 'eyJhbGciOiJIUzI1NiJ9.' + Buffer.from(JSON.stringify({ ref: 'otherprojectref00000' })).toString('base64url') + '.s', /different project/],
    ['not a url', key, /not a URL/],
    // Look-alikes of a local host are other hosts.
    ['http://127.0.0.1.nip.io:54321', key, /only the staging project/],
    ['http://localhost.example.com:54321', key, /only the staging project/],
    ['http://127.0.0.1@example.com:54321', key, /only the staging project/],
    ['http://127.0.0.2:54321', key, /only the staging project/],
    ['http://0.0.0.0:54321', key, /only the staging project/],
    // Local is not a way round the Production guard, by URL or by key.
    [`http://127.0.0.1:54321/${PROD}`, key, /Production project/],
    ['http://127.0.0.1:54321', prodKey, /Production key/],
    [undefined, key, /needs SUPABASE_URL/],
    [`https://${STAGING}.supabase.co`, '', /needs SUPABASE_URL/],
  ];
  for (const [url, k, why] of refusals) {
    assert.throws(() => assertStagingTarget(url, k), (e) => {
      assert.match(e.message, why, String(url));
      assert.ok(!k || !e.message.includes(k), 'the key is never in the message');
      return true;
    });
  }
});

test('stagingCheck refuses Production before any request, and reads staging read-only', async () => {
  let requests = 0;
  const spy = () => {
    requests += 1;
    return ok([]);
  };
  await assert.rejects(stagingCheck({ url: `https://${PROD}.supabase.co`, key: 'k', fetchImpl: spy }), /Production/);
  assert.equal(requests, 0);

  const methods = [];
  const fetchImpl = (url, init) => {
    methods.push(init?.method ?? 'GET');
    const u = new URL(url);
    if (u.pathname.endsWith('/media_items') && u.searchParams.get('title')) {
      return ok([{ id: 'a', tmdb_id: 1, title: 'MAD', kind: 'movie', original_language: 'te', release_date: '2023-10-06' }]);
    }
    if (u.pathname.endsWith('/media_cache')) return ok([{ facet: 'similar_title', payload: { ids: ['b', 'gone'] }, expires_at: 'x' }]);
    return ok([{ id: 'b', tmdb_id: 2, title: 'Happy Days' }]);
  };
  const out = await stagingCheck({ url: `https://${STAGING}.supabase.co`, key: 'sb_secret_opaque', fetchImpl, names: ['MAD'] });
  assert.ok(methods.every((m) => m === 'GET'), 'reads only');
  assert.deepEqual(out[0].cached.similar_title.entries.map((e) => e.unresolved ?? false), [false, true]);
  const md = report({ rows: [], stats: { requests: 0 }, weights: {}, staging: out });
  assert.match(md, /resolution misses\): 1/);
});

test('the command line is checked before anything is spent', () => {
  const env = { TMDB_ACCESS_TOKEN: 't' };
  assert.deepEqual(parseCli(['--out', 'r.md', '--json', 'r.json'], env), { help: false, out: 'r.md', json: 'r.json', staging: false });
  assert.deepEqual(parseCli(['--help'], {}), { help: true });
  const bad = [
    [['--stagng'], env, /Unknown option/],
    [['extra'], env, /positional/i],
    [['--out'], env, /argument missing|needs a file/],
    [['--out', ''], env, /needs a file name/],
    [['--out', 'same.md', '--json', 'same.md'], env, /same file/],
    [[], {}, /TMDB_ACCESS_TOKEN/],
    [['--staging'], env, /needs SUPABASE_URL/],
    [['--staging'], { ...env, SUPABASE_URL: `https://${PROD}.supabase.co`, SUPABASE_SERVICE_ROLE_KEY: 'k' }, /Production/],
  ];
  for (const [argv, e, why] of bad) {
    assert.throws(() => parseCli(argv, e), (err) => err instanceof UsageError && why.test(err.message), argv.join(' '));
  }
});

test('the script refuses Production and bad flags from a real process, exit 2, with no request made', () => {
  const SECRET = 'service-role-SECRET-abcdef';
  const run = (args, extra = {}) =>
    spawnSync(process.execPath, [SCRIPT, ...args], {
      encoding: 'utf8',
      // No proxy and an unroutable TMDB would hang if a request were made; none must be.
      env: { PATH: process.env.PATH, TMDB_ACCESS_TOKEN: 'tmdb-SECRET-token', ...extra },
      timeout: 30_000,
    });
  const prod = run(['--staging'], { SUPABASE_URL: `https://${PROD}.supabase.co`, SUPABASE_SERVICE_ROLE_KEY: SECRET });
  assert.equal(prod.status, 2, prod.stderr);
  assert.match(prod.stderr, /refusing: that is the Production project/);
  assert.ok(!prod.stderr.includes(SECRET) && !prod.stdout.includes(SECRET));
  assert.ok(!prod.stderr.includes('tmdb-SECRET-token'));
  assert.doesNotMatch(prod.stderr, /^… /m, 'no film was started');

  const typo = run(['--stagng']);
  assert.equal(typo.status, 2);
  assert.match(typo.stderr, /usage:/);
});

test('REGRESSION: the script runs when reached through a symlink or a path with a space', () => {
  // The old `import.meta.url === file://${argv[1]}` test was false for both, and the
  // script exited 0 having done nothing at all.
  const dir = mkdtempSync(join(tmpdir(), 'similar eval '));
  try {
    const link = join(dir, 'similar-eval.mjs');
    symlinkSync(SCRIPT, link);
    const r = spawnSync(process.execPath, [link, '--help'], { encoding: 'utf8', env: { PATH: process.env.PATH } });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /usage:/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  assert.match(readFileSync(SCRIPT, 'utf8'), /realpathSync\(fileURLToPath\(import\.meta\.url\)\)/);
});

// ---------------------------------------------------------------------------
// IQA round 2 (2026-12-19)
// ---------------------------------------------------------------------------

/**
 * One fake TMDB behind both clients. Records every request's URL and headers and answers
 * the blend's three reads for a film (42) and a series (77).
 */
function recordingTmdb() {
  const seen = [];
  const answer = (url) => {
    const u = new URL(url);
    const p = u.pathname.replace('/3', '');
    const body =
      p === '/movie/42' || p === '/tv/77'
        ? {
            id: Number(p.split('/')[2]),
            original_language: 'te',
            genres: [{ id: 35 }, { id: 18 }],
            keywords: p === '/tv/77' ? { results: [{ id: 7, name: 'college' }, { id: 9, name: 'friendship' }] } : { keywords: [{ id: 7, name: 'college' }, { id: 9, name: 'friendship' }] },
            recommendations: { results: [SRC, KIN] },
            similar: { results: [KIN] },
          }
        : { results: [KIN] };
    return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  const fetchImpl = async (input, init = {}) => {
    const headers = new Headers(init.headers);
    seen.push({ href: String(input), authorization: headers.get('authorization'), accept: headers.get('accept') });
    return answer(String(input));
  };
  return { seen, fetchImpl };
}

test('S4 parity: the eval sends TMDB exactly the requests tmdb.ts sends for the blend (film and series, token and key)', async () => {
  // The adapter's real client, imported from the function. It reads its credential through
  // `Deno.env` and calls the global `fetch`; both are stood in for here, and restored.
  const tmdbTs = await import('../../supabase/functions/tmdb-adapter/tmdb.ts');
  const { gatherBlendInputs } = await import('../../supabase/functions/tmdb-adapter/similar-title.ts');
  const realFetch = globalThis.fetch;
  const hadDeno = 'Deno' in globalThis;
  try {
    for (const credential of [{ TMDB_ACCESS_TOKEN: 'tmdb-token' }, { TMDB_API_KEY: 'tmdb-v3-key' }]) {
      for (const [kind, id] of [['movie', 42], ['tv', 77]]) {
        // The adapter: exactly the injection `handleSimilarTitle` makes (less the charge).
        const adapter = recordingTmdb();
        globalThis.fetch = adapter.fetchImpl;
        globalThis.Deno = { env: { get: (name) => credential[name] } };
        await gatherBlendInputs(kind, id, {
          titleSignals: (k, tid) => tmdbTs.titleSignals(k, tid),
          discover: (k, filters) => tmdbTs.discover(k, filters),
        });

        // The eval: its own client, as `main` builds it.
        const evalSide = recordingTmdb();
        const client = tmdbClient({ token: credential.TMDB_ACCESS_TOKEN, apiKey: credential.TMDB_API_KEY, fetchImpl: evalSide.fetchImpl, sleep: noSleep });
        const { blendFor } = await import('./similar-eval.mjs');
        await blendFor(client, id, kind);

        // The two `/discover` legs run side by side, so compare as sorted lists.
        const norm = (list) => list.map((r) => JSON.stringify(r)).sort();
        const label = `${kind} with ${Object.keys(credential)[0]}`;
        assert.equal(adapter.seen.length, 3, label);
        assert.deepEqual(norm(evalSide.seen), norm(adapter.seen), label);
        // And what they agree on is what the adapter documents.
        const discover = adapter.seen.map((r) => new URL(r.href)).find((u) => u.searchParams.get('with_original_language'));
        assert.equal(discover.pathname, `/3/discover/${kind}`);
        for (const [k, v] of Object.entries({ language: 'en-US', include_adult: 'false', sort_by: 'vote_count.desc', page: '1', with_keywords: '7|9', with_original_language: 'te' })) {
          assert.equal(discover.searchParams.get(k), v, `${label}: ${k}`);
        }
        assert.equal(discover.searchParams.has('api_key'), Boolean(credential.TMDB_API_KEY), label);
      }
    }
  } finally {
    globalThis.fetch = realFetch;
    if (!hadDeno) delete globalThis.Deno;
  }
});

test('same-language share is reported for English and non-English sources apart, and both-keyword-leg hits are marked', async () => {
  // A Telugu source whose kin film both keyword legs recall, and an English source.
  const EN_SRC = film(500, 'Campus Story', 2010, 'en', [35, 18]);
  const EN_KIN = film(501, 'College Days', 2011, 'en', [18]);
  const { fetchImpl } = fakeTmdb({
    '/movie/500': {
      id: 500,
      original_language: 'en',
      genres: [{ id: 35 }, { id: 18 }],
      keywords: { keywords: [{ id: 7, name: 'college' }] },
      recommendations: { results: [EN_KIN, ...NOISE.slice(0, 3)] },
      similar: { results: [] },
    },
    '/search/movie?query=Campus Story': { results: [EN_SRC] },
    // Both keyword legs (worldwide and in Telugu) recall KIN for the Telugu source.
    '/discover/movie?with_keywords=7': (u) => ok({ results: u.searchParams.get('with_original_language') === 'en' ? [EN_KIN] : [KIN] }),
  });
  const tmdb = tmdbClient({ token: 'x', fetchImpl, sleep: noSleep });
  const result = await runEval({
    tmdb,
    set: [
      { title: 'Campus', year: 2023, lang: 'te', expect: [{ title: 'Old Campus', year: 2007 }] },
      { title: 'Campus Story', year: 2010, lang: 'en' },
    ],
  });
  const [te, en] = result.rows;
  assert.equal(te.sourceLanguage, 'te');
  assert.equal(en.sourceLanguage, 'en');

  // KIN came from both keyword legs for the Telugu source: marked in `why` and counted.
  const kinAt = te.after.titles.findIndex((t) => t.startsWith('Old Campus'));
  assert.ok(kinAt >= 0);
  assert.deepEqual(te.after.why[kinAt].legs, ['keywordGlobal', 'keywordLanguage']);
  assert.equal(te.after.why[kinAt].dualKeyword, true);
  assert.match(te.after.titles[kinAt], / ‡$/);
  assert.equal(te.dualKeyword, te.after.why.filter((w) => w.dualKeyword).length);
  assert.ok(te.dualKeyword >= 1);

  const md = report(result);
  assert.match(md, /\| same-language share, English sources \(1\) \| \d+% \| \d+% \|/);
  assert.match(md, /\| same-language share, non-English sources \(1\) \| \d+% \| \d+% \|/);
  assert.match(md, new RegExp(`\\| top-9 entries both keyword legs recalled \\(‡\\) \\| — \\| ${te.dualKeyword + en.dualKeyword} `));
  // The split is per group, not the blend of both: the English row is the English film alone.
  const pctOf = (x) => `${Math.round(x * 100)}%`;
  assert.match(md, new RegExp(`English sources \\(1\\) \\| ${pctOf(en.before.sameLang)} \\| ${pctOf(en.after.sameLang)} \\|`));
  assert.match(md, new RegExp(`non-English sources \\(1\\) \\| ${pctOf(te.before.sameLang)} \\| ${pctOf(te.after.sameLang)} \\|`));
});
