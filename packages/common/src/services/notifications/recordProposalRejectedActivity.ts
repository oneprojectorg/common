import { db } from '@op/db/client';
import { ProposalStatus } from '@op/db/schema';
import { Events } from '@op/events';
import { z } from 'zod';

import { listMemberProfileRecipients } from '../email/recipients';
import { defineVerb } from './verbs/types';
import type { ProposalRejectionSnapshot } from './views';

const EXCERPT_LENGTH = 280;

type ProposalRejectedPayload = z.infer<typeof Events.proposalRejected.schema>;

const proposalRejectedContextSchema = z.object({
  status: z.string().nullable(),
  proposalTitle: z.string(),
  processName: z.string(),
  decisionSlug: z.string().nullable(),
  proposalProfileId: z.string(),
});

type ProposalRejectedContext = z.infer<typeof proposalRejectedContextSchema>;

const getProposalRejectedContext = async ({
  proposalId,
}: ProposalRejectedPayload): Promise<ProposalRejectedContext | null> => {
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
    decisionSlug: proposal.processInstance.profile?.slug ?? null,
    proposalProfileId: proposal.profileId,
  };
};

export const proposalRejectedVerb = defineVerb({
  verb: Events.proposalRejected.name,
  load: getProposalRejectedContext,
  contextSchema: proposalRejectedContextSchema,
  buildActivity: (context, { proposalId, reason, note, sourceProfileId }) => ({
    actorId: sourceProfileId,
    objectType: 'proposalRejection',
    objectId: proposalId,
    targetType: 'proposal',
    targetId: proposalId,
    snapshot: {
      proposalTitle: context.proposalTitle,
      processName: context.processName,
      decisionSlug: context.decisionSlug,
      proposalProfileId: context.proposalProfileId,
      reason,
      noteExcerpt: note ? note.slice(0, EXCERPT_LENGTH) : null,
    } satisfies ProposalRejectionSnapshot,
  }),
  // The toast puts Undo one tap away, so the relay can run after an undo.
  skip: ({ status }) =>
    status === ProposalStatus.REJECTED
      ? null
      : 'Proposal is no longer rejected; no notification',
  resolveRecipients: async ({ proposalProfileId }, { actorAuthUserId }) => {
    const authors = await listMemberProfileRecipients(proposalProfileId);
    return authors
      .filter(({ authUserId }) => authUserId !== actorAuthUserId)
      .map(({ authUserId }) => ({
        authUserId,
        category: 'proposalsAndComments' as const,
        actionRequired: false,
      }));
  },
  messages: {
    gone: 'Proposal is gone; nothing recorded',
    suppressed: 'Proposal is suppressed; no notification',
    noRecipients: 'No recipients',
  },
});
