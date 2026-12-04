import { and, db, eq, isNull } from '@op/db/client';
import { EntityType, profileInvites, profileUsers } from '@op/db/schema';
import { User } from '@op/supabase/lib';

import {
  CommonError,
  ConflictError,
  NotFoundError,
  UnauthorizedError,
} from '../../utils/error';
import { invalidateProfileUserAccessCache } from '../access';
import { emitDecisionMemberRolesChanged } from '../decision/events/emitDecisionMemberRolesChanged';
import { grantInviteAccess } from './grantInviteAccess';

/**
 * Accept a profile invite, creating a profileUser with the invite's role. A
 * role-less invite grants `metadata.permissions` to the new member directly;
 * an invite with neither creates the member with no grant.
 */
export const acceptProfileInvite = async ({
  inviteId,
  user,
}: {
  inviteId: string;
  user: User;
}) => {
  // 1. Find the invite
  const invite = await db.query.profileInvites.findFirst({
    where: {
      id: inviteId,
    },
    with: {
      // Gates the decision-scoped role-change event below.
      profile: { columns: { type: true } },
    },
  });

  if (!invite) {
    throw new NotFoundError('Profile invite', inviteId);
  }

  if (invite.acceptedOn) {
    throw new ConflictError('This invite has already been accepted');
  }

  // TODO: We verify the user's email here. We should verify this only if an existing member doesn't exist. So we should store the profileId of the invitee. This comes in a separate PR updating the table with a migration
  if (invite.email.toLowerCase() !== user.email?.toLowerCase()) {
    throw new UnauthorizedError('This invite is for a different email address');
  }

  // One "accepted at" instant for both accept paths (idempotent resolve and
  // fresh accept), so the stamp has a single definition.
  const acceptedOn = new Date().toISOString();

  // 3. Check user isn't already a member
  const existingMembership = await db.query.profileUsers.findFirst({
    where: {
      profileId: invite.profileId,
      authUserId: user.id,
    },
  });

  if (existingMembership) {
    // Accepting is idempotent: a stale pending invite for an existing
    // member (left behind by the proposal-invite flow, a template copy,
    // or a failed accept) is resolved so it stops showing, and the
    // existing membership is returned. The invite's role is not applied
    // — the membership already exists, and inviting an existing member
    // is blocked when the invite is created.
    await db
      .update(profileInvites)
      .set({ acceptedOn })
      .where(eq(profileInvites.id, inviteId));

    return { profileUser: existingMembership };
  }

  // 4. Transaction: claim the invite, create profileUser, assign the grant
  const result = await db.transaction(async (tx) => {
    // The invite row is the lock shared with declineProfileInvite: claiming it
    // first makes a concurrent decline fail, or fails here when it won.
    const [claimedInvite] = await tx
      .update(profileInvites)
      .set({ acceptedOn })
      .where(
        and(eq(profileInvites.id, inviteId), isNull(profileInvites.acceptedOn)),
      )
      .returning({ id: profileInvites.id });

    if (!claimedInvite) {
      throw new ConflictError('This invite is no longer pending');
    }

    const [profileUser] = await tx
      .insert(profileUsers)
      .values({
        authUserId: user.id,
        profileId: invite.profileId,
        email: user.email!,
        name: user.user_metadata?.name || user.email?.split('@')[0],
      })
      .returning();

    if (!profileUser) {
      throw new CommonError('Failed to create profile user');
    }

    await grantInviteAccess({ tx, profileUserId: profileUser.id, invite });

    return profileUser;
  });

  // The invitee may already carry a cached (e.g. visitor) role set for this
  // profile from browsing it before accepting — drop it or the new grant
  // doesn't take effect until the cache TTL expires.
  await invalidateProfileUserAccessCache({
    authUserId: user.id,
    profileId: invite.profileId,
  });

  if (invite.profile.type === EntityType.DECISION) {
    emitDecisionMemberRolesChanged({
      decisionProfileId: invite.profileId,
      authUserId: user.id,
      // Empty for a role-less invite: the consumer re-derives from the database.
      addedRoleIds: invite.accessRoleId ? [invite.accessRoleId] : [],
      removedRoleIds: [],
    });
  }

  return { profileUser: result };
};
