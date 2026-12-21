import { getCollabClient, getTipTapClient } from '@op/collab';
import { db, eq } from '@op/db/client';
import { posts } from '@op/db/schema';
import { logger } from '@op/logging';

import { assembleProposalData } from '../decision/assembleProposalData';
import { extractProposalText } from '../decision/extractProposalText';
import { getCollaborationBackend } from '../decision/getCollaborationBackend';
import { getFragmentTextFromTipTapDoc } from '../decision/getFragmentTextFromTipTapDoc';
import { getProposalFragmentNames } from '../decision/getProposalFragmentNames';
import { parseProposalData } from '../decision/proposalDataSchema';
import { resolveProposalFormSchema } from '../decision/resolveProposalFormSchema';
import type { ModerationItemType } from './types';

const recordOf = (value: unknown): Record<string, unknown> => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return {};
  }
  return Object.fromEntries(Object.entries(value));
};

/**
 * The moderatable text of an item: a post's body, or all of a proposal's
 * prose fields. Users carry no moderatable text here.
 *
 * For collab-doc proposals the prose lives in the collaboration document, not
 * in `proposalData` — reading only the stored record would submit an empty
 * string to the provider. So the document's template fragments are read (as
 * trimmed plain text) and merged over the stored record, mirroring how
 * `validateProposalAgainstTemplate` assembles its validation data. A read
 * failure falls back to the stored record rather than blocking moderation.
 */
export const resolveModerationItemText = async (
  itemType: ModerationItemType,
  itemId: string,
): Promise<string> => {
  if (itemType === 'post') {
    const [row] = await db
      .select({ content: posts.content })
      .from(posts)
      .where(eq(posts.id, itemId))
      .limit(1);
    return row?.content ?? '';
  }

  if (itemType === 'proposal') {
    const proposal = await db.query.proposals.findFirst({
      where: { id: itemId },
      with: { processInstance: true },
    });
    if (!proposal) {
      return '';
    }

    const stored = recordOf(proposal.proposalData);
    const parsed = parseProposalData(proposal.proposalData);
    if (!parsed.collaborationDocId) {
      return extractProposalText(stored);
    }

    try {
      const formSchema = await resolveProposalFormSchema(
        recordOf(proposal.processInstance.instanceData),
        proposal.processInstance.processId,
        proposal.formSchemaId,
      );
      // Legacy single-fragment docs (no template) store everything under
      // `default`; template-driven docs have one fragment per field.
      const fragmentNames = formSchema
        ? getProposalFragmentNames(formSchema)
        : ['default'];
      const fragmentTexts = await getFragmentTexts({
        collaborationDocId: parsed.collaborationDocId,
        fragmentNames,
      });
      const assembled = formSchema
        ? assembleProposalData(formSchema, fragmentTexts)
        : fragmentTexts;
      return extractProposalText({ ...stored, ...recordOf(assembled) });
    } catch (error) {
      logger.error('Falling back to stored proposalData for moderation text', {
        error,
      });
      return extractProposalText(stored);
    }
  }

  return '';
};

/** Each fragment as trimmed plain text: TipTap's own text format for a TipTap document. */
async function getFragmentTexts({
  collaborationDocId,
  fragmentNames,
}: {
  collaborationDocId: string;
  fragmentNames: string[];
}): Promise<Record<string, string>> {
  if ((await getCollaborationBackend(collaborationDocId)) === 'tiptap') {
    return getTipTapClient().getDocumentFragments(
      collaborationDocId,
      fragmentNames,
      { format: 'text' },
    );
  }

  const fragmentDocs = await getCollabClient().getDocumentFragments(
    collaborationDocId,
    fragmentNames,
  );
  return Object.fromEntries(
    Object.entries(fragmentDocs).map(([name, doc]) => [
      name,
      getFragmentTextFromTipTapDoc(doc).trim(),
    ]),
  );
}
