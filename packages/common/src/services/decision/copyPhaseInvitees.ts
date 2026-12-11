import { GLOBAL_USER_IDS } from '@op/core';
import { and, db, eq, inArray, isNull, sql } from '@op/db/client';
import { profileInvites, profileUsers, users } from '@op/db/schema';
import type { User } from '@op/supabase/lib';

import { NotFoundError } from '../../utils';
import { getIndividualProfileId } from '../access';
import { setProfileUserPermissions } from '../access/setProfileUserPermissions';
import { ensureReadOnlyDecisionInvites } from './decisionInvites';
import {
  assertPhaseInviteeAdmin,
  emitPhaseInviteesChanged,
  insertPendingPhaseInvites,
  isPhaseInviteeAccount,
  lockPhaseInvitees,
} from './phaseInvitees';

/**
 * Adds every invitee of another phase of the same decision to this phase,
 * with this phase's permissions.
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
  const {
    phaseProfileId,
    decisionProfileId,
    processInstanceId,
    isDraft,
    permissions,
  } = await assertPhaseInviteeAdmin({ user, phaseId });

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

  const invitedBy = await getIndividualProfileId(user.id);

  const { added, addedPendingCount, sourceEmails } = await db.transaction(
    async (tx) => {
      await lockPhaseInvitees({ tx, phaseProfileId });

      // Read under the lock, so a concurrent add cannot slip in between.
      const [sourceMembers, sourcePending, targetMembers] = await Promise.all([
        tx
          .select({
            authUserId: profileUsers.authUserId,
            // Not null: the WHERE keeps only accounts with an email.
            email: sql<string>`${users.email}`,
            name: users.name,
          })
          .from(profileUsers)
          .innerJoin(users, eq(users.authUserId, profileUsers.authUserId))
          .where(
            and(
              eq(profileUsers.profileId, source.profileId),
              isPhaseInviteeAccount(),
            ),
          ),
        // The emails that wait on the source, with the account of any that
        // has signed up since.
        tx
          .select({
            email: profileInvites.email,
            authUserId: users.authUserId,
            name: users.name,
          })
          .from(profileInvites)
          .leftJoin(users, eq(sql`lower(${users.email})`, profileInvites.email))
          .where(
            and(
              eq(profileInvites.profileId, source.profileId),
              isNull(profileInvites.acceptedOn),
            ),
          ),
        tx.query.profileUsers.findMany({
          where: { profileId: phaseProfileId },
          columns: { authUserId: true },
        }),
      ]);

      // One row a person: the source can hold a place and a membership for
      // someone who signed up in between.
      const seen = new Set(targetMembers.map((row) => row.authUserId));
      const missing = [...sourceMembers, ...sourcePending].flatMap(
        ({ authUserId, email, name }) => {
          if (
            !authUserId ||
            seen.has(authUserId) ||
            GLOBAL_USER_IDS.some((id) => id === authUserId)
          ) {
            return [];
          }
          seen.add(authUserId);
          return [{ authUserId, email, name, profileId: phaseProfileId }];
        },
      );
      const members =
        missing.length > 0
          ? await tx.insert(profileUsers).values(missing).returning({
              id: profileUsers.id,
              authUserId: profileUsers.authUserId,
            })
          : [];
      for (const member of members) {
        await setProfileUserPermissions({
          tx,
          profileUserId: member.id,
          permissions,
        });
      }

      if (missing.length > 0) {
        // The places held on this phase for the people who are now members.
        await tx.delete(profileInvites).where(
          and(
            eq(profileInvites.profileId, phaseProfileId),
            isNull(profileInvites.acceptedOn),
            inArray(
              profileInvites.email,
              missing.map(({ email }) => email.toLowerCase()),
            ),
          ),
        );
      }

      const addedPending = await insertPendingPhaseInvites({
        tx,
        phaseProfileId,
        emails: sourcePending
          .filter(({ authUserId }) => !authUserId)
          .map(({ email }) => email),
        invitedBy,
        permissions,
      });

      return {
        added: members,
        addedPendingCount: addedPending.length,
        sourceEmails: [...sourceMembers, ...sourcePending].map(({ email }) =>
          email.toLowerCase(),
        ),
      };
    },
  );

  await emitPhaseInviteesChanged({
    decisionProfileId,
    phaseProfileId,
    authUserIds: added.map(({ authUserId }) => authUserId),
  });

  // A draft queues the invites until launch. On a live decision
  // `sendPhaseInvites` invites the people. Every source invitee is passed, so
  // a copy that failed here is retried whole.
  const invitedEmails = isDraft
    ? await ensureReadOnlyDecisionInvites({
        user,
        decisionProfileId,
        emails: sourceEmails,
      })
    : [];

  return {
    addedCount: added.length + addedPendingCount,
    invitedCount: invitedEmails.length,
    phaseProfileId,
    decisionProfileId,
    processInstanceId,
  };
};
