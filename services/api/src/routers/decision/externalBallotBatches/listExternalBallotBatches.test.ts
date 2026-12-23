import { TestDecisionsDataManager } from '@op/common/testing';
import { describe, expect, it } from 'vitest';

import {
  externalBallotBatchGatingCells,
  createBallotMemberCaller,
  setupBallotDecision,
} from '../../../test/helpers/externalBallotBatchTestUtils';
import {
  importScans,
  readScan,
} from '../../../test/helpers/externalBallotImportTestUtils';
import { describeDecisionAccessTierGating } from '../../../test/helpers/gating/decision';

const ONE_PROPOSAL = [{ title: 'Crosswalk lighting', budget: 85_000 }];

describeDecisionAccessTierGating(
  'listExternalBallotBatches',
  externalBallotBatchGatingCells((caller, { instanceId }) =>
    caller.decision.listExternalBallotBatches({
      processInstanceId: instanceId,
    }),
  ),
);

describe.concurrent('listExternalBallotBatches', () => {
  it('refuses a member who does not administer the decision', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const decision = await setupBallotDecision(testData, {
      proposals: ONE_PROPOSAL,
    });
    await decision.adminCaller.decision.createExternalBallotBatch({
      processInstanceId: decision.instanceId,
      locale: 'en',
      count: 1,
    });
    const memberCaller = await createBallotMemberCaller(testData, decision);

    await expect(
      memberCaller.decision.listExternalBallotBatches({
        processInstanceId: decision.instanceId,
      }),
    ).rejects.toMatchObject({ cause: { name: 'UnauthorizedError' } });
  });

  it('pages through the batches of the decision alone, newest first, without their proposals', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instanceId, adminCaller } = await setupBallotDecision(testData, {
      proposals: ONE_PROPOSAL,
    });
    const other = await setupBallotDecision(testData, {
      proposals: ONE_PROPOSAL,
    });
    await other.adminCaller.decision.createExternalBallotBatch({
      processInstanceId: other.instanceId,
      locale: 'en',
      count: 9,
    });
    const created = [];
    for (const [locale, count] of [
      ['en', 5],
      ['es', 2],
      ['ar', 10],
    ] as const) {
      created.push(
        await adminCaller.decision.createExternalBallotBatch({
          processInstanceId: instanceId,
          locale,
          count,
        }),
      );
    }

    const firstPage = await adminCaller.decision.listExternalBallotBatches({
      processInstanceId: instanceId,
      limit: 2,
    });
    const secondPage = await adminCaller.decision.listExternalBallotBatches({
      processInstanceId: instanceId,
      limit: 2,
      cursor: firstPage.next,
    });

    // A batch printed just now has no counted sheet.
    const listed = created.map(({ batch }) => ({ ...batch, countedCount: 0 }));
    expect(firstPage.items).toEqual([listed[2], listed[1]]);
    expect(firstPage.next).toEqual(expect.any(String));
    expect(secondPage).toEqual({ items: [listed[0]], next: null });
    expect(
      [...firstPage.items, ...secondPage.items].map((batch) => [
        batch.firstBallotNumber,
        batch.lastBallotNumber,
        batch.locale,
      ]),
    ).toEqual([
      [8, 17, 'ar'],
      [6, 7, 'es'],
      [1, 5, 'en'],
    ]);
    expect(firstPage.items[0]).not.toHaveProperty('snapshot');
  });

  it('counts the counted sheets of each batch, and no other scan', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const decision = await setupBallotDecision(testData, {
      proposals: ONE_PROPOSAL,
    });
    const { instanceId, adminCaller } = decision;
    const proposalId = decision.proposals[0]!.id;
    // Sheets 1 to 5, then 6 to 8.
    const { snapshot } = await adminCaller.decision.createExternalBallotBatch({
      processInstanceId: instanceId,
      locale: 'en',
      count: 5,
    });
    await adminCaller.decision.createExternalBallotBatch({
      processInstanceId: instanceId,
      locale: 'es',
      count: 3,
    });
    const { scanIds } = await importScans(decision, { count: 4 });
    // Sheets 2 and 4 of the first batch are counted, sheet 6 of the second
    // is read but left uncounted, and the fourth photo is a copy of sheet 2.
    for (const [index, ballotNumber] of [2, 4, 6, 2].entries()) {
      await readScan({
        scanId: scanIds[index]!,
        snapshot,
        ballotNumber,
        marked: [proposalId],
      });
    }
    const { counted } = await adminCaller.decision.countExternalBallotScans({
      processInstanceId: instanceId,
      scanIds: [scanIds[0]!, scanIds[1]!],
    });
    expect(counted).toHaveLength(2);

    const { items } = await adminCaller.decision.listExternalBallotBatches({
      processInstanceId: instanceId,
    });

    expect(
      items.map(({ firstBallotNumber, countedCount }) => [
        firstBallotNumber,
        countedCount,
      ]),
    ).toEqual([
      [6, 0],
      [1, 2],
    ]);
  });

  it('refuses a cursor that is not from this list', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instanceId, adminCaller } = await setupBallotDecision(testData, {
      proposals: ONE_PROPOSAL,
    });

    await expect(
      adminCaller.decision.listExternalBallotBatches({
        processInstanceId: instanceId,
        cursor: Buffer.from(JSON.stringify({ date: 'now' })).toString('base64'),
      }),
    ).rejects.toMatchObject({ cause: { name: 'ValidationError' } });
  });
});
