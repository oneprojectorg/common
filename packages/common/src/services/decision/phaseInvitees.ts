import {
  type SQL,
  type TransactionType,
  and,
  asc,
  db,
  eq,
  sql,
} from '@op/db/client';
import {
  objectsInStorage,
  profileInvites,
  profileUsers,
  profiles,
  users,
} from '@op/db/schema';
import type { User } from '@op/supabase/lib';
import { alias } from 'drizzle-orm/pg-core';

import { CommonError, NotFoundError } from '../../utils';
import type { ProfileUserPermissions } from '../access/schemas/profileUserPermissions';
import type { ProfileMinimal } from '../profile/schemas/profileMinimal';
import {
  type ProcessPhaseWithProfile,
  assertDecisionAdmin,
  listPhases,
} from './phaseHelpers';
import { getPhaseInviteePermissions } from './utils/phaseInviteePermissions';

/**
 * A member of a phase's profile. `joined` once the person is a member of the
 * decision; `invited` until then.
 */
export type PhaseInvitee = {
  profileUserId: string;
  /** The account's email. */
  email: string;
  name: string | null;
  /** The person's individual profile, for the avatar. */
  profile: ProfileMinimal | null;
  status: 'invited' | 'joined';
  /** When the status was reached, as an ISO string. */
  at: string;
};

export type PhaseInviteeContext = {
  phaseProfileId: string;
  decisionProfileId: string;
  processInstanceId: string;
  processStatus: string | null;
  /** What an invitee of this phase holds on the phase's profile. */
  permissions: ProfileUserPermissions;
  /** Every phase of the instance, this one included. */
  phases: ProcessPhaseWithProfile[];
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
    throw new CommonError('Decision profile not found');
  }

  await assertDecisionAdmin({ user, decisionProfileId });

  const phases = await listPhases({
    db,
    processInstanceId: phase.processInstanceId,
  });
  const row = phases.find(({ id }) => id === phaseId);
  // Deleted between the two reads.
  if (!row) {
    throw new NotFoundError('Phase', phaseId);
  }

  return {
    phaseProfileId: phase.profileId,
    decisionProfileId,
    processInstanceId: phase.processInstanceId,
    processStatus: phase.processInstance.status,
    permissions: getPhaseInviteePermissions(row.data),
    phases,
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

const toIsoString = (timestamp: SQL): SQL<string | null> =>
  sql<
    string | null
  >`to_char(${timestamp} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;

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

  const joinedAt = sql`(
    SELECT min(${decisionMembers.createdAt})
    FROM ${profileUsers} AS ${decisionMembers}
    WHERE ${decisionMembers.profileId} = ${decisionProfileId}
      AND ${decisionMembers.authUserId} = ${profileUsers.authUserId}
  )`;
  const invitedAt = sql`(
    SELECT min(${profileInvites.createdAt})
    FROM ${profileInvites}
    WHERE ${profileInvites.profileId} = ${decisionProfileId}
      AND ${profileInvites.acceptedOn} IS NULL
      AND lower(${profileInvites.email}) = lower(${users.email})
  )`;

  // db.select: the status needs correlated subqueries, and profile_users
  // reaches the account through auth_user_id, which has no relation.
  const rows = await db
    .select({
      profileUserId: profileUsers.id,
      email: users.email,
      name: users.name,
      isJoined: sql<boolean>`${joinedAt} IS NOT NULL`,
      // A person with no pending decision invite (deleted, or never needed)
      // counts from the day they were added to the phase.
      at: toIsoString(
        sql`coalesce(${joinedAt}, ${invitedAt}, ${profileUsers.createdAt}, now())`,
      ),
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
        profileUserId ? eq(profileUsers.id, profileUserId) : undefined,
      ),
    )
    .orderBy(asc(profileUsers.createdAt), asc(profileUsers.id));

  return rows.flatMap((row) =>
    // Accounts only: every account has an email and a formatted timestamp.
    row.email && row.at
      ? [
          {
            profileUserId: row.profileUserId,
            email: row.email,
            name: row.name,
            profile: row.profile && {
              ...row.profile,
              avatarImage: row.avatarImage,
            },
            status: row.isJoined ? ('joined' as const) : ('invited' as const),
            at: row.at,
          },
        ]
      : [],
  );
};
