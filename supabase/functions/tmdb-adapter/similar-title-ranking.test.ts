/**
 * Ranking after recall works (B403Q, live S2 on 7c95e02, and the 25-film run after it).
 *
 * **Reported live, not captured here:**
 * - MAD → Happy Days led, but foreign films with plot 0, no theme, no shared language and
 *   genre 1 sat at 2, 5 and 6.
 * - Happy Days → MAD found MAD (catalogue rank 1) but ranked it 10th: rrf 0.8, genre 1/3,
 *   same language, no theme, the best plot in the pool (0.3078, "engineering" and "college").
 *   A tagged film with no plot overlap at all was 3rd.
 * - English films kept only 3.7 of TMDB's first nine on average (bar 6), and four
 *   non-English films lost every other-language title from their first nine.
 *
 * **Everything below is synthetic** (9_xxx_xxx ids, overviews, ranks), shaped after those
 * vectors. MAD's overview is the founder's quote of TMDB's. No rule names a film, a pair or
 * a language.
 */
import { assert, assertEquals } from '@std/assert';

import { BLEND, blendSimilar, type BlendEntry, type BlendLists } from './similar-title.ts';

const ACTION = 28;
const COMEDY = 35;
const CRIME = 80;
const DRAMA = 18;
const ROMANCE = 10749;
const SCIFI = 878;

const film = (id: number, genre_ids: number[], original_language: string, overview: string): BlendEntry => ({
  id,
  title: `Synthetic ${id}`,
  genre_ids,
  original_language,
  overview,
});
const none: BlendLists = { recommendations: [], similar: [], keywordGlobal: [], keywordLanguage: [], genreLanguage: [] };
const rank = (out: { id: number }[], id: number) => out.findIndex((row) => row.id === id) + 1;
const top = (out: { id: number }[], n = 9) => out.slice(0, n).map((row) => row.id);

const MAD_OVERVIEW =
  'Set in an engineering college and revolves around the antics of the students there, primarily the boys, who get a kick out of torturing the hostel warden.';

// --- 1. A sparse source: foreign films supported by nothing but genre and TMDB's rank ---

Deno.test('sparse source: same-language films sharing topic and plot rank above foreign genre-only films', () => {
  const foreign = [0, 1, 2, 3].map((i) =>
    film(9_100_000 + i, [COMEDY, ROMANCE, DRAMA], 'en', 'A Brooklyn greaser gang drifts through one long summer.'),
  );
  const kin = [
    film(9_200_001, [DRAMA, ROMANCE], 'te', 'Friends from an engineering college reunite for a wedding.'),
    film(9_200_002, [COMEDY, ACTION], 'te', 'A prank war breaks out in a college hostel.'),
    film(9_200_003, [COMEDY], 'te', 'Final-year students stage a protest against the warden.'),
  ];
  const out = blendSimilar(
    { id: 1, genreIds: [COMEDY, ROMANCE, DRAMA], originalLanguage: 'te', overview: MAD_OVERVIEW, keywordCount: 1 },
    { ...none, recommendations: foreign, keywordLanguage: kin },
  );
  const worstKin = Math.max(...kin.map((k) => rank(out, k.id)));
  const bestForeign = Math.min(...foreign.map((f) => rank(out, f.id)));
  assert(worstKin < bestForeign, `kin down to ${worstKin}, a genre-only foreign film at ${bestForeign}`);
});

Deno.test('a rich source keeps foreign films its keywords found: the rule is for sparse sources only', () => {
  const foreign = film(9_100_100, [COMEDY, DRAMA], 'en', 'A Brooklyn greaser gang drifts through one long summer.');
  const out = blendSimilar(
    { id: 1, genreIds: [COMEDY, DRAMA], originalLanguage: 'te', overview: MAD_OVERVIEW, keywordCount: 4 },
    { ...none, recommendations: [foreign] },
  );
  assert(!out[0].why.unrelated);
});

Deno.test('a sparse English source loses nothing to the rule: its own-language films share the language', () => {
  const own = film(9_100_200, [COMEDY], 'en', 'A Brooklyn greaser gang drifts through one long summer.');
  const out = blendSimilar(
    { id: 1, genreIds: [COMEDY], originalLanguage: 'en', overview: 'Two misfits survive the last week of high school.', keywordCount: 1 },
    { ...none, recommendations: [own] },
  );
  assert(!out[0].why.unrelated);
});

// --- 2. A crowded tagged pool against an untagged film with a real multiword plot overlap ---

// Synthetic, sized so the two shared words are about a third of its distinctive weight, as
// live (plot 0.3078).
const KIN_SOURCE =
  'Eight friends join an engineering college and spend four years of ragging, rivalry, romance and heartbreak on campus.';

Deno.test('an untagged film sharing distinctive synopsis words competes with the tagged pool: in six', () => {
  const tagged = (i: number, lang: string) =>
    film(9_300_000 + i, i % 2 ? [DRAMA, CRIME] : [DRAMA, COMEDY], lang, `A drifter ${['returns', 'escapes', 'gambles', 'hides'][i % 4]} after a heist goes wrong.`);
  const keywordGlobal = Array.from({ length: 8 }, (_, i) => tagged(i, 'en'));
  const keywordLanguage = Array.from({ length: 10 }, (_, i) => tagged(20 + i, 'te'));
  const untagged = film(9_400_001, [COMEDY, ROMANCE, DRAMA], 'te', MAD_OVERVIEW);
  const out = blendSimilar(
    { id: 2, genreIds: [DRAMA], originalLanguage: 'te', overview: KIN_SOURCE, keywordCount: 3 },
    { ...none, keywordGlobal, keywordLanguage, catalogue: [untagged] },
  );
  const at = rank(out, untagged.id);
  assert(at >= 1 && at <= 6, `untagged kin at ${at}: ${JSON.stringify(out.find((row) => row.id === untagged.id)?.why)}`);
});

Deno.test('one shared word, however rare, is not a shared theme', () => {
  const one = film(9_400_002, [COMEDY], 'te', 'An engineering prodigy builds a robot.');
  const out = blendSimilar(
    { id: 2, genreIds: [DRAMA], originalLanguage: 'te', overview: KIN_SOURCE, keywordCount: 3 },
    { ...none, catalogue: [one] },
  );
  assertEquals(out[0].why.theme, false);
});

// --- 3. A healthy original-language baseline is blended into, not replaced ---

const ENGLISH_SOURCE = 'A thief who steals secrets through dreams takes one last job to plant an idea.';
const baselineFor = (lang: string, n = 20) =>
  Array.from({ length: n }, (_, i) => film(9_500_000 + i, [ACTION], lang, `A detective works case number ${i}.`));
/** Themed films that outscore the baseline on every signal. */
const themed = Array.from({ length: 12 }, (_, i) =>
  film(9_600_000 + i, [ACTION, SCIFI], 'en', 'A thief enters dreams to steal secrets and plant an idea.'),
);

Deno.test('a healthy original-language baseline keeps six of its first nine; the blend still adds the rest', () => {
  const recommendations = baselineFor('en');
  const out = blendSimilar(
    { id: 3, genreIds: [ACTION, SCIFI], originalLanguage: 'en', overview: ENGLISH_SOURCE, keywordCount: 5 },
    { ...none, recommendations, keywordGlobal: themed },
  );
  const first = new Set(recommendations.slice(0, 9).map((r) => r.id));
  const kept = top(out).filter((id) => first.has(id)).length;
  assert(kept >= 6, `kept ${kept} of the first nine`);
  assert(top(out).some((id) => !first.has(id)), 'the blend still adds something');
  assertEquals(out[0].id, themed[0].id, 'its best new film still leads');
  assertEquals(out.length, BLEND.size);
});

Deno.test('a baseline in other languages than the source is not protected', () => {
  const recommendations = baselineFor('en');
  const kin = Array.from({ length: 12 }, (_, i) =>
    film(9_700_000 + i, [COMEDY, DRAMA], 'te', 'Students of an engineering college torment the hostel warden.'),
  );
  const out = blendSimilar(
    { id: 4, genreIds: [COMEDY, DRAMA], originalLanguage: 'te', overview: MAD_OVERVIEW, keywordCount: 1 },
    { ...none, recommendations, keywordLanguage: kin },
  );
  const first = new Set(recommendations.slice(0, 9).map((r) => r.id));
  assertEquals(top(out).filter((id) => first.has(id)).length, 0);
});

// --- 4. A relevant other-language title from TMDB's first nine survives ---

Deno.test('a relevant other-language title from the first nine stays in the first nine when the blend has none', () => {
  const unrelatedForeign = film(9_800_000, [SCIFI], 'en', 'An astronaut repairs a satellite.');
  const relevantForeign = film(9_800_001, [COMEDY, DRAMA], 'en', 'Roommates at an engineering college fight their dean.');
  const recommendations = [unrelatedForeign, relevantForeign, ...baselineFor('ja', 7).map((r) => ({ ...r, genre_ids: [COMEDY] }))];
  const sameLanguage = Array.from({ length: 12 }, (_, i) =>
    film(9_900_000 + i, [COMEDY, DRAMA], 'hi', 'Three engineering students question a rigid college system.'),
  );
  const out = blendSimilar(
    { id: 5, genreIds: [COMEDY, DRAMA], originalLanguage: 'hi', overview: 'Two friends search for a lost college classmate.', keywordCount: 4 },
    { ...none, recommendations, keywordLanguage: sameLanguage },
  );
  assert(top(out).includes(relevantForeign.id), `first nine: ${top(out)}`);
  assert(!top(out).includes(unrelatedForeign.id), 'an unrelated one is not brought back');
});

Deno.test('a first nine already holding another language is left alone', () => {
  const foreign = film(9_800_100, [COMEDY, DRAMA], 'ko', 'Two engineering students question a rigid college system.');
  const out = blendSimilar(
    { id: 6, genreIds: [COMEDY, DRAMA], originalLanguage: 'hi', overview: 'Three engineering students question a rigid college system.', keywordCount: 4 },
    { ...none, keywordGlobal: [foreign], recommendations: [film(9_800_101, [COMEDY], 'en', 'A chef opens a diner.')] },
  );
  assertEquals(out[0].id, foreign.id);
});

// --- 5. A sparse source keeps an other-language option too (live S3 on 21cd564) ---

Deno.test('a sparse source keeps its best other-language title from the first nine, in the ninth place', () => {
  // Live: MAD, Kotha Bangaru Lokam and Kumbalangi Nights went to 9/9 in their own language.
  const foreign = [
    film(9_810_000, [COMEDY], 'en', 'A Brooklyn greaser gang drifts through one long summer.'),
    film(9_810_001, [COMEDY, ROMANCE, DRAMA], 'en', 'A Baltimore actor stumbles through a holiday.'),
  ];
  const kin = Array.from({ length: 12 }, (_, i) =>
    film(9_820_000 + i, [COMEDY, DRAMA], 'te', 'Students of an engineering college torment the hostel warden.'),
  );
  const source = { id: 7, genreIds: [COMEDY, ROMANCE, DRAMA], originalLanguage: 'te', overview: MAD_OVERVIEW, keywordCount: 1 };
  const without = blendSimilar(source, { ...none, keywordLanguage: kin });
  const out = blendSimilar(source, { ...none, recommendations: foreign, keywordLanguage: kin });
  assertEquals(top(out, 6), top(without, 6), 'the first six are the blend\'s own');
  assertEquals(out[8].id, foreign[1].id, 'the more relevant one, ninth');
  assertEquals(out[8].why.held, 'otherLanguage');
  assertEquals(top(out).filter((id) => foreign.some((f) => f.id === id)).length, 1);
});
