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

export type BallotBatchSnapshot = {
  /** The decision's name as printed. */
  decisionName: string;
  /** The category's name as printed; null when the ballot is not per category. */
  categoryName: string | null;
  /** How many rank columns the sheet has. */
  rankCount: number;
  /** Points for each rank, first rank first; null when the phase defines none. */
  rankPoints: number[] | null;
  /** The budget the sheet states, formatted; null when it states none. */
  budget: string | null;
  /** The rows of the sheet, in printed order. */
  proposals: {
    id: string;
    shortCode: number;
    title: string;
    cost: string | null;
  }[];
};

export const decisionBallotBatches = pgTable(
  'decision_ballot_batches',
  {
    id: autoId().primaryKey(),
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
    voidedAt: timestamp('voided_at', { withTimezone: true }),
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
