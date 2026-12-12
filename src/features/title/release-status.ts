/**
 * **Whether a movie is still to come, and what can honestly be said about when** (founder
 * brief, 2026-11-29: an unreleased movie with no runtime read as an incomplete page).
 *
 * One answer for the title page, in one of three sentences:
 *
 *   - `Coming December 19, 2026`   a trustworthy date for the reader's market;
 *   - `Coming in 2027`             only the year can be trusted;
 *   - `Release date to be announced` the film is known to be coming and has no date.
 *
 * Or `null`: released, cancelled, not a movie, or nothing reliable either way. Null draws
 * nothing, which is what the page did before this existed — the safe direction, because a
 * card that calls a released film "coming" is worse than no card.
 *
 * ---------------------------------------------------------------------------
 * THE SOURCES, IN ORDER OF TRUST
 *
 * 1. **The release-awareness event** (`release_events`, read through
 *    `title_release_status`): the TMDB **wide theatrical** (type 3) date for a region,
 *    refreshed on a cadence that tightens as the date nears. Trusted for an exact date only
 *    when it is `scheduled`, in the future, for the reader's own region (or the reader's
 *    region is unknown and the event is the default market), and observed recently.
 * 2. **`media_items.release_date`**: TMDB's primary date, cached when the title was first
 *    read and only refreshed by enrichment (release-awareness.md §B1). Trusted for an exact
 *    date only when the row was fetched recently and the date is not one of TMDB's
 *    placeholder days (1 January, 31 December), which stand for "sometime that year".
 *
 * ---------------------------------------------------------------------------
 * THE RULES THAT KEEP A RELEASED FILM FROM BEING CALLED "COMING"
 *
 * - **The reader's market first.** A future wide-theatrical date for the reader's own
 *   region (fresh or not) means the film is still coming *there*, whatever an earlier
 *   festival or overseas premiere did to TMDB's primary date or status word.
 * - **Otherwise any past release anywhere is a release.** With no upcoming regional date,
 *   a passed primary date (or TMDB's "Released") means the film is out; a later digital or
 *   regional release does not make it upcoming, and an unknown US date never does.
 * - **A `released` event is final**, whatever the cached date says.
 * - **A `withdrawn` event** (cancelled) draws nothing rather than "to be announced".
 * - **Dates are compared as calendar dates**, never as instants: `2026-12-19` is a date-only
 *   value and is never parsed into a UTC midnight that a western timezone would read as the
 *   18th.
 */

export type ReleaseEvent = {
  /** Null when there is no theatrical event for the reader's market (only `tmdbStatus`). */
  state: 'announced' | 'scheduled' | 'released' | 'withdrawn' | null;
  /** `YYYY-MM-DD`, or null for TBA. */
  scheduledDate: string | null;
  region: string;
  /** The reader's reported region, if any (`account_context.region`). */
  viewerRegion: string | null;
  /** When the event was last confirmed against TMDB. */
  observedAt: string | null;
  /** TMDB's own status word for the film ('Post Production', 'Released', ...), if known. */
  tmdbStatus: string | null;
};

export type ReleaseInput = {
  kind: string;
  /** `media_items.release_date`, `YYYY-MM-DD` or null. */
  releaseDate: string | null;
  /** `media_items.fetched_at`. */
  fetchedAt: string | null;
  event: ReleaseEvent | null;
};

export type ReleaseStatus = (
  | { kind: 'date'; date: string; label: string }
  | { kind: 'year'; year: number; label: string }
  | { kind: 'tba'; label: string }
) & {
  /**
   * The reader's reported market, when the release-awareness read answered (null: none
   * reported; undefined: not known yet). Remind me reads it: its notice is a US date.
   */
  viewerRegion?: string | null;
};

/** How recent a read must be for its exact date to be shown. */
export const EVENT_FRESH_DAYS = 14;
export const CATALOGUE_FRESH_DAYS = 30;

/** The default market of release awareness (release-awareness.md, decision 1). */
const DEFAULT_REGION = 'US';

/** TMDB's words for a film that has not come out. */
const UPCOMING_STATUSES = new Set(['Rumored', 'Planned', 'In Production', 'Post Production']);

const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** A `YYYY-MM-DD` value, validated, or null. Never parsed into an instant. */
function dateOnly(value: string | null | undefined): string | null {
  if (!value) return null;
  const match = DATE_ONLY.exec(value.slice(0, 10));
  if (!match) return null;
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return `${match[1]}-${match[2]}-${match[3]}`;
}

/** The reader's calendar date, in their own timezone, as `YYYY-MM-DD`. */
export function localToday(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** TMDB records "sometime that year" as the year's first or last day. */
function isPlaceholderDay(date: string): boolean {
  const tail = date.slice(5);
  return tail === '01-01' || tail === '12-31';
}

function ageInDays(at: string | null, now: Date): number {
  if (!at) return Number.POSITIVE_INFINITY;
  const t = new Date(at).getTime();
  if (Number.isNaN(t)) return Number.POSITIVE_INFINITY;
  return (now.getTime() - t) / 86_400_000;
}

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

/** `2026-12-19` as `December 19, 2026`, from the parts, with no timezone involved. */
export function formatReleaseDate(date: string): string {
  const [y, m, d] = date.split('-');
  return `${MONTHS[Number(m) - 1]} ${Number(d)}, ${y}`;
}

const dated = (date: string): ReleaseStatus => ({
  kind: 'date',
  date,
  label: `Coming ${formatReleaseDate(date)}`,
});
const yearOnly = (year: number): ReleaseStatus => ({ kind: 'year', year, label: `Coming in ${year}` });
const tba: ReleaseStatus = { kind: 'tba', label: 'Release date to be announced' };

/**
 * The status for one title. `today` is the reader's local calendar date (`localToday`),
 * `now` the instant used to age the reads; both are parameters so every rule is tested
 * with a fixed clock.
 */
export function releaseStatus(
  input: ReleaseInput,
  today: string,
  now: Date = new Date(),
): ReleaseStatus | null {
  if (input.kind !== 'movie') return null;
  const primary = dateOnly(input.releaseDate);
  const event = input.event;

  if (event?.state === 'released' || event?.state === 'withdrawn') return null;
  if (event?.tmdbStatus === 'Canceled') return null;

  const withRegion = (status: ReleaseStatus | null): ReleaseStatus | null =>
    status && event ? { ...status, viewerRegion: event.viewerRegion } : status;

  /**
   * **The reader's own market decides first** (release-candidate review, 2026-11-29).
   *
   * A festival or overseas premiere is not the reader's release. TMDB's primary date is
   * the earliest release anywhere, and its status reads "Released" from that premiere on, so
   * neither may overrule a future wide-theatrical date for the reader's market: a film that
   * premiered at Venice in September and opens in the US in December is "Coming December
   * 19" to a US reader. The regional event is the only evidence that can say so.
   */
  if (event?.state === 'scheduled') {
    const date = dateOnly(event.scheduledDate);
    const regionOk = event.viewerRegion
      ? event.viewerRegion === event.region
      : event.region === DEFAULT_REGION;
    if (date && regionOk) {
      // Arrived in the reader's market, even if the refresh has not marked it yet.
      if (date <= today) return null;
      return withRegion(
        ageInDays(event.observedAt, now) <= EVENT_FRESH_DAYS
          ? dated(date)
          : yearOnly(Number(date.slice(0, 4))),
      );
    }
  }

  // No upcoming date for the reader's market: a release anywhere is a release. This is the
  // rule that keeps a back-catalogue film from being called coming because its US
  // theatrical date is unknown (a foreign film that went to streaming has none, ever).
  if (primary && primary <= today) return null;
  if (event?.tmdbStatus === 'Released') return null;

  if (primary) {
    // Coming: the cached primary date is in the future.
    const year = Number(primary.slice(0, 4));
    // A regional event that exists and did not answer above (TBA there, stale, or another
    // market's) means the primary date is not the reader's date: the year is what holds.
    //
    // And the primary date is TMDB's earliest anywhere, so its day is shown only once the
    // read has answered and the reader's market is the default one (or unreported). While
    // the read is pending, or the backend has none, or the reader is elsewhere: the year.
    const regionalEvent = Boolean(event?.state);
    const defaultMarket = Boolean(event) && (event!.viewerRegion == null || event!.viewerRegion === DEFAULT_REGION);
    const freshRow = ageInDays(input.fetchedAt, now) <= CATALOGUE_FRESH_DAYS;
    if (!regionalEvent && defaultMarket && freshRow && !isPlaceholderDay(primary)) {
      return withRegion(dated(primary));
    }
    return withRegion(yearOnly(year));
  }

  // No date at all: only "to be announced" when something says the film is coming.
  if (event?.state === 'announced') return withRegion(tba);
  if (event?.tmdbStatus && UPCOMING_STATUSES.has(event.tmdbStatus)) return withRegion(tba);
  return null;
}
