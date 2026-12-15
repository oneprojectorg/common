import { db } from '@op/db/client';
import {
  ProfileRelationshipType,
  processInstances,
  profileRelationships,
  profiles,
  proposals,
} from '@op/db/schema';
import { Events } from '@op/events';
import { and, eq } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { z } from 'zod';

import { listProfileRecipients } from '../email/recipients';
import { profileRefSchema } from './postAudience';
import { withoutActor } from './recordPhaseTransitionActivity';
import { defineVerb } from './verbs/types';
import type { ProposalFollowSnapshot } from './views';

type ProposalFollowedPayload = z.infer<typeof Events.proposalFollowed.schema>;

const proposalFollowContextSchema = z.object({
  followId: z.string(),
  follower: profileRefSchema,
  followerName: z.string(),
  submittedBy: profileRefSchema,
  proposalTitle: z.string(),
  decisionSlug: z.string(),
});

type ProposalFollowContext = z.infer<typeof proposalFollowContextSchema>;

const followerProfile = alias(profiles, 'follower_profile');
const proposalProfile = alias(profiles, 'proposal_profile');
const submitterProfile = alias(profiles, 'submitter_profile');
const decisionProfile = alias(profiles, 'decision_profile');

// The follow must still stand: an unfollow before the relay records nothing.
const getProposalFollowContext = async ({
  followerProfileId,
  proposalProfileId,
  proposalId,
  relationshipId,
}: ProposalFollowedPayload): Promise<ProposalFollowContext | null> => {
  const [row] = await db
    .select({
      followId: profileRelationships.id,
      followerId: followerProfile.id,
      followerType: followerProfile.type,
      followerName: followerProfile.name,
      submitterId: submitterProfile.id,
      submitterType: submitterProfile.type,
      proposalTitle: proposalProfile.name,
      decisionSlug: decisionProfile.slug,
    })
    .from(profileRelationships)
    .innerJoin(
      followerProfile,
      eq(followerProfile.id, profileRelationships.sourceProfileId),
    )
    .innerJoin(proposals, eq(proposals.id, proposalId))
    .innerJoin(proposalProfile, eq(proposalProfile.id, proposals.profileId))
    .innerJoin(
      submitterProfile,
      eq(submitterProfile.id, proposals.submittedByProfileId),
    )
    .innerJoin(
      processInstances,
      eq(processInstances.id, proposals.processInstanceId),
    )
    .innerJoin(
      decisionProfile,
      eq(decisionProfile.id, processInstances.profileId),
    )
    .where(
      and(
        relationshipId
          ? eq(profileRelationships.id, relationshipId)
          : undefined,
        eq(profileRelationships.sourceProfileId, followerProfileId),
        eq(profileRelationships.targetProfileId, proposalProfileId),
        eq(
          profileRelationships.relationshipType,
          ProfileRelationshipType.FOLLOWING,
        ),
      ),
    )
    .limit(1);
  if (!row) {
    return null;
  }
  return {
    followId: row.followId,
    follower: { id: row.followerId, type: row.followerType },
    followerName: row.followerName,
    submittedBy: { id: row.submitterId, type: row.submitterType },
    proposalTitle: row.proposalTitle,
    decisionSlug: row.decisionSlug,
  };
};

export const proposalFollowedVerb = defineVerb({
  verb: Events.proposalFollowed.name,
  load: getProposalFollowContext,
  contextSchema: proposalFollowContextSchema,
  buildActivity: (
    context,
    { followerProfileId, proposalProfileId, proposalId },
  ) => ({
    actorId: followerProfileId,
    objectType: 'proposalFollow',
    objectId: context.followId,
    targetType: 'proposal',
    targetId: proposalId,
    snapshot: {
      followerName: context.followerName,
      proposalTitle: context.proposalTitle,
      decisionSlug: context.decisionSlug,
      proposalProfileId,
    } satisfies ProposalFollowSnapshot,
  }),
  // The follower is never told about their own follow.
  resolveRecipients: async ({ follower, submittedBy }) =>
    withoutActor(
      follower,
      await listProfileRecipients(submittedBy),
      'thingsYouFollow',
    ),
  messages: {
    gone: 'Follow or proposal is gone; nothing recorded',
    suppressed: 'Follow is suppressed; no notification',
    noRecipients: 'No recipients',
  },
});
