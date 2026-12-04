import { and, db, eq, notExists } from '@op/db/client';
import {
  profileUserPermissionsOnAccessZones,
  profileUsers,
} from '@op/db/schema';
import type { User } from '@op/supabase/lib';
import { alias } from 'drizzle-orm/pg-core';

import { NotFoundError, ValidationError } from '../../utils';
import { invalidateProfileUserAccessCache } from '../access';
import { assertPhaseInviteeAdmin, lockPhaseInvitees } from './phaseInvitees';

/**
 * Adds every invitee of another phase of the same decision to this phase,
 * with this phase's permissions. People already on this phase are skipped.
 *
 * It sends no decision invite: a person on the source phase was invited to the
 * decision when they were added there.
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
}): Promise<{ addedCount: number; phaseProfileId: string }> => {
  const { phaseProfileId, permissions, phases } = await assertPhaseInviteeAdmin(
    { user, phaseId },
  );

  const source = phases.find(({ id }) => id === sourcePhaseId);
  if (!source) {
    throw new NotFoundError('Phase', sourcePhaseId);
  }
  if (source.profileId === phaseProfileId) {
    return { addedCount: 0, phaseProfileId };
  }

  const zoneNames = Object.keys(permissions);
  const zones = await db.query.accessZones.findMany({
    where: { name: { in: zoneNames } },
    columns: { id: true, name: true },
  });
  if (zones.length !== zoneNames.length) {
    throw new ValidationError('permissions names an unknown zone');
  }
  const grants = zones.flatMap((zone) => {
    const permission = permissions[zone.name];
    return permission ? [{ accessZoneId: zone.id, permission }] : [];
  });

  const added = await db.transaction(async (tx) => {
    await lockPhaseInvitees({ tx, phaseProfileId });

    const targetMembers = alias(profileUsers, 'target_members');
    // Read under the lock, so a concurrent add cannot slip in between.
    const missing = await tx
      .select({
        authUserId: profileUsers.authUserId,
        email: profileUsers.email,
        name: profileUsers.name,
      })
      .from(profileUsers)
      .where(
        and(
          eq(profileUsers.profileId, source.profileId),
          notExists(
            tx
              .select({ id: targetMembers.id })
              .from(targetMembers)
              .where(
                and(
                  eq(targetMembers.profileId, phaseProfileId),
                  eq(targetMembers.authUserId, profileUsers.authUserId),
                ),
              ),
          ),
        ),
      );
    if (missing.length === 0) {
      return [];
    }

    const members = await tx
      .insert(profileUsers)
      .values(
        missing.map((member) => ({ ...member, profileId: phaseProfileId })),
      )
      .returning({
        id: profileUsers.id,
        authUserId: profileUsers.authUserId,
      });

    // A new member holds no grant, so one insert leaves what the permission
    // writer would: these rows and no others.
    if (grants.length > 0) {
      await tx
        .insert(profileUserPermissionsOnAccessZones)
        .values(
          members.flatMap((member) =>
            grants.map((grant) => ({ ...grant, profileUserId: member.id })),
          ),
        );
    }

    return members;
  });

  await Promise.all(
    added.map(({ authUserId }) =>
      invalidateProfileUserAccessCache({
        authUserId,
        profileId: phaseProfileId,
      }),
    ),
  );

  return { addedCount: added.length, phaseProfileId };
};
