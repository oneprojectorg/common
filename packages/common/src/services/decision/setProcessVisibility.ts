import { type DbClient, and, db as defaultDb, eq, sql } from '@op/db/client';
import { processInstances, profileUsers } from '@op/db/schema';
import type { User } from '@op/supabase/lib';
import { permission } from 'access-zones';

import { NotFoundError, ValidationError } from '../../utils';
import { assertInstanceProfileAccess } from '../access';
import { invalidateProfileUserCacheForProfile } from '../access/permissions';
import { invalidateDecisionInstance } from './decisionCache';

export interface SetProcessVisibilityInput {
  processInstanceId: string;
  isAnonymous: boolean;
}

export interface ProcessVisibility {
  isAnonymous: boolean;
  /** The per-process pseudonym while anonymous, the account name otherwise. */
  name: string | null;
}

/**
 * Writes the caller's per-process visibility choice: the membership row on the
 * process instance's own profile. "Stay anonymous" mints a "Participant N"
 * pseudonym above the numbers in use on the profile and hides the row's email;
 * "Show my name" restores the account's name and email snapshot. A member with
 * no row is named by default, so choosing "Show my name" without a row writes
 * nothing.
 */
export const setProcessVisibility = async ({
  input,
  user,
  db = defaultDb,
}: {
  input: SetProcessVisibilityInput;
  user: User;
  db?: DbClient;
}): Promise<ProcessVisibility> => {
  const { processInstanceId, isAnonymous } = input;

  // An unclaimed visitor cannot appear named: there is no claimed identity to
  // show. The claim flow runs the visibility step after the OTP claim.
  if (!isAnonymous && user.is_anonymous) {
    throw new ValidationError('Claim the account before showing a name');
  }

  const instance = await db.query.processInstances.findFirst({
    where: { id: processInstanceId },
    columns: {
      id: true,
      profileId: true,
      ownerProfileId: true,
      instanceData: true,
      processId: true,
      currentStateId: true,
    },
  });
  if (!instance?.profileId) {
    throw new NotFoundError('Decision instance', processInstanceId);
  }
  const instanceProfileId = instance.profileId;

  // The public grant covers public processes; a caller who cannot read the
  // decision cannot write membership rows onto it.
  await assertInstanceProfileAccess({
    user,
    instance,
    profilePermissions: { decisions: permission.READ },
    orgFallbackPermissions: { decisions: permission.READ },
  });

  const membership = await db.transaction(
    async (tx): Promise<ProcessVisibility> => {
      // A member can hold several rows on this profile (creator, invite, the
      // visibility row). The choice belongs to the pair, so every row flips
      // together — one named sibling left behind would leak the identity
      // through the member listing.
      const pairFilter = and(
        eq(profileUsers.profileId, instanceProfileId),
        eq(profileUsers.authUserId, user.id),
      )!;

      if (isAnonymous) {
        // The instance's row lock serializes concurrent anonymous choices,
        // and it must come before the membership read: two first-time
        // requests reading first would both see no rows and insert two
        // pseudonymous rows for the same member.
        const [locked] = await tx
          .select({ id: processInstances.id })
          .from(processInstances)
          .where(eq(processInstances.id, processInstanceId))
          .for('update');
        if (!locked) {
          throw new NotFoundError('Decision instance', processInstanceId);
        }

        const existingRows = await tx.query.profileUsers.findMany({
          where: { profileId: instanceProfileId, authUserId: user.id },
          columns: { id: true, isAnonymous: true, name: true },
        });
        const anonymousRow = existingRows.find((row) => row.isAnonymous);

        if (anonymousRow && existingRows.every((row) => row.isAnonymous)) {
          return { isAnonymous: true, name: anonymousRow.name };
        }

        // Keep an already-minted pseudonym; otherwise mint one above the
        // highest number the profile's anonymous rows carry — still under the
        // lock, so two concurrent choices never share a number. The number is
        // a display label, not a stable identifier: one freed by "Show my
        // name" can be minted again later.
        let pseudonym = anonymousRow?.name ?? null;
        if (!pseudonym) {
          // The bounded \d{1,9} keeps a user-written name that merely looks
          // like a pseudonym from overflowing the int cast.
          const [taken] = await tx
            .select({
              top: sql<number>`coalesce(max((regexp_match(${profileUsers.name}, '^Participant (\\d{1,9})$'))[1]::int), 0)`,
            })
            .from(profileUsers)
            .where(
              and(
                eq(profileUsers.profileId, instanceProfileId),
                eq(profileUsers.isAnonymous, true),
              ),
            );
          pseudonym = `Participant ${(taken?.top ?? 0) + 1}`;
        }

        if (existingRows.length > 0) {
          await tx
            .update(profileUsers)
            .set({ isAnonymous: true, name: pseudonym, email: null })
            .where(pairFilter);
          return { isAnonymous: true, name: pseudonym };
        }

        // Role-free by design: the row carries the choice and the pseudonym,
        // never access.
        await tx.insert(profileUsers).values({
          authUserId: user.id,
          profileId: instanceProfileId,
          name: pseudonym,
          email: null,
          isAnonymous: true,
        });
        return { isAnonymous: true, name: pseudonym };
      }

      const existingRows = await tx.query.profileUsers.findMany({
        where: { profileId: instanceProfileId, authUserId: user.id },
        columns: { id: true, isAnonymous: true, name: true },
      });
      const anonymousRow = existingRows.find((row) => row.isAnonymous);

      if (!anonymousRow) {
        // Absence means named: nothing to write.
        return { isAnonymous: false, name: existingRows[0]?.name ?? null };
      }

      // Restore the identity the anonymous flip hid. The profile's name is
      // the one the user edits (updateUserProfile writes profiles.name, not
      // users.name), so prefer it — the users row can hold a stale snapshot.
      const account = await tx.query.users.findFirst({
        where: { authUserId: user.id },
        columns: { name: true, email: true },
        with: { profile: { columns: { name: true } } },
      });
      const restoredName = account?.profile?.name ?? account?.name ?? null;
      await tx
        .update(profileUsers)
        .set({
          isAnonymous: false,
          name: restoredName,
          email: account?.email ?? null,
        })
        .where(pairFilter);
      return { isAnonymous: false, name: restoredName };
    },
  );

  // Proposal reads and the member listings both derive from this row.
  await Promise.all([
    invalidateProfileUserCacheForProfile(instanceProfileId),
    invalidateDecisionInstance(processInstanceId),
  ]);

  return membership;
};
