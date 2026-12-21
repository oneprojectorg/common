import { getOwnedDocumentNames } from '@op/collab';

/** Where a collaboration document lives: our Hocuspocus server or TipTap Cloud. */
export const COLLABORATION_BACKENDS = ['hocuspocus', 'tiptap'] as const;
export type CollaborationBackend = (typeof COLLABORATION_BACKENDS)[number];

/** A document with a `collaboration_documents` row is ours; one without is on TipTap Cloud. */
export async function getCollaborationBackend(
  collaborationDocId: string,
): Promise<CollaborationBackend> {
  const ownedDocumentNames = await getOwnedDocumentNames([collaborationDocId]);
  return ownedDocumentNames.has(collaborationDocId) ? 'hocuspocus' : 'tiptap';
}
