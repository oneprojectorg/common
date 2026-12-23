import type { AmountUnit } from '@op/types/amountUnit';
import { type InferModel, sql } from 'drizzle-orm';
import { relations } from 'drizzle-orm/_relations';
import {
  type AnyPgColumn,
  check,
  index,
  jsonb,
  pgTable,
  text,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

import {
  autoId,
  serviceRolePolicies,
  sqlInList,
  timestamps,
} from '../../helpers';
import { decisionExternalBallotScans } from './decisionExternalBallotScans.sql';
import { decisionsVoteProposals } from './decisions_vote_proposals.sql';
import { processInstances } from './processInstances.sql';
import { profiles } from './profiles.sql';

export const VOTE_SOURCES = ['web', 'sms', 'paper'] as const;
export type VoteSource = (typeof VOTE_SOURCES)[number];

export interface VoteData extends Record<string, unknown> {
  schemaVersion: string;
  schemaType: string;
  submissionMetadata: {
    timestamp: string;
    userAgent?: string;
    channel?: VoteSource;
    /** The sheet number of a counted paper ballot. */
    ballotNumber?: number;
    [key: string]: unknown;
  };
  validationSignature: string;

  voterBudget?: number;
  /** Template field each selection was charged from, in `costUnit`. */
  voterCostField?: string;
  costUnit?: AmountUnit;
  /** `cost` is null when unpriceable or when no cap applied. */
  selections?: Array<{
    proposalId: string;
    cost: number | null;
    rank?: number;
  }>;
  totalCost?: number;
}

export const decisionsVoteSubmissions = pgTable(
  'decisions_vote_submissions',
  {
    id: autoId().primaryKey(),

    processInstanceId: uuid('process_instance_id')
      .notNull()
      .references(() => processInstances.id, {
        onUpdate: 'cascade',
        onDelete: 'cascade',
      }),

    /** The voter. Null for a ballot imported from outside Common. */
    submittedByProfileId: uuid('submitted_by_profile_id').references(
      () => profiles.id,
      {
        onUpdate: 'cascade',
        onDelete: 'cascade',
      },
    ),

    /** The scan an imported ballot was counted from. */
    externalBallotScanId: uuid('external_ballot_scan_id')
      .unique()
      // Restrict: a counted vote must not silently lose the scan it came from.
      .references((): AnyPgColumn => decisionExternalBallotScans.id, {
        onUpdate: 'cascade',
        onDelete: 'restrict',
      }),

    /** Who entered the vote when it was not the voter, e.g. the admin who counted a paper ballot. */
    castByProfileId: uuid('cast_by_profile_id').references(() => profiles.id, {
      onUpdate: 'cascade',
      onDelete: 'set null',
    }),

    source: text().$type<VoteSource>().notNull().default('web'),

    voteData: jsonb('vote_data').$type<VoteData>().notNull(),

    // Custom data collected during voting (untyped JSON)
    customData: jsonb('custom_data').$type<Record<string, unknown>>(),

    // Optional signature
    signature: text(),

    ...timestamps,
  },
  (table) => [
    ...serviceRolePolicies,
    index().on(table.id).concurrently(),
    index().on(table.processInstanceId).concurrently(),
    index().on(table.submittedByProfileId).concurrently(),
    index('vote_submissions_instance_id_idx')
      .on(table.processInstanceId, table.id)
      .concurrently(),
    // One vote submission per voter per process instance
    uniqueIndex('decisions_vote_submissions_instance_voter_uniq')
      .on(table.processInstanceId, table.submittedByProfileId)
      .where(sql`submitted_by_profile_id IS NOT NULL`),
    check(
      'decisions_vote_submissions_voter_or_scan_chk',
      sql`(${table.submittedByProfileId} IS NOT NULL) <> (${table.externalBallotScanId} IS NOT NULL)`,
    ),
    check(
      'decisions_vote_submissions_source_chk',
      sql`${table.source} IN (${sqlInList(VOTE_SOURCES)})`,
    ),
  ],
);

export const decisionsVoteSubmissionsRelations = relations(
  decisionsVoteSubmissions,
  ({ one, many }) => ({
    processInstance: one(processInstances, {
      fields: [decisionsVoteSubmissions.processInstanceId],
      references: [processInstances.id],
    }),
    submittedBy: one(profiles, {
      fields: [decisionsVoteSubmissions.submittedByProfileId],
      references: [profiles.id],
    }),
    voteProposals: many(decisionsVoteProposals),
  }),
);

export type DecisionVoteSubmission = InferModel<
  typeof decisionsVoteSubmissions
>;
