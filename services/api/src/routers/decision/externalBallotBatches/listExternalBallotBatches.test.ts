import { TestDecisionsDataManager } from '@op/common/testing';
import { describe, expect, it } from 'vitest';

import {
  externalBallotBatchGatingCells,
  createBallotMemberCaller,
  setupBallotDecision,
} from '../../../test/helpers/externalBallotBatchTestUtils';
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

    expect(firstPage.items).toEqual([created[2]?.batch, created[1]?.batch]);
    expect(firstPage.next).toEqual(expect.any(String));
    expect(secondPage).toEqual({ items: [created[0]?.batch], next: null });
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

  it('shows a void batch with the time it was voided', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instanceId, adminCaller } = await setupBallotDecision(testData, {
      proposals: ONE_PROPOSAL,
    });
    const { batch } = await adminCaller.decision.createExternalBallotBatch({
      processInstanceId: instanceId,
      locale: 'en',
      count: 1,
    });
    const voided = await adminCaller.decision.voidExternalBallotBatch({
      batchId: batch.id,
    });

    const page = await adminCaller.decision.listExternalBallotBatches({
      processInstanceId: instanceId,
    });

    expect(voided.voidedAt).toEqual(expect.any(String));
    expect(page.items).toEqual([voided]);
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
