import { logger } from '@op/logging';
import { createSBServiceClient } from '@op/supabase/server';

import { ASSETS_BUCKET } from '../../../utils/storage';

// Long enough to review one sheet; the client refetches on expiry.
const SCAN_IMAGE_URL_TTL_SECONDS = 15 * 60;

/** Where the files of one import live; every scan path starts with it. */
export const externalBallotImportPathPrefix = ({
  processInstanceId,
  importId,
}: {
  processInstanceId: string;
  importId: string;
}) => `decisions/${processInstanceId}/ballot-scans/${importId}/`;

/**
 * Short-lived read links for scan images, in one request. A path the storage
 * cannot sign maps to null, so one missing image degrades one row.
 */
export async function signExternalBallotScanUrls(
  storagePaths: string[],
): Promise<Map<string, string | null>> {
  const paths = [...new Set(storagePaths)];

  if (paths.length === 0) {
    return new Map();
  }

  const { data, error } = await createSBServiceClient()
    .storage.from(ASSETS_BUCKET)
    .createSignedUrls(paths, SCAN_IMAGE_URL_TTL_SECONDS);

  if (error) {
    // No paths: they hold the uploaded file names.
    logger.warn('Could not sign external ballot scan URLs', { error });
  }

  return new Map(
    (data ?? []).flatMap(({ path, signedUrl, error }) =>
      path ? [[path, error ? null : signedUrl]] : [],
    ),
  );
}

/**
 * Where the workflow keeps an image it made from a scan, next to the
 * uploaded file: `<file without extension>.<kind>.png`, with the page of a
 * PDF after the first in it. `prepared` is the page as the reader takes it;
 * `rectified` is the straightened sheet the review dialog shows.
 */
export const externalBallotScanImagePath = ({
  storagePath,
  pageIndex,
  kind,
}: {
  storagePath: string;
  pageIndex: number;
  kind: 'prepared' | 'rectified';
}) => {
  const base = storagePath.replace(/\.[^./]*$/, '');
  const page = pageIndex > 0 ? `.page-${pageIndex + 1}` : '';

  return `${base}${page}.${kind}.png`;
};

/** The bytes of an uploaded scan file or an image the workflow stored. */
export async function downloadExternalBallotScanFile(
  storagePath: string,
): Promise<Uint8Array> {
  const { data, error } = await createSBServiceClient()
    .storage.from(ASSETS_BUCKET)
    .download(storagePath);

  // The message only: the path holds the uploaded file's name.
  if (error || !data) {
    throw new Error(
      `Could not download an external ballot scan: ${error?.message ?? 'no data'}`,
    );
  }

  return new Uint8Array(await data.arrayBuffer());
}

/** Stores a PNG the workflow made from a scan; a retried step overwrites it. */
export async function storeExternalBallotScanImage({
  storagePath,
  png,
}: {
  storagePath: string;
  png: Uint8Array;
}): Promise<void> {
  const { error } = await createSBServiceClient()
    .storage.from(ASSETS_BUCKET)
    .upload(storagePath, png, { contentType: 'image/png', upsert: true });

  if (error) {
    throw new Error(
      `Could not store an external ballot scan image: ${error.message}`,
    );
  }
}

/** Deletes images the workflow no longer needs. A failure only leaves them behind. */
export async function removeExternalBallotScanImages(
  storagePaths: string[],
): Promise<void> {
  const { error } = await createSBServiceClient()
    .storage.from(ASSETS_BUCKET)
    .remove(storagePaths);

  if (error) {
    logger.warn('Could not remove external ballot scan images', { error });
  }
}
