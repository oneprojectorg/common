import { type TransactionType, and, inArray, isNull } from '@op/db/client';
import { profileInvites } from '@op/db/schema';

import { ConflictError } from '../../utils/error';
import { resolveInviteNotifications } from '../notifications/resolveInviteNotifications';

/**
 * Marks pending invites accepted. The invite row is the lock shared with
 * declineProfileInvite: of a concurrent accept and decline, the second fails.
 */
export const claimPendingInvites = async ({
  tx,
  inviteIds,
  acceptedOn,
}: {
  tx: TransactionType;
  inviteIds: string[];
  acceptedOn: string;
}): Promise<{ resolvedAuthUserIds: string[] }> => {
  const claimed = await tx
    .update(profileInvites)
    .set({ acceptedOn })
    .where(
      and(
        inArray(profileInvites.id, inviteIds),
        isNull(profileInvites.acceptedOn),
      ),
    )
    .returning({ id: profileInvites.id });

  if (claimed.length !== inviteIds.length) {
    throw new ConflictError('This invite is no longer pending');
  }

  const { authUserIds } = await resolveInviteNotifications({
    db: tx,
    inviteIds,
  });
  return { resolvedAuthUserIds: authUserIds };
};
