import type { BallotBatchSnapshot } from '@op/types/ballotBatch';
import { sql } from 'drizzle-orm';
import {
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

import { autoId, serviceRolePolicies, timestamps } from '../../helpers';
import { processInstances } from './processInstances.sql';
import { profiles } from './profiles.sql';
import { taxonomyTerms } from './taxonomies.sql';

export type { BallotBatchSnapshot };

export const decisionBallotBatches = pgTable(
  'decision_ballot_batches',
  {
    id: autoId().primaryKey(),
    // DEFERRABLE INITIALLY DEFERRED in the migration; Drizzle cannot express
    // it. One statement can delete the instance and null both profile keys of
    // its batch, and the second SET NULL checks this key again. At commit the
    // cascade has removed the batch.
    processInstanceId: uuid('process_instance_id')
      .notNull()
      .references(() => processInstances.id, {
        onUpdate: 'cascade',
        onDelete: 'cascade',
      }),
    phaseId: text('phase_id').notNull(),
    taxonomyTermId: uuid('taxonomy_term_id').references(
      () => taxonomyTerms.id,
      {
        onUpdate: 'cascade',
        onDelete: 'set null',
      },
    ),
    locale: text().notNull(),
    firstSheetNumber: integer('first_sheet_number').notNull(),
    lastSheetNumber: integer('last_sheet_number').notNull(),
    snapshot: jsonb().$type<BallotBatchSnapshot>().notNull(),
    printedByProfileId: uuid('printed_by_profile_id').references(
      () => profiles.id,
      {
        onUpdate: 'cascade',
        onDelete: 'set null',
      },
    ),
    voidedAt: timestamp('voided_at', { withTimezone: true, mode: 'string' }),
    voidedByProfileId: uuid('voided_by_profile_id').references(
      () => profiles.id,
      {
        onUpdate: 'cascade',
        onDelete: 'set null',
      },
    ),
    ...timestamps,
  },
  (table) => [
    ...serviceRolePolicies,
    uniqueIndex('decision_ballot_batches_instance_first_sheet_uniq').on(
      table.processInstanceId,
      table.firstSheetNumber,
    ),
    index('decision_ballot_batches_taxonomy_term_idx')
      .on(table.taxonomyTermId)
      .where(sql`taxonomy_term_id IS NOT NULL`),
    index('decision_ballot_batches_printed_by_profile_idx')
      .on(table.printedByProfileId)
      .where(sql`printed_by_profile_id IS NOT NULL`),
    index('decision_ballot_batches_voided_by_profile_idx')
      .on(table.voidedByProfileId)
      .where(sql`voided_by_profile_id IS NOT NULL`),
    check(
      'decision_ballot_batches_sheet_range_chk',
      sql`${table.firstSheetNumber} >= 1 AND ${table.lastSheetNumber} >= ${table.firstSheetNumber}`,
    ),
  ],
);

export type BallotBatch = typeof decisionBallotBatches.$inferSelect;
