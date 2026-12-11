import { db } from '@op/db/client';
import { ProposalRelationshipType } from '@op/db/schema';
import { Events } from '@op/events';
import { z } from 'zod';

import { listMemberProfileRecipients } from '../email/recipients';
import { defineVerb } from './verbs/types';
import type { ProposalMergeSnapshot } from './views';

export interface ProposalMergedPayload {
  relationshipId: string;
  actorAuthUserId: string;
  sourceProfileId: string;
  audience: ProposalMergeSnapshot['audience'];
}

const proposalMergedContextSchema = z.object({
  sourceProposalProfileId: z.string(),
  targetProposalId: z.string(),
  targetProposalProfileId: z.string(),
  sourceTitle: z.string(),
  targetTitle: z.string(),
  processName: z.string(),
  decisionSlug: z.string().nullable(),
});

type ProposalMergedContext = z.infer<typeof proposalMergedContextSchema>;

const getProposalMergedContext = async ({
  relationshipId,
}: ProposalMergedPayload): Promise<ProposalMergedContext | null> => {
  const relationship = await db.query.proposalRelationships.findFirst({
    where: {
      id: relationshipId,
      relationshipType: ProposalRelationshipType.MERGED,
      deletedAt: { isNull: true },
    },
    with: {
      sourceProposal: {
        with: { profile: true, processInstance: { with: { profile: true } } },
      },
      targetProposal: { with: { profile: true } },
    },
  });

  if (!relationship) {
    return null;
  }

  const { sourceProposal, targetProposal } = relationship;

  return {
    sourceProposalProfileId: sourceProposal.profileId,
    targetProposalId: targetProposal.id,
    targetProposalProfileId: targetProposal.profileId,
    sourceTitle: sourceProposal.profile.name,
    targetTitle: targetProposal.profile.name,
    processName: sourceProposal.processInstance.name,
    decisionSlug: sourceProposal.processInstance.profile?.slug ?? null,
  };
};

const listMemberAuthUserIds = async (profileId: string) =>
  (await listMemberProfileRecipients(profileId)).map(
    ({ authUserId }) => authUserId,
  );

export const proposalMergedVerb = defineVerb({
  verb: Events.proposalMerged.name,
  load: getProposalMergedContext,
  contextSchema: proposalMergedContextSchema,
  buildActivity: (context, { relationshipId, sourceProfileId, audience }) => ({
    actorId: sourceProfileId,
    objectType: 'proposalMerge',
    objectId: relationshipId,
    targetType: 'proposal',
    targetId: context.targetProposalId,
    snapshot: {
      audience,
      sourceTitle: context.sourceTitle,
      targetTitle: context.targetTitle,
      processName: context.processName,
      decisionSlug: context.decisionSlug,
      targetProposalProfileId: context.targetProposalProfileId,
    } satisfies ProposalMergeSnapshot,
  }),
  resolveRecipients: async (context, { actorAuthUserId, audience }) => {
    const sourceAuthors = new Set(
      await listMemberAuthUserIds(context.sourceProposalProfileId),
    );
    sourceAuthors.delete(actorAuthUserId);

    // Someone on both proposals hears only the source version.
    const authUserIds =
      audience === 'source'
        ? [...sourceAuthors]
        : (await listMemberAuthUserIds(context.targetProposalProfileId)).filter(
            (authUserId) =>
              authUserId !== actorAuthUserId && !sourceAuthors.has(authUserId),
          );

    return authUserIds.map((authUserId) => ({
      authUserId,
      category: 'proposalsAndComments' as const,
      actionRequired: false,
    }));
  },
  messages: {
    gone: 'Merge is gone; nothing recorded',
    suppressed: 'Merge is suppressed; no notification',
    noRecipients: 'No recipients',
  },
});
