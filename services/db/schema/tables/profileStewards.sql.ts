import {
  index,
  pgTable,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

import { autoId, serviceRolePolicies, timestamps } from '../../helpers';
import { profiles } from './profiles.sql';

/**
 * A steward link: once accepted, the members of `stewardProfileId` act on
 * `profileId` with the roles they hold there. A pending link grants nothing.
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
    /** When the steward accepted. Null while the link is pending. */
    acceptedAt: timestamp('accepted_at', {
      withTimezone: true,
      mode: 'string',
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
