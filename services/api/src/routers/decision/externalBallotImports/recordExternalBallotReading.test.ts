import {
  addExternalBallotScanPages,
  markExternalBallotScanFailed,
  recordExternalBallotReading,
} from '@op/common';
import { TestDecisionsDataManager } from '@op/common/testing';
import { db } from '@op/db/client';
import { describe, expect, it } from 'vitest';

import {
  cleanReading,
  importScans,
  readScan,
  setupImportDecision,
} from '../../../test/helpers/externalBallotImportTestUtils';

// The reading workflow's writers have no procedure; the workflow calls the
// services, so the tests do too.

const THREE_PROPOSALS = [
  { title: 'Crosswalk lighting', budget: 85_000 },
  { title: 'Rec center hours', budget: 240_000 },
  { title: 'Tree planting', budget: 150_000 },
];

const readStoredScan = (scanId: string) =>
  db.query.decisionExternalBallotScans.findFirst({ where: { id: scanId } });

describe.concurrent('recordExternalBallotReading', () => {
  it('matches the batch and makes a clean reading ready', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const decision = await setupImportDecision(testData, {
      proposals: THREE_PROPOSALS,
    });
    const { scanIds } = await importScans(decision);
    const [scanId] = scanIds;
    const reading = cleanReading({
      snapshot: decision.snapshot,
      ballotNumber: 7,
      marked: [decision.proposals[1]!.id, decision.proposals[0]!.id],
    });

    const recorded = await recordExternalBallotReading({
      scanId: scanId!,
      reading,
      ballotNumber: 7,
      batchId: decision.batch.id,
      rectifiedStoragePath: 'rectified.png',
    });

    expect(recorded).toMatchObject({
      status: 'ready',
      ballotNumber: 7,
      batchId: decision.batch.id,
    });
    expect(await readStoredScan(scanId!)).toMatchObject({
      status: 'ready',
      reading,
      rectifiedStoragePath: 'rectified.png',
    });

    // Repeating the step changes nothing.
    await expect(
      recordExternalBallotReading({
        scanId: scanId!,
        reading,
        ballotNumber: 7,
        batchId: decision.batch.id,
        rectifiedStoragePath: 'rectified.png',
      }),
    ).resolves.toEqual(recorded);
  });

  it('needs review when the number is unread, in no batch, or the reading has an issue', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const decision = await setupImportDecision(testData, {
      proposals: THREE_PROPOSALS,
      count: 10,
    });
    const { scanIds } = await importScans(decision, { count: 3 });
    const marked = [decision.proposals[0]!.id];

    const unread = await readScan({
      scanId: scanIds[0]!,
      snapshot: decision.snapshot,
      ballotNumber: null,
      marked,
    });
    const unprinted = await readScan({
      scanId: scanIds[1]!,
      snapshot: decision.snapshot,
      ballotNumber: 11,
      marked,
    });
    const flagged = await readScan({
      scanId: scanIds[2]!,
      snapshot: decision.snapshot,
      ballotNumber: 3,
      marked,
      overrides: { issues: ['two_marks_in_rank'] },
    });

    expect(unread).toMatchObject({ status: 'needs_review', batchId: null });
    expect(unprinted).toMatchObject({
      status: 'needs_review',
      ballotNumber: 11,
      batchId: null,
    });
    expect(flagged).toMatchObject({
      status: 'needs_review',
      batchId: decision.batch.id,
    });
  });

  it('reads a second copy of a counted sheet as a duplicate', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const decision = await setupImportDecision(testData, {
      proposals: THREE_PROPOSALS,
    });
    const { scanIds } = await importScans(decision, { count: 2 });
    const marked = [decision.proposals[2]!.id];

    await readScan({
      scanId: scanIds[0]!,
      snapshot: decision.snapshot,
      ballotNumber: 5,
      marked,
    });
    await decision.adminCaller.decision.countExternalBallotScans({
      processInstanceId: decision.instanceId,
      scanIds: [scanIds[0]!],
    });

    await expect(
      readScan({
        scanId: scanIds[1]!,
        snapshot: decision.snapshot,
        ballotNumber: 5,
        marked,
      }),
    ).resolves.toMatchObject({ status: 'duplicate' });
  });

  it('leaves a scan the admin set aside as it is', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const decision = await setupImportDecision(testData, {
      proposals: THREE_PROPOSALS,
    });
    const {
      scanIds: [scanId],
    } = await importScans(decision);
    await decision.adminCaller.decision.setExternalBallotScanAside({
      scanId: scanId!,
      reason: 'blank',
    });

    await expect(
      readScan({
        scanId: scanId!,
        snapshot: decision.snapshot,
        ballotNumber: 1,
        marked: [decision.proposals[0]!.id],
      }),
    ).resolves.toMatchObject({ status: 'not_counted', ballotNumber: null });
  });
});

describe.concurrent('markExternalBallotScanFailed', () => {
  it('fails a scan still waiting for its reading, and leaves a read one alone', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const decision = await setupImportDecision(testData, {
      proposals: THREE_PROPOSALS,
    });
    const { scanIds } = await importScans(decision, { count: 2 });
    await readScan({
      scanId: scanIds[1]!,
      snapshot: decision.snapshot,
      ballotNumber: 2,
      marked: [decision.proposals[0]!.id],
    });

    await expect(
      markExternalBallotScanFailed({
        scanId: scanIds[0]!,
        errorCode: 'NoCornerMarks',
      }),
    ).resolves.toMatchObject({ status: 'failed' });
    await expect(
      markExternalBallotScanFailed({
        scanId: scanIds[1]!,
        errorCode: 'NoCornerMarks',
      }),
    ).resolves.toMatchObject({ status: 'ready' });
  });
});

describe.concurrent('addExternalBallotScanPages', () => {
  it('adds a pending scan per further page of a file, once', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const decision = await setupImportDecision(testData, {
      proposals: THREE_PROPOSALS,
    });
    const {
      scanIds: [scanId],
    } = await importScans(decision);

    const first = await addExternalBallotScanPages({
      scanId: scanId!,
      pageCount: 3,
    });
    const again = await addExternalBallotScanPages({
      scanId: scanId!,
      pageCount: 3,
    });

    expect(first).toEqual(again);
    expect(first).toMatchObject({ processInstanceId: decision.instanceId });
    expect(first.scanIds).toHaveLength(3);
    expect(first.scanIds[0]).toBe(scanId);
    const pages = await db.query.decisionExternalBallotScans.findMany({
      where: { id: { in: first.scanIds } },
      orderBy: { pageIndex: 'asc' },
    });
    expect(pages.map((page) => [page.pageIndex, page.status])).toEqual([
      [0, 'pending'],
      [1, 'pending'],
      [2, 'pending'],
    ]);
  });
});
