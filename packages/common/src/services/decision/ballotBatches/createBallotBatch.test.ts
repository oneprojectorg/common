import { TestDecisionsDataManager } from '@op/common/testing';
import { db } from '@op/db/client';
import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';

import { getBallotSheet } from './ballotSheet';
import { createBallotBatch } from './createBallotBatch';

vi.mock('./ballotSheet', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./ballotSheet')>()),
  getBallotSheet: vi.fn(),
  getBallotPrintRules: vi.fn(async () => ({
    blocker: null,
    phase: { phaseId: 'voting' },
    rankLimit: 5,
  })),
  getBallotSelectionMark: vi.fn(async () => 'mark'),
}));

const sheetWith = (rankPoints: number[]) => ({
  phaseId: 'voting',
  selectionMark: 'mark',
  snapshot: {
    decisionName: 'Budget 2027',
    categoryName: null,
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
    columns: { nextBallotSheetNumber: true },
    with: { ballotBatches: { columns: { firstSheetNumber: true } } },
  });

// The sheet builder and the checks under the lock are replaced, so only the
// write is real here.
describe('createBallotBatch', () => {
  it('writes no batch and takes no sheet number when the sheet holds a value the API cannot return', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });
    const instanceId = setup.instance.instance.id;
    vi.mocked(getBallotSheet).mockResolvedValueOnce(
      sheetWith([5, Number.POSITIVE_INFINITY]),
    );

    await expect(
      createBallotBatch({
        authUserId: setup.user.id,
        processInstanceId: instanceId,
        locale: 'en',
        count: 10,
      }),
    ).rejects.toMatchObject({ name: 'ValidationError' });

    expect(await readInstance(instanceId)).toEqual({
      nextBallotSheetNumber: 1,
      ballotBatches: [],
    });

    // The same sheet with valid points is written, so the refusal above is the check.
    vi.mocked(getBallotSheet).mockResolvedValueOnce(sheetWith([5, 4]));
    await createBallotBatch({
      authUserId: setup.user.id,
      processInstanceId: instanceId,
      locale: 'en',
      count: 10,
    });

    expect(await readInstance(instanceId)).toEqual({
      nextBallotSheetNumber: 11,
      ballotBatches: [{ firstSheetNumber: 1 }],
    });
  });
});
