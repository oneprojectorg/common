'use client';

import { trpc } from '@op/api/client';
import type { LocationData } from '@op/common/client';
import { useDebounce } from '@op/hooks';
import type { LngLat } from '@op/sense/Map';
import { useState } from 'react';

import { useTranslations } from '@/lib/i18n';

import { type AddressOption, AddressCombobox } from './AddressCombobox';

const MIN_QUERY_LENGTH = 2;

interface GeoOption extends AddressOption {
  location: LocationData;
}

interface LocationSearchFieldProps {
  /** Called with the chosen place when the user selects a search result. */
  onSelect: (location: LocationData) => void;
  /**
   * Map camera target used to bias search results toward this point — so a
   * participant in Stockholm searching a Columbus-OH process still sees
   * Columbus places. Omit for an unbiased global search.
   */
  center?: LngLat;
}

/**
 * Address / landmark search backed by Google Places (`getGeoNames`). Selecting
 * a result hands a full {@link LocationData} (with `placeId` + `address`) back
 * to the picker, which drops the pin and recenters the map.
 *
 * The picker remounts this (via `key`) to reset it after a direct map
 * placement, so it stays uncontrolled here.
 */
export function LocationSearchField({
  onSelect,
  center,
}: LocationSearchFieldProps) {
  const t = useTranslations();
  const [query, setQuery] = useState('');
  // Debounce so we hit Google Places once the user pauses, not on every
  // keystroke (each call is billable + rate-limited).
  const [debouncedQuery] = useDebounce(query, 300);

  const { data, isFetching } = trpc.taxonomy.getGeoNames.useQuery(
    { q: debouncedQuery, center },
    {
      enabled: debouncedQuery.length >= MIN_QUERY_LENGTH,
      placeholderData: (prev) => prev,
    },
  );

  // A search is in flight whenever the query is enabled and react-query is
  // fetching, OR the user has typed past the min length but the debounce
  // window is still open (so the new query hasn't started yet) — without the
  // second leg the indicator flickers off between keystrokes.
  const isSearching =
    query.length >= MIN_QUERY_LENGTH &&
    (isFetching || query !== debouncedQuery);

  const items: GeoOption[] = (data?.items ?? []).map((geoname) => ({
    id: geoname.placeId,
    name: geoname.name,
    address: geoname.address ?? geoname.name,
    location: {
      // A searched result has no separate pin — the place coordinate is both.
      lat: geoname.lat,
      lng: geoname.lng,
      address: geoname.address,
      placeId: geoname.placeId,
      placeLat: geoname.lat,
      placeLng: geoname.lng,
    },
  }));

  return (
    <AddressCombobox
      aria-label={t('decisions.proposals.locationSearchLabel')}
      items={items}
      isSearching={isSearching}
      hasQuery={query.length >= MIN_QUERY_LENGTH}
      onQueryChange={setQuery}
      onSelect={(item) => onSelect(item.location)}
      inputProps={{
        placeholder: t('decisions.proposals.locationSearchPlaceholder'),
      }}
    />
  );
}
