import { flushDocuments } from '@op/collab';
import { logger } from '@op/logging';

import { CommonError } from '../../utils';

/** The collaboration server could not store a document's pending edits. */
export class DocumentEditsNotSavedError extends CommonError {
  constructor() {
    super('We could not save your latest edits. Please try again.');
  }
}

/**
 * Asks the collaboration server to store the document's pending edits now.
 *
 * @throws {DocumentEditsNotSavedError} when the server cannot store them
 */
export async function flushProposalDocument(
  collaborationDocId: string,
): Promise<void> {
  await flushDocuments([collaborationDocId]).catch((error: unknown) => {
    logger.error('Failed to flush the collaboration document', {
      error,
      collaborationDocId,
    });
    throw new DocumentEditsNotSavedError();
  });
}
