import { sql } from 'drizzle-orm';
import { relations } from 'drizzle-orm/_relations';
import {
  boolean,
  index,
  pgTable,
  primaryKey,
  text,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';

import { autoId, serviceRolePolicies, timestamps } from '../../helpers';
import { accessRoles } from './access.sql';
import { authUsers } from './authUsers.sql';
import { profiles } from './profiles.sql';
import { users } from './users.sql';

export const profileUsers = pgTable(
  'profile_users',
  {
    id: autoId().primaryKey(),
    authUserId: uuid()
      .notNull()
      .references(() => authUsers.id, {
        onDelete: 'cascade',
        onUpdate: 'cascade',
      }),
    name: varchar({ length: 256 }),
    email: varchar(),
    about: text(),
    isOwner: boolean().default(false).notNull(),
    // The member chose to appear anonymous inside this profile's context (a
    // decision process). When true, `name` holds the per-process "Participant
    // N" pseudonym and `email` must stay NULL: member listings read both.
    isAnonymous: boolean().default(false).notNull(),
    profileId: uuid()
      .references(() => profiles.id, {
        onDelete: 'cascade',
        onUpdate: 'cascade',
      })
      .notNull(),
    ...timestamps,
  },
  (table) => [
    ...serviceRolePolicies,
    index().on(table.id).concurrently(),
    index().on(table.email).concurrently(),
    index('profileUsers_email_gin_index')
      .using('gin', sql`to_tsvector('english', ${table.email})`)
      .concurrently(),
    index('profileUsers_email_trgm_idx')
      .using('gin', sql`${table.email} extensions.gin_trgm_ops`)
      .concurrently(),
    index('profileUsers_profile_idx').on(table.profileId).concurrently(),
    index('profileUsers_auth_user_id_idx').on(table.authUserId).concurrently(),
  ],
);

export const profileUsersRelations = relations(
  profileUsers,
  ({ one, many }) => ({
    serviceUser: one(users, {
      fields: [profileUsers.authUserId],
      references: [users.authUserId],
    }),
    profile: one(profiles, {
      fields: [profileUsers.profileId],
      references: [profiles.id],
    }),
    roles: many(profileUserToAccessRoles),
  }),
);

export const profileUserToAccessRoles = pgTable(
  'profileUser_to_access_roles',
  {
    profileUserId: uuid()
      .notNull()
      .references(() => profileUsers.id, {
        onDelete: 'cascade',
      }),
    accessRoleId: uuid()
      .notNull()
      .references(() => accessRoles.id, {
        onDelete: 'cascade',
      }),
    ...timestamps,
  },
  (table) => [
    ...serviceRolePolicies,
    primaryKey({ columns: [table.profileUserId, table.accessRoleId] }),
    index('profileUser_to_access_roles_profile_user_idx')
      .on(table.profileUserId)
      .concurrently(),
    index('profileUser_to_access_roles_role_idx')
      .on(table.accessRoleId)
      .concurrently(),
  ],
);

export const profileUserToAccessRolesRelations = relations(
  profileUserToAccessRoles,
  ({ one }) => ({
    profileUser: one(profileUsers, {
      fields: [profileUserToAccessRoles.profileUserId],
      references: [profileUsers.id],
    }),
    accessRole: one(accessRoles, {
      fields: [profileUserToAccessRoles.accessRoleId],
      references: [accessRoles.id],
    }),
  }),
);

export type ProfileUser = typeof profileUsers.$inferSelect;
