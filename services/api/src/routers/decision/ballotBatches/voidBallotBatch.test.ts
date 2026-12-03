import { TestDecisionsDataManager } from '@op/common/testing';
import { db } from '@op/db/client';
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import {
  ballotBatchGatingCells,
  createBallotMemberCaller,
  setupBallotDecision,
} from '../../../test/helpers/ballotBatchTestUtils';
import { describeDecisionAccessTierGating } from '../../../test/helpers/gating/decision';

const ONE_PROPOSAL = [{ title: 'Crosswalk lighting', budget: 85_000 }];

const readBatch = (batchId: string) =>
  db.query.decisionBallotBatches.findFirst({
    where: { id: batchId },
    columns: { voidedAt: true, voidedByProfileId: true },
  });

describeDecisionAccessTierGating(
  'voidBallotBatch',
  ballotBatchGatingCells((caller) =>
    caller.decision.voidBallotBatch({ batchId: randomUUID() }),
  ),
);

describe.concurrent('voidBallotBatch', () => {
  it('refuses a member who does not administer the decision and leaves the batch valid', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const decision = await setupBallotDecision(testData, {
      proposals: ONE_PROPOSAL,
    });
    const { batch } = await decision.adminCaller.decision.createBallotBatch({
      processInstanceId: decision.instanceId,
      locale: 'en',
      count: 3,
    });
    const memberCaller = await createBallotMemberCaller(testData, decision);

    await expect(
      memberCaller.decision.voidBallotBatch({ batchId: batch.id }),
    ).rejects.toMatchObject({ cause: { name: 'UnauthorizedError' } });

    expect(await readBatch(batch.id)).toEqual({
      voidedAt: null,
      voidedByProfileId: null,
    });
  });

  it('records the time and the admin, once, and keeps the first record on a repeat', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instanceId, adminCaller } = await setupBallotDecision(
      testData,
      { proposals: ONE_PROPOSAL },
    );
    const { batch } = await adminCaller.decision.createBallotBatch({
      processInstanceId: instanceId,
      locale: 'en',
      count: 3,
    });
    const admin = await db.query.users.findFirst({
      where: { authUserId: setup.user.id },
      columns: { profileId: true },
    });

    const voided = await adminCaller.decision.voidBallotBatch({
      batchId: batch.id,
    });

    const stored = await readBatch(batch.id);
    expect(stored?.voidedAt).toBeInstanceOf(Date);
    expect(stored?.voidedByProfileId).toBe(admin?.profileId);
    expect(voided).toEqual({
      ...batch,
      voidedAt: stored?.voidedAt?.toISOString(),
    });

    await expect(
      adminCaller.decision.voidBallotBatch({ batchId: batch.id }),
    ).rejects.toMatchObject({
      cause: { name: 'ConflictError', statusCode: 409 },
    });
    expect(await readBatch(batch.id)).toEqual(stored);
  });

  it('answers not found for a batch that does not exist', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { adminCaller } = await setupBallotDecision(testData, {
      proposals: ONE_PROPOSAL,
    });

    await expect(
      adminCaller.decision.voidBallotBatch({ batchId: randomUUID() }),
    ).rejects.toMatchObject({ cause: { name: 'NotFoundError' } });
  });
});
