import { InngestTestEngine } from '@inngest/test';
import { DECISION_URL, FIXTURE_SHEETS } from '@op/ballot-reader/testing';
import {
  ASSETS_BUCKET,
  downloadExternalBallotScanFile,
  externalBallotScanImagePath,
  getExternalBallotReaderContext,
} from '@op/common';
import { TestDecisionsDataManager } from '@op/common/testing';
import { mockCapture } from '@op/common/testing/mocks/posthog';
import { db, eq } from '@op/db/client';
import {
  decisionExternalBallotBatches,
  decisionExternalBallotImports,
  decisionExternalBallotScans,
} from '@op/db/schema';
import { Events } from '@op/events';
import { createSBServiceClient } from '@op/supabase/server';
import * as mupdf from 'mupdf';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';

import {
  failUnreadExternalBallotScans,
  readExternalBallotImport,
} from './readExternalBallotImport';

const SHEET = FIXTURE_SHEETS.unranked;
// The fixture's sheet number, inside the batch's range.
const SHEET_NUMBER = 127;

const readFixture = (fileName: string) =>
  readFileSync(
    createRequire(import.meta.url).resolve(
      `@op/ballot-reader/fixtures/${fileName}`,
    ),
  );

const storage = () => createSBServiceClient().storage.from(ASSETS_BUCKET);

/**
 * A decision with the fixture's printed batch, and an import of one pending
 * scan per file, each uploaded to the test bucket unless it is null.
 */
async function setupImport(
  testData: TestDecisionsDataManager,
  files: { bytes: Uint8Array | null; extension: string }[],
) {
  const setup = await testData.createDecisionSetup({ instanceCount: 1 });
  const processInstanceId = setup.instance.instance.id;
  const importId = randomUUID();

  const [batch] = await db
    .insert(decisionExternalBallotBatches)
    .values({
      processInstanceId,
      phaseId: 'voting',
      locale: SHEET.locale,
      firstBallotNumber: SHEET.firstNumber,
      lastBallotNumber: SHEET.lastNumber,
      snapshot: SHEET.snapshot,
    })
    .returning();
  await db.insert(decisionExternalBallotImports).values({
    id: importId,
    processInstanceId,
    fileCount: files.length,
  });

  const scans = await Promise.all(
    files.map(async ({ bytes, extension }) => {
      const storagePath = `decisions/${processInstanceId}/ballot-scans/${importId}/${randomUUID()}_ballot.${extension}`;

      if (bytes) {
        const { error } = await storage().upload(storagePath, bytes);
        expect(error).toBeNull();
      }

      const [scan] = await db
        .insert(decisionExternalBallotScans)
        .values({
          importId,
          processInstanceId,
          storagePath,
          status: 'pending',
        })
        .returning();

      return scan!;
    }),
  );

  return {
    batch: batch!,
    importId,
    processInstanceId,
    scans,
    event: {
      name: Events.externalBallotImportCreated.name,
      data: { processInstanceId, importId, scanIds: scans.map((s) => s.id) },
    },
  };
}

/**
 * Runs the function to its end. The fixtures' QR codes hold a fixed URL, so
 * the batches come from the database and the decision URL from the fixtures.
 */
const runImport = (
  { event, processInstanceId }: Awaited<ReturnType<typeof setupImport>>,
  steps: InngestTestEngine.MockedStep[] = [],
) =>
  new InngestTestEngine({
    function: readExternalBallotImport,
    events: [event],
    steps: [
      {
        id: 'load-batches',
        handler: async () => ({
          ...(await getExternalBallotReaderContext({ processInstanceId })),
          decisionUrl: DECISION_URL,
        }),
      },
      ...steps,
    ],
  }).execute();

const readScans = (importId: string) =>
  db.query.decisionExternalBallotScans.findMany({
    where: { importId },
    orderBy: { storagePath: 'asc', pageIndex: 'asc' },
  });

const storedImageExists = async (storagePath: string) => {
  const { data } = await storage().download(storagePath);

  return data !== null;
};

/** The rows and ranks the reader found filled. */
const filledCells = (
  scan: Awaited<ReturnType<typeof readScans>>[number] | undefined,
) =>
  (scan?.reading?.marks ?? [])
    .filter((mark) => mark.state === 'filled')
    .map(({ rowIndex, rankIndex }) => ({ rowIndex, rankIndex }));

describe('readExternalBallotImport', () => {
  it('reads a photo of a filled sheet into a ready scan with its straightened image', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const upload = await setupImport(testData, [
      { bytes: readFixture('unranked.scan150.png'), extension: 'png' },
    ]);
    mockCapture.mockClear();

    const { result, error } = await runImport(upload);

    expect(error).toBeUndefined();
    expect(result).toEqual({
      scanCount: 1,
      readyCount: 1,
      needsReviewCount: 0,
      duplicateCount: 0,
      failedCount: 0,
    });

    const [scan] = await readScans(upload.importId);
    const original = upload.scans[0]!;
    const rectifiedPath = externalBallotScanImagePath({
      storagePath: original.storagePath,
      pageIndex: 0,
      kind: 'rectified',
    });

    expect(scan).toMatchObject({
      status: 'ready',
      ballotNumber: SHEET_NUMBER,
      batchId: upload.batch.id,
      rectifiedStoragePath: rectifiedPath,
    });
    expect(scan?.reading?.issues).toEqual([]);
    expect(filledCells(scan)).toEqual([
      { rowIndex: 0, rankIndex: 0 },
      { rowIndex: 3, rankIndex: 0 },
    ]);

    const { data: rectified } = await storage().download(rectifiedPath);
    expect(rectified).not.toBeNull();
    await expect(
      sharp(await rectified!.arrayBuffer()).metadata(),
    ).resolves.toMatchObject({ width: 816, height: 1056, format: 'png' });
    // The prepared page is only for the read step.
    await expect(
      storedImageExists(
        externalBallotScanImagePath({
          storagePath: original.storagePath,
          pageIndex: 0,
          kind: 'prepared',
        }),
      ),
    ).resolves.toBe(false);

    const ballotImport = await db.query.decisionExternalBallotImports.findFirst(
      { where: { id: upload.importId } },
    );
    expect(ballotImport?.finishedAt).not.toBeNull();
    expect(mockCapture).toHaveBeenCalledWith(
      expect.objectContaining({
        event: 'paper_ballot_scan_read',
        properties: expect.objectContaining({
          process_id: upload.processInstanceId,
          import_id: upload.importId,
          scan_count: 1,
          ready_count: 1,
          needs_review_count: 0,
          duplicate_count: 0,
          failed_count: 0,
        }),
      }),
    );
  });

  it('gives each page of a PDF its own scan and reads them all', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const upload = await setupImport(testData, [
      {
        bytes: twoPagePdf(readFixture('unranked.scan150.png')),
        extension: 'pdf',
      },
    ]);

    const { result, error } = await runImport(upload);

    expect(error).toBeUndefined();
    expect(result).toMatchObject({ scanCount: 2, readyCount: 2 });

    const scans = await readScans(upload.importId);

    expect(scans).toHaveLength(2);
    expect(
      scans.map(({ pageIndex, status, ballotNumber }) => ({
        pageIndex,
        status,
        ballotNumber,
      })),
    ).toEqual([
      { pageIndex: 0, status: 'ready', ballotNumber: SHEET_NUMBER },
      { pageIndex: 1, status: 'ready', ballotNumber: SHEET_NUMBER },
    ]);
    expect(scans[1]?.rectifiedStoragePath).toMatch(/\.page-2\.rectified\.png$/);
    await expect(
      storedImageExists(scans[1]!.rectifiedStoragePath!),
    ).resolves.toBe(true);
  });

  it('leaves a scan with no sheet on it for review', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const blank = await sharp({
      create: {
        width: 1275,
        height: 1650,
        channels: 3,
        background: { r: 255, g: 255, b: 255 },
      },
    })
      .png()
      .toBuffer();
    const upload = await setupImport(testData, [
      { bytes: blank, extension: 'png' },
    ]);

    const { result, error } = await runImport(upload);

    expect(error).toBeUndefined();
    expect(result).toMatchObject({ scanCount: 1, needsReviewCount: 1 });

    const [scan] = await readScans(upload.importId);

    expect(scan).toMatchObject({
      status: 'needs_review',
      ballotNumber: null,
      batchId: null,
      rectifiedStoragePath: null,
    });
    expect(scan?.reading?.issues).toEqual(['corners_not_found']);
  });

  it('fails a scan whose file cannot be downloaded and reads the rest', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const upload = await setupImport(testData, [
      { bytes: null, extension: 'jpg' },
      { bytes: readFixture('unranked.scan150.png'), extension: 'png' },
    ]);
    const missing = upload.scans[0]!;

    // The test engine stops at a step's first error; this is its last retry.
    const { result, error } = await runImport(upload, [
      {
        id: `prepare:${missing.id}`,
        handler: () =>
          downloadExternalBallotScanFile(missing.storagePath).then(() => null),
      },
    ]);

    expect(error).toBeUndefined();
    expect(result).toMatchObject({
      scanCount: 2,
      readyCount: 1,
      failedCount: 1,
    });

    const statusById = new Map(
      (await readScans(upload.importId)).map((scan) => [scan.id, scan.status]),
    );

    expect(statusById.get(upload.scans[0]!.id)).toBe('failed');
    expect(statusById.get(upload.scans[1]!.id)).toBe('ready');
  });

  it('fails every scan still unread when the function fails', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const upload = await setupImport(testData, [
      { bytes: null, extension: 'jpg' },
      { bytes: null, extension: 'jpg' },
    ]);
    await db
      .update(decisionExternalBallotScans)
      .set({ status: 'reading' })
      .where(eq(decisionExternalBallotScans.id, upload.scans[0]!.id));

    await expect(
      failUnreadExternalBallotScans({
        ...upload.event.data,
        errorCode: 'Error',
      }),
    ).resolves.toBe(2);

    expect(
      (await readScans(upload.importId)).map((scan) => scan.status),
    ).toEqual(['failed', 'failed']);
  });
});

/** A PDF with the image on each of two letter-size pages, as a scanner makes. */
function twoPagePdf(png: Uint8Array): Uint8Array {
  const document = new mupdf.PDFDocument();
  const image = document.addImage(new mupdf.Image(png));

  for (let page = 0; page < 2; page += 1) {
    document.insertPage(
      -1,
      document.addPage(
        [0, 0, 612, 792],
        0,
        document.addObject({ XObject: { Scan: image } }),
        'q 612 0 0 792 0 0 cm /Scan Do Q',
      ),
    );
  }

  return document.saveToBuffer('compress').asUint8Array();
}
