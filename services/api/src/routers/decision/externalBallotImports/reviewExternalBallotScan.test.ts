import { TestDecisionsDataManager } from '@op/common/testing';
import { db } from '@op/db/client';
import { describe, expect, it } from 'vitest';

import { createBallotMemberCaller } from '../../../test/helpers/externalBallotBatchTestUtils';
import {
  importScans,
  readScan,
  setupImportDecision,
} from '../../../test/helpers/externalBallotImportTestUtils';

const TWO_PROPOSALS = [
  { title: 'Crosswalk lighting', budget: 85_000 },
  { title: 'Tree planting', budget: 150_000 },
];

describe.concurrent('reviewExternalBallotScan', () => {
  it('matches the batch by the corrected number and derives the status again', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const decision = await setupImportDecision(testData, {
      proposals: TWO_PROPOSALS,
      count: 10,
    });
    const { adminCaller, proposals, snapshot } = decision;
    const {
      scanIds: [scanId],
    } = await importScans(decision);
    await readScan({
      scanId: scanId!,
      snapshot,
      ballotNumber: null,
      marked: [proposals[0]!.id],
      overrides: { issues: ['sheet_number_unread'] },
    });

    const numbered = await adminCaller.decision.reviewExternalBallotScan({
      scanId: scanId!,
      review: { sheetNumber: 6 },
    });
    // The number is fixed, but the reading's issue stands until the choices are confirmed.
    expect(numbered).toMatchObject({
      status: 'needs_review',
      ballotNumber: 6,
      batchId: decision.batch.id,
    });

    const confirmed = await adminCaller.decision.reviewExternalBallotScan({
      scanId: scanId!,
      review: {
        sheetNumber: 6,
        choices: [{ proposalId: proposals[0]!.id, rank: 1 }],
      },
    });
    expect(confirmed).toMatchObject({ status: 'ready', ballotNumber: 6 });

    const unprinted = await adminCaller.decision.reviewExternalBallotScan({
      scanId: scanId!,
      review: {
        sheetNumber: 60,
        choices: [{ proposalId: proposals[0]!.id, rank: 1 }],
      },
    });
    expect(unprinted).toMatchObject({
      status: 'needs_review',
      ballotNumber: 60,
      batchId: null,
    });

    const admin = await db.query.users.findFirst({
      where: { authUserId: decision.setup.user.id },
      columns: { profileId: true },
    });
    const stored = await db.query.decisionExternalBallotScans.findFirst({
      where: { id: scanId! },
    });
    expect(stored).toMatchObject({
      reviewedByProfileId: admin?.profileId,
      reviewedAt: expect.any(String),
      review: { sheetNumber: 60 },
    });
  });

  it('refuses to change a counted scan', async ({ task, onTestFinished }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const decision = await setupImportDecision(testData, {
      proposals: TWO_PROPOSALS,
    });
    const { adminCaller, instanceId, proposals, snapshot } = decision;
    const {
      scanIds: [scanId],
    } = await importScans(decision);
    await readScan({
      scanId: scanId!,
      snapshot,
      ballotNumber: 1,
      marked: [proposals[0]!.id],
    });
    await adminCaller.decision.countExternalBallotScans({
      processInstanceId: instanceId,
      scanIds: [scanId!],
    });

    await expect(
      adminCaller.decision.reviewExternalBallotScan({
        scanId: scanId!,
        review: { sheetNumber: 2 },
      }),
    ).rejects.toMatchObject({
      cause: { name: 'ExternalBallotScanCountedError' },
    });
  });

  it('refuses a member who does not administer the decision', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const decision = await setupImportDecision(testData, {
      proposals: TWO_PROPOSALS,
    });
    const {
      scanIds: [scanId],
    } = await importScans(decision);
    const memberCaller = await createBallotMemberCaller(testData, decision);

    await expect(
      memberCaller.decision.reviewExternalBallotScan({
        scanId: scanId!,
        review: { sheetNumber: 1 },
      }),
    ).rejects.toMatchObject({ cause: { name: 'UnauthorizedError' } });
    await expect(
      memberCaller.decision.getExternalBallotScan({ scanId: scanId! }),
    ).rejects.toMatchObject({ cause: { name: 'UnauthorizedError' } });
  });
});

describe.concurrent('getExternalBallotScan', () => {
  it('gives the scan with its reading, batch and image links', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const decision = await setupImportDecision(testData, {
      proposals: TWO_PROPOSALS,
    });
    const { adminCaller, proposals, snapshot } = decision;
    const {
      scanIds: [scanId],
    } = await importScans(decision);
    await readScan({
      scanId: scanId!,
      snapshot,
      ballotNumber: 3,
      marked: [proposals[1]!.id],
    });

    const scan = await adminCaller.decision.getExternalBallotScan({
      scanId: scanId!,
    });

    expect(scan).toMatchObject({
      id: scanId,
      status: 'ready',
      ballotNumber: 3,
      reading: { sheetNumber: { value: 3 } },
      review: null,
      batch: {
        id: decision.batch.id,
        phaseId: 'voting',
        firstBallotNumber: 1,
        snapshot,
      },
      countedCopy: null,
      choices: [{ proposalId: proposals[1]!.id, rank: 1 }],
    });
  });
});
