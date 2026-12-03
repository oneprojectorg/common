import type { BallotBatch } from '@op/db/schema';

import type { BallotBatchSummary } from './schemas';

export function toBallotBatchSummary(
  batch: Pick<
    BallotBatch,
    | 'id'
    | 'processInstanceId'
    | 'firstSheetNumber'
    | 'lastSheetNumber'
    | 'locale'
    | 'createdAt'
    | 'voidedAt'
    | 'printedByProfileId'
  > & { categoryName: string | null },
): BallotBatchSummary {
  return {
    id: batch.id,
    processInstanceId: batch.processInstanceId,
    firstSheetNumber: batch.firstSheetNumber,
    lastSheetNumber: batch.lastSheetNumber,
    categoryName: batch.categoryName,
    locale: batch.locale,
    createdAt: batch.createdAt,
    voidedAt: batch.voidedAt?.toISOString() ?? null,
    printedByProfileId: batch.printedByProfileId,
  };
}
