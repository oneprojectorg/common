import { db, eq } from '@op/db/client';
import { EntityType, profileUsers } from '@op/db/schema';
import type { User } from '@op/supabase/lib';

import { NotFoundError, ValidationError } from '../../utils/error';
import { invalidateProfileUserAccessCache } from '../access';
import { assertProfileAdmin } from '../assert';
import { emitDecisionMemberRolesChanged } from '../decision/events/emitDecisionMemberRolesChanged';
import { removeNonMemberFromDecisionPhases } from '../decision/phaseInvitees';

/**
 * Remove a member from a profile. A member removed from a decision also leaves
 * every phase of it.
 */
export const removeProfileUser = async ({
  profileUserId,
  user,
}: {
  profileUserId: string;
  user: User;
}) => {
  // Roles are read before the delete, which cascades them away.
  const targetProfileUser = await db.query.profileUsers.findFirst({
    where: { id: profileUserId },
    with: {
      roles: { columns: { accessRoleId: true } },
      profile: { columns: { type: true } },
    },
  });

  if (!targetProfileUser) {
    throw new NotFoundError('Profile user', profileUserId);
  }

  // Check if user has ADMIN access on the profile
  await assertProfileAdmin({ user, profileId: targetProfileUser.profileId });

  if (targetProfileUser.isOwner) {
    throw new ValidationError('Cannot remove the owner of a profile');
  }

  const isDecision = targetProfileUser.profile.type === EntityType.DECISION;

  const { deletedUser, removedFromProfileIds } = await db.transaction(
    async (tx) => {
      // Delete the profile user (this cascades to profileUserToAccessRoles)
      const [deletedUser] = await tx
        .delete(profileUsers)
        .where(eq(profileUsers.id, profileUserId))
        .returning();

      if (!deletedUser) {
        throw new NotFoundError('Profile user', profileUserId);
      }
      if (!isDecision) {
        return { deletedUser, removedFromProfileIds: [] };
      }

      // profile_users.email is a copy that is never synced.
      const account = await tx.query.users.findFirst({
        where: { authUserId: deletedUser.authUserId },
        columns: { email: true },
      });

      // Phase rows left behind would give the bits back on a later rejoin.
      return {
        deletedUser,
        removedFromProfileIds: await removeNonMemberFromDecisionPhases({
          tx,
          decisionProfileId: deletedUser.profileId,
          authUserId: deletedUser.authUserId,
          email: account?.email ?? deletedUser.email,
        }),
      };
    },
  );

  if (isDecision) {
    emitDecisionMemberRolesChanged({
      decisionProfileId: deletedUser.profileId,
      authUserId: deletedUser.authUserId,
      addedRoleIds: [],
      removedRoleIds: targetProfileUser.roles.map((role) => role.accessRoleId),
    });
  }

  await Promise.all(
    [deletedUser.profileId, ...removedFromProfileIds].map((profileId) =>
      invalidateProfileUserAccessCache({
        authUserId: deletedUser.authUserId,
        profileId,
      }),
    ),
  );

  return { ...deletedUser, removedFromProfileIds };
};
