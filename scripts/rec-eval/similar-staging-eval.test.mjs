/**
 * B403R: the temporary, staging-only instrumented copy of tmdb-adapter.
 *
 *   node --test scripts/rec-eval/similar-staging-eval.test.mjs
 *
 * Offline. Generates the copy from this checkout into a temp dir, then drives the eval
 * module with fake providers. Nothing here deploys, invokes or reads anything remote.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { ACTION, MARK, STAGING_URL, generate, score, uninstrument, verifyRestored } from './similar-staging-eval.mjs';

const repo = fileURLToPath(new URL('../..', import.meta.url));
const ADAPTER = join(repo, 'supabase/functions/tmdb-adapter');
const read = (p) => readFileSync(p, 'utf8');

let out;
let manifest;
let evalModule;
let candidateBlend;

before(async () => {
  out = mkdtempSync(join(tmpdir(), 'b403r-test-'));
  manifest = await generate({ candidate: repo, out: join(out, 'copy') });
  evalModule = await import(join(out, 'copy/supabase/functions/tmdb-adapter/b403r-staging-eval.ts'));
  candidateBlend = await import(join(ADAPTER, 'similar-title.ts'));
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

function provider({ discoverFails = null } = {}) {
  const calls = { search: 0, titleSignals: 0, discover: 0 };
  const err = (status) => Object.assign(new Error('TMDB 429 for /discover/movie: token secret-token-xyz'), { status });
  return {
    calls,
    deps: {
      callerKind: 'service',
      supabaseUrl: STAGING_URL,
      async searchKind(kind, query, charge, page, patience) {
        calls.search += 1;
        assert.equal(kind, 'movie');
        assert.equal(charge, undefined, 'an eval search must not charge a user');
        assert.equal(patience?.retries, 0, 'an eval search must not retry');
        const all = [MAD, HAPPY, en(1)].filter((r) => r.title.toLowerCase() === String(query).toLowerCase());
        return { results: page === 1 ? all : [], page, total_pages: 1 };
      },
      async titleSignals(kind, id, charge, patience) {
        calls.titleSignals += 1;
        assert.equal(charge, undefined);
        assert.equal(patience?.retries, 0);
        const src = id === MAD.id ? MAD : HAPPY;
        return {
          ...src,
          genres: [{ id: 35 }, { id: 18 }],
          keywords: { keywords: [{ id: 501, name: 'college' }, { id: 502, name: 'friendship' }] },
          recommendations: { results: [en(1), en(2), en(3)] },
          similar: { results: [en(4)] },
        };
      },
      async discover(kind, filters, charge, patience) {
        calls.discover += 1;
        assert.equal(charge, undefined);
        assert.equal(patience?.retries, 0);
        if (discoverFails) throw err(discoverFails);
        if (filters.with_original_language === 'te') return { results: [HAPPY, MAD] };
        return { results: [en(5), en(1)] };
      },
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
    assert.equal(seed.status, 'ok');
    assert.deepEqual(seed.identity, { id: MAD.id, title: 'MAD', original_title: 'MAD', year: 2023, lang: 'te', pages: 1 });

    // The ranked order is exactly what the candidate's fillTitleBlend returns for the same answers.
    const direct = await candidateBlend.fillTitleBlend(MAD.id, {
      kind: 'movie',
      titleSignals: (pt) => provider().deps.titleSignals('movie', MAD.id, undefined, pt),
      discover: (f, pt) => provider().deps.discover('movie', f, undefined, pt),
    });
    assert.deepEqual(seed.blend.order.map((x) => x.id), direct.entries.map((x) => x.id));
    assert.equal(seed.blend.consistent, true);

    // Raw provider order and evidence.
    assert.deepEqual(seed.provider.recommendations.map((x) => x[0]), [910001, 910002, 910003]);
    assert.deepEqual(seed.provider.keywords_used, [[501, 'college'], [502, 'friendship']]);
    assert.deepEqual(seed.provider.discover.map((d) => d.leg).sort(), ['keywordGlobal', 'keywordLanguage']);

    const [kin] = seed.expected;
    assert.equal(kin.id, HAPPY.id);
    assert.equal(kin.diagnosis, 'hit');
    assert.equal(kin.in_before_top9, false);
    assert.deepEqual(kin.pool, [{ leg: 'keywordLanguage', rank: 1 }]);
    assert.equal(kin.via_keywords, true);

    assert.deepEqual(seed.requests, { blend: 3, eval_only: 1, http_errors: [] });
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
    assert.equal(p.calls.discover, 2, 'each leg once, no retry');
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
    for (const f of shipped.filter((f) => f !== 'index.ts')) assert.equal(read(join(copy(), f)), read(join(ADAPTER, f)), f);
    assert.equal(uninstrument(read(join(copy(), 'index.ts'))), read(join(ADAPTER, 'index.ts')));
  });

  it('checks the caller with the existing service-role pattern before the eval runs', () => {
    const hunk = read(join(copy(), 'index.ts')).split(`// ${MARK} begin`)[1].split(`// ${MARK} end`)[0];
    assert.ok(hunk.indexOf("if (caller.kind !== 'service') return fail('BG403'") < hunk.indexOf('runStagingSimilarEval('));
    assert.doesNotMatch(hunk, /\.from\(|\.rpc\(|storeInOrder|putFacet|claimFacet|chargeTo|fetch\(/);
    assert.equal((hunk.match(/Deno\.env\.get\(/g) ?? []).length, 1);
    assert.match(hunk, /Deno\.env\.get\('SUPABASE_URL'\)/);
  });

  it('the eval module holds no client, credential, network call or write', () => {
    const src = read(join(copy(), 'b403r-staging-eval.ts'));
    assert.doesNotMatch(src, /Deno\.|fetch\(|\.from\(|\.rpc\(|insert|upsert|TMDB_ACCESS_TOKEN|TMDB_API_KEY|SERVICE_ROLE|Authorization|console\./);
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
// 4. Compatibility: an incompatible or dirty candidate is refused
// ---------------------------------------------------------------------------

describe('refuses a candidate it cannot instrument exactly', () => {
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
    await assert.rejects(generate({ candidate: dir, out: join(dir, '..', `${Date.now()}-a`) }), /incompatible candidate/);
  });

  it('uncommitted adapter changes', async () => {
    const dir = scratchCandidate((d) => writeFileSync(join(d, 'supabase/functions/tmdb-adapter/tmdb.ts'), '// edited\n', { flag: 'a' }));
    await assert.rejects(generate({ candidate: dir, out: join(dir, '..', `${Date.now()}-b`) }), /not clean/);
  });

  it('verify_jwt switched off', async () => {
    const dir = scratchCandidate((d) => {
      const f = join(d, 'supabase/config.toml');
      writeFileSync(f, read(f).replace(/(\[functions\.tmdb-adapter\][^[]*?)verify_jwt = true/, '$1verify_jwt = false'));
      execFileSync('git', ['-c', 'user.email=t@example.invalid', '-c', 'user.name=t', 'commit', '-qam', 'm'], { cwd: d });
    });
    await assert.rejects(generate({ candidate: dir, out: join(dir, '..', `${Date.now()}-c`) }), /verify_jwt/);
  });

  it('an output inside the product functions tree', async () => {
    await assert.rejects(generate({ candidate: repo, out: join(repo, 'supabase/functions/b403r-copy') }), /outside/);
  });
});

// ---------------------------------------------------------------------------
// 5. The gates over a full run
// ---------------------------------------------------------------------------

describe('score', () => {
  it('reads the documented gates: reciprocal pair in the first six, named, retention, language', () => {
    const seed = (i, title, lang, extra) => ({
      seed: i, film: { title, lang }, status: 'ok', requests: { blend: 3, eval_only: 1, http_errors: [] },
      metrics: { kept: 7, same_lang_after: 2, same_lang_before: 2, n_after: 9, n_before: 9, cross_lang_before: true, collapse: false },
      expected: [], ...extra,
    });
    const rows = [
      seed(0, 'MAD', 'te', { expected: [{ want: { title: 'Happy Days', year: 2007, lang: 'te' }, diagnosis: 'hit', rank_after: 4, in_top6: true, in_top9: true, in_before_top9: false }] }),
      seed(1, 'Happy Days', 'te', { expected: [{ want: { title: 'MAD', year: 2023, lang: 'te' }, diagnosis: 'ranking', rank_after: 12, in_top6: false, in_top9: false, in_before_top9: false }] }),
      seed(2, 'Heat', 'en', { metrics: { kept: 5, same_lang_after: 9, same_lang_before: 9, n_after: 9, n_before: 9, cross_lang_before: false, collapse: false } }),
    ];
    const s = score({ seeds: rows, total: 3 });
    assert.equal(s.gates.reciprocal_top6.pass, false);
    assert.deepEqual(s.gates.reciprocal_top6.ranks, { 'MAD→Happy Days': 4, 'Happy Days→MAD': 12 });
    assert.equal(s.gates.english_retention.pass, false);
    assert.equal(s.gates.no_language_collapse.pass, true);
    assert.equal(s.gates.budget.pass, true);
  });
});
