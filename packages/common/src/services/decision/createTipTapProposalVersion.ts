import {
  type TipTapVersionCreateInput,
  getCachedDocumentFragments,
  getTipTapClient,
} from '@op/collab';

import { assembleProposalDataFromFragments } from './assembleProposalData';
import type { ProposalVersionData } from './createProposalVersion';
import { getProposalFragmentNames } from './getProposalFragmentNames';
import type { FormJsonSchema } from './types';

/**
 * Saves a TipTap Cloud document as a new TipTap version and returns the
 * `proposal_data` keys that point at it. `formData` holds the field values
 * read from TipTap at that version. Null when TipTap lists no version.
 */
export async function createTipTapProposalVersion({
  collaborationDocId,
  input,
  formSchema,
}: {
  collaborationDocId: string;
  input: TipTapVersionCreateInput;
  formSchema: FormJsonSchema | null;
}): Promise<ProposalVersionData | null> {
  const client = getTipTapClient();
  const version = await client.createVersion(collaborationDocId, input);
  if (!version) {
    return null;
  }

  return {
    collaborationDocVersionId: version.version,
    formData: formSchema
      ? assembleProposalDataFromFragments(
          formSchema,
          // Version-pinned, so this read also fills the cache for viewers.
          await getCachedDocumentFragments({
            client,
            docId: collaborationDocId,
            versionId: version.version,
            fragmentNames: getProposalFragmentNames(formSchema),
          }),
        )
      : {},
  };
}
