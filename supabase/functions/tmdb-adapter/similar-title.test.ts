/**
 * Property tests for the title-page Similar blend (#398).
 *
 * **Every id and list here is synthetic** (9_xxx_xxx), shaped after cases seen in
 * Production, never captured from TMDB. They pin the rules: what the weights must and
 * must not let happen. Whether the rules pick good films is `scripts/similar-eval.mjs`'s
 * question, which runs against the live provider.
 */
import { assert, assertEquals } from '@std/assert';

import { BLEND, blendSimilar, thematicKeywords, type BlendEntry, type BlendLists } from './similar-title.ts';

const COMEDY = 35;
const DRAMA = 18;
const ROMANCE = 10749;
const CRIME = 80;
const THRILLER = 53;
const ACTION = 28;

const empty: BlendLists = {
  recommendations: [],
  similar: [],
  keywordGlobal: [],
  keywordLanguage: [],
  genreLanguage: [],
};

const e = (id: number, genre_ids: number[], original_language: string): BlendEntry => ({
  id,
  genre_ids,
  original_language,
});

const ids = (rows: { id: number }[]) => rows.map((row) => row.id);
const rankOf = (rows: { id: number }[], id: number) => ids(rows).indexOf(id);

// A regional campus comedy whose co-occurrence list is foreign noise: the #398 shape.
const source = { id: 9_000_001, genreIds: [COMEDY, DRAMA], originalLanguage: 'te' };
const noise = Array.from({ length: 12 }, (_, i) => e(9_100_000 + i, [COMEDY, ROMANCE], 'en'));
const kin = e(9_200_001, [DRAMA], 'te'); // same themes, same language
const crossKin = e(9_200_002, [COMEDY, DRAMA], 'hi'); // same themes, another language
const sameLangOnly = Array.from({ length: 6 }, (_, i) => e(9_300_000 + i, [COMEDY, DRAMA], 'te'));

Deno.test('#398 shape: a thematic film recalled by keyword outranks co-occurrence noise', () => {
  const out = blendSimilar(source, {
    ...empty,
    recommendations: noise,
    similar: noise.slice(4),
    keywordGlobal: [crossKin, noise[0]],
    keywordLanguage: [kin, crossKin],
  });
  assert(rankOf(out, kin.id) >= 0 && rankOf(out, kin.id) < 9, 'the kin film is in the nine');
  assert(rankOf(out, crossKin.id) >= 0 && rankOf(out, crossKin.id) < 9, 'cross-language kin too');
  assert(rankOf(out, kin.id) < rankOf(out, noise[1].id), 'kin beats the second noise entry');
});

Deno.test('the reciprocal direction behaves the same (rules are symmetric, no pair is named)', () => {
  const back = { id: kin.id, genreIds: [DRAMA], originalLanguage: 'te' };
  const out = blendSimilar(back, {
    ...empty,
    recommendations: noise,
    keywordLanguage: [e(source.id, source.genreIds, 'te')],
  });
  assert(rankOf(out, source.id) < 3);
});

Deno.test('shared language alone never beats a shared theme', () => {
  // The best a same-language, theme-less candidate can do: first in the fallback leg,
  // full genre overlap. Against a cross-language theme match well down its leg.
  const out = blendSimilar(source, {
    ...empty,
    genreLanguage: sameLangOnly,
    keywordGlobal: [noise[0], noise[1], noise[2], e(9_400_001, [COMEDY], 'ko')],
  });
  assert(rankOf(out, 9_400_001) < rankOf(out, sameLangOnly[0].id));
});

Deno.test('not "same language first": a mixed pool keeps cross-language theme matches on top', () => {
  const cross = [e(9_500_001, [COMEDY, DRAMA], 'hi'), e(9_500_002, [COMEDY, DRAMA], 'ml'), e(9_500_003, [DRAMA], 'en')];
  const out = blendSimilar(source, { ...empty, genreLanguage: sameLangOnly, keywordGlobal: cross });
  const topThree = out.slice(0, 3).map((row) => row.id);
  assertEquals(new Set(topThree), new Set(cross.map((c) => c.id)));
});

Deno.test('a mainstream title with good provider lists keeps the provider top in place', () => {
  const heist = { id: 9_600_000, genreIds: [CRIME, THRILLER], originalLanguage: 'en' };
  const recs = Array.from({ length: 20 }, (_, i) => e(9_600_100 + i, [CRIME, THRILLER], 'en'));
  const out = blendSimilar(heist, {
    ...empty,
    recommendations: recs,
    similar: recs.slice(0, 10),
    keywordGlobal: [recs[0], recs[2], e(9_600_900, [CRIME], 'fr')],
  });
  // The provider's first three stay in the first four.
  for (const r of recs.slice(0, 3)) assert(rankOf(out, r.id) < 4, `${r.id} moved too far`);
  // Nine of the provider's first nine are still on the page somewhere in the twenty.
  assertEquals(recs.slice(0, 9).every((r) => rankOf(out, r.id) >= 0), true);
});

Deno.test('unrelated candidates are demoted below related ones, never dropped', () => {
  const unrelated = e(9_700_001, [ACTION], 'en'); // first in recs, no genre, no theme
  const related = e(9_700_002, [COMEDY], 'en'); // ninth in recs
  const out = blendSimilar(source, {
    ...empty,
    recommendations: [unrelated, ...noise.slice(0, 7), related],
  });
  assert(rankOf(out, related.id) < rankOf(out, unrelated.id));
  assert(rankOf(out, unrelated.id) >= 0, 'still present to fill a sparse grid');
  assert(out.find((row) => row.id === unrelated.id)!.why.unrelated);
});

Deno.test('bounded, deduplicated, excludes the source and adult entries, deterministic', () => {
  const many = Array.from({ length: 60 }, (_, i) => e(9_800_000 + i, [COMEDY], 'en'));
  const lists: BlendLists = {
    recommendations: [...many.slice(0, 20), e(source.id, [COMEDY], 'te'), many[0]],
    similar: many.slice(20, 40),
    keywordGlobal: [{ ...many[40], adult: true }, ...many.slice(41, 60)],
    keywordLanguage: [],
    genreLanguage: [],
  };
  const a = blendSimilar(source, lists);
  const b = blendSimilar(source, lists);
  assertEquals(a, b);
  assertEquals(a.length, BLEND.size);
  assertEquals(new Set(ids(a)).size, a.length);
  assert(!ids(a).includes(source.id));
  assert(!ids(a).includes(many[40].id));
});

Deno.test('the genre fallback leg carries no theme credit', () => {
  const out = blendSimilar(source, { ...empty, genreLanguage: sameLangOnly });
  assert(out.every((row) => !row.why.theme));
});

Deno.test('empty in, empty out', () => {
  assertEquals(blendSimilar(source, empty), []);
});

Deno.test('thematicKeywords drops production metadata, repeats and junk, and keeps five', () => {
  const got = thematicKeywords([
    { id: 1, name: 'duringcreditsstinger' },
    { id: 2, name: 'college' },
    { id: 2, name: 'college' },
    { id: 3, name: 'Woman Director' },
    { id: 4, name: 'friendship' },
    { id: Number.NaN, name: 'bad' },
    { id: 5, name: 'hostel' },
    { id: 6, name: 'coming of age' },
    { id: 7, name: 'engineering student' },
    { id: 8, name: 'prank' },
  ]);
  assertEquals(got, [2, 4, 5, 6, 7]);
  assertEquals(thematicKeywords(undefined), []);
});

Deno.test('B401: a duplicated language leg changes nothing (no double keyword credit)', () => {
  const heist = { id: 9_900_000, genreIds: [CRIME, THRILLER], originalLanguage: 'en' };
  const recs = Array.from({ length: 20 }, (_, i) => e(9_900_100 + i, [CRIME, THRILLER], 'en'));
  const kw = Array.from({ length: 20 }, (_, i) => e(9_900_500 + i, [CRIME], 'en'));
  const base = { ...empty, recommendations: recs, similar: recs.slice(0, 10), keywordGlobal: kw };
  const twice = blendSimilar(heist, { ...base, keywordLanguage: kw });
  const kept = recs.slice(0, 9).filter((r) => rankOf(twice, r.id) >= 0 && rankOf(twice, r.id) < 9).length;
  assert(kept >= 6, `kept ${kept}/9 of the provider's nine`);
  assertEquals(twice, blendSimilar(heist, base));
});

Deno.test('B401: an id any leg marks adult is excluded from every leg, whichever leg comes first', () => {
  const x = e(9_950_001, [COMEDY, DRAMA], 'te');
  const flagged = { ...x, adult: true };
  const a = blendSimilar(source, { ...empty, recommendations: [x], keywordLanguage: [flagged] });
  const b = blendSimilar(source, { ...empty, recommendations: [flagged], keywordLanguage: [x] });
  assert(!ids(a).includes(x.id), 'ordinary first, flagged later');
  assert(!ids(b).includes(x.id), 'flagged first, ordinary later');
});

// ---------------------------------------------------------------------------
// IQA round 1 (2026-12-19): the unrelated tier, unknown genres, and the provider reads.
// ---------------------------------------------------------------------------

/** A small deterministic PRNG, so the property test below is the same test every run. */
function prng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

Deno.test('the documented contract: an unrelated candidate never outranks a related one', () => {
  // The counterexample the penalty alone allowed: unrelated, first in both provider lists
  // and in the source's language, against a related film last in one list.
  const unrelated = e(9_710_001, [ACTION], 'te');
  const related = e(9_710_002, [COMEDY, ROMANCE, 10751, 10402], 'en'); // overlap 1/5
  const filler = Array.from({ length: 18 }, (_, i) => e(9_710_100 + i, [DRAMA], 'en'));
  const out = blendSimilar(source, {
    ...empty,
    recommendations: [unrelated, ...filler, related],
    similar: [unrelated],
  });
  assert(rankOf(out, related.id) >= 0, 'the related film is in the list');
  assert(rankOf(out, related.id) < rankOf(out, unrelated.id), 'related beats unrelated');
  assert(out.find((row) => row.id === unrelated.id)!.why.unrelated, 'still present, marked');

  // And as a property, over 300 seeded random pools.
  const genrePool = [COMEDY, DRAMA, ROMANCE, CRIME, THRILLER, ACTION, 14, 27, 878];
  const langs = ['te', 'en', 'hi', 'ko'];
  for (let seed = 1; seed <= 300; seed += 1) {
    const rand = prng(seed);
    const pick = <T>(xs: T[]) => xs[Math.floor(rand() * xs.length)];
    const entry = (i: number) =>
      e(
        9_720_000 + seed * 100 + i,
        Array.from({ length: 1 + Math.floor(rand() * 3) }, () => pick(genrePool)),
        pick(langs),
      );
    const pool = Array.from({ length: 40 }, (_, i) => entry(i));
    const slice = () => pool.filter(() => rand() < 0.35);
    const got = blendSimilar(source, {
      recommendations: slice(),
      similar: slice(),
      keywordGlobal: slice(),
      keywordLanguage: slice(),
      genreLanguage: slice(),
    });
    // On this lineage `BLEND.retain` runs after the tier and may hold TMDB's own first nine
    // back into the first nine, marked `why.held`. Those placements are the retain rule's,
    // so the tier is checked over every row the blend placed by its score.
    const scored = got.filter((row) => !row.why.held);
    const firstUnrelated = scored.findIndex((row) => row.why.unrelated);
    if (firstUnrelated >= 0) {
      assert(
        scored.slice(firstUnrelated).every((row) => row.why.unrelated),
        `seed ${seed}: a related candidate sits below an unrelated one`,
      );
    }
  }
});

Deno.test('unknown genres are not "unrelated": a source or candidate with no genre ids', () => {
  // A source TMDB sent without genres: nothing can be proven unrelated, so the provider's
  // own order survives instead of every entry being demoted below the keyword legs.
  const bare = { id: 9_730_000, genreIds: [], originalLanguage: 'te' };
  const recs = Array.from({ length: 5 }, (_, i) => e(9_730_100 + i, [ACTION], 'en'));
  const out = blendSimilar(bare, { ...empty, recommendations: recs });
  assertEquals(ids(out), ids(recs));
  assert(out.every((row) => !row.why.unrelated));

  // A candidate without genre ids is unknown, not unrelated.
  const unknown = { id: 9_730_200, original_language: 'en' } as BlendEntry;
  const got = blendSimilar(source, { ...empty, recommendations: [unknown, e(9_730_201, [ACTION], 'en')] });
  assertEquals(got.find((row) => row.id === unknown.id)!.why.unrelated, false);
  assertEquals(got.find((row) => row.id === 9_730_201)!.why.unrelated, true);
  assert(rankOf(got, unknown.id) < rankOf(got, 9_730_201));
});
