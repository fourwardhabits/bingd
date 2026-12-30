import { titleKey } from './all-sections';
import { providerQueryOf } from './provider-budget';

// Leading words only. "Dr." and "Dr" are equivalent and "Drive" is never rewritten.
const FORMS = [
  ['dr', 'doctor'],
  ['mr', 'mister'],
  ['mrs', 'missus'],
  ['st', 'saint'],
  ['prof', 'professor'],
] as const;

export const TRAILING_YEAR = /^(.*\S)\s+\(?((?:18|19|20)\d{2})\)?$/;

// Ambiguous abbreviations whose literal spelling leads to a different film. Use
// one provider query, choosing the familiar full spelling only for these names.
// "Dr Strangelove" and an explicit "Dr. Strange 1978" keep their literal lookup.
function preferredForm(key: string): string {
  return key.replace(/^dr (strang(?:e)?|who|sleep)(?= |$)/, 'doctor $1');
}

export function titleProviderQuery(input: string) {
  const typed = providerQueryOf(input);
  if (TRAILING_YEAR.test(typed)) return typed;
  const key = titleKey(typed);
  const preferred = preferredForm(key);
  return preferred === key ? typed : preferred;
}

/** At most one alternate spelling, only when a name follows an honorific. */
export function titleAlias(input: string) {
  const dated = TRAILING_YEAR.exec(input.trim());
  const key = titleKey(dated?.[1] ?? input);
  const split = key.indexOf(' ');
  if (split < 0) return null;
  const first = key.slice(0, split);
  const forms = FORMS.find(([short, full]) => first === short || first === full);
  if (!forms) return null;
  const [short, full] = forms;
  const other = (first === short ? full : short) + key.slice(split);
  const preferred = preferredForm(key);
  return { preferred, alternate: preferred === key ? other : key, year: dated?.[2] };
}

/** Preserve the catalogue's order inside each relevance band. */
export function orderAliases<T extends { title: string; release_date?: string | null }>(
  rows: T[],
  alias: NonNullable<ReturnType<typeof titleAlias>>,
) {
  const { preferred, alternate, year } = alias;
  const priority = (row: T) => {
    const name = titleKey(row.title);
    const exact = name === preferred || name === alternate;
    if (year && exact && row.release_date?.slice(0, 4) === year) return 0;
    if (name === preferred) return 1;
    // A partially typed last word should lead to the base film before its sequel.
    if (name.startsWith(preferred) && !name.slice(preferred.length).includes(' ')) return 2;
    if (name === alternate) return 3;
    if (name.startsWith(preferred)) return 4;
    // For two partial alternate titles, prefer the one closest to completion.
    if (name.startsWith(alternate)) return 5 + name.length;
    return Number.MAX_SAFE_INTEGER;
  };
  return rows
    .map((row) => ({ row, rank: priority(row) }))
    .sort((a, b) => a.rank - b.rank)
    .map(({ row }) => row);
}
