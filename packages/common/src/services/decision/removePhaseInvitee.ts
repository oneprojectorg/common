import { and, db, eq } from '@op/db/client';
import { profileUsers } from '@op/db/schema';
import type { User } from '@op/supabase/lib';

import { NotFoundError } from '../../utils';
import { invalidateProfileUserAccessCache } from '../access';
import { assertPhaseInviteeAdmin } from './phaseInvitees';

export const removePhaseInvitee = async ({
  user,
  phaseId,
  profileUserId,
}: {
  user: User;
  phaseId: string;
  profileUserId: string;
}): Promise<{ phaseProfileId: string }> => {
  const { phaseProfileId } = await assertPhaseInviteeAdmin({ user, phaseId });

  // The decision membership and any pending decision invite stay.
  const [removed] = await db
    .delete(profileUsers)
    .where(
      and(
        eq(profileUsers.id, profileUserId),
        eq(profileUsers.profileId, phaseProfileId),
      ),
    )
    .returning({ authUserId: profileUsers.authUserId });
  if (!removed) {
    throw new NotFoundError('Phase invitee', profileUserId);
  }

  await invalidateProfileUserAccessCache({
    authUserId: removed.authUserId,
    profileId: phaseProfileId,
  });

  return { phaseProfileId };
};
