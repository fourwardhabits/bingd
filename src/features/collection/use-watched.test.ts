import { shouldMask } from './use-watched';

/**
 * The spoiler rule, on its own.
 *
 * It is the only thing standing between an author's "Contains spoilers" and a reader who
 * has not asked to read it, so independent review asked for it to be tested directly
 * rather than through the feed. Since B1225 every other author's spoiler is a tap,
 * whatever the reader has watched or ranked. The cases the founder named still hold —
 * Season 1 does not unmask Season 2, a season does not imply the series, the series does
 * not unmask a season — and so, now, does the exact title itself.
 */

const VIEWER = 'viewer';
const AUTHOR = 'author';

const base = {
  hasSpoilers: true,
  viewerId: VIEWER,
  authorId: AUTHOR,
};

describe('shouldMask', () => {
  it('does not mask a note nobody claimed spoils anything', () => {
    expect(
      shouldMask({ ...base, hasSpoilers: false, mediaItemId: 'film', watched: new Set() }),
    ).toBe(false);
  });

  it('never masks an author from their own writing', () => {
    expect(
      shouldMask({ ...base, viewerId: AUTHOR, mediaItemId: 'film', watched: new Set() }),
    ).toBe(false);
  });

  it('masks a spoiler for someone who has not watched the exact title', () => {
    expect(shouldMask({ ...base, mediaItemId: 'film', watched: new Set(['other']) })).toBe(true);
  });

  it('masks a spoiler even for someone who has watched the exact title', () => {
    // B1225: having seen the film is not having asked to read somebody else's spoiler.
    expect(shouldMask({ ...base, mediaItemId: 'film', watched: new Set(['film']) })).toBe(true);
  });

  describe('television, where the exactness is the whole point', () => {
    // Ids stand in for four distinct media_items rows: a series and two of its
    // seasons are three separate entities, and nothing in this rule walks the
    // parent_id edge between them.
    const SERIES = 'parks-series';
    const S1 = 'parks-s1';
    const S2 = 'parks-s2';

    it('does not let Season 1 unmask Season 2', () => {
      expect(shouldMask({ ...base, mediaItemId: S2, watched: new Set([S1]) })).toBe(true);
    });

    it('does not let a season imply the series', () => {
      expect(shouldMask({ ...base, mediaItemId: SERIES, watched: new Set([S1, S2]) })).toBe(true);
    });

    it('does not let the series unmask any season of it', () => {
      expect(shouldMask({ ...base, mediaItemId: S1, watched: new Set([SERIES]) })).toBe(true);
      expect(shouldMask({ ...base, mediaItemId: S2, watched: new Set([SERIES]) })).toBe(true);
    });

    it('masks the exact season the viewer watched, and every other one', () => {
      const watched = new Set([S1]);
      expect(shouldMask({ ...base, mediaItemId: S1, watched })).toBe(true);
      expect(shouldMask({ ...base, mediaItemId: S2, watched })).toBe(true);
    });

    it('masks a Season 3 spoiler for a viewer who ranked the whole show after Season 2', () => {
      const S3 = 'parks-s3';
      const ranked = new Set([SERIES, S1, S2]);
      expect(shouldMask({ ...base, mediaItemId: S3, watched: ranked })).toBe(true);
      // Nor once they have watched Season 3 itself.
      expect(shouldMask({ ...base, mediaItemId: S3, watched: new Set([...ranked, S3]) })).toBe(true);
    });

    it('masks a spoiler about the show for a viewer who logged the show itself', () => {
      expect(shouldMask({ ...base, mediaItemId: SERIES, watched: new Set([SERIES]) })).toBe(true);
    });
  });

  describe('when the watched set has not arrived', () => {
    it('masks rather than revealing', () => {
      // The failure modes are not symmetric. A mask shown to someone who has seen
      // the film is one extra tap; an unmask shown to someone who has not is the
      // thing the feature exists to prevent — and a feed renders before its
      // queries settle, every time.
      expect(shouldMask({ ...base, mediaItemId: 'film', watched: undefined })).toBe(true);
    });

    it('still lets the author read their own note', () => {
      expect(
        shouldMask({ ...base, viewerId: AUTHOR, mediaItemId: 'film', watched: undefined }),
      ).toBe(false);
    });
  });

  it('masks when the activity has no media item to check against', () => {
    expect(shouldMask({ ...base, mediaItemId: null, watched: new Set(['film']) })).toBe(true);
  });

  describe('who counts as the author', () => {
    it('masks for a viewer this screen does not know yet, whoever wrote it', () => {
      // Two empty ids compare equal and are still nobody's own writing.
      expect(
        shouldMask({ ...base, viewerId: '', authorId: '', mediaItemId: 'film', watched: undefined }),
      ).toBe(true);
      expect(
        shouldMask({ ...base, viewerId: null, authorId: null, mediaItemId: 'film', watched: undefined }),
      ).toBe(true);
      expect(shouldMask({ ...base, viewerId: '', mediaItemId: 'film', watched: undefined })).toBe(true);
    });

    it('masks writing whose author is not known, for a known viewer', () => {
      expect(
        shouldMask({ ...base, authorId: '', mediaItemId: 'film', watched: new Set(['film']) }),
      ).toBe(true);
    });
  });
});
