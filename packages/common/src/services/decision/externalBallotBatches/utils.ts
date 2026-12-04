import type { ExternalBallotBatch } from '@op/db/schema';

import type { ExternalBallotBatchSummary } from './schemas';

export function toExternalBallotBatchSummary(
  batch: Pick<
    ExternalBallotBatch,
    | 'id'
    | 'processInstanceId'
    | 'firstBallotNumber'
    | 'lastBallotNumber'
    | 'locale'
    | 'createdAt'
    | 'voidedAt'
    | 'issuedByProfileId'
  > & { categoryName: string | null },
): ExternalBallotBatchSummary {
  return {
    id: batch.id,
    processInstanceId: batch.processInstanceId,
    firstBallotNumber: batch.firstBallotNumber,
    lastBallotNumber: batch.lastBallotNumber,
    categoryName: batch.categoryName,
    locale: batch.locale,
    createdAt: batch.createdAt,
    voidedAt: batch.voidedAt,
    issuedByProfileId: batch.issuedByProfileId,
  };
}
