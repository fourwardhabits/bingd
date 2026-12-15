import { formatReleaseDate, localToday, releaseStatus, type ReleaseEvent } from './release-status';

/**
 * Upcoming / released / unknown-date classification (founder brief, 2026-11-29), with a
 * fixed clock: `today` is the reader's calendar date and `now` ages the reads.
 */
const today = '2026-11-29';
const now = new Date('2026-11-29T18:00:00Z');
const fresh = '2026-11-25T00:00:00Z';
const stale = '2026-09-01T00:00:00Z';

const event = (over: Partial<ReleaseEvent> = {}): ReleaseEvent => ({
  state: 'scheduled',
  scheduledDate: '2026-12-19',
  region: 'US',
  viewerRegion: 'US',
  observedAt: fresh,
  readAt: fresh,
  tmdbStatus: 'Post Production',
  ...over,
});
const movie = (releaseDate: string | null, ev: ReleaseEvent | null = null, fetchedAt = fresh) => ({
  kind: 'movie',
  releaseDate,
  fetchedAt,
  event: ev,
});

describe('releaseStatus', () => {
  it('says to be announced only when TMDB confirms the film is in the works', () => {
    const dateless = (over: Partial<ReleaseEvent>) =>
      releaseStatus(movie(null, event({ state: 'announced', scheduledDate: null, ...over })), today, now);
    expect(dateless({ tmdbStatus: null })).toBeNull();
    expect(dateless({ tmdbStatus: 'Rumored' })).toBeNull();
    expect(dateless({ state: null, tmdbStatus: 'Rumored' })).toBeNull();
    expect(dateless({ tmdbStatus: 'Planned' })?.kind).toBe('tba');
  });

  it('treats one far-future read or ingest time as corrupt, even beside a current one', () => {
    const label = (over: Partial<ReleaseEvent>) =>
      releaseStatus(movie(null, event({ scheduledDate: '2027-03-05', ...over })), today, now)?.label;
    expect(label({ readAt: '2099-01-01T00:00:00Z' })).toBe('Coming in 2027');
    expect(label({ observedAt: '2099-01-01T00:00:00Z' })).toBe('Coming in 2027');
    const skew = '2026-11-30T06:00:00Z';
    expect(label({ readAt: skew, observedAt: skew })).toBe('Coming March 5, 2027');
  });

  it('measures freshness by the TMDB read behind the event, bounded by its ingestion', () => {
    const label = (over: Partial<ReleaseEvent>) => releaseStatus(movie(null, event(over)), today, now)?.label;
    expect(label({ scheduledDate: '2027-03-05', readAt: stale })).toBe('Coming in 2027');
    expect(label({ scheduledDate: '2027-03-05', readAt: null })).toBe('Coming in 2027');
    expect(label({ scheduledDate: '2027-03-05', readAt: 'not a time' })).toBe('Coming in 2027');
    const ahead = '2027-01-01T00:00:00Z';
    expect(label({ scheduledDate: '2027-03-05', readAt: ahead, observedAt: ahead })).toBe('Coming in 2027');
    expect(label({ scheduledDate: '2027-03-05' })).toBe('Coming March 5, 2027');
  });

  it('treats an impossible calendar day as no date', () => {
    expect(releaseStatus(movie(null, event({ scheduledDate: '2027-02-30' })), today, now)?.label).toBe(
      'Release date to be announced',
    );
  });


  it('says the day when a fresh theatrical date for the reader’s market exists', () => {
    expect(releaseStatus(movie('2026-12-19', event()), today, now)).toEqual({
      kind: 'date',
      date: '2026-12-19',
      label: 'Coming December 19, 2026',
    });
  });

  it('prefers the regional theatrical date over the catalogue’s primary one', () => {
    expect(releaseStatus(movie('2026-12-25', event({ scheduledDate: '2027-01-09' })), today, now)?.label).toBe(
      'Coming January 9, 2027',
    );
  });

  it('says only the year when the date is a placeholder day', () => {
    expect(releaseStatus(movie('2027-12-31'), today, now)).toEqual({
      kind: 'year',
      year: 2027,
      label: 'Coming in 2027',
    });
    expect(releaseStatus(movie('2027-01-01'), today, now)?.label).toBe('Coming in 2027');
  });

  it('says only the year when a fresh regional date is a placeholder day', () => {
    expect(releaseStatus(movie(null, event({ scheduledDate: '2027-12-31' })), today, now)?.label).toBe('Coming in 2027');
    expect(releaseStatus(movie(null, event({ scheduledDate: '2027-01-01' })), today, now)?.label).toBe('Coming in 2027');
  });

  it('says only the year when the reads behind the date are old', () => {
    expect(releaseStatus(movie('2027-03-05', event({ scheduledDate: '2027-03-05', observedAt: stale })), today, now)?.label).toBe(
      'Coming in 2027',
    );
    expect(
      releaseStatus(movie('2027-03-05', event({ state: null, scheduledDate: null }), stale), today, now)?.label,
    ).toBe('Coming in 2027');
  });

  it('says the catalogue’s year, never its day, when no event tracks the film: that day is the earliest anywhere', () => {
    const untracked = event({ state: null, scheduledDate: null, tmdbStatus: null });
    expect(releaseStatus(movie('2027-03-05', untracked), today, now)?.label).toBe('Coming in 2027');
    expect(
      releaseStatus(movie('2027-03-05', { ...untracked, viewerRegion: null }), today, now)?.label,
    ).toBe('Coming in 2027');
  });

  it('says only the year while the read is pending or the backend has none', () => {
    expect(releaseStatus(movie('2027-03-05'), today, now)?.label).toBe('Coming in 2027');
  });

  it('never shows the catalogue’s (often foreign) day to a reader in another market', () => {
    const untracked = event({ state: null, scheduledDate: null, tmdbStatus: null, viewerRegion: 'GB' });
    expect(releaseStatus(movie('2027-03-05', untracked), today, now)?.label).toBe('Coming in 2027');
  });

  it('says to be announced for a film known to be coming with no date', () => {
    expect(releaseStatus(movie(null, event({ state: 'announced', scheduledDate: null })), today, now)).toEqual({
      kind: 'tba',
      label: 'Release date to be announced',
    });
    expect(
      releaseStatus(movie(null, event({ state: null, scheduledDate: null, tmdbStatus: 'In Production' })), today, now)
        ?.kind,
    ).toBe('tba');
  });

  it('keeps the year when the market is TBA but the catalogue has a future date', () => {
    expect(
      releaseStatus(movie('2027-05-14', event({ state: 'announced', scheduledDate: null })), today, now)?.label,
    ).toBe('Coming in 2027');
  });

  it('draws nothing for a dateless film nothing says is coming', () => {
    expect(releaseStatus(movie(null), today, now)).toBeNull();
    expect(releaseStatus(movie(null, event({ state: null, scheduledDate: null, tmdbStatus: null })), today, now)).toBeNull();
  });

  describe('a released film is never called coming', () => {
    it('when its primary date has passed and the reader’s market has no upcoming date', () => {
      expect(releaseStatus(movie('2026-09-01'), today, now)).toBeNull();
      expect(releaseStatus(movie('2026-09-01', event({ state: null, scheduledDate: null })), today, now)).toBeNull();
      // A foreign film with no US theatrical date ever is out, not "to be announced".
      expect(
        releaseStatus(movie('2026-09-01', event({ state: 'announced', scheduledDate: null })), today, now),
      ).toBeNull();
    });

    it('when another market’s future date is all there is', () => {
      expect(
        releaseStatus(movie('2026-09-01', event({ scheduledDate: '2027-01-15', viewerRegion: 'GB' })), today, now),
      ).toBeNull();
    });

    it('on its release day itself', () => {
      expect(releaseStatus(movie('2026-11-29'), today, now)).toBeNull();
    });

    it('when the reader’s date has arrived but the refresh has not marked it released yet', () => {
      expect(releaseStatus(movie(null, event({ scheduledDate: '2026-11-28' })), today, now)).toBeNull();
      expect(releaseStatus(movie('2027-12-31', event({ scheduledDate: today })), today, now)).toBeNull();
    });

    it('when the event is released or TMDB says so', () => {
      expect(releaseStatus(movie('2026-12-19', event({ state: 'released' })), today, now)).toBeNull();
      expect(releaseStatus(movie(null, event({ state: null, tmdbStatus: 'Released' })), today, now)).toBeNull();
    });

    it('nor is a cancelled one called to be announced', () => {
      expect(releaseStatus(movie(null, event({ state: 'withdrawn', scheduledDate: null })), today, now)).toBeNull();
      expect(releaseStatus(movie('2027-02-01', event({ state: null, tmdbStatus: 'Canceled' })), today, now)).toBeNull();
    });
  });

  describe('a festival or overseas premiere is not the reader’s release', () => {
    it('a US opening after a festival premiere is still coming to a US reader', () => {
      const venice = movie('2026-09-01', event({ scheduledDate: '2026-12-19', tmdbStatus: 'Released' }));
      expect(releaseStatus(venice, today, now)?.label).toBe('Coming December 19, 2026');
    });

    it('says the year when that US date is from an old read', () => {
      const venice = movie('2026-09-01', event({ scheduledDate: '2027-02-05', observedAt: stale }));
      expect(releaseStatus(venice, today, now)?.label).toBe('Coming in 2027');
    });

    it('treats a reader with no region as the US market', () => {
      const venice = movie('2026-09-01', event({ scheduledDate: '2026-12-19', viewerRegion: null }));
      expect(releaseStatus(venice, today, now)?.kind).toBe('date');
    });

    it('is out once that US date arrives', () => {
      expect(releaseStatus(movie('2026-09-01', event({ scheduledDate: '2026-11-29' })), today, now)).toBeNull();
    });
  });

  describe('country-specific dates', () => {
    it('does not show a US day to a reader elsewhere', () => {
      expect(
        releaseStatus(movie('2027-02-12', event({ scheduledDate: '2027-02-12', viewerRegion: 'GB' })), today, now)?.label,
      ).toBe('Coming in 2027');
    });

    it('treats the US as the market of a reader with no region', () => {
      expect(
        releaseStatus(movie('2027-02-12', event({ scheduledDate: '2027-02-12', viewerRegion: null })), today, now)?.label,
      ).toBe('Coming February 12, 2027');
    });

    it('gives no day from a stale account market the device has left', () => {
      const gb = event({ scheduledDate: '2027-02-12', region: 'GB', viewerRegion: 'GB' });
      expect(releaseStatus({ ...movie('2027-02-12', gb), deviceRegion: 'US' }, today, now)?.label).toBe(
        'Coming in 2027',
      );
    });
  });

  it('is about movies only', () => {
    expect(releaseStatus({ ...movie('2027-02-12'), kind: 'season' }, today, now)).toBeNull();
    expect(releaseStatus({ ...movie('2027-02-12'), kind: 'series' }, today, now)).toBeNull();
  });
});

describe('date-only values', () => {
  it('formats without any timezone, so the 19th is the 19th everywhere', () => {
    expect(formatReleaseDate('2026-12-19')).toBe('December 19, 2026');
    expect(formatReleaseDate('2027-01-01')).toBe('January 1, 2027');
  });

  it('reads today from the local calendar, not from UTC', () => {
    // 23:30 local on the 29th is the 29th, whatever UTC says.
    expect(localToday(new Date(2026, 10, 29, 23, 30))).toBe('2026-11-29');
  });

  it('compares a release tomorrow as upcoming and an invalid date as no date', () => {
    expect(releaseStatus(movie('2026-11-30', event({ scheduledDate: '2026-11-30' })), today, now)?.label).toBe(
      'Coming November 30, 2026',
    );
    expect(releaseStatus(movie('2026-13-40'), today, now)).toBeNull();
  });
});
