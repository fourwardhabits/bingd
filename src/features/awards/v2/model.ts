import goals from './goals.json';
import tracks from './awards.json';
export const album = tracks;
export type Track = (typeof tracks)[number];
export const metals = ['Unearned', 'Bronze', 'Silver', 'Gold'];
export type Book = {
  counts: Record<string, number>;
  earned: Record<string, number>;
  pins: string[];
  goalVersion?: number;
  legacy?: Record<string, number>;
};
export const lookup = (key: string) => album.find((a) => a.key === key);
export function featured(book: Book) {
  const earned = album
    .filter((a) => book.earned[a.key])
    .sort((a, b) => book.earned[b.key]! - book.earned[a.key]!);
  return [...new Set([...book.pins, ...earned.map((a) => a.key)])]
    .map(lookup)
    .filter((a): a is Track => !!a && !!book.earned[a.key])
    .slice(0, 5);
}
export function moveFirst(keys: string[], key: string) {
  return [key, ...keys.filter((k) => k !== key)];
}
// The old table remains the source for historical events and pre-upgrade servers.
type Goal = { targets: number[]; depth?: number[]; movieTargets?: number[] };
export function goalFor(a: Track): Goal {
  return goals[a.key as keyof typeof goals];
}
export function progress(a: Track, book: Book) {
  const goal: Goal = book.goalVersion === 3 ? goalFor(a) : a;
  const n = book.earned[a.key] ?? 0;
  if (n >= 3) return 'Gold earned';
  if (book.counts[a.key] == null) return metals[n];
  if (goal.movieTargets)
    return (
      Math.min(book.counts['movie-muncher'] ?? 0, goal.movieTargets[n]!) +
      ' / ' +
      goal.movieTargets[n] +
      ' movies  ·  ' +
      Math.min(book.counts[a.key]!, goal.targets[n]!) +
      ' / ' +
      goal.targets[n] +
      ' seasons'
    );
  return (
    Math.min(book.counts[a.key]!, goal.targets[n]!) +
    ' / ' +
    goal.targets[n] +
    ' to ' +
    metals[n + 1]
  );
}

export const orders = ['Default', 'Earned first', 'Unearned first'] as const;
export type Order = (typeof orders)[number];
export function orderedAwards(book: Book, order: Order) {
  const priority = ['movie-muncher', 'season-snacker', 'invite-instigator'];
  const index = (a: Track) =>
    priority.includes(a.key) ? priority.indexOf(a.key) : 3 + a.position;
  // The server already limits earned tiers to what this viewer can see.
  // Keep every catalog entry and sort a copy so other albums keep their order.
  return [...album].sort((a, b) => {
    const delta = (book.earned[b.key] ?? 0) - (book.earned[a.key] ?? 0);
    return (
      (order === 'Default' ? 0 : order === 'Earned first' ? delta : -delta) ||
      index(a) - index(b)
    );
  });
}
export function bookMilestone(a: Track, i: number, book: Book) {
  return milestone(a, i, book.goalVersion === 3 && (book.legacy?.[a.key] ?? 0) <= i ? 3 : 2);
}

export function milestone(a: Track, i: number, version = 2): string {
  if (version === 3) {
    const goal = goalFor(a);
    const target = goal.targets[i]!;
    if (goal.movieTargets)
      return 'Watched ' + goal.movieTargets[i] + ' movies + ' + target + ' seasons';
    if (goal.depth) {
      const depth = goal.depth[i]!;
      const group = a.key === 'genre-gremlin' ? 'genres' : 'decades';
      const unit = a.key === 'decade-depth' ? 'movie' : 'title';
      return (
        'Watched ' +
        depth +
        ' ' +
        unit +
        (depth === 1 ? '' : 's') +
        ' in each of ' +
        target +
        ' ' +
        group
      );
    }
    return milestone({ ...a, targets: goal.targets }, i);
  }
  const n = a.targets[i]!;
  if (a.achievement) return a.achievement.replace('#', String(n));
  const count = (word: string, plural = word + 's') => n + ' ' + (n === 1 ? word : plural);
  const titles = count('title');
  const movies = count('movie');
  const shows = count('show');
  const earned: Record<string, string> = {
    'movie-muncher': 'Watched ' + movies,
    'season-snacker': 'Watched ' + count('TV season'),
    'two-screen-life': 'Watched ' + a.goalLabels[i],
    'one-done': 'Watched ' + count('limited series', 'limited series'),
    'season-ticket': 'Watched at least 3 seasons of ' + shows,
    'play-it-again': 'Rewatched ' + titles,
    'double-feature': 'Watched two different movies on ' + count('day'),
    'quick-flick': 'Watched ' + movies + ' lasting 60–89 minutes',
    'settle-in': 'Watched ' + movies + ' lasting at least 3 hours',
    'directors-chair': 'Watched ' + movies + ' by the same director',
    'genre-gremlin': 'Explored ' + count('genre'),
    'opening-year': 'Watched ' + movies + ' in their release year',
    'time-hopper': 'Watched ' + titles + ' released before 2000',
    'silver-screen': 'Watched ' + movies + ' released before 1960',
    'disco-days': 'Watched ' + movies + ' from the 1970s',
    'tape-deck': 'Watched ' + movies + ' from the 1980s',
    'dial-up-days': 'Watched ' + movies + ' from the 1990s',
    'decade-dipper': 'Watched titles from ' + count('decade'),
    yearbook: 'Watched titles from ' + count('release year'),
    'passport-mode': 'Watched titles in ' + count('original language'),
    'local-expert': 'Watched 5 movies in each of ' + count('original language'),
    'world-tv': 'Watched ' + shows + ' in languages other than English',
    'queue-dragon': 'Saved ' + titles + ' on your watchlist',
    'rating-rascal': 'Ranked ' + titles,
    'critics-corner': 'Published reviews for ' + titles,
    'comment-gremlin': 'Posted ' + count('comment'),
    'clap-club': 'Reacted to ' + count('post'),
    'heart-magnet': 'Received ' + count('reaction'),
    'invite-instigator': 'Brought ' + count('friend') + ' to bingd',
    'mutual-mania': 'Reached ' + count('mutual follow'),
    'hype-courier': 'Sent ' + count('recommendation'),
    'good-call': 'Watched ' + titles + ' recommended by friends',
    'perfect-pitch': 'Recommended ' + titles + ' that friends watched',
    'softie-hours': 'Watched ' + n + ' dramas or romances',
    'space-brain': 'Watched ' + n + ' sci-fi movies or shows',
  };
  return earned[a.key] ?? 'Watched ' + n + ' ' + a.genre?.toLowerCase() + ' movies or shows';
}

export const tierName = (a: Track, book: Book) =>
  a.titles[Math.max(0, (book.earned[a.key] ?? 0) - 1)] ?? a.titles[0]!;
