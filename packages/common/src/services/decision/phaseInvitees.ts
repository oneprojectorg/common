import {
  type TransactionType,
  and,
  asc,
  db,
  eq,
  inArray,
  isNotNull,
  notExists,
  sql,
} from '@op/db/client';
import {
  objectsInStorage,
  processInstances,
  processPhases,
  profileInvites,
  profileUsers,
  profiles,
  users,
} from '@op/db/schema';
import type { User } from '@op/supabase/lib';
import { alias } from 'drizzle-orm/pg-core';

import { excludeGlobalUsers } from '../../utils';
import type { ProfileUserPermissions } from '../access/schemas/profileUserPermissions';
import { getPhaseAsDecisionAdmin } from './phaseHelpers';
import type { PhaseInvitee } from './schemas/phaseInvitees';
import { getPhaseInviteePermissions } from './utils/phaseInviteePermissions';

type PhaseInviteeContext = {
  phaseProfileId: string;
  decisionProfileId: string;
  processInstanceId: string;
  isDraft: boolean;
  /** What an invitee of this phase holds on the phase's profile. */
  permissions: ProfileUserPermissions;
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
  const phase = await getPhaseAsDecisionAdmin({ user, phaseId });

  return {
    phaseProfileId: phase.profileId,
    decisionProfileId: phase.decisionProfileId,
    processInstanceId: phase.processInstanceId,
    isDraft: phase.isDraft,
    permissions: getPhaseInviteePermissions(phase.data),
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
 * The members of a phase's profile an invite list holds: an account with an
 * email that is not a global sentinel user. For a query that joins `users` to
 * `profileUsers`.
 */
export const isPhaseInviteeAccount = () =>
  and(isNotNull(users.email), excludeGlobalUsers(profileUsers.authUserId));

/**
 * Takes a person who is not a member of the decision off every phase of it.
 * Returns the phase profiles the person was removed from. Makes NO access
 * check.
 */
export const removeNonMemberFromDecisionPhases = async ({
  tx,
  decisionProfileId,
  authUserId,
}: {
  tx: TransactionType;
  decisionProfileId: string;
  authUserId: string;
}): Promise<string[]> => {
  const decisionMembers = alias(profileUsers, 'decision_members');

  const removed = await tx
    .delete(profileUsers)
    .where(
      and(
        eq(profileUsers.authUserId, authUserId),
        inArray(
          profileUsers.profileId,
          tx
            .select({ profileId: processPhases.profileId })
            .from(processPhases)
            .innerJoin(
              processInstances,
              eq(processInstances.id, processPhases.processInstanceId),
            )
            .where(eq(processInstances.profileId, decisionProfileId)),
        ),
        notExists(
          tx
            .select({ id: decisionMembers.id })
            .from(decisionMembers)
            .where(
              and(
                eq(decisionMembers.profileId, decisionProfileId),
                eq(decisionMembers.authUserId, authUserId),
              ),
            ),
        ),
      ),
    )
    .returning({ profileId: profileUsers.profileId });

  return removed.map((row) => row.profileId);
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
        isPhaseInviteeAccount(),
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
