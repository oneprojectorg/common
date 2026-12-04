import { trackAdminInvitedParticipants } from '@op/analytics';
import { GLOBAL_USER_IDS, OPURLConfig } from '@op/core';
import { db } from '@op/db/client';
import {
  ProcessStatus,
  type ProfileInviteMetadata,
  allowList,
  profileInvites,
} from '@op/db/schema';
import { Events, event } from '@op/events';
import { User } from '@op/supabase/lib';
import { waitUntil } from '@vercel/functions';
import { permission } from 'access-zones';
import { and, inArray, sql } from 'drizzle-orm';

import { excludeGlobalUsers } from '../../utils/db';
import { hasEmail } from '../../utils/email';
import { CommonError, ValidationError } from '../../utils/error';
import { assignableRoleFilter } from '../access';
import {
  type ProfileUserPermissions,
  profileUserPermissionsSchema,
} from '../access/schemas/profileUserPermissions';
import { assertProfile, assertProfileAccess } from '../assert';
import { decisionPermission } from '../decision/permissions';

type RoleInvitation = { email: string; roleId: string };

/**
 * One invitation: a role, or permissions granted to the new member directly
 * (zone name → bitfield) with no role. Exactly one of the two.
 */
type ProfileInvitation =
  | (RoleInvitation & { permissions?: undefined })
  | { email: string; roleId?: undefined; permissions: ProfileUserPermissions };

type InviteUsersToProfileResult = {
  success: boolean;
  message: string;
  processId: string | null;
  details: {
    successful: string[];
    failed: { email: string; reason: string }[];
    existingUserAuthIds: string[];
  };
};

type PreparedInvite = {
  email: string;
  accessRoleId: string | null;
  metadata: ProfileInviteMetadata | null;
  // A draft process sends this invite now instead of queueing it.
  grantsDecisionAdmin: boolean;
  inviteeProfileId?: string;
  authUserId?: string;
};

const PENDING_INVITE_REASON =
  'User already has a pending invite to this profile';

const hasAdminBit = (bits: number | undefined): boolean =>
  ((bits ?? 0) & permission.ADMIN) !== 0;

/**
 * Determines which invites should be notified immediately and sends the
 * Inngest event. Draft processes queue non-admin invites until publish.
 */
const sendInviteNotifications = async ({
  createdInvites,
  isDraft,
  senderProfileId,
  inviterName,
  profileName,
  inviteUrl,
  personalMessage,
}: {
  createdInvites: Array<{ inviteId: string; invite: PreparedInvite }>;
  isDraft: boolean;
  senderProfileId: string;
  inviterName: string;
  profileName: string;
  inviteUrl: string;
  personalMessage?: string;
}) => {
  const notifiedInvites = createdInvites.filter(
    ({ invite }) => !isDraft || invite.grantsDecisionAdmin,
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
        email: n.invite.email,
        authUserId: n.invite.authUserId,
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
 * Invite users to a profile, each with a role.
 *
 * @throws UnauthorizedError unless the requester is a profile admin or holds
 *   the decision-level invite permission.
 */
export const inviteUsersToProfile = async ({
  invitations,
  profileId,
  requesterProfileId,
  personalMessage,
  user,
}: {
  invitations: RoleInvitation[];
  profileId: string;
  requesterProfileId: string;
  personalMessage?: string;
  user: User;
}): Promise<InviteUsersToProfileResult> => {
  if (invitations.length === 0) {
    throw new CommonError('At least one invitation is required');
  }

  // Existence first, so a nonexistent profile is a 404 for every caller.
  await assertProfile(profileId);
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

  return createProfileInvites({
    // Only the role is forwarded: a requester who may invite must not choose
    // the bits a role-less invitation grants.
    invitations: invitations.map(({ email, roleId }) => ({ email, roleId })),
    profileId,
    requesterProfileId,
    personalMessage,
    user,
  });
};

/**
 * The invite writer behind {@link inviteUsersToProfile}: validates the
 * invitations, stores them, and notifies (a draft process queues the invites
 * that do not grant decisions admin).
 *
 * Makes NO access check, so never call it from a router: the calling service
 * authorizes the requester first.
 *
 * @throws ValidationError for an invitation with both or neither of roleId
 *   and permissions, a bitfield that is not a non-negative integer, or a zone
 *   name that does not exist.
 * @throws CommonError for a role that does not exist or cannot be assigned.
 */
export const createProfileInvites = async ({
  invitations,
  profileId,
  requesterProfileId,
  personalMessage,
  user,
}: {
  invitations: ProfileInvitation[];
  profileId: string;
  requesterProfileId: string;
  personalMessage?: string;
  user: User;
}): Promise<InviteUsersToProfileResult> => {
  if (invitations.length === 0) {
    throw new CommonError('At least one invitation is required');
  }

  const normalizedInvitations = invitations.map((inv) => {
    const email = inv.email.toLowerCase();
    // The union type cannot stop a caller from passing both or neither.
    if ((inv.roleId === undefined) === (inv.permissions === undefined)) {
      throw new ValidationError(
        'An invitation needs exactly one of a role or permissions',
      );
    }
    if (inv.roleId !== undefined) {
      return { email, roleId: inv.roleId };
    }
    const parsed = profileUserPermissionsSchema.safeParse(inv.permissions);
    if (!parsed.success) {
      throw new ValidationError(
        'permissions must map each zone name to a non-negative integer bitfield',
      );
    }
    return { email, permissions: parsed.data };
  });

  const normalizedEmails = normalizedInvitations.map((inv) => inv.email);
  const uniqueRoleIds = [
    ...new Set(
      normalizedInvitations.flatMap((inv) =>
        inv.roleId === undefined ? [] : [inv.roleId],
      ),
    ),
  ];
  const uniqueZoneNames = [
    ...new Set(
      normalizedInvitations.flatMap((inv) =>
        inv.permissions === undefined ? [] : Object.keys(inv.permissions),
      ),
    ),
  ];

  const [
    profile,
    requesterProfile,
    targetRoles,
    existingUsers,
    globalUsers,
    existingAllowListEntries,
    existingPendingInvites,
    proposalWithDecision,
    processInstanceForProfile,
    knownZones,
  ] = await Promise.all([
    // Get the target profile details
    assertProfile(profileId),
    // Get the requester's profile for the inviter name
    assertProfile(requesterProfileId),
    // Get all target roles with their zone permissions (needed to detect
    // admin roles). Non-assignable system global roles resolve as nonexistent
    // and fail the invalid-role check below.
    uniqueRoleIds.length > 0
      ? db.query.accessRoles.findMany({
          where: {
            id: { in: uniqueRoleIds },
            RAW: (table) => assignableRoleFilter(table),
          },
          with: {
            zonePermissions: {
              with: { accessZone: true },
            },
          },
        })
      : [],
    // Get all users with their profile memberships for this profile
    db._query.users.findMany({
      where: (table) =>
        and(
          inArray(table.email, normalizedEmails),
          excludeGlobalUsers(table.authUserId),
        ),
      with: {
        profileUsers: {
          where: (table, { eq }) => eq(table.profileId, profileId),
        },
      },
    }),
    // The global sentinel users (GLOBAL_USER_PUBLIC) among these emails.
    // Public access comes only from making a decision public, never an invite.
    db.query.users.findMany({
      where: {
        email: { in: normalizedEmails },
        authUserId: { in: [...GLOBAL_USER_IDS] },
      },
      columns: { email: true },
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
    // Zones named by role-less invitations
    uniqueZoneNames.length > 0
      ? db.query.accessZones.findMany({
          where: { name: { in: uniqueZoneNames } },
          columns: { name: true },
        })
      : [],
  ]);

  // Validate all roles exist
  const rolesById = new Map(targetRoles.map((r) => [r.id, r]));
  const invalidRoleIds = uniqueRoleIds.filter((id) => !rolesById.has(id));
  if (invalidRoleIds.length > 0) {
    throw new CommonError(
      `Invalid role(s) specified: ${invalidRoleIds.join(', ')}`,
    );
  }

  // Refused here as the permission writer refuses them on accept, so a bad
  // zone name fails the invite and not the invitee's accept.
  const knownZoneNames = new Set(knownZones.map((zone) => zone.name));
  const unknownZoneNames = uniqueZoneNames.filter(
    (name) => !knownZoneNames.has(name),
  );
  if (unknownZoneNames.length > 0) {
    throw new ValidationError(
      `permissions names unknown zone(s): ${unknownZoneNames.join(', ')}`,
    );
  }

  // Determine if emails should be sent immediately or queued.
  // Invites to draft processes are queued (notifiedAt=null) until publish,
  // UNLESS the role or the direct permissions include decisions: ADMIN.
  // Check both proposal-level (via proposal -> processInstance) and
  // decision-level (direct processInstance profile) relationships.
  const processInstance =
    proposalWithDecision?.processInstance ?? processInstanceForProfile;
  const isDraft = processInstance?.status === ProcessStatus.DRAFT;

  const adminRoleIds = new Set(
    targetRoles
      .filter((role) =>
        role.zonePermissions.some(
          (zp) =>
            zp.accessZone.name === 'decisions' && hasAdminBit(zp.permission),
        ),
      )
      .map((role) => role.id),
  );

  const results: InviteUsersToProfileResult['details'] = {
    successful: [],
    failed: [],
    // Auth user IDs of existing users who were successfully invited (for cache invalidation)
    existingUserAuthIds: [],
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

  const existingProfileUserAuthIds = new Set(
    existingUsers
      .filter((user) => user.profileUsers.length > 0)
      .map((user) => user.authUserId),
  );

  const globalUserEmailsSet = new Set(
    globalUsers.filter(hasEmail).map((user) => user.email.toLowerCase()),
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

  const preparedInvites: PreparedInvite[] = [];

  // Process each invitation - validate and collect data
  for (const invitation of normalizedInvitations) {
    const { email } = invitation;
    const existingUser = usersByEmail.get(email);

    if (globalUserEmailsSet.has(email)) {
      results.failed.push({
        email,
        reason: 'This account cannot be invited',
      });
      continue;
    }

    // Check for pending invite (applies to both existing and new users)
    if (pendingInviteEmailsSet.has(email)) {
      results.failed.push({
        email,
        reason: PENDING_INVITE_REASON,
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
      ...(invitation.roleId === undefined
        ? {
            accessRoleId: null,
            metadata: { permissions: invitation.permissions },
            grantsDecisionAdmin: hasAdminBit(invitation.permissions.decisions),
          }
        : {
            accessRoleId: invitation.roleId,
            metadata: null,
            grantsDecisionAdmin: adminRoleIds.has(invitation.roleId),
          }),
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

      // A concurrent call can store the same pending invite after the read
      // above, so the pending-invite unique index decides, not that read.
      return tx
        .insert(profileInvites)
        .values(
          preparedInvites.map((inv) => ({
            email: inv.email,
            profileId,
            profileEntityType: profile.type,
            accessRoleId: inv.accessRoleId,
            metadata: inv.metadata,
            invitedBy: requesterProfileId,
            inviteeProfileId: inv.inviteeProfileId,
            message: personalMessage,
          })),
        )
        .onConflictDoNothing({
          target: [profileInvites.email, profileInvites.profileId],
          where: sql`accepted_on IS NULL`,
        })
        .returning({ id: profileInvites.id, email: profileInvites.email });
    });

    const insertedInviteIdsByEmail = new Map(
      insertedInvites.map((invite) => [invite.email, invite.id]),
    );
    const createdInvites: Array<{ inviteId: string; invite: PreparedInvite }> =
      [];
    for (const invite of preparedInvites) {
      const inviteId = insertedInviteIdsByEmail.get(invite.email);
      if (inviteId === undefined) {
        results.failed.push({
          email: invite.email,
          reason: PENDING_INVITE_REASON,
        });
        continue;
      }
      // An email repeated in one call is stored once.
      insertedInviteIdsByEmail.delete(invite.email);
      createdInvites.push({ inviteId, invite });
    }

    await sendInviteNotifications({
      createdInvites,
      isDraft,
      senderProfileId: requesterProfileId,
      inviterName,
      profileName,
      inviteUrl,
      personalMessage,
    });

    results.successful.push(
      ...createdInvites.map(({ invite }) => invite.email),
    );
    // Collect auth user IDs for existing users (for cache invalidation)
    results.existingUserAuthIds.push(
      ...createdInvites.flatMap(({ invite }) =>
        invite.authUserId ? [invite.authUserId] : [],
      ),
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
    details: results,
  };
};
