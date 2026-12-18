/** The `placeId` of a project location that the geocoder found no place for. */
export const projectFallbackPlaceId = (profileId: string) =>
  `project-location:${profileId}`;
