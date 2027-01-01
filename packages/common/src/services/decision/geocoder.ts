import { forwardGeocode } from './forwardGeocode';
import type { Geocode } from './voterEnrolment';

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

export const getGeocoder = (): Geocode => {
  const stub = parseStubPoint(process.env.SMS_GEOCODE_STUB);
  return stub
    ? async () => [stub]
    : async (address) =>
        (await forwardGeocode({ query: address }))
          .filter((place) =>
            place.types.some((type) => STREET_LEVEL_TYPES.has(type)),
          )
          .slice(0, 1);
};
