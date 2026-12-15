import { db, eq } from '@op/db/client';
import { type ProfileInvite, profileInvites } from '@op/db/schema';
import type { User } from '@op/supabase/lib';

import { NotFoundError } from '../../utils/error';
import { assertProfileAdmin } from '../assert';
import { resolveInviteNotifications } from '../notifications/resolveInviteNotifications';

/**
 * Delete a pending profile invite.
 * Only admins of the profile can delete invites.
 */
export const deleteProfileInvite = async ({
  inviteId,
  user,
}: {
  inviteId: string;
  user: User;
}): Promise<ProfileInvite & { resolvedAuthUserIds: string[] }> => {
  // Find the invite
  const invite = await db.query.profileInvites.findFirst({
    where: {
      id: inviteId,
      acceptedOn: { isNull: true },
    },
  });

  if (!invite) {
    throw new NotFoundError('Profile invite', inviteId);
  }

  // Check if user has ADMIN access on the profile
  await assertProfileAdmin({ user, profileId: invite.profileId });

  const deleted = await db.transaction(async (tx) => {
    const [row] = await tx
      .delete(profileInvites)
      .where(eq(profileInvites.id, inviteId))
      .returning();
    if (!row) {
      return null;
    }
    const { authUserIds } = await resolveInviteNotifications({
      db: tx,
      inviteIds: [inviteId],
    });
    return { ...row, resolvedAuthUserIds: authUserIds };
  });

  if (!deleted) {
    throw new NotFoundError('Profile invite', inviteId);
  }

  return deleted;
};
