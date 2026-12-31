import { searchPlaces } from './forwardGeocode';
import type { AddressSearch, Geocode } from './voterEnrolment';

// A city, ZIP or street alone can span districts, so it places no voter.
const STREET_LEVEL_TYPES = new Set([
  'street_address',
  'premise',
  'subpremise',
  'intersection',
  'plus_code',
  'establishment',
  'point_of_interest',
]);

const parseStubPoint = (raw: string | undefined) => {
  if (!raw || process.env.NODE_ENV === 'production') {
    return null;
  }
  const [lat, lng] = raw.split(',').map((part) => Number(part.trim()));
  return lat !== undefined &&
    lng !== undefined &&
    Number.isFinite(lat) &&
    Number.isFinite(lng)
    ? { lat, lng }
    : null;
};

// Outside production `SMS_GEOCODE_STUB` ("lat,lng") stands in for the Maps API.
export const getGeocoder = (): Geocode => {
  const stub = parseStubPoint(process.env.SMS_GEOCODE_STUB);
  return stub
    ? async () => [stub]
    : (address, bias) => searchPlaces({ query: address, bias });
};

// Under the stub the typed text is its own one suggestion.
export const getAddressSearch = (): AddressSearch => {
  const stub = parseStubPoint(process.env.SMS_GEOCODE_STUB);
  return stub
    ? async (query) => [{ id: 'stub', name: query, address: query }]
    : async (query, bias) =>
        (await searchPlaces({ query, bias })).map((place) => ({
          id: place.placeId,
          name: place.name,
          address: place.address ?? place.name,
        }));
};
