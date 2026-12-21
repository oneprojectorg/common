import {
  createEmptyDocumentUpdate,
  getFragmentsJson,
} from '@op/collab/fragments';
import type { TransactionType } from '@op/db/client';
import {
  EntityType,
  collaborationDocuments,
  ProposalStatus,
  Visibility,
  profileUserToAccessRoles,
  profileUsers,
  profiles,
  proposalAttachments,
  proposalCategories,
  proposals,
} from '@op/db/schema';
import { logger } from '@op/logging';
import type { User } from '@op/supabase/lib';

import { CommonError } from '../../utils';
import { generateUniqueProfileSlug } from '../profile/utils';
import { assertDecisionOpenForWrite } from './assertDecisionOpen';
import { processProposalContent } from './proposalContentProcessor';
import type { ProposalDataInput } from './proposalDataSchema';
import { syncProposalProfileLocation } from './syncProposalProfileLocation';

/**
 * Writes a new draft proposal with its profile, owner membership, location,
 * categories and attachments inside the caller's transaction. The caller
 * asserts access, resolves the inputs first, and drops the author's access
 * cache after the commit.
 */
export const insertProposalDraft = async ({
  tx,
  user,
  processInstanceId,
  proposalData,
  attachmentIds,
  proposalTitle,
  categoryLabels,
  categoryTermIds,
  submittedByProfileId,
  adminRoleId,
  defaultHidden,
  formSchemaId,
  documentUpdate,
}: {
  tx: TransactionType;
  user: User;
  processInstanceId: string;
  proposalData: ProposalDataInput;
  attachmentIds?: string[];
  proposalTitle: string;
  categoryLabels: string[];
  categoryTermIds: string[];
  submittedByProfileId: string;
  adminRoleId: string;
  defaultHidden: boolean;
  /** The form of the phase the draft is created in; null for the instance template. */
  formSchemaId: string | null;
  /** The document's first content as a Yjs update. Omit for an empty document. */
  documentUpdate?: Uint8Array | null;
}) => {
  const authUserId = user.id;

  await assertDecisionOpenForWrite({ tx, instanceId: processInstanceId });

  const slug = await generateUniqueProfileSlug({
    name: proposalTitle,
    db: tx,
  });
  const [proposalProfile] = await tx
    .insert(profiles)
    .values({
      type: EntityType.PROPOSAL,
      name: proposalTitle,
      slug,
    })
    .returning();

  if (!proposalProfile) {
    throw new CommonError('Failed to create proposal profile');
  }

  const [newProfileUser] = await tx
    .insert(profileUsers)
    .values({
      profileId: proposalProfile.id,
      authUserId,
      email: user.email!,
      isOwner: true,
    })
    .returning();

  if (!newProfileUser) {
    throw new CommonError('Failed to create proposal profile user');
  }

  await tx.insert(profileUserToAccessRoles).values({
    profileUserId: newProfileUser.id,
    accessRoleId: adminRoleId,
  });

  const proposalId = crypto.randomUUID();
  const collaborationDocId = `proposal-${proposalId}`;

  const [insertedProposal] = await tx
    .insert(proposals)
    .values({
      id: proposalId,
      processInstanceId,
      proposalData: {
        ...proposalData,
        collaborationDocId,
        category: categoryLabels.length > 0 ? categoryLabels : undefined,
      },
      submittedByProfileId,
      profileId: proposalProfile.id,
      status: ProposalStatus.DRAFT,
      formSchemaId,
      ...(defaultHidden ? { visibility: Visibility.HIDDEN } : {}),
    })
    .returning();

  if (!insertedProposal) {
    throw new CommonError('Failed to create proposal');
  }

  // The row makes the document ours (Hocuspocus), not TipTap Cloud's.
  const documentState = documentUpdate ?? createEmptyDocumentUpdate();
  await tx
    .insert(collaborationDocuments)
    .values({
      name: collaborationDocId,
      state: documentState,
      fragmentsJson: getFragmentsJson(documentState),
    })
    .onConflictDoNothing({ target: collaborationDocuments.name });

  // Project the proposal's location onto its profile via the shared
  // locations relation (no bespoke column on the proposal itself).
  await syncProposalProfileLocation(tx, proposalProfile.id, proposalData);

  if (categoryTermIds.length > 0) {
    await tx.insert(proposalCategories).values(
      categoryTermIds.map((taxonomyTermId) => ({
        proposalId: insertedProposal.id,
        taxonomyTermId,
      })),
    );
  }

  if (attachmentIds && attachmentIds.length > 0) {
    const proposalAttachmentValues = attachmentIds.map((attachmentId) => ({
      proposalId: insertedProposal.id,
      attachmentId: attachmentId,
      uploadedBy: submittedByProfileId,
    }));

    await tx.insert(proposalAttachments).values(proposalAttachmentValues);

    // Process proposal content to replace temporary URLs with permanent ones
    try {
      await processProposalContent({
        db: tx,
        proposalId: insertedProposal.id,
      });
    } catch (error) {
      logger.error('Error processing proposal content', { error });
      throw error;
    }
  }

  const proposal = await tx.query.proposals.findFirst({
    where: { id: insertedProposal.id },
    with: { profile: true },
  });

  if (!proposal) {
    throw new CommonError('Failed to create proposal');
  }

  return proposal;
};
