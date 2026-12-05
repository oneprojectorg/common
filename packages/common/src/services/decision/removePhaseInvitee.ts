import { and, db, eq } from '@op/db/client';
import { profileUsers } from '@op/db/schema';
import type { User } from '@op/supabase/lib';

import { NotFoundError } from '../../utils';
import { invalidateProfileUserAccessCache } from '../access';
import { emitDecisionMemberRolesChanged } from './events/emitDecisionMemberRolesChanged';
import { assertPhaseInviteeAdmin } from './phaseInvitees';

/**
 * Takes a person off a phase.
 *
 * @throws NotFoundError when the profile user is not a member of the phase.
 */
export const removePhaseInvitee = async ({
  user,
  phaseId,
  profileUserId,
}: {
  user: User;
  phaseId: string;
  profileUserId: string;
}): Promise<{ phaseProfileId: string; processInstanceId: string }> => {
  const { phaseProfileId, decisionProfileId, processInstanceId } =
    await assertPhaseInviteeAdmin({ user, phaseId });

  // The decision membership and any pending decision invite stay as they are.
  // The member's direct permission rows go with the row (ON DELETE CASCADE).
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

  // Off the invite list, the person may no longer review in this phase.
  emitDecisionMemberRolesChanged({
    decisionProfileId,
    authUserId: removed.authUserId,
    addedRoleIds: [],
    removedRoleIds: [],
  });

  return { phaseProfileId, processInstanceId };
};
