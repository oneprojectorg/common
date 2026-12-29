import { EntityType } from '@op/db/schema';
import { permission } from 'access-zones';

import { ConflictError } from '../../utils/error';
import { resolveOrCreateDefaultCollection } from './resolveOrCreateDefaultCollection';
import {
  assertCollectionAccess,
  assertResourceWriteAccess,
} from './resourceAuth';

export const resolveTargetCollection = async ({
  authUserId,
  scope,
}: {
  authUserId: string;
  scope: { profileId?: string; collectionId?: string };
}): Promise<{ collectionId: string; profileId: string }> => {
  if (scope.collectionId !== undefined) {
    const { parentProfileId } = await assertCollectionAccess({
      user: { id: authUserId },
      collectionId: scope.collectionId,
      policies: {
        [EntityType.DECISION]: { decisions: permission.ADMIN },
      },
    });
    return { collectionId: scope.collectionId, profileId: parentProfileId };
  }

  if (scope.profileId === undefined) {
    throw new ConflictError(
      'resolveTargetCollection requires profileId or collectionId',
    );
  }

  await assertResourceWriteAccess({
    user: { id: authUserId },
    profileIds: [scope.profileId],
    policies: {
      [EntityType.DECISION]: { decisions: permission.ADMIN },
    },
  });

  const collection = await resolveOrCreateDefaultCollection({
    profileId: scope.profileId,
    createIfMissing: true,
  });
  if (!collection) {
    throw new ConflictError('Failed to resolve collection');
  }
  return { collectionId: collection.id, profileId: scope.profileId };
};
