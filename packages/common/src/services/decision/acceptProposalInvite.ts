import { db } from '@op/db/client';
import { EntityType, profileUsers } from '@op/db/schema';
import type { User } from '@op/supabase/lib';

import {
  CommonError,
  ConflictError,
  NotFoundError,
  UnauthorizedError,
} from '../../utils/error';
import { invalidateProfileUserAccessCache } from '../access';
import { assertGlobalRole } from '../assert';
import { claimPendingInvites } from '../profile/claimPendingInvites';
import { grantInviteAccess } from '../profile/grantInviteAccess';
import { writeDecisionJoinedEvent } from '../profile/writeDecisionJoinedEvent';
import { emitDecisionMemberRolesChanged } from './events/emitDecisionMemberRolesChanged';
import { acceptPhaseInvites } from './phaseInvitees';

/**
 * Accept a proposal invite and ensure the user is also added as a Member
 * of the parent decision process. `joinedDecisionProfileId` is null when this
 * call created no decision membership.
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

  // A phase invite is accepted with the invite to the decision, never on its own.
  if (!invite || invite.profileEntityType === EntityType.PHASE) {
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
  let pendingDecisionInvite: typeof invite | null = null;

  if (proposal?.processInstance?.profileId) {
    const existingDecisionMembership = await db.query.profileUsers.findFirst({
      where: {
        profileId: proposal.processInstance.profileId,
        authUserId: user.id,
      },
    });

    if (!existingDecisionMembership) {
      decisionProfileIdToAdd = proposal.processInstance.profileId;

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

  // With no pending decision invite the new member gets the Member role.
  const decisionGrant = pendingDecisionInvite ?? {
    accessRoleId: memberRole.id,
    metadata: null,
  };

  const written = await db.transaction(async (tx) => {
    const now = new Date().toISOString();
    const userValues = {
      authUserId: user.id,
      email,
    };

    const { resolvedAuthUserIds } = await claimPendingInvites({
      tx,
      inviteIds: pendingDecisionInvite
        ? [invite.id, pendingDecisionInvite.id]
        : [invite.id],
      acceptedOn: now,
    });

    // Insert new profileUsers
    const [proposalUser, decisionUser] = await Promise.all([
      tx
        .insert(profileUsers)
        .values({ ...userValues, profileId: invite.profileId })
        .returning(),
      decisionProfileIdToAdd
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

    const decisionProfileUser = decisionUser?.[0];
    if (decisionProfileIdToAdd && !decisionProfileUser) {
      throw new CommonError(
        'Failed to create profile user for decision process',
      );
    }

    await Promise.all([
      grantInviteAccess({
        tx,
        profileUserId: proposalProfileUser.id,
        invite,
      }),
      decisionProfileUser
        ? grantInviteAccess({
            tx,
            profileUserId: decisionProfileUser.id,
            invite: decisionGrant,
          })
        : null,
    ]);

    if (pendingDecisionInvite && decisionProfileIdToAdd) {
      await writeDecisionJoinedEvent({
        tx,
        decisionProfileId: decisionProfileIdToAdd,
        authUserId: user.id,
        inviteId: pendingDecisionInvite.id,
      });
    }

    return {
      profileUser: proposalProfileUser,
      resolvedAuthUserIds,
      phaseProfileIds:
        decisionProfileIdToAdd && decisionProfileUser
          ? await acceptPhaseInvites({
              tx,
              decisionProfileId: decisionProfileIdToAdd,
              authUserId: user.id,
              email,
              acceptedOn: now,
            })
          : [],
    };
  });
  const { profileUser, phaseProfileIds, resolvedAuthUserIds } = written;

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
    ...phaseProfileIds.map((profileId) =>
      invalidateProfileUserAccessCache({ authUserId: user.id, profileId }),
    ),
  ]);

  // Only the decision-profile grant is relevant to decision-side consumers.
  if (decisionProfileIdToAdd) {
    emitDecisionMemberRolesChanged({
      decisionProfileId: decisionProfileIdToAdd,
      authUserId: user.id,
      addedRoleIds: decisionGrant.accessRoleId
        ? [decisionGrant.accessRoleId]
        : [],
      removedRoleIds: [],
    });
  }

  return {
    profileUser,
    joinedDecisionProfileId: decisionProfileIdToAdd,
    resolvedAuthUserIds,
  };
};
