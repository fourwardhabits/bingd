/**
 * Recall for an untagged regional film, in either order opened (B403Q, staging repro on
 * 944c24b).
 *
 * **Reported facts, from the founder's live run:** MAD (TMDB 1187075) has no keywords,
 * genres 35|10749|18 and the overview quoted below; the OR-genre leg in Telugu returned the
 * epics (RRR, Baahubali, Eega, Devara); Happy Days' keywords are 6054 friendship, 3616
 * college and 14534 relationship, and its Telugu keyword leg returned Oopiri, Happy Days,
 * Ee Nagaraniki Emaindi? and Sye, never MAD, because MAD is untagged.
 *
 * **Everything else is synthetic** (9_xxx_xxx ids, every other overview, every rank), and is
 * marked so. Whether the rules pick good films live is the eval's question.
 */
import { assert, assertEquals } from '@std/assert';

import { fillTitleBlend, type BlendEntry, type BlendProvider, type BlendSignals } from './similar-title.ts';

const COMEDY = 35;
const ROMANCE = 10749;
const DRAMA = 18;
const ACTION = 28;

const MAD_ID = 1_187_075;
const MAD_OVERVIEW =
  'Set in an engineering college and revolves around the antics of the students there, primarily the boys, who get a kick out of torturing the hostel warden.';
const HAPPY_DAYS_ID = 9_000_002; // synthetic id
// Synthetic overview, written for this test.
const HAPPY_DAYS_OVERVIEW = 'Eight friends join an engineering college and share four years of classes, love and rivalry.';

const film = (id: number, title: string, genre_ids: number[], original_language: string, overview: string): BlendEntry => ({
  id,
  title,
  genre_ids,
  original_language,
  overview,
});

const MAD = film(MAD_ID, 'MAD', [COMEDY, ROMANCE, DRAMA], 'te', MAD_OVERVIEW);
const HAPPY_DAYS = film(HAPPY_DAYS_ID, 'Happy Days', [DRAMA, ROMANCE, COMEDY], 'te', HAPPY_DAYS_OVERVIEW);

// Synthetic stand-ins with the reported titles' shapes; overviews are synthetic.
const EPICS = [
  film(9_100_001, 'RRR', [ACTION, DRAMA], 'te', 'Two revolutionaries fight the colonial empire.'),
  film(9_100_002, 'Baahubali', [ACTION, DRAMA], 'te', 'A prince claims his kingdom from a tyrant.'),
  film(9_100_003, 'Eega', [ACTION, COMEDY], 'te', 'A murdered man returns as a housefly for revenge.'),
  film(9_100_004, 'Devara', [ACTION, DRAMA], 'te', 'A coastal strongman rules the sea smugglers.'),
];
const TELUGU_KEYWORDED = [
  film(9_200_001, 'Oopiri', [DRAMA, COMEDY], 'te', 'A paralysed billionaire hires an ex-convict as his caretaker.'),
  film(9_200_003, 'Ee Nagaraniki Emaindi?', [COMEDY, DRAMA], 'te', 'Four friends reunite to shoot a short film.'),
  film(9_200_004, 'Sye', [ACTION, DRAMA], 'te', 'Rival student gangs settle a land dispute through a rugby match.'),
];
/** Same-language films of all three genres, most voted first (synthetic). */
const TELUGU_ROMCOM_DRAMA = Array.from({ length: 12 }, (_, i) =>
  film(9_300_000 + i, `Telugu romance ${i}`, [COMEDY, ROMANCE, DRAMA], 'te', 'A wedding planner falls for the groom.'),
);
/** English co-occurrence noise: what MAD's top six were (synthetic). */
const ENGLISH = Array.from({ length: 20 }, (_, i) =>
  film(9_400_000 + i, `English ${i}`, [COMEDY, ROMANCE], 'en', 'A New York holiday romance between a baker and a lawyer.'),
);
/**
 * Worldwide keyword results: English films tagged with the same themes, and two of the noise
 * films besides (synthetic).
 */
const ENGLISH_THEMED = [
  ...ENGLISH.slice(0, 2),
  ...Array.from({ length: 6 }, (_, i) =>
    film(9_500_000 + i, `English campus ${i}`, [COMEDY, DRAMA], 'en', 'Roommates at an Ivy League school throw one last party.'),
  ),
];

type World = {
  keywords: { id: number; name: string }[];
  overview: string;
  genres: number[];
  self: BlendEntry;
  catalogue?: BlendEntry[];
  language?: string;
  recommendations?: BlendEntry[];
};

function world(w: World) {
  const calls: Record<string, string>[] = [];
  const catalogueAsks: unknown[] = [];
  const p: BlendProvider<BlendEntry> = {
    kind: 'movie',
    titleSignals: () =>
      Promise.resolve({
        id: w.self.id,
        original_language: w.language ?? 'te',
        overview: w.overview,
        genres: w.genres.map((id) => ({ id })),
        keywords: { keywords: w.keywords },
        recommendations: { results: w.recommendations ?? ENGLISH },
        similar: { results: ENGLISH.slice(4, 14) },
      } satisfies BlendSignals<BlendEntry>),
    discover: (filters) => {
      calls.push(filters);
      const te = filters.with_original_language === 'te';
      const genres = filters.with_genres ?? '';
      const keywords = (filters.with_keywords ?? '').split('|');
      if (te && genres.includes('|')) return Promise.resolve({ results: EPICS }); // the broad OR
      // The intersection: films of every one of the source's genres.
      if (te && genres.includes(',')) return Promise.resolve({ results: [...TELUGU_ROMCOM_DRAMA, MAD] });
      // Telugu films tagged college or friendship: Happy Days is tagged, MAD is not.
      if (te && (keywords.includes('3616') || keywords.includes('6054'))) {
        return Promise.resolve({ results: [TELUGU_KEYWORDED[0], HAPPY_DAYS, ...TELUGU_KEYWORDED.slice(1)] });
      }
      return Promise.resolve({ results: ENGLISH_THEMED });
    },
    ...(w.catalogue
      ? {
          catalogue: (ask: unknown) => {
            catalogueAsks.push(ask);
            return Promise.resolve(w.catalogue!);
          },
        }
      : {}),
  };
  return { p, calls, catalogueAsks };
}

const rank = (entries: { id: number }[], id: number) => entries.findIndex((e) => e.id === id) + 1;

Deno.test('MAD opened first (no keywords): its synopsis finds the college films of its language; Happy Days in six', async () => {
  const { p, calls } = world({ keywords: [], overview: MAD_OVERVIEW, genres: [COMEDY, ROMANCE, DRAMA], self: MAD });
  const { entries } = await fillTitleBlend(MAD_ID, p);
  assert(calls.length <= 2, `${calls.length} discover calls`);
  assert(calls.some((c) => c.with_original_language === 'te' && c.with_keywords?.split('|').includes('3616')), JSON.stringify(calls));
  assert(!calls.some((c) => c.with_genres?.includes('|')), 'no broad OR of genres');
  const at = rank(entries, HAPPY_DAYS_ID);
  assert(at >= 1 && at <= 6, `Happy Days at ${at}`);
});

Deno.test('Happy Days opened first: the untagged MAD comes from the catalogue by its synopsis, in six', async () => {
  const { p, calls, catalogueAsks } = world({
    keywords: [{ id: 6054, name: 'friendship' }, { id: 3616, name: 'college' }, { id: 14534, name: 'relationship' }],
    overview: HAPPY_DAYS_OVERVIEW,
    genres: [DRAMA, ROMANCE, COMEDY],
    self: HAPPY_DAYS,
    catalogue: [MAD],
  });
  const { entries } = await fillTitleBlend(HAPPY_DAYS_ID, p);
  assert(calls.length <= 2);
  assertEquals(catalogueAsks.length, 1);
  const at = rank(entries, MAD_ID);
  assert(at >= 1 && at <= 6, `MAD at ${at}`);
});

Deno.test('the genre leg asks for the source\'s genres together, in its own order, inside its language', async () => {
  const { p, calls } = world({ keywords: [], overview: MAD_OVERVIEW, genres: [COMEDY, ROMANCE, DRAMA], self: MAD });
  await fillTitleBlend(MAD_ID, p);
  assert(calls.some((c) => c.with_genres === '35,10749,18' && c.with_original_language === 'te'), JSON.stringify(calls));
});

Deno.test('a synopsis naming no topic adds no keyword: the plan is the genres alone', async () => {
  const { p, calls } = world({ keywords: [], overview: 'A coastal strongman rules the sea smugglers.', genres: [ACTION, DRAMA], self: MAD });
  await fillTitleBlend(MAD_ID, p);
  assertEquals(calls, [{ with_genres: '28,18', with_original_language: 'te' }]);
});

Deno.test('TMDB\'s own lists already in the source\'s language: the catalogue is never asked', async () => {
  const sameLanguage = TELUGU_ROMCOM_DRAMA.slice(0, 8);
  const { p, catalogueAsks } = world({
    keywords: [],
    overview: MAD_OVERVIEW,
    genres: [COMEDY, ROMANCE, DRAMA],
    self: MAD,
    catalogue: [HAPPY_DAYS],
    recommendations: sameLanguage,
  });
  await fillTitleBlend(MAD_ID, p);
  assertEquals(catalogueAsks.length, 0);
});

Deno.test('the catalogue is asked for the source\'s language and its distinctive synopsis words only', async () => {
  const { p, catalogueAsks } = world({ keywords: [], overview: MAD_OVERVIEW, genres: [COMEDY, ROMANCE, DRAMA], self: MAD, catalogue: [] });
  await fillTitleBlend(MAD_ID, p);
  const ask = catalogueAsks[0] as { language: string; terms: string[] };
  assertEquals(ask.language, 'te');
  assert(ask.terms.includes('college') && ask.terms.includes('engineering'), JSON.stringify(ask.terms));
  assert(!ask.terms.includes('there') && !ask.terms.includes('the'), JSON.stringify(ask.terms));
  assert(ask.terms.length <= 8);
});

Deno.test('the catalogue is free and best-effort: its failure changes nothing else', async () => {
  const { p } = world({ keywords: [], overview: MAD_OVERVIEW, genres: [COMEDY, ROMANCE, DRAMA], self: MAD, catalogue: [] });
  const failing = { ...p, catalogue: () => Promise.reject(new Error('db down')) };
  const { entries } = await fillTitleBlend(MAD_ID, failing);
  assert(rank(entries, HAPPY_DAYS_ID) >= 1);
});
