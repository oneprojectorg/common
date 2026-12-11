import { db } from '@op/db/client';
import { EntityType, profileInvites, profiles, users } from '@op/db/schema';
import { and, eq, isNull, ne, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { z } from 'zod';

import { excludeGlobalUsers } from '../../utils/db';
import { defineVerb } from './verbs/types';
import { PROFILE_INVITED, type ProfileInviteSnapshot } from './views';

type ProfileInvitePayload = { inviteId: string };

const profileInviteContextSchema = z.object({
  inviterProfileId: z.string(),
  inviterName: z.string(),
  profileId: z.string(),
  profileName: z.string(),
  inviteeAuthUserId: z.string(),
});

type ProfileInviteContext = z.infer<typeof profileInviteContextSchema>;

const invitedProfile = alias(profiles, 'invited_profile');
const inviterProfile = alias(profiles, 'inviter_profile');

// Only an open invite for someone with an account gets a row. A phase invite
// waits for the decision; a person with no account sees the invite on Home.
const getProfileInviteContext = async ({
  inviteId,
}: ProfileInvitePayload): Promise<ProfileInviteContext | null> => {
  const [row] = await db
    .select({
      inviterProfileId: inviterProfile.id,
      inviterName: inviterProfile.name,
      profileId: invitedProfile.id,
      profileName: invitedProfile.name,
      inviteeAuthUserId: users.authUserId,
    })
    .from(profileInvites)
    .innerJoin(invitedProfile, eq(invitedProfile.id, profileInvites.profileId))
    .innerJoin(inviterProfile, eq(inviterProfile.id, profileInvites.invitedBy))
    .innerJoin(
      users,
      and(
        eq(sql`lower(${users.email})`, profileInvites.email),
        excludeGlobalUsers(users.authUserId),
      ),
    )
    .where(
      and(
        eq(profileInvites.id, inviteId),
        isNull(profileInvites.acceptedOn),
        ne(profileInvites.profileEntityType, EntityType.PHASE),
      ),
    )
    .limit(1);
  return row ?? null;
};

export const profileInvitedVerb = defineVerb({
  verb: PROFILE_INVITED,
  load: getProfileInviteContext,
  contextSchema: profileInviteContextSchema,
  buildActivity: (context, { inviteId }) => ({
    actorId: context.inviterProfileId,
    objectType: 'profileInvite',
    objectId: inviteId,
    targetType: 'profile',
    targetId: context.profileId,
    snapshot: {
      inviteId,
      inviterName: context.inviterName,
      profileName: context.profileName,
    } satisfies ProfileInviteSnapshot,
  }),
  // Accept, decline and revoke all write the invite row before they resolve.
  getClosedReason: async ({ payload: { inviteId }, db: tx }) => {
    const [invite] = await tx
      .select({ id: profileInvites.id })
      .from(profileInvites)
      .where(
        and(eq(profileInvites.id, inviteId), isNull(profileInvites.acceptedOn)),
      )
      .for('update');
    return invite ? null : 'Invite is no longer pending; no notification';
  },
  resolveRecipients: async ({ inviteeAuthUserId }) => [
    {
      authUserId: inviteeAuthUserId,
      category: 'relationshipRequests',
      actionRequired: true,
    },
  ],
  messages: {
    gone: 'Invite is gone, answered, for a phase, or has no account; nothing recorded',
    suppressed: 'Invite is suppressed; no notification',
    noRecipients: 'No recipients',
  },
});
