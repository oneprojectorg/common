import { and, db, eq, inArray, isNull, sql } from '@op/db/client';
import { profileInvites, profileUsers, users } from '@op/db/schema';
import type { User } from '@op/supabase/lib';

import { NotFoundError } from '../../utils';
import { invalidateProfileUserAccessCache } from '../access';
import { assertPhaseInviteeAdmin } from './phaseInvitees';

export const removePhaseInvitee = async ({
  user,
  phaseId,
  email,
}: {
  user: User;
  phaseId: string;
  email: string;
}): Promise<{ phaseProfileId: string }> => {
  const { phaseProfileId } = await assertPhaseInviteeAdmin({ user, phaseId });
  const normalizedEmail = email.toLowerCase();

  // The decision membership and any pending decision invite stay.
  const { removedMembers, removedInvites } = await db.transaction(
    async (tx) => ({
      removedMembers: await tx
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
        .returning({ authUserId: profileUsers.authUserId }),
      removedInvites: await tx
        .delete(profileInvites)
        .where(
          and(
            eq(profileInvites.profileId, phaseProfileId),
            eq(profileInvites.email, normalizedEmail),
            isNull(profileInvites.acceptedOn),
          ),
        )
        .returning({ id: profileInvites.id }),
    }),
  );
  if (removedMembers.length + removedInvites.length === 0) {
    throw new NotFoundError('Phase invitee', normalizedEmail);
  }

  await Promise.all(
    removedMembers.map(({ authUserId }) =>
      invalidateProfileUserAccessCache({
        authUserId,
        profileId: phaseProfileId,
      }),
    ),
  );

  return { phaseProfileId };
};
