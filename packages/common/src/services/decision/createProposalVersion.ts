import { createDocumentVersion } from '@op/collab';
import type { TransactionType } from '@op/db/client';
import type { CollaborationDocumentVersionKind } from '@op/db/schema';

import { assembleProposalDataFromFragments } from './assembleProposalData';
import { getProposalFragmentNames } from './getProposalFragmentNames';
import type { FormJsonSchema } from './types';

/**
 * The `proposal_data` keys that point a proposal at a saved version: our
 * version's uuid, or a TipTap version number for a TipTap Cloud document.
 */
export interface ProposalVersionData {
  collaborationDocVersionId: string | number;
  formData: Record<string, unknown>;
}

/**
 * Saves the stored collaboration document as a new version inside `tx`, and
 * returns the `proposal_data` keys the caller writes in the same transaction.
 * `formData` holds the version's field values. Null when the document has no
 * row; then the caller writes neither key.
 *
 * Call `flushProposalDocument` before the transaction, so the stored
 * document holds the pending edits.
 */
export async function createProposalVersion({
  tx,
  collaborationDocId,
  kind,
  createdByProfileId,
  formSchema,
}: {
  tx: TransactionType;
  collaborationDocId: string;
  kind: CollaborationDocumentVersionKind;
  createdByProfileId: string | null;
  formSchema: FormJsonSchema | null;
}): Promise<ProposalVersionData | null> {
  const version = await createDocumentVersion({
    tx,
    documentName: collaborationDocId,
    kind,
    createdByProfileId,
    fragmentNames: formSchema ? getProposalFragmentNames(formSchema) : [],
  });
  if (!version) {
    return null;
  }

  return {
    collaborationDocVersionId: version.id,
    formData: formSchema
      ? assembleProposalDataFromFragments(formSchema, version.fragments)
      : {},
  };
}
