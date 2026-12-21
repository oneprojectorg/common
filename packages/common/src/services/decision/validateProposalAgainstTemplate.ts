import {
  CollabDocumentNotFoundError,
  type TipTapFragmentResponse,
  flushDocuments,
  getTipTapClient,
} from '@op/collab';
import { logger } from '@op/logging';

import { CommonError } from '../../utils';
import { assembleProposalData } from './assembleProposalData';
import { fillCategoryFromBoundary } from './boundaryCategory';
import { getFragmentTextFromTipTapDoc } from './getFragmentTextFromTipTapDoc';
import { getProposalFragmentNames } from './getProposalFragmentNames';
import { parseProposalData } from './proposalDataSchema';
import { schemaValidator } from './schemaValidator';
import type { FormJsonSchema } from './types';

/**
 * Validates proposal data against a proposal template schema.
 *
 * For proposals with a collaboration document, first asks the collaboration
 * server to store pending edits, then reads the field values from the stored
 * document and assembles them before validation.
 * For legacy proposals without a collab doc, validates the raw proposalData directly.
 *
 * Returns the assembled validation data for collab-doc proposals (the
 * authoritative fragment values at validation time), or `null` for legacy
 * proposals validated from stored proposalData.
 *
 * @throws {ValidationError} when the proposal data does not satisfy the template schema
 * @throws {DocumentEditsNotSavedError} when the collaboration server cannot store pending edits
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
    const collaborationDocId = parsed.collaborationDocId;
    // Validating without the pending edits would judge a stale document.
    await flushDocuments([collaborationDocId]).catch((error: unknown) => {
      logger.error('Failed to flush the collaboration document', {
        error,
        collaborationDocId,
      });
      throw new DocumentEditsNotSavedError();
    });

    const fragmentNames = getProposalFragmentNames(formSchema);
    // Extract text via `getFragmentTextFromTipTapDoc` so the server reads the
    // fragment exactly as the client's `getFragmentPlainText` does; AJV's
    // strict `oneOf` match needs whitespace-exact dropdown consts. See ONE-289.
    //
    // A missing document means it hasn't been written yet (e.g. the user
    // opened the editor but never typed). Treat that as "all fragments
    // empty" so the validator surfaces required-field errors instead.
    const fragmentDocs = await getTipTapClient()
      .getDocumentFragments(collaborationDocId, fragmentNames)
      .catch((error: unknown): TipTapFragmentResponse => {
        if (error instanceof CollabDocumentNotFoundError) {
          return {};
        }
        throw error;
      });
    const fragmentTexts: Record<string, string> = Object.fromEntries(
      fragmentNames.map((name) => [
        name,
        getFragmentTextFromTipTapDoc(fragmentDocs[name]),
      ]),
    );
    const validationData = {
      ...assembleProposalData(formSchema, fragmentTexts),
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

/** The collaboration server could not store a document's pending edits. */
class DocumentEditsNotSavedError extends CommonError {
  constructor() {
    super('We could not save your latest edits. Please try again.');
  }
}
