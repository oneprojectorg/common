import { type GeoPoint, forwardGeocode } from './forwardGeocode';
import type { AddressSearch, Geocode } from './voterEnrolment';

export const MAX_ADDRESS_SUGGESTIONS = 5;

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

const findStreetLevel = async (query: string, bias?: GeoPoint) =>
  (await forwardGeocode({ query, bias })).filter((place) =>
    place.types.some((type) => STREET_LEVEL_TYPES.has(type)),
  );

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
    : async (address, bias) =>
        (await findStreetLevel(address, bias)).slice(0, 1);
};

// Under the stub the typed text is its own one suggestion.
export const getAddressSearch = (): AddressSearch => {
  const stub = parseStubPoint(process.env.SMS_GEOCODE_STUB);
  return stub
    ? async (query) => [{ id: 'stub', name: query, address: query }]
    : async (query, bias) =>
        (await findStreetLevel(query, bias))
          .slice(0, MAX_ADDRESS_SUGGESTIONS)
          .map((place) => ({
            id: place.placeId,
            name: place.name,
            address: place.address ?? place.name,
          }));
};
