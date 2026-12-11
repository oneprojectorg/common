import { and, db, eq, isNull } from '@op/db/client';
import { EntityType, profileInvites } from '@op/db/schema';
import type { User } from '@op/supabase/lib';

import {
  ConflictError,
  NotFoundError,
  UnauthorizedError,
} from '../../utils/error';
import { invalidateProfileUserAccessCache } from '../access';
import { removeNonMemberFromDecisionPhases } from '../decision/phaseInvitees';
import { resolveInviteNotifications } from '../notifications/resolveInviteNotifications';

/**
 * Decline a profile invite by hard-deleting the invite record.
 * Verifies user email matches invite email (case-insensitive).
 *
 * Declining a decision's invite also takes a person who never joined off every
 * phase of it.
 */
export const declineProfileInvite = async ({
  inviteId,
  user,
}: {
  inviteId: string;
  user: User;
}): Promise<{
  profileId: string;
  removedFromProfileIds: string[];
  resolvedAuthUserIds: string[];
}> => {
  // Find the pending invite
  const invite = await db.query.profileInvites.findFirst({
    where: {
      id: inviteId,
      acceptedOn: { isNull: true },
    },
  });

  // A phase invite is declined with the invite to the decision.
  if (!invite || invite.profileEntityType === EntityType.PHASE) {
    throw new NotFoundError('Profile invite', inviteId);
  }

  // Verify user email matches invite email (case-insensitive)
  if (invite.email.toLowerCase() !== user.email?.toLowerCase()) {
    throw new UnauthorizedError('This invite is for a different email address');
  }

  const declined = await db.transaction(async (tx) => {
    // The invite row is the lock shared with the accept paths.
    const [deleted] = await tx
      .delete(profileInvites)
      .where(
        and(eq(profileInvites.id, inviteId), isNull(profileInvites.acceptedOn)),
      )
      .returning({ id: profileInvites.id });

    if (!deleted) {
      throw new ConflictError('This invite is no longer pending');
    }

    const { authUserIds } = await resolveInviteNotifications({
      db: tx,
      inviteIds: [inviteId],
    });

    // A member can hold a stale pending invite, see acceptProfileInvite.
    const removedFromProfileIds =
      invite.profileEntityType === EntityType.DECISION
        ? await removeNonMemberFromDecisionPhases({
            tx,
            decisionProfileId: invite.profileId,
            authUserId: user.id,
            email: invite.email,
          })
        : [];
    return { removedFromProfileIds, resolvedAuthUserIds: authUserIds };
  });
  const { removedFromProfileIds, resolvedAuthUserIds } = declined;

  await Promise.all(
    removedFromProfileIds.map((profileId) =>
      invalidateProfileUserAccessCache({ authUserId: user.id, profileId }),
    ),
  );

  return {
    profileId: invite.profileId,
    removedFromProfileIds,
    resolvedAuthUserIds,
  };
};
