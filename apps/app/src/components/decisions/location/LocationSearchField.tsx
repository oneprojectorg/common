'use client';

import { trpc } from '@op/api/client';
import type { LocationData } from '@op/common/client';
import type { LngLat } from '@op/sense/Map';

import { useTranslations } from '@/lib/i18n';

import { type AddressOption, AddressCombobox } from './AddressCombobox';
import { useAddressQuery } from './useAddressQuery';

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
  const search = useAddressQuery(MIN_QUERY_LENGTH);

  const { data, isFetching } = trpc.taxonomy.getGeoNames.useQuery(
    { q: search.debouncedQuery, center },
    { enabled: search.enabled, placeholderData: (prev) => prev },
  );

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
      items={items}
      isSearching={search.isSearching(isFetching)}
      hasQuery={search.hasQuery}
      onQueryChange={search.setQuery}
      onSelect={(item) => onSelect(item.location)}
      inputProps={{
        'aria-label': t('decisions.proposals.locationSearchLabel'),
        placeholder: t('decisions.proposals.locationSearchPlaceholder'),
      }}
    />
  );
}
