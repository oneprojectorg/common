import { db } from '@op/db/client';
import { processInstances, profileInvites, profiles } from '@op/db/schema';
import { Events } from '@op/events';
import { and, eq, isNotNull } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { z } from 'zod';

import { listProfileRecipients } from '../email/recipients';
import { profileRefSchema } from './postAudience';
import { withoutActor } from './recordPhaseTransitionActivity';
import { defineVerb } from './verbs/types';
import type { DecisionJoinSnapshot } from './views';

type DecisionJoinedPayload = z.infer<typeof Events.decisionJoined.schema>;

const decisionJoinContextSchema = z.object({
  joiner: profileRefSchema,
  joinerName: z.string(),
  inviter: profileRefSchema,
  processName: z.string(),
  decisionSlug: z.string(),
});

type DecisionJoinContext = z.infer<typeof decisionJoinContextSchema>;

const joinerProfile = alias(profiles, 'joiner_profile');
const inviterProfile = alias(profiles, 'inviter_profile');
const decisionProfile = alias(profiles, 'decision_profile');

const getDecisionJoinContext = async ({
  decisionProfileId,
  joinedProfileId,
  inviteId,
}: DecisionJoinedPayload): Promise<DecisionJoinContext | null> => {
  const [row] = await db
    .select({
      joinerId: joinerProfile.id,
      joinerType: joinerProfile.type,
      joinerName: joinerProfile.name,
      inviterId: inviterProfile.id,
      inviterType: inviterProfile.type,
      processName: processInstances.name,
      decisionSlug: decisionProfile.slug,
    })
    .from(profileInvites)
    .innerJoin(inviterProfile, eq(inviterProfile.id, profileInvites.invitedBy))
    .innerJoin(joinerProfile, eq(joinerProfile.id, joinedProfileId))
    .innerJoin(
      decisionProfile,
      eq(decisionProfile.id, profileInvites.profileId),
    )
    .innerJoin(
      processInstances,
      eq(processInstances.profileId, decisionProfile.id),
    )
    .where(
      and(
        eq(profileInvites.id, inviteId),
        eq(profileInvites.profileId, decisionProfileId),
        isNotNull(profileInvites.acceptedOn),
      ),
    )
    .limit(1);
  if (!row) {
    return null;
  }
  return {
    joiner: { id: row.joinerId, type: row.joinerType },
    joinerName: row.joinerName,
    inviter: { id: row.inviterId, type: row.inviterType },
    processName: row.processName,
    decisionSlug: row.decisionSlug,
  };
};

export const decisionJoinedVerb = defineVerb({
  verb: Events.decisionJoined.name,
  load: getDecisionJoinContext,
  contextSchema: decisionJoinContextSchema,
  buildActivity: (
    context,
    { decisionProfileId, joinedProfileId, inviteId },
  ) => ({
    actorId: joinedProfileId,
    objectType: 'decisionJoin',
    objectId: inviteId,
    targetType: 'decision',
    targetId: decisionProfileId,
    snapshot: {
      joinerName: context.joinerName,
      processName: context.processName,
      decisionSlug: context.decisionSlug,
    } satisfies DecisionJoinSnapshot,
  }),
  // An inviter that is an org tells its admins, less the joiner.
  resolveRecipients: async ({ joiner, inviter }) =>
    withoutActor(
      joiner,
      await listProfileRecipients(inviter),
      'relationshipRequests',
    ),
  messages: {
    gone: 'Invite is not accepted or the decision is gone; nothing recorded',
    suppressed: 'Join is suppressed; no notification',
    noRecipients: 'No recipients',
  },
});
