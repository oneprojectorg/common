import { index, integer, pgTable, unique, uuid } from 'drizzle-orm/pg-core';

import { autoId, serviceRolePolicies, timestamps } from '../../helpers';
import { accessZones } from './accessZones.sql';
import { profileUsers } from './profileUsers.sql';

/**
 * Permissions granted to one profile member directly, with no role in between.
 * Mirrors `access_role_permissions_on_access_zones`: one bitfield per zone.
 * The bits are unioned with the bits of the member's roles.
 */
export const profileUserPermissionsOnAccessZones = pgTable(
  'profile_user_permissions_on_access_zones',
  {
    id: autoId().primaryKey(),
    profileUserId: uuid('profile_user_id')
      .notNull()
      .references(() => profileUsers.id, {
        onDelete: 'cascade',
      }),
    accessZoneId: uuid('access_zone_id')
      .notNull()
      .references(() => accessZones.id, {
        onDelete: 'cascade',
      }),
    permission: integer().notNull(), // Bitfield, same bits as a role's zone permission
    ...timestamps,
  },
  (table) => [
    ...serviceRolePolicies,
    // Also serves the lookup by profile user.
    unique('pupoaz_profile_user_zone_unique').on(
      table.profileUserId,
      table.accessZoneId,
    ),
    index('pupoaz_access_zone_id_idx').on(table.accessZoneId),
  ],
);

export type ProfileUserPermissionOnAccessZone =
  typeof profileUserPermissionsOnAccessZones.$inferSelect;
