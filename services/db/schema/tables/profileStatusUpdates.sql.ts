import { index, pgTable, text, uuid } from 'drizzle-orm/pg-core';

import { autoId, serviceRolePolicies, timestamps } from '../../helpers';
import { posts } from './posts.sql';
import { profiles } from './profiles.sql';

/**
 * A change of a profile's status. Rows are inserted, never edited: the latest
 * row is the current status, and the rows are its history.
 */
export const profileStatusUpdates = pgTable(
  'profile_status_updates',
  {
    id: autoId().primaryKey(),
    profileId: uuid('profile_id')
      .notNull()
      .references(() => profiles.id, {
        onDelete: 'cascade',
        onUpdate: 'cascade',
      }),
    /** The permitted values depend on the profile type and live in code. */
    status: text('status').notNull(),
    /** The update that announced the change. Null when it had none. */
    postId: uuid('post_id').references(() => posts.id, {
      onDelete: 'set null',
    }),
    createdByProfileId: uuid('created_by_profile_id').references(
      () => profiles.id,
      { onDelete: 'set null' },
    ),
    ...timestamps,
  },
  (table) => [
    ...serviceRolePolicies,
    index().on(table.profileId, table.createdAt.desc(), table.id.desc()),
    index().on(table.postId),
    index().on(table.createdByProfileId),
  ],
);

export type ProfileStatusUpdate = typeof profileStatusUpdates.$inferSelect;
