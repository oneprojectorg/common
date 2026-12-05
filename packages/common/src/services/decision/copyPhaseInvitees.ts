import { and, db, eq, exists, isNotNull, sql } from '@op/db/client';
import { profileUsers, users } from '@op/db/schema';
import type { User } from '@op/supabase/lib';
import { alias } from 'drizzle-orm/pg-core';

import { NotFoundError, excludeGlobalUsers } from '../../utils';
import { invalidateProfileUserAccessCache } from '../access';
import { setProfileUserPermissions } from '../access/setProfileUserPermissions';
import { ensureReadOnlyDecisionInvites } from './decisionInvites';
import { emitDecisionMemberRolesChanged } from './events/emitDecisionMemberRolesChanged';
import {
  assertPhaseInviteeAdmin,
  lockPhaseInvitees,
  readPhaseInviteePermissions,
} from './phaseInvitees';

/**
 * Adds every invitee of another phase of the same decision to this phase,
 * with this phase's permissions. People already on this phase are skipped.
 * Every source invitee, added now or already on this phase, who is not a
 * member of the decision and holds no pending invite is invited to the
 * decision with read-only access, so a retry sends an invite that failed.
 *
 * `addedCount` counts the people added to this phase, `invitedCount` the
 * decision invites created.
 *
 * @throws NotFoundError when the source is not a phase of the same decision.
 */
export const copyPhaseInvitees = async ({
  user,
  phaseId,
  sourcePhaseId,
}: {
  user: User;
  phaseId: string;
  sourcePhaseId: string;
}): Promise<{
  addedCount: number;
  invitedCount: number;
  phaseProfileId: string;
  decisionProfileId: string;
  processInstanceId: string;
}> => {
  const { phaseProfileId, decisionProfileId, processInstanceId } =
    await assertPhaseInviteeAdmin({ user, phaseId });

  const source = await db.query.processPhases.findFirst({
    where: { id: sourcePhaseId, processInstanceId },
    columns: { profileId: true },
  });
  if (!source) {
    throw new NotFoundError('Phase', sourcePhaseId);
  }
  if (source.profileId === phaseProfileId) {
    return {
      addedCount: 0,
      invitedCount: 0,
      phaseProfileId,
      decisionProfileId,
      processInstanceId,
    };
  }

  const { added, sourceEmails } = await db.transaction(async (tx) => {
    await lockPhaseInvitees({ tx, phaseProfileId });

    const targetMembers = alias(profileUsers, 'target_members');
    // Read under the lock, so a concurrent add cannot slip in between. The
    // join keeps accounts only, and takes the account's email and name.
    const sourceMembers = await tx
      .select({
        authUserId: profileUsers.authUserId,
        email: users.email,
        name: users.name,
        isOnTarget: sql<boolean>`${exists(
          tx
            .select({ id: targetMembers.id })
            .from(targetMembers)
            .where(
              and(
                eq(targetMembers.profileId, phaseProfileId),
                eq(targetMembers.authUserId, profileUsers.authUserId),
              ),
            ),
        )}`,
      })
      .from(profileUsers)
      .innerJoin(users, eq(users.authUserId, profileUsers.authUserId))
      .where(
        and(
          eq(profileUsers.profileId, source.profileId),
          // The invitee list shows no account without an email, and no
          // global sentinel user.
          isNotNull(users.email),
          excludeGlobalUsers(profileUsers.authUserId),
        ),
      );

    const sourceEmails = sourceMembers.flatMap(({ email }) =>
      email ? [email.toLowerCase()] : [],
    );
    const missing = sourceMembers
      .filter((member) => !member.isOnTarget)
      .map(({ authUserId, email, name }) => ({
        authUserId,
        email,
        name,
        profileId: phaseProfileId,
      }));
    if (missing.length === 0) {
      return { added: [], sourceEmails };
    }

    const members = await tx.insert(profileUsers).values(missing).returning({
      id: profileUsers.id,
      authUserId: profileUsers.authUserId,
    });

    const permissions = await readPhaseInviteePermissions({
      tx,
      phaseProfileId,
    });
    for (const member of members) {
      await setProfileUserPermissions({
        tx,
        profileUserId: member.id,
        permissions,
      });
    }

    return { added: members, sourceEmails };
  });

  await Promise.all(
    added.map(({ authUserId }) =>
      invalidateProfileUserAccessCache({
        authUserId,
        profileId: phaseProfileId,
      }),
    ),
  );

  // On the invite list, a member of the decision may now review in this phase.
  for (const { authUserId } of added) {
    emitDecisionMemberRolesChanged({
      decisionProfileId,
      authUserId,
      addedRoleIds: [],
      removedRoleIds: [],
    });
  }

  // After the phase write, outside its transaction: this sends an event. It
  // takes every source invitee, so a copy that failed here is retried whole.
  const invitedEmails = await ensureReadOnlyDecisionInvites({
    user,
    decisionProfileId,
    emails: sourceEmails,
  });

  return {
    addedCount: added.length,
    invitedCount: invitedEmails.length,
    phaseProfileId,
    decisionProfileId,
    processInstanceId,
  };
};
