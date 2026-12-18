import { invalidate } from '@op/cache';
import { and, db, eq, inArray } from '@op/db/client';
import {
  ProfileRelationshipType,
  objectsInStorage,
  processInstances,
  profileRelationships,
  profiles,
  proposals,
} from '@op/db/schema';
import { checkPermission, permission } from 'access-zones';
import { alias } from 'drizzle-orm/pg-core';

import { UnauthorizedError, ValidationError } from '../../utils/error';
import {
  getCurrentProfileId,
  getProfileAccessRolesWithOrgFallback,
} from '../access';
import { pseudonymousProfileId } from '../decision/pseudonymousProfileId';
import { getPseudonymNumbers, pseudonymKey } from '../posts/postPseudonyms';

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

  // Try to create the relationship - unique constraint will prevent duplicates
  await Promise.all([
    db
      .insert(profileRelationships)
      .values({
        sourceProfileId: currentProfileId,
        targetProfileId,
        relationshipType: relationshipType as ProfileRelationshipType,
        pending,
      })
      .onConflictDoNothing(),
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
}): Promise<{ sourceProfileId: string }> => {
  const currentProfileId = await getCurrentProfileId(authUserId);

  if (!currentProfileId) {
    throw new ValidationError('You must be logged in to remove a relationship');
  }

  // Delete the specific relationship
  await Promise.all([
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
      ),
    invalidate({
      type: 'profile',
      params: [targetProfileId],
    }),
  ]);

  return { sourceProfileId: currentProfileId };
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
  const rows = relationships.map((rel) => ({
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

  return applyRelationshipPrivacy({
    rows,
    authUserId,
    listedBySource: Boolean(sourceProfileId),
  });
};

type RelationshipRow = {
  relationshipType: string;
  pending: boolean | null;
  createdAt: string | null;
  targetProfile?: { id: string };
  sourceProfile?: {
    id: string;
    name: string;
    slug: string;
    bio: string | null;
    avatarImage: { id: string; name: string | null } | null;
    type: string;
  };
};

// A relationship on a proposal belongs to that proposal's process: a reader who
// cannot read the process sees none of it, and a participant who is anonymous
// there appears as their participant number to everyone but themselves.
const applyRelationshipPrivacy = async <R extends RelationshipRow>({
  rows,
  authUserId,
  listedBySource,
}: {
  rows: R[];
  authUserId: string | undefined;
  listedBySource: boolean;
}): Promise<R[]> => {
  const targetIds = [
    ...new Set(
      rows.flatMap((row) => (row.targetProfile ? [row.targetProfile.id] : [])),
    ),
  ];
  if (targetIds.length === 0) {
    return rows;
  }

  const proposalScopes = await db
    .select({
      proposalProfileId: proposals.profileId,
      instanceProfileId: processInstances.profileId,
    })
    .from(proposals)
    .innerJoin(
      processInstances,
      eq(processInstances.id, proposals.processInstanceId),
    )
    .where(inArray(proposals.profileId, targetIds));
  const scopeByTarget = new Map<string, string>();
  for (const scope of proposalScopes) {
    if (scope.instanceProfileId) {
      scopeByTarget.set(scope.proposalProfileId, scope.instanceProfileId);
    }
  }
  if (scopeByTarget.size === 0) {
    return rows;
  }

  const user = authUserId ? { id: authUserId } : undefined;
  const scopes = [...new Set(scopeByTarget.values())];
  const readableScopes = new Set(
    (
      await Promise.all(
        scopes.map(async (scope) =>
          checkPermission(
            { decisions: permission.READ },
            await getProfileAccessRolesWithOrgFallback({
              user,
              profileId: scope,
            }),
          )
            ? [scope]
            : [],
        ),
      )
    ).flat(),
  );

  const viewer = authUserId
    ? await db.query.users.findFirst({
        where: { authUserId },
        columns: { profileId: true, currentProfileId: true },
      })
    : undefined;
  const viewerProfileIds = new Set(
    [viewer?.profileId, viewer?.currentProfileId].filter((id): id is string =>
      Boolean(id),
    ),
  );
  const numbers = await getPseudonymNumbers(
    scopes,
    rows.flatMap((row) => (row.sourceProfile ? [row.sourceProfile.id] : [])),
  );

  return rows.flatMap((row) => {
    const scope = row.targetProfile
      ? scopeByTarget.get(row.targetProfile.id)
      : undefined;
    if (!scope) {
      return [row];
    }
    if (!readableScopes.has(scope)) {
      return [];
    }
    const source = row.sourceProfile;
    const participantNumber = source
      ? numbers.get(pseudonymKey(scope, source.id))
      : undefined;
    if (
      !source ||
      participantNumber === undefined ||
      viewerProfileIds.has(source.id)
    ) {
      return [row];
    }
    if (listedBySource) {
      return [];
    }
    return [
      {
        ...row,
        sourceProfile: {
          ...source,
          id: pseudonymousProfileId(scope, participantNumber),
          name: '',
          slug: '',
          bio: null,
          avatarImage: null,
          participantNumber,
        },
      },
    ];
  });
};
