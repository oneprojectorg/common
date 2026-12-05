import { db, eq } from '@op/db/client';
import {
  EntityType,
  profileInvites,
  profileUserToAccessRoles,
  profileUsers,
} from '@op/db/schema';
import { User } from '@op/supabase/lib';

import {
  CommonError,
  ConflictError,
  NotFoundError,
  UnauthorizedError,
} from '../../utils/error';
import { invalidateProfileUserAccessCache } from '../access';
import { emitDecisionMemberRolesChanged } from '../decision/events/emitDecisionMemberRolesChanged';

/**
 * Accept a profile invite, creating a profileUser with the specified role.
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

  // 3. Check user isn't already a member. The user can hold several rows on
  // the profile, so read the whole set with its roles.
  const existingRows = await db.query.profileUsers.findMany({
    where: {
      profileId: invite.profileId,
      authUserId: user.id,
    },
    with: { roles: true },
  });
  const existingMembership = existingRows[0];

  if (existingMembership) {
    if (existingRows.some((row) => row.roles.length > 0)) {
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

    // Every row is role-free: a visibility-only membership (the per-process
    // anonymity choice) that grants no access. The invite's role lands on the
    // existing row — a fresh row with the account's name and email would
    // stand beside the pseudonym in the member listing and leak the identity.
    // An invite without a role grants no role.
    await db.transaction(async (tx) => {
      await Promise.all([
        invite.accessRoleId
          ? tx.insert(profileUserToAccessRoles).values({
              profileUserId: existingMembership.id,
              accessRoleId: invite.accessRoleId,
            })
          : null,
        tx
          .update(profileInvites)
          .set({ acceptedOn })
          .where(eq(profileInvites.id, inviteId)),
      ]);
    });

    await invalidateProfileUserAccessCache({
      authUserId: user.id,
      profileId: invite.profileId,
    });

    if (invite.profile.type === EntityType.DECISION) {
      emitDecisionMemberRolesChanged({
        decisionProfileId: invite.profileId,
        authUserId: user.id,
        addedRoleIds: invite.accessRoleId ? [invite.accessRoleId] : [],
        removedRoleIds: [],
      });
    }

    return { profileUser: existingMembership };
  }

  // 4. Transaction: create profileUser, assign role, mark accepted
  const result = await db.transaction(async (tx) => {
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

    // Role assignment and invite update can run in parallel. An invite
    // without a role grants no role.
    await Promise.all([
      invite.accessRoleId
        ? tx.insert(profileUserToAccessRoles).values({
            profileUserId: profileUser.id,
            accessRoleId: invite.accessRoleId,
          })
        : null,
      tx
        .update(profileInvites)
        .set({ acceptedOn })
        .where(eq(profileInvites.id, inviteId)),
    ]);

    return profileUser;
  });

  // The invitee may already carry a cached (e.g. visitor) role set for this
  // profile from browsing it before accepting — drop it or the new role
  // doesn't take effect until the cache TTL expires.
  await invalidateProfileUserAccessCache({
    authUserId: user.id,
    profileId: invite.profileId,
  });

  if (invite.profile.type === EntityType.DECISION) {
    emitDecisionMemberRolesChanged({
      decisionProfileId: invite.profileId,
      authUserId: user.id,
      addedRoleIds: invite.accessRoleId ? [invite.accessRoleId] : [],
      removedRoleIds: [],
    });
  }

  return { profileUser: result };
};
