/**
 * The #398 eval harness, offline: a fake TMDB that answers every route the harness
 * uses, with **synthetic** data. It proves the harness runs end to end, counts
 * requests, and classifies an expected title's absence correctly as a recall or a
 * ranking miss. It says nothing about real quality; the live run does.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { checkTopics, EVAL_SET, gates, report, runEval, tmdbClient } from './similar-eval.mjs';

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
const LOST = film(3, 'Nowhere', 2001, 'te', [18]);
const NOISE = Array.from({ length: 10 }, (_, i) => film(100 + i, `Noise ${i}`, 2010, 'en', [35, 10749]));

/** What TMDB names each topic id the adapter uses (the founder's staging run, B403Q). */
const TOPIC_NAMES = { 3616: 'college', 6054: 'friendship', 14534: 'relationship' };

function fakeFetch(url) {
  const u = new URL(url);
  const p = u.pathname.replace('/3', '');
  const body = (() => {
    if (p === '/search/movie') return { results: { Campus: [SRC], Nowhere: [LOST] }[u.searchParams.get('query')] ?? [KIN] };
    if (p === '/movie/1')
      return {
        id: 1,
        original_language: 'te',
        genres: [{ id: 35 }, { id: 18 }],
        keywords: { keywords: [{ id: 7, name: 'college' }, { id: 8, name: 'duringcreditsstinger' }] },
        recommendations: { results: NOISE },
        similar: { results: NOISE.slice(5) },
      };
    if (p === '/movie/2')
      return { id: 2, original_language: 'te', genres: [{ id: 18 }], keywords: { keywords: [] }, recommendations: { results: NOISE }, similar: { results: [] } };
    // The recall diagnosis reads a missed label's own keywords (eval-only).
    if (p === '/movie/3') return { id: 3, original_language: 'te', vote_count: 4, genres: [{ id: 18 }], keywords: { keywords: [] } };
    if (p === '/discover/movie') {
      if (u.searchParams.get('with_original_language') === 'te' && u.searchParams.get('with_keywords')) return { results: [KIN] };
      if (u.searchParams.get('with_genres')) return { results: [] };
      return { results: [NOISE[0]] };
    }
    // The topic vocabulary check (eval-only): TMDB's own keyword names.
    if (/^\/keyword\/\d+$/.test(p)) return { id: Number(p.split('/')[2]), name: TOPIC_NAMES[p.split('/')[2]] ?? 'unknown' };
    if (/^\/movie\/\d+\/keywords$/.test(p)) return { keywords: p === '/movie/2/keywords' ? [{ id: 7, name: 'college' }] : [] };
    if (/\/(recommendations|similar)$/.test(p)) return { results: [] };
    throw new Error(`unexpected ${p}`);
  })();
  return Promise.resolve({ ok: true, status: 200, json: async () => body });
}

test('runs end to end, finds the kin film after and not before, and labels misses', async () => {
  const tmdb = tmdbClient({ token: 'x', fetchImpl: fakeFetch });
  const result = await runEval({
    tmdb,
    set: [
      { title: 'Campus', year: 2023, lang: 'te', expect: [{ title: 'Old Campus', year: 2007, lang: 'te' }, { title: 'Nowhere', year: 2001, lang: 'te' }] },
    ],
  });
  const [row] = result.rows;
  assert.equal(row.identity.id, 1);
  assert.equal(row.adapterCalls, 3, 'detail + two discovers, the adapter bound');
  const [kin, lost] = row.expected;
  assert.deepEqual([kin.inBefore, kin.inAfter], [false, true]);
  assert.equal(lost.diagnosis, 'recall');
  assert.ok(result.stats.requests > 3);
  const md = report(result);
  assert.match(md, /expected hits in top 9 \| 0\/2 \| 1\/2/);
  assert.match(md, /\*\*recall\*\* miss/);
  void LOST;
});

// ===== B401 evaluator guards (offline, synthetic) =====
const withOverrides = (over) => (url) => {
  const u = new URL(url);
  const key = u.pathname.replace('/3', '') + (u.searchParams.get('page') === '2' ? '?page=2' : '');
  return key in over ? Promise.resolve({ ok: true, status: 200, json: async () => over[key] }) : fakeFetch(url);
};
const run = (set, over = {}) => runEval({ tmdb: tmdbClient({ token: 'x', fetchImpl: withOverrides(over) }), set });
const CAMPUS = { title: 'Campus', year: 2023, lang: 'te' };

test('B401: a wrong-language or ambiguous identity is refused, not evaluated', async () => {
  for (const results of [[film(1, 'Campus', 2023, 'ta', [35])], [SRC, { ...SRC, id: 4 }]]) {
    const { rows } = await run([CAMPUS], { '/search/movie': { results } });
    assert.match(String(rows[0].error), /not found|ambiguous/);
  }
});

test('B401: a named match must share the original language', async () => {
  const impostor = { ...KIN, id: 5, original_language: 'en' };
  const { rows } = await run([{ ...CAMPUS, expect: [{ title: 'Old Campus', year: 2007, lang: 'te' }] }], { '/discover/movie': { results: [impostor] } });
  assert.equal(rows[0].expected[0].inAfter, false);
});

test('B401: page 2 only is a recall miss, not production-pool ranking', async () => {
  const { rows } = await run([{ ...CAMPUS, expect: [{ title: 'Nowhere', year: 2001, lang: 'te' }] }], { '/movie/1/recommendations?page=2': { results: [LOST] } });
  assert.equal(rows[0].expected[0].diagnosis, 'recall');
  assert.equal(rows[0].expected[0].page2, true);
});

test('B401: an incomplete run is flagged and cannot read as a pass', async () => {
  const result = await run([CAMPUS, { title: 'Ghost', year: 1999, lang: 'te' }]);
  assert.equal(result.complete, false);
  assert.match(report(result), /INCOMPLETE RUN/);
});

test('B401: the report states measured pass-bar quantities', async () => {
  const md = report(await run([CAMPUS]));
  assert.match(md, /top-9 kept, English titles/);
  assert.match(md, /3\.00 avg, 3 max/);
  assert.match(md, /same-lang \d+% → \d+%/);
});

// Adversarial evaluator checks, all synthetic.
const DETAIL = { id: 1, original_language: 'te', genres: [{ id: 35 }, { id: 18 }], keywords: { keywords: [{ id: 7, name: 'college' }] }, similar: { results: [] } };

test('B401: a detail whose id or language differs from the resolved source is refused', async () => {
  for (const wrong of [{ id: 99 }, { original_language: 'en' }]) {
    const result = await run([CAMPUS], { '/movie/1': { ...DETAIL, recommendations: { results: NOISE }, ...wrong } });
    assert.match(String(result.rows[0].error), /detail mismatch/);
    assert.equal(result.complete, false);
  }
});

test('B401: an expected label is its exact provider id, not a same-name film', async () => {
  const twin = { ...KIN, id: 6 };
  const { rows } = await run([{ ...CAMPUS, expect: [{ title: 'Old Campus', year: 2007, lang: 'te' }] }], { '/discover/movie': { results: [twin] } });
  assert.equal(rows[0].expected[0].id, KIN.id);
  assert.equal(rows[0].expected[0].inAfter, false);
});

test('B401: an unresolved expected label makes the run incomplete', async () => {
  const result = await run([{ ...CAMPUS, expect: [{ title: 'Phantom', year: 1990, lang: 'te' }] }]);
  assert.equal(result.rows[0].expected[0].diagnosis, 'unresolved');
  assert.equal(result.complete, false);
  assert.match(report(result), /INCOMPLETE RUN/);
});

test('B401: baseline and candidates share one filter: no source, no adult, no duplicates', async () => {
  const recs = [SRC, { ...NOISE[1], adult: true }, ...Array(9).fill(NOISE[0])];
  const { rows } = await run([CAMPUS], { '/movie/1': { ...DETAIL, recommendations: { results: recs } } });
  assert.equal(rows[0].before.n, 1);
  assert.equal(rows[0].stability, 1);
});

test('B401: adapter requests are the measured delta, retries included', async () => {
  let throttled = false;
  const flaky = (url) => {
    if (!throttled && new URL(url).pathname.endsWith('/discover/movie')) {
      throttled = true;
      return Promise.resolve({ ok: false, status: 429, json: async () => ({}) });
    }
    return fakeFetch(url);
  };
  const { rows } = await runEval({ tmdb: tmdbClient({ token: 'x', fetchImpl: flaky }), set: [CAMPUS] });
  assert.equal(rows[0].adapterCalls, 4);
});

test('B401: an id any leg marks adult is out of the baseline too', async () => {
  const { rows } = await run([CAMPUS], { '/movie/1': { ...DETAIL, recommendations: { results: NOISE }, similar: { results: [{ ...NOISE[0], adult: true }] } } });
  assert.ok(!rows[0].before.titles.some((t) => t.startsWith('Noise 0 (')));
});

test('B401: a source detail contradicting the resolved title or year is refused', async () => {
  const base = { ...DETAIL, recommendations: { results: NOISE } };
  for (const [extra, refused] of [[{ title: 'Other Film' }, true], [{ title: 'Campus', release_date: '1999-01-01' }, true], [{ title: 'Campus', release_date: '2023-06-01' }, false]]) {
    const { rows } = await run([CAMPUS], { '/movie/1': { ...base, ...extra } });
    assert.equal(/detail mismatch/.test(String(rows[0].error)), refused, JSON.stringify(extra));
  }
});

test('B401: a row of another kind, or without a title, never counts as the expected film', async () => {
  for (const bad of [{ ...KIN, media_type: 'tv' }, { ...KIN, media_type: 'person' }, { ...KIN, title: '' }, { ...KIN, title: undefined }]) {
    const { rows } = await run([{ ...CAMPUS, expect: [{ title: 'Old Campus', year: 2007, lang: 'te' }] }], { '/discover/movie': { results: [bad] } });
    assert.equal(rows[0].expected[0].inAfter, false, JSON.stringify(bad));
    assert.notEqual(rows[0].expected[0].diagnosis, 'ranking');
  }
});

test('B401: the baseline keeps only rows storage keeps', async () => {
  const recs = [{ ...NOISE[0], title: '' }, { ...NOISE[1], media_type: 'tv' }, NOISE[2]];
  const { rows } = await run([CAMPUS], { '/movie/1': { ...DETAIL, recommendations: { results: recs } } });
  assert.deepEqual(rows[0].before.titles, ['Noise 2 (2010, en)']);
});

test('B401: a same-id row contradicting the label is conflicting evidence, not a hit', async () => {
  const label = { title: 'Old Campus', year: 2007, lang: 'te' };
  for (const wrong of [{ title: 'Other Movie', original_title: 'Other Movie' }, { release_date: '1997-01-01' }, { original_language: 'en' }]) {
    const result = await run([{ ...CAMPUS, expect: [label] }], { '/discover/movie': { results: [{ ...KIN, ...wrong }] } });
    const [e] = result.rows[0].expected;
    assert.equal(e.inAfter, false, JSON.stringify(wrong));
    assert.equal(e.diagnosis, 'conflict', JSON.stringify(wrong));
    assert.equal(result.complete, false, JSON.stringify(wrong));
  }
});

test('B401: a nameless same-kind adult flag removes that id from ranking and diagnosis', async () => {
  const result = await run([{ ...CAMPUS, expect: [{ title: 'Old Campus', year: 2007, lang: 'te' }] }],
    { '/movie/1': { ...DETAIL, recommendations: { results: NOISE }, similar: { results: [{ id: KIN.id, adult: true }] } } });
  const [e] = result.rows[0].expected;
  assert.equal(e.inAfter, false);
  assert.notEqual(e.diagnosis, 'ranking');
});

// ===== B403Q: a stricter 25-film evaluator (offline, synthetic) =====

test('B403Q: every one of the 25 films carries a label, and the campus pair is held to six', () => {
  assert.equal(EVAL_SET.length, 25);
  for (const film of EVAL_SET) assert.ok(film.expect?.length >= 1, `${film.title} has no label`);
  const mad = EVAL_SET.find((f) => f.title === 'MAD' && f.year === 2023);
  const days = EVAL_SET.find((f) => f.title === 'Happy Days' && f.year === 2007);
  assert.deepEqual(mad.expect.map((e) => [e.title, e.within]), [['Happy Days', 6]]);
  assert.deepEqual(days.expect.map((e) => [e.title, e.within]), [['MAD', 6]]);
  const fury = EVAL_SET.find((f) => f.title === 'Mad Max: Fury Road');
  assert.ok(fury.avoid.some((a) => a.title === 'MAD' && a.lang === 'te'), 'the name collision is guarded');
  assert.ok(EVAL_SET.some((f) => f.expect.some((e) => e.lang !== f.lang)), 'at least one cross-language label');
});

const row = (lang, over = {}) => ({
  film: { title: 'X', year: 2000, lang },
  adapterCalls: 3,
  stability: 9,
  crossLanguage: 2,
  expected: [{ want: { title: 'Y' }, inBefore: false, inAfter: true, rank: 3 }],
  avoided: [],
  ...over,
});
const topic = (over = {}) => ({ id: 3616, words: ['college'], name: 'college', pass: true, ...over });
const passing = () => ({ complete: true, rows: [row('en'), row('te')], topics: [topic()] });

test('B403Q: gates pass only when every bar is met', () => {
  assert.equal(gates(passing()).pass, true);
  const fails = (result) => Object.entries(gates(result).checks).filter(([, c]) => !c.pass).map(([k]) => k);
  assert.deepEqual(fails({ ...passing(), complete: false }), ['complete']);
  assert.deepEqual(
    fails({ ...passing(), rows: [row('en'), row('te', { expected: [{ want: { title: 'Y', within: 6 }, inBefore: false, inAfter: true, rank: 7 }] })] }),
    ['within'],
  );
  assert.deepEqual(
    fails({ ...passing(), rows: [row('en'), row('te', { expected: [{ want: { title: 'Y' }, inBefore: true, inAfter: false, rank: null }] })] }),
    // One label lost in Telugu, one found in English: hits tie, so only the regression gate fails.
    ['noNamedRegression'],
  );
  assert.deepEqual(fails({ ...passing(), rows: [row('en'), row('te', { avoided: [{ title: 'MAD' }] })] }), ['noNamedRegression']);
  assert.deepEqual(fails({ ...passing(), rows: [row('en', { stability: 5 }), row('te')] }), ['englishStability']);
  assert.deepEqual(fails({ ...passing(), rows: [row('en'), row('te', { adapterCalls: 4 })] }), ['coldRequests']);
  assert.deepEqual(fails({ ...passing(), rows: [row('en'), row('te', { crossLanguage: 0 })] }), ['crossLanguage']);
  assert.deepEqual(fails({ ...passing(), topics: [topic({ name: 'campus', pass: false })] }), ['topicVocabulary']);
  assert.deepEqual(fails({ ...passing(), topics: undefined }), ['topicVocabulary'], 'not checked is not passed');
});

test('B403Q: every synopsis topic id is checked against TMDB\'s own keyword name', async () => {
  const asked = [];
  const tmdb = tmdbClient({
    token: 'x',
    fetchImpl: (url) => {
      asked.push(new URL(url).pathname);
      return fakeFetch(url);
    },
  });
  const topics = await checkTopics(tmdb);
  assert.deepEqual(topics.map((t) => [t.id, t.name, t.pass]), [[3616, 'college', true], [6054, 'friendship', true], [14534, 'relationship', true]]);
  assert.equal(asked.length, 3, 'one request per id');
  const wrong = await checkTopics(tmdbClient({ token: 'x', fetchImpl: (url) => Promise.resolve({ ok: true, status: 200, json: async () => ({ name: 'campus life' }) }) }));
  assert.ok(wrong.every((t) => !t.pass));
});

test('B403Q: the eval asks TMDB exactly what the adapter plans, and gives each hit its rank', async () => {
  const seen = [];
  const fetchImpl = (url) => {
    const u = new URL(url);
    if (u.pathname.endsWith('/discover/movie')) seen.push(Object.fromEntries(u.searchParams));
    return fakeFetch(url);
  };
  const result = await runEval({
    tmdb: tmdbClient({ token: 'x', fetchImpl }),
    set: [{ ...CAMPUS, expect: [{ title: 'Old Campus', year: 2007, lang: 'te', within: 6 }] }],
  });
  // One thematic keyword: both discovers inside Telugu (the adapter's `discoveryPlan`).
  assert.equal(seen.length, 2);
  assert.ok(seen.every((p) => p.with_original_language === 'te'));
  assert.equal(result.rows[0].expected[0].rank, 1);
  assert.match(report(result), /\| within \| PASS/);
});

test('B403Q: a recall miss says what generic retrieval would have needed', async () => {
  const { rows } = await run([{ ...CAMPUS, expect: [{ title: 'Nowhere', year: 2001, lang: 'te' }] }], {
    '/movie/3': { id: 3, original_language: 'te', vote_count: 12, genres: [{ id: 18 }], keywords: { keywords: [{ id: 7, name: 'college' }] } },
  });
  const miss = rows[0].expected[0];
  assert.equal(miss.diagnosis, 'recall');
  assert.deepEqual(miss.retrieval, { sharedKeywords: [7], sharedGenres: [18], sameLanguage: true, voteCount: 12 });
});
