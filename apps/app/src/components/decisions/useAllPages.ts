import { useEffect } from 'react';

interface InfinitePagesQuery {
  data?: { pages: unknown[] };
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
  isFetchNextPageError: boolean;
  fetchNextPage: () => unknown;
}

/** Fetches every page of an infinite query. Undefined until the last page loads. */
export function useAllPages<TQuery extends InfinitePagesQuery>(
  query: TQuery,
): NonNullable<TQuery['data']>['pages'] | undefined {
  const {
    data,
    hasNextPage,
    isFetchingNextPage,
    isFetchNextPageError,
    fetchNextPage,
  } = query;

  // Stops on a failed page, so a lasting error does not refetch in a loop.
  useEffect(() => {
    if (hasNextPage && !isFetchingNextPage && !isFetchNextPageError) {
      fetchNextPage();
    }
  }, [hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage]);

  if (!data || hasNextPage) {
    return undefined;
  }
  return data.pages;
}
