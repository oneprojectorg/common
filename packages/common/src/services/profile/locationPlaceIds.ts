/** `locations.place_id` is `varchar(512)`. */
export const LOCATION_PLACE_ID_MAX_LENGTH = 512;

/**
 * Prefixes of the `placeId` that `syncProfileLocation` writes when the
 * geocoder found no place. A client-sent `placeId` must not start with one,
 * or it could overwrite the location row of another profile.
 */
export const PROPOSAL_FALLBACK_PLACE_ID_PREFIX = 'proposal-location:';
export const PROJECT_FALLBACK_PLACE_ID_PREFIX = 'project-location:';
