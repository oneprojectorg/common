'use client';

import { isSearchQueryLongEnough } from '@/utils/isSearchQueryLongEnough';
import { useDebounce } from '@op/hooks';
import { useState } from 'react';

/** The typed text for an address search, debounced since each search is billable. */
export function useAddressQuery(minLength: number) {
  const [query, setQuery] = useState('');
  const trimmed = query.trim();
  const [debouncedQuery] = useDebounce(trimmed, 300);
  const hasQuery = isSearchQueryLongEnough(trimmed, minLength);

  return {
    setQuery,
    debouncedQuery,
    hasQuery,
    enabled: isSearchQueryLongEnough(debouncedQuery, minLength),
    /** Also true while the debounce holds the next search back. */
    isSearching: (isFetching: boolean) =>
      hasQuery && (isFetching || trimmed !== debouncedQuery),
  };
}
