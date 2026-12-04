import { and, db, eq, sql } from '@op/db/client';
import { profileUsers } from '@op/db/schema';
import type { User } from '@op/supabase/lib';
import { permission } from 'access-zones';

import { CommonError, ValidationError } from '../../utils';
import {
  getIndividualProfileId,
  invalidateProfileUserAccessCache,
} from '../access';
import { setProfileUserPermissions } from '../access/setProfileUserPermissions';
import { createProfileInvites } from '../profile/inviteUsersToProfile';
import {
  type PhaseInvitee,
  assertPhaseInviteeAdmin,
  lockPhaseInvitees,
  readPhaseInvitees,
} from './phaseInvitees';

/**
 * Invites a person to a phase: makes them a member of the phase's profile with
 * the permissions the phase's kind gives, and invites them to the decision
 * with read-only access unless they are a member or already invited. Adding a
 * person who is already on the phase re-applies the permissions.
 *
 * @throws ValidationError when no account uses the email.
 */
export const addPhaseInvitee = async ({
  user,
  phaseId,
  email,
}: {
  user: User;
  phaseId: string;
  email: string;
}): Promise<{
  invitee: PhaseInvitee;
  phaseProfileId: string;
  decisionProfileId: string;
}> => {
  const { phaseProfileId, decisionProfileId, permissions } =
    await assertPhaseInviteeAdmin({ user, phaseId });

  const normalizedEmail = email.toLowerCase();
  const account = await db.query.users.findFirst({
    where: {
      RAW: (table) => sql`lower(${table.email}) = ${normalizedEmail}`,
    },
    columns: { authUserId: true, email: true, name: true },
  });
  if (!account) {
    throw new ValidationError('No account uses this email', {
      email: 'Invite a person who already has an account',
    });
  }
  const { authUserId } = account;

  const profileUserId = await db.transaction(async (tx) => {
    await lockPhaseInvitees({ tx, phaseProfileId });

    // Read under the lock: a concurrent add may have inserted the row.
    const [existing] = await tx
      .select({ id: profileUsers.id })
      .from(profileUsers)
      .where(
        and(
          eq(profileUsers.profileId, phaseProfileId),
          eq(profileUsers.authUserId, authUserId),
        ),
      )
      .limit(1);
    const [member] = existing
      ? [existing]
      : await tx
          .insert(profileUsers)
          .values({
            authUserId,
            profileId: phaseProfileId,
            email: account.email,
            name: account.name,
          })
          .returning({ id: profileUsers.id });
    if (!member) {
      throw new CommonError('Failed to add the person to the phase');
    }

    await setProfileUserPermissions({
      tx,
      profileUserId: member.id,
      permissions,
    });

    return member.id;
  });

  await invalidateProfileUserAccessCache({
    authUserId,
    profileId: phaseProfileId,
  });

  // After the phase write, outside its transaction: this sends an event. It
  // skips a person who is a decision member or holds a pending invite, and a
  // draft queues the invite until publish. If it fails, adding the person
  // again retries it.
  await createProfileInvites({
    invitations: [
      {
        email: normalizedEmail,
        permissions: { profile: permission.READ, decisions: permission.READ },
      },
    ],
    profileId: decisionProfileId,
    requesterProfileId: await getIndividualProfileId(user.id),
    user,
  });

  const [invitee] = await readPhaseInvitees({
    phaseProfileId,
    decisionProfileId,
    profileUserId,
  });
  if (!invitee) {
    throw new CommonError('Failed to add the person to the phase');
  }

  return { invitee, phaseProfileId, decisionProfileId };
};
