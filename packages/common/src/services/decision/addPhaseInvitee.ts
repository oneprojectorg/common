import { GLOBAL_USER_IDS } from '@op/core';
import { and, db, eq, isNull, sql } from '@op/db/client';
import { profileInvites, profileUsers } from '@op/db/schema';
import type { User } from '@op/supabase/lib';

import { ConflictError, NotFoundError, ValidationError } from '../../utils';
import { getIndividualProfileId } from '../access';
import { setProfileUserPermissions } from '../access/setProfileUserPermissions';
import { ensureReadOnlyDecisionInvites } from './decisionInvites';
import {
  assertPhaseInviteeAdmin,
  emitPhaseInviteesChanged,
  insertPendingPhaseInvites,
  lockPhaseInvitees,
  readPhaseInvitee,
} from './phaseInvitees';
import type { PhaseInvitee } from './schemas/phaseInvitees';

/**
 * Adds a person to a phase. A draft decision also queues their invite to it;
 * a live one invites them on `sendPhaseInvites`. An email with no account
 * waits on the phase until the person signs up and joins the decision.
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
  processInstanceId: string;
}> => {
  const {
    phaseProfileId,
    decisionProfileId,
    processInstanceId,
    isDraft,
    permissions,
  } = await assertPhaseInviteeAdmin({ user, phaseId });

  const normalizedEmail = email.toLowerCase();
  const invitedBy = await getIndividualProfileId(user.id);

  const account = await db.transaction(async (tx) => {
    await lockPhaseInvitees({ tx, phaseProfileId });

    // Read under the lock: the person may have signed up a moment ago, and an
    // accept takes this lock before it reads the places held for them.
    const account = await tx.query.users.findFirst({
      where: {
        RAW: (table) => eq(sql`lower(${table.email})`, normalizedEmail),
      },
      columns: { authUserId: true, email: true, name: true },
    });
    if (!account) {
      await insertPendingPhaseInvites({
        tx,
        phaseProfileId,
        emails: [normalizedEmail],
        invitedBy,
        permissions,
      });
      return undefined;
    }
    // A global sentinel user is never an invitee.
    if (GLOBAL_USER_IDS.some((id) => id === account.authUserId)) {
      throw new ValidationError('This account cannot be invited');
    }

    // A concurrent add may have inserted the row.
    const existing = await tx.query.profileUsers.findFirst({
      where: { profileId: phaseProfileId, authUserId: account.authUserId },
      columns: { id: true },
    });
    const member =
      existing ??
      (
        await tx
          .insert(profileUsers)
          .values({
            authUserId: account.authUserId,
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
    // The place held for them before they had an account.
    await tx
      .delete(profileInvites)
      .where(
        and(
          eq(profileInvites.profileId, phaseProfileId),
          eq(profileInvites.email, normalizedEmail),
          isNull(profileInvites.acceptedOn),
        ),
      );

    return account;
  });

  if (account) {
    await emitPhaseInviteesChanged({
      decisionProfileId,
      phaseProfileId,
      authUserIds: [account.authUserId],
    });
  }

  // A draft queues the invite until launch. On a live decision
  // `sendPhaseInvites` invites the person. Outside the transaction: adding
  // again retries it.
  if (isDraft) {
    await ensureReadOnlyDecisionInvites({
      user,
      decisionProfileId,
      emails: [normalizedEmail],
    });
  }

  const invitee = await readPhaseInvitee({
    phaseProfileId,
    decisionProfileId,
    email: normalizedEmail,
  });
  // Removed by a concurrent call.
  if (!invitee) {
    throw new NotFoundError('Phase invitee');
  }

  return { invitee, phaseProfileId, decisionProfileId, processInstanceId };
};
