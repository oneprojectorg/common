import type {
  ExternalBallotReading,
  ExternalBallotReview,
} from '@op/types/externalBallotScan';
import { sql } from 'drizzle-orm';
import {
  type AnyPgColumn,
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

import {
  autoId,
  serviceRolePolicies,
  sqlInList,
  timestamps,
} from '../../helpers';
import { decisionExternalBallotBatches } from './decisionExternalBallotBatches.sql';
import { decisionExternalBallotImports } from './decisionExternalBallotImports.sql';
import { decisionsVoteSubmissions } from './decisions_vote_submissions.sql';
import { processInstances } from './processInstances.sql';
import { profiles } from './profiles.sql';

export type { ExternalBallotReading, ExternalBallotReview };

export const EXTERNAL_BALLOT_SCAN_STATUSES = [
  'pending',
  'reading',
  'ready',
  'needs_review',
  'duplicate',
  'not_counted',
  'counted',
  'removed',
  'failed',
] as const;
export type ExternalBallotScanStatus =
  (typeof EXTERNAL_BALLOT_SCAN_STATUSES)[number];

/** Why an admin set a scan aside as `not_counted`. */
export const EXTERNAL_BALLOT_ASIDE_REASONS = [
  'blank',
  'unreadable',
  'not_a_ballot',
  'wrong_sheet',
  'other',
] as const;
export type ExternalBallotAsideReason =
  (typeof EXTERNAL_BALLOT_ASIDE_REASONS)[number];

/**
 * One image of one ballot sheet: a photo, or one page of a PDF. The same
 * sheet photographed twice is two scans; at most one of them is counted.
 */
export const decisionExternalBallotScans = pgTable(
  'decision_external_ballot_scans',
  {
    id: autoId().primaryKey(),
    importId: uuid('import_id')
      .notNull()
      .references(() => decisionExternalBallotImports.id, {
        onUpdate: 'cascade',
        onDelete: 'cascade',
      }),
    // Denormalised from the import so the per-decision indexes need no join.
    processInstanceId: uuid('process_instance_id')
      .notNull()
      .references(() => processInstances.id, {
        onUpdate: 'cascade',
        onDelete: 'cascade',
      }),
    /** Null until the sheet number is read and matched to a batch. */
    batchId: uuid('batch_id').references(
      () => decisionExternalBallotBatches.id,
      {
        onUpdate: 'cascade',
        onDelete: 'set null',
      },
    ),
    ballotNumber: integer('ballot_number'),
    /** The uploaded file; for a PDF, `pageIndex` names the page. */
    storagePath: text('storage_path').notNull(),
    pageIndex: integer('page_index').notNull().default(0),
    status: text().$type<ExternalBallotScanStatus>().notNull(),
    reading: jsonb().$type<ExternalBallotReading>(),
    /** Null until an admin edits the reading. */
    review: jsonb().$type<ExternalBallotReview>(),
    asideReason: text('aside_reason').$type<ExternalBallotAsideReason>(),
    /** The sheet straightened to the printed page, for review. */
    rectifiedStoragePath: text('rectified_storage_path'),
    /** Set when the scan is counted. */
    voteSubmissionId: uuid('vote_submission_id')
      .unique()
      .references((): AnyPgColumn => decisionsVoteSubmissions.id, {
        onUpdate: 'cascade',
        onDelete: 'set null',
      }),
    reviewedByProfileId: uuid('reviewed_by_profile_id').references(
      () => profiles.id,
      {
        onUpdate: 'cascade',
        onDelete: 'set null',
      },
    ),
    reviewedAt: timestamp('reviewed_at', {
      withTimezone: true,
      mode: 'string',
    }),
    ...timestamps,
  },
  (table) => [
    ...serviceRolePolicies,
    index('decision_external_ballot_scans_instance_id_idx').on(
      table.processInstanceId,
      table.id,
    ),
    index('decision_external_ballot_scans_import_idx').on(table.importId),
    // Makes the workflow's per-page insert idempotent.
    uniqueIndex('decision_external_ballot_scans_storage_page_uniq').on(
      table.storagePath,
      table.pageIndex,
    ),
    // A ballot number counts once per decision: the first copy wins.
    uniqueIndex('decision_external_ballot_scans_counted_number_uniq')
      .on(table.processInstanceId, table.ballotNumber)
      .where(sql`status = 'counted'`),
    check(
      'decision_external_ballot_scans_status_chk',
      sql`${table.status} IN (${sqlInList(EXTERNAL_BALLOT_SCAN_STATUSES)})`,
    ),
    check(
      'decision_external_ballot_scans_aside_reason_chk',
      sql`${table.asideReason} IN (${sqlInList(EXTERNAL_BALLOT_ASIDE_REASONS)})`,
    ),
  ],
);

export type ExternalBallotScan =
  typeof decisionExternalBallotScans.$inferSelect;
export type NewExternalBallotScan =
  typeof decisionExternalBallotScans.$inferInsert;
