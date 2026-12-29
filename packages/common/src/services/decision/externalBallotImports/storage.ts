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
