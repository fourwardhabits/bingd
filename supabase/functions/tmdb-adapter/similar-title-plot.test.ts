/**
 * The blend with sparse keywords: setting and plot from what the lists already carry (B403Q).
 *
 * **Every id, overview and list is synthetic** (9_xxx_xxx), shaped after the reported case
 * (a regional campus comedy with one or two TMDB keywords whose kin film sits deep in its
 * own language's catalogue), never captured from TMDB. Whether the rules pick good films is
 * `scripts/rec-eval/similar-eval.mjs`'s question, against the live provider.
 */
import { assert, assertEquals } from '@std/assert';

import { BLEND, blendSimilar, fillTitleBlend, type BlendEntry, type BlendProvider } from './similar-title.ts';

const COMEDY = 35;
const DRAMA = 18;
const ROMANCE = 10749;

const film = (id: number, genre_ids: number[], original_language: string, overview: string): BlendEntry => ({
  id,
  title: `Synthetic ${id}`,
  genre_ids,
  original_language,
  overview,
});

const CAMPUS_SOURCE =
  'Three engineering students spend four years on campus, ragging juniors, failing exams and falling in love before the college farewell.';
const CAMPUS_KIN = film(
  9_200_001,
  [COMEDY, DRAMA, ROMANCE],
  'te',
  'Eight friends join an engineering college and share four years of campus life, love and exams.',
);

const VILLAGE = [
  'A village chief settles a land feud between two families.',
  'A con man poses as a priest to cheat a temple town.',
  'A family drama about a wedding that keeps getting postponed.',
  'A politician and a gangster swap places during an election.',
  'A taxi driver gets caught up with a smuggling gang.',
];
/** Popular same-language comedies with nothing in common with a campus. */
const popularHere = Array.from({ length: 19 }, (_, i) =>
  film(9_300_000 + i, [COMEDY], 'te', VILLAGE[i % VILLAGE.length]),
);
/** English co-occurrence noise. */
const noise = Array.from({ length: 20 }, (_, i) =>
  film(9_100_000 + i, [COMEDY, ROMANCE], 'en', 'A New York holiday romance between a baker and a lawyer.'),
);

function provider(keywords: { id: number; name: string }[]) {
  const calls: Record<string, string>[] = [];
  const p: BlendProvider<BlendEntry> = {
    kind: 'movie',
    titleSignals: () =>
      Promise.resolve({
        id: 9_000_001,
        original_language: 'te',
        overview: CAMPUS_SOURCE,
        genres: [{ id: COMEDY }, { id: DRAMA }],
        keywords: { keywords },
        recommendations: { results: noise },
        similar: { results: noise.slice(5, 15) },
      }),
    discover: (filters) => {
      calls.push(filters);
      // The language's own catalogue by votes: the kin film is past the popular comedies.
      if (filters.with_original_language === 'te' && filters.with_genres) {
        return Promise.resolve({ results: [...popularHere, CAMPUS_KIN] });
      }
      if (filters.with_original_language === 'te') return Promise.resolve({ results: popularHere.slice(0, 6) });
      return Promise.resolve({ results: noise.slice(0, 10) });
    },
  };
  return { p, calls };
}

const foreignCampus = [
  film(9_400_001, [COMEDY], 'en', 'A slacker fakes a college acceptance and builds his own campus.'),
  film(9_400_002, [COMEDY, DRAMA], 'hi', 'Two engineering students question a rigid college system.'),
  film(9_400_003, [COMEDY], 'en', 'A fraternity plans one last party before graduation.'),
  film(9_400_004, [DRAMA], 'ko', 'A transfer student finds rivals at an elite academy.'),
];

const top = (entries: { id: number }[], n: number) => entries.slice(0, n).map((e) => e.id);

// TMDB's own college keyword (3616): the synopsis names the same topic, so the keyword leg
// carries it once, not twice (`synopsisTopics`).
Deno.test('one keyword: both discover requests stay inside the language and the campus kin leads', async () => {
  const { p, calls } = provider([{ id: 3616, name: 'college' }]);
  const { entries } = await fillTitleBlend(9_000_001, p);
  assertEquals(calls.length, 2);
  assert(calls.every((c) => c.with_original_language === 'te'), JSON.stringify(calls));
  assert(top(entries, 6).includes(CAMPUS_KIN.id), `kin at ${entries.findIndex((e) => e.id === CAMPUS_KIN.id) + 1}`);
});

Deno.test('no keywords at all: the kin is still found and leads, in at most three attempts', async () => {
  const { p, calls } = provider([]);
  const { entries } = await fillTitleBlend(9_000_001, p);
  assert(calls.length <= 2);
  assert(top(entries, 6).includes(CAMPUS_KIN.id), `kin at ${entries.findIndex((e) => e.id === CAMPUS_KIN.id) + 1}`);
});

Deno.test('the reciprocal direction: a well-keyworded campus film ranks the sparse one in its six', () => {
  const sparse = film(9_000_001, [COMEDY], 'te', CAMPUS_SOURCE);
  const out = blendSimilar(
    {
      id: CAMPUS_KIN.id,
      genreIds: CAMPUS_KIN.genre_ids!,
      originalLanguage: 'te',
      overview: CAMPUS_KIN.overview as string,
      keywordCount: 5,
    },
    {
      recommendations: noise,
      similar: noise.slice(5, 15),
      // Worldwide, the keywords find campus films in other languages: real kin, ranked on merit.
      keywordGlobal: foreignCampus,
      keywordLanguage: [...popularHere.slice(0, 6), sparse],
      genreLanguage: [],
    },
  );
  assert(top(out, 6).includes(sparse.id), `sparse at ${out.findIndex((e) => e.id === sparse.id) + 1}`);
});

Deno.test('common words are not a setting: a shared "life" and "love" lifts nobody over the provider', () => {
  const recs = Array.from({ length: 9 }, (_, i) => film(9_600_100 + i, [DRAMA], 'en', `Case ${i}: a detective hunts a killer.`));
  const vague = film(9_600_900, [DRAMA], 'en', 'A story about life and love.');
  const out = blendSimilar(
    { id: 9_600_000, genreIds: [DRAMA], originalLanguage: 'en', overview: 'A story of life, love and a detective.' },
    { recommendations: recs, similar: [], keywordGlobal: [], keywordLanguage: [], genreLanguage: [vague] },
  );
  for (const r of recs.slice(0, 6)) assert(top(out, 6).includes(r.id), `${r.id} pushed out`);
});

Deno.test('the plot weight is bounded by the theme and genre weights', () => {
  assert(BLEND.plot > 0 && BLEND.plot <= BLEND.genre + BLEND.theme);
});

Deno.test('the blend names no film: no title or pair of the evaluation set is in its code', async () => {
  const code = (await Deno.readTextFile(new URL('./similar-title.ts', import.meta.url))).toLowerCase();
  for (const name of ['happy days', "'mad'", '"mad"', 'marty supreme', 'kotha bangaru', 'chhichhore', '3 idiots']) {
    assert(!code.includes(name), `similar-title.ts mentions ${name}`);
  }
});
