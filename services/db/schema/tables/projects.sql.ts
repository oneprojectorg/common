import type { Cadence } from '@op/types/cadence';
import { sql } from 'drizzle-orm';
import { date, index, jsonb, pgTable, uuid } from 'drizzle-orm/pg-core';

import { autoId, serviceRolePolicies, timestamps } from '../../helpers';
import { processInstances } from './processInstances.sql';
import { profiles } from './profiles.sql';

export const projects = pgTable(
  'projects',
  {
    id: autoId().primaryKey(),
    profileId: uuid('profile_id')
      .notNull()
      .unique()
      .references(() => profiles.id, {
        onDelete: 'cascade',
        onUpdate: 'cascade',
      }),
    processInstanceId: uuid('process_instance_id').references(
      () => processInstances.id,
      {
        onDelete: 'set null',
        onUpdate: 'cascade',
      },
    ),
    /**
     * The acting profile of the person who created the project. A record
     * only: no access check reads it. Null when that profile is gone.
     */
    createdByProfileId: uuid('created_by_profile_id').references(
      () => profiles.id,
      { onDelete: 'set null' },
    ),
    /** How often the stewards post an update. Null for no set cadence. */
    updateCadence: jsonb('update_cadence').$type<Cadence>(),
    /**
     * The earliest update the stewards still owe, a UTC day. Null when the
     * project owes none: no cadence, no date left, or done, dropped or archived.
     */
    nextUpdateDueOn: date('next_update_due_on', { mode: 'string' }),
    ...timestamps,
  },
  (table) => [
    ...serviceRolePolicies,
    index().on(table.id).concurrently(),
    index().on(table.processInstanceId),
    index().on(table.createdByProfileId),
    index()
      .on(table.nextUpdateDueOn)
      .where(sql`${table.nextUpdateDueOn} IS NOT NULL`),
  ],
);
