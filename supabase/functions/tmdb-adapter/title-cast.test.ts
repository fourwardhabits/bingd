import { assertEquals } from '@std/assert';

import type { CastSearchResult } from './normalize.ts';
import type { TmdbPersonSearchResult } from './tmdb.ts';
import {
  castSplits,
  creditedAs,
  hasConvincingTitle,
  namesPerson,
  pageOneCastSearch,
  peopleFromSearch,
  withKnownLanguages,
  personSearchWord,
  titleCastSearch,
  withinDeadline,
  type CreditedTitle,
  type TitleCastProvider,
} from './title-cast.ts';

/**
 * A title and a cast member in one query (2026-12-01).
 *
 * The fixtures are shaped like the popular-performer index, /search/person and the person
 * page's cached credits. The person ids are TMDB's (Zendaya, DiCaprio, Malkovich and Cameron
 * are in the staging index; Tamannaah is not, which is the case /search/person exists for).
 * The catalogue ids are fixtures. Every test counts the provider requests the fallback made
 * beyond the search's own /search/multi page.
 */

const person = (id: number, name: string, popularity: number): CastSearchResult => ({
  id,
  name,
  profile_path: null,
  known_for: [],
  popularity,
});

const ZENDAYA = person(505_710, 'Zendaya', 11.0);
const DICAPRIO = person(6_193, 'Leonardo DiCaprio', 7.98);
const MALKOVICH = person(6_949, 'John Malkovich', 4.64);
const CAMERON = person(2_710, 'James Cameron', 3.1);
const TAMANNAAH = person(85_721, 'Tamannaah Bhatia', 9.2);
const CHRISES = [
  person(16_828, 'Chris Evans', 6.1),
  person(74_568, 'Chris Hemsworth', 7.4),
  person(73_457, 'Chris Pratt', 6.6),
];

/** The popular-performer index: a database read, never a provider request. */
const INDEX = [ZENDAYA, DICAPRIO, MALKOVICH, CAMERON, ...CHRISES];

const acted = (
  id: string,
  title: string,
  extra: Partial<CreditedTitle> = {},
): CreditedTitle => ({
  id,
  kind: 'movie',
  title,
  original_title: null,
  as: 'cast',
  self: false,
  ...extra,
});

const CREDITS: Record<number, CreditedTitle[]> = {
  [ZENDAYA.id]: [
    acted('dune-2021', 'Dune'),
    acted('dune-part-two', 'Dune: Part Two'),
    acted('challengers', 'Challengers'),
  ],
  [DICAPRIO.id]: [
    acted('inception', 'Inception'),
    acted('titanic-1997', 'Titanic'),
    acted('revenant', 'The Revenant'),
  ],
  [TAMANNAAH.id]: [
    acted('baahubali', 'Baahubali: The Beginning'),
    acted('happy-days-2007', 'Happy Days', { original_title: 'హ్యాపీ డేస్' }),
  ],
  [MALKOVICH.id]: [acted('being-john-malkovich', 'Being John Malkovich')],
  // Cameron directed Titanic and appears as himself in a documentary: neither is acting in it.
  [CAMERON.id]: [
    acted('titanic-1997', 'Titanic', { as: 'crew' }),
    acted('titanic-doc', 'Titanic', { self: true }),
  ],
};

/** A provider that answers from fixtures and counts what it was asked. */
function stub({ cached = false, searchable = [TAMANNAAH] as CastSearchResult[] } = {}) {
  const requests: string[] = [];
  const reads: string[] = [];
  const provider: TitleCastProvider = {
    performers: () => {
      reads.push('index');
      return Promise.resolve(INDEX);
    },
    searchPeople: (name) => {
      requests.push(`search/person:${name}`);
      return Promise.resolve(
        searchable.filter((p) => p.name.toLowerCase().split(' ').includes(name)),
      );
    },
    credits: (id) => {
      // Cached: `person_cache` answers. Otherwise `handlePerson` spends one request first.
      if (!cached) requests.push(`person/${id}`);
      reads.push(`person_cache:${id}`);
      return Promise.resolve(CREDITS[id] ?? []);
    },
  };
  return { provider, requests, reads };
}

const title = (t: string) => ({ title: t });

// ---------------------------------------------------------------------------
// The examples
// ---------------------------------------------------------------------------

Deno.test(
  '"Dune Zendaya" finds Dune (2021), from the index and her cached credits: no extra request',
  async () => {
    const { provider, requests } = stub({ cached: true });
    const out = await titleCastSearch('Dune Zendaya', [], provider);
    assertEquals(out.ids, ['dune-2021']);
    assertEquals(out.title, 'dune');
    assertEquals(out.person?.name, 'Zendaya');
    assertEquals(requests, []);
  },
);

Deno.test(
  '"Dune Zendaya" with her credits not cached yet: one request, the one her page would make',
  async () => {
    const { provider, requests } = stub({ cached: false });
    const out = await titleCastSearch('Dune Zendaya', [], provider);
    assertEquals(out.ids, ['dune-2021']);
    assertEquals(requests, [`person/${ZENDAYA.id}`]);
  },
);

Deno.test(
  '"Titanic Leonardo DiCaprio" finds Titanic (1997): the whole name decides the split',
  async () => {
    const { provider, requests } = stub({ cached: true });
    const out = await titleCastSearch('Titanic Leonardo DiCaprio', [], provider);
    assertEquals(out.ids, ['titanic-1997']);
    assertEquals(out.title, 'titanic');
    assertEquals(requests, []);
  },
);

Deno.test('"Titanic DiCaprio": a surname alone is enough when it is unambiguous', async () => {
  const { provider } = stub({ cached: true });
  assertEquals((await titleCastSearch('Titanic DiCaprio', [], provider)).ids, ['titanic-1997']);
});

Deno.test(
  '"Happy Days Tamannaah" (not in the index): one person search, then her credits',
  async () => {
    const { provider, requests } = stub({ cached: false });
    const out = await titleCastSearch('Happy Days Tamannaah', [], provider);
    assertEquals(out.ids, ['happy-days-2007']);
    assertEquals(out.title, 'happy days');
    assertEquals(requests, ['search/person:tamannaah', `person/${TAMANNAAH.id}`]);
  },
);

// ---------------------------------------------------------------------------
// Ordinary titles, and everything that must not match
// ---------------------------------------------------------------------------

Deno.test(
  'a title that accounts for every word is left alone, and nothing is read',
  async () => {
    for (const [query, page] of [
      ['Being John Malkovich', ['Being John Malkovich', 'Malkovich']],
      ['Jackie Brown', ['Jackie Brown']],
      ['Saving Private Ryan', ['Saving Private Ryan']],
      ['Dune Part Two', ['Dune: Part Two', 'Dune']],
    ] as const) {
      const { provider, requests, reads } = stub();
      const out = await titleCastSearch(query, page.map(title), provider);
      assertEquals(out.ids, [], query);
      assertEquals(requests, [], query);
      assertEquals(reads, [], query);
    }
  },
);

Deno.test(
  'a split is kept only when the credits prove it: "Being John Malkovich" is not the film "Being"',
  async () => {
    // Even with page 1 empty, the title left after "John Malkovich" is "being", which he has
    // no credit called.
    const { provider } = stub({ cached: true });
    assertEquals((await titleCastSearch('Being John Malkovich', [], provider)).ids, []);
  },
);

Deno.test('directing or appearing as oneself is not being in the cast', async () => {
  const { provider } = stub({ cached: true });
  assertEquals((await titleCastSearch('Titanic James Cameron', [], provider)).ids, []);
});

Deno.test('a performer who was not in that film verifies nothing', async () => {
  const { provider, requests } = stub({ cached: false });
  assertEquals((await titleCastSearch('Inception Zendaya', [], provider)).ids, []);
  assertEquals(requests, [`person/${ZENDAYA.id}`], 'at most the one credits request');
});

Deno.test('an ambiguous name is not guessed: no credits are read', async () => {
  const { provider, requests, reads } = stub();
  assertEquals((await titleCastSearch('Titanic Chris', [], provider)).ids, []);
  assertEquals(requests, []);
  assertEquals(reads, ['index']);
});

Deno.test('an actor-only search is not this feature', async () => {
  const { provider, requests } = stub();
  assertEquals((await titleCastSearch('Leonardo DiCaprio', [], provider)).ids, []);
  assertEquals((await titleCastSearch('Zendaya', [], provider)).ids, []);
  assertEquals(requests, []);
});

Deno.test('a half-typed title with results spends nothing', async () => {
  const { provider, requests } = stub();
  const out = await titleCastSearch(
    'the dark knig',
    [title('The Dark Knight'), title('The Dark Knight Rises')],
    provider,
  );
  assertEquals(out.ids, []);
  assertEquals(requests, [], 'page 1 had titles, so no person search');
});

Deno.test('a dead-end query spends at most the one person search', async () => {
  const { provider, requests } = stub();
  assertEquals((await titleCastSearch('qwerty asdfgh', [], provider)).ids, []);
  assertEquals(requests, ['search/person:asdfgh']);
});

Deno.test('a failing provider leaves the search as it was', async () => {
  const provider: TitleCastProvider = {
    performers: () => Promise.resolve(INDEX),
    searchPeople: () => Promise.reject(new Error('rate limited')),
    credits: () => Promise.reject(new Error('rate limited')),
  };
  assertEquals((await titleCastSearch('Dune Zendaya', [], provider)).ids, []);
  assertEquals((await titleCastSearch('Happy Days Tamannaah', [], provider)).ids, []);
});

// ---------------------------------------------------------------------------
// The pieces
// ---------------------------------------------------------------------------

Deno.test('the splits: one to three trailing words, never an empty or filler title', () => {
  assertEquals(
    castSplits('Titanic Leonardo DiCaprio').map((s) => `${s.title} | ${s.name.join(' ')}`),
    ['titanic | leonardo dicaprio', 'titanic leonardo | dicaprio'],
  );
  assertEquals(castSplits('Zendaya'), []);
  assertEquals(castSplits('The Zendaya'), []);
});

Deno.test('a name is a whole name, or one whole first or last name', () => {
  assertEquals(namesPerson('Leonardo DiCaprio', ['leonardo', 'dicaprio']), true);
  assertEquals(namesPerson('Leonardo DiCaprio', ['dicaprio']), true);
  assertEquals(namesPerson('Tamannaah Bhatia', ['tamannaah']), true);
  assertEquals(namesPerson('Leonardo DiCaprio', ['dicap']), false, 'never a prefix');
  assertEquals(namesPerson('Leonardo DiCaprio', ['leonardo', 'di']), false);
  assertEquals(namesPerson('Mia Wasikowska', ['mia']), true);
  assertEquals(
    namesPerson('Ed Harris', ['ed']),
    false,
    'two letters is too little to be sure of',
  );
});

Deno.test('the person search word is a whole alphabetic word after a title', () => {
  assertEquals(personSearchWord('Happy Days Tamannaah'), 'tamannaah');
  assertEquals(personSearchWord('Tamannaah'), null);
  assertEquals(personSearchWord('Dune 2021'), null);
  assertEquals(personSearchWord('Dune Ze'), null);
});

Deno.test('convincing means every word typed is a word of one title', () => {
  assertEquals(
    hasConvincingTitle([title('Being John Malkovich')], 'being john malkovich'),
    true,
  );
  assertEquals(hasConvincingTitle([title('Dune')], 'Dune Zendaya'), false);
  assertEquals(hasConvincingTitle([], 'Dune'), false);
});

Deno.test(
  'only movie acting credits named exactly the title count, original title included',
  () => {
    const credits = [
      acted('a', 'Happy Days'),
      acted('b', 'Happy Days', { kind: 'series' }),
      acted('c', 'Happy Days Are Here Again'),
      acted('d', 'Rojulu', { original_title: 'Happy Days' }),
    ];
    assertEquals(creditedAs(credits, 'happy days'), ['a', 'd']);
  },
);

// ---------------------------------------------------------------------------
// Page 1 not empty (Codex review question, 2026-12-01)
// ---------------------------------------------------------------------------

Deno.test(
  '"Happy Days Tamannaah" when page 1 holds the Happy Days titles: still found, same two requests',
  async () => {
    // Before this fix the person search ran only for an empty page, so a TMDB that answered
    // with the titles named "Happy Days" made the search silently find nothing.
    const { provider, requests } = stub({ cached: false });
    const page = [title('Happy Days'), title('Happy Days'), title('Happy Death Day')];
    const out = await titleCastSearch('Happy Days Tamannaah', page, provider);
    assertEquals(out.ids, ['happy-days-2007']);
    assertEquals(requests, ['search/person:tamannaah', `person/${TAMANNAAH.id}`]);
  },
);

Deno.test('a page of unrelated titles spends no person search', async () => {
  const { provider, requests } = stub({ cached: false });
  const out = await titleCastSearch(
    'Happy Days Tamannaah',
    [title('Happy Death Day'), title('Happy Gilmore')],
    provider,
  );
  assertEquals(out.ids, []);
  assertEquals(requests, []);
});

Deno.test(
  'a performer /search/multi already returned is used for free, whatever the titles',
  async () => {
    const { provider, requests } = stub({ cached: true });
    const out = await titleCastSearch(
      'Happy Days Tamannaah',
      [title('Happy Death Day'), title('Happy Gilmore')],
      provider,
      [TAMANNAAH],
    );
    assertEquals(out.ids, ['happy-days-2007']);
    assertEquals(requests, [], 'identified from the page, credits cached');
  },
);

// ---------------------------------------------------------------------------
// Bounded in time (Codex review, 2026-12-01)
// ---------------------------------------------------------------------------

Deno.test('a fallback that never answers costs page 1 the deadline and no more', async () => {
  const stalled: TitleCastProvider = {
    performers: () => Promise.resolve(INDEX),
    searchPeople: () => new Promise(() => {}),
    credits: () => new Promise(() => {}),
  };
  const started = Date.now();
  const out = await withinDeadline(titleCastSearch('Dune Zendaya', [], stalled), 50, {
    ids: [] as string[],
    person: null,
    title: null,
  });
  assertEquals(out.ids, []);
  const waited = Date.now() - started;
  assertEquals(waited >= 45 && waited < 1_000, true, `waited ${waited}ms`);
});

Deno.test('a fallback that answers in time is not cut short', async () => {
  const { provider } = stub({ cached: true });
  const out = await withinDeadline(titleCastSearch('Dune Zendaya', [], provider), 1_000, {
    ids: [] as string[],
    person: null,
    title: null,
  });
  assertEquals(out.ids, ['dune-2021']);
});

// ---------------------------------------------------------------------------
// A performer and an original language or a year: "Nani Telugu" (B403Q, 2026-12-18)
// ---------------------------------------------------------------------------

const lang = (id: string, t: string, original_language: string, release_date: string) =>
  acted(id, t, { original_language, release_date });

/** Two people answer to "Nani"; only one is known for Telugu films. Neither is 5x the other. */
const NANI = { ...person(1_120_000, 'Nani', 8.0), known_languages: ['te'] };
const NANI_NAMESAKE = { ...person(1_120_001, 'Nani', 3.0), known_languages: ['it'] };
const NANI_CREDITS: CreditedTitle[] = [
  lang('jersey-2019', 'Jersey', 'te', '2019-04-19'),
  lang('dasara-ta', 'Dasara (Tamil dub)', 'ta', '2023-03-30'),
  lang('eega-2012', 'Eega', 'te', '2012-07-06'),
  acted('produced-te', 'Awe', { original_language: 'te', release_date: '2018-02-16', as: 'crew' }),
  acted('talk-show', 'A Telugu Talk Show', { original_language: 'te', release_date: '2020-01-01', self: true }),
  lang('hindi-cameo', 'A Hindi Film', 'hi', '2019-01-01'),
];

function qualifiedStub(searchable: CastSearchResult[], cached = false) {
  const requests: string[] = [];
  const reads: string[] = [];
  const provider: TitleCastProvider = {
    performers: () => {
      reads.push('index');
      return Promise.resolve(INDEX);
    },
    searchPeople: (name) => {
      requests.push(`search/person:${name}`);
      return Promise.resolve(searchable);
    },
    credits: (id) => {
      if (!cached) requests.push(`person/${id}`);
      reads.push(`person_cache:${id}`);
      return Promise.resolve(id === NANI.id ? NANI_CREDITS : (CREDITS[id] ?? []));
    },
  };
  return { provider, requests, reads };
}

Deno.test(
  '"Nani Telugu": his credited Telugu acting roles, in credit order, from one person search',
  async () => {
    const { provider, requests } = qualifiedStub([NANI, NANI_NAMESAKE]);
    const out = await pageOneCastSearch('Nani Telugu', [], { title: 'Nani', language: 'te' }, provider);
    assertEquals(out.ids, ['jersey-2019', 'eega-2012']);
    assertEquals(out.person?.id, NANI.id);
    assertEquals(requests, ['search/person:nani', `person/${NANI.id}`]);
  },
);

/**
 * **Through the adapter's own mapping of a raw /search/person page** (`peopleFromSearch`), so
 * the cues come from `known_for` as TMDB sends it, not from a fixture that already carries
 * them. Shaped after the founder's live H run on 7c95 ("Nani Telugu": four films named Nani,
 * none Telugu; one person search; no person page read). Ids and titles are synthetic.
 */
const rawPerson = (
  id: number,
  name: string,
  popularity: number,
  known: [string, string][],
  department = 'Acting',
): TmdbPersonSearchResult => ({
  id,
  name,
  popularity,
  profile_path: null,
  known_for_department: department,
  known_for: known.map(([title, original_language], i) => ({ id: id * 10 + i, media_type: 'movie', title, original_language })),
});
const H_TITLES = [
  { title: 'Nani', original_language: 'en', release_date: '2012-01-01' },
  { title: 'Nani', original_language: 'en', release_date: '2025-01-01' },
  { title: 'Nani', original_language: 'de', release_date: '2019-01-01' },
  { title: 'Nani', original_language: 'en', release_date: '2022-01-01' },
];

Deno.test(
  '"Nani Telugu" among namesakes: the exact name with the most Telugu titles TMDB knows them for, verified by credits',
  async () => {
    const page = [
      rawPerson(NANI.id, 'Nani', 6.2, [['Eega', 'te'], ['Jersey', 'te'], ['Dasara', 'te']]),
      rawPerson(1_120_002, 'Nani Roma', 3.0, [['Una película', 'es']]),
      // A namesake credited once in a Telugu film: a language cue, a weaker one.
      rawPerson(1_120_003, 'Nani', 2.1, [['A Telugu Film', 'te']]),
      rawPerson(1_120_004, 'Nani', 9.0, [['A Documentary', 'en']], 'Directing'),
    ];
    const { provider, requests } = qualifiedStub(peopleFromSearch(page, 20));
    const out = await pageOneCastSearch('Nani Telugu', H_TITLES, { title: 'Nani', language: 'te' }, provider);
    assertEquals(out.person?.id, NANI.id);
    assertEquals(out.ids, ['jersey-2019', 'eega-2012']);
    assertEquals(requests, ['search/person:nani', `person/${NANI.id}`]);
  },
);

Deno.test('two exact namesakes with the same Telugu evidence and close popularity: not guessed', async () => {
  const page = [
    rawPerson(NANI.id, 'Nani', 4.0, [['Eega', 'te']]),
    rawPerson(1_120_005, 'Nani', 3.0, [['Another Telugu Film', 'te']]),
  ];
  const { provider, requests } = qualifiedStub(peopleFromSearch(page, 20));
  const out = await pageOneCastSearch('Nani Telugu', H_TITLES, { title: 'Nani', language: 'te' }, provider);
  assertEquals(out.ids, []);
  assertEquals(requests, ['search/person:nani']);
});

Deno.test('a language cue outranks popularity: a famous namesake known for other languages is not read', async () => {
  const page = [
    rawPerson(1_120_006, 'Nani', 40.0, [['A Spanish Film', 'es']]),
    rawPerson(NANI.id, 'Nani', 6.2, [['Eega', 'te'], ['Jersey', 'te']]),
  ];
  const { provider, requests } = qualifiedStub(peopleFromSearch(page, 20));
  const out = await pageOneCastSearch('Nani Telugu', H_TITLES, { title: 'Nani', language: 'te' }, provider);
  assertEquals(out.person?.id, NANI.id);
  assertEquals(requests, ['search/person:nani', `person/${NANI.id}`]);
});

Deno.test('a namesake with no language cue is not guessed: nothing read', async () => {
  const plain = [person(1_120_000, 'Nani', 8.0), person(1_120_001, 'Nani', 3.0)];
  const { provider, requests } = qualifiedStub(plain);
  const out = await pageOneCastSearch('Nani Telugu', [], { title: 'Nani', language: 'te' }, provider);
  assertEquals(out.ids, []);
  assertEquals(requests, ['search/person:nani']);
});

Deno.test(
  '"MAD Telugu" and "Happy Days Telugu" name titles in that language: no person request',
  async () => {
    for (const [query, name] of [['MAD Telugu', 'MAD'], ['Happy Days Telugu', 'Happy Days']]) {
      const { provider, requests } = qualifiedStub([NANI]);
      const out = await pageOneCastSearch(
        query,
        [{ title: name, original_language: 'te' }, { title: `${name} 2`, original_language: 'en' }],
        { title: name, language: 'te' },
        provider,
      );
      assertEquals(out.ids, []);
      assertEquals(requests, []);
    }
  },
);

// Coordinator check on 1de0631, reproduced through pageOneCastSearch.

Deno.test('the same performer from the index and the page is one person, not two namesakes', async () => {
  const { provider, requests } = stub({ cached: true });
  const out = await pageOneCastSearch('Dune Zendaya', [], null, provider, [ZENDAYA]);
  assertEquals(out.ids, ['dune-2021']);
  assertEquals(requests, []);
});

Deno.test('a duplicate keeps the language cue whichever source carried it', async () => {
  // The index knows Nani without languages; the page carries the cue; a namesake is close.
  const indexNani = person(NANI.id, 'Nani', 8.0);
  const provider: TitleCastProvider = {
    performers: () => Promise.resolve([...INDEX, indexNani]),
    searchPeople: () => Promise.reject(new Error('must not search: the page named him')),
    credits: (id) => Promise.resolve(id === NANI.id ? NANI_CREDITS : []),
  };
  const out = await pageOneCastSearch('Nani Telugu', [], { title: 'Nani', language: 'te' }, provider, [
    NANI,
    NANI_NAMESAKE,
  ]);
  assertEquals(out.ids, ['jersey-2019', 'eega-2012']);
});

Deno.test(
  '"Nani Telugu" with an unrelated film called Nani on the page: the indexed performer still answers',
  async () => {
    const requests: string[] = [];
    const provider: TitleCastProvider = {
      performers: () => Promise.resolve([...INDEX, NANI]),
      searchPeople: (name) => {
        requests.push(`search/person:${name}`);
        return Promise.resolve([NANI]);
      },
      credits: (id) => {
        requests.push(`person/${id}`);
        return Promise.resolve(id === NANI.id ? NANI_CREDITS : []);
      },
    };
    const out = await pageOneCastSearch(
      'Nani Telugu',
      [{ title: 'Nani', original_language: 'it', release_date: '2010-01-01' }],
      { title: 'Nani', language: 'te' },
      provider,
    );
    assertEquals(out.ids, ['jersey-2019', 'eega-2012']);
    assertEquals(requests, [`person/${NANI.id}`]);
  },
);

Deno.test(
  'a good title match in that language spends no speculative person search',
  async () => {
    const { provider, requests } = qualifiedStub([NANI]);
    const out = await pageOneCastSearch(
      'Nani Telugu',
      [{ title: 'Nani', original_language: 'te', release_date: '2004-05-14' }],
      { title: 'Nani', language: 'te' },
      provider,
    );
    assertEquals(out.ids, []);
    assertEquals(requests, []);
  },
);

Deno.test('a year works the same way, from the free index: "DiCaprio 2010"', async () => {
  const dated: Record<number, CreditedTitle[]> = {
    [DICAPRIO.id]: [
      acted('inception', 'Inception', { release_date: '2010-07-15', original_language: 'en' }),
      acted('shutter-island', 'Shutter Island', { release_date: '2010-02-14', original_language: 'en' }),
      acted('titanic-1997', 'Titanic', { release_date: '1997-11-18', original_language: 'en' }),
    ],
  };
  const requests: string[] = [];
  const provider: TitleCastProvider = {
    performers: () => Promise.resolve(INDEX),
    searchPeople: (name) => {
      requests.push(`search/person:${name}`);
      return Promise.resolve([]);
    },
    credits: (id) => Promise.resolve(dated[id] ?? []),
  };
  const out = await pageOneCastSearch('DiCaprio 2010', [], { title: 'DiCaprio', year: 2010 }, provider);
  assertEquals(out.ids, ['inception', 'shutter-island']);
  assertEquals(requests, []);
});

Deno.test(
  '"Don Shah Rukh Khan": the whole three-word name decides, and only Don (2006) is his "Don"',
  async () => {
    const SRK = person(35_742, 'Shah Rukh Khan', 9.5);
    const provider: TitleCastProvider = {
      performers: () => Promise.resolve([...INDEX, SRK, person(2, 'Khan', 0.5)]),
      searchPeople: () => Promise.reject(new Error('must not search: the index named him')),
      credits: (id) =>
        Promise.resolve(
          id === SRK.id
            ? [acted('don-2-2011', 'Don 2'), acted('don-2006', 'Don', { original_title: 'Don' }), acted('dilwale', 'Dilwale')]
            : [],
        ),
    };
    const out = await pageOneCastSearch('Don Shah Rukh Khan', [], null, provider);
    assertEquals(out.ids, ['don-2006']);
    assertEquals(out.title, 'don');
  },
);

Deno.test('without a qualifier the title + cast search is the one that runs', async () => {
  const { provider, requests } = stub({ cached: false });
  const out = await pageOneCastSearch('Happy Days Tamannaah', [], null, provider);
  assertEquals(out.ids, ['happy-days-2007']);
  assertEquals(requests, ['search/person:tamannaah', `person/${TAMANNAAH.id}`]);
});

Deno.test('language cues come from the same response the performers did, and nothing else', () => {
  const people = [person(1, 'Nani', 8), person(2, 'Nani', 3), person(3, 'Nobody', 1)];
  const out = withKnownLanguages(people, [
    { id: 1, known_for: [{ original_language: 'te' }, { original_language: 'te' }, { original_language: 'ta' }] },
    { id: 2, known_for: [{ original_language: null }] },
  ]);
  assertEquals(out.map((p) => p.known_languages ?? null), [['te', 'ta'], null, null]);
  assertEquals(out[0].name, 'Nani');
});
