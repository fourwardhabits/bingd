/**
 * The #398 eval harness, offline: a fake TMDB that answers every route the harness
 * uses, with **synthetic** data. It proves the harness runs end to end, counts
 * requests, and classifies an expected title's absence correctly as a recall or a
 * ranking miss. It says nothing about real quality; the live run does.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { report, runEval, tmdbClient } from './similar-eval.mjs';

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

function fakeFetch(url) {
  const u = new URL(url);
  const p = u.pathname.replace('/3', '');
  const body = (() => {
    if (p === '/search/movie') return { results: u.searchParams.get('query') === 'Campus' ? [SRC] : [KIN] };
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
    if (p === '/discover/movie') {
      if (u.searchParams.get('with_original_language') === 'te' && u.searchParams.get('with_keywords')) return { results: [KIN] };
      if (u.searchParams.get('with_genres')) return { results: [] };
      return { results: [NOISE[0]] };
    }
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
      { title: 'Campus', year: 2023, lang: 'te', expect: [{ title: 'Old Campus', year: 2007 }, { title: 'Nowhere', year: 2001 }] },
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
