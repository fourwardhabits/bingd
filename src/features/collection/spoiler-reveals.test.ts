import { spoilerRevealKey } from './spoiler-reveals';

/**
 * What one remembered reveal is about (B1225): this reader, this kind of writing, this id
 * and these exact words. The remembering itself is asserted where a reader meets it, in
 * `SpoilerNote.reveal.test.tsx`; this is the part that decides what counts as "the same".
 */
describe('spoilerRevealKey', () => {
  const base = { viewerId: 'viewer-1', kind: 'review', id: 'review-1' } as const;

  it('names nothing without a reader or an id, so nothing is remembered for them', () => {
    expect(spoilerRevealKey(null, 'words')).toBeNull();
    expect(spoilerRevealKey(undefined, 'words')).toBeNull();
    expect(spoilerRevealKey({ ...base, viewerId: '' }, 'words')).toBeNull();
    expect(spoilerRevealKey({ ...base, viewerId: null }, 'words')).toBeNull();
    expect(spoilerRevealKey({ ...base, id: '' }, 'words')).toBeNull();
    expect(spoilerRevealKey({ kind: 'review', viewerId: 'viewer-1' }, 'words')).toBeNull();
  });

  it('is the same for the same reader, kind, id and words, wherever it is asked', () => {
    expect(spoilerRevealKey({ ...base }, 'words')).toBe(spoilerRevealKey(base, 'words'));
  });

  it('differs when any one of the four differs, an edit of one space included', () => {
    const keys = [
      spoilerRevealKey(base, 'words'),
      spoilerRevealKey({ ...base, viewerId: 'viewer-2' }, 'words'),
      spoilerRevealKey({ ...base, kind: 'comment' }, 'words'),
      spoilerRevealKey({ ...base, id: 'review-2' }, 'words'),
      spoilerRevealKey(base, 'words '),
    ];

    expect(new Set(keys).size).toBe(keys.length);
  });

  it('cannot be forged by moving text from one field into the next', () => {
    expect(spoilerRevealKey({ ...base, id: 'a","b' }, 'c')).not.toBe(
      spoilerRevealKey({ ...base, id: 'a' }, 'b","c'),
    );
  });
});
