import { flushAnalytics, trackPaperBallotScansRead } from '@op/analytics';
import { readBallot } from '@op/ballot-reader';
import {
  type ExternalBallotReaderBatch,
  addExternalBallotScanPages,
  downloadExternalBallotScanFile,
  externalBallotScanImagePath,
  finishExternalBallotImport,
  getExternalBallotReaderContext,
  listExternalBallotFileScans,
  markExternalBallotScanFailed,
  markExternalBallotScanReading,
  recordExternalBallotReading,
  removeExternalBallotScanImages,
  storeExternalBallotScanImage,
} from '@op/common';
import { Channels } from '@op/common/realtime';
import { Events, inngest } from '@op/events';
import { logger } from '@op/logging';
import { realtime } from '@op/realtime/server';

import {
  decodeRgbaImage,
  encodeRgbaPng,
  isPdf,
  prepareScanImage,
  renderPdfPage,
} from './externalBallotImages';

const { externalBallotImportCreated } = Events;

type ImportEventData = ReturnType<
  typeof externalBallotImportCreated.schema.parse
>;

/** What the prepare step hands the read step: paths, never pixels, as Inngest stores step output. */
interface PreparedScan {
  preparedPath: string;
  rectifiedPath: string;
  /** The scans of a PDF's other pages, found when its first page is prepared. */
  pageScanIds: string[];
}

/**
 * Reads the uploaded photos and PDF pages of one "Add paper ballots" action
 * (ADR 0015): each scan is prepared (downloaded, turned upright, downscaled,
 * a PDF split into pages) and then read by `@op/ballot-reader`, one step
 * each, so a large upload is many short invocations. Every write is keyed by
 * the scan id, so a repeated step changes nothing. A scan whose step fails
 * after its retries turns `failed` and the rest go on.
 */
export const readExternalBallotImport = inngest.createFunction(
  {
    id: 'readExternalBallotImport',
    // One decision's large upload does not hold up the others'.
    concurrency: { key: 'event.data.processInstanceId', limit: 2 },
    retries: 3,
    onFailure: async ({ event, error }) => {
      const data = externalBallotImportCreated.schema.parse(
        event.data.event.data,
      );

      await failUnreadExternalBallotScans({ ...data, errorCode: error.name });
    },
  },
  { event: externalBallotImportCreated.name },
  async ({ event, step }) => {
    const data = externalBallotImportCreated.schema.parse(event.data);
    const { processInstanceId } = data;

    const context = await step.run('load-batches', () =>
      getExternalBallotReaderContext({ processInstanceId }),
    );

    // A PDF's first page adds its other pages to the queue, and the loop reaches them.
    const queue = [...data.scanIds];

    for (const scanId of queue) {
      try {
        const prepared = await step.run(`prepare:${scanId}`, () =>
          prepareScan({ scanId, processInstanceId }),
        );

        if (!prepared) {
          continue;
        }

        queue.push(...prepared.pageScanIds);

        await step.run(`read:${scanId}`, () =>
          readScan({ scanId, processInstanceId, prepared, ...context }),
        );
      } catch (error) {
        await step.run(`fail:${scanId}`, async () => {
          await markExternalBallotScanFailed({
            scanId,
            errorCode: getErrorCode(error),
          });
          await publishScanChange(processInstanceId);
        });
      }
    }

    return step.run('finish', () => finishImport(data));
  },
);

/**
 * Fails every scan of the event's files the workflow left `pending` or
 * `reading`, so none waits forever: the function's failure handler.
 */
export async function failUnreadExternalBallotScans({
  processInstanceId,
  importId,
  scanIds,
  errorCode,
}: ImportEventData & { errorCode: string }): Promise<number> {
  const unread = (
    await listExternalBallotFileScans({ importId, scanIds })
  ).filter(isUnread);

  for (const { id } of unread) {
    await markExternalBallotScanFailed({ scanId: id, errorCode });
  }

  if (unread.length > 0) {
    await publishScanChange(processInstanceId);
  }

  return unread.length;
}

const isUnread = ({ status }: { status: string }) =>
  status === 'pending' || status === 'reading';

async function prepareScan({
  scanId,
  processInstanceId,
}: {
  scanId: string;
  processInstanceId: string;
}): Promise<PreparedScan | null> {
  const scan = await markExternalBallotScanReading({ scanId });

  // Read, counted or set aside since the event was sent.
  if (!scan) {
    return null;
  }

  await publishScanChange(processInstanceId);

  const file = await downloadExternalBallotScanFile(scan.storagePath);
  let pageScanIds: string[] = [];
  let image = file;

  if (isPdf(file)) {
    const page = await renderPdfPage(file, scan.pageIndex);

    if (scan.pageIndex === 0) {
      const pages = await addExternalBallotScanPages({
        scanId,
        pageCount: page.pageCount,
      });

      pageScanIds = pages.scanIds.filter((id) => id !== scanId);

      if (pageScanIds.length > 0) {
        await publishScanChange(processInstanceId);
      }
    }

    image = page.png;
  }

  const png = await prepareScanImage(image);
  const imagePath = (kind: 'prepared' | 'rectified') =>
    externalBallotScanImagePath({
      storagePath: scan.storagePath,
      pageIndex: scan.pageIndex,
      kind,
    });
  const preparedPath = imagePath('prepared');

  await storeExternalBallotScanImage({ storagePath: preparedPath, png });

  return {
    preparedPath,
    rectifiedPath: imagePath('rectified'),
    pageScanIds,
  };
}

/**
 * Reads the prepared page from storage again rather than carrying it from
 * the prepare step: step output is JSON, and a page is megabytes of pixels.
 */
async function readScan({
  scanId,
  processInstanceId,
  prepared,
  batches,
  decisionUrl,
}: {
  scanId: string;
  processInstanceId: string;
  prepared: PreparedScan;
  batches: ExternalBallotReaderBatch[];
  decisionUrl: string;
}) {
  const image = await decodeRgbaImage(
    await downloadExternalBallotScanFile(prepared.preparedPath),
  );
  // Loads OpenCV's WASM on the first read of a warm instance.
  const { reading, batchId, rectified } = await readBallot(image, {
    batches,
    decisionUrl,
  });

  if (rectified) {
    await storeExternalBallotScanImage({
      storagePath: prepared.rectifiedPath,
      png: await encodeRgbaPng(rectified),
    });
  }

  const state = await recordExternalBallotReading({
    scanId,
    reading,
    ballotNumber: reading.sheetNumber.value,
    batchId,
    rectifiedStoragePath: rectified ? prepared.rectifiedPath : null,
  });

  await removeExternalBallotScanImages([prepared.preparedPath]);
  await publishScanChange(processInstanceId);

  return { status: state.status };
}

async function finishImport(data: ImportEventData) {
  const { processInstanceId, importId } = data;
  const scans = await listExternalBallotFileScans(data);
  // The pages of a PDF whose first page failed were never reached.
  const leftUnread = scans.filter(isUnread);

  for (const { id } of leftUnread) {
    await markExternalBallotScanFailed({
      scanId: id,
      errorCode: 'left_unread',
    });
  }

  const { uploadedByAuthUserId } = await finishExternalBallotImport({
    importId,
  });
  const countOf = (status: string) =>
    scans.filter((scan) => scan.status === status).length;
  const counts = {
    scanCount: scans.length,
    readyCount: countOf('ready'),
    needsReviewCount: countOf('needs_review'),
    duplicateCount: countOf('duplicate'),
    failedCount: countOf('failed') + leftUnread.length,
  };

  try {
    await trackPaperBallotScansRead({
      distinctId: uploadedByAuthUserId ?? processInstanceId,
      processInstanceId,
      importId,
      ...counts,
    });
  } finally {
    // Send the event before the step ends; the instance can stop after it.
    await flushAnalytics().catch((error) => {
      logger.error('Failed to flush analytics events', { error });
    });
  }

  await publishScanChange(processInstanceId);

  logger.info('Read external ballot import', {
    processInstanceId,
    importId,
    leftUnread: leftUnread.length,
    ...counts,
  });

  return counts;
}

/** Tells the admin's open list to refetch. A lost broadcast only delays it, so it never fails a step. */
const publishScanChange = (processInstanceId: string) =>
  realtime
    .publish(Channels.decisionExternalBallotScans(processInstanceId), {
      mutationId: crypto.randomUUID(),
    })
    .catch((error) => {
      logger.warn('Could not publish external ballot scan change', {
        error,
        processInstanceId,
      });
    });

const getErrorCode = (error: unknown) =>
  error instanceof Error ? error.name : 'unknown';
