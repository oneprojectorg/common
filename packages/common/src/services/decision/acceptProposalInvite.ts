import { db, eq } from '@op/db/client';
import {
  profileInvites,
  profileUserToAccessRoles,
  profileUsers,
} from '@op/db/schema';
import type { User } from '@op/supabase/lib';

import {
  CommonError,
  ConflictError,
  NotFoundError,
  UnauthorizedError,
} from '../../utils/error';
import { invalidateProfileUserAccessCache } from '../access';
import { assertGlobalRole } from '../assert';
import { emitDecisionMemberRolesChanged } from './events/emitDecisionMemberRolesChanged';

/**
 * Accept a proposal invite and ensure the user is also added as a Member
 * of the parent decision process
 */
export const acceptProposalInvite = async ({
  profileId: proposalProfileId,
  user,
}: {
  profileId: string;
  user: User;
}) => {
  const email = user.email;
  if (!email) {
    // email can be null for non-email accounts and in the auth DB it is nullable.
    throw new UnauthorizedError('User must have an email address');
  }

  const invite = await db.query.profileInvites.findFirst({
    where: {
      profileId: proposalProfileId,
      email: email.toLowerCase(),
      acceptedOn: { isNull: true },
    },
  });

  if (!invite) {
    throw new NotFoundError('Proposal invite');
  }

  if (invite.acceptedOn) {
    throw new ConflictError('This invite has already been accepted');
  }

  // Check user isn't already a member of the proposal profile
  const existingProposalMembership = await db.query.profileUsers.findFirst({
    where: { profileId: invite.profileId, authUserId: user.id },
  });

  if (existingProposalMembership) {
    throw new CommonError('You are already a member of this profile');
  }

  // Find the proposal (and its process instance) and the Member role in parallel
  const [proposal, memberRole] = await Promise.all([
    db.query.proposals.findFirst({
      where: { profileId: invite.profileId },
      with: { processInstance: true },
    }),
    assertGlobalRole('Member'),
  ]);

  // Check if we need to add the user to the parent decision process
  let decisionProfileIdToAdd: string | null = null;
  // When the user already holds a role-free row there (the per-process
  // visibility choice, which grants no access), the role lands on that row:
  // a fresh row with the account's email would stand beside the pseudonym in
  // the member listing and leak the identity.
  let decisionRowToGrant: string | null = null;
  let pendingDecisionInvite: typeof invite | null = null;

  if (proposal?.processInstance?.profileId) {
    const existingDecisionRows = await db.query.profileUsers.findMany({
      where: {
        profileId: proposal.processInstance.profileId,
        authUserId: user.id,
      },
      with: { roles: true },
    });

    if (existingDecisionRows.every((row) => row.roles.length === 0)) {
      decisionProfileIdToAdd = proposal.processInstance.profileId;
      decisionRowToGrant = existingDecisionRows[0]?.id ?? null;

      pendingDecisionInvite =
        (await db.query.profileInvites.findFirst({
          where: {
            profileId: decisionProfileIdToAdd,
            email: email.toLowerCase(),
            acceptedOn: { isNull: true },
          },
        })) ?? null;
    }
  }

  // Write all data

  const decisionRoleIdToGrant =
    pendingDecisionInvite?.accessRoleId ?? memberRole.id;

  const profileUser = await db.transaction(async (tx) => {
    const now = new Date().toISOString();
    const userValues = {
      authUserId: user.id,
      email,
    };

    // Insert new profileUsers. The decision row is only inserted when the
    // user holds no row there at all; an existing role-free row takes the
    // role instead.
    const [proposalUser, decisionUser] = await Promise.all([
      tx
        .insert(profileUsers)
        .values({ ...userValues, profileId: invite.profileId })
        .returning(),
      decisionProfileIdToAdd && !decisionRowToGrant
        ? tx
            .insert(profileUsers)
            .values({ ...userValues, profileId: decisionProfileIdToAdd })
            .returning()
        : null,
    ]);

    const proposalProfileUser = proposalUser[0];
    if (!proposalProfileUser) {
      throw new CommonError('Failed to create profile user');
    }

    const decisionProfileUserId =
      decisionRowToGrant ?? decisionUser?.[0]?.id ?? null;
    if (decisionProfileIdToAdd && !decisionProfileUserId) {
      throw new CommonError(
        'Failed to create profile user for decision process',
      );
    }

    // Assign roles and mark invites accepted
    const followUpWrites: Promise<unknown>[] = [
      tx
        .update(profileInvites)
        .set({ acceptedOn: now })
        .where(eq(profileInvites.id, invite.id)),
    ];

    // An invite without a role grants no role.
    if (invite.accessRoleId) {
      followUpWrites.push(
        tx.insert(profileUserToAccessRoles).values({
          profileUserId: proposalProfileUser.id,
          accessRoleId: invite.accessRoleId,
        }),
      );
    }

    if (decisionProfileUserId) {
      followUpWrites.push(
        tx.insert(profileUserToAccessRoles).values({
          profileUserId: decisionProfileUserId,
          accessRoleId: decisionRoleIdToGrant,
        }),
      );

      if (pendingDecisionInvite) {
        followUpWrites.push(
          tx
            .update(profileInvites)
            .set({ acceptedOn: now })
            .where(eq(profileInvites.id, pendingDecisionInvite.id)),
        );
      }
    }

    await Promise.all(followUpWrites);

    return proposalProfileUser;
  });

  // A signed-in invitee may have cached effective access from the decision's
  // GLOBAL_USER_PUBLIC grant. Accepting creates personal memberships without
  // changing the cache keys, so clear both affected profiles before returning.
  await Promise.all([
    invalidateProfileUserAccessCache({
      authUserId: user.id,
      profileId: invite.profileId,
    }),
    decisionProfileIdToAdd
      ? invalidateProfileUserAccessCache({
          authUserId: user.id,
          profileId: decisionProfileIdToAdd,
        })
      : null,
  ]);

  // Only the decision-profile grant is relevant to decision-side consumers.
  if (decisionProfileIdToAdd) {
    emitDecisionMemberRolesChanged({
      decisionProfileId: decisionProfileIdToAdd,
      authUserId: user.id,
      addedRoleIds: [decisionRoleIdToGrant],
      removedRoleIds: [],
    });
  }

  return { profileUser };
};
