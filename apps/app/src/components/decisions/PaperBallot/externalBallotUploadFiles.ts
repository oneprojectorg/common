import {
  EXTERNAL_BALLOT_SCAN_CONTENT_TYPES,
  MAX_EXTERNAL_BALLOT_SCAN_FILE_BYTES,
} from '@op/common/client';

export type ExternalBallotScanContentType =
  (typeof EXTERNAL_BALLOT_SCAN_CONTENT_TYPES)[number];

/** Where the admin took the photos from. */
export type ExternalBallotUploadSource = 'camera' | 'library';

/** How the photos are reviewed: one at a time, or as a list. */
export type ExternalBallotUploadMode = 'single' | 'bulk';

export interface UploadableFile {
  file: File;
  contentType: ExternalBallotScanContentType;
}

/** The `accept` of the library picker: photos and a scanner's PDF. */
export const LIBRARY_ACCEPT = EXTERNAL_BALLOT_SCAN_CONTENT_TYPES.join(',');

const getContentType = (
  type: string,
): ExternalBallotScanContentType | undefined =>
  EXTERNAL_BALLOT_SCAN_CONTENT_TYPES.find((accepted) => accepted === type);

/**
 * Splits the picked files into the ones the server takes (a photo or a PDF of
 * at most 25 MB) and a count of the rest, which the dialog reports.
 */
export const selectUploadableFiles = (
  files: readonly File[],
): { accepted: UploadableFile[]; rejectedCount: number } => {
  const accepted: UploadableFile[] = [];

  for (const file of files) {
    const contentType = getContentType(file.type);

    if (
      contentType &&
      file.size > 0 &&
      file.size <= MAX_EXTERNAL_BALLOT_SCAN_FILE_BYTES
    ) {
      accepted.push({ file, contentType });
    }
  }

  return { accepted, rejectedCount: files.length - accepted.length };
};

/**
 * One photo from the camera is reviewed on its own, as the admin takes it.
 * Anything else (several photos, a library pick, a PDF of many pages) opens
 * the list.
 */
export const getExternalBallotUploadMode = ({
  files,
  source,
}: {
  files: readonly UploadableFile[];
  source: ExternalBallotUploadSource;
}): ExternalBallotUploadMode => {
  const [first, ...rest] = files;

  return source === 'camera' &&
    first !== undefined &&
    rest.length === 0 &&
    first.contentType !== 'application/pdf'
    ? 'single'
    : 'bulk';
};

/** Splits a list into runs of at most `size`, the most one call takes. */
export const chunk = <T>(items: readonly T[], size: number): T[][] => {
  const chunks: T[][] = [];

  for (let start = 0; start < items.length; start += size) {
    chunks.push(items.slice(start, start + size));
  }

  return chunks;
};
