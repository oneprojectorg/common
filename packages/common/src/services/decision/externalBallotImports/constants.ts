/** The files an admin can add: photos, and a scanner's PDF. */
export const EXTERNAL_BALLOT_SCAN_CONTENT_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
] as const;

/**
 * The largest file accepted, 25 MB: a full-resolution phone photo, or a PDF of
 * a few dozen scanned pages. Checked against the size the client declares
 * before it signs; the storage bucket's own limit is the hard cap.
 */
export const MAX_EXTERNAL_BALLOT_SCAN_FILE_BYTES = 25 * 1024 * 1024;

/** The most files one call signs or adds to an import. */
export const MAX_EXTERNAL_BALLOT_SCAN_FILES_PER_CALL = 100;

/**
 * The most pages the workflow splits one PDF into. Keeps one PDF under about
 * 1,000 Inngest steps: two per page, plus load, finish and failure steps.
 */
export const MAX_EXTERNAL_BALLOT_SCAN_PAGES = 200;

/** A scan in one of these states needs nothing more from the admin. */
export const TERMINAL_EXTERNAL_BALLOT_SCAN_STATUSES = [
  'counted',
  'not_counted',
  'removed',
] as const;

/** Set aside by the admin: `not_counted` or `removed`. Restoring derives a status again. */
export const externalBallotScanIsSetAside = (status: string) =>
  status === 'not_counted' || status === 'removed';
