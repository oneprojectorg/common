import {
  externalBallotBatchListItemSchema,
  externalBallotBatchSummarySchema,
  externalBallotOptionsSchema,
  createdExternalBallotBatchSchema,
} from '@op/common/client';
import { externalBallotBatchSnapshotSchema } from '@op/types/externalBallotBatch';
import type { z } from 'zod';

// The services own these shapes; the wire encodes them as they are.
export const externalBallotBatchSnapshotEncoder =
  externalBallotBatchSnapshotSchema;

export type ExternalBallotBatchSnapshotEncoded = z.infer<
  typeof externalBallotBatchSnapshotEncoder
>;

export const externalBallotBatchSummaryEncoder =
  externalBallotBatchSummarySchema;

export type ExternalBallotBatchSummary = z.infer<
  typeof externalBallotBatchSummaryEncoder
>;

export const externalBallotBatchListItemEncoder =
  externalBallotBatchListItemSchema;

export type ExternalBallotBatchListItem = z.infer<
  typeof externalBallotBatchListItemEncoder
>;

export const externalBallotOptionsEncoder = externalBallotOptionsSchema;

export type ExternalBallotOptions = z.infer<
  typeof externalBallotOptionsEncoder
>;

export const createdExternalBallotBatchEncoder =
  createdExternalBallotBatchSchema;

export type CreatedExternalBallotBatch = z.infer<
  typeof createdExternalBallotBatchEncoder
>;
