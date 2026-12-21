import { generateInternalToken } from './server/hocuspocusToken';

const DEFAULT_HOCUSPOCUS_INTERNAL_URL = 'http://127.0.0.1:4400';
const FLUSH_TIMEOUT_MILLISECONDS = 10_000;

/**
 * Makes Hocuspocus store each named document it holds in memory now, so a
 * read of `collaboration_documents` sees edits that wait on the store debounce.
 */
export async function flushDocuments(docNames: string[]): Promise<void> {
  if (docNames.length === 0) {
    return;
  }

  const baseUrl =
    process.env.HOCUSPOCUS_INTERNAL_URL || DEFAULT_HOCUSPOCUS_INTERNAL_URL;
  const response = await fetch(`${baseUrl.replace(/\/$/, '')}/internal/flush`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${generateInternalToken()}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ names: docNames }),
    signal: AbortSignal.timeout(FLUSH_TIMEOUT_MILLISECONDS),
  });

  if (!response.ok) {
    throw new Error(
      `Hocuspocus flush failed with status ${response.status} for ${docNames.length} documents`,
    );
  }
}
