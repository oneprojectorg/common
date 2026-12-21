import {
  CollabDocumentNotFoundError,
  type TipTapFragmentResponse,
  getCollabClient,
  getTipTapClient,
} from '@op/collab';

import { assembleProposalDataFromFragments } from './assembleProposalData';
import { fillCategoryFromBoundary } from './boundaryCategory';
import { flushProposalDocument } from './flushProposalDocument';
import { getCollaborationBackend } from './getCollaborationBackend';
import { getProposalFragmentNames } from './getProposalFragmentNames';
import { parseProposalData } from './proposalDataSchema';
import { schemaValidator } from './schemaValidator';
import type { FormJsonSchema } from './types';

/**
 * Validates proposal data against a proposal template schema.
 *
 * For proposals with a collaboration document, reads the field values from
 * it and assembles them before validation: our document after the
 * collaboration server stores its pending edits, a TipTap document live.
 * For legacy proposals without a collab doc, validates the raw proposalData directly.
 *
 * Returns the assembled validation data for collab-doc proposals (the
 * authoritative fragment values at validation time), or `null` for legacy
 * proposals validated from stored proposalData.
 *
 * @throws {ValidationError} when the proposal data does not satisfy the template schema
 * @throws {DocumentEditsNotSavedError} when the collaboration server cannot store pending edits
 * @throws {Error} when TipTap credentials are missing for a TipTap document
 */
export async function validateProposalAgainstTemplate(
  formSchema: FormJsonSchema,
  proposalData: unknown,
  title: string | undefined,
  { profileId }: { profileId: string },
): Promise<Record<string, unknown> | null> {
  const parsed = parseProposalData(proposalData);
  const storedProposalData =
    proposalData && typeof proposalData === 'object'
      ? (proposalData as Record<string, unknown>)
      : {};
  const shouldInjectTitle =
    storedProposalData.title === undefined && title !== undefined;

  if (parsed.collaborationDocId) {
    const fragmentDocs = await getFragmentDocuments({
      collaborationDocId: parsed.collaborationDocId,
      fragmentNames: getProposalFragmentNames(formSchema),
    });
    const validationData = {
      ...assembleProposalDataFromFragments(formSchema, fragmentDocs),
      ...(storedProposalData.category !== undefined
        ? { category: storedProposalData.category }
        : {}),
      ...(storedProposalData.budget !== undefined
        ? { budget: parsed.budget }
        : {}),
      ...(shouldInjectTitle ? { title } : {}),
    };

    // Auto-fill the council-district category from the location's boundary
    // before validating — the server-side replacement for the former
    // client-side auto-select. From here on the district is a normal category.
    const finalData = await fillCategoryFromBoundary(
      formSchema,
      validationData,
      { profileId },
    );

    schemaValidator.assertProposalData(formSchema, finalData);
    return finalData;
  }

  schemaValidator.assertProposalData(formSchema, {
    ...storedProposalData,
    ...(shouldInjectTitle ? { title } : {}),
  });
  return null;
}

/**
 * The fragments are read as text exactly as the client's
 * `getFragmentPlainText` does; AJV's strict `oneOf` match needs
 * whitespace-exact dropdown consts. See ONE-289.
 */
async function getFragmentDocuments({
  collaborationDocId,
  fragmentNames,
}: {
  collaborationDocId: string;
  fragmentNames: string[];
}): Promise<TipTapFragmentResponse> {
  if ((await getCollaborationBackend(collaborationDocId)) === 'tiptap') {
    // A 404 from TipTap means the collab doc hasn't been written yet (e.g.
    // the user opened the editor but never typed). Treat that as "all
    // fragments empty" so the validator surfaces required-field errors
    // instead of leaking an HTTP error.
    return getTipTapClient()
      .getDocumentFragments(collaborationDocId, fragmentNames)
      .catch(() => ({}));
  }

  // Validating without the pending edits would judge a stale document.
  await flushProposalDocument(collaborationDocId);
  // A missing document means it hasn't been written yet. Treat that as "all
  // fragments empty" so the validator surfaces required-field errors instead.
  return getCollabClient()
    .getDocumentFragments(collaborationDocId, fragmentNames)
    .catch((error: unknown): TipTapFragmentResponse => {
      if (error instanceof CollabDocumentNotFoundError) {
        return {};
      }
      throw error;
    });
}
