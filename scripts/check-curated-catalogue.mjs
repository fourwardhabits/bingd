// Run from a release checkout with Node 24. Run the emitted read-only SQL against each lane.
// Zero rows means every curated title has both a local record and artwork.
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { strict as assert } from 'node:assert';
const source = (name) =>
  stripTypeScriptTypes(
    readFileSync(new URL('../src/features/search/' + name + '.ts', import.meta.url), 'utf8'),
  );
const moduleUrl = (text) =>
  'data:text/javascript;base64,' + Buffer.from(text).toString('base64');
const additions = moduleUrl(source('additions'));
const { editorial } = await import(
  moduleUrl(source('editorial').replace("'./additions'", "'" + additions + "'"))
);
const seen = new Set();
const rows = editorial
  .filter((c) => c.rule.kind === 'curated')
  .map(({ id, rule }) => {
    assert.match(id, /^[a-z0-9-]+$/);
    assert(!seen.has(id), id);
    seen.add(id);
    const refs = rule.titles.map(({ kind, tmdbId }) => {
      assert(['movie', 'series'].includes(kind) && Number.isSafeInteger(tmdbId) && tmdbId > 0);
      return kind === 'movie' ? tmdbId : -tmdbId;
    });
    assert(new Set(refs).size === refs.length && refs.length >= 15, id);
    return "('" + id + "',array[" + refs.join(',') + '])';
  });
assert(rows.length > 0);
console.log(`-- Checked ${rows.length} editorial categories. Only incomplete categories are returned.
with shelves(slug,ids) as (values
${rows.join(',\n')}
), requested as (select slug,unnest(ids) k from shelves)
select slug, count(nullif(poster_path,'')) as available, count(*) as expected,
       array_agg(k) filter (where nullif(poster_path,'') is null) as missing_movie_or_negative_series_id
from requested r left join public.media_items m
on m.tmdb_id=abs(r.k) and m.kind=case when k>0 then 'movie'::public.media_kind else 'series'::public.media_kind end
group by slug having count(nullif(poster_path,'')) <> count(*) order by available,slug;`);
