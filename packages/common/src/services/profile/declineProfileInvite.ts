import { and, db, eq, inArray, isNull, or } from '@op/db/client';
import {
  EntityType,
  processInstances,
  processPhases,
  profileInvites,
  profileUsers,
} from '@op/db/schema';
import type { User } from '@op/supabase/lib';

import {
  CommonError,
  NotFoundError,
  UnauthorizedError,
} from '../../utils/error';
import { invalidateProfileUserAccessCache } from '../access';

/**
 * Decline a profile invite by hard-deleting the invite record.
 * Verifies user email matches invite email (case-insensitive).
 *
 * Declining a decision's invite also takes the person off the decision and
 * off every phase of it, so no phase keeps them as an invitee. An owner's
 * membership stays. Returns the profiles the person was removed from.
 */
export const declineProfileInvite = async ({
  inviteId,
  user,
}: {
  inviteId: string;
  user: User;
}): Promise<{ profileId: string; removedFromProfileIds: string[] }> => {
  // Find the pending invite
  const invite = await db.query.profileInvites.findFirst({
    where: {
      id: inviteId,
      acceptedOn: { isNull: true },
    },
  });

  if (!invite) {
    throw new NotFoundError('Profile invite', inviteId);
  }

  // Verify user email matches invite email (case-insensitive)
  if (invite.email.toLowerCase() !== user.email?.toLowerCase()) {
    throw new UnauthorizedError('This invite is for a different email address');
  }

  const removed = await db.transaction(async (tx) => {
    // Hard-delete the invite
    const [deleted] = await tx
      .delete(profileInvites)
      .where(
        and(eq(profileInvites.id, inviteId), isNull(profileInvites.acceptedOn)),
      )
      .returning({ id: profileInvites.id });

    if (!deleted) {
      throw new CommonError('Failed to decline invite');
    }

    if (invite.profileEntityType !== EntityType.DECISION) {
      return [];
    }

    const phaseProfileIds = tx
      .select({ profileId: processPhases.profileId })
      .from(processPhases)
      .innerJoin(
        processInstances,
        eq(processInstances.id, processPhases.processInstanceId),
      )
      .where(eq(processInstances.profileId, invite.profileId));

    return tx
      .delete(profileUsers)
      .where(
        and(
          eq(profileUsers.authUserId, user.id),
          eq(profileUsers.isOwner, false),
          or(
            eq(profileUsers.profileId, invite.profileId),
            inArray(profileUsers.profileId, phaseProfileIds),
          ),
        ),
      )
      .returning({ profileId: profileUsers.profileId });
  });

  const removedFromProfileIds = removed.map((row) => row.profileId);
  await Promise.all(
    removedFromProfileIds.map((profileId) =>
      invalidateProfileUserAccessCache({ authUserId: user.id, profileId }),
    ),
  );

  return { profileId: invite.profileId, removedFromProfileIds };
};
