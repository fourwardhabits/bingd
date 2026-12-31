import { movieRun } from '../movie-runs';

export type Kind = 'movie' | 'series';
export type Option = {
  id: string;
  // Search results and drafts saved before the ID-based catalog may omit this.
  tmdb_id?: number;
  title: string;
  release_date: string | null;
  poster_path: string | null;
  genres: string[] | null;
  original_language?: string | null;
};
export const label = (kind: Kind, n: number) =>
  (kind === 'movie' ? 'movie' : 'TV show') + (n === 1 ? '' : 's');

// TMDB IDs are scoped to one medium. A title, translation or remake must
// never claim another work’s slot. Missing starters simply drop out.
export const anchors: Record<Kind, readonly number[]> = {
  movie: [
    155, // The Dark Knight (2008)
    808, // Shrek (2001)
    597, // Titanic (1997)
    346698, // Barbie (2023)
    18785, // The Hangover (2009)
    27205, // Inception (2010)
    12, // Finding Nemo (2003)
    24428, // The Avengers (2012)
    10625, // Mean Girls (2004)
    329, // Jurassic Park (1993)
    419430, // Get Out (2017)
    13, // Forrest Gump (1994)
    8587, // The Lion King (1994)
    603, // The Matrix (1999)
    771, // Home Alone (1990)
    557, // Spider-Man (2002)
    350, // The Devil Wears Prada (2006)
    157336, // Interstellar (2014)
    862, // Toy Story (1995)
    19995, // Avatar (2009)
    278, // The Shawshank Redemption (1994)
    109445, // Frozen (2013)
    70160, // The Hunger Games (2012)
    361743, // Top Gun: Maverick (2022)
    22, // Pirates of the Caribbean: The Curse of the Black Pearl (2003)
    14160, // Up (2009)
    55721, // Bridesmaids (2011)
    238, // The Godfather (1972)
    1726, // Iron Man (2008)
    872585, // Oppenheimer (2023)
    671, // Harry Potter and the Philosopher's Stone (2001)
    120, // The Lord of the Rings: The Fellowship of the Ring (2001)
    2062, // Ratatouille (2007)
    1422, // The Departed (2006)
    11036, // The Notebook (2004)
    98, // Gladiator (2000)
    105, // Back to the Future (1985)
    9806, // The Incredibles (2004)
    578, // Jaws (1975)
    496243, // Parasite (2019)
    293660, // Deadpool (2016)
    37799, // The Social Network (2010)
    277834, // Moana (2016)
    680, // Pulp Fiction (1994)
    106646, // The Wolf of Wall Street (2013)
    438631, // Dune (2021)
    274, // The Silence of the Lambs (1991)
    9603, // Clueless (1995)
    10191, // How to Train Your Dragon (2010)
    37165, // The Truman Show (1998)
    284054, // Black Panther (2018)
    114, // Pretty Woman (1990)
    585, // Monsters, Inc. (2001)
    745, // The Sixth Sense (1999)
    546554, // Knives Out (2019)
    550, // Fight Club (1999)
    313369, // La La Land (2016)
    138843, // The Conjuring (2013)
    11, // Star Wars (1977)
    414906, // The Batman (2022)
  ],
  series: [
    1668, // Friends (1994)
    1396, // Breaking Bad (2008)
    66732, // Stranger Things (2016)
    2316, // The Office (2005)
    1399, // Game of Thrones (2011)
    456, // The Simpsons (1989)
    1416, // Grey's Anatomy (2005)
    1418, // The Big Bang Theory (2007)
    93405, // Squid Game (2021)
    1421, // Modern Family (2009)
    1402, // The Walking Dead (2010)
    246, // Avatar: The Last Airbender (2005)
    1100, // How I Met Your Mother (2005)
    100088, // The Last of Us (2023)
    4586, // Gilmore Girls (2000)
    42009, // Black Mirror (2011)
    82856, // The Mandalorian (2019)
    48891, // Brooklyn Nine-Nine (2013)
    19885, // Sherlock (2010)
    76479, // The Boys (2019)
    387, // SpongeBob SquarePants (1999)
    119051, // Wednesday (2022)
    4607, // Lost (2004)
    1398, // The Sopranos (1999)
    1408, // House (2004)
    8592, // Parks and Recreation (2009)
    60059, // Better Call Saul (2015)
    1395, // Gossip Girl (2007)
    2190, // South Park (1997)
    136315, // The Bear (2022)
    18165, // The Vampire Diaries (2009)
    1405, // Dexter (2006)
    1400, // Seinfeld (1989)
    87739, // The Queen's Gambit (2020)
    60625, // Rick and Morty (2013)
    65494, // The Crown (2016)
    4087, // The X-Files (1993)
    66573, // The Good Place (2016)
    1434, // Family Guy (1999)
    1438, // The Wire (2002)
    37680, // Suits (2011)
    71912, // The Witcher (2019)
    111803, // The White Lotus (2021)
    60574, // Peaky Blinders (2013)
    1429, // Attack on Titan (2013)
    2288, // Prison Break (2005)
    94997, // House of the Dragon (2022)
    194764, // The Penguin (2024)
    97546, // Ted Lasso (2020)
    91239, // Bridgerton (2020)
    1104, // Mad Men (2007)
    37854, // One Piece (1999)
    1622, // Supernatural (2005)
    87108, // Chernobyl (2019)
    60735, // The Flash (2014)
    57243, // Doctor Who (2005)
    688, // The West Wing (1999)
    615, // Futurama (1999)
    95396, // Severance (2022)
    71446, // Money Heist (2017)
  ],
};

export function broad(kind: Kind, rows: Option[]) {
  const unique = [...new Map(rows.map((r) => [r.id, r])).values()];
  const groups: Option[][] = Array.from({ length: 5 }, () => []);
  const starters = new Map<number, Option>();
  for (const row of unique) {
    if (row.tmdb_id != null && anchors[kind].includes(row.tmdb_id)) {
      starters.set(row.tmdb_id, row);
      continue;
    }
    const year = Number(row.release_date?.slice(0, 4));
    groups[year >= 2020 ? 0 : year >= 2010 ? 1 : year >= 2000 ? 2 : year >= 1990 ? 3 : 4]!.push(
      row,
    );
  }
  const lead: Option[] = [];
  for (const id of anchors[kind]) {
    const item = starters.get(id);
    if (item) lead.push(item);
  }
  while (groups.some((g) => g.length)) {
    for (const i of [1, 0, 2, 3, 1, 0, 2, 4, 1, 0, 2, 3]) {
      const item = groups[i]!.shift();
      if (item) lead.push(item);
    }
  }
  return lead;
}
export type Signal = { year: number | null; genres: string[]; language?: string | null };
export const signal = (t: Option): Signal => ({
  year: Number(t.release_date?.slice(0, 4)) || null,
  genres: t.genres ?? [],
  language: t.original_language,
});
const tags = (s: Signal) => [
  ...s.genres.map((g) => g + '-' + Math.floor((s.year || 0) / 10)),
  ...(s.language ? ['lang:' + s.language] : []),
];
type Context = {
  kind: Kind;
  catalog: readonly Option[];
  seen: ReadonlySet<string>;
  picks: readonly Option[];
  drawn: readonly Option[];
};

// Work only with the eligible, undrawn pool. Resolve search picks and older
// drafts by bingd ID. A previously offered, unpicked sibling ends this nudge.
function companions(pool: Option[], context?: Context) {
  if (!context || context.kind !== 'movie') return [];
  const { catalog, seen, picks, drawn } = context;
  if (!picks.length && !seen.size) return [];
  const selected = new Set(picks.map((p) => p.id));
  const known = new Map(catalog.map((t) => [t.id, t.tmdb_id]));
  const available = new Map<number, Option>();
  for (const t of pool) {
    if (t.tmdb_id && !selected.has(t.id) && !seen.has(t.id)) available.set(t.tmdb_id, t);
  }
  const considered = new Set<readonly number[]>();
  for (const item of drawn) {
    const run = movieRun(item.tmdb_id);
    if (run && !selected.has(item.id) && !seen.has(item.id)) considered.add(run);
  }
  const seeds = [
    ...picks.slice().reverse().map((p) => p.tmdb_id ?? known.get(p.id)),
    ...Array.from(seen, (id) => known.get(id)),
  ];
  for (const seed of seeds) {
    const run = movieRun(seed);
    if (!run || considered.has(run)) continue;
    considered.add(run);
    const matches = run.flatMap((id) => available.get(id) ?? []);
    if (matches.length) return matches.slice(0, 2);
  }
  return [];
}

export function nextBatch(pool: Option[], evidence: Signal[], adaptive = true, context?: Context) {
  const pair = companions(pool, context);
  const rest = pair.length ? pool.filter((t) => !pair.includes(t)) : pool;
  const page = mix(rest, evidence, adaptive, pair.length);
  if (pair.length) page.splice(3, 0, ...pair);
  return page;
}

function mix(pool: Option[], evidence: Signal[], adaptive: boolean, reserved: number) {
  const size = 24 - reserved;
  if (!adaptive || evidence.length < 3 || pool.length <= size) return pool.slice(0, size);
  const weight = new Map<string, number>();
  for (const s of evidence) for (const t of tags(s)) weight.set(t, (weight.get(t) ?? 0) + 1);
  const frequency = new Map<string, number>();
  for (const s of pool)
    for (const t of tags(signal(s))) frequency.set(t, (frequency.get(t) ?? 0) + 1);
  const score = (s: Option) =>
    Math.max(
      0,
      ...tags(signal(s)).map((t) => {
        const hits = weight.get(t) ?? 0;
        return hits < 3 ? 0 : hits / evidence.length - (frequency.get(t) ?? 0) / pool.length;
      }),
    );
  const promoted = pool
    .slice(size)
    .map((item) => ({ item, score: score(item) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 6 - reserved);
  const result = pool.slice(0, size - promoted.length);
  promoted.forEach(({ item }, i) => result.splice(i * 4 + 2, 0, item));
  return result;
}
