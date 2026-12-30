import { mayFetchNextNow, wallPaging, type PagingFlags } from './wall-paging';

const flags = (over: Partial<PagingFlags>): PagingFlags => ({
  hasData: true,
  isError: false,
  hasNextPage: true,
  isFetchingNextPage: false,
  isFetchNextPageError: false,
  ...over,
});

it('pages on while the wall is healthy', () => {
  expect(wallPaging(flags({}))).toEqual({
    firstLoadFailed: false,
    nextPageFailed: false,
    retryingNextPage: false,
    mayFetchNext: true,
  });
});

it('keeps the full-page failure for a first load that never arrived', () => {
  const state = wallPaging(flags({ hasData: false, isError: true, hasNextPage: false }));
  expect(state.firstLoadFailed).toBe(true);
  expect(state.nextPageFailed).toBe(false);
  expect(state.mayFetchNext).toBe(false);
});

it('keeps loaded titles when the next page fails, and fetches nothing on its own', () => {
  const state = wallPaging(flags({ isError: true, isFetchNextPageError: true }));
  expect(state.firstLoadFailed).toBe(false);
  expect(state.nextPageFailed).toBe(true);
  expect(state.mayFetchNext).toBe(false);
});

it('shows a retry in flight as retrying, not as failed, and still fetches nothing else', () => {
  const state = wallPaging(
    flags({ isError: true, isFetchNextPageError: true, isFetchingNextPage: true }),
  );
  expect(state.nextPageFailed).toBe(false);
  expect(state.retryingNextPage).toBe(true);
  expect(state.mayFetchNext).toBe(false);
});

it('one request at a time, and none past the end', () => {
  expect(wallPaging(flags({ isFetchingNextPage: true })).mayFetchNext).toBe(false);
  expect(wallPaging(flags({ hasNextPage: false })).mayFetchNext).toBe(false);
});

it('a failed refresh over loaded pages keeps them and is not a page failure', () => {
  const state = wallPaging(flags({ isError: true }));
  expect(state.firstLoadFailed).toBe(false);
  expect(state.nextPageFailed).toBe(false);
});

describe('the live gate', () => {
  const state = (over: Record<string, unknown>) => ({
    status: 'success',
    fetchStatus: 'idle',
    fetchMeta: null,
    data: { pages: [{ next: { media_item_id: 'film-19' } }] },
    ...over,
  });
  const forward = { fetchMore: { direction: 'forward' } };

  it('allows a next page on a settled, healthy wall with more to read', () => {
    expect(mayFetchNextNow(state({}))).toBe(true);
  });
  it('refuses while anything is in flight, a page or a refresh', () => {
    expect(mayFetchNextNow(state({ fetchStatus: 'fetching', fetchMeta: forward }))).toBe(false);
    expect(mayFetchNextNow(state({ fetchStatus: 'fetching' }))).toBe(false);
  });
  it('refuses after a failed page, the moment it is in the cache', () => {
    expect(mayFetchNextNow(state({ status: 'error', fetchMeta: forward }))).toBe(false);
  });
  it('refuses past the end and before anything loaded', () => {
    expect(mayFetchNextNow(state({ data: { pages: [{ next: null }] } }))).toBe(false);
    expect(mayFetchNextNow(state({ data: undefined }))).toBe(false);
    expect(mayFetchNextNow(undefined)).toBe(false);
  });
});
