import { generateCollabToken } from '@op/collab/server';
import { generateHocuspocusToken } from '@op/collab/server/hocuspocus';
import { db } from '@op/db/client';
import type { User } from '@op/supabase/lib';

import { NotFoundError, ValidationError } from '../../utils';
import {
  type CollaborationBackend,
  getCollaborationBackend,
} from './getCollaborationBackend';
import { getPhases } from './instancePhases';
import { parseProposalData } from './proposalDataSchema';
import { assertProposalUpdateAccess } from './updateProposal';

/**
 * Mint a token for one proposal's document, under the `updateProposal` gate:
 * a Hocuspocus token for our document, a Tiptap Cloud token for one without a
 * `collaboration_documents` row.
 */
export const getCollabToken = async ({
  proposalProfileId,
  user,
}: {
  proposalProfileId: string;
  user: User;
}): Promise<{ token: string; backend: CollaborationBackend }> => {
  const proposal = await db.query.proposals.findFirst({
    where: { profileId: proposalProfileId },
    columns: {
      id: true,
      profileId: true,
      status: true,
      proposalData: true,
    },
    with: {
      processInstance: {
        columns: {
          id: true,
          profileId: true,
          currentStateId: true,
          instanceData: true,
        },
      },
    },
  });

  if (!proposal) {
    throw new NotFoundError('Proposal', proposalProfileId);
  }

  const { processInstance } = proposal;

  await assertProposalUpdateAccess({
    user,
    data: {},
    proposal,
    processInstance,
    instancePhases: await getPhases({ instance: processInstance }),
  });

  const { collaborationDocId } = parseProposalData(proposal.proposalData);

  if (!collaborationDocId) {
    throw new ValidationError(
      'Proposal does not have a collaboration document',
    );
  }

  const backend = await getCollaborationBackend(collaborationDocId);
  const tokenInput = { userId: user.id, documentName: collaborationDocId };

  return {
    token:
      backend === 'hocuspocus'
        ? generateHocuspocusToken(tokenInput)
        : generateCollabToken(tokenInput),
    backend,
  };
};
