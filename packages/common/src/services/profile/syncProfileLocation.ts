import { type DbClient, eq, sql } from '@op/db/client';
import { locations, profilesLocations } from '@op/db/schema';

import {
  type LocationData,
  getPlaceCoordinates,
} from '../decision/proposalDataSchema';

/**
 * Points a profile at one location through the shared `locations` /
 * `profiles_locations` relation, the same mechanism organizations use for
 * their `whereWeWork` locations.
 *
 * - A location → upsert a `locations` row keyed by the geocoded Google
 *   `placeId` (or `fallbackPlaceId` when the geocoder found no place, e.g. a
 *   pin in open water) and (re)point the profile's single join at it.
 * - No location → remove any existing link.
 *
 * The `locations` row is shared by every profile at that place, so it stores
 * the canonical place coordinate (`placeLat`/`placeLng`), not the exact pin.
 * Moving the pin can land on a different row, so the profile's join is always
 * cleared first and re-inserted. Run it inside the transaction of the write.
 */
export async function syncProfileLocation({
  tx,
  profileId,
  location,
  fallbackPlaceId,
}: {
  tx: DbClient;
  profileId: string;
  location: LocationData | undefined;
  /** The `placeId` to key the row by when the location has none. */
  fallbackPlaceId: string;
}): Promise<void> {
  await tx
    .delete(profilesLocations)
    .where(eq(profilesLocations.profileId, profileId));

  if (!location) {
    return;
  }

  const placeId = location.placeId ?? fallbackPlaceId;
  const { lat: placeLat, lng: placeLng } = getPlaceCoordinates(location);

  const [row] = await tx
    .insert(locations)
    .values({
      placeId,
      address: location.address,
      location: sql`ST_SetSRID(ST_MakePoint(${placeLng}, ${placeLat}), 4326)`,
    })
    .onConflictDoUpdate({
      target: [locations.placeId],
      set: {
        location: sql`excluded.location`,
        address: sql`excluded.address`,
      },
    })
    .returning();

  if (row) {
    await tx
      .insert(profilesLocations)
      .values({ profileId, locationId: row.id })
      .onConflictDoNothing();
  }
}
