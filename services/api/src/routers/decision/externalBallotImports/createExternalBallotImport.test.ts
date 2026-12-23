import { TestDecisionsDataManager } from '@op/common/testing';
import { db } from '@op/db/client';
import { Events, event } from '@op/events';
import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';

import {
  createBallotMemberCaller,
  externalBallotBatchGatingCells,
  setupBallotDecision,
} from '../../../test/helpers/externalBallotBatchTestUtils';
import { importScans } from '../../../test/helpers/externalBallotImportTestUtils';
import { describeDecisionAccessTierGating } from '../../../test/helpers/gating/decision';

const ONE_PROPOSAL = [{ title: 'Crosswalk lighting', budget: 85_000 }];

const readImport = (importId: string) =>
  db.query.decisionExternalBallotImports.findFirst({
    where: { id: importId },
    with: {
      scans: {
        columns: { id: true, status: true, pageIndex: true, storagePath: true },
      },
    },
  });

describeDecisionAccessTierGating(
  'createExternalBallotImport',
  externalBallotBatchGatingCells((caller, { instanceId }) => {
    const importId = randomUUID();
    return caller.decision.createExternalBallotImport({
      processInstanceId: instanceId,
      importId,
      source: 'camera',
      files: [
        {
          storagePath: `decisions/${instanceId}/ballot-scans/${importId}/a.jpg`,
          contentType: 'image/jpeg',
        },
      ],
    });
  }),
);

describe.concurrent('signExternalBallotUploadUrls', () => {
  it('signs one upload URL per file under the import folder', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instanceId, adminCaller } = await setupBallotDecision(testData, {
      proposals: ONE_PROPOSAL,
    });
    const importId = randomUUID();

    const { items } = await adminCaller.decision.signExternalBallotUploadUrls({
      processInstanceId: instanceId,
      importId,
      files: [
        { name: 'IMG_0001.jpg', contentType: 'image/jpeg', size: 3_000_000 },
        { name: 'scan.pdf', contentType: 'application/pdf', size: 9_000_000 },
      ],
    });

    expect(items.map((item) => item.name)).toEqual([
      'IMG_0001.jpg',
      'scan.pdf',
    ]);
    for (const item of items) {
      expect(
        item.storagePath.startsWith(
          `decisions/${instanceId}/ballot-scans/${importId}/`,
        ),
      ).toBe(true);
      expect(item.signedUrl).toMatch(/^https?:\/\//);
      expect(item.token).toBeTruthy();
    }
  });

  it('refuses a file type or a size it does not take', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instanceId, adminCaller } = await setupBallotDecision(testData, {
      proposals: ONE_PROPOSAL,
    });
    const sign = (
      files: Parameters<
        typeof adminCaller.decision.signExternalBallotUploadUrls
      >[0]['files'],
    ) =>
      adminCaller.decision.signExternalBallotUploadUrls({
        processInstanceId: instanceId,
        importId: randomUUID(),
        files,
      });

    await expect(
      // @ts-expect-error A GIF is not a type the input takes; the server checks it too.
      sign([{ name: 'a.gif', contentType: 'image/gif', size: 1_000 }]),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    await expect(
      sign([
        { name: 'a.jpg', contentType: 'image/jpeg', size: 26 * 1024 * 1024 },
      ]),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });

  it('refuses a member who does not administer the decision', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const decision = await setupBallotDecision(testData, {
      proposals: ONE_PROPOSAL,
    });
    const memberCaller = await createBallotMemberCaller(testData, decision);

    await expect(
      memberCaller.decision.signExternalBallotUploadUrls({
        processInstanceId: decision.instanceId,
        importId: randomUUID(),
        files: [{ name: 'a.jpg', contentType: 'image/jpeg', size: 1_000 }],
      }),
    ).rejects.toMatchObject({ cause: { name: 'UnauthorizedError' } });
  });
});

describe.concurrent('createExternalBallotImport', () => {
  it('records the import and a pending scan per file, then starts the reading workflow', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const decision = await setupBallotDecision(testData, {
      proposals: ONE_PROPOSAL,
    });

    const { importId, scanIds } = await importScans(decision, { count: 3 });

    const stored = await readImport(importId);
    expect(stored).toMatchObject({
      processInstanceId: decision.instanceId,
      fileCount: 3,
      finishedAt: null,
    });
    expect(stored?.scans.map((scan) => scan.id).sort()).toEqual(
      [...scanIds].sort(),
    );
    expect(
      stored?.scans.every(
        (scan) => scan.status === 'pending' && scan.pageIndex === 0,
      ),
    ).toBe(true);
    expect(vi.mocked(event.send)).toHaveBeenCalledWith({
      name: Events.externalBallotImportCreated.name,
      data: { processInstanceId: decision.instanceId, importId, scanIds },
    });
  });

  it('adds the files of a second call to the same import and records a repeated file once', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instanceId, adminCaller } = await setupBallotDecision(testData, {
      proposals: ONE_PROPOSAL,
    });
    const importId = randomUUID();
    const file = (name: string) => ({
      storagePath: `decisions/${instanceId}/ballot-scans/${importId}/${name}`,
      contentType: 'image/png' as const,
    });

    const first = await adminCaller.decision.createExternalBallotImport({
      processInstanceId: instanceId,
      importId,
      source: 'camera',
      files: [file('a.png')],
    });
    const second = await adminCaller.decision.createExternalBallotImport({
      processInstanceId: instanceId,
      importId,
      source: 'camera',
      files: [file('a.png'), file('b.png')],
    });

    expect(second.scanIds[0]).toBe(first.scanIds[0]);
    expect(second.import.fileCount).toBe(2);
    expect((await readImport(importId))?.scans).toHaveLength(2);
  });

  it('refuses a file outside the import folder', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instanceId, adminCaller } = await setupBallotDecision(testData, {
      proposals: ONE_PROPOSAL,
    });
    const importId = randomUUID();

    await expect(
      adminCaller.decision.createExternalBallotImport({
        processInstanceId: instanceId,
        importId,
        source: 'library',
        files: [
          {
            storagePath: `profile/someone/posts/${importId}/a.jpg`,
            contentType: 'image/jpeg',
          },
        ],
      }),
    ).rejects.toMatchObject({ cause: { name: 'ValidationError' } });
    expect(await readImport(importId)).toBeUndefined();
  });

  it('refuses an import while the phase takes no external ballots', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const decision = await setupBallotDecision(testData, {
      proposals: ONE_PROPOSAL,
      externalBallots: false,
    });

    await expect(importScans(decision)).rejects.toMatchObject({
      cause: { name: 'ExternalBallotUnavailableError', blocker: 'not_enabled' },
    });
  });

  it('refuses a member who does not administer the decision', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const decision = await setupBallotDecision(testData, {
      proposals: ONE_PROPOSAL,
    });
    const memberCaller = await createBallotMemberCaller(testData, decision);

    await expect(
      importScans({
        adminCaller: memberCaller,
        instanceId: decision.instanceId,
      }),
    ).rejects.toMatchObject({ cause: { name: 'UnauthorizedError' } });
  });
});
