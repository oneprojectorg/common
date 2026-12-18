import { index, pgTable, uniqueIndex, uuid } from 'drizzle-orm/pg-core';

import { autoId, serviceRolePolicies, timestamps } from '../../helpers';
import { profiles } from './profiles.sql';

/**
 * Each row is an accepted steward: the members of `stewardProfileId` act on
 * `profileId` with the roles they hold there.
 */
export const profileStewards = pgTable(
  'profile_stewards',
  {
    id: autoId().primaryKey(),
    profileId: uuid('profile_id')
      .notNull()
      .references(() => profiles.id, {
        onDelete: 'cascade',
        onUpdate: 'cascade',
      }),
    stewardProfileId: uuid('steward_profile_id')
      .notNull()
      .references(() => profiles.id, {
        onDelete: 'cascade',
        onUpdate: 'cascade',
      }),
    ...timestamps,
  },
  (table) => [
    ...serviceRolePolicies,
    uniqueIndex().on(table.profileId, table.stewardProfileId),
    index().on(table.stewardProfileId),
  ],
);

export type ProfileSteward = typeof profileStewards.$inferSelect;
