import { TestDecisionsDataManager } from '@op/common/testing';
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

describe.concurrent('setExternalBallotScanAside, restore and remove', () => {
  it('sets a scan aside with its reason, and restores it to the status its reading gives', async ({
    task,
    onTestFinished,
  }) => {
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
      ballotNumber: 2,
      marked: [proposals[0]!.id],
    });

    await expect(
      adminCaller.decision.setExternalBallotScanAside({
        scanId: scanId!,
        reason: 'unreadable',
      }),
    ).resolves.toMatchObject({
      status: 'not_counted',
      asideReason: 'unreadable',
    });
    // A scan set aside is not counted.
    await expect(
      adminCaller.decision.countExternalBallotScans({
        processInstanceId: instanceId,
        scanIds: [scanId!],
      }),
    ).resolves.toMatchObject({
      refused: [{ scanId, reason: 'not_countable' }],
    });

    await expect(
      adminCaller.decision.restoreExternalBallotScan({ scanId: scanId! }),
    ).resolves.toMatchObject({ status: 'ready', asideReason: null });
  });

  it('removes a scan from its import and can restore it', async ({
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
      ballotNumber: null,
      marked: [proposals[0]!.id],
    });

    await expect(
      adminCaller.decision.removeExternalBallotScan({ scanId: scanId! }),
    ).resolves.toMatchObject({ status: 'removed' });
    await expect(
      adminCaller.decision.restoreExternalBallotScan({ scanId: scanId! }),
    ).resolves.toMatchObject({ status: 'needs_review' });
    // Only a scan set aside or removed is restored.
    await expect(
      adminCaller.decision.restoreExternalBallotScan({ scanId: scanId! }),
    ).rejects.toMatchObject({ cause: { name: 'ConflictError' } });
  });

  it('refuses to set aside, restore or remove a counted scan', async ({
    task,
    onTestFinished,
  }) => {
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
      marked: [proposals[1]!.id],
    });
    await adminCaller.decision.countExternalBallotScans({
      processInstanceId: instanceId,
      scanIds: [scanId!],
    });
    const counted = { cause: { name: 'ExternalBallotScanCountedError' } };

    await expect(
      adminCaller.decision.setExternalBallotScanAside({
        scanId: scanId!,
        reason: 'other',
      }),
    ).rejects.toMatchObject(counted);
    await expect(
      adminCaller.decision.restoreExternalBallotScan({ scanId: scanId! }),
    ).rejects.toMatchObject(counted);
    await expect(
      adminCaller.decision.removeExternalBallotScan({ scanId: scanId! }),
    ).rejects.toMatchObject(counted);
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
    const unauthorized = { cause: { name: 'UnauthorizedError' } };

    await expect(
      memberCaller.decision.setExternalBallotScanAside({
        scanId: scanId!,
        reason: 'blank',
      }),
    ).rejects.toMatchObject(unauthorized);
    await expect(
      memberCaller.decision.restoreExternalBallotScan({ scanId: scanId! }),
    ).rejects.toMatchObject(unauthorized);
    await expect(
      memberCaller.decision.removeExternalBallotScan({ scanId: scanId! }),
    ).rejects.toMatchObject(unauthorized);
  });
});
