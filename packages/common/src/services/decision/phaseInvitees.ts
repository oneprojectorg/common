import {
  type TransactionType,
  and,
  asc,
  db,
  eq,
  inArray,
  isNotNull,
  sql,
} from '@op/db/client';
import {
  ProcessStatus,
  accessZones,
  objectsInStorage,
  profileInvites,
  profileUserPermissionsOnAccessZones,
  profileUsers,
  profiles,
  users,
} from '@op/db/schema';
import type { User } from '@op/supabase/lib';
import { alias } from 'drizzle-orm/pg-core';

import { NotFoundError, excludeGlobalUsers } from '../../utils';
import type { ProfileUserPermissions } from '../access/schemas/profileUserPermissions';
import { assertDecisionAdmin, toPhaseRowData } from './phaseHelpers';
import type { PhaseInvitee } from './schemas/phaseInvitees';
import { getPhaseInviteePermissions } from './utils/phaseInviteePermissions';

type PhaseInviteeContext = {
  phaseProfileId: string;
  decisionProfileId: string;
  processInstanceId: string;
  isDraft: boolean;
};

/**
 * Loads a phase for an invitee endpoint and asserts the caller administers its
 * decision. A phase's profile has no admins of its own, so access is decided
 * on the decision's profile.
 *
 * @throws NotFoundError when the phase does not exist.
 * @throws UnauthorizedError unless the caller holds decisions ADMIN.
 */
export const assertPhaseInviteeAdmin = async ({
  user,
  phaseId,
}: {
  user: User;
  phaseId: string;
}): Promise<PhaseInviteeContext> => {
  const phase = await db.query.processPhases.findFirst({
    where: { id: phaseId },
    columns: { profileId: true, processInstanceId: true },
    with: { processInstance: { columns: { profileId: true, status: true } } },
  });

  if (!phase) {
    throw new NotFoundError('Phase', phaseId);
  }

  const decisionProfileId = phase.processInstance.profileId;
  // Legacy instances can lack a profile.
  if (!decisionProfileId) {
    throw new NotFoundError('Decision profile');
  }

  await assertDecisionAdmin({ user, decisionProfileId });

  return {
    phaseProfileId: phase.profileId,
    decisionProfileId,
    processInstanceId: phase.processInstanceId,
    isDraft: phase.processInstance.status === ProcessStatus.DRAFT,
  };
};

/**
 * Serializes the writers of one phase's invitees. `profile_users` has no
 * unique index on (profile_id, auth_user_id), so only this lock keeps two
 * concurrent adds from inserting the same person twice.
 */
export const lockPhaseInvitees = async ({
  tx,
  phaseProfileId,
}: {
  tx: TransactionType;
  phaseProfileId: string;
}): Promise<void> => {
  await tx.execute(
    sql`SELECT pg_advisory_xact_lock(hashtext(${'phase_invitees:' + phaseProfileId}))`,
  );
};

/**
 * What an invitee of the phase holds on the phase's profile. Call it under
 * {@link lockPhaseInvitees}: a concurrent change of the phase's rules rewrites
 * the invitees under the same lock, so a new invitee never keeps the action
 * the phase had before.
 */
export const readPhaseInviteePermissions = async ({
  tx,
  phaseProfileId,
}: {
  tx: TransactionType;
  phaseProfileId: string;
}): Promise<ProfileUserPermissions> => {
  const phase = await tx.query.processPhases.findFirst({
    where: { profileId: phaseProfileId },
    columns: { data: true },
  });
  if (!phase) {
    throw new NotFoundError('Phase');
  }

  return getPhaseInviteePermissions(toPhaseRowData(phase.data));
};

/**
 * The members of a phase's profile, oldest first. Makes NO access check.
 *
 * Unpaginated: this is an invite list a process admin builds by hand, tens to
 * low hundreds of rows.
 */
export const readPhaseInvitees = async ({
  phaseProfileId,
  decisionProfileId,
  profileUserId,
}: {
  phaseProfileId: string;
  decisionProfileId: string;
  /** Narrows the read to one member. */
  profileUserId?: string;
}): Promise<PhaseInvitee[]> => {
  const decisionMembers = alias(profileUsers, 'decision_members');

  const decisionMembership = sql`
    FROM ${profileUsers} AS ${decisionMembers}
    WHERE ${decisionMembers.profileId} = ${decisionProfileId}
      AND ${decisionMembers.authUserId} = ${profileUsers.authUserId}`;
  const isJoined = sql<boolean>`EXISTS (SELECT 1 ${decisionMembership})`;
  const joinedAt = sql`(SELECT min(${decisionMembers.createdAt}) ${decisionMembership})`;
  const invitedAt = sql`(
    SELECT min(${profileInvites.createdAt})
    FROM ${profileInvites}
    WHERE ${profileInvites.profileId} = ${decisionProfileId}
      AND ${profileInvites.acceptedOn} IS NULL
      AND ${profileInvites.email} = lower(${users.email})
  )`;

  // db.select: the status needs correlated subqueries, and profile_users
  // reaches the account through auth_user_id, which has no relation.
  const rows = await db
    .select({
      profileUserId: profileUsers.id,
      // Not null: the WHERE keeps only accounts with an email.
      email: sql<string>`${users.email}`,
      name: users.name,
      isJoined,
      // A person with no pending decision invite (deleted, or never needed)
      // counts from the day they were added to the phase.
      at: sql<string>`to_char(coalesce(${joinedAt}, ${invitedAt}, ${profileUsers.createdAt}) AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`,
      profile: {
        id: profiles.id,
        name: profiles.name,
        slug: profiles.slug,
        bio: profiles.bio,
        email: profiles.email,
        type: profiles.type,
      },
      avatarImage: {
        id: objectsInStorage.id,
        name: objectsInStorage.name,
      },
    })
    .from(profileUsers)
    .innerJoin(users, eq(users.authUserId, profileUsers.authUserId))
    .leftJoin(profiles, eq(profiles.id, users.profileId))
    .leftJoin(objectsInStorage, eq(objectsInStorage.id, profiles.avatarImageId))
    .where(
      and(
        eq(profileUsers.profileId, phaseProfileId),
        isNotNull(users.email),
        excludeGlobalUsers(profileUsers.authUserId),
        profileUserId !== undefined
          ? eq(profileUsers.id, profileUserId)
          : undefined,
      ),
    )
    .orderBy(asc(profileUsers.createdAt), asc(profileUsers.id));

  return rows.map((row) => ({
    profileUserId: row.profileUserId,
    email: row.email,
    name: row.name,
    profile: row.profile && { ...row.profile, avatarImage: row.avatarImage },
    status: row.isJoined ? 'joined' : 'invited',
    at: row.at,
  }));
};

/**
 * Rewrites what every invitee of a phase holds on the phase's profile, after
 * the phase's rules changed the action it is for. Makes NO access check.
 *
 * Every invitee holds a decisions row, because each is granted READ. The
 * current-phase resolver reads these rows from the database on every request,
 * so no access cache holds them.
 */
export const syncPhaseInviteePermissions = async ({
  tx,
  phaseProfileId,
  permissions,
}: {
  tx: TransactionType;
  phaseProfileId: string;
  permissions: ProfileUserPermissions;
}): Promise<void> => {
  await lockPhaseInvitees({ tx, phaseProfileId });

  await tx
    .update(profileUserPermissionsOnAccessZones)
    .set({ permission: permissions.decisions ?? 0 })
    .where(
      and(
        inArray(
          profileUserPermissionsOnAccessZones.profileUserId,
          tx
            .select({ id: profileUsers.id })
            .from(profileUsers)
            .where(eq(profileUsers.profileId, phaseProfileId)),
        ),
        inArray(
          profileUserPermissionsOnAccessZones.accessZoneId,
          tx
            .select({ id: accessZones.id })
            .from(accessZones)
            .where(eq(accessZones.name, 'decisions')),
        ),
      ),
    );
};
