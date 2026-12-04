import type { ExternalBallotBatchSnapshot } from '@op/types/externalBallotBatch';
import { sql } from 'drizzle-orm';
import {
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

import { autoId, serviceRolePolicies, timestamps } from '../../helpers';
import { processInstances } from './processInstances.sql';
import { profiles } from './profiles.sql';
import { taxonomyTerms } from './taxonomies.sql';

export type { ExternalBallotBatchSnapshot };

export const decisionExternalBallotBatches = pgTable(
  'decision_external_ballot_batches',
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
    firstBallotNumber: integer('first_ballot_number').notNull(),
    lastBallotNumber: integer('last_ballot_number').notNull(),
    snapshot: jsonb().$type<ExternalBallotBatchSnapshot>().notNull(),
    issuedByProfileId: uuid('issued_by_profile_id').references(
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
    uniqueIndex(
      'decision_external_ballot_batches_instance_first_ballot_uniq',
    ).on(table.processInstanceId, table.firstBallotNumber),
    index('decision_external_ballot_batches_taxonomy_term_idx')
      .on(table.taxonomyTermId)
      .where(sql`taxonomy_term_id IS NOT NULL`),
    index('decision_external_ballot_batches_issued_by_profile_idx')
      .on(table.issuedByProfileId)
      .where(sql`issued_by_profile_id IS NOT NULL`),
    check(
      'decision_external_ballot_batches_ballot_range_chk',
      sql`${table.firstBallotNumber} >= 1 AND ${table.lastBallotNumber} >= ${table.firstBallotNumber}`,
    ),
  ],
);

export type ExternalBallotBatch =
  typeof decisionExternalBallotBatches.$inferSelect;
