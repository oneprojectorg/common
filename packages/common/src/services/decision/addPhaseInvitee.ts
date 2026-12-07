import { db } from '@op/db/client';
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

/** Adds a person to a phase and makes sure they are invited to the decision. */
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
      // A global sentinel user is never an invitee.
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
    const existing = await tx.query.profileUsers.findFirst({
      where: { profileId: phaseProfileId, authUserId },
      columns: { id: true },
    });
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

  // Outside the transaction: this sends an event. Adding again retries it.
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
