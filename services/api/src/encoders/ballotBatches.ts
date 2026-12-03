import {
  ballotBatchSummarySchema,
  ballotPrintOptionsSchema,
  createdBallotBatchSchema,
} from '@op/common/client';
import { ballotBatchSnapshotSchema } from '@op/types/ballotBatch';
import type { z } from 'zod';

// The services own these shapes; the wire encodes them as they are.
export const ballotBatchSnapshotEncoder = ballotBatchSnapshotSchema;

export type BallotBatchSnapshotEncoded = z.infer<
  typeof ballotBatchSnapshotEncoder
>;

export const ballotBatchSummaryEncoder = ballotBatchSummarySchema;

export type BallotBatchSummary = z.infer<typeof ballotBatchSummaryEncoder>;

export const ballotPrintOptionsEncoder = ballotPrintOptionsSchema;

export type BallotPrintOptions = z.infer<typeof ballotPrintOptionsEncoder>;

export const createdBallotBatchEncoder = createdBallotBatchSchema;

export type CreatedBallotBatch = z.infer<typeof createdBallotBatchEncoder>;
