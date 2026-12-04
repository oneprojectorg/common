import type { ExternalBallotBatchSnapshot } from '@op/types/externalBallotBatch';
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

export type { ExternalBallotBatchSnapshot };

export const decisionExternalBallotBatches = pgTable(
  'decision_external_ballot_batches',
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
    uniqueIndex(
      'decision_external_ballot_batches_instance_first_ballot_uniq',
    ).on(table.processInstanceId, table.firstBallotNumber),
    index('decision_external_ballot_batches_taxonomy_term_idx')
      .on(table.taxonomyTermId)
      .where(sql`taxonomy_term_id IS NOT NULL`),
    index('decision_external_ballot_batches_issued_by_profile_idx')
      .on(table.issuedByProfileId)
      .where(sql`issued_by_profile_id IS NOT NULL`),
    index('decision_external_ballot_batches_voided_by_profile_idx')
      .on(table.voidedByProfileId)
      .where(sql`voided_by_profile_id IS NOT NULL`),
    check(
      'decision_external_ballot_batches_ballot_range_chk',
      sql`${table.firstBallotNumber} >= 1 AND ${table.lastBallotNumber} >= ${table.firstBallotNumber}`,
    ),
  ],
);

export type ExternalBallotBatch =
  typeof decisionExternalBallotBatches.$inferSelect;
