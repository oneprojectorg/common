import {
  type TransactionType,
  and,
  asc,
  db,
  eq,
  inArray,
  isNotNull,
  isNull,
  notExists,
  sql,
} from '@op/db/client';
import {
  EntityType,
  objectsInStorage,
  processInstances,
  processPhases,
  profileInvites,
  profileUsers,
  profiles,
  users,
} from '@op/db/schema';
import type { User } from '@op/supabase/lib';
import { permission } from 'access-zones';
import { alias } from 'drizzle-orm/pg-core';

import { excludeGlobalUsers } from '../../utils';
import { invalidateProfileUserAccessCache } from '../access';
import type { ProfileUserPermissions } from '../access/schemas/profileUserPermissions';
import { grantInviteAccess } from '../profile/grantInviteAccess';
import { emitDecisionMemberRolesChanged } from './events/emitDecisionMemberRolesChanged';
import { getProfileIdsWithDecisionPermission } from './getProfileIdsWithDecisionPermission';
import { getPhaseAsDecisionAdmin } from './phaseHelpers';
import type { PhaseInvitee } from './schemas/phaseInvitees';
import { getPhaseInviteePermissions } from './utils/phaseInviteePermissions';

type PhaseInviteeContext = {
  phaseProfileId: string;
  decisionProfileId: string;
  processInstanceId: string;
  isDraft: boolean;
  permissions: ProfileUserPermissions;
};

/**
 * Asserts the caller administers the decision of the phase. A phase's profile
 * has no admins of its own.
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
 * unique index on (profile_id, auth_user_id), so only this lock stops two
 * concurrent adds from inserting a person twice.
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

/** An account with an email that is not a global sentinel user. */
export const isPhaseInviteeAccount = () =>
  and(isNotNull(users.email), excludeGlobalUsers(profileUsers.authUserId));

const selectPhaseProfileIds = (
  tx: TransactionType,
  decisionProfileId: string,
) =>
  tx
    .select({ profileId: processPhases.profileId })
    .from(processPhases)
    .innerJoin(
      processInstances,
      eq(processInstances.id, processPhases.processInstanceId),
    )
    .where(eq(processInstances.profileId, decisionProfileId));

/** The invites that hold a place for the email on the phases of the decision. */
const isPendingPhaseInvite = ({
  tx,
  decisionProfileId,
  email,
}: {
  tx: TransactionType;
  decisionProfileId: string;
  email: string;
}) =>
  and(
    eq(profileInvites.email, email.toLowerCase()),
    isNull(profileInvites.acceptedOn),
    inArray(
      profileInvites.profileId,
      selectPhaseProfileIds(tx, decisionProfileId),
    ),
  );

/**
 * Takes a person who is not a member of the decision off every phase of it,
 * with the phase invites that wait for them. Makes NO access check.
 */
export const removeNonMemberFromDecisionPhases = async ({
  tx,
  decisionProfileId,
  authUserId,
  email,
}: {
  tx: TransactionType;
  decisionProfileId: string;
  authUserId: string;
  /** Absent for an account with no email, which no invite can wait for. */
  email: string | null | undefined;
}): Promise<string[]> => {
  const decisionMembers = alias(profileUsers, 'decision_members');
  const isNotDecisionMember = notExists(
    tx
      .select({ id: decisionMembers.id })
      .from(decisionMembers)
      .where(
        and(
          eq(decisionMembers.profileId, decisionProfileId),
          eq(decisionMembers.authUserId, authUserId),
        ),
      ),
  );
  const removedMembers = await tx
    .delete(profileUsers)
    .where(
      and(
        eq(profileUsers.authUserId, authUserId),
        inArray(
          profileUsers.profileId,
          selectPhaseProfileIds(tx, decisionProfileId),
        ),
        isNotDecisionMember,
      ),
    )
    .returning({ profileId: profileUsers.profileId });
  const removedInvites = email
    ? await tx
        .delete(profileInvites)
        .where(
          and(
            isPendingPhaseInvite({ tx, decisionProfileId, email }),
            isNotDecisionMember,
          ),
        )
        .returning({ profileId: profileInvites.profileId })
    : [];

  return [...removedMembers, ...removedInvites].map((row) => row.profileId);
};

/**
 * Makes a person who joined the decision a member of every phase that holds
 * an invite for their email, with what that invite grants. Returns the phase
 * profiles. Makes NO access check.
 */
export const acceptPhaseInvites = async ({
  tx,
  decisionProfileId,
  authUserId,
  email,
  acceptedOn,
}: {
  tx: TransactionType;
  decisionProfileId: string;
  authUserId: string;
  email: string;
  acceptedOn: string;
}): Promise<string[]> => {
  // Every phase is locked before the invites are read, in one order, so an
  // add that is still running cannot leave an invite this accept misses.
  const phaseProfiles = await selectPhaseProfileIds(
    tx,
    decisionProfileId,
  ).orderBy(asc(processPhases.profileId));
  for (const { profileId } of phaseProfiles) {
    await lockPhaseInvitees({ tx, phaseProfileId: profileId });
  }

  const invites = await tx
    .update(profileInvites)
    .set({ acceptedOn })
    .where(isPendingPhaseInvite({ tx, decisionProfileId, email }))
    .returning({
      phaseProfileId: profileInvites.profileId,
      accessRoleId: profileInvites.accessRoleId,
      metadata: profileInvites.metadata,
    });
  if (invites.length === 0) {
    return [];
  }

  const account = await tx.query.users.findFirst({
    where: { authUserId },
    columns: { email: true, name: true },
  });

  for (const invite of invites) {
    // An add that ran after the person signed up has already made the row.
    const existing = await tx.query.profileUsers.findFirst({
      where: { profileId: invite.phaseProfileId, authUserId },
      columns: { id: true },
    });
    if (existing) {
      continue;
    }

    const [member] = await tx
      .insert(profileUsers)
      .values({
        authUserId,
        profileId: invite.phaseProfileId,
        email: account?.email ?? email,
        name: account?.name,
      })
      .returning({ id: profileUsers.id });
    if (member) {
      await grantInviteAccess({ tx, profileUserId: member.id, invite });
    }
  }

  return invites.map(({ phaseProfileId }) => phaseProfileId);
};

/**
 * Holds a place on a phase for an email that has no account yet. The person
 * becomes a member of the phase when they join the decision.
 */
export const insertPendingPhaseInvites = async ({
  tx,
  phaseProfileId,
  emails,
  invitedBy,
  permissions,
}: {
  tx: TransactionType;
  phaseProfileId: string;
  emails: string[];
  invitedBy: string;
  permissions: ProfileUserPermissions;
}): Promise<string[]> => {
  if (emails.length === 0) {
    return [];
  }

  const inserted = await tx
    .insert(profileInvites)
    .values(
      emails.map((email) => ({
        email: email.toLowerCase(),
        profileId: phaseProfileId,
        profileEntityType: EntityType.PHASE,
        metadata: { permissions },
        invitedBy,
      })),
    )
    // One pending invite for an email on a profile: already there is fine.
    .onConflictDoNothing()
    .returning({ email: profileInvites.email });

  return inserted.map(({ email }) => email);
};

/**
 * The members of the decision who may take part in a phase through what they
 * hold on the decision, a role or a grant, longest a member first. `actionBits`
 * are the actions of the phase. Makes NO access check.
 */
export const readDecisionMembersWithAction = async ({
  decisionProfileId,
  actionBits,
}: {
  decisionProfileId: string;
  actionBits: number;
}): Promise<PhaseInvitee[]> => {
  if (actionBits === 0) {
    return [];
  }
  // No phase is counted: the invite list of a phase is read on its own.
  const holderProfileIds = await getProfileIdsWithDecisionPermission({
    decisionProfileId,
    permission: actionBits,
    phaseProfileId: null,
  });
  if (holderProfileIds.length === 0) {
    return [];
  }

  // db.select: profile_users reaches the account through auth_user_id, which
  // has no relation.
  const rows = await db
    .select({
      // Not null: the WHERE keeps only accounts with an email.
      email: sql<string>`${users.email}`,
      name: users.name,
      at: sql<string>`to_char(${profileUsers.createdAt} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`,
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
        eq(profileUsers.profileId, decisionProfileId),
        inArray(users.profileId, holderProfileIds),
        isPhaseInviteeAccount(),
      ),
    )
    .orderBy(asc(profileUsers.createdAt), asc(profileUsers.id));

  // A person can hold two membership rows on a profile; the older one is kept.
  const seen = new Set<string>();
  return rows.flatMap((row) => {
    if (seen.has(row.email)) {
      return [];
    }
    seen.add(row.email);
    return [
      {
        email: row.email,
        name: row.name,
        profile: row.profile && {
          ...row.profile,
          avatarImage: row.avatarImage,
        },
        status: 'joined' as const,
        source: 'member' as const,
        at: row.at,
      },
    ];
  });
};

/**
 * The invitees of a phase, oldest first: the members of its profile, and the
 * emails that wait for an account. Makes NO access check.
 * Unpaginated: an admin builds the list by hand, tens to low hundreds of rows.
 */
export const readPhaseInvitees = async ({
  phaseProfileId,
  decisionProfileId,
  email,
}: {
  phaseProfileId: string;
  decisionProfileId: string;
  email?: string;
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
  const toIsoString = (timestamp: unknown) =>
    sql<string>`to_char(${timestamp} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;

  const [members, pending] = await Promise.all([
    // db.select: the status needs correlated subqueries, and profile_users
    // reaches the account through auth_user_id, which has no relation.
    db
      .select({
        // Not null: the WHERE keeps only accounts with an email.
        email: sql<string>`${users.email}`,
        name: users.name,
        isJoined,
        // With no pending decision invite, the day they were added to the phase.
        at: toIsoString(
          sql`coalesce(${joinedAt}, ${invitedAt}, ${profileUsers.createdAt})`,
        ),
        addedAt: toIsoString(profileUsers.createdAt),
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
      .leftJoin(
        objectsInStorage,
        eq(objectsInStorage.id, profiles.avatarImageId),
      )
      .where(
        and(
          eq(profileUsers.profileId, phaseProfileId),
          isPhaseInviteeAccount(),
          email !== undefined
            ? eq(sql`lower(${users.email})`, email.toLowerCase())
            : undefined,
        ),
      )
      .orderBy(asc(profileUsers.createdAt), asc(profileUsers.id)),
    // db.select: the timestamp is formatted as the one above is.
    db
      .select({
        email: profileInvites.email,
        addedAt: toIsoString(profileInvites.createdAt),
      })
      .from(profileInvites)
      .where(
        and(
          eq(profileInvites.profileId, phaseProfileId),
          isNull(profileInvites.acceptedOn),
          email !== undefined
            ? eq(profileInvites.email, email.toLowerCase())
            : undefined,
        ),
      )
      .orderBy(asc(profileInvites.createdAt), asc(profileInvites.id)),
  ]);

  const memberEmails = new Set(members.map((row) => row.email.toLowerCase()));
  const invitees = [
    ...members.map((row) => ({
      email: row.email,
      name: row.name,
      profile: row.profile && { ...row.profile, avatarImage: row.avatarImage },
      status: row.isJoined ? ('joined' as const) : ('invited' as const),
      source: 'invited' as const,
      at: row.at,
      addedAt: row.addedAt,
    })),
    ...pending
      .filter((row) => !memberEmails.has(row.email))
      .map((row) => ({
        email: row.email,
        name: null,
        profile: null,
        status: 'invited' as const,
        source: 'invited' as const,
        at: row.addedAt,
        addedAt: row.addedAt,
      })),
  ];

  // Two ordered reads of one unpaginated list, merged by the day each was added.
  return invitees
    .sort((first, second) => first.addedAt.localeCompare(second.addedAt))
    .map(({ addedAt: _, ...invitee }) => invitee);
};

/**
 * Drops the cached access of these invitees and has their review assignments
 * refreshed. Call it after the commit.
 */
export const emitPhaseInviteesChanged = async ({
  decisionProfileId,
  phaseProfileId,
  authUserIds,
}: {
  decisionProfileId: string;
  phaseProfileId: string;
  authUserIds: string[];
}): Promise<void> => {
  await Promise.all(
    authUserIds.map((authUserId) =>
      invalidateProfileUserAccessCache({
        authUserId,
        profileId: phaseProfileId,
      }),
    ),
  );

  for (const authUserId of new Set(authUserIds)) {
    emitDecisionMemberRolesChanged({
      decisionProfileId,
      authUserId,
      addedRoleIds: [],
      removedRoleIds: [],
    });
  }
};
