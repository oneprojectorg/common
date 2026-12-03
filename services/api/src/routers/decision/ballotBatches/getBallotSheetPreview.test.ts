import { TestDecisionsDataManager } from '@op/common/testing';
import { db } from '@op/db/client';
import { describe, expect, it } from 'vitest';

import {
  ballotBatchGatingCells,
  createBallotMemberCaller,
  setupBallotDecision,
} from '../../../test/helpers/ballotBatchTestUtils';
import { describeDecisionAccessTierGating } from '../../../test/helpers/gating/decision';

const THREE_PROPOSALS = [
  { title: 'Crosswalk lighting', budget: 85_000 },
  { title: 'Rec center hours', budget: 240_000 },
  { title: 'Tree planting' },
];

describeDecisionAccessTierGating(
  'getBallotSheetPreview',
  ballotBatchGatingCells((caller, { instanceId }) =>
    caller.decision.getBallotSheetPreview({ processInstanceId: instanceId }),
  ),
);

describe.concurrent('getBallotSheetPreview', () => {
  it('refuses a member who does not administer the decision', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const decision = await setupBallotDecision(testData, {
      proposals: THREE_PROPOSALS,
    });
    const memberCaller = await createBallotMemberCaller(testData, decision);

    await expect(
      memberCaller.decision.getBallotSheetPreview({
        processInstanceId: decision.instanceId,
      }),
    ).rejects.toMatchObject({ cause: { name: 'UnauthorizedError' } });
  });

  it('shows the sheet a print would give without taking a sheet number', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instanceId, adminCaller } = await setupBallotDecision(testData, {
      proposals: THREE_PROPOSALS,
      maxVotesPerMember: 2,
      budget: 500_000,
    });

    const preview = await adminCaller.decision.getBallotSheetPreview({
      processInstanceId: instanceId,
    });

    expect(preview).toMatchObject({
      categoryName: null,
      // Three proposals, but a voter ranks two at most.
      rankCount: 2,
      rankPoints: [5, 4],
      budget: '$500,000',
    });
    expect(
      preview.proposals.map(({ shortCode, title, cost }) => [
        shortCode,
        title,
        cost,
      ]),
    ).toEqual([
      [101, 'Crosswalk lighting', '$85,000'],
      [102, 'Rec center hours', '$240,000'],
      [103, 'Tree planting', null],
    ]);

    const instance = await db.query.processInstances.findFirst({
      where: { id: instanceId },
      columns: { nextBallotSheetNumber: true },
      with: { ballotBatches: { columns: { id: true } } },
    });
    expect(instance?.nextBallotSheetNumber).toBe(1);
    expect(instance?.ballotBatches).toEqual([]);
  });

  it('states no points and no budget when the phase pipeline counts neither', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instanceId, adminCaller } = await setupBallotDecision(testData, {
      proposals: THREE_PROPOSALS,
      rankedChoiceBudget: false,
      budget: 500_000,
    });

    const preview = await adminCaller.decision.getBallotSheetPreview({
      processInstanceId: instanceId,
    });

    expect(preview).toMatchObject({
      rankCount: 3,
      rankPoints: null,
      budget: null,
    });
  });

  it('states no budget when the phase settings hold none', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instanceId, adminCaller } = await setupBallotDecision(testData, {
      proposals: THREE_PROPOSALS,
    });

    const preview = await adminCaller.decision.getBallotSheetPreview({
      processInstanceId: instanceId,
    });

    expect(preview).toMatchObject({ rankPoints: [5, 4, 3], budget: null });
  });

  it('refuses a voting phase that does not rank its votes', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instanceId, adminCaller } = await setupBallotDecision(testData, {
      proposals: THREE_PROPOSALS,
      ranked: false,
    });

    await expect(
      adminCaller.decision.getBallotSheetPreview({
        processInstanceId: instanceId,
      }),
    ).rejects.toMatchObject({
      cause: { name: 'BallotPrintUnavailableError', blocker: 'not_ranked' },
    });
  });
});
