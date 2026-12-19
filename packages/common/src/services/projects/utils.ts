import { PROJECT_FALLBACK_PLACE_ID_PREFIX } from '../profile/locationPlaceIds';

/** The `placeId` of a project location that the geocoder found no place for. */
export const projectFallbackPlaceId = (profileId: string) =>
  `${PROJECT_FALLBACK_PLACE_ID_PREFIX}${profileId}`;
