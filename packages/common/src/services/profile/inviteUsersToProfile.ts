import { trackAdminInvitedParticipants } from '@op/analytics';
import { OPURLConfig } from '@op/core';
import { db, inArray } from '@op/db/client';
import {
  ProcessStatus,
  allowList,
  profileInvites,
  profileUserToAccessRoles,
} from '@op/db/schema';
import { Events, event } from '@op/events';
import { User } from '@op/supabase/lib';
import { waitUntil } from '@vercel/functions';
import { permission } from 'access-zones';

import { hasEmail } from '../../utils/email';
import { CommonError } from '../../utils/error';
import { assignableRoleFilter } from '../access';
import { assertProfile, assertProfileAccess } from '../assert';
import { decisionPermission } from '../decision/permissions';

/**
 * Determines which invites should be notified immediately and sends the
 * Inngest event. Draft processes queue non-admin invites until publish.
 */
const sendInviteNotifications = async ({
  preparedInvites,
  insertedInviteIds,
  isDraft,
  adminRoleIds,
  senderProfileId,
  inviterName,
  profileName,
  inviteUrl,
  personalMessage,
}: {
  preparedInvites: Array<{
    email: string;
    accessRoleId: string;
    authUserId?: string;
  }>;
  insertedInviteIds: Array<{ id: string }>;
  isDraft: boolean;
  adminRoleIds: Set<string>;
  senderProfileId: string;
  inviterName: string;
  profileName: string;
  inviteUrl: string;
  personalMessage?: string;
}) => {
  const notifiedInvites = preparedInvites
    .map((inv, idx) => ({ inv, inviteId: insertedInviteIds[idx]?.id }))
    .filter(
      (entry): entry is typeof entry & { inviteId: string } =>
        !!entry.inviteId &&
        (!isDraft || adminRoleIds.has(entry.inv.accessRoleId)),
    );

  if (notifiedInvites.length === 0) {
    return;
  }

  await event.send({
    name: Events.profileInviteSent.name,
    data: {
      senderProfileId,
      inviteIds: notifiedInvites.map((n) => n.inviteId),
      invitations: notifiedInvites.map((n) => ({
        email: n.inv.email,
        authUserId: n.inv.authUserId,
        inviterName,
        profileName,
        inviteUrl,
        personalMessage,
      })),
    },
  });
};

// Utility function to generate consistent result messages
const generateInviteResultMessage = (
  successCount: number,
  totalEmails: number,
): string => {
  if (successCount === totalEmails) {
    return `All ${totalEmails} invitation${totalEmails > 1 ? 's' : ''} sent successfully`;
  } else if (successCount > 0) {
    return `${successCount} of ${totalEmails} invitations sent successfully`;
  } else {
    return 'No invitations were sent successfully';
  }
};

/**
 * Invite users to a profile with roles.
 * Each invitation specifies an email and roleId, allowing per-user role assignment.
 */
export const inviteUsersToProfile = async ({
  invitations,
  profileId,
  requesterProfileId,
  personalMessage,
  user,
}: {
  invitations: Array<{ email: string; roleId: string }>;
  profileId: string;
  requesterProfileId: string;
  personalMessage?: string;
  user: User;
}) => {
  if (invitations.length === 0) {
    throw new CommonError('At least one invitation is required');
  }

  const normalizedInvitations = invitations.map((inv) => ({
    email: inv.email.toLowerCase(),
    roleId: inv.roleId,
  }));

  const normalizedEmails = normalizedInvitations.map((inv) => inv.email);
  const uniqueRoleIds = [
    ...new Set(normalizedInvitations.map((inv) => inv.roleId)),
  ];

  const [
    profile,
    requesterProfile,
    targetRoles,
    existingUsers,
    existingAllowListEntries,
    existingPendingInvites,
    proposalWithDecision,
    processInstanceForProfile,
  ] = await Promise.all([
    // Get the target profile details
    assertProfile(profileId),
    // Get the requester's profile for the inviter name
    assertProfile(requesterProfileId),
    // Get all target roles with their zone permissions (needed to detect
    // admin roles). Non-assignable system global roles resolve as nonexistent
    // and fail the invalid-role check below.
    db.query.accessRoles.findMany({
      where: {
        id: { in: uniqueRoleIds },
        RAW: (table) => assignableRoleFilter(table),
      },
      with: {
        zonePermissions: {
          with: { accessZone: true },
        },
      },
    }),
    // Get all users with their profile memberships for this profile
    db._query.users.findMany({
      where: (table, { inArray }) => inArray(table.email, normalizedEmails),
      with: {
        profileUsers: {
          where: (table, { eq }) => eq(table.profileId, profileId),
        },
      },
    }),
    // Get all existing allowList entries for these emails
    db.query.allowList.findMany({
      where: { email: { in: normalizedEmails } },
    }),
    // Get existing pending invites for this profile (acceptedOn is null = pending)
    db.query.profileInvites.findMany({
      where: {
        email: { in: normalizedEmails },
        profileId,
        acceptedOn: { isNull: true },
      },
    }),
    // Get the proposal with its decision profile for building the invite URL
    db.query.proposals.findFirst({
      where: { profileId },
      with: {
        processInstance: {
          with: { profile: true },
        },
      },
    }),
    // Check if this profile belongs directly to a process instance (decision-level invites)
    db.query.processInstances.findFirst({
      where: { profileId },
    }),
  ]);

  // Assert the requester may invite to this profile (profile admin or an
  // explicit decision-level invite permission). Throws on no membership.
  await assertProfileAccess({
    user,
    profileId,
    permissions: [
      { profile: permission.ADMIN },
      { decisions: decisionPermission.INVITE_MEMBERS },
    ],
    notMemberMessage:
      'User must be associated with this profile to send invites',
  });

  // Validate all roles exist
  const rolesById = new Map(targetRoles.map((r) => [r.id, r]));
  const invalidRoleIds = uniqueRoleIds.filter((id) => !rolesById.has(id));
  if (invalidRoleIds.length > 0) {
    throw new CommonError(
      `Invalid role(s) specified: ${invalidRoleIds.join(', ')}`,
    );
  }

  // Determine if emails should be sent immediately or queued.
  // Invites to draft processes are queued (notifiedAt=null) until publish,
  // UNLESS the role being assigned includes decisions: ADMIN.
  // Check both proposal-level (via proposal -> processInstance) and
  // decision-level (direct processInstance profile) relationships.
  const processInstance =
    proposalWithDecision?.processInstance ?? processInstanceForProfile;
  const isDraft = processInstance?.status === ProcessStatus.DRAFT;

  // Only needed when the process is in draft to determine which invites to queue
  const adminRoleIds = isDraft
    ? new Set(
        targetRoles
          .filter((role) =>
            role.zonePermissions.some(
              (zp) =>
                zp.accessZone.name === 'decisions' &&
                (zp.permission & permission.ADMIN) !== 0,
            ),
          )
          .map((role) => role.id),
      )
    : new Set<string>();

  const results = {
    successful: [] as string[],
    failed: [] as { email: string; reason: string }[],
    // Auth user IDs of existing users who were successfully invited (for cache invalidation)
    existingUserAuthIds: [] as string[],
  };

  // Compute repeated values once (same for every invitation)
  const inviterName = requesterProfile.name || user.email || 'A team member';
  const profileName = profile.name;
  const baseUrl = OPURLConfig('APP').ENV_URL;

  // Build the full invite URL for proposal profiles
  let inviteUrl = baseUrl;
  const decisionSlug = proposalWithDecision?.processInstance?.profile?.slug;
  if (profile.type === 'proposal' && decisionSlug) {
    inviteUrl = `${baseUrl}/decisions/${decisionSlug}/proposal/${profileId}/invite`;
  }

  const usersByEmail = new Map(
    existingUsers
      .filter(hasEmail)
      .map((user) => [user.email.toLowerCase(), user]),
  );

  // A membership row without roles is visibility-only (the per-process
  // anonymity choice) and grants no access, so it does not make its holder
  // "already a member": the invite must still be able to carry a role.
  const existingRowIds = existingUsers.flatMap((user) =>
    user.profileUsers.map((row) => row.id),
  );
  const roleCarryingRowIds = new Set(
    existingRowIds.length > 0
      ? (
          await db
            .select({ profileUserId: profileUserToAccessRoles.profileUserId })
            .from(profileUserToAccessRoles)
            .where(
              inArray(profileUserToAccessRoles.profileUserId, existingRowIds),
            )
        ).map((junction) => junction.profileUserId)
      : [],
  );
  const existingProfileUserAuthIds = new Set(
    existingUsers
      .filter((user) =>
        user.profileUsers.some((row) => roleCarryingRowIds.has(row.id)),
      )
      .map((user) => user.authUserId),
  );

  const allowListEmailsSet = new Set(
    existingAllowListEntries.map((entry) => entry.email.toLowerCase()),
  );

  const pendingInviteEmailsSet = new Set(
    existingPendingInvites.map((invite) => invite.email.toLowerCase()),
  );

  // Collect data for batch operations
  const allowListEntries: Array<{
    email: string;
    organizationId: null;
    metadata: null;
  }> = [];

  const preparedInvites: Array<{
    email: string;
    accessRoleId: string;
    inviteeProfileId?: string;
    authUserId?: string;
  }> = [];

  // Process each invitation - validate and collect data
  for (const invitation of normalizedInvitations) {
    const { email, roleId } = invitation;
    const existingUser = usersByEmail.get(email);
    const targetRole = rolesById.get(roleId);

    if (!targetRole) {
      continue;
    }

    // Check for pending invite (applies to both existing and new users)
    if (pendingInviteEmailsSet.has(email)) {
      results.failed.push({
        email,
        reason: 'User already has a pending invite to this profile',
      });
      continue;
    }

    // If existing user, check if already a member
    if (
      existingUser &&
      existingProfileUserAuthIds.has(existingUser.authUserId)
    ) {
      results.failed.push({
        email,
        reason: 'User is already a member of this profile',
      });
      continue;
    }

    // An existing account can come from a public process registration and
    // still be outside the network, so it needs an allowList entry too.
    if (!allowListEmailsSet.has(email)) {
      allowListEntries.push({
        email,
        organizationId: null,
        metadata: null,
      });
      // Mark as added to prevent duplicates within the same batch
      allowListEmailsSet.add(email);
    }

    preparedInvites.push({
      email,
      accessRoleId: targetRole.id,
      inviteeProfileId: existingUser?.profileId ?? undefined,
      authUserId: existingUser?.authUserId,
    });
  }

  // Commit the invite rows first, then notify outside the transaction.
  // event.send is an HTTPS POST to Inngest — running it inside a
  // db.transaction holds a pooled DB connection through the round-trip and
  // pins ~10 sockets platform-wide during an Inngest brownout. Rows have
  // notifiedAt=null until the Inngest workflow delivers, so a failed send
  // here leaves the invite ready to be picked up again (the draft-publish
  // flow re-emits queued invites; outside that, the caller can re-invite).
  if (preparedInvites.length > 0) {
    const insertedInvites = await db.transaction(async (tx) => {
      if (allowListEntries.length > 0) {
        await tx.insert(allowList).values(allowListEntries);
      }

      return tx
        .insert(profileInvites)
        .values(
          preparedInvites.map((inv) => ({
            email: inv.email,
            profileId,
            profileEntityType: profile.type,
            accessRoleId: inv.accessRoleId,
            invitedBy: requesterProfileId,
            inviteeProfileId: inv.inviteeProfileId,
            message: personalMessage,
          })),
        )
        .returning({ id: profileInvites.id });
    });

    await sendInviteNotifications({
      preparedInvites,
      insertedInviteIds: insertedInvites,
      isDraft,
      adminRoleIds,
      senderProfileId: requesterProfileId,
      inviterName,
      profileName,
      inviteUrl,
      personalMessage,
    });

    // Mark all as successful since transaction completed
    results.successful.push(...preparedInvites.map((inv) => inv.email));
    // Collect auth user IDs for existing users (for cache invalidation)
    results.existingUserAuthIds.push(
      ...preparedInvites
        .filter(
          (inv): inv is typeof inv & { authUserId: string } => !!inv.authUserId,
        )
        .map((inv) => inv.authUserId),
    );
  }

  const message = generateInviteResultMessage(
    results.successful.length,
    normalizedInvitations.length,
  );

  if (results.successful.length > 0) {
    waitUntil(
      trackAdminInvitedParticipants(
        user.id,
        profileId,
        results.successful.length,
        processInstance ? { process_id: processInstance.id } : undefined,
      ),
    );
  }

  return {
    success: results.successful.length > 0,
    message,
    processId: processInstance?.id ?? null,
    details: {
      successful: results.successful,
      failed: results.failed,
      existingUserAuthIds: results.existingUserAuthIds,
    },
  };
};
