export type Kind = 'movie' | 'series';
export type Option = {
  id: string;
  title: string;
  release_date: string | null;
  poster_path: string | null;
  genres: string[] | null;
  original_language?: string | null;
};
export const label = (kind: Kind, n: number) =>
  (kind === 'movie' ? 'movie' : 'TV show') + (n === 1 ? '' : 's');

// A deliberately mixed opening. Search and the tail use the same catalog as
// the rest of the app. Missing titles drop out without a provider request.
export const anchors: Record<Kind, string[]> = {
  movie:
    "The Dark Knight|Shrek|Titanic|Barbie|The Hangover|Inception|Finding Nemo|The Avengers|Mean Girls|Jurassic Park|Get Out|Forrest Gump|The Lion King|The Matrix|Home Alone|Spider-Man|The Devil Wears Prada|Interstellar|Toy Story|Avatar|The Shawshank Redemption|Frozen|The Hunger Games|Top Gun: Maverick|Pirates of the Caribbean: The Curse of the Black Pearl|Up|Bridesmaids|The Godfather|Iron Man|Oppenheimer|Harry Potter and the Philosopher's Stone|The Lord of the Rings: The Fellowship of the Ring|Ratatouille|The Departed|The Notebook|Gladiator|Back to the Future|The Incredibles|Jaws|Parasite|Deadpool|The Social Network|Moana|Pulp Fiction|The Wolf of Wall Street|Dune|The Silence of the Lambs|Clueless|How to Train Your Dragon|The Truman Show|Black Panther|Pretty Woman|Monsters, Inc.|The Sixth Sense|Knives Out|Fight Club|La La Land|The Conjuring|Star Wars|The Batman".split(
      '|',
    ),
  series:
    "Friends|Breaking Bad|Stranger Things|The Office|Game of Thrones|The Simpsons|Grey's Anatomy|The Big Bang Theory|Squid Game|Modern Family|The Walking Dead|Avatar: The Last Airbender|How I Met Your Mother|The Last of Us|Gilmore Girls|Black Mirror|The Mandalorian|Brooklyn Nine-Nine|Sherlock|The Boys|SpongeBob SquarePants|Wednesday|Lost|The Sopranos|House|Parks and Recreation|Better Call Saul|Gossip Girl|South Park|The Bear|The Vampire Diaries|Dexter|Seinfeld|The Queen's Gambit|Rick and Morty|The Crown|The X-Files|The Good Place|Family Guy|The Wire|Suits|The Witcher|The White Lotus|Peaky Blinders|Attack on Titan|Prison Break|House of the Dragon|The Penguin|Ted Lasso|Bridgerton|Mad Men|One Piece|Supernatural|Chernobyl|The Flash|Doctor Who|The West Wing|Futurama|Severance|Money Heist".split(
      '|',
    ),
};

export function broad(kind: Kind, rows: Option[]) {
  const unique = [...new Map(rows.map((r) => [r.id, r])).values()];
  const groups: Option[][] = Array.from({ length: 5 }, () => []);
  const lead: Option[] = [];
  const names = new Set<string>();
  for (const row of unique) {
    if (anchors[kind].includes(row.title) && !names.has(row.title)) {
      names.add(row.title);
      lead.push(row);
      continue;
    }
    const year = Number(row.release_date?.slice(0, 4));
    groups[year >= 2020 ? 0 : year >= 2010 ? 1 : year >= 2000 ? 2 : year >= 1990 ? 3 : 4]!.push(
      row,
    );
  }
  lead.sort((a, b) => anchors[kind].indexOf(a.title) - anchors[kind].indexOf(b.title));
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
export function nextBatch(pool: Option[], evidence: Signal[], adaptive = true) {
  if (!adaptive || evidence.length < 3 || pool.length <= 24) return pool.slice(0, 24);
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
    .slice(24)
    .map((item) => ({ item, score: score(item) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 6);
  const result = pool.slice(0, 24 - promoted.length);
  promoted.forEach(({ item }, i) => result.splice(i * 4 + 2, 0, item));
  return result;
}
