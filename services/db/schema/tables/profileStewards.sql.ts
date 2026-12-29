import { sql } from 'drizzle-orm';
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
 * A removed link (`deletedAt` set) grants nothing and stays as history.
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
    /**
     * The acting profile of the person who added or asked the link. A record
     * only: no access check reads it. Null when that profile is gone.
     */
    createdByProfileId: uuid('created_by_profile_id').references(
      () => profiles.id,
      { onDelete: 'set null' },
    ),
    /**
     * The acting profile of the person who accepted the link. A record only:
     * `acceptedAt` alone decides access. Null when that profile is gone.
     */
    acceptedByProfileId: uuid('accepted_by_profile_id').references(
      () => profiles.id,
      { onDelete: 'set null' },
    ),
    /**
     * The acting profile of the person who removed the link. A record only.
     * Null while the link is live, or when that profile is gone.
     */
    deletedByProfileId: uuid('deleted_by_profile_id').references(
      () => profiles.id,
      { onDelete: 'set null' },
    ),
    ...timestamps,
  },
  (table) => [
    ...serviceRolePolicies,
    uniqueIndex('profile_stewards_live_unique')
      .on(table.profileId, table.stewardProfileId)
      .where(sql`${table.deletedAt} IS NULL`),
    index().on(table.stewardProfileId),
    index().on(table.createdByProfileId),
    index().on(table.acceptedByProfileId),
    index().on(table.deletedByProfileId),
  ],
);

export type ProfileSteward = typeof profileStewards.$inferSelect;
