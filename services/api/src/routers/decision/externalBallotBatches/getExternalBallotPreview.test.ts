import { TestDecisionsDataManager } from '@op/common/testing';
import { db } from '@op/db/client';
import { describe, expect, it } from 'vitest';

import {
  externalBallotBatchGatingCells,
  createBallotMemberCaller,
  setupBallotDecision,
} from '../../../test/helpers/externalBallotBatchTestUtils';
import { describeDecisionAccessTierGating } from '../../../test/helpers/gating/decision';

const THREE_PROPOSALS = [
  { title: 'Crosswalk lighting', budget: 85_000 },
  { title: 'Rec center hours', budget: 240_000 },
  { title: 'Tree planting' },
];

describeDecisionAccessTierGating(
  'getExternalBallotPreview',
  externalBallotBatchGatingCells((caller, { instanceId }) =>
    caller.decision.getExternalBallotPreview({ processInstanceId: instanceId }),
  ),
);

describe.concurrent('getExternalBallotPreview', () => {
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
      memberCaller.decision.getExternalBallotPreview({
        processInstanceId: decision.instanceId,
      }),
    ).rejects.toMatchObject({ cause: { name: 'UnauthorizedError' } });
  });

  it('shows the ballot an issue would give without taking a ballot number', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instanceId, adminCaller } = await setupBallotDecision(testData, {
      proposals: THREE_PROPOSALS,
      maxVotesPerMember: 2,
      budget: 500_000,
    });

    const preview = await adminCaller.decision.getExternalBallotPreview({
      processInstanceId: instanceId,
    });

    expect(preview).toMatchObject({
      categoryName: null,
      // Three proposals, but a voter ranks two at most.
      rankCount: 2,
      rankPoints: [5, 4],
      budget: '$500,000',
      voterBudget: null,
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
      columns: {},
      with: { externalBallotBatches: { columns: { id: true } } },
    });
    expect(instance?.externalBallotBatches).toEqual([]);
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

    const preview = await adminCaller.decision.getExternalBallotPreview({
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

    const preview = await adminCaller.decision.getExternalBallotPreview({
      processInstanceId: instanceId,
    });

    expect(preview).toMatchObject({ rankPoints: [5, 4, 3], budget: null });
  });

  it('states the most one voter can spend when the phase sets a voter budget', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instanceId, adminCaller } = await setupBallotDecision(testData, {
      proposals: THREE_PROPOSALS,
      voterBudget: 300_000,
      budget: 500_000,
    });

    const preview = await adminCaller.decision.getExternalBallotPreview({
      processInstanceId: instanceId,
    });

    expect(preview).toMatchObject({
      budget: '$500,000',
      voterBudget: '$300,000',
    });
  });

  it('refuses a voting phase that does not allow external ballots', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instanceId, adminCaller } = await setupBallotDecision(testData, {
      proposals: THREE_PROPOSALS,
      externalBallots: false,
    });

    await expect(
      adminCaller.decision.getExternalBallotPreview({
        processInstanceId: instanceId,
      }),
    ).rejects.toMatchObject({
      cause: { name: 'ExternalBallotUnavailableError', blocker: 'not_enabled' },
    });
  });

  it('previews a ballot without ranks for a voting phase that does not rank its votes', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instanceId, adminCaller } = await setupBallotDecision(testData, {
      proposals: THREE_PROPOSALS,
      ranked: false,
      maxVotesPerMember: 2,
    });

    const preview = await adminCaller.decision.getExternalBallotPreview({
      processInstanceId: instanceId,
    });

    // The pipeline scores ranks, but this ballot has none to give points to.
    expect(preview).toMatchObject({
      isRanked: false,
      rankCount: 2,
      rankPoints: null,
    });
  });

  it('lets a voter mark every proposal when the phase sets no limit', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instanceId, adminCaller } = await setupBallotDecision(testData, {
      proposals: THREE_PROPOSALS,
      maxVotesPerMember: null,
    });

    const preview = await adminCaller.decision.getExternalBallotPreview({
      processInstanceId: instanceId,
    });

    expect(preview).toMatchObject({
      isRanked: true,
      rankCount: 3,
      rankPoints: [5, 4, 3],
    });
  });
});
