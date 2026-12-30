import { CANONICAL_GENRES, type CanonicalGenre } from '@/features/awards/genres';

/**
 * **A typed genre, however it is spelled** (§65.2 #03, Search requirements).
 *
 * `sci fi`, `sci-fi`, `scifi` and `science fiction` are one request, and Search has to answer
 * them the same way. The title search is unchanged — it still matches titles by their words —
 * and this sits beside it: when the whole query names a genre, the screen can offer that
 * genre's shelf, and every spelling offers the same one.
 *
 * Deliberately whole-query only. "Sci-fi classics" or "the war" are title searches, and a
 * genre row would be noise there; "western" alone is both a genre and a word in titles, and
 * gets the title results it always got plus the shelf.
 *
 * Keys are compacted: lower case, accents stripped, every non-letter removed. That one rule
 * is what makes the hyphen, the space and no space agree.
 */
const ALIASES: Record<string, CanonicalGenre> = {
  scifi: 'Science Fiction',
  sciencefiction: 'Science Fiction',
  romcom: 'Romance',
  romcoms: 'Romance',
  romantic: 'Romance',
  animated: 'Animation',
  cartoons: 'Animation',
  comedies: 'Comedy',
  documentaries: 'Documentary',
  docs: 'Documentary',
  historical: 'History',
  musical: 'Music',
  musicals: 'Music',
  whodunit: 'Mystery',
  whodunnit: 'Mystery',
  thrillers: 'Thriller',
  westerns: 'Western',
  horrors: 'Horror',
  dramas: 'Drama',
  fantasies: 'Fantasy',
  mysteries: 'Mystery',
  actionmovies: 'Action',
  warmovies: 'War',
};

/** The comparison form: lower case, no accents, letters and digits only. */
export function compactGenreKey(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

const CANONICAL_BY_KEY = new Map<string, CanonicalGenre>(
  CANONICAL_GENRES.map((genre) => [compactGenreKey(genre), genre]),
);

/**
 * The canonical genre a whole query names, or null. Trailing "movies", "films", "shows" or
 * "series" are allowed ("horror movies", "sci-fi shows"); anything else is a title search.
 */
export function genreForQuery(query: string): CanonicalGenre | null {
  const words = query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return null;
  const tail = words[words.length - 1];
  const stem =
    words.length > 1 && tail && /^(movies?|films?|shows?|series|tv)$/.test(tail)
      ? words.slice(0, -1)
      : words;
  const key = compactGenreKey(stem.join(' '));
  if (key.length < 3) return null;
  // Own entries only: `ALIASES` is a plain object, so `ALIASES[key]` alone answered a
  // search for "constructor" with `Object` itself (L1j).
  return (
    CANONICAL_BY_KEY.get(key) ?? (Object.hasOwn(ALIASES, key) ? ALIASES[key] : null) ?? null
  );
}

/**
 * The stored labels a genre is filed under, for a server-side overlap read.
 *
 * `media_items.genres` holds two vocabularies at once (see `awards/genres.ts`): TMDB's names,
 * including the TV pairs, and the Wikidata seed's lower-case "… film" phrases. The read asks
 * for any of these; the caller then keeps only rows `canonicalGenres` agrees with, so a label
 * missing here can only make a shelf shorter, never wrong.
 */
const STORED_LABELS: Record<CanonicalGenre, string[]> = {
  Action: ['Action', 'Action & Adventure', 'action film'],
  Adventure: ['Adventure', 'Action & Adventure', 'adventure film'],
  Animation: ['Animation', 'animated film', 'anime'],
  Comedy: ['Comedy', 'comedy film', 'romantic comedy film', 'comedy-drama'],
  Crime: ['Crime', 'crime film', 'heist film', 'gangster film'],
  Documentary: ['Documentary', 'documentary film'],
  Drama: ['Drama', 'drama film', 'comedy-drama'],
  Family: ['Family', 'family film', "children's film"],
  Fantasy: ['Fantasy', 'Sci-Fi & Fantasy', 'fantasy film'],
  History: ['History', 'historical film', 'biographical film', 'period drama'],
  Horror: ['Horror', 'horror film', 'slasher film'],
  Music: ['Music', 'musical film', 'concert film'],
  Mystery: ['Mystery', 'mystery film', 'detective film'],
  Romance: ['Romance', 'romance film', 'romantic comedy film'],
  'Science Fiction': ['Science Fiction', 'Sci-Fi & Fantasy', 'science fiction film'],
  Thriller: ['Thriller', 'thriller film', 'neo-noir'],
  War: ['War', 'War & Politics', 'war film'],
  Western: ['Western', 'western film'],
};

export function storedLabelsFor(genre: CanonicalGenre): string[] {
  return STORED_LABELS[genre];
}
