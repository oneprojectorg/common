import { TestDecisionsDataManager } from '@op/common/testing';
import { db } from '@op/db/client';
import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';

import { createExternalBallotBatch } from './createExternalBallotBatch';
import { getExternalBallot } from './externalBallot';

vi.mock('./externalBallot', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./externalBallot')>()),
  getExternalBallot: vi.fn(),
  getExternalBallotRules: vi.fn(async () => ({
    blocker: null,
    phase: { phaseId: 'voting' },
  })),
  getBallotSelectionMark: vi.fn(async () => 'mark'),
  getBallotRulesMark: vi.fn(() => 'rules'),
}));

const ballotWith = (rankPoints: number[]) => ({
  phaseId: 'voting',
  rulesMark: 'rules',
  selectionMark: 'mark',
  snapshot: {
    decisionName: 'Budget 2027',
    categoryName: null,
    isRanked: true,
    rankCount: rankPoints.length,
    rankPoints,
    budget: null,
    proposals: [
      { id: randomUUID(), shortCode: 101, title: 'Tree planting', cost: null },
    ],
  },
});

const readInstance = (instanceId: string) =>
  db.query.processInstances.findFirst({
    where: { id: instanceId },
    columns: {},
    with: {
      externalBallotBatches: {
        columns: { firstBallotNumber: true, lastBallotNumber: true },
      },
    },
  });

// The ballot builder and the checks under the lock are replaced, so only the
// write is real here.
describe('createExternalBallotBatch', () => {
  it('writes no batch and takes no ballot number when the ballot holds a value the API cannot return', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });
    const instanceId = setup.instance.instance.id;
    vi.mocked(getExternalBallot).mockResolvedValueOnce(
      ballotWith([5, Number.POSITIVE_INFINITY]),
    );

    await expect(
      createExternalBallotBatch({
        authUserId: setup.user.id,
        processInstanceId: instanceId,
        locale: 'en',
        count: 10,
      }),
    ).rejects.toMatchObject({ name: 'ValidationError' });

    expect(await readInstance(instanceId)).toEqual({
      externalBallotBatches: [],
    });

    // The same ballot with valid points is written, so the refusal above is the check.
    vi.mocked(getExternalBallot).mockResolvedValueOnce(ballotWith([5, 4]));
    await createExternalBallotBatch({
      authUserId: setup.user.id,
      processInstanceId: instanceId,
      locale: 'en',
      count: 10,
    });

    expect(await readInstance(instanceId)).toEqual({
      externalBallotBatches: [{ firstBallotNumber: 1, lastBallotNumber: 10 }],
    });
  });
});
