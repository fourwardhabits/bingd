import { assert, assertEquals } from '@std/assert';

import { parseTitleQualifier, qualifiedTitleOrder } from './normalize.ts';
import { qualifierCues, searchTitlePage, type SearchProvider } from './search.ts';
import type { TmdbSearchPage, TmdbSearchResult } from './tmdb.ts';

/**
 * Title + original language, and title + year (2026-12-01).
 *
 * The fixtures are shaped like TMDB's responses and model what was reported: "MAD" buries
 * *MAD* (2023, Telugu) under the other titles called *MAD*, and "MAD Telugu" found nothing,
 * because TMDB matches "Telugu" as a title word. The TMDB ids are fixtures, apart from the
 * MAD series (33428), which is the catalogue's own row. Every test counts provider requests.
 */

const NOW = new Date('2026-12-01T00:00:00Z');

type Fixture = Partial<TmdbSearchResult> & { id: number };
const movie = (id: number, title: string, date: string, lang = 'en'): TmdbSearchResult => ({
  id,
  media_type: 'movie',
  title,
  release_date: date,
  original_language: lang,
  genre_ids: [],
});
const series = (id: number, name: string, date: string, lang = 'en'): TmdbSearchResult => ({
  id,
  media_type: 'tv',
  name,
  first_air_date: date,
  original_language: lang,
  genre_ids: [],
});
const filler = (from: number, count: number, title: string): TmdbSearchResult[] =>
  Array.from({ length: count }, (_, i) => movie(from + i, `${title} ${i + 1}`, '2000-01-01'));
const page = (results: Fixture[], total_pages: number): TmdbSearchPage<TmdbSearchResult> => ({
  results: results as TmdbSearchResult[],
  total_pages,
});

const MAD_TELUGU = movie(990_001, 'MAD', '2023-10-06', 'te');
const MAD_SERIES = series(33_428, 'MAD', '2010-09-06');
const MAD_2016 = movie(990_002, 'Mad', '2016-08-01');
const MAD_2007 = movie(990_003, 'Mad', '2007-05-11', 'fr');
const HAPPY_DAYS_TELUGU = movie(990_101, 'Happy Days', '2007-10-02', 'te');

/** MAD's page 1 as reported: three other exact titles, and the Telugu film not among them. */
const MAD_MULTI_BURIED = page(
  [
    movie(76_341, 'Mad Max: Fury Road', '2015-05-13'),
    movie(9_659, 'Mad Max', '1979-04-12'),
    movie(8_810, 'Mad Max 2', '1981-12-24'),
    series(1_104, 'Mad Men', '2007-07-19'),
    MAD_SERIES,
    MAD_2016,
    ...filler(980_000, 8, 'Mad Dog'),
    MAD_2007,
    ...filler(980_100, 5, 'Mad Love'),
  ],
  12,
);

/** The same page with the Telugu film on it, fifteenth, behind three other exact titles. */
const MAD_MULTI_ON_PAGE = page(
  [
    movie(76_341, 'Mad Max: Fury Road', '2015-05-13'),
    MAD_SERIES,
    MAD_2016,
    ...filler(980_000, 10, 'Mad Dog'),
    MAD_2007,
    MAD_TELUGU,
    ...filler(980_100, 5, 'Mad Love'),
  ],
  12,
);

/** /search/movie "MAD", page 1: the Telugu film sixteenth (films only rank it higher). */
const MAD_MOVIE = page(
  [
    MAD_2016,
    ...filler(980_200, 13, 'Mad Hatter'),
    MAD_2007,
    MAD_TELUGU,
    ...filler(980_300, 4, 'Madness'),
  ],
  9,
);

/** /search/movie "MAD" with primary_release_year=2023. */
const MAD_MOVIE_2023 = page(
  [
    movie(980_400, 'Mad Fate', '2023-04-01', 'cn'),
    MAD_TELUGU,
    movie(980_401, 'Mad Cats', '2023-02-01', 'ja'),
  ],
  1,
);

/** /search/movie "Happy Days": films only, the Telugu one third. */
const HAPPY_DAYS_US_FILM = movie(990_103, 'Happy Days', '1929-09-13');
const HAPPY_DAYS_MOVIE = page(
  [
    HAPPY_DAYS_US_FILM,
    movie(980_500, 'Happy Days Are Here Again', '1930-01-01'),
    HAPPY_DAYS_TELUGU,
    ...filler(980_510, 6, 'Happy Death Day'),
  ],
  2,
);

/** What TMDB answers for a title word it has never seen: nothing. */
const NOTHING = page([], 1);

type Responses = {
  multi: Record<string, TmdbSearchPage<TmdbSearchResult>>;
  movies?: Record<string, TmdbSearchPage<TmdbSearchResult>>;
};

/** A provider that answers from fixtures and counts every request. */
function stub(responses: Responses, opts: { moviesFail?: boolean } = {}) {
  const calls: string[] = [];
  const provider: SearchProvider = {
    multi: (query, n) => {
      calls.push(`multi:${query}:${n}`);
      return Promise.resolve(responses.multi[`${query}:${n}`] ?? NOTHING);
    },
    movies: (query, _patience, filters) => {
      const key = filters?.year ? `${query}:${filters.year}` : query;
      calls.push(`movie:${key}`);
      if (opts.moviesFail) return Promise.reject(new Error('rate limited'));
      return Promise.resolve(responses.movies?.[key] ?? NOTHING);
    },
    // Every fixture's genres are in the shipped table: no request, as in production.
    genres: () => Promise.resolve(new Map()),
  };
  return { provider, calls };
}

const rankOf = (rows: { tmdb_id: number; kind: string }[], target: TmdbSearchResult) =>
  rows.findIndex(
    (row) =>
      row.tmdb_id === target.id &&
      row.kind === (target.media_type === 'tv' ? 'series' : 'movie'),
  ) + 1;

const titles = (
  rows: { title: string; release_date: string | null; original_language: string | null }[],
  n: number,
) =>
  rows
    .slice(0, n)
    .map((row) => `${row.title} ${row.release_date?.slice(0, 4)} ${row.original_language}`);

// ---------------------------------------------------------------------------
// Reading the query
// ---------------------------------------------------------------------------

Deno.test('a known language or a year after a title is a qualifier', () => {
  assertEquals(parseTitleQualifier('MAD Telugu', NOW), { title: 'MAD', language: 'te' });
  assertEquals(parseTitleQualifier('  Happy Days   telugu ', NOW), {
    title: 'Happy Days',
    language: 'te',
  });
  assertEquals(parseTitleQualifier('MAD 2023', NOW), { title: 'MAD', year: 2023 });
  assertEquals(parseTitleQualifier('MAD (2023)', NOW), { title: 'MAD', year: 2023 });
  assertEquals(parseTitleQualifier('Wonder Woman 1984', NOW), {
    title: 'Wonder Woman',
    year: 1984,
  });
  assertEquals(parseTitleQualifier('Parasite Korean', NOW), {
    title: 'Parasite',
    language: 'ko',
  });
});

Deno.test('a title that only contains a language word or a number is left alone', () => {
  for (const query of [
    'Hindi Medium', // the language word is not last
    'English Vinglish',
    'Johnny English', // English is never a qualifier
    'The Tamil', // nothing title-like is left
    'MAD', // one word
    '1917',
    'Blade Runner 2049', // not a year yet
    'Fahrenheit 451',
    'Apollo 13',
    'MAD Max', // not a language
    'M 2023', // one letter is not a title
  ]) {
    assertEquals(parseTitleQualifier(query, NOW), null, query);
  }
});

Deno.test('the qualified order keeps every row and only moves the named titles', () => {
  const rows = [MAD_2016, MAD_SERIES, MAD_TELUGU, movie(1, 'Mad Max', '1979-04-12')].map(
    (r) => ({
      title: (r.title ?? r.name) as string,
      release_date: (r.release_date ?? r.first_air_date) as string,
      original_language: r.original_language as string,
    }),
  );
  const ordered = qualifiedTitleOrder(rows, 'MAD Telugu', { title: 'MAD', language: 'te' });
  assertEquals(ordered.length, rows.length);
  assertEquals(
    ordered.map((r) => `${r.title} ${r.original_language}`),
    ['MAD te', 'Mad en', 'MAD en', 'Mad Max en'],
  );
});

// ---------------------------------------------------------------------------
// The acceptance cases, with their provider requests counted
// ---------------------------------------------------------------------------

Deno.test(
  '"MAD Telugu": searched as typed first, then one films request for "MAD"; it leads',
  async () => {
    // TMDB matches "Telugu" as a title word, so the literal search finds nothing.
    const { provider, calls } = stub({
      multi: { 'MAD Telugu:1': NOTHING },
      movies: { MAD: MAD_MOVIE },
    });
    const out = await searchTitlePage('MAD Telugu', 1, 20, provider, NOW);
    assertEquals(calls, ['multi:MAD Telugu:1', 'movie:MAD']);
    assertEquals(rankOf(out.rows, MAD_TELUGU), 1);
    // The other films called MAD follow it: nothing of that name is dropped.
    assertEquals(titles(out.rows, 3), ['MAD 2023 te', 'Mad 2016 en', 'Mad 2007 fr']);
    assertEquals(out.recovered, 3);
  },
);

Deno.test(
  '"MAD Telugu" when the literal page already has the Telugu film: no extra request',
  async () => {
    const { provider, calls } = stub({ multi: { 'MAD Telugu:1': MAD_MULTI_ON_PAGE } });
    const out = await searchTitlePage('MAD Telugu', 1, 20, provider, NOW);
    assertEquals(calls, ['multi:MAD Telugu:1']);
    assertEquals(rankOf(out.rows, MAD_TELUGU), 1);
    assertEquals(out.rows.length, 20, 'only reordered');
  },
);

Deno.test(
  '"MAD 2023": the year goes to TMDB as its own filter, and the 2023 film leads',
  async () => {
    const { provider, calls } = stub({
      multi: { 'MAD 2023:1': NOTHING },
      movies: { 'MAD:2023': MAD_MOVIE_2023 },
    });
    const out = await searchTitlePage('MAD 2023', 1, 20, provider, NOW);
    assertEquals(calls, ['multi:MAD 2023:1', 'movie:MAD:2023']);
    assertEquals(rankOf(out.rows, MAD_TELUGU), 1);
    // Mad Fate and Mad Cats are 2023 but not called MAD: not added.
    assertEquals(out.recovered, 1);
  },
);

Deno.test(
  '"Happy Days Telugu": the Telugu film leads the other film of that name',
  async () => {
    const { provider, calls } = stub({
      multi: { 'Happy Days Telugu:1': NOTHING },
      movies: { 'Happy Days': HAPPY_DAYS_MOVIE },
    });
    const out = await searchTitlePage('Happy Days Telugu', 1, 20, provider, NOW);
    assertEquals(calls, ['multi:Happy Days Telugu:1', 'movie:Happy Days']);
    assertEquals(rankOf(out.rows, HAPPY_DAYS_TELUGU), 1);
    assertEquals(rankOf(out.rows, HAPPY_DAYS_US_FILM), 2);
  },
);

// ---------------------------------------------------------------------------
// What must not change
// ---------------------------------------------------------------------------

Deno.test(
  '"MAD" alone finds the buried Telugu film: one films request, every exact title above every prefix',
  async () => {
    const { provider, calls } = stub({
      multi: { 'MAD:1': MAD_MULTI_BURIED },
      movies: { MAD: MAD_MOVIE },
    });
    const out = await searchTitlePage('MAD', 1, 20, provider, NOW);
    // The founder's Movies screenshot: page 1 has three other titles called MAD and a crowd
    // of Mad Max / Mad Dog / Mad Love, and the Telugu film only on a later page, so it was
    // drawn under the prefixes. A one-word title in a crowd spends the one films request.
    assertEquals(calls, ['multi:MAD:1', 'movie:MAD']);
    const exact = out.rows.filter((row) => row.title.toLowerCase() === 'mad');
    assertEquals(exact.length, 4);
    assertEquals(
      out.rows.slice(0, 4).map((row) => row.title.toLowerCase()),
      ['mad', 'mad', 'mad', 'mad'],
    );
    assertEquals(rankOf(out.rows, MAD_TELUGU) <= 4, true);
    assertEquals(out.recovered, 1);
    assertEquals(out.qualifier, null);
  },
);

Deno.test(
  '"MAD" alone with the Telugu film on page 1 keeps every exact match, in TMDB order',
  async () => {
    const { provider, calls } = stub({
      multi: { 'MAD:1': MAD_MULTI_ON_PAGE },
      movies: { MAD: MAD_MOVIE },
    });
    const out = await searchTitlePage('MAD', 1, 20, provider, NOW);
    // Still the one bounded request (nothing on page 1 can say no film is missing), and it
    // adds nothing new, so the order is exactly TMDB's.
    assertEquals(calls, ['multi:MAD:1', 'movie:MAD']);
    assertEquals(out.recovered, 0);
    assertEquals(titles(out.rows, 4), [
      'MAD 2010 en',
      'Mad 2016 en',
      'Mad 2007 fr',
      'MAD 2023 te',
    ]);
  },
);

Deno.test(
  'a longer title with its exact match on page 1 spends nothing: "Happy Days"',
  async () => {
    const { provider, calls } = stub({
      multi: {
        'Happy Days:1': page(
          [
            series(1_314, 'Happy Days', '1974-01-15'),
            movie(980_500, 'Happy Days Are Here Again', '1930-01-01'),
            ...filler(980_510, 6, 'Happy Death Day'),
          ],
          4,
        ),
      },
      movies: { 'Happy Days': HAPPY_DAYS_MOVIE },
    });
    await searchTitlePage('Happy Days', 1, 20, provider, NOW);
    assertEquals(calls, ['multi:Happy Days:1']);
  },
);

Deno.test('a one-word title with no crowd around it spends nothing: "Parasite"', async () => {
  const { provider, calls } = stub({
    multi: {
      'Parasite:1': page(
        [movie(496_243, 'Parasite', '2019-05-30', 'ko'), movie(1, 'Parasite', '1982-03-12')],
        2,
      ),
    },
  });
  await searchTitlePage('Parasite', 1, 20, provider, NOW);
  assertEquals(calls, ['multi:Parasite:1']);
});

Deno.test('"Hindi Medium" is searched as typed, in one request', async () => {
  const film = movie(990_201, 'Hindi Medium', '2017-05-19', 'hi');
  const { provider, calls } = stub({
    multi: {
      'Hindi Medium:1': page([movie(990_202, 'Angrezi Medium', '2020-03-13', 'hi'), film], 1),
    },
  });
  const out = await searchTitlePage('Hindi Medium', 1, 20, provider, NOW);
  assertEquals(calls, ['multi:Hindi Medium:1']);
  assertEquals(rankOf(out.rows, film), 1);
});

Deno.test(
  'a real title ending in a year is searched as typed and goes the ordinary way (Codex)',
  async () => {
    const ww84 = movie(464_052, 'Wonder Woman 1984', '2020-12-16');
    const { provider, calls } = stub({
      multi: {
        'Wonder Woman 1984:1': page(
          [ww84, movie(990_302, 'Wonder Woman 1984: Behind the Scenes', '2021-01-01')],
          1,
        ),
      },
      movies: { 'Wonder Woman:1984': page([], 1) },
    });
    const out = await searchTitlePage('Wonder Woman 1984', 1, 20, provider, NOW);
    assertEquals(calls, ['multi:Wonder Woman 1984:1'], 'no shortened search, no year filter');
    assertEquals(rankOf(out.rows, ww84), 1);
    assertEquals(out.qualifier, null);
  },
);

Deno.test(
  '"MAD 2023": a longer title that merely contains both words does not cancel the year (live H, 7c95)',
  async () => {
    // The founder's live page: /search/multi "MAD 2023" had only this row (TMDB 1604296).
    const special = movie(1_604_296, 'François Pirette : Mad In Belgium 2023', '2023-01-01', 'fr');
    const { provider, calls } = stub({
      multi: { 'MAD 2023:1': page([special], 1) },
      movies: { 'MAD:2023': MAD_MOVIE_2023 },
    });
    const out = await searchTitlePage('MAD 2023', 1, 20, provider, NOW);
    assertEquals(calls, ['multi:MAD 2023:1', 'movie:MAD:2023']);
    assertEquals(out.qualifier, { title: 'MAD', year: 2023 });
    assertEquals(rankOf(out.rows, MAD_TELUGU), 1);
    assert(out.rows.some((row) => row.tmdb_id === special.id), 'the literal page keeps its row');
  },
);

Deno.test(
  'when the literal page has nothing of its own, its rows all stay and nothing is lost',
  async () => {
    // The worst case Codex described: the literal title is not on page 1. The page is still the
    // literal search's, and the one extra request can only add films above it.
    const unrelated = page(filler(970_100, 20, 'Wonder Years'), 4);
    const { provider, calls } = stub({
      multi: { 'Wonder Woman 1984:1': unrelated },
      movies: { 'Wonder Woman:1984': page([], 1) },
    });
    const out = await searchTitlePage('Wonder Woman 1984', 1, 20, provider, NOW);
    assertEquals(calls, ['multi:Wonder Woman 1984:1', 'movie:Wonder Woman:1984']);
    assertEquals(out.rows.length, 20);
    assertEquals(out.totalPages, 4, 'later pages are the literal query');
  },
);

Deno.test(
  'the ordinary exact-title recovery is unchanged: "Don" spends one films request',
  async () => {
    const don = movie(5_408, 'Don', '2006-10-20', 'hi');
    const { provider, calls } = stub({
      multi: {
        'Don:1': page(
          [movie(1, 'Don Juan', '1926-08-06'), movie(2, "Don't Look Up", '2021-12-08')],
          5,
        ),
      },
      movies: { Don: page([movie(3, 'Don 2', '2011-12-21', 'hi'), don], 3) },
    });
    const out = await searchTitlePage('Don', 1, 20, provider, NOW);
    assertEquals(calls, ['multi:Don:1', 'movie:Don']);
    assertEquals(rankOf(out.rows, don), 1);
    assertEquals(out.recovered, 1);
  },
);

Deno.test(
  'a qualified search pages through the literal query, one request a page, never an extra one',
  async () => {
    const { provider, calls } = stub({
      multi: { 'MAD Telugu:2': page(filler(970_000, 20, 'Mad Page Two'), 12) },
    });
    const out = await searchTitlePage('MAD Telugu', 2, 20, provider, NOW);
    assertEquals(calls, ['multi:MAD Telugu:2']);
    assertEquals(out.totalPages, 10, 'capped at MAX_SEARCH_PAGE, as before');
    assertEquals(out.rows.length, 20);
  },
);

Deno.test('a failed extra request leaves page 1 exactly as answered', async () => {
  const { provider, calls } = stub(
    { multi: { 'MAD Telugu:1': MAD_MULTI_BURIED } },
    { moviesFail: true },
  );
  const out = await searchTitlePage('MAD Telugu', 1, 20, provider, NOW);
  assertEquals(calls, ['multi:MAD Telugu:1', 'movie:MAD']);
  assertEquals(out.recovered, 0);
  assertEquals(out.rows.length, 20);
  assertEquals(titles(out.rows, 1), ['MAD 2010 en']);
});

Deno.test('"Amelie French": the accent need not be typed, and the French film leads', async () => {
  const amelie = movie(194, 'Amélie', '2001-04-25', 'fr');
  const { provider, calls } = stub({
    multi: { 'Amelie French:1': NOTHING },
    movies: { Amelie: page([movie(990_900, 'Amelie', '2019-01-01', 'en'), amelie], 1) },
  });
  const out = await searchTitlePage('Amelie French', 1, 20, provider, NOW);
  assertEquals(calls, ['multi:Amelie French:1', 'movie:Amelie']);
  assertEquals(rankOf(out.rows, amelie), 1);
  assertEquals(out.qualifier, { title: 'Amelie', language: 'fr' });
});

Deno.test('a matched language is a visible cue on exactly the rows it explains', async () => {
  const { provider } = stub({ multi: { 'MAD Telugu:1': NOTHING }, movies: { MAD: MAD_MOVIE } });
  const out = await searchTitlePage('MAD Telugu', 1, 20, provider, NOW);
  const cues = qualifierCues(out.rows, out.qualifier);
  assertEquals([...cues.entries()], [[`movie:${MAD_TELUGU.id}`, { language: 'te' }]]);
  // A year is on every row already; an unqualified search has no cue at all.
  assertEquals(qualifierCues(out.rows, { title: 'MAD', year: 2023 }).size, 0);
  assertEquals(qualifierCues(out.rows, null).size, 0);
});
