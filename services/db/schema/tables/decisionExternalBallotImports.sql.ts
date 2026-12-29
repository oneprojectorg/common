import { index, integer, pgTable, timestamp, uuid } from 'drizzle-orm/pg-core';

import { autoId, serviceRolePolicies, timestamps } from '../../helpers';
import { processInstances } from './processInstances.sql';
import { profiles } from './profiles.sql';

/**
 * One "Add paper ballots" action: the files an admin submitted together. Its
 * state is the count of its scans by status, so it has no status column.
 */
export const decisionExternalBallotImports = pgTable(
  'decision_external_ballot_imports',
  {
    id: autoId().primaryKey(),
    processInstanceId: uuid('process_instance_id')
      .notNull()
      .references(() => processInstances.id, {
        onUpdate: 'cascade',
        onDelete: 'cascade',
      }),
    uploadedByProfileId: uuid('uploaded_by_profile_id').references(
      () => profiles.id,
      {
        onUpdate: 'cascade',
        onDelete: 'set null',
      },
    ),
    /** Files submitted; a PDF can hold more pages, so scans may outnumber it. */
    fileCount: integer('file_count').notNull(),
    /** Set when the reading workflow has read every scan. */
    finishedAt: timestamp('finished_at', {
      withTimezone: true,
      mode: 'string',
    }),
    ...timestamps,
  },
  (table) => [
    ...serviceRolePolicies,
    index('decision_external_ballot_imports_instance_idx').on(
      table.processInstanceId,
    ),
  ],
);

export type ExternalBallotImport =
  typeof decisionExternalBallotImports.$inferSelect;
export type NewExternalBallotImport =
  typeof decisionExternalBallotImports.$inferInsert;
