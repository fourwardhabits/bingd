// Curated movie TMDB IDs, in release order. Each row follows one continuity.
// The first movie ID gives the group a stable key. No title or TV ID is evidence.
// Keep this small and local so a tap never needs a provider or database request.
export const movieRuns: readonly (readonly number[])[] = [
  [272, 155, 49026], // Dark Knight
  [808, 809, 810, 10192], // Shrek
  [18785, 45243, 109439], // Hangover
  [12, 127380], // Nemo
  [24428, 99861, 299536, 299534], // Avengers
  [329, 330, 331], // Jurassic Park
  [135397, 351286, 507086, 1234821], // Jurassic World
  [603, 604, 605, 624860], // Matrix
  [771, 772], // Home Alone
  [557, 558, 559], // Spider-Man (Raimi)
  [1930, 102382], // Spider-Man (Webb)
  [315635, 429617, 634649], // Spider-Man (Watts)
  [324857, 569094], // Spider-Verse
  [862, 863, 10193, 301528, 1084244], // Toy Story
  [19995, 76600, 83533], // Avatar
  [109445, 330457], // Frozen
  [70160, 101299, 131631, 131634], // Hunger Games
  [744, 361743], // Top Gun
  [22, 58, 285, 1865, 166426], // Pirates of the Caribbean
  [238, 240, 242], // Godfather
  [1726, 10138, 68721], // Iron Man
  [671, 672, 673, 674, 675, 767, 12444, 12445], // Harry Potter
  [120, 121, 122], // Lord of the Rings
  [49051, 57158, 122917], // Hobbit
  [98, 558449], // Gladiator
  [105, 165, 196], // Back to the Future
  [9806, 260513], // Incredibles
  [578, 579], // Jaws
  [293660, 383498, 533535], // Deadpool
  [277834, 1241982], // Moana
  [438631, 693134], // Dune (Villeneuve)
  [10191, 82702, 166428], // How to Train Your Dragon (animated)
  [284054, 505642], // Black Panther
  [585, 62211], // Monsters Inc.
  [546554, 661374, 812583], // Knives Out
  [138843, 259693, 423108, 1038392], // Conjuring
  [11, 1891, 1892], // Star Wars (original trilogy)
  [1893, 1894, 1895], // Star Wars (prequel trilogy)
  [140607, 181808, 181812], // Star Wars (sequel trilogy)
  [245891, 324552, 458156, 603692], // John Wick
  [954, 955, 956, 56292, 177677, 353081, 575264, 575265], // Mission Impossible
  [268, 364], // Batman (Burton)
  [150540, 1022789], // Inside Out
  [218, 280, 296], // Terminator
  [348, 679, 8077, 8078], // Alien
  [920, 49013, 260514], // Cars
  [9502, 49444, 140300], // Kung Fu Panda
  [20352, 93456, 324852, 519182], // Despicable Me
  [211672, 438148], // Minions
  [116149, 346648, 516729], // Paddington
  [118340, 283995, 447365], // Guardians of the Galaxy
  [10195, 76338, 284053, 616037], // Thor
  [1771, 100402, 271110], // Captain America
  [9799, 584, 9615, 13804, 51497, 82992, 168259, 337339, 385128, 385687], // Fast and Furious
  [8966, 18239, 24021, 50619, 50620], // Twilight
  [161, 163, 298], // Ocean’s Eleven
  [2501, 2502, 2503, 324668], // Bourne
  [9659, 8810, 9355, 76341], // Mad Max
  [4232, 4233, 4234, 41446, 646385, 934433], // Scream
  [346364, 474350], // It (Muschietti)
  [447332, 520763], // A Quiet Place
  [1366, 1367, 1374, 1246], // Rocky
  [312221, 480530, 677179], // Creed
  [85, 87, 89, 217, 335977], // Indiana Jones
  [562, 1572, 1571], // Die Hard
  [564, 1734, 1735], // The Mummy (Fraser)
  [607, 608, 41154], // Men in Black
  [1593, 18360, 181533], // Night at the Museum
  [425, 950, 8355, 57800, 278154], // Ice Age
  [269149, 1084242], // Zootopia
  [350, 1314481], // The Devil Wears Prada
];

const byMovie = new Map<number, readonly number[]>();
for (const run of movieRuns) {
  for (const id of run) byMovie.set(id, run);
}

export function movieRun(id?: number | null) {
  return id == null ? undefined : byMovie.get(id);
}
