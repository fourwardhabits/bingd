import { act, renderHook, waitFor } from '@testing-library/react-native';

import { AdapterError } from '@/lib/tmdb-adapter';

import { clearProviderCooldown } from './provider-budget';
import { useDebounced, useSeasons, useTitleSearch, yearOf } from './use-title-search';

const mockRpc = jest.fn();
const mockSeasons = jest.fn();
const mockSearchProvider = jest.fn();

// The adapter is the network boundary this hook is allowed to cross, so it is faked
// rather than reached. Its error type has to be a real class: the hook uses
// `instanceof` to tell a rate limit apart from an ordinary failure.
jest.mock('@/lib/tmdb-adapter', () => ({
  searchProvider: (...args: unknown[]) => mockSearchProvider(...args),
  // The hook asks for titles and performers together; a bare title list from the stub is
  // read as titles with no performers.
  searchProviderWithPeople: (...args: unknown[]) => mockSearchProvider(...args),
  AdapterError: class AdapterError extends Error {
    code: string;
    constructor(code: string, message: string) {
      super(message);
      this.code = code;
    }
    get isRateLimit() {
      return this.code === 'BG429';
    }
  },
}));

type Read = { columns: string; filters: Record<string, unknown>; order: string[] };
// Prefixed so jest allows the mock factory below to reach it.
let mockRead: Read;

jest.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: (...args: unknown[]) => mockRpc(...args),
    from: () => {
      const chain = {
        select: (columns: string) => {
          mockRead.columns = columns;
          return chain;
        },
        eq: (column: string, value: unknown) => {
          mockRead.filters[column] = value;
          return chain;
        },
        // The genre and season-count joins the local pass makes once it has ids.
        // Terminal, like `order`, so it resolves rather than returning the chain.
        in: () => Promise.resolve({ data: [], error: null }),
        order: (column: string) => {
          mockRead.order.push(column);
          return mockSeasons();
        },
      };
      return chain;
    },
  },
  startSessionRefresh: () => () => {},
}));

// The hook under test is the debounce and the enabling rule. React Query is replaced by a
// thin stand-in so neither a QueryClientProvider nor its retry timers stand between the
// assertion and what was actually sent to the server.
jest.mock('@tanstack/react-query', () => {
  const { useEffect, useState } = jest.requireActual('react');
  return {
    keepPreviousData: 'keepPreviousData',
    // `useSeasons` passes it as the queryFn when there is no series. The stand-in never
    // calls a disabled query's queryFn, so its value only has to exist; what a refetch
    // does with it is covered against a real client in `use-seasons.test.tsx`.
    skipToken: Symbol('skipToken'),
    // Later pages are covered against a real client in `use-title-search.pages.test.tsx`;
    // here no page past the first is ever asked for, so the list of queries is empty.
    useQueries: ({ combine }: any) => (combine ? combine([]) : []),
    useQuery: ({ queryKey, queryFn, enabled }: any) => {
      const [data, setData] = useState(undefined);
      const [error, setError] = useState(undefined);
      const [fetching, setFetching] = useState(false);
      const [fetched, setFetched] = useState(false);

      useEffect(() => {
        if (!enabled) return undefined;
        let live = true;
        setFetching(true);
        void Promise.resolve(queryFn())
          .then((value: unknown) => {
            if (live) setData(value);
          })
          .catch((cause: unknown) => {
            if (live) setError(cause);
          })
          .finally(() => {
            if (!live) return;
            setFetching(false);
            setFetched(true);
          });
        return () => {
          live = false;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, [JSON.stringify(queryKey), enabled]);

      return {
        data,
        error,
        isPending: data === undefined && enabled,
        isError: Boolean(error),
        // Always false here. The real flag marks the previous query's rows standing in
        // for this one's; the stub resolves each queryFn into its own state, so there
        // is no such thing, and reporting true would suppress the provider pass in
        // every test below.
        isPlaceholderData: false,
        isFetching: fetching,
        isFetched: fetched,
      };
    },
  };
});

beforeEach(() => {
  // Module state shared by both provider searches; a rate-limit test must not switch the
  // provider off for every test after it.
  clearProviderCooldown();
  mockRpc.mockReset();
  mockRpc.mockResolvedValue({ data: [], error: null });
  mockRead = { columns: '', filters: {}, order: [] };
  mockSeasons.mockReset();
  mockSeasons.mockResolvedValue({ data: [], error: null });
  mockSearchProvider.mockReset();
  mockSearchProvider.mockResolvedValue([]);
});

/** A row as `search_titles` returns it, before the hook joins genres onto it. */
const localRow = (id: string, title: string) => ({
  id,
  kind: 'movie',
  title,
  release_date: '2010-01-01',
  poster_path: null,
  provenance: 'wikidata',
});

/** A row as the adapter returns it: already Bingd-shaped, and already enriched. */
const remoteRow = (id: string, title: string) => ({
  ...localRow(id, title),
  poster_path: '/from-tmdb.jpg',
  provenance: 'tmdb',
  genres: ['Drama'],
  runtime_minutes: 148,
});

describe('useDebounced', () => {
  it('settles on the last value rather than on every one along the way', async () => {
    const { result, rerender } = await renderHook<string, { value: string }>(
      ({ value }) => useDebounced(value, 400),
      { initialProps: { value: 'i' } },
    );

    await rerender({ value: 'in' });
    await rerender({ value: 'ince' });
    await rerender({ value: 'incep' });

    // Still the first value: a fast typist must not produce five requests.
    expect(result.current).toBe('i');

    await waitFor(() => expect(result.current).toBe('incep'));
  });
});

/**
 * A real wait, not `waitFor`.
 *
 * `waitFor` returns the moment its callback passes, which for "nothing has happened yet" is
 * immediately — before any debounce could have fired. Both tests below are about something
 * *not* happening within a window, so the window has to actually elapse.
 */
const wait = (ms: number) =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });

describe('useTitleSearch', () => {
  it('does not search until there are two characters to search with', async () => {
    const { result, rerender } = await renderHook<
      ReturnType<typeof useTitleSearch>,
      { q: string }
    >(({ q }) => useTitleSearch(q), { initialProps: { q: '' } });

    expect(result.current.idle).toBe(true);

    await rerender({ q: 'i' });
    await wait(400);

    // Well past the debounce, so a floor of one would have searched by now.
    expect(result.current.idle).toBe(true);
    expect(mockRpc).not.toHaveBeenCalled();

    await rerender({ q: 'in' });
    await waitFor(() => expect(mockRpc).toHaveBeenCalled());
    expect(result.current.idle).toBe(false);
  });

  it('holds a keystroke back long enough to be worth batching', async () => {
    // The floor above only proves that one character does not search. This proves the
    // second character does not search *immediately*: with no debounce a fast typist sends
    // one request per keystroke, which is the cost this hook exists to avoid.
    const { rerender } = await renderHook<ReturnType<typeof useTitleSearch>, { q: string }>(
      ({ q }) => useTitleSearch(q),
      { initialProps: { q: '' } },
    );

    await rerender({ q: 'in' });
    await wait(60);
    expect(mockRpc).not.toHaveBeenCalled();

    await waitFor(() => expect(mockRpc).toHaveBeenCalledTimes(1));
  });

  it('trims before searching, so a trailing space is not a second query', async () => {
    await renderHook(() => useTitleSearch('  inception  '));

    await waitFor(() => expect(mockRpc).toHaveBeenCalled());
    expect(mockRpc).toHaveBeenCalledWith('search_titles', {
      p_query: 'inception',
      p_limit: 25,
    });
  });

  it('returns an array even before the first answer arrives', async () => {
    // The list renders straight off this. Undefined here is a crash in FlashList rather
    // than an empty state.
    const { result } = await renderHook(() => useTitleSearch('inception'));
    expect(Array.isArray(result.current.results)).toBe(true);
  });

  it('asks for the results it can show and no more', async () => {
    await renderHook(() => useTitleSearch('inception'));
    await waitFor(() => expect(mockRpc).toHaveBeenCalled());

    // The server caps at 50 regardless; asking for 25 keeps the payload to what a person
    // will actually scroll through before retyping.
    expect(mockRpc.mock.calls[0][1].p_limit).toBe(25);
  });
});

/**
 * The second pass, which is the difference between a catalogue that looks small and one
 * that looks broken. The seed is a few hundred Wikidata titles, so most searches miss.
 */
describe('useTitleSearch reaching past the local catalogue', () => {
  /** Past both debounces — the provider's is deliberately the slower of the two. */
  const settle = () => wait(700);

  it('asks the provider when the local catalogue comes back thin', async () => {
    await renderHook(() => useTitleSearch('inception'));
    await settle();

    // Twenty, which is one TMDB page and the adapter's own cap. Asking for twelve
    // fetched a page of twenty and threw eight of it away after paying for them.
    expect(mockSearchProvider).toHaveBeenCalledWith('inception', 20, 1);
  });

  /**
   * The founder's `spiderman` report, as a test.
   *
   * The catalogue held six Spider-Man films and the provider gate let anything with six
   * or more local rows through unasked, so the one title the user was looking for — the
   * newest, most popular entry in the franchise — could not appear at any position.
   * Typing *more* of the name found it, because a narrower query matched nothing locally
   * and was therefore allowed out to TMDB.
   *
   * Deliberately no Spider-Man in this test. The bug is not about that franchise; it is
   * about a row count being treated as evidence that the catalogue had answered, when
   * the catalogue only ever holds what somebody already searched for.
   */
  it('still asks the provider when the local catalogue answered in full', async () => {
    mockRpc.mockResolvedValue({
      data: Array.from({ length: 9 }, (_, i) => localRow(`local-${i}`, `Film ${i}`)),
      error: null,
    });

    await renderHook(() => useTitleSearch('inception'));
    await settle();

    expect(mockSearchProvider).toHaveBeenCalledWith('inception', 20, 1);
  });

  it('waits longer than the local pass before spending a provider request', async () => {
    // Typed rather than mounted with. useDebounced seeds its state with whatever it is
    // first given, so a hook mounted straight onto a full query has nothing to debounce
    // — which never happens on the screen, where input starts empty and grows.
    const { rerender } = await renderHook<ReturnType<typeof useTitleSearch>, { q: string }>(
      ({ q }) => useTitleSearch(q),
      { initialProps: { q: '' } },
    );

    await rerender({ q: 'inception' });

    // Past the local debounce and short of the provider's: the cheap query has gone and
    // the expensive one has not.
    await wait(300);
    expect(mockRpc).toHaveBeenCalled();
    expect(mockSearchProvider).not.toHaveBeenCalled();

    await waitFor(() => expect(mockSearchProvider).toHaveBeenCalled());
  });

  it('adds a provider result the local pass never had', async () => {
    mockSearchProvider.mockResolvedValue([remoteRow('remote-1', 'Dune: Part Two')]);

    const { result } = await renderHook(() => useTitleSearch('dune'));
    await settle();

    await waitFor(() => expect(result.current.results).toHaveLength(1));
    expect(result.current.results[0]?.id).toBe('remote-1');
  });

  /**
   * The merge is on id and it can be, because the adapter upserts before it answers: a
   * title in both passes is genuinely one row. What makes this worth a test is which
   * copy wins — the local one's poster is null and the provider just filled it in, so
   * preferring local would show blank artwork for a title it had only just fetched.
   */
  it('prefers the provider copy of a row both passes returned', async () => {
    mockRpc.mockResolvedValue({ data: [localRow('shared', 'Dune')], error: null });
    mockSearchProvider.mockResolvedValue([remoteRow('shared', 'Dune')]);

    const { result } = await renderHook(() => useTitleSearch('dune'));
    await settle();

    await waitFor(() => expect(result.current.results[0]?.poster_path).toBe('/from-tmdb.jpg'));
    expect(result.current.results).toHaveLength(1);
  });

  /**
   * **A confirmed match leads, once, with what matched** (B403Q). The adapter found MAD
   * through the typed language; the local pass, answering first, had it too, unmarked and
   * behind a prefix match. The marked copy goes first and the local copy is not shown again.
   */
  it('puts a row the adapter confirmed ahead of the local rows, once, keeping its match', async () => {
    mockRpc.mockResolvedValue({ data: [localRow('madness', 'Madness'), localRow('mad-te', 'MAD')], error: null });
    mockSearchProvider.mockResolvedValue([
      { ...remoteRow('mad-te', 'MAD'), match: { language: 'te' } },
      remoteRow('mad-2016', 'Mad'),
    ]);

    const { result } = await renderHook(() => useTitleSearch('mad telugu'));
    await settle();

    await waitFor(() => expect(result.current.results.map((row) => row.id)).toEqual(['mad-te', 'madness', 'mad-2016']));
    expect(result.current.results[0]?.match).toEqual({ language: 'te' });
  });

  it('keeps the usual order when nothing was confirmed', async () => {
    mockRpc.mockResolvedValue({ data: [localRow('madness', 'Madness'), localRow('mad-te', 'MAD')], error: null });
    mockSearchProvider.mockResolvedValue([remoteRow('mad-te', 'MAD'), remoteRow('mad-2016', 'Mad')]);

    const { result } = await renderHook(() => useTitleSearch('mad telugu'));
    await settle();

    await waitFor(() => expect(result.current.results.map((row) => row.id)).toEqual(['madness', 'mad-te', 'mad-2016']));
  });

  /**
   * **A title and a year** (B1225). "MAD 2023" has no cue — a year is on every row — and a
   * warm local row holding all the words led it. The title of that name from that year
   * leads instead; several of them keep their order, and nothing else moves.
   */
  it('puts the title of that name from the typed year first, ahead of a warm local row', async () => {
    const pirette = { ...localRow('pirette', 'François Pirette : Mad In Belgium 2023'), release_date: '2023-03-01' };
    mockRpc.mockResolvedValue({ data: [pirette], error: null });
    mockSearchProvider.mockResolvedValue([
      { ...remoteRow('pirette', 'François Pirette : Mad In Belgium 2023'), release_date: '2023-03-01' },
      { ...remoteRow('mad-2016', 'MAD'), release_date: '2016-05-01' },
      { ...remoteRow('mad-2023', 'MAD'), release_date: '2023-09-29' },
    ]);

    const { result } = await renderHook(() => useTitleSearch('MAD 2023'));
    await settle();

    await waitFor(() =>
      expect(result.current.results.map((row) => row.id)).toEqual(['mad-2023', 'pirette', 'mad-2016']),
    );
  });

  it('keeps several titles of that name from that year in their order', async () => {
    mockSearchProvider.mockResolvedValue([
      { ...remoteRow('mad-love', 'MAD Love'), release_date: '2023-02-01' },
      { ...remoteRow('mad-a', 'MAD'), release_date: '2023-01-01' },
      { ...remoteRow('mad-2016', 'MAD'), release_date: '2016-05-01' },
      { ...remoteRow('mad-b', 'MAD'), release_date: '2023-11-01' },
    ]);

    const { result } = await renderHook(() => useTitleSearch('MAD (2023)'));
    await settle();

    await waitFor(() =>
      expect(result.current.results.map((row) => row.id)).toEqual(['mad-a', 'mad-b', 'mad-love', 'mad-2016']),
    );
  });

  // Preservation: a title that itself ends in a year is still the exact one.
  it('still leads with a title that is the whole query, year and all', async () => {
    mockSearchProvider.mockResolvedValue([
      { ...remoteRow('br-1982', 'Blade Runner'), release_date: '1982-06-25' },
      { ...remoteRow('br-2049', 'Blade Runner 2049'), release_date: '2017-10-06' },
    ]);

    const { result } = await renderHook(() => useTitleSearch('Blade Runner 2049'));
    await settle();

    await waitFor(() => expect(result.current.results.map((row) => row.id)).toEqual(['br-2049', 'br-1982']));
  });

  /**
   * **Page 1 answers only the query on screen** (B1225), as later pages do. In the window
   * between the local debounce and the provider's, the provider key still names the previous
   * query; its confirmed rows, with their cues, must not lead this one's list.
   */
  it('lets no previous query’s confirmed rows lead while the provider is still on its way', async () => {
    mockRpc.mockImplementation((_fn: string, args: { p_query: string }) =>
      Promise.resolve({
        data:
          args.p_query === 'mad telugu'
            ? [localRow('madness', 'Madness'), localRow('mad-te', 'MAD')]
            : [localRow('madness', 'Madness'), localRow('mad-ta', 'MAD')],
        error: null,
      }),
    );
    mockSearchProvider.mockImplementation((q: string) =>
      q === 'mad telugu'
        ? Promise.resolve([{ ...remoteRow('mad-te', 'MAD'), match: { language: 'te' } }])
        : new Promise(() => {}),
    );
    const { result, rerender } = await renderHook<ReturnType<typeof useTitleSearch>, { q: string }>(
      ({ q }) => useTitleSearch(q),
      { initialProps: { q: 'mad telugu' } },
    );
    await settle();
    await waitFor(() => expect(result.current.results[0]?.match).toEqual({ language: 'te' }));

    await rerender({ q: 'mad tamil' });
    // Past the local debounce, short of the provider's.
    await wait(400);
    await waitFor(() => expect(result.current.results.map((row) => row.id)).toEqual(['madness', 'mad-ta']));
    expect(result.current.results.some((row) => row.match?.language === 'te')).toBe(false);
  });

  it('reports a rate limit without throwing away the local results', async () => {
    mockRpc.mockResolvedValue({ data: [localRow('local-1', 'Dune')], error: null });
    mockSearchProvider.mockRejectedValue(new AdapterError('BG429', 'slow down'));

    const { result } = await renderHook(() => useTitleSearch('dune'));
    await settle();

    await waitFor(() => expect(result.current.providerRateLimited).toBe(true));
    expect(result.current.results).toHaveLength(1);
    expect(result.current.isError).toBe(false);
  });

  it('does not call a failed lookup an exhaustive one', async () => {
    // The distinction the empty state hangs on. A down adapter used to satisfy
    // providerExhausted, so a missing TMDB key rendered as "nothing matches" —
    // the catalogue confidently reporting the absence of a film it never
    // managed to ask about.
    mockSearchProvider.mockRejectedValue(new AdapterError('BG500', 'no key configured'));

    const { result } = await renderHook(() => useTitleSearch('spiderman'));
    await settle();

    await waitFor(() => expect(result.current.providerFailed).toBe(true));
    expect(result.current.providerExhausted).toBe(false);
  });

  /**
   * The power-logger's budget (2026-09-13). Each of these used to be a charged request
   * that bought nothing, and the fixes are asserted as counts of what was actually sent.
   */
  it('spends one request on a title typed at speed, not one per keystroke', async () => {
    const { rerender } = await renderHook<ReturnType<typeof useTitleSearch>, { q: string }>(
      ({ q }) => useTitleSearch(q),
      { initialProps: { q: '' } },
    );

    for (const prefix of [
      'i',
      'in',
      'inc',
      'ince',
      'incep',
      'incept',
      'incepti',
      'inceptio',
      'inception',
    ]) {
      await rerender({ q: prefix });
      await wait(120);
    }
    await wait(1000);

    expect(mockSearchProvider.mock.calls).toEqual([['inception', 20, 1]]);
  });

  it('does not re-spend on a query that differs only in case or spacing', async () => {
    const { rerender } = await renderHook<ReturnType<typeof useTitleSearch>, { q: string }>(
      ({ q }) => useTitleSearch(q),
      { initialProps: { q: 'Network' } },
    );
    await wait(1000);

    await rerender({ q: 'network ' });
    await wait(1000);
    await rerender({ q: 'NETWORK' });
    await wait(1000);

    expect(mockSearchProvider.mock.calls).toEqual([['network', 20, 1]]);
  });

  it('spends nothing on either pass when the screen draws no titles', async () => {
    const { result } = await renderHook(() => useTitleSearch('leonardo', { wide: false }));
    await wait(1000);

    // Neither pass: Users and Cast draw no title (B403Q). Back on All the query is asked for.
    expect(mockRpc).not.toHaveBeenCalled();
    expect(mockSearchProvider).not.toHaveBeenCalled();
    // Still not idle, so the chips stay on screen.
    expect(result.current.idle).toBe(false);
    expect(result.current.providerFailed).toBe(false);
    expect(result.current.providerRateLimited).toBe(false);
  });

  it('asks nothing more of the provider this hour once it has refused, and says until when', async () => {
    mockSearchProvider.mockRejectedValue(new AdapterError('BG429', 'slow down'));
    const before = Date.now();
    const { result, rerender } = await renderHook<
      ReturnType<typeof useTitleSearch>,
      { q: string }
    >(({ q }) => useTitleSearch(q), { initialProps: { q: 'dune' } });
    await waitFor(() => expect(result.current.providerRateLimited).toBe(true));
    expect(mockSearchProvider).toHaveBeenCalledTimes(1);

    // Every request before the hour turns is guaranteed a refusal, so none is made.
    await rerender({ q: 'arrival' });
    await wait(1000);
    await rerender({ q: 'sicario' });
    await wait(1000);

    expect(mockSearchProvider).toHaveBeenCalledTimes(1);
    expect(result.current.providerRateLimited).toBe(true);
    expect(result.current.providerFailed).toBe(true);
    const hour = 60 * 60_000;
    // The top of the hour after the refusal, bounded on both sides rather than recomputed
    // now, so a run that crosses an hour boundary cannot fail it.
    const nextHour = (at: number) => Math.ceil((at + 1) / hour) * hour;
    expect(result.current.providerAvailableAt).toBeGreaterThanOrEqual(nextHour(before));
    expect(result.current.providerAvailableAt).toBeLessThanOrEqual(nextHour(Date.now()));
  });

  it('hands on the performers the same provider answer named, without a second request', async () => {
    const leo = {
      id: 6193,
      name: 'Leonardo DiCaprio',
      profilePath: null,
      knownFor: [],
      popularity: 7.8,
    };
    mockSearchProvider.mockResolvedValue({
      titles: [remoteRow('r1', 'Titanic')],
      people: [leo],
    });

    const { result } = await renderHook(() => useTitleSearch('leonardo dicaprio'));
    await settle();

    await waitFor(() => expect(result.current.providerPeople).toEqual([leo]));
    expect(result.current.results.map((row) => row.id)).toEqual(['r1']);
    expect(mockSearchProvider).toHaveBeenCalledTimes(1);
  });

  it('holds the last performers while a refined query is still on its way', async () => {
    // Dropping them on every keystroke made the Cast section vanish and return a second
    // later, moving the rows below it. The screen re-checks each against the new query.
    const leo = {
      id: 6193,
      name: 'Leonardo DiCaprio',
      profilePath: null,
      knownFor: [],
      popularity: 7.8,
    };
    mockSearchProvider.mockResolvedValueOnce({ titles: [], people: [leo] });
    const { result, rerender } = await renderHook<
      ReturnType<typeof useTitleSearch>,
      { q: string }
    >(({ q }) => useTitleSearch(q), { initialProps: { q: 'leonardo dicaprio' } });
    await waitFor(() => expect(result.current.providerPeople).toEqual([leo]));

    // The next answer never arrives inside this test.
    mockSearchProvider.mockImplementation(() => new Promise(() => {}));
    await rerender({ q: 'leonardo' });
    await wait(1000);

    expect(mockSearchProvider).toHaveBeenLastCalledWith('leonardo', 20, 1);
    expect(result.current.providerPeople).toEqual([leo]);
  });

  it('hands on no performers where the screen draws no titles', async () => {
    mockSearchProvider.mockResolvedValue({
      titles: [],
      people: [{ id: 1, name: 'A', profilePath: null, knownFor: [], popularity: 9 }],
    });

    const { result } = await renderHook(() => useTitleSearch('leonardo', { wide: false }));
    await settle();

    expect(result.current.providerPeople).toEqual([]);
  });

  it('calls a successful empty lookup exhaustive', async () => {
    const { result } = await renderHook(() => useTitleSearch('zzzzzz'));
    await settle();

    await waitFor(() => expect(result.current.providerExhausted).toBe(true));
    expect(result.current.providerFailed).toBe(false);
  });
});

describe('useSeasons', () => {
  it('reads the seasons of one series, in season order', async () => {
    // Without kind = 'season' this returns the series itself alongside its seasons, and the
    // picker offers the user something the database will refuse to log (AD-1). Without the
    // ordering, seasons appear in whatever order the planner chose.
    await renderHook(() => useSeasons('series-1'));

    await waitFor(() => expect(mockSeasons).toHaveBeenCalled());
    expect(mockRead.filters).toEqual({ parent_id: 'series-1', kind: 'season' });
    expect(mockRead.order).toEqual(['season_number']);
  });

  it('carries the poster, so a season is not always a placeholder', async () => {
    await renderHook(() => useSeasons('series-1'));

    await waitFor(() => expect(mockSeasons).toHaveBeenCalled());
    expect(mockRead.columns).toMatch(/poster_path/);
  });

  it('asks for nothing until there is a series', async () => {
    await renderHook(() => useSeasons(null));
    expect(mockSeasons).not.toHaveBeenCalled();
  });
});

describe('yearOf', () => {
  it('takes the year from a date and nothing from null', () => {
    expect(yearOf('2010-07-08')).toBe(2010);
    expect(yearOf(null)).toBeNull();
  });
});

describe('abbreviated title searches', () => {
  const old = { ...localRow('tv-movie', 'Dr. Strange'), release_date: '1978-09-06' };
  const unrelated = localRow('strangelove', 'Dr. Strangelove');
  const film = { ...localRow('film', 'Doctor Strange'), release_date: '2016-10-25' };
  const sequel = localRow('sequel', 'Doctor Strange in the Multiverse of Madness');

  it.each(['dr strang', 'Dr. Strange', 'dr strange', 'Doctor Strange', 'DR.STRANGE'])(
    'includes both franchise films in the All preview and keeps the 1978 original for %s',
    async (input) => {
      mockRpc.mockImplementation((_, { p_query }) =>
        Promise.resolve({
          data: p_query.startsWith('doctor ') ? [sequel, film] : [unrelated, old],
          error: null,
        }),
      );
      const { result } = await renderHook(() => useTitleSearch(input));
      await waitFor(() => expect(result.current.results).toHaveLength(4));
      const ids = result.current.results.map((row) => row.id);
      expect(ids[0]).toBe('film');
      expect(ids.slice(0, 3)).toEqual(expect.arrayContaining(['sequel', 'tv-movie']));
      expect(mockSearchProvider).toHaveBeenCalledTimes(1);
      expect(mockSearchProvider.mock.calls[0][0]).toMatch(/^doctor strang(e)?$/);
    },
  );

  it('requests the full spelling when the local catalogue only has the older movie', async () => {
    mockRpc.mockResolvedValue({ data: [old], error: null });
    mockSearchProvider.mockResolvedValue([remoteRow('film', 'Doctor Strange'), sequel]);
    const { result } = await renderHook(() => useTitleSearch('dr strange'));
    await waitFor(() => expect(result.current.results).toHaveLength(3));
    expect(result.current.results[0]?.id).toBe('film');
    expect(mockSearchProvider).toHaveBeenCalledWith('doctor strange', 20, 1);
  });

  it('keeps the literal result when only the alternate lookup fails', async () => {
    mockRpc.mockResolvedValueOnce({ data: [old], error: null });
    mockRpc.mockResolvedValueOnce({ data: null, error: new Error('offline') });
    const { result } = await renderHook(() => useTitleSearch('dr strange 1978'));
    await waitFor(() => expect(result.current.results[0]?.id).toBe('tv-movie'));
    expect(mockSearchProvider).toHaveBeenCalledWith('dr strange 1978', 20, 1);
  });

  it('skips both spellings in people-only searches', async () => {
    await renderHook(() => useTitleSearch('Dr. Strange', { wide: false }));
    expect(mockRpc).not.toHaveBeenCalled();
    expect(mockSearchProvider).not.toHaveBeenCalled();
  });

  it('honors a specific year across short and full spellings', async () => {
    mockRpc.mockResolvedValue({ data: [film, old], error: null });
    const { result } = await renderHook(() => useTitleSearch('Doctor Strange (1978)'));
    await waitFor(() => expect(result.current.results[0]?.id).toBe('tv-movie'));
    expect(mockSearchProvider).toHaveBeenCalledWith('doctor strange (1978)', 20, 1);
  });

  it.each([
    ['Dr. Strangelove', 'doctor strangelove'],
    ['Mr. Fox', 'mister fox'],
    ['mrs doubtfire', 'missus doubtfire'],
    ['st vincent', 'saint vincent'],
    ['Professor X', 'prof x'],
  ])('adds a local alternate without changing the provider title for %s', async (input, other) => {
    await renderHook(() => useTitleSearch(input));
    expect(mockRpc).toHaveBeenCalledWith('search_titles', { p_query: other, p_limit: 25 });
    expect(mockSearchProvider).toHaveBeenCalledWith(input.toLowerCase(), 20, 1);
    expect(mockSearchProvider).toHaveBeenCalledTimes(1);
  });
});
