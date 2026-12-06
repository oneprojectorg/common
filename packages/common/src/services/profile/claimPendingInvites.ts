import { type TransactionType, and, inArray, isNull } from '@op/db/client';
import { profileInvites } from '@op/db/schema';

import { ConflictError } from '../../utils/error';

/**
 * Marks pending invites accepted, as the first write of an accept. The invite
 * row is the lock shared with declineProfileInvite, which deletes it first:
 * of a concurrent accept and decline, the second to reach the row fails.
 *
 * @throws ConflictError when any of the invites is no longer pending.
 */
export const claimPendingInvites = async ({
  tx,
  inviteIds,
  acceptedOn,
}: {
  tx: TransactionType;
  inviteIds: string[];
  acceptedOn: string;
}): Promise<void> => {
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
};
