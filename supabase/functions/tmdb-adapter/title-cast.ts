import { castSearchResults, matchesQualifier, titleKey, type CastSearchResult, type TitleQualifier } from './normalize.ts';
import type { TmdbPersonSearchResult } from './tmdb.ts';

/**
 * A title and a cast member in one query: "Dune Zendaya", "Titanic Leonardo DiCaprio",
 * "Happy Days Tamannaah" (2026-12-01).
 *
 * Not a filmography search and not an actor search. It is a **fallback** for a page-1 title
 * search that found no title accounting for what was typed. It reads the last one to three
 * words as a performer, the rest as a title, and keeps a title only when that performer's
 * TMDB credits say they acted in it.
 *
 * Bounded at two provider requests, and usually none:
 *
 * - **Who:** the popular-performer index first, a database read and free. Only when page 1
 *   came back with no title at all, one /search/person request for the last word.
 * - **Proof:** the person page's own `combined_credits`, through `person_cache`. That is
 *   free when cached; otherwise one request, which is also what opening their page costs and
 *   which warms it.
 */

/** A catalogue title one performer is credited on, as `person_cache` and `media_items` hold it. */
export type CreditedTitle = {
  /** The `media_items` id: what a search result is. */
  id: string;
  kind: 'movie' | 'series';
  title: string;
  original_title: string | null;
  /** `cast` or `crew`, as `person_cache` records it. Only `cast` counts here. */
  as: 'cast' | 'crew';
  /** Appearing as oneself (a talk show, a ceremony) is not acting in the film. */
  self: boolean;
  /** The catalogue row's original language and date: what a qualifier ("Telugu", "2019") checks. */
  original_language?: string | null;
  release_date?: string | null;
};

export type TitleCastProvider = {
  /** The popular-performer index. Free: a database read the search already makes. */
  performers(): Promise<CastCandidate[]>;
  /** /search/person: one charged request. */
  searchPeople(name: string): Promise<CastCandidate[]>;
  /** One performer's credited titles: free from `person_cache`, else one charged request. */
  credits(personId: number): Promise<CreditedTitle[]>;
};

export type TitleCastMatch = {
  /** The verified titles' catalogue ids, in credit order. Empty when nothing verified. */
  ids: string[];
  person: { id: number; name: string } | null;
  title: string | null;
};

const NONE: TitleCastMatch = { ids: [], person: null, title: null };

/** Words that cannot be a title on their own. The same list `wantsExactRecovery` uses, abridged. */
const FILLER = new Set([
  'a',
  'an',
  'and',
  'of',
  'the',
  'in',
  'on',
  'at',
  'to',
  'for',
  'with',
  'by',
  'from',
]);

/** How much more popular a namesake must be to count as the one meant. */
const DOMINANT = 5;

const words = (value: string) => titleKey(value).split(' ').filter(Boolean);

/**
 * Whether page 1 already has a title that accounts for every word typed.
 *
 * A title whose own words include every word of the query is a convincing title match
 * (*Being John Malkovich* for "being john malkovich", *Dune: Part Two* for "dune part two"),
 * and the search is left exactly as it was.
 */
export function hasConvincingTitle(rows: readonly { title: string }[], query: string): boolean {
  const typed = words(query);
  return rows.some((row) => {
    const own = new Set(words(row.title));
    return typed.every((word) => own.has(word));
  });
}

/** The ways a query splits into a title and a trailing name of one to three words, longest name first. */
export function castSplits(query: string): { title: string; name: string[] }[] {
  const typed = words(query);
  const splits = [];
  for (let k = Math.min(3, typed.length - 1); k >= 1; k--) {
    const title = typed.slice(0, typed.length - k);
    if (title.join(' ').length < 2 || title.every((word) => FILLER.has(word))) continue;
    splits.push({ title: title.join(' '), name: typed.slice(typed.length - k) });
  }
  return splits;
}

/**
 * Whether typed words name this person: their whole name ("leonardo dicaprio", "zendaya"),
 * or one word that is their first or last name ("tamannaah", "dicaprio"). Whole words only,
 * never a prefix: a half-typed name is not a name.
 */
export function namesPerson(personName: string, typed: readonly string[]): boolean {
  const name = words(personName);
  if (!name.length || !typed.length) return false;
  if (name.join(' ') === typed.join(' ')) return true;
  return (
    typed.length === 1 &&
    typed[0].length >= 3 &&
    (typed[0] === name[0] || typed[0] === name[name.length - 1])
  );
}

/**
 * The one performer a query ends with, among `people`, and the title before them.
 *
 * The longest name that matches anybody decides the split. Ambiguity stops it: several
 * people answering to that name with none at least `DOMINANT` times as popular as the next
 * means no guess. `'stop'` when somebody matched but cannot be used (ambiguous, or the query
 * is only their name), so nothing further is spent; `null` when nobody matched at all.
 */
export function performerIn(query: string, people: readonly CastSearchResult[]) {
  for (const split of castSplits(query)) {
    const named = people
      .filter((person) => namesPerson(person.name, split.name))
      .sort((a, b) => (b.popularity ?? 0) - (a.popularity ?? 0));
    if (!named.length) continue;
    const [first, second] = named;
    if (second && (first.popularity ?? 0) < DOMINANT * (second.popularity ?? 0))
      return 'stop' as const;
    // "Leonardo DiCaprio" is somebody's name, not the title "Leonardo" and a cast member:
    // an actor-only search is not this feature.
    const own = new Set(words(first.name));
    if (split.title.split(' ').every((word) => own.has(word))) return 'stop' as const;
    return { person: first, title: split.title };
  }
  return null;
}

/**
 * The word a /search/person request may be spent on, or null.
 *
 * Only a query of two or more words whose last word is a whole alphabetic word of three
 * letters or more, with a title before it.
 */
export function personSearchWord(query: string): string | null {
  const typed = words(query);
  const last = typed[typed.length - 1];
  if (typed.length < 2 || !last || last.length < 3 || !/^\p{L}+$/u.test(last)) return null;
  return castSplits(query).length ? last : null;
}

/** Movie acting credits named exactly the title, in credit order. */
export function creditedAs(credits: readonly CreditedTitle[], title: string): string[] {
  const key = titleKey(title);
  return credits
    .filter((credit) => credit.kind === 'movie' && credit.as === 'cast' && !credit.self)
    .filter(
      (credit) => titleKey(credit.title) === key || titleKey(credit.original_title) === key,
    )
    .map((credit) => credit.id);
}

/**
 * The fallback, for page 1 of a search whose `rows` have no convincing title.
 *
 * Returns the catalogue ids of the titles the performer is verified in, or nothing. Never
 * throws: a refused, slow or failed request leaves the search as it was.
 */
export async function titleCastSearch(
  query: string,
  rows: readonly { title: string }[],
  provider: TitleCastProvider,
  // The performers /search/multi already returned on this page: free, and the one place a
  // performer outside the popular index can turn up without a request (Codex review).
  pagePeople: readonly CastSearchResult[] = [],
): Promise<TitleCastMatch> {
  const splits = castSplits(query);
  if (hasConvincingTitle(rows, query) || !splits.length) return NONE;
  try {
    let found = performerIn(query, uniquePeople([...(await provider.performers()), ...pagePeople]));
    // One person search, only when the page itself says the last word is unexplained:
    // - no title at all, so the query is not a title as typed; or
    // - a title named exactly what is left once the name is taken off ("Happy Days" for
    //   "Happy Days Tamannaah"), so the title is real and only the name is unaccounted for.
    // A page of unrelated titles spends nothing: that is an ordinary search.
    const titleOnPage = rows.some((row) =>
      splits.some((split) => titleKey(row.title) === split.title),
    );
    if (found === null && (rows.length === 0 || titleOnPage)) {
      const word = personSearchWord(query);
      if (word) found = performerIn(query, uniquePeople(await provider.searchPeople(word)));
    }
    if (!found || found === 'stop') return NONE;

    const ids = creditedAs(await provider.credits(found.person.id), found.title);
    return ids.length
      ? { ids, person: { id: found.person.id, name: found.person.name }, title: found.title }
      : NONE;
  } catch (cause) {
    console.warn('tmdb-adapter title + cast search skipped', (cause as Error).message);
    return NONE;
  }
}

/** `work`'s answer, or `fallback` if it has not answered within `ms`. Never rejects on time. */
export function withinDeadline<T>(work: Promise<T>, ms: number, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<T>((resolve) => {
    timer = setTimeout(() => resolve(fallback), ms);
  });
  return Promise.race([work, deadline]).finally(() => clearTimeout(timer));
}

/** A performer as the index, /search/person or the page carries them, with any language cue. */
export type CastCandidate = CastSearchResult & {
  /** Original languages of the titles TMDB says they are known for, where it says. */
  known_languages?: string[];
  /** How many of those titles are in each language: how strong each cue is. */
  known_language_titles?: Record<string, number>;
};

/**
 * **A performer and an original language or a year: "Nani Telugu", "DiCaprio 2010"** (B403Q,
 * 2026-12-18).
 *
 * The qualified search (`parseTitleQualifier`) reads "Nani Telugu" as a title, *Nani*, in
 * Telugu. When nothing on page 1 is titled that, after the title retrieval had its chance,
 * the words before the qualifier are read as a performer instead, and the answer is their
 * acting credits in that language or year: confirmed by the person page's own
 * `combined_credits`, and by each catalogue row's `original_language` or release date. Nothing
 * here knows a person or a film.
 *
 * - The performer is found the way `titleCastSearch` finds one: the free index and the
 *   page's own people first, then one /search/person request.
 * - A title of that name in that language or year on the page ("MAD Telugu", "Happy Days
 *   Telugu") is a good answer already, so the person search is not spent; a performer the
 *   free sources name is still honoured. An unrelated film of the name in another language
 *   blocks nothing.
 * - Namesakes: the most popular, when it is `DOMINANT` times the next; otherwise the one
 *   namesake TMDB knows for titles in the qualifier's language, when exactly one is. Anything
 *   else is not guessed.
 *
 * Costs at most the person search and the credits request (free when cached).
 */
export async function qualifiedCastSearch(
  qualifier: TitleQualifier,
  rows: readonly QualifiedRow[],
  provider: TitleCastProvider,
  pagePeople: readonly CastCandidate[] = [],
): Promise<TitleCastMatch> {
  const name = words(qualifier.title);
  if (!name.length || name.length > 3 || !name.every((word) => /^\p{L}+$/u.test(word))) return NONE;
  // A title of that name in that language or year is a good answer already: it spares the
  // paid person search, never a performer the free sources already name (coordinator, B403Q).
  const titled = rows.some(
    (row) => titleKey(row.title) === name.join(' ') && matchesQualifier(row, qualifier),
  );
  try {
    let found = performerNamed(name, uniquePeople([...(await provider.performers()), ...pagePeople]), qualifier);
    if (found === null && !titled && name.join('').length >= 3) {
      found = performerNamed(name, uniquePeople(await provider.searchPeople(name.join(' '))), qualifier);
    }
    if (!found || found === 'stop') return NONE;
    const ids = (await provider.credits(found.id))
      .filter((credit) => credit.kind === 'movie' && credit.as === 'cast' && !credit.self)
      .filter((credit) =>
        qualifier.language
          ? credit.original_language === qualifier.language
          : String(credit.release_date ?? '').slice(0, 4) === String(qualifier.year),
      )
      .map((credit) => credit.id);
    return ids.length
      ? { ids: [...new Set(ids)], person: { id: found.id, name: found.name }, title: null }
      : NONE;
  } catch (cause) {
    console.warn('tmdb-adapter qualified performer search skipped', (cause as Error).message);
    return NONE;
  }
}

/**
 * The one performer `typed` names; null when nobody answers to it, 'stop' when it cannot tell.
 *
 * - People named exactly `typed` come before people who only share a first or last name.
 * - With a language, the people TMDB knows for titles in it decide (B403Q, live H: "Nani
 *   Telugu" stopped among namesakes). The one with the most such titles, or, level on that,
 *   the one `DOMINANT` times as popular. A famous namesake known only for other languages is
 *   never read in their place.
 * - Otherwise, or when nobody has the cue, one performer `DOMINANT` times as popular as the
 *   next.
 *
 * Nothing here is a credit: the caller reads the chosen person's own acting credits.
 */
function performerNamed(
  typed: readonly string[],
  people: readonly CastCandidate[],
  qualifier: TitleQualifier,
): CastCandidate | 'stop' | null {
  const named = people.filter((person) => namesPerson(person.name, typed));
  if (!named.length) return null;
  const exact = named.filter((person) => words(person.name).join(' ') === typed.join(' '));
  const pool = (exact.length ? exact : named).sort((a, b) => (b.popularity ?? 0) - (a.popularity ?? 0));
  const leads = (a: CastCandidate, b: CastCandidate | undefined) =>
    !b || (a.popularity ?? 0) >= DOMINANT * (b.popularity ?? 0);

  if (qualifier.language) {
    const language = qualifier.language;
    const titlesIn = (person: CastCandidate) =>
      person.known_language_titles?.[language] ?? (person.known_languages?.includes(language) ? 1 : 0);
    const speakers = pool
      .filter((person) => titlesIn(person) > 0)
      .sort((a, b) => titlesIn(b) - titlesIn(a) || (b.popularity ?? 0) - (a.popularity ?? 0));
    if (speakers.length) {
      const [first, second] = speakers;
      return !second || titlesIn(first) > titlesIn(second) || leads(first, second) ? first : 'stop';
    }
  }
  return leads(pool[0], pool[1]) ? pool[0] : 'stop';
}

/** What the qualified search reads of a page row: its title, language and date. */
export type QualifiedRow = {
  title: string;
  original_language?: string | null;
  release_date?: string | null;
};

/**
 * One entry per performer. The index, the page and /search/person can all name the same
 * person, and two copies of one id are not two namesakes (coordinator check on 1de0631): the
 * copies merge, keeping the higher popularity and every language cue any of them carried.
 */
export function uniquePeople<P extends CastCandidate>(people: readonly P[]): P[] {
  const byId = new Map<number, P>();
  for (const person of people) {
    const prior = byId.get(person.id);
    if (!prior) {
      byId.set(person.id, person);
      continue;
    }
    const languages = [...new Set([...(prior.known_languages ?? []), ...(person.known_languages ?? [])])];
    const titles: Record<string, number> = { ...(prior.known_language_titles ?? {}) };
    for (const [code, n] of Object.entries(person.known_language_titles ?? {})) titles[code] = Math.max(titles[code] ?? 0, n);
    const better = (person.popularity ?? 0) > (prior.popularity ?? 0) ? person : prior;
    byId.set(
      person.id,
      languages.length
        ? { ...better, known_languages: languages, ...(Object.keys(titles).length ? { known_language_titles: titles } : {}) }
        : better,
    );
  }
  return [...byId.values()];
}

/**
 * Page 1's cast step: the qualified performer search when the query was read as a title plus
 * a language or a year, the title + cast search otherwise. Never both, so a qualifier word
 * ("Telugu") is never spent on a person search of its own.
 */
export function pageOneCastSearch(
  query: string,
  rows: readonly QualifiedRow[],
  qualifier: TitleQualifier | null,
  provider: TitleCastProvider,
  pagePeople: readonly CastCandidate[] = [],
): Promise<TitleCastMatch> {
  return qualifier
    ? qualifiedCastSearch(qualifier, rows, provider, pagePeople)
    : titleCastSearch(query, rows, provider, pagePeople);
}

/**
 * A raw /search/person page as the qualified search reads it: performers only (the same
 * `castSearchResults` the Cast tab uses), each with the language cues its own `known_for`
 * carries. The adapter's `searchPeople` source, exported so the tests read TMDB's shape.
 */
export function peopleFromSearch(found: readonly TmdbPersonSearchResult[], limit: number): CastCandidate[] {
  return withKnownLanguages(castSearchResults(found, limit), found);
}

/**
 * The original languages TMDB's own `known_for` gives each performer, from the same response
 * the performers came from: free, and only a cue for telling namesakes apart.
 */
export function withKnownLanguages(
  people: readonly CastSearchResult[],
  raw: readonly Pick<TmdbPersonSearchResult, 'id' | 'known_for'>[],
): CastCandidate[] {
  const byId = new Map(raw.map((result) => [result.id, result]));
  return people.map((person) => {
    const counts: Record<string, number> = {};
    for (const title of byId.get(person.id)?.known_for ?? []) {
      const code = title.original_language;
      if (typeof code === 'string' && code.length > 0) counts[code] = (counts[code] ?? 0) + 1;
    }
    const languages = Object.keys(counts);
    return languages.length
      ? { ...person, known_languages: languages, known_language_titles: counts }
      : { ...person };
  });
}
