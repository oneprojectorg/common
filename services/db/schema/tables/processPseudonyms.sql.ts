import { boolean, integer, pgTable, unique, uuid } from 'drizzle-orm/pg-core';

import { autoId, serviceRolePolicies, timestamps } from '../../helpers';
import { authUsers } from './authUsers.sql';
import { profiles } from './profiles.sql';

export const processPseudonyms = pgTable(
  'process_pseudonyms',
  {
    id: autoId().primaryKey(),
    profileId: uuid('profile_id')
      .notNull()
      .references(() => profiles.id, {
        onDelete: 'cascade',
        onUpdate: 'cascade',
      }),
    authUserId: uuid('auth_user_id')
      .notNull()
      .references(() => authUsers.id, {
        onDelete: 'cascade',
        onUpdate: 'cascade',
      }),
    number: integer().notNull(),
    isAnonymous: boolean('is_anonymous').default(true).notNull(),
    ...timestamps,
  },
  (table) => [
    ...serviceRolePolicies,
    unique('process_pseudonyms_profile_auth_user_unique').on(
      table.profileId,
      table.authUserId,
    ),
    unique('process_pseudonyms_profile_number_unique').on(
      table.profileId,
      table.number,
    ),
  ],
);

export type ProcessPseudonym = typeof processPseudonyms.$inferSelect;
