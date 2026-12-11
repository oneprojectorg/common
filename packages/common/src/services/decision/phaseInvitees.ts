import {
  type SQLWrapper,
  type TransactionType,
  and,
  asc,
  db,
  eq,
  exists,
  inArray,
  isNotNull,
  isNull,
  min,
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
import { alias } from 'drizzle-orm/pg-core';

import { excludeGlobalUsers } from '../../utils';
import { invalidateProfileUserAccessCache } from '../access';
import type { ProfileUserPermissions } from '../access/schemas/profileUserPermissions';
import { grantInviteAccess } from '../profile/grantInviteAccess';
import { emitDecisionMemberRolesChanged } from './events/emitDecisionMemberRolesChanged';
import { getPhaseAsDecisionAdmin } from './phaseHelpers';
import type { PhaseInvitee } from './schemas/phaseInvitees';
import {
  getPhaseActionBits,
  getPhaseInviteePermissions,
} from './utils/phaseInviteePermissions';

/** A computed timestamp comes back as Postgres writes it, not as ISO. */
export const toIsoString = (timestamp: string) =>
  new Date(timestamp).toISOString();

/** The profile a listed person is shown with. Join `profiles` and `objectsInStorage`. */
export const inviteeProfileColumns = {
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
};

type PhaseInviteeContext = {
  phaseProfileId: string;
  decisionProfileId: string;
  processInstanceId: string;
  isDraft: boolean;
  permissions: ProfileUserPermissions;
  /** The actions of the phase: who holds one on the decision is a participant. */
  actionBits: number;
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
    actionBits: getPhaseActionBits(phase.data),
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

const decisionMembers = alias(profileUsers, 'decision_members');
const decisionInvites = alias(profileInvites, 'decision_invites');

const isPendingDecisionInvite = ({
  decisionProfileId,
  email,
}: {
  decisionProfileId: string;
  email: SQLWrapper;
}) =>
  and(
    eq(decisionInvites.profileId, decisionProfileId),
    isNull(decisionInvites.acceptedOn),
    eq(decisionInvites.email, email),
  );

/**
 * The status of an email that waits on a phase for an account. For a query
 * whose FROM is `profileInvites` (the phase invite).
 */
export const selectPendingInviteStatus = (decisionProfileId: string) => {
  const isInvited = exists(
    db
      .select({ one: sql`1` })
      .from(decisionInvites)
      .where(
        isPendingDecisionInvite({
          decisionProfileId,
          email: profileInvites.email,
        }),
      ),
  );

  return sql<
    PhaseInvitee['status']
  >`CASE WHEN ${isInvited} THEN 'invited' ELSE 'added' END`;
};

/**
 * The status of a member of a phase, and when they reached it. For a query
 * whose FROM holds `profileUsers` (the phase membership) and `users`.
 */
export const selectPhaseMemberStatus = (decisionProfileId: string) => {
  const isDecisionMember = and(
    eq(decisionMembers.profileId, decisionProfileId),
    eq(decisionMembers.authUserId, profileUsers.authUserId),
  );
  const isPendingInvite = isPendingDecisionInvite({
    decisionProfileId,
    email: sql`lower(${users.email})`,
  });
  const joinedAt = db
    .select({ at: min(decisionMembers.createdAt) })
    .from(decisionMembers)
    .where(isDecisionMember);
  const invitedAt = db
    .select({ at: min(decisionInvites.createdAt) })
    .from(decisionInvites)
    .where(isPendingInvite);
  const isJoined = exists(
    db
      .select({ one: sql`1` })
      .from(decisionMembers)
      .where(isDecisionMember),
  );
  const isInvited = exists(
    db
      .select({ one: sql`1` })
      .from(decisionInvites)
      .where(isPendingInvite),
  );

  return {
    status: sql<PhaseInvitee['status']>`CASE
      WHEN ${isJoined} THEN 'joined'
      WHEN ${isInvited} THEN 'invited'
      ELSE 'added'
    END`,
    // With no pending decision invite, the day they were added to the phase.
    reachedAt: sql`coalesce((${joinedAt}), (${invitedAt}), ${profileUsers.createdAt})`,
  };
};

/**
 * The person on the invite list of a phase with this email: a member of its
 * profile, or an email that waits for an account. Makes NO access check.
 */
export const readPhaseInvitee = async ({
  phaseProfileId,
  decisionProfileId,
  email,
}: {
  phaseProfileId: string;
  decisionProfileId: string;
  email: string;
}): Promise<PhaseInvitee | undefined> => {
  const { status, reachedAt } = selectPhaseMemberStatus(decisionProfileId);
  const normalizedEmail = email.toLowerCase();

  const [[member], [pending]] = await Promise.all([
    // db.select: the status needs correlated subqueries, and profile_users
    // reaches the account through auth_user_id, which has no relation.
    db
      .select({
        // Not null: the WHERE keeps only accounts with an email.
        email: sql<string>`${users.email}`,
        name: users.name,
        status,
        at: sql<string>`${reachedAt}`,
        ...inviteeProfileColumns,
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
          eq(sql`lower(${users.email})`, normalizedEmail),
        ),
      )
      .orderBy(asc(profileUsers.createdAt), asc(profileUsers.id))
      .limit(1),
    // db.select: the timestamp is read raw, as the one above is.
    db
      .select({
        email: profileInvites.email,
        status: selectPendingInviteStatus(decisionProfileId),
        at: sql<string>`${profileInvites.createdAt}`,
      })
      .from(profileInvites)
      .where(
        and(
          eq(profileInvites.profileId, phaseProfileId),
          isNull(profileInvites.acceptedOn),
          eq(profileInvites.email, normalizedEmail),
        ),
      )
      .limit(1),
  ]);

  if (member) {
    return {
      email: member.email,
      name: member.name,
      profile: member.profile && {
        ...member.profile,
        avatarImage: member.avatarImage,
      },
      status: member.status,
      source: 'invited',
      at: toIsoString(member.at),
    };
  }

  return (
    pending && {
      email: pending.email,
      name: null,
      profile: null,
      status: pending.status,
      source: 'invited',
      at: toIsoString(pending.at),
    }
  );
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
