import { assertEquals } from '@std/assert';

import type { CastSearchResult } from './normalize.ts';
import {
  castSplits,
  creditedAs,
  hasConvincingTitle,
  namesPerson,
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
