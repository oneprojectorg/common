/** No `collaboration_documents` row has this name. */
export class CollabDocumentNotFoundError extends Error {
  constructor(readonly documentName: string) {
    super(`Collaboration document not found: ${documentName}`);
    this.name = 'CollabDocumentNotFoundError';
  }
}
