/**
 * B403R: the temporary, staging-only instrumented copy of tmdb-adapter.
 *
 *   node --test scripts/rec-eval/similar-staging-eval.test.mjs
 *
 * Offline. Generates the copy from a candidate checkout into a temp dir, then drives the eval
 * module with fake providers. Nothing here deploys, invokes or reads anything remote.
 *
 *   B403R_CANDIDATE=<clean candidate checkout> node --test scripts/rec-eval/similar-staging-eval.test.mjs
 *
 * The candidate defaults to this checkout. Tests for a feature it lacks are skipped.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { ACTION, MARK, STAGING_URL, adapterSources, generate, providerLiteral, score, uninstrument, verifyRestored } from './similar-staging-eval.mjs';

const repo = process.env.B403R_CANDIDATE ? resolve(process.env.B403R_CANDIDATE) : fileURLToPath(new URL('../..', import.meta.url));
const ADAPTER = join(repo, 'supabase/functions/tmdb-adapter');
const read = (p) => readFileSync(p, 'utf8');

let out;
let manifest;
let evalModule;
let candidateBlend;
let candidateEval;

before(async () => {
  out = mkdtempSync(join(tmpdir(), 'b403r-test-'));
  manifest = await generate({ candidate: repo, out: join(out, 'copy') });
  evalModule = await import(join(out, 'copy/supabase/functions/tmdb-adapter/b403r-staging-eval.ts'));
  candidateBlend = await import(join(ADAPTER, 'similar-title.ts'));
  candidateEval = await import(join(repo, 'scripts/rec-eval/similar-eval.mjs'));
});
const scratch = [];
after(() => {
  for (const d of [out, ...scratch]) rmSync(d, { recursive: true, force: true });
});

// ---------------------------------------------------------------------------
// Fixtures: MAD (te, 2023) whose kin Happy Days (te, 2007) is only in the language keyword leg.
// ---------------------------------------------------------------------------

const MAD = { id: 900001, title: 'MAD', original_title: 'MAD', release_date: '2023-10-06', original_language: 'te', genre_ids: [35, 18] };
const HAPPY = { id: 900002, title: 'Happy Days', original_title: 'Happy Days', release_date: '2007-10-02', original_language: 'te', genre_ids: [35, 18] };
const en = (i) => ({ id: 910000 + i, title: `English ${i}`, release_date: '2015-01-01', original_language: 'en', genre_ids: [35] });

function provider({ discoverFails = null, teDiscover = null } = {}) {
  const calls = { search: 0, titleSignals: 0, discover: 0 };
  const err = (status) => Object.assign(new Error('TMDB 429 for /discover/movie: token secret-token-xyz'), { status });
  const titleSignals = async (kind, id, charge, patience) => {
    calls.titleSignals += 1;
    assert.equal(charge, undefined);
    assert.equal(patience?.retries, 0);
    const src = id === MAD.id ? MAD : HAPPY;
    return {
      ...src,
      overview: 'Four engineering students, college hostel friendship and campus life.',
      genres: [{ id: 35 }, { id: 18 }],
      keywords: { keywords: [{ id: 501, name: 'college' }, { id: 502, name: 'friendship' }] },
      recommendations: { results: [en(1), en(2), en(3)] },
      similar: { results: [en(4)] },
    };
  };
  const discover = async (kind, filters, charge, patience) => {
    calls.discover += 1;
    assert.equal(charge, undefined);
    assert.equal(patience?.retries, 0);
    if (discoverFails) throw err(discoverFails);
    if (filters.with_original_language === 'te') return { results: teDiscover ?? [HAPPY, MAD] };
    return { results: [en(5), en(1)] };
  };
  return {
    calls,
    titleSignals,
    discover,
    deps: {
      callerKind: 'service',
      supabaseUrl: STAGING_URL,
      async searchKind(kind, query, charge, page, patience, filters) {
        calls.search += 1;
        assert.equal(kind, 'movie');
        assert.equal(charge, undefined, 'an eval search must not charge a user');
        assert.equal(patience?.retries, 0, 'an eval search must not retry');
        assert.ok(Number.isInteger(filters?.year), 'every eval search names the year');
        const all = [MAD, HAPPY, en(1)].filter((r) => r.title.toLowerCase() === String(query).toLowerCase());
        return { results: page === 1 ? all : [], page, total_pages: 1 };
      },
      // The shape the generated copy builds from the candidate's own provider literal.
      provider: (kind, tmdbId) => ({
        kind,
        titleSignals: (patience) => titleSignals(kind, tmdbId, undefined, patience),
        discover: (filters, patience) => discover(kind, filters, undefined, patience),
      }),
      display: (entries) =>
        entries.slice(0, 20).map((r) => ({ tmdb_id: r.id, title: r.title, release_date: r.release_date, original_language: r.original_language })),
      errorStatus: (cause) => (typeof cause?.status === 'number' ? cause.status : null),
    },
  };
}

const challenge = (extra = {}) => ({
  action: ACTION,
  seeds: [0],
  adapter_tree: manifest.adapter_tree,
  eval_set_sha256: manifest.eval_set_sha256,
  ...extra,
});

// ---------------------------------------------------------------------------
// 1. Refusals, before any provider request
// ---------------------------------------------------------------------------

describe('refuses before any provider request', () => {
  it('a caller that is not the service role', async () => {
    const p = provider();
    const r = await evalModule.runStagingSimilarEval(challenge(), { ...p.deps, callerKind: 'user' });
    assert.equal(r.status, 403);
    assert.deepEqual(p.calls, { search: 0, titleSignals: 0, discover: 0 });
  });

  for (const url of [undefined, '', 'https://abheeqyjzekiowkztfxv.supabase.co', `${STAGING_URL}/`, 'http://fjxhcbowoxuzulwirzyr.supabase.co', 'https://fjxhcbowoxuzulwirzyr.supabase.co.evil.example']) {
    it(`an environment that is not exactly staging: ${JSON.stringify(url)}`, async () => {
      const p = provider();
      const r = await evalModule.runStagingSimilarEval(challenge(), { ...p.deps, supabaseUrl: url });
      assert.equal(r.status, 403);
      assert.equal(r.payload.error.code, 'B403R_STAGING_ONLY');
      assert.deepEqual(p.calls, { search: 0, titleSignals: 0, discover: 0 });
    });
  }

  it('a stale challenge: another adapter tree or another eval set', async () => {
    for (const bad of [{ adapter_tree: '0'.repeat(40) }, { eval_set_sha256: 'f'.repeat(64) }, { adapter_tree: undefined }]) {
      const p = provider();
      const r = await evalModule.runStagingSimilarEval(challenge(bad), p.deps);
      assert.equal(r.status, 409, JSON.stringify(bad));
      assert.deepEqual(p.calls, { search: 0, titleSignals: 0, discover: 0 });
    }
  });

  it('anything but one to three distinct seed indexes from the frozen set, and no other field', async () => {
    for (const bad of [{ seeds: [] }, { seeds: [25] }, { seeds: [-1] }, { seeds: ['0'] }, { seeds: [0, 0] }, { seeds: [0, 1, 2, 3] }, { seeds: 0 }, { url: 'https://example.com' }, { title: 'MAD' }]) {
      const p = provider();
      const r = await evalModule.runStagingSimilarEval(challenge(bad), p.deps);
      assert.equal(r.status, 400, JSON.stringify(bad));
      assert.deepEqual(p.calls, { search: 0, titleSignals: 0, discover: 0 });
    }
  });
});

// ---------------------------------------------------------------------------
// 2. The candidate's own blend, observed rather than reimplemented
// ---------------------------------------------------------------------------

describe('a live-shaped seed', () => {
  it('ranks with the candidate fillTitleBlend, keeps raw order and classifies the kin', async () => {
    const p = provider();
    const r = await evalModule.runStagingSimilarEval(challenge({ seeds: [0] }), p.deps);
    assert.equal(r.status, 200);
    const [seed] = r.payload.seeds;
    assert.equal(seed.status, 'ok', JSON.stringify(seed.error));
    assert.equal(seed.identity.id, MAD.id);

    // The ranked order is exactly what the candidate's fillTitleBlend returns for the same answers.
    const q = provider();
    const filters = [];
    const direct = await candidateBlend.fillTitleBlend(MAD.id, {
      kind: 'movie',
      titleSignals: (pt) => q.titleSignals('movie', MAD.id, undefined, pt),
      discover: (f, pt) => (filters.push(f), q.discover('movie', f, undefined, pt)),
    });
    assert.deepEqual(seed.evidence.order.map((x) => x.entry[0]), direct.entries.map((x) => x.id));
    assert.equal(seed.evidence.consistent, true);

    // The legs are the candidate's own requests, read through its own plan where it exports one.
    const discovered = seed.evidence.calls.filter((c) => c.fn === 'discover');
    assert.deepEqual(discovered.map((c) => c.filters), filters);
    if (candidateBlend.discoveryPlan) {
      assert.equal(seed.evidence.plan_matches, true);
      const plan = candidateBlend.discoveryPlan([501, 502], 'te', [35, 18]);
      assert.deepEqual(discovered.map((c) => c.leg), plan.map((l) => l.leg));
    }

    // Raw provider order and evidence.
    assert.deepEqual(seed.evidence.recommendations.map((x) => x[0]), [910001, 910002, 910003]);
    assert.deepEqual(seed.evidence.keywords_used, [[501, 'college'], [502, 'friendship']]);

    // The candidate eval script's row, scored by its gates.
    const nine = direct.entries.filter((x) => x.id !== MAD.id).slice(0, 9).map((x) => x.id);
    assert.deepEqual(seed.row.after.ids, nine);
    assert.equal(seed.row.adapterCalls, 1 + filters.length);
    assert.equal(seed.row.stability, nine.filter((id) => [910001, 910002, 910003].includes(id)).length);
    const [kin] = seed.row.expected;
    assert.equal(kin.id, HAPPY.id);
    assert.equal(kin.diagnosis, 'hit');
    assert.equal(kin.inBefore, false);
    assert.equal(kin.inAfter, true);
    assert.equal(kin.rank, nine.indexOf(HAPPY.id) + 1);
    assert.ok(kin.evidence.pool.some((x) => x.leg === 'keywordLanguage' && x.rank === 1));
    assert.equal(kin.evidence.via_keywords, true);
    assert.deepEqual(seed.row.avoided, []);

    // Labels are always resolved by search, as the eval script does: identity + one label.
    assert.deepEqual(seed.requests, { blend: 1 + filters.length, catalog: 0, eval_only: 2, http_errors: [] });
    assert.ok(seed.requests.blend <= r.payload.budget_limit);
  });

  it('records an HTTP error as its own status, without a retry, and never returns provider messages', async () => {
    const p = provider({ discoverFails: 429 });
    const r = await evalModule.runStagingSimilarEval(challenge({ seeds: [0] }), p.deps);
    const [seed] = r.payload.seeds;
    assert.equal(seed.status, 'error');
    assert.equal(seed.error.kind, 'http');
    assert.equal(seed.error.http_status, 429);
    assert.equal(p.calls.titleSignals, 1, 'no retry of the detail');
    assert.ok(p.calls.discover >= 1 && p.calls.discover <= 2, 'each leg once, no retry');
    assert.ok(seed.requests.http_errors.every((e) => e.status === 429 && e.stage === 'blend'));
    assert.doesNotMatch(JSON.stringify(r.payload), /secret-token-xyz/);
  });
});

// ---------------------------------------------------------------------------
// 3. The generated copy: unchanged core, one marked case, nothing writable
// ---------------------------------------------------------------------------

describe('the generated copy', () => {
  const copy = () => join(out, 'copy/supabase/functions/tmdb-adapter');

  it('copies every shipped module byte for byte and adds only the two eval files', () => {
    const shipped = readdirSync(ADAPTER).filter((f) => !f.endsWith('.test.ts')).sort();
    const copied = readdirSync(copy()).sort();
    assert.deepEqual(copied, [...shipped, 'b403r-eval-frozen.ts', 'b403r-staging-eval.ts'].sort());
    for (const f of shipped.filter((f) => f !== 'index.ts' && f !== 'tmdb.ts')) assert.equal(read(join(copy(), f)), read(join(ADAPTER, f)), f);
    for (const f of ['index.ts', 'tmdb.ts']) assert.equal(uninstrument(read(join(copy(), f))), read(join(ADAPTER, f)), f);
    if (!candidateBlend.TOPIC_KEYWORDS) assert.equal(read(join(copy(), 'tmdb.ts')), read(join(ADAPTER, 'tmdb.ts')));
  });

  it('checks the caller with the existing service-role pattern before the eval runs', () => {
    const hunk = read(join(copy(), 'index.ts')).split(`// ${MARK} begin`)[1].split(`// ${MARK} end`)[0];
    const check = hunk.indexOf("if (caller.kind !== 'service') return fail('BG403'");
    assert.ok(check >= 0 && check < hunk.indexOf('runStagingSimilarEval('), 'the service check, before the eval');
    assert.doesNotMatch(hunk, /\.from\(|\.rpc\(|storeInOrder|putFacet|claimFacet|chargeTo|fetch\(/);
    assert.equal((hunk.match(/Deno\.env\.get\(/g) ?? []).length, 1);
    assert.match(hunk, /Deno\.env\.get\('SUPABASE_URL'\)/);
  });

  it("reuses the candidate's own Similar provider verbatim, with no user charge", () => {
    const literal = providerLiteral(read(join(ADAPTER, 'index.ts')), adapterSources(ADAPTER));
    assert.match(literal.text, /titleSignals: /);
    assert.match(literal.text, /discover: /);
    const hunk = read(join(copy(), 'index.ts')).split(`// ${MARK} begin`)[1].split(`// ${MARK} end`)[0];
    assert.ok(hunk.includes(literal.text), 'the provider literal, byte for byte');
    assert.match(hunk, /const charge = undefined;/);
    assert.deepEqual(manifest.provider.keys.titleSignals, 'tmdb');
    assert.deepEqual(manifest.provider.keys.discover, 'tmdb');
  });

  it('the eval module holds no client, credential, network call or write', () => {
    const src = read(join(copy(), 'b403r-staging-eval.ts'));
    assert.doesNotMatch(src, /Deno\.|fetch\(|\.rpc\(|insert|upsert|update\(|delete\(|TMDB_ACCESS_TOKEN|TMDB_API_KEY|SERVICE_ROLE|Authorization|console\./);
    // One table read, inside the read-only catalogue guard, and nowhere else.
    assert.equal((src.match(/\.from\(/g) ?? []).length, 1);
    assert.ok(src.indexOf('.from(') > src.indexOf('export function readOnlyCatalog('));
  });

  it('searches with the year filter in one page where the candidate search takes it', () => {
    const takesYear = /filters\?: \{ year\?: number \}/.test(read(join(ADAPTER, 'tmdb.ts')));
    assert.equal(manifest.search_pages, takesYear ? 1 : 2);
  });

  it('keeps verify_jwt on for the deploy', () => {
    assert.match(read(join(out, 'copy/supabase/config.toml')), /\[functions\.tmdb-adapter\]\s*\nverify_jwt = true\s*$/);
  });

  it('freezes the real declared EVAL_SET and the adapter tree', async () => {
    const { EVAL_SET } = await import(join(repo, 'scripts/rec-eval/similar-eval.mjs'));
    const frozen = await import(join(copy(), 'b403r-eval-frozen.ts'));
    assert.deepEqual(frozen.FROZEN.eval_set, JSON.parse(JSON.stringify(EVAL_SET)));
    assert.equal(frozen.FROZEN.adapter_tree, execFileSync('git', ['-C', repo, 'rev-parse', 'HEAD:supabase/functions/tmdb-adapter'], { encoding: 'utf8' }).trim());
  });

  it('a restored adapter passes, the instrumented copy does not', () => {
    assert.doesNotThrow(() => verifyRestored({ deployed: ADAPTER, candidate: repo }));
    assert.throws(() => verifyRestored({ deployed: copy(), candidate: repo }), /B403R-STAGING-EVAL|b403r-/);
  });
});

// ---------------------------------------------------------------------------
// 3b. The candidate's topic vocabulary (topicVocabulary): once, with seed 0, frozen ids only
// ---------------------------------------------------------------------------

const topicIds = () => {
  const byId = new Map();
  for (const [term, id] of candidateBlend.TOPIC_KEYWORDS ?? []) byId.set(id, [...(byId.get(id) ?? []), term]);
  return [...byId].map(([id, words]) => ({ id, words }));
};

describe('topic vocabulary', () => {
  const copy = () => join(out, 'copy/supabase/functions/tmdb-adapter');

  it("freezes the candidate's own topic ids, and reads /keyword/{id} for those alone", () => {
    assert.deepEqual(manifest.topics, topicIds());
    const tm = read(join(copy(), 'tmdb.ts'));
    if (!manifest.topics.length) return;
    const hunk = tm.split(`// ${MARK} begin`)[1].split(`// ${MARK} end`)[0];
    assert.ok(hunk.includes(JSON.stringify(manifest.topics.map((t) => t.id))));
    assert.match(hunk, /request<[^>]*>\(`\/keyword\/\$\{id\}`, \{\}, undefined, patience\)/);
    assert.doesNotMatch(hunk, /Deno\.|fetch\(|charge/);
  });

  it('the topic reader: one single-attempt GET of a frozen id, any other id refused before a request', (t) => {
    if (!manifest.topics.length) return t.skip('the candidate has no topic vocabulary');
    // The copy's real tmdb.ts (its class syntax needs Node's type transform), with a stub fetch
    // and a fake token string: no network, no credential.
    const probe = `
      const urls = [];
      globalThis.Deno = { env: { get: (k) => (k === 'TMDB_ACCESS_TOKEN' ? 'fake-test-value' : undefined) } };
      globalThis.fetch = async (url) => {
        urls.push(new URL(String(url)).pathname);
        return new Response(JSON.stringify({ id: ${manifest.topics[0].id}, name: 'college' }), { status: urls.length > 1 ? 429 : 200, headers: { 'content-type': 'application/json' } });
      };
      const tm = await import(${JSON.stringify(join(copy(), 'tmdb.ts'))});
      const out = { first: await tm.b403rTopicKeyword(${manifest.topics[0].id}, { retries: 0 }) };
      out.other = await tm.b403rTopicKeyword(999999, { retries: 0 }).then(() => 'resolved', (e) => e.message);
      out.again = await tm.b403rTopicKeyword(${manifest.topics[0].id}, { retries: 0 }).then(() => 'resolved', (e) => e.status);
      out.urls = urls;
      console.log(JSON.stringify(out));`;
    const r = JSON.parse(execFileSync(process.execPath, ['--experimental-transform-types', '--no-warnings', '--input-type=module', '-e', probe], { encoding: 'utf8' }));
    assert.deepEqual(r.first, { id: manifest.topics[0].id, name: 'college' });
    assert.match(r.other, /B403R_TOPIC_ONLY/);
    assert.equal(r.again, 429);
    assert.deepEqual(r.urls, [`/3/keyword/${manifest.topics[0].id}`, `/3/keyword/${manifest.topics[0].id}`], 'no request for a refused id, no retry after a 429');
  });

  it("checks every topic with seed 0, and only then, with the eval script's pass rule", async () => {
    const p = provider();
    const asked = [];
    const deps = { ...p.deps, keyword: async (id, patience) => (asked.push([id, patience?.retries]), { id, name: id === manifest.topics[0]?.id ? 'College' : 'unrelated' }) };
    const one = await evalModule.runStagingSimilarEval(challenge({ seeds: [1] }), deps);
    assert.equal(one.payload.topics, null);
    assert.equal(asked.length, 0);
    const zero = await evalModule.runStagingSimilarEval(challenge({ seeds: [0] }), deps);
    assert.deepEqual(asked, manifest.topics.map((t) => [t.id, 0]));
    if (!manifest.topics.length) return assert.equal(zero.payload.topics, null);
    assert.deepEqual(zero.payload.topics.checked.map((t) => [t.id, t.pass]), manifest.topics.map((t, i) => [t.id, i === 0]));
    if (candidateEval.checkTopics) {
      const offline = await candidateEval.checkTopics({ get: async (path) => ({ name: path === `/keyword/${manifest.topics[0].id}` ? 'College' : 'unrelated' }) });
      assert.deepEqual(zero.payload.topics.checked, offline);
    }
  });
});

// ---------------------------------------------------------------------------
// 3c. The real catalogue leg, through the read-only guard, beside a provider-only reading
// ---------------------------------------------------------------------------

describe('the catalogue leg', () => {
  const hasCatalogue = () => /\n\s*catalogue: /.test(providerLiteral(read(join(ADAPTER, 'index.ts')), adapterSources(ADAPTER)).text);

  it("wires the candidate's catalogue read as a guarded read of media_items alone", (t) => {
    if (!hasCatalogue()) return t.skip('the candidate has no catalogue leg');
    assert.equal(manifest.provider.keys.catalogue, 'catalog');
    assert.deepEqual(manifest.provider.catalog_tables, ['media_items']);
    const hunk = read(join(out, 'copy/supabase/functions/tmdb-adapter/index.ts')).split(`// ${MARK} begin`)[1].split(`// ${MARK} end`)[0];
    assert.match(hunk, /readCatalogueKin\(db, kind, language, terms, CATALOGUE_ROWS\)\)\.map\(\(row\) => catalogueEntry\(row, kind\)\)/);
    assert.ok(hunk.indexOf('const db = catalogDb;') < hunk.indexOf('readCatalogueKin('));
  });

  it("reaches MAD from Happy Days through the catalogue, and says the provider-only run would not", async (t) => {
    if (!hasCatalogue()) return t.skip('the candidate has no catalogue leg');
    const p = provider({ teDiscover: [] });
    const asks = [];
    const madRow = { ...MAD, overview: 'Engineering college friends, hostel friendship and campus rivalry.' };
    const deps = {
      ...p.deps,
      provider: (kind, tmdbId) => ({
        ...p.deps.provider(kind, tmdbId),
        catalogue: async (ask) => (asks.push(ask), [en(9), madRow]),
      }),
    };
    const r = await evalModule.runStagingSimilarEval(challenge({ seeds: [1] }), deps);
    const [seed] = r.payload.seeds;
    assert.equal(seed.status, 'ok', JSON.stringify(seed.error));
    assert.equal(asks.length, 1);
    assert.equal(asks[0].language, 'te');
    assert.equal(seed.requests.catalog, 1);
    assert.equal(seed.row.adapterCalls, seed.requests.blend, 'the free catalogue read is not an adapter request');
    assert.deepEqual(seed.evidence.catalogue.ask, asks[0]);
    assert.deepEqual(seed.evidence.catalogue.kept.map((x) => x[0]), [MAD.id]);
    assert.equal(seed.evidence.consistent, true);
    assert.equal(seed.evidence.plan_matches, true);
    const [kin] = seed.row.expected;
    assert.equal(kin.id, MAD.id);
    assert.equal(kin.diagnosis, 'hit');
    assert.ok(kin.evidence.pool.some((x) => x.leg === 'catalogue'));
    const [offline] = seed.rowProviderOnly.expected;
    assert.equal(offline.diagnosis, 'recall');
  });
});

// ---------------------------------------------------------------------------
// 4. Compatibility: an incompatible or dirty candidate is refused
// ---------------------------------------------------------------------------

describe('refuses a candidate it cannot instrument exactly', () => {
  const outFor = (tag) => {
    const dir = mkdtempSync(join(tmpdir(), `b403r-out-${tag}-`));
    scratch.push(dir);
    return join(dir, 'copy');
  };
  const scratchCandidate = (mutate) => {
    const dir = mkdtempSync(join(tmpdir(), 'b403r-cand-'));
    scratch.push(dir);
    for (const p of ['supabase/functions/tmdb-adapter', 'supabase/config.toml', 'scripts/rec-eval/similar-eval.mjs']) {
      cpSync(join(repo, p), join(dir, p), { recursive: true });
    }
    execFileSync('git', ['init', '-q'], { cwd: dir });
    execFileSync('git', ['add', '-A'], { cwd: dir });
    execFileSync('git', ['-c', 'user.email=t@example.invalid', '-c', 'user.name=t', 'commit', '-qm', 'fixture'], { cwd: dir });
    mutate?.(dir);
    return dir;
  };

  it('no default case to anchor on', async () => {
    const dir = scratchCandidate((d) => {
      const f = join(d, 'supabase/functions/tmdb-adapter/index.ts');
      writeFileSync(f, read(f).replace("default:\n        return fail('BG400', `Unknown action", "default:\n        return fail('BG499', `Unknown action"));
      execFileSync('git', ['-c', 'user.email=t@example.invalid', '-c', 'user.name=t', 'commit', '-qam', 'm'], { cwd: d });
    });
    await assert.rejects(generate({ candidate: dir, out: outFor('a') }), /incompatible candidate/);
  });

  it('uncommitted adapter changes', async () => {
    const dir = scratchCandidate((d) => writeFileSync(join(d, 'supabase/functions/tmdb-adapter/tmdb.ts'), '// edited\n', { flag: 'a' }));
    await assert.rejects(generate({ candidate: dir, out: outFor('b') }), /not clean/);
  });

  it('verify_jwt switched off', async () => {
    const dir = scratchCandidate((d) => {
      const f = join(d, 'supabase/config.toml');
      writeFileSync(f, read(f).replace(/(\[functions\.tmdb-adapter\][^[]*?)verify_jwt = true/, '$1verify_jwt = false'));
      execFileSync('git', ['-c', 'user.email=t@example.invalid', '-c', 'user.name=t', 'commit', '-qam', 'm'], { cwd: d });
    });
    await assert.rejects(generate({ candidate: dir, out: outFor('c') }), /verify_jwt/);
  });

  it('an output inside the product functions tree', async () => {
    await assert.rejects(generate({ candidate: repo, out: join(repo, 'supabase/functions/b403r-copy') }), /outside/);
  });

  const withProvider = (d, extra, helper = '') => {
    const f = join(d, 'supabase/functions/tmdb-adapter/index.ts');
    const text = read(f);
    const { text: literal } = providerLiteral(text, adapterSources(join(d, 'supabase/functions/tmdb-adapter')));
    const changed = literal.replace(/\n(\s*)\}$/, (m, pad) => `\n${pad}  ${extra},${m}`);
    writeFileSync(f, text.replace(literal, changed) + helper);
    execFileSync('git', ['-c', 'user.email=t@example.invalid', '-c', 'user.name=t', 'commit', '-qam', 'm'], { cwd: d });
  };

  it('a provider that reaches anything but the provider, the title and the catalogue', async () => {
    for (const extra of ['owner: () => userId', 'store: (rows) => storeInOrder(db, rows)', 'raw: () => fetch(tmdbId)']) {
      const dir = scratchCandidate((d) => withProvider(d, extra));
      await assert.rejects(generate({ candidate: dir, out: outFor('p') }), /incompatible candidate|refusing/, extra);
    }
  });

  it('a catalogue leg is wired only as a read of public catalogue metadata', async () => {
    const reader = (body) => `\nasync function sameLanguageShelf(db: Db, language: string) {\n${body}\n}\n`;
    const read_ = "  const { data } = await db.from('media_items').select('tmdb_id, title, release_date, original_language').eq('original_language', language).limit(40);\n  return { results: data ?? [] };";
    const ok = scratchCandidate((d) => withProvider(d, 'shelf: (language) => sameLanguageShelf(db, language)', reader(read_)));
    const okOut = outFor('ok');
    const m = await generate({ candidate: ok, out: okOut });
    assert.equal(m.provider.keys.shelf, 'catalog');
    assert.deepEqual(m.provider.catalog_tables, ['media_items']);
    const hunk = read(join(okOut, 'supabase/functions/tmdb-adapter/index.ts'));
    assert.match(hunk, /const catalogDb = readOnlyCatalog\(db, \["media_items"\]\) as unknown as typeof db;/);
    assert.match(hunk, /const db = catalogDb;/);

    for (const body of [
      "  await db.from('media_items').upsert({ id: 1 });",
      "  return db.from('user_media').select('*');",
      "  return db.rpc('anything');",
      "  const t = 'media_items';\n  return db.from(t).select('*');",
      "  return adminClient().from('media_items').select('*');",
    ]) {
      const bad = scratchCandidate((d) => withProvider(d, 'shelf: (language) => sameLanguageShelf(db, language)', reader(body)));
      await assert.rejects(generate({ candidate: bad, out: outFor('x') }), /incompatible candidate/, body);
    }
  });
});

describe('readOnlyCatalog', () => {
  const fakeDb = () => {
    const seen = [];
    const builder = (table) => {
      const b = {};
      for (const m of ['select', 'eq', 'in', 'order', 'limit', 'insert', 'update', 'upsert', 'delete']) b[m] = (...a) => (seen.push([table, m, ...a]), b);
      b.then = (ok) => ok({ data: [{ tmdb_id: 1 }], error: null });
      return b;
    };
    return { seen, db: { from: (t) => builder(t), rpc: () => assert.fail('rpc reached') } };
  };

  it('lets a select chain through on a listed table', async () => {
    const { db, seen } = fakeDb();
    const { data } = await evalModule.readOnlyCatalog(db, ['media_items']).from('media_items').select('tmdb_id').eq('kind', 'movie').limit(5);
    assert.deepEqual(data, [{ tmdb_id: 1 }]);
    assert.deepEqual(seen.map((x) => x[1]), ['select', 'eq', 'limit']);
  });

  it('refuses another table, a write, an rpc or a write after a select', () => {
    const { db, seen } = fakeDb();
    const guarded = evalModule.readOnlyCatalog(db, ['media_items']);
    assert.throws(() => guarded.from('user_media'), /B403R_READ_ONLY/);
    for (const m of ['insert', 'update', 'upsert', 'delete']) assert.throws(() => guarded.from('media_items')[m]({}), /B403R_READ_ONLY/);
    assert.throws(() => guarded.from('media_items').select('*').update({}), /B403R_READ_ONLY/);
    assert.equal(guarded.rpc, undefined);
    assert.deepEqual(seen.filter((x) => x[1] !== 'select'), []);
  });
});

// ---------------------------------------------------------------------------
// 5. The gates over a full run: the candidate's own, and B403R's
// ---------------------------------------------------------------------------

describe('score', () => {
  const topics = () => ({ checked: manifest.topics.map((t) => ({ ...t, name: t.words[0], pass: true })), requests: manifest.topics.length, http_errors: [] });
  const payload = (seeds, extra = {}) => ({
    action: ACTION, adapter_tree: manifest.adapter_tree, eval_set_sha256: manifest.eval_set_sha256, eval_set_size: manifest.eval_set_size, seeds,
    topics: seeds.some((x) => x.seed === 0) ? topics() : null, ...extra,
  });
  const seedFor = (i, film, edit = {}) => ({
    seed: i, film, status: 'ok', requests: { blend: 3, catalog: 0, eval_only: 2, http_errors: [] },
    language: { cross_before: true, same_after: 5, collapse: false },
    row: { film, identity: { id: 1000 + i }, keywords: 3, pool: 30, adapterCalls: 3, before: { titles: [] }, after: { titles: [] }, stability: 7, crossLanguage: 2, avoided: [],
      expected: (film.expect ?? []).map((want) => ({ want, id: 5000 + i, inBefore: false, inAfter: true, rank: 2, diagnosis: 'hit', page2: null })) },
    ...edit,
  });
  const fullRun = (edit = () => ({})) => {
    const set = JSON.parse(read(join(out, 'copy/supabase/functions/tmdb-adapter/b403r-eval-frozen.ts')).split('export const FROZEN = ')[1].replace(/;\s*$/, '')).eval_set;
    return set.map((film, i) => seedFor(i, film, edit(i, film)));
  };

  it('passes a complete run that meets every bar, with the candidate gates when it exports them', async () => {
    const s = await score({ payloads: [payload(fullRun())], candidate: repo });
    assert.equal(s.pass, true, s.markdown);
    assert.equal(s.gates.complete.pass, true);
    if (candidateEval.gates) assert.deepEqual(Object.keys(s.candidate.checks), Object.keys(candidateEval.gates({ rows: [], complete: false }).checks));
    else assert.equal(s.candidate, null);
    if (manifest.topics.length) assert.equal(s.candidate.checks.topicVocabulary.pass, true);
  });

  it('fails topicVocabulary when seed 0 never ran its topic check: not checked is not passed', async (t) => {
    if (!manifest.topics.length || !candidateEval.gates) return t.skip('the candidate has no topic gate');
    const s = await score({ payloads: [payload(fullRun(), { topics: null })], candidate: repo });
    assert.equal(s.candidate.checks.topicVocabulary.pass, false);
    assert.equal(s.pass, false);
  });

  it('fails the reciprocal pair outside the first six, a collapse, an incomplete run and a stale payload', async () => {
    const ranked = fullRun((i, f) => (f.title === 'Happy Days' ? { row: { ...seedFor(i, f).row, expected: [{ want: f.expect[0], id: 9, inBefore: false, inAfter: true, rank: 8, diagnosis: 'hit', page2: null }] } } : {}));
    const s1 = await score({ payloads: [payload(ranked)], candidate: repo });
    assert.equal(s1.gates.reciprocal_top6.pass, false);
    assert.deepEqual(s1.gates.reciprocal_top6.ranks, { 'MAD→Happy Days': 2, 'Happy Days→MAD': 8 });
    assert.equal(s1.pass, false);

    const collapsed = fullRun((i, f) => (f.title === 'MAD' ? { language: { cross_before: true, same_after: 9, collapse: true } } : {}));
    assert.equal((await score({ payloads: [payload(collapsed)], candidate: repo })).gates.no_language_collapse.pass, false);

    const partial = fullRun().slice(0, 24);
    const s3 = await score({ payloads: [payload(partial)], candidate: repo });
    assert.equal(s3.gates.complete.pass, false);
    assert.equal(s3.pass, false);

    await assert.rejects(score({ payloads: [payload(fullRun(), { adapter_tree: '0'.repeat(40) })], candidate: repo }), /another candidate/);
    await assert.rejects(score({ payloads: [payload(fullRun()), payload(fullRun().slice(0, 1))], candidate: repo }), /twice/);
  });

  it('counts HTTP errors by status and keeps them out of a pass', async () => {
    const failed = fullRun((i) => (i === 3 ? { status: 'error', error: { stage: 'blend', kind: 'http', http_status: 429 }, row: { film: {}, error: 'blend: http (HTTP 429)' }, requests: { blend: 2, catalog: 0, eval_only: 1, http_errors: [{ stage: 'blend', call: 'discover', status: 429 }] } } : {}));
    const s = await score({ payloads: [payload(failed)], candidate: repo });
    assert.deepEqual(s.http_errors, { 429: 1 });
    assert.equal(s.pass, false);
  });
});
