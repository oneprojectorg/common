import { invalidate } from '@op/cache';
import { and, db, eq, inArray } from '@op/db/client';
import {
  EntityType,
  ProfileRelationshipType,
  objectsInStorage,
  profileRelationships,
  profiles,
  proposals,
} from '@op/db/schema';
import { Events } from '@op/events';
import { alias } from 'drizzle-orm/pg-core';

import { UnauthorizedError, ValidationError } from '../../utils/error';
import { getCurrentProfileId } from '../access';
import { writeOutboxEvent } from '../notifications/writeOutboxEvent';

const followableProfileTypes: ReadonlySet<string> = new Set([
  EntityType.INDIVIDUAL,
  EntityType.USER,
  EntityType.ORG,
]);

export const addRelationship = async ({
  targetProfileId,
  relationshipType,
  authUserId,
  pending = false,
}: {
  targetProfileId: string;
  relationshipType: string;
  authUserId: string;
  pending?: boolean;
}): Promise<{ sourceProfileId: string }> => {
  const currentProfileId = await getCurrentProfileId(authUserId);

  // Prevent self-relationships
  if (currentProfileId === targetProfileId) {
    throw new ValidationError('You cannot create a relationship with yourself');
  }

  // The unique constraint drops a repeat, so only a new follow has an event.
  await Promise.all([
    db.transaction(async (tx) => {
      const [inserted] = await tx
        .insert(profileRelationships)
        .values({
          sourceProfileId: currentProfileId,
          targetProfileId,
          relationshipType: relationshipType as ProfileRelationshipType,
          pending,
        })
        .onConflictDoNothing()
        .returning({ id: profileRelationships.id });
      if (!inserted || relationshipType !== ProfileRelationshipType.FOLLOWING) {
        return;
      }
      const [target] = await tx
        .select({ type: profiles.type, proposalId: proposals.id })
        .from(profiles)
        .leftJoin(proposals, eq(proposals.profileId, profiles.id))
        .where(eq(profiles.id, targetProfileId))
        .limit(1);
      if (target?.proposalId) {
        await writeOutboxEvent({
          eventName: Events.proposalFollowed.name,
          payload: {
            followerProfileId: currentProfileId,
            proposalProfileId: targetProfileId,
            proposalId: target.proposalId,
            relationshipId: inserted.id,
          },
          db: tx,
        });
        return;
      }
      if (target && followableProfileTypes.has(target.type)) {
        await writeOutboxEvent({
          eventName: Events.profileFollowed.name,
          payload: {
            followerProfileId: currentProfileId,
            followedProfileId: targetProfileId,
            relationshipId: inserted.id,
          },
          db: tx,
        });
      }
    }),
    invalidate({
      type: 'profile',
      params: [targetProfileId],
    }),
  ]);

  return { sourceProfileId: currentProfileId };
};

export const removeRelationship = async ({
  targetProfileId,
  relationshipType,
  authUserId,
}: {
  targetProfileId: string;
  relationshipType: string;
  authUserId: string;
}): Promise<{ sourceProfileId: string; removedIds: string[] }> => {
  const currentProfileId = await getCurrentProfileId(authUserId);

  if (!currentProfileId) {
    throw new ValidationError('You must be logged in to remove a relationship');
  }

  // Delete the specific relationship
  const [removed] = await Promise.all([
    db
      .delete(profileRelationships)
      .where(
        and(
          eq(profileRelationships.sourceProfileId, currentProfileId),
          eq(profileRelationships.targetProfileId, targetProfileId),
          eq(
            profileRelationships.relationshipType,
            relationshipType as ProfileRelationshipType,
          ),
        ),
      )
      .returning({ id: profileRelationships.id }),
    invalidate({
      type: 'profile',
      params: [targetProfileId],
    }),
  ]);

  return {
    sourceProfileId: currentProfileId,
    removedIds: removed.map((row) => row.id),
  };
};

export const getRelationships = async ({
  targetProfileId,
  sourceProfileId,
  relationshipTypes,
  profileType,
  authUserId,
}: {
  targetProfileId?: string;
  sourceProfileId?: string;
  relationshipTypes?: string[];
  profileType?: string;
  authUserId?: string;
}): Promise<
  Array<{
    relationshipType: string;
    pending: boolean | null;
    createdAt: string | null;
    targetProfile?: {
      id: string;
      name: string;
      slug: string;
      bio: string | null;
      avatarImage: { id: string; name: string | null } | null;
      type: string;
    };
    sourceProfile?: {
      id: string;
      name: string;
      slug: string;
      bio: string | null;
      avatarImage: { id: string; name: string | null } | null;
      type: string;
    };
  }>
> => {
  // Use aliases to distinguish between source and target profiles
  const sourceProfiles = alias(profiles, 'sourceProfiles');
  const targetProfiles = alias(profiles, 'targetProfiles');
  const sourceAvatarStorage = alias(objectsInStorage, 'sourceAvatarStorage');
  const targetAvatarStorage = alias(objectsInStorage, 'targetAvatarStorage');

  // Define the base query structure
  const baseQuery = db
    .select({
      id: profileRelationships.id,
      relationshipType: profileRelationships.relationshipType,
      pending: profileRelationships.pending,
      createdAt: profileRelationships.createdAt,
      sourceProfileId: profileRelationships.sourceProfileId,
      targetProfileId: profileRelationships.targetProfileId,
      // Source profile fields
      sourceProfileId2: sourceProfiles.id,
      sourceProfileName: sourceProfiles.name,
      sourceProfileSlug: sourceProfiles.slug,
      sourceProfileBio: sourceProfiles.bio,
      sourceProfileType: sourceProfiles.type,
      sourceAvatarId: sourceAvatarStorage.id,
      sourceAvatarName: sourceAvatarStorage.name,
      // Target profile fields
      targetProfileId2: targetProfiles.id,
      targetProfileName: targetProfiles.name,
      targetProfileSlug: targetProfiles.slug,
      targetProfileBio: targetProfiles.bio,
      targetProfileType: targetProfiles.type,
      targetAvatarId: targetAvatarStorage.id,
      targetAvatarName: targetAvatarStorage.name,
    })
    .from(profileRelationships)
    .leftJoin(
      sourceProfiles,
      eq(profileRelationships.sourceProfileId, sourceProfiles.id),
    )
    .leftJoin(
      targetProfiles,
      eq(profileRelationships.targetProfileId, targetProfiles.id),
    )
    .leftJoin(
      sourceAvatarStorage,
      eq(sourceProfiles.avatarImageId, sourceAvatarStorage.id),
    )
    .leftJoin(
      targetAvatarStorage,
      eq(targetProfiles.avatarImageId, targetAvatarStorage.id),
    );

  // Declaratively define all possible conditions
  const conditions = [];

  // Only filter by sourceProfileId if explicitly provided
  if (sourceProfileId) {
    conditions.push(eq(profileRelationships.sourceProfileId, sourceProfileId));
  } else if (!targetProfileId) {
    if (!authUserId) {
      throw new UnauthorizedError(
        'You must be logged in to view your relationships',
      );
    }
    const currentProfileId = await getCurrentProfileId(authUserId);
    conditions.push(eq(profileRelationships.sourceProfileId, currentProfileId));
  }

  if (targetProfileId) {
    conditions.push(eq(profileRelationships.targetProfileId, targetProfileId));
  }

  if (relationshipTypes && relationshipTypes.length > 0) {
    conditions.push(
      inArray(
        profileRelationships.relationshipType,
        relationshipTypes as ProfileRelationshipType[],
      ),
    );
  }

  if (profileType) {
    conditions.push(eq(targetProfiles.type, profileType));
  }

  // Execute the query with all applicable conditions
  const relationships = await baseQuery.where(
    conditions.length > 0 ? and(...conditions) : undefined,
  );

  // Transform the results to match the expected return type
  return relationships.map((rel) => ({
    relationshipType: rel.relationshipType as string,
    pending: rel.pending as boolean | null,
    createdAt: rel.createdAt as string | null,
    sourceProfile: rel.sourceProfileId2
      ? {
          id: rel.sourceProfileId2 as string,
          name: rel.sourceProfileName as string,
          slug: rel.sourceProfileSlug as string,
          bio: rel.sourceProfileBio as string | null,
          avatarImage: rel.sourceAvatarId
            ? {
                id: rel.sourceAvatarId as string,
                name: rel.sourceAvatarName as string | null,
              }
            : null,
          type: rel.sourceProfileType as string,
        }
      : undefined,
    targetProfile: rel.targetProfileId2
      ? {
          id: rel.targetProfileId2 as string,
          name: rel.targetProfileName as string,
          slug: rel.targetProfileSlug as string,
          bio: rel.targetProfileBio as string | null,
          avatarImage: rel.targetAvatarId
            ? {
                id: rel.targetAvatarId as string,
                name: rel.targetAvatarName as string | null,
              }
            : null,
          type: rel.targetProfileType as string,
        }
      : undefined,
  }));
};
