import { db } from '@op/db/client';
import {
  EntityType,
  ProfileRelationshipType,
  profileRelationships,
  profiles,
} from '@op/db/schema';
import { Events } from '@op/events';
import { and, eq } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { z } from 'zod';

import { listProfileRecipients } from '../email/recipients';
import { profileRefSchema } from './postAudience';
import { withoutActor } from './recordPhaseTransitionActivity';
import { defineVerb } from './verbs/types';
import type { ProfileFollowSnapshot } from './views';

type ProfileFollowedPayload = z.infer<typeof Events.profileFollowed.schema>;

const profileFollowContextSchema = z.object({
  followId: z.string(),
  follower: profileRefSchema,
  followerName: z.string(),
  followerSlug: z.string(),
  followed: profileRefSchema,
  followedOrgName: z.string().nullable(),
});

type ProfileFollowContext = z.infer<typeof profileFollowContextSchema>;

const followerProfile = alias(profiles, 'follower_profile');
const followedProfile = alias(profiles, 'followed_profile');

// The follow must still stand: an unfollow before the relay records nothing.
const getProfileFollowContext = async ({
  followerProfileId,
  followedProfileId,
  relationshipId,
}: ProfileFollowedPayload): Promise<ProfileFollowContext | null> => {
  const [row] = await db
    .select({
      followId: profileRelationships.id,
      followerId: followerProfile.id,
      followerType: followerProfile.type,
      followerName: followerProfile.name,
      followerSlug: followerProfile.slug,
      followedId: followedProfile.id,
      followedType: followedProfile.type,
      followedName: followedProfile.name,
    })
    .from(profileRelationships)
    .innerJoin(
      followerProfile,
      eq(followerProfile.id, profileRelationships.sourceProfileId),
    )
    .innerJoin(
      followedProfile,
      eq(followedProfile.id, profileRelationships.targetProfileId),
    )
    .where(
      and(
        relationshipId
          ? eq(profileRelationships.id, relationshipId)
          : undefined,
        eq(profileRelationships.sourceProfileId, followerProfileId),
        eq(profileRelationships.targetProfileId, followedProfileId),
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
    followerSlug: row.followerSlug,
    followed: { id: row.followedId, type: row.followedType },
    followedOrgName:
      row.followedType === EntityType.ORG ? row.followedName : null,
  };
};

export const profileFollowedVerb = defineVerb({
  verb: Events.profileFollowed.name,
  load: getProfileFollowContext,
  contextSchema: profileFollowContextSchema,
  buildActivity: (context, { followerProfileId, followedProfileId }) => ({
    actorId: followerProfileId,
    objectType: 'profileFollow',
    objectId: context.followId,
    targetType: 'profile',
    targetId: followedProfileId,
    snapshot: {
      followerName: context.followerName,
      followerSlug: context.followerSlug,
      followedOrgName: context.followedOrgName,
    } satisfies ProfileFollowSnapshot,
  }),
  // An org admin who follows their own org is not told about it.
  resolveRecipients: async ({ follower, followed }) =>
    withoutActor(
      follower,
      await listProfileRecipients(followed),
      'thingsYouFollow',
    ),
  messages: {
    gone: 'Follow or profile is gone; nothing recorded',
    suppressed: 'Follow is suppressed; no notification',
    noRecipients: 'No recipients',
  },
});
