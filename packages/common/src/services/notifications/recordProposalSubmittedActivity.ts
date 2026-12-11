import { db } from '@op/db/client';
import { ProposalStatus } from '@op/db/schema';
import { Events } from '@op/events';
import { permission } from 'access-zones';
import { z } from 'zod';

import { getProfileIdsWithDecisionPermission } from '../decision/getProfileIdsWithDecisionPermission';
import {
  listIndividualProfileRecipientsByProfileId,
  listMemberProfileRecipients,
} from '../email/recipients';
import { defineVerb } from './verbs/types';
import type { ProposalSubmissionSnapshot } from './views';

type ProposalSubmittedPayload = z.infer<typeof Events.proposalSubmitted.schema>;

const proposalSubmittedContextSchema = z.object({
  status: z.string().nullable(),
  proposalTitle: z.string(),
  processName: z.string(),
  decisionProfileId: z.string().nullable(),
  decisionSlug: z.string().nullable(),
  proposalProfileId: z.string(),
});

type ProposalSubmittedContext = z.infer<typeof proposalSubmittedContextSchema>;

const getProposalSubmittedContext = async ({
  proposalId,
}: ProposalSubmittedPayload): Promise<ProposalSubmittedContext | null> => {
  const proposal = await db.query.proposals.findFirst({
    where: { id: proposalId },
    with: { profile: true, processInstance: { with: { profile: true } } },
  });

  if (!proposal) {
    return null;
  }

  return {
    status: proposal.status,
    proposalTitle: proposal.profile.name,
    processName: proposal.processInstance.name,
    decisionProfileId: proposal.processInstance.profileId,
    decisionSlug: proposal.processInstance.profile?.slug ?? null,
    proposalProfileId: proposal.profileId,
  };
};

const listDecisionAdminAuthUserIds = async (decisionProfileId: string) => {
  const adminProfileIds = await getProfileIdsWithDecisionPermission({
    decisionProfileId,
    permission: permission.ADMIN,
  });
  const byProfileId =
    await listIndividualProfileRecipientsByProfileId(adminProfileIds);
  return adminProfileIds.flatMap((profileId) =>
    (byProfileId.get(profileId) ?? []).map(({ authUserId }) => authUserId),
  );
};

export const proposalSubmittedVerb = defineVerb({
  verb: Events.proposalSubmitted.name,
  load: getProposalSubmittedContext,
  contextSchema: proposalSubmittedContextSchema,
  buildActivity: (context, { proposalId, sourceProfileId }) => ({
    actorId: sourceProfileId,
    objectType: 'proposalSubmission',
    objectId: proposalId,
    targetType: 'proposal',
    targetId: proposalId,
    snapshot: {
      proposalTitle: context.proposalTitle,
      processName: context.processName,
      decisionSlug: context.decisionSlug,
      proposalProfileId: context.proposalProfileId,
    } satisfies ProposalSubmissionSnapshot,
  }),
  // An unsubmit can land before the relay runs.
  skip: ({ status }) =>
    status === ProposalStatus.DRAFT
      ? 'Proposal is back in draft; no notification'
      : null,
  resolveRecipients: async ({ proposalProfileId, decisionProfileId }) => {
    const collaborators = new Set(
      (await listMemberProfileRecipients(proposalProfileId)).map(
        ({ authUserId }) => authUserId,
      ),
    );
    // A collaborator who is also an admin hears it as a collaborator.
    const admins = decisionProfileId
      ? [
          ...new Set(await listDecisionAdminAuthUserIds(decisionProfileId)),
        ].filter((authUserId) => !collaborators.has(authUserId))
      : [];

    return [
      ...[...collaborators].map((authUserId) => ({
        authUserId,
        category: 'proposalsAndComments' as const,
        actionRequired: false,
      })),
      ...admins.map((authUserId) => ({
        authUserId,
        category: 'processUpdates' as const,
        actionRequired: false,
      })),
    ];
  },
  messages: {
    gone: 'Proposal is gone; nothing recorded',
    suppressed: 'Proposal is suppressed; no notification',
    noRecipients: 'No recipients',
  },
});
