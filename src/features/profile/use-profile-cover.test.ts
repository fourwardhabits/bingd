import { readChosenCoverId, resolveCover } from './use-profile-cover';

let mockAnswer: { data: unknown; error: unknown } = { data: null, error: null };
const mockSelects: string[] = [];

jest.mock('@/lib/supabase', () => ({
  supabase: {
    from: (table: string) => {
      const chain = {
        select: (columns: string) => {
          mockSelects.push(`${table}:${columns}`);
          return chain;
        },
        eq: () => chain,
        maybeSingle: () => Promise.resolve(mockAnswer),
      };
      return chain;
    },
  },
}));

beforeEach(() => {
  mockAnswer = { data: null, error: null };
  mockSelects.length = 0;
});

describe('resolveCover (§65.2 #04)', () => {
  const ranked = [
    { mediaItemId: 'no-art' },
    { mediaItemId: 'ranked-1', backdropPath: '/r1.jpg' },
    { mediaItemId: 'ranked-2', posterPath: '/r2.jpg' },
  ];

  it('prefers the chosen cover, backdrop first', () => {
    const cover = resolveCover({ id: 'chosen', backdrop_path: '/c.jpg', poster_path: '/p.jpg' }, ranked);
    expect(cover).toMatchObject({ source: 'chosen', mediaItemId: 'chosen' });
    expect(cover.uri).toContain('/c.jpg');
  });

  it('falls back to the first Top ranked title with art, never anything else', () => {
    const cover = resolveCover(null, ranked);
    expect(cover).toMatchObject({ source: 'automatic', mediaItemId: 'ranked-1' });
  });

  it('draws the neutral backdrop when nothing has art', () => {
    expect(resolveCover(null, [{ mediaItemId: 'bare' }])).toEqual({ source: 'none', uri: null, mediaItemId: null });
  });

  it('ignores a chosen row with no art and keeps going', () => {
    const cover = resolveCover({ id: 'chosen', backdrop_path: null, poster_path: null }, ranked);
    expect(cover.source).toBe('automatic');
  });
});

describe('readChosenCoverId', () => {
  it('reads only the cover column through public_profiles', async () => {
    mockAnswer = { data: { cover_media_item_id: 'film-1' }, error: null };
    expect(await readChosenCoverId('user-1')).toBe('film-1');
    expect(mockSelects).toEqual(['public_profiles:cover_media_item_id']);
  });

  it('reads an older backend without the column as automatic', async () => {
    for (const code of ['42703', 'PGRST204']) {
      mockAnswer = { data: null, error: { code, message: 'column does not exist' } };
      expect(await readChosenCoverId('user-1')).toBeNull();
    }
  });

  it('reads a profile the viewer may not see as automatic, and surfaces other errors', async () => {
    mockAnswer = { data: null, error: null };
    expect(await readChosenCoverId('private-1')).toBeNull();
    mockAnswer = { data: null, error: { code: '08006', message: 'connection failure' } };
    await expect(readChosenCoverId('user-1')).rejects.toMatchObject({ code: '08006' });
  });
});
