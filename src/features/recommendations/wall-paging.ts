/**
 * What a paged wall may do next, from the four flags an infinite query reports (L1e, §65.2 #06).
 *
 * The defect this answers, reproduced on the recovered app in both layouts with real
 * `top_rated_titles` (23 films, 5 raters): page two is interrupted, and the screen drew the
 * full-page "Could not load Top Rated" over the twenty titles it already had — TanStack
 * sets the query's status to `error` for a failed `fetchNextPage` while keeping every page
 * it loaded. Try again was `refetch()`, which re-reads the pages that loaded (page one)
 * and never the one that failed, so the reader had to scroll down again for the last three.
 * And nothing stopped a failure feeding itself: every scroll event, and the filtered wall's
 * auto-advance on every settle, asked for the failed page again — each request three
 * attempts under the app's `retry: 2`.
 *
 * So, deliberately:
 *
 * - **A first-load failure** (no page has ever arrived) keeps the existing full-page state
 *   and its Try again, which is a whole refetch because there is nothing to keep.
 * - **A next-page failure** keeps every loaded title where it is, and the only way forward
 *   is an explicit retry of *that* cursor (`fetchNextPage`, which derives the cursor from
 *   the last page that did arrive — so it is the failed one, and page one is not re-read).
 * - **Nothing automatic follows a failure.** Scrolling and the filtered auto-advance are
 *   both gated on `mayFetchNext`, which is false from the moment a next page fails until
 *   a read succeeds — a retry, or a pull to refresh.
 *
 * Pure, so the rule is one table both layouts read rather than conditions spread through a
 * screen.
 */
export type PagingFlags = {
  /** At least one page has arrived (an infinite query) or the data is present (a query). */
  hasData: boolean;
  isError: boolean;
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
  isFetchNextPageError: boolean;
};

export type WallPaging = {
  /** Nothing loaded and the read failed: the full-page failure, as before. */
  firstLoadFailed: boolean;
  /** Titles are on screen and the next page failed: keep them, offer a retry. */
  nextPageFailed: boolean;
  /** The failed page is being asked for again, by the reader's retry. */
  retryingNextPage: boolean;
  /** Scrolling, or the filtered auto-advance, may ask for the next page now. */
  mayFetchNext: boolean;
};

export function wallPaging(flags: PagingFlags): WallPaging {
  const failedForward = flags.hasData && flags.isFetchNextPageError;
  return {
    firstLoadFailed: flags.isError && !flags.hasData,
    nextPageFailed: failedForward && !flags.isFetchingNextPage,
    retryingNextPage: failedForward && flags.isFetchingNextPage,
    mayFetchNext:
      flags.hasData &&
      flags.hasNextPage &&
      !flags.isFetchingNextPage &&
      !flags.isFetchNextPageError,
  };
}

/** The slice of a TanStack infinite-query state the gate reads. */
export type LivePagingState = {
  status: string;
  fetchStatus: string;
  fetchMeta: unknown;
  data: { pages: readonly { next: unknown }[] } | undefined;
};

/**
 * The same table, from the query's state **as it is now** rather than as the last render saw
 * it.
 *
 * A scroll handler runs with the flags of the render it was created in, and the render
 * after a failure (or after a request starts) can land a frame later than the next scroll
 * event — so a momentum scroll over a dead connection could still ask for the failed page
 * once per failure, each attempt producing the next failure. Reading the cache at the
 * moment of the call closes that window. Nothing is in flight in any direction, either: a
 * refresh under way is not a moment to start a page.
 */
export function mayFetchNextNow(state: LivePagingState | undefined): boolean {
  if (!state) return false;
  const pages = state.data?.pages ?? [];
  const direction = (state.fetchMeta as { fetchMore?: { direction?: string } } | null)
    ?.fetchMore?.direction;
  const isError = state.status === 'error';
  const isFetching = state.fetchStatus === 'fetching';
  return (
    !isFetching &&
    wallPaging({
      hasData: pages.length > 0,
      isError,
      hasNextPage: pages.length > 0 && pages[pages.length - 1]!.next != null,
      isFetchingNextPage: isFetching && direction === 'forward',
      isFetchNextPageError: isError && direction === 'forward',
    }).mayFetchNext
  );
}
