import { and, db, eq, inArray, isNull, sql } from '@op/db/client';
import { profileInvites, profileUsers, users } from '@op/db/schema';
import type { User } from '@op/supabase/lib';

import { NotFoundError } from '../../utils';
import {
  assertPhaseInviteeAdmin,
  emitPhaseInviteesChanged,
  lockPhaseInvitees,
} from './phaseInvitees';

export const removePhaseInvitee = async ({
  user,
  phaseId,
  email,
}: {
  user: User;
  phaseId: string;
  email: string;
}): Promise<{ phaseProfileId: string; processInstanceId: string }> => {
  const { phaseProfileId, decisionProfileId, processInstanceId } =
    await assertPhaseInviteeAdmin({ user, phaseId });
  const normalizedEmail = email.toLowerCase();

  // The decision membership and any pending decision invite stay.
  const { removedMembers, removedInvites } = await db.transaction(
    async (tx) => {
      // An accept that is still running would add the person after this read.
      await lockPhaseInvitees({ tx, phaseProfileId });

      const removedMembers = await tx
        .delete(profileUsers)
        .where(
          and(
            eq(profileUsers.profileId, phaseProfileId),
            inArray(
              profileUsers.authUserId,
              tx
                .select({ authUserId: users.authUserId })
                .from(users)
                .where(eq(sql`lower(${users.email})`, normalizedEmail)),
            ),
          ),
        )
        .returning({ authUserId: profileUsers.authUserId });
      const removedInvites = await tx
        .delete(profileInvites)
        .where(
          and(
            eq(profileInvites.profileId, phaseProfileId),
            eq(profileInvites.email, normalizedEmail),
            isNull(profileInvites.acceptedOn),
          ),
        )
        .returning({ id: profileInvites.id });

      return { removedMembers, removedInvites };
    },
  );
  if (removedMembers.length + removedInvites.length === 0) {
    throw new NotFoundError('Phase invitee');
  }

  await emitPhaseInviteesChanged({
    decisionProfileId,
    phaseProfileId,
    authUserIds: removedMembers.map(({ authUserId }) => authUserId),
  });

  return { phaseProfileId, processInstanceId };
};
