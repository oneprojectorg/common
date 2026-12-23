import { aggregateProposalMetrics } from '@op/common';
import { TestDecisionsDataManager } from '@op/common/testing';
import { db } from '@op/db/client';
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

const THREE_PROPOSALS = [
  { title: 'Crosswalk lighting', budget: 85_000 },
  { title: 'Rec center hours', budget: 240_000 },
  { title: 'Tree planting', budget: 150_000 },
];

describeDecisionAccessTierGating(
  'countExternalBallotScans',
  externalBallotBatchGatingCells((caller, { instanceId }) =>
    caller.decision.countExternalBallotScans({
      processInstanceId: instanceId,
      scanIds: ['00000000-0000-4000-8000-000000000000'],
    }),
  ),
);

describe.concurrent('countExternalBallotScans', () => {
  it('counts a ready scan as a paper vote that the tallies see', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const decision = await setupImportDecision(testData, {
      proposals: THREE_PROPOSALS,
    });
    const { adminCaller, instanceId, proposals, snapshot } = decision;
    const { scanIds } = await importScans(decision);
    const scanId = scanIds[0]!;
    await readScan({
      scanId,
      snapshot,
      ballotNumber: 12,
      marked: [proposals[2]!.id, proposals[0]!.id],
    });

    const result = await adminCaller.decision.countExternalBallotScans({
      processInstanceId: instanceId,
      scanIds: [scanId],
    });

    expect(result).toEqual({
      counted: [scanId],
      reviewedCount: 0,
      refused: [],
    });

    const admin = await db.query.users.findFirst({
      where: { authUserId: decision.setup.user.id },
      columns: { profileId: true },
    });
    const scan = await db.query.decisionExternalBallotScans.findFirst({
      where: { id: scanId },
      with: { voteSubmission: { with: { voteProposals: true } } },
    });
    expect(scan).toMatchObject({ status: 'counted' });
    expect(scan?.voteSubmission).toMatchObject({
      processInstanceId: instanceId,
      submittedByProfileId: null,
      externalBallotScanId: scanId,
      castByProfileId: admin?.profileId,
      source: 'paper',
      voteData: {
        submissionMetadata: { channel: 'paper', ballotNumber: 12 },
        selections: [
          { proposalId: proposals[2]!.id, rank: 1 },
          { proposalId: proposals[0]!.id, rank: 2 },
        ],
      },
    });
    expect(
      scan?.voteSubmission?.voteProposals
        .map(({ proposalId, rank }) => ({ proposalId, rank }))
        .sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0)),
    ).toEqual([
      { proposalId: proposals[2]!.id, rank: 1 },
      { proposalId: proposals[0]!.id, rank: 2 },
    ]);

    // The aggregation results and selection read.
    const metrics = await aggregateProposalMetrics(proposals);
    expect(metrics[proposals[2]!.id]).toMatchObject({
      voteCount: 1,
      rankCounts: { 1: 1 },
    });
    expect(metrics[proposals[0]!.id]).toMatchObject({
      voteCount: 1,
      rankCounts: { 2: 1 },
    });
    expect(metrics[proposals[1]!.id]).toMatchObject({ voteCount: 0 });
  });

  it('refuses a second copy of a counted sheet and counts the rest of the call', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const decision = await setupImportDecision(testData, {
      proposals: THREE_PROPOSALS,
    });
    const { adminCaller, instanceId, proposals, snapshot } = decision;
    const { scanIds } = await importScans(decision, { count: 3 });
    const [first, copy, other] = scanIds;
    for (const [scanId, ballotNumber] of [
      [first, 3],
      [copy, 3],
      [other, 4],
    ] as const) {
      await readScan({
        scanId: scanId!,
        snapshot,
        ballotNumber,
        marked: [proposals[0]!.id],
      });
    }

    const result = await adminCaller.decision.countExternalBallotScans({
      processInstanceId: instanceId,
      scanIds: [first!, copy!, other!],
    });

    expect(result).toEqual({
      counted: [first, other],
      reviewedCount: 0,
      refused: [{ scanId: copy, reason: 'duplicate' }],
    });
    // The copy now reads as one.
    await expect(
      adminCaller.decision.getExternalBallotScan({ scanId: copy! }),
    ).resolves.toMatchObject({
      status: 'duplicate',
      countedCopy: { scanId: first },
    });
  });

  it('refuses a ballot over the voter budget and leaves it uncounted', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const decision = await setupImportDecision(testData, {
      proposals: THREE_PROPOSALS,
      voterBudget: 200_000,
    });
    const { adminCaller, instanceId, proposals, snapshot } = decision;
    const { scanIds } = await importScans(decision, { count: 2 });
    const [overBudget, withinBudget] = scanIds;
    await readScan({
      scanId: overBudget!,
      snapshot,
      ballotNumber: 1,
      // $85,000 + $150,000 is over $200,000.
      marked: [proposals[0]!.id, proposals[2]!.id],
    });
    await readScan({
      scanId: withinBudget!,
      snapshot,
      ballotNumber: 2,
      marked: [proposals[2]!.id],
    });

    const result = await adminCaller.decision.countExternalBallotScans({
      processInstanceId: instanceId,
      scanIds: [overBudget!, withinBudget!],
    });

    expect(result).toEqual({
      counted: [withinBudget],
      reviewedCount: 0,
      refused: [{ scanId: overBudget, reason: 'over_budget' }],
    });
    const vote = await db.query.decisionsVoteSubmissions.findFirst({
      where: { externalBallotScanId: withinBudget! },
    });
    expect(vote?.voteData).toMatchObject({
      voterBudget: 200_000,
      totalCost: 150_000,
    });
    await expect(
      db.query.decisionsVoteSubmissions.findFirst({
        where: { externalBallotScanId: overBudget! },
      }),
    ).resolves.toBeUndefined();
  });

  it('counts a reviewed scan with the admin choices, and refuses one that still needs review', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const decision = await setupImportDecision(testData, {
      proposals: THREE_PROPOSALS,
    });
    const { adminCaller, instanceId, proposals, snapshot } = decision;
    const { scanIds } = await importScans(decision, { count: 2 });
    const [reviewed, unreviewed] = scanIds;
    for (const scanId of scanIds) {
      await readScan({
        scanId: scanId!,
        snapshot,
        ballotNumber: null,
        marked: [proposals[0]!.id],
      });
    }
    await adminCaller.decision.reviewExternalBallotScan({
      scanId: reviewed!,
      review: {
        sheetNumber: 9,
        choices: [{ proposalId: proposals[1]!.id, rank: 1 }],
      },
    });

    const result = await adminCaller.decision.countExternalBallotScans({
      processInstanceId: instanceId,
      scanIds: [reviewed!, unreviewed!],
    });

    expect(result).toEqual({
      counted: [reviewed],
      reviewedCount: 1,
      refused: [{ scanId: unreviewed, reason: 'not_countable' }],
    });
    const vote = await db.query.decisionsVoteSubmissions.findFirst({
      where: { externalBallotScanId: reviewed! },
      with: { voteProposals: true },
    });
    expect(vote?.voteProposals).toEqual([
      expect.objectContaining({ proposalId: proposals[1]!.id, rank: 1 }),
    ]);
  });

  it('refuses a scan of another decision as not found', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const decision = await setupImportDecision(testData, {
      proposals: THREE_PROPOSALS,
    });
    const other = await setupImportDecision(testData, {
      proposals: THREE_PROPOSALS,
    });
    const { scanIds } = await importScans(other);

    await expect(
      decision.adminCaller.decision.countExternalBallotScans({
        processInstanceId: decision.instanceId,
        scanIds,
      }),
    ).resolves.toEqual({
      counted: [],
      reviewedCount: 0,
      refused: [{ scanId: scanIds[0], reason: 'not_found' }],
    });
  });

  it('refuses a member who does not administer the decision', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const decision = await setupImportDecision(testData, {
      proposals: THREE_PROPOSALS,
    });
    const { scanIds } = await importScans(decision);
    await readScan({
      scanId: scanIds[0]!,
      snapshot: decision.snapshot,
      ballotNumber: 1,
      marked: [decision.proposals[0]!.id],
    });
    const memberCaller = await createBallotMemberCaller(testData, decision);

    await expect(
      memberCaller.decision.countExternalBallotScans({
        processInstanceId: decision.instanceId,
        scanIds,
      }),
    ).rejects.toMatchObject({ cause: { name: 'UnauthorizedError' } });
  });
});
