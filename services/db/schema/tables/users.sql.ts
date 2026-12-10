import { sql } from 'drizzle-orm';
import { relations } from 'drizzle-orm/_relations';
import {
  boolean,
  index,
  jsonb,
  pgTable,
  text,
  timestamp,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';

import { autoId, serviceRolePolicies, timestamps } from '../../helpers';
import { authUsers } from './authUsers.sql';
import { organizationUsers } from './organizationUsers.sql';
import { organizations } from './organizations.sql';
import { profileUsers } from './profileUsers.sql';
import { profiles } from './profiles.sql';
import { objectsInStorage } from './storage.sql';

export type NotificationChannel = 'email' | 'sms' | 'inApp';

export const notificationCategories = [
  'proposalsAndComments',
  'thingsYouFollow',
  'processUpdates',
  'relationshipRequests',
] as const;
export type NotificationCategory = (typeof notificationCategories)[number];

export type StoredNotificationPreferences = Partial<
  Record<NotificationCategory, Partial<Record<NotificationChannel, boolean>>>
>;

export const users = pgTable(
  'users',
  {
    id: autoId().primaryKey(),
    authUserId: uuid()
      .notNull()
      .references(() => authUsers.id, {
        onDelete: 'cascade',
        onUpdate: 'cascade',
      }),
    username: varchar({ length: 256 }),
    name: varchar({ length: 256 }),
    email: varchar().unique(),
    about: text(),
    title: varchar({ length: 256 }),
    avatarImageId: uuid().references(() => objectsInStorage.id, {
      onUpdate: 'cascade',
    }),
    lastOrgId: uuid().references(() => organizations.id, {
      onDelete: 'set null',
    }),
    profileId: uuid().references(() => profiles.id, {
      onDelete: 'set null',
    }),
    currentProfileId: uuid().references(() => profiles.id, {
      onDelete: 'set null',
    }),
    tos: boolean(),
    privacy: boolean(),
    // When the user accepted the current Terms of Use / Privacy Policy. Null
    // until they accept the latest version; stamped whenever `tos` / `privacy`
    // are set true. These will eventually replace the `tos` / `privacy` bools.
    tosAcceptedOn: timestamp({ withTimezone: true, mode: 'string' }),
    privacyAcceptedOn: timestamp({ withTimezone: true, mode: 'string' }),
    // Used for measuring when a user completed onboarding
    onboardedAt: timestamp({ withTimezone: true, mode: 'string' }),
    notificationPreferences: jsonb().$type<StoredNotificationPreferences>(),
    // Null until the user picks a language; readers resolve null to 'en'.
    // Deliberately a plain varchar: the SupportedLocale union lives in
    // @op/common/locales, which this package cannot import (@op/common
    // depends on @op/db). The service ops and userEncoder narrow it.
    locale: varchar({ length: 35 }),
    ...timestamps,
  },
  (table) => [
    ...serviceRolePolicies,
    index().on(table.id).concurrently(),
    index().on(table.authUserId).concurrently(),
    index().on(table.profileId).concurrently(),
    index().on(table.avatarImageId),
    index().on(table.lastOrgId),
    index().on(table.currentProfileId),
    index().on(table.email).concurrently(),
    index('users_email_gin_index')
      .using('gin', sql`to_tsvector('english', ${table.email})`)
      .concurrently(),
    index('users_username_gin_index')
      .using('gin', sql`to_tsvector('english', ${table.username})`)
      .concurrently(),
  ],
);

export const usersRelations = relations(users, ({ many, one }) => ({
  authUser: one(authUsers, {
    fields: [users.authUserId],
    references: [authUsers.id],
  }),
  organizationUsers: many(organizationUsers),
  profileUsers: many(profileUsers),
  currentOrganization: one(organizations, {
    fields: [users.lastOrgId],
    references: [organizations.id],
  }),
  profile: one(profiles, {
    fields: [users.profileId],
    references: [profiles.id],
  }),
  currentProfile: one(profiles, {
    fields: [users.currentProfileId],
    references: [profiles.id],
  }),
  avatarImage: one(objectsInStorage, {
    fields: [users.avatarImageId],
    references: [objectsInStorage.id],
  }),
}));

export type CommonUser = typeof users.$inferSelect;
