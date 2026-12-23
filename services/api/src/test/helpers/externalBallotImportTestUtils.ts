import { recordExternalBallotReading } from '@op/common';
import type { TestDecisionsDataManager } from '@op/common/testing';
import type { ExternalBallotReading } from '@op/db/schema';
import { randomUUID } from 'node:crypto';

import { setupBallotDecision } from './externalBallotBatchTestUtils';

type BallotDecisionOptions = Parameters<typeof setupBallotDecision>[1];

/**
 * A ballot decision in its voting phase with one printed batch of `count`
 * sheets, numbered from 1.
 */
export async function setupImportDecision(
  testData: TestDecisionsDataManager,
  { count = 20, ...options }: BallotDecisionOptions & { count?: number },
) {
  const decision = await setupBallotDecision(testData, options);
  const { batch, snapshot } =
    await decision.adminCaller.decision.createExternalBallotBatch({
      processInstanceId: decision.instanceId,
      locale: 'en',
      count,
    });

  return { ...decision, batch, snapshot };
}

type ImportDecision = Awaited<ReturnType<typeof setupImportDecision>>;

/** Records an import of `count` photos, as if each had been uploaded. */
export async function importScans(
  {
    adminCaller,
    instanceId,
  }: Pick<ImportDecision, 'adminCaller' | 'instanceId'>,
  {
    count = 1,
    importId = randomUUID(),
  }: { count?: number; importId?: string } = {},
) {
  const created = await adminCaller.decision.createExternalBallotImport({
    processInstanceId: instanceId,
    importId,
    source: 'library',
    files: Array.from({ length: count }, () => ({
      storagePath: `decisions/${instanceId}/ballot-scans/${importId}/${randomUUID()}_photo.jpg`,
      contentType: 'image/jpeg' as const,
    })),
  });

  return { importId, scanIds: created.scanIds };
}

/**
 * A clean reading of a sheet: each proposal in `ranked` filled in the next
 * rank column (or the single column of an unranked ballot).
 */
export function cleanReading({
  snapshot,
  ballotNumber,
  marked,
  overrides = {},
}: {
  snapshot: ImportDecision['snapshot'];
  ballotNumber: number | null;
  /** Proposal ids, first rank first. */
  marked: string[];
  overrides?: Partial<ExternalBallotReading>;
}): ExternalBallotReading {
  return {
    version: 1,
    orientation: 0,
    qr: { decoded: true, url: 'https://example.org/d', matchesDecision: true },
    sheetNumber: { value: ballotNumber, digits: [] },
    homography: { found: true, quality: 0.95 },
    marks: snapshot.proposals.flatMap((proposal, rowIndex) =>
      Array.from(
        { length: snapshot.isRanked ? snapshot.rankCount : 1 },
        (_, rankIndex) => {
          const position = marked.indexOf(proposal.id);
          const isFilled = snapshot.isRanked
            ? position === rankIndex
            : position !== -1;

          return {
            proposalId: proposal.id,
            rowIndex,
            rankIndex,
            fillRatio: isFilled ? 0.8 : 0.02,
            state: isFilled ? ('filled' as const) : ('empty' as const),
          };
        },
      ),
    ),
    issues: [],
    ...overrides,
  };
}

/** Records a clean reading of `marked` on the scan, as the workflow would. */
export function readScan({
  scanId,
  snapshot,
  ballotNumber,
  marked,
  overrides,
}: {
  scanId: string;
  snapshot: ImportDecision['snapshot'];
  ballotNumber: number | null;
  marked: string[];
  overrides?: Partial<ExternalBallotReading>;
}) {
  return recordExternalBallotReading({
    scanId,
    reading: cleanReading({ snapshot, ballotNumber, marked, overrides }),
    ballotNumber,
    batchId: null,
    rectifiedStoragePath: null,
  });
}
