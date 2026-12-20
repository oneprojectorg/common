import type { LocationData } from '@op/common/client';

/** The address of a place, or its coordinates when it has none. */
export const getLocationLabel = (location: LocationData): string =>
  location.address ??
  `${location.lat.toFixed(5)}, ${location.lng.toFixed(5)}`;
