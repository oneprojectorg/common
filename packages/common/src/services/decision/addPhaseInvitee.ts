import { and, db, eq } from '@op/db/client';
import { profileUsers } from '@op/db/schema';
import type { User } from '@op/supabase/lib';

import {
  ConflictError,
  NoAccountError,
  NotFoundError,
  excludeGlobalUsers,
} from '../../utils';
import { invalidateProfileUserAccessCache } from '../access';
import { setProfileUserPermissions } from '../access/setProfileUserPermissions';
import { ensureReadOnlyDecisionInvites } from './decisionInvites';
import {
  assertPhaseInviteeAdmin,
  lockPhaseInvitees,
  readPhaseInvitees,
} from './phaseInvitees';
import type { PhaseInvitee } from './schemas/phaseInvitees';

/**
 * Invites a person to a phase: makes them a member of the phase's profile with
 * the permissions the phase's kind gives, and invites them to the decision
 * with read-only access unless they are a member or already invited. Adding a
 * person who is already on the phase re-applies the permissions.
 *
 * @throws NoAccountError when no account uses the email.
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
      // Signup stores the email in lower case.
      email: normalizedEmail,
      // A global sentinel user (GLOBAL_USER_PUBLIC) is never an invitee:
      // public access comes only from making the decision public.
      RAW: (table) => excludeGlobalUsers(table.authUserId),
    },
    columns: { authUserId: true, email: true, name: true },
  });
  if (!account) {
    throw new NoAccountError();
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
    const member =
      existing ??
      (
        await tx
          .insert(profileUsers)
          .values({
            authUserId,
            profileId: phaseProfileId,
            email: account.email,
            name: account.name,
          })
          .returning({ id: profileUsers.id })
      )[0];
    if (!member) {
      throw new ConflictError('Failed to add the person to the phase');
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

  // After the phase write, outside its transaction: this sends an event. If
  // it fails, adding the person again retries it.
  await ensureReadOnlyDecisionInvites({
    user,
    decisionProfileId,
    emails: [normalizedEmail],
  });

  const [invitee] = await readPhaseInvitees({
    phaseProfileId,
    decisionProfileId,
    profileUserId,
  });
  // Removed by a concurrent call.
  if (!invitee) {
    throw new NotFoundError('Phase invitee', profileUserId);
  }

  return { invitee, phaseProfileId, decisionProfileId };
};
