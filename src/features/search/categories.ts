import { HONEY } from '@/ui/tokens/wine';
import { editorial } from './editorial';
import { CANONICAL_GENRES, type CanonicalGenre } from '@/features/awards/genres';

/**
 * **Search's discovery shelves, as data** (§65.2 #03).
 *
 * Every shelf is a real catalogue rule or a curated list of provider ids, never a label on
 * provider popularity: nothing here claims anybody searched for anything. The rules live
 * apart from any screen so the new Search layout and any recovery layout read the same
 * shelves, and so a shelf is testable without drawing it.
 *
 * Curated ids are TMDB ids, resolved through the local catalogue by `(kind, tmdb_id)`. A
 * title the catalogue does not hold yet is left out rather than fetched: a shelf may be
 * shorter on a fresh install, and is never padded. The titles beside the ids are for
 * reviewers and tests only; nothing renders them.
 */

export type CuratedTitle = { kind: 'movie' | 'series'; tmdbId: number; title: string };

export type CategoryRule =
  /** The viewer's own titles watched more than once. Personal; may be empty. */
  | { kind: 'rewatches' }
  | { kind: 'activity'; id: string }
  /** Films whose runtime falls inside the bounds, most popular first. */
  | { kind: 'runtime'; minMinutes: number; maxMinutes: number }
  /** Series that are a single, short season: finishable in a weekend. */
  | { kind: 'weekend'; maxEpisodes: number }
  /** A fixed list, shown in its own order. */
  | { kind: 'curated'; titles: readonly CuratedTitle[] }
  /** A genre, both media, most popular first. */
  | { kind: 'genre'; genre: CanonicalGenre };

export type SearchCategory = {
  id: string;
  title: string;
  /** One line under the shelf's heading, and its accessibility hint. */
  description: string;
  backdropPath?: string;
  rule: CategoryRule;
  /**
   * For a personal shelf that can be empty: the shelf to offer in its place, so the row is
   * never a dead end (§65.2 #03: "explain the empty state or show another eligible category").
   */
  fallbackId?: string;
  /** What an empty personal shelf says. */
  emptyText?: string;
};

export const FOOD_CLASSICS: readonly CuratedTitle[] = [
  // The one series on a film shelf, kept first (B1225 catalogue checks).
  { kind: 'series', tmdbId: 136315, title: 'The Bear' },
  { kind: 'movie', tmdbId: 2062, title: 'Ratatouille' },
  { kind: 'movie', tmdbId: 212778, title: 'Chef' },
  { kind: 'movie', tmdbId: 11832, title: 'Babette\'s Feast' },
  { kind: 'movie', tmdbId: 11830, title: 'Tampopo' },
  { kind: 'movie', tmdbId: 593643, title: 'The Menu' },
  { kind: 'movie', tmdbId: 295964, title: 'Burnt' },
  { kind: 'movie', tmdbId: 787699, title: 'Wonka' },
  { kind: 'movie', tmdbId: 1151039, title: 'Nonnas' },
  { kind: 'movie', tmdbId: 208989, title: 'Final Recipe' },
  { kind: 'movie', tmdbId: 118, title: 'Charlie and the Chocolate Factory' },
  { kind: 'movie', tmdbId: 109451, title: 'Cloudy with a Chance of Meatballs 2' },
  { kind: 'movie', tmdbId: 513576, title: 'Always Be My Maybe' },
  { kind: 'movie', tmdbId: 1024452, title: 'French Girl' },
  { kind: 'movie', tmdbId: 1329016, title: 'Tony' },
  { kind: 'movie', tmdbId: 513083, title: 'Wine Country' },
  { kind: 'movie', tmdbId: 2295, title: 'Clerks II' },
  { kind: 'movie', tmdbId: 1493859, title: 'Pizza Movie' },
  { kind: 'movie', tmdbId: 13417, title: 'Kronk\'s New Groove' },
  { kind: 'movie', tmdbId: 1461490, title: 'Hershey' },
  { kind: 'movie', tmdbId: 12101, title: 'Soylent Green' },
];

export const DESERT_EPICS: readonly CuratedTitle[] = [
  { kind: 'movie', tmdbId: 947, title: 'Lawrence of Arabia' },
  { kind: 'movie', tmdbId: 438631, title: 'Dune' },
  { kind: 'movie', tmdbId: 693134, title: 'Dune: Part Two' },
  { kind: 'movie', tmdbId: 76341, title: 'Mad Max: Fury Road' },
  { kind: 'movie', tmdbId: 786892, title: 'Furiosa: A Mad Max Saga' },
  { kind: 'movie', tmdbId: 564, title: 'The Mummy' },
  { kind: 'movie', tmdbId: 6415, title: 'Three Kings' },
  { kind: 'movie', tmdbId: 409, title: 'The English Patient' },
  { kind: 'movie', tmdbId: 7345, title: 'There Will Be Blood' },
  { kind: 'movie', tmdbId: 9659, title: 'Mad Max' },
  { kind: 'movie', tmdbId: 8810, title: 'Mad Max 2' },
  { kind: 'movie', tmdbId: 9355, title: 'Mad Max Beyond Thunderdome' },
  { kind: 'movie', tmdbId: 286217, title: 'The Martian' },
  { kind: 'movie', tmdbId: 85, title: 'Raiders of the Lost Ark' },
  { kind: 'movie', tmdbId: 429, title: 'The Good, the Bad and the Ugly' },
  { kind: 'movie', tmdbId: 335, title: 'Once Upon a Time in the West' },
  { kind: 'movie', tmdbId: 655, title: 'Paris, Texas' },
  { kind: 'movie', tmdbId: 9837, title: 'The Prince of Egypt' },
  { kind: 'movie', tmdbId: 747188, title: 'Asteroid City' },
  { kind: 'movie', tmdbId: 2164, title: 'Stargate' },
];

export const ONE_LAST_JOB: readonly CuratedTitle[] = [
  { kind: 'movie', tmdbId: 161, title: 'Ocean\'s Eleven' },
  { kind: 'movie', tmdbId: 949, title: 'Heat' },
  { kind: 'movie', tmdbId: 388, title: 'Inside Man' },
  { kind: 'movie', tmdbId: 934, title: 'Rififi' },
  { kind: 'movie', tmdbId: 500, title: 'Reservoir Dogs' },
  { kind: 'movie', tmdbId: 23168, title: 'The Town' },
  { kind: 'movie', tmdbId: 338766, title: 'Hell or High Water' },
  { kind: 'movie', tmdbId: 27205, title: 'Inception' },
  { kind: 'movie', tmdbId: 1389, title: 'Out of Sight' },
  { kind: 'movie', tmdbId: 629, title: 'The Usual Suspects' },
  { kind: 'movie', tmdbId: 75656, title: 'Now You See Me' },
  { kind: 'movie', tmdbId: 163, title: 'Ocean\'s Twelve' },
  { kind: 'movie', tmdbId: 298, title: 'Ocean\'s Thirteen' },
  { kind: 'movie', tmdbId: 402900, title: 'Ocean\'s Eight' },
  { kind: 'movie', tmdbId: 629542, title: 'The Bad Guys' },
  { kind: 'movie', tmdbId: 102899, title: 'Ant-Man' },
  { kind: 'movie', tmdbId: 10315, title: 'Fantastic Mr. Fox' },
  { kind: 'movie', tmdbId: 11322, title: 'Public Enemies' },
  { kind: 'movie', tmdbId: 9679, title: 'Gone in Sixty Seconds' },
  { kind: 'movie', tmdbId: 475, title: 'Bonnie and Clyde' },
];

export const TIME_WARP: readonly CuratedTitle[] = [
  { kind: 'movie', tmdbId: 105, title: 'Back to the Future' },
  { kind: 'movie', tmdbId: 137, title: 'Groundhog Day' },
  { kind: 'movie', tmdbId: 137113, title: 'Edge of Tomorrow' },
  { kind: 'movie', tmdbId: 122906, title: 'About Time' },
  { kind: 'movie', tmdbId: 63, title: 'Twelve Monkeys' },
  { kind: 'movie', tmdbId: 59967, title: 'Looper' },
  { kind: 'movie', tmdbId: 14337, title: 'Primer' },
  { kind: 'movie', tmdbId: 141, title: 'Donnie Darko' },
  { kind: 'movie', tmdbId: 157336, title: 'Interstellar' },
  { kind: 'movie', tmdbId: 329865, title: 'Arrival' },
  { kind: 'movie', tmdbId: 218, title: 'The Terminator' },
  { kind: 'movie', tmdbId: 280, title: 'Terminator 2: Judgment Day' },
  { kind: 'movie', tmdbId: 165, title: 'Back to the Future Part II' },
  { kind: 'movie', tmdbId: 196, title: 'Back to the Future Part III' },
  { kind: 'movie', tmdbId: 1648, title: 'Bill & Ted\'s Excellent Adventure' },
  { kind: 'movie', tmdbId: 372058, title: 'Your Name.' },
  { kind: 'movie', tmdbId: 41154, title: 'Men in Black 3' },
  { kind: 'movie', tmdbId: 513310, title: 'Boss Level' },
  { kind: 'movie', tmdbId: 974931, title: 'Totally Killer' },
  { kind: 'movie', tmdbId: 588228, title: 'The Tomorrow War' },
];

export const AFTER_DARK: readonly CuratedTitle[] = [
  { kind: 'movie', tmdbId: 1538, title: 'Collateral' },
  { kind: 'movie', tmdbId: 64690, title: 'Drive' },
  { kind: 'movie', tmdbId: 242582, title: 'Nightcrawler' },
  { kind: 'movie', tmdbId: 103, title: 'Taxi Driver' },
  { kind: 'movie', tmdbId: 78, title: 'Blade Runner' },
  { kind: 'movie', tmdbId: 335984, title: 'Blade Runner 2049' },
  { kind: 'movie', tmdbId: 153, title: 'Lost in Translation' },
  { kind: 'movie', tmdbId: 843, title: 'In the Mood for Love' },
  { kind: 'movie', tmdbId: 59436, title: 'Midnight in Paris' },
  { kind: 'movie', tmdbId: 345, title: 'Eyes Wide Shut' },
  { kind: 'movie', tmdbId: 9495, title: 'The Crow' },
  { kind: 'movie', tmdbId: 2118, title: 'L.A. Confidential' },
  { kind: 'movie', tmdbId: 524, title: 'Casino' },
  { kind: 'movie', tmdbId: 824, title: 'Moulin Rouge!' },
  { kind: 'movie', tmdbId: 793, title: 'Blue Velvet' },
  { kind: 'movie', tmdbId: 5236, title: 'Kiss Kiss Bang Bang' },
  { kind: 'movie', tmdbId: 505600, title: 'Booksmart' },
  { kind: 'movie', tmdbId: 238636, title: 'The Purge: Anarchy' },
  { kind: 'movie', tmdbId: 306947, title: 'The Invitation' },
  { kind: 'movie', tmdbId: 680, title: 'Pulp Fiction' },
];

/**
 * Canonical catalogue used by links and artwork. Search rotates the display order once
 * per launch, keeping it stable while typing and after returning from a title. There is no
 * language shelf; language is a search cue, not a category.
 */
export const SEARCH_CATEGORIES: readonly SearchCategory[] = HONEY ? editorial : [
  {
    id: 'on-repeat',
    title: 'On Repeat',
    description: 'Titles you have watched more than once',
    rule: { kind: 'rewatches' },
    fallbackId: 'under-100',
    emptyText: 'Log a rewatch and it will show up here.',
  },
  {
    id: 'weekend-binge',
    title: 'Weekend Binge',
    description: 'One short season, start to finish',
    rule: { kind: 'weekend', maxEpisodes: 10 },
  },
  {
    id: 'under-100',
    title: 'Under 100 Minutes',
    description: 'Films you can fit into an evening',
    rule: { kind: 'runtime', minMinutes: 60, maxMinutes: 99 },
  },
  {
    id: 'desert-epics',
    title: 'Desert Epics',
    description: 'Sand, scale and long horizons',
    rule: { kind: 'curated', titles: DESERT_EPICS },
  },
  {
    id: 'food-classics',
    title: 'Food Classics',
    description: 'Kitchens, cooks and great meals',
    rule: { kind: 'curated', titles: FOOD_CLASSICS },
  },
  {
    id: 'one-last-job',
    title: 'One Last Job',
    description: 'Heists, getaways and plans that go sideways',
    rule: { kind: 'curated', titles: ONE_LAST_JOB },
  },
  {
    id: 'time-warp',
    title: 'Time Warp',
    description: 'Time loops, paradoxes and second chances',
    rule: { kind: 'curated', titles: TIME_WARP },
  },
  {
    id: 'after-dark',
    title: 'After Dark',
    description: 'Neon streets, late shifts and long nights',
    rule: { kind: 'curated', titles: AFTER_DARK },
  },
];

/** Browse genres: a fixed list, never reordered by anything the reader does. */
export const BROWSE_GENRES: readonly CanonicalGenre[] = [
  'Action',
  'Comedy',
  'Drama',
  'Science Fiction',
  'Horror',
  'Thriller',
  'Romance',
  'Animation',
  'Crime',
  'Mystery',
  'Documentary',
  'Fantasy',
];

export const genreCategory = (genre: CanonicalGenre): SearchCategory => ({
  id: `genre:${genre}`,
  title: genre,
  description: `${genre} films and series`,
  rule: { kind: 'genre', genre },
});

export function categoryById(id: string): SearchCategory | null {
  if (id.startsWith('genre:')) {
    const genre = CANONICAL_GENRES.find((name) => name === id.slice('genre:'.length));
    return genre ? genreCategory(genre) : null;
  }
  return SEARCH_CATEGORIES.find((category) => category.id === id) ?? null;
}
