import { TestDecisionsDataManager } from '@op/common/testing';
import { describe, expect, it } from 'vitest';

import {
  createBallotMemberCaller,
  externalBallotBatchGatingCells,
} from '../../../test/helpers/externalBallotBatchTestUtils';
import {
  importScans,
  readScan,
  setupImportDecision,
} from '../../../test/helpers/externalBallotImportTestUtils';
import { describeDecisionAccessTierGating } from '../../../test/helpers/gating/decision';

const TWO_PROPOSALS = [
  { title: 'Crosswalk lighting', budget: 85_000 },
  { title: 'Tree planting', budget: 150_000 },
];

describeDecisionAccessTierGating(
  'listExternalBallotScans',
  externalBallotBatchGatingCells((caller, { instanceId }) =>
    caller.decision.listExternalBallotScans({ processInstanceId: instanceId }),
  ),
);

describe.concurrent('listExternalBallotScans', () => {
  it('pages through the scans of the decision, newest import first, with filters', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const decision = await setupImportDecision(testData, {
      proposals: TWO_PROPOSALS,
    });
    const other = await setupImportDecision(testData, {
      proposals: TWO_PROPOSALS,
    });
    await importScans(other, { count: 2 });
    const older = await importScans(decision, { count: 2 });
    const newer = await importScans(decision, { count: 3 });
    await readScan({
      scanId: newer.scanIds[0]!,
      snapshot: decision.snapshot,
      ballotNumber: 4,
      marked: [decision.proposals[1]!.id],
    });

    const { adminCaller, instanceId } = decision;
    const first = await adminCaller.decision.listExternalBallotScans({
      processInstanceId: instanceId,
      limit: 3,
    });
    const second = await adminCaller.decision.listExternalBallotScans({
      processInstanceId: instanceId,
      limit: 3,
      cursor: first.next,
    });

    expect(first.items.map((scan) => scan.id).sort()).toEqual(
      [...newer.scanIds].sort(),
    );
    expect(second).toMatchObject({ next: null });
    expect(second.items.map((scan) => scan.id).sort()).toEqual(
      [...older.scanIds].sort(),
    );

    const ready = await adminCaller.decision.listExternalBallotScans({
      processInstanceId: instanceId,
      status: ['ready'],
    });
    expect(ready.items).toEqual([
      expect.objectContaining({
        id: newer.scanIds[0],
        status: 'ready',
        ballotNumber: 4,
        batchId: decision.batch.id,
        categoryName: null,
        choices: [{ proposalId: decision.proposals[1]!.id, rank: 1 }],
        firstChoice: {
          proposalId: decision.proposals[1]!.id,
          shortCode: 102,
          title: 'Tree planting',
        },
        issues: [],
        imageUrl: null,
      }),
    ]);

    const ofOlder = await adminCaller.decision.listExternalBallotScans({
      processInstanceId: instanceId,
      importId: older.importId,
    });
    expect(ofOlder.items.map((scan) => scan.id).sort()).toEqual(
      [...older.scanIds].sort(),
    );
  });

  it('refuses a member who does not administer the decision', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const decision = await setupImportDecision(testData, {
      proposals: TWO_PROPOSALS,
    });
    const memberCaller = await createBallotMemberCaller(testData, decision);

    await expect(
      memberCaller.decision.listExternalBallotScans({
        processInstanceId: decision.instanceId,
      }),
    ).rejects.toMatchObject({ cause: { name: 'UnauthorizedError' } });
    await expect(
      memberCaller.decision.getExternalBallotScanCounts({
        processInstanceId: decision.instanceId,
      }),
    ).rejects.toMatchObject({ cause: { name: 'UnauthorizedError' } });
    await expect(
      memberCaller.decision.getOpenExternalBallotImport({
        processInstanceId: decision.instanceId,
      }),
    ).rejects.toMatchObject({ cause: { name: 'UnauthorizedError' } });
  });
});

describe.concurrent('getExternalBallotScanCounts and getOpenExternalBallotImport', () => {
  it('counts the scans by status and finds the import that still needs the admin', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const decision = await setupImportDecision(testData, {
      proposals: TWO_PROPOSALS,
    });
    const { adminCaller, instanceId } = decision;

    await expect(
      adminCaller.decision.getOpenExternalBallotImport({
        processInstanceId: instanceId,
      }),
    ).resolves.toBeNull();

    const done = await importScans(decision, { count: 1 });
    const open = await importScans(decision, { count: 2 });
    await readScan({
      scanId: done.scanIds[0]!,
      snapshot: decision.snapshot,
      ballotNumber: 1,
      marked: [decision.proposals[0]!.id],
    });
    await adminCaller.decision.countExternalBallotScans({
      processInstanceId: instanceId,
      scanIds: done.scanIds,
    });
    await readScan({
      scanId: open.scanIds[0]!,
      snapshot: decision.snapshot,
      ballotNumber: null,
      marked: [],
    });

    const counts = await adminCaller.decision.getExternalBallotScanCounts({
      processInstanceId: instanceId,
    });
    expect(counts).toEqual({
      total: 3,
      byStatus: {
        pending: 1,
        reading: 0,
        ready: 0,
        needs_review: 1,
        duplicate: 0,
        not_counted: 0,
        counted: 1,
        removed: 0,
        failed: 0,
      },
    });
    await expect(
      adminCaller.decision.getExternalBallotScanCounts({
        processInstanceId: instanceId,
        importId: done.importId,
      }),
    ).resolves.toMatchObject({ total: 1, byStatus: { counted: 1 } });

    await expect(
      adminCaller.decision.getOpenExternalBallotImport({
        processInstanceId: instanceId,
      }),
    ).resolves.toMatchObject({ id: open.importId, fileCount: 2 });

    for (const scanId of open.scanIds) {
      await adminCaller.decision.removeExternalBallotScan({ scanId });
    }
    await expect(
      adminCaller.decision.getOpenExternalBallotImport({
        processInstanceId: instanceId,
      }),
    ).resolves.toBeNull();
  });
});
