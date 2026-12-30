import { CANONICAL_GENRES, canonicalGenres } from '@/features/awards/genres';

import { compactGenreKey, genreForQuery, storedLabelsFor } from './genre-aliases';

/** §65.2 #03: the four spellings of science fiction are one request. */
describe('genreForQuery', () => {
  it('answers sci fi, sci-fi, scifi and science fiction with the same genre', () => {
    const answers = ['sci fi', 'sci-fi', 'scifi', 'science fiction', 'Sci-Fi', '  SCI  FI '].map(
      genreForQuery,
    );
    expect(new Set(answers)).toEqual(new Set(['Science Fiction']));
  });

  it('allows a trailing movies, films, shows or series', () => {
    expect(genreForQuery('sci-fi movies')).toBe('Science Fiction');
    expect(genreForQuery('horror films')).toBe('Horror');
    expect(genreForQuery('comedy shows')).toBe('Comedy');
    expect(genreForQuery('rom-com')).toBe('Romance');
  });

  it('leaves title searches alone', () => {
    for (const query of ['MAD', 'mad telugu', 'MAD 2023', 'The Bear', 'Dune Zendaya', 'sci-fi classics', 'the war', 'Don Shah Rukh Khan']) {
      expect(genreForQuery(query)).toBeNull();
    }
  });

  it('answers only from its own alias entries, never from what every object inherits', () => {
    for (const query of ['constructor', 'Constructor movies', 'tostring', 'valueof', 'hasownproperty', 'isprototypeof', 'proto']) {
      expect(genreForQuery(query)).toBeNull();
    }
  });

  it('answers every alias with a genre that has a shelf', () => {
    for (const query of ['scifi', 'romcom', 'docs', 'whodunit', 'westerns', 'war movies']) {
      expect(CANONICAL_GENRES).toContain(genreForQuery(query));
    }
  });

  it('compacts away case, accents, spaces and punctuation', () => {
    expect(compactGenreKey('Sci‑Fi')).toBe('scifi');
    expect(compactGenreKey('Science  Fiction')).toBe('sciencefiction');
    expect(compactGenreKey('Café')).toBe('cafe');
  });

  it('files every stored label under the genre it is read back as', () => {
    for (const genre of CANONICAL_GENRES) {
      for (const label of storedLabelsFor(genre)) {
        expect(canonicalGenres([label]).has(genre)).toBe(true);
      }
    }
  });
});
