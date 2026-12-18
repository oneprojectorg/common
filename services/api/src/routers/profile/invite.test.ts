import {
  decisionPermission,
  setProcessVisibility,
  updateProfileUserPermissions,
} from '@op/common';
import {
  TestDecisionsDataManager,
  TestProfileUserDataManager,
  setAnonymousParticipation,
} from '@op/common/testing';
import { db } from '@op/db/client';
import {
  EntityType,
  ProcessStatus,
  accessRolePermissionsOnAccessZones,
  accessRoles,
  allowList,
  profileInvites,
  profileUserToAccessRoles,
} from '@op/db/schema';
import { ROLES } from '@op/db/seedData/accessControl';
import { event } from '@op/events';
import { permission } from 'access-zones';
import { eq } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vitest';

import {
  createIsolatedSession,
  createTestContextWithSession,
} from '../../test/supabase-utils';
import { createCallerFactory } from '../../trpcFactory';
import { acceptInviteRouter } from './acceptInvite';
import { inviteProfileUserRouter } from './invite';

describe.concurrent('Profile Invite Integration Tests', () => {
  const createCaller = createCallerFactory(inviteProfileUserRouter);
  const createAcceptCaller = createCallerFactory(acceptInviteRouter);

  it('should create a pending invite for existing user (not add them directly)', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { profile, adminUser } = await testData.createProfile({
      users: { admin: 1 },
    });

    // Create a standalone user to be invited
    const standaloneUser = await testData.createStandaloneUser();
    testData.trackProfileInvite(standaloneUser.email, profile.id);

    const { session } = await createIsolatedSession(adminUser.email);
    const caller = createCaller(await createTestContextWithSession(session));

    const result = await caller.invite({
      invitations: [{ email: standaloneUser.email, roleId: ROLES.MEMBER.id }],
      profileId: profile.id,
    });

    // Verify result
    expect(result.success).toBe(true);
    expect(result.details.successful).toContain(
      standaloneUser.email.toLowerCase(),
    );
    expect(result.details.failed).toHaveLength(0);

    // Verify profile_invites record was created
    const invite = await db.query.profileInvites.findFirst({
      where: {
        profileId: profile.id,
        email: standaloneUser.email.toLowerCase(),
        acceptedOn: { isNull: true },
      },
    });

    expect(invite).toBeDefined();
    expect(invite?.accessRoleId).toBe(ROLES.MEMBER.id);

    // Verify user was NOT added to profileUsers directly
    const profileUser = await db.query.profileUsers.findFirst({
      where: {
        profileId: profile.id,
        email: standaloneUser.email.toLowerCase(),
      },
    });

    expect(profileUser).toBeUndefined();
  });

  it('should fail when user is already a member of the profile', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { profile, adminUser, memberUsers } = await testData.createProfile({
      users: { admin: 1, member: 1 },
    });

    const memberUser = memberUsers[0];
    if (!memberUser) {
      throw new Error('Expected memberUser to be defined');
    }

    const { session } = await createIsolatedSession(adminUser.email);
    const caller = createCaller(await createTestContextWithSession(session));

    const result = await caller.invite({
      invitations: [{ email: memberUser.email, roleId: ROLES.MEMBER.id }],
      profileId: profile.id,
    });

    // Should fail because user is already a member
    expect(result.success).toBe(false);
    expect(result.details.successful).toHaveLength(0);
    expect(result.details.failed).toHaveLength(1);
    expect(result.details.failed[0]?.reason).toContain('already a member');
  });

  it('invites an anonymous member like anyone else and grants the role once they show their name', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });
    const instance = setup.instance.instance;
    if (!instance.profileId) {
      throw new Error('Test setup created an instance without a profile');
    }
    const member = await testData.createMemberUser({
      organization: { id: setup.organization.id },
      instanceProfileIds: [instance.profileId],
    });
    await setAnonymousParticipation(instance.id);
    await setProcessVisibility({
      input: { processInstanceId: instance.id, isAnonymous: true },
      user: member.user,
    });

    const { session } = await createIsolatedSession(setup.userEmail);
    const caller = createCaller(await createTestContextWithSession(session));
    const result = await caller.invite({
      invitations: [{ email: member.email, roleId: ROLES.ADMIN.id }],
      profileId: instance.profileId,
    });

    expect(result.details).toMatchObject({
      successful: [member.email],
      failed: [],
    });
    expect(JSON.stringify(result).toLowerCase()).not.toContain('anonym');

    const invite = await db.query.profileInvites.findFirst({
      where: { profileId: instance.profileId, email: member.email },
    });
    if (!invite) {
      throw new Error('Expected an invite row for the anonymous member');
    }
    const { session: memberSession } = await createIsolatedSession(
      member.email,
    );
    const acceptCaller = createAcceptCaller(
      await createTestContextWithSession(memberSession),
    );
    const instanceProfileId = instance.profileId;
    const heldRoles = async () =>
      (
        await db.query.profileUsers.findMany({
          where: {
            profileId: instanceProfileId,
            authUserId: member.authUserId,
          },
          with: { roles: true },
        })
      ).flatMap((membership) =>
        membership.roles.map((role) => role.accessRoleId),
      );

    await expect(
      acceptCaller.acceptInvite({ inviteId: invite.id }),
    ).rejects.toMatchObject({ cause: { name: 'PreconditionFailedError' } });
    expect(await heldRoles()).not.toContain(ROLES.ADMIN.id);
    expect(
      (
        await db.query.profileInvites.findFirst({
          where: { id: invite.id },
          columns: { acceptedOn: true },
        })
      )?.acceptedOn,
    ).toBeNull();

    await setProcessVisibility({
      input: { processInstanceId: instance.id, isAnonymous: false },
      user: member.user,
    });
    await acceptCaller.acceptInvite({ inviteId: invite.id });

    expect(await heldRoles()).toContain(ROLES.ADMIN.id);
  });

  it('keeps the permissions an existing member holds when they accept a permissions invite', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });
    const instanceProfileId = setup.instance.instance.profileId;
    if (!instanceProfileId) {
      throw new Error('Test setup created an instance without a profile');
    }
    const member = await testData.createMemberUser({
      organization: { id: setup.organization.id },
      instanceProfileIds: [instanceProfileId],
    });
    const membership = await db.query.profileUsers.findFirst({
      where: { profileId: instanceProfileId, authUserId: member.authUserId },
      columns: { id: true },
    });
    if (!membership) {
      throw new Error('Test setup created no membership row');
    }
    await updateProfileUserPermissions({
      user: setup.user,
      profileUserId: membership.id,
      permissions: { decisions: permission.ADMIN },
    });
    const inviter = await db.query.users.findFirst({
      where: { authUserId: setup.user.id },
      columns: { profileId: true },
    });
    if (!inviter?.profileId) {
      throw new Error('Test setup created an admin without a profile');
    }
    const [invite] = await db
      .insert(profileInvites)
      .values({
        email: member.email,
        profileId: instanceProfileId,
        profileEntityType: EntityType.DECISION,
        accessRoleId: null,
        invitedBy: inviter.profileId,
        metadata: {
          permissions: { decisions: permission.READ },
          forExistingMember: true,
        },
      })
      .returning();
    if (!invite) {
      throw new Error('Failed to create invite');
    }

    const { session } = await createIsolatedSession(member.email);
    const acceptCaller = createAcceptCaller(
      await createTestContextWithSession(session),
    );
    await acceptCaller.acceptInvite({ inviteId: invite.id });

    const stored = await db.query.profileUsers.findFirst({
      where: { id: membership.id },
      with: {
        zonePermissions: { with: { accessZone: { columns: { name: true } } } },
      },
    });
    const decisions = stored?.zonePermissions.find(
      (row) => row.accessZone.name === 'decisions',
    )?.permission;
    expect(decisions).toBe(permission.ADMIN | permission.READ);
  });

  it('refuses a role invite for a non-member who is anonymous in the process', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });
    const instance = setup.instance.instance;
    const instanceProfileId = instance.profileId;
    if (!instanceProfileId) {
      throw new Error('Test setup created an instance without a profile');
    }
    const orgMember = await testData.createMemberUser({
      organization: { id: setup.organization.id },
    });
    await setAnonymousParticipation(instance.id);
    await setProcessVisibility({
      input: { processInstanceId: instance.id, isAnonymous: true },
      user: orgMember.user,
    });

    const { session } = await createIsolatedSession(setup.userEmail);
    const caller = createCaller(await createTestContextWithSession(session));
    await caller.invite({
      invitations: [{ email: orgMember.email, roleId: ROLES.ADMIN.id }],
      profileId: instanceProfileId,
    });
    const invite = await db.query.profileInvites.findFirst({
      where: { profileId: instanceProfileId, email: orgMember.email },
    });
    if (!invite) {
      throw new Error('Expected an invite row for the org member');
    }
    const { session: memberSession } = await createIsolatedSession(
      orgMember.email,
    );
    const acceptCaller = createAcceptCaller(
      await createTestContextWithSession(memberSession),
    );

    await expect(
      acceptCaller.acceptInvite({ inviteId: invite.id }),
    ).rejects.toMatchObject({ cause: { name: 'PreconditionFailedError' } });
    expect(
      await db.query.profileUsers.findMany({
        where: {
          profileId: instanceProfileId,
          authUserId: orgMember.authUserId,
        },
      }),
    ).toEqual([]);
  });

  it('should create invite for new email and add to allowList', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { profile, adminUser } = await testData.createProfile({
      users: { admin: 1 },
    });

    // Generate a new email that doesn't exist in the system
    const newEmail = `new-invite-user-${task.id}@oneproject.org`;
    testData.trackAllowListEmail(newEmail);
    testData.trackProfileInvite(newEmail, profile.id);

    const { session } = await createIsolatedSession(adminUser.email);
    const caller = createCaller(await createTestContextWithSession(session));

    const result = await caller.invite({
      invitations: [{ email: newEmail, roleId: ROLES.MEMBER.id }],
      profileId: profile.id,
    });

    expect(result.success).toBe(true);
    expect(result.details.successful).toContain(newEmail.toLowerCase());

    // Verify the allowList entry was created (for new users who need to sign up)
    const allowListEntry = await db.query.allowList.findFirst({
      where: { email: newEmail.toLowerCase() },
    });

    expect(allowListEntry).toBeDefined();

    // Verify profile_invites record was created
    const invite = await db.query.profileInvites.findFirst({
      where: {
        profileId: profile.id,
        email: newEmail.toLowerCase(),
        acceptedOn: { isNull: true },
      },
    });

    expect(invite).toBeDefined();
    expect(invite?.accessRoleId).toBe(ROLES.MEMBER.id);
  });

  it('should fail when user already has a pending invite', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { profile, adminUser } = await testData.createProfile({
      users: { admin: 1 },
    });

    // Create a standalone user to be invited
    const standaloneUser = await testData.createStandaloneUser();
    testData.trackProfileInvite(standaloneUser.email, profile.id);

    const { session } = await createIsolatedSession(adminUser.email);
    const caller = createCaller(await createTestContextWithSession(session));

    // First invite should succeed
    const firstResult = await caller.invite({
      invitations: [{ email: standaloneUser.email, roleId: ROLES.MEMBER.id }],
      profileId: profile.id,
    });

    expect(firstResult.success).toBe(true);

    // Second invite should fail
    const secondResult = await caller.invite({
      invitations: [{ email: standaloneUser.email, roleId: ROLES.MEMBER.id }],
      profileId: profile.id,
    });

    expect(secondResult.success).toBe(false);
    expect(secondResult.details.failed).toHaveLength(1);
    expect(secondResult.details.failed[0]?.reason).toContain(
      'already has a pending invite',
    );
  });

  it('lets an invited existing account outside the network accept the invite', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { profile, adminUser } = await testData.createProfile({
      users: { admin: 1 },
    });

    const standaloneUser = await testData.createStandaloneUser('example.com');
    const email = standaloneUser.email.toLowerCase();
    testData.trackProfileInvite(email, profile.id);
    testData.trackAllowListEmail(email);

    const { session } = await createIsolatedSession(adminUser.email);
    const caller = createCaller(await createTestContextWithSession(session));

    await caller.invite({
      invitations: [{ email: standaloneUser.email, roleId: ROLES.MEMBER.id }],
      profileId: profile.id,
    });

    const invite = await db.query.profileInvites.findFirst({
      where: { email, profileId: profile.id },
    });

    if (!invite) {
      throw new Error('Expected the invite to exist');
    }

    const { session: inviteeSession } = await createIsolatedSession(
      standaloneUser.email,
    );
    const acceptCaller = createAcceptCaller(
      await createTestContextWithSession(inviteeSession),
    );

    const result = await acceptCaller.acceptInvite({ inviteId: invite.id });

    expect(result.profileId).toBe(profile.id);

    const profileUser = await db.query.profileUsers.findFirst({
      where: { profileId: profile.id, authUserId: standaloneUser.authUserId },
    });

    expect(profileUser).toBeDefined();

    const allowListEntry = await db.query.allowList.findFirst({
      where: { email },
    });

    expect(allowListEntry).toBeDefined();
  });

  it('does not duplicate an allow-list row for an existing account already on it', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { profile, adminUser } = await testData.createProfile({
      users: { admin: 1 },
    });

    const standaloneUser = await testData.createStandaloneUser('example.com');
    const email = standaloneUser.email.toLowerCase();
    testData.trackProfileInvite(email, profile.id);
    await db.insert(allowList).values({ email });

    const { session } = await createIsolatedSession(adminUser.email);
    const caller = createCaller(await createTestContextWithSession(session));

    await caller.invite({
      invitations: [{ email: standaloneUser.email, roleId: ROLES.MEMBER.id }],
      profileId: profile.id,
    });

    const allowListEntries = await db.query.allowList.findMany({
      where: { email },
    });

    expect(allowListEntries).toHaveLength(1);
  });

  it('should handle multiple invitations with mixed results', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { profile, adminUser, memberUsers } = await testData.createProfile({
      users: { admin: 1, member: 1 },
    });

    const memberUser = memberUsers[0];
    if (!memberUser) {
      throw new Error('Expected memberUser to be defined');
    }

    // Create a standalone user to be invited
    const standaloneUser = await testData.createStandaloneUser();
    testData.trackProfileInvite(standaloneUser.email, profile.id);

    // Generate a new email that doesn't exist
    const newEmail = `new-multi-${task.id}@oneproject.org`;
    testData.trackAllowListEmail(newEmail);
    testData.trackProfileInvite(newEmail, profile.id);

    const { session } = await createIsolatedSession(adminUser.email);
    const caller = createCaller(await createTestContextWithSession(session));

    const result = await caller.invite({
      invitations: [
        { email: standaloneUser.email, roleId: ROLES.MEMBER.id }, // Should succeed
        { email: memberUser.email, roleId: ROLES.MEMBER.id }, // Should fail - already a member
        { email: newEmail, roleId: ROLES.MEMBER.id }, // Should succeed
      ],
      profileId: profile.id,
    });

    // 2 successful, 1 failed
    expect(result.success).toBe(true);
    expect(result.details.successful).toHaveLength(2);
    expect(result.details.successful).toContain(
      standaloneUser.email.toLowerCase(),
    );
    expect(result.details.successful).toContain(newEmail.toLowerCase());
    expect(result.details.failed).toHaveLength(1);
    expect(result.details.failed[0]?.email).toBe(
      memberUser.email.toLowerCase(),
    );
    expect(result.details.failed[0]?.reason).toContain('already a member');
  });

  it('should support batch input with per-user role assignment', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { profile, adminUser } = await testData.createProfile({
      users: { admin: 1 },
    });

    // Create two standalone users to be invited
    const user1 = await testData.createStandaloneUser();
    const user2 = await testData.createStandaloneUser();
    testData.trackProfileInvite(user1.email, profile.id);
    testData.trackProfileInvite(user2.email, profile.id);

    const { session } = await createIsolatedSession(adminUser.email);
    const caller = createCaller(await createTestContextWithSession(session));

    // Use batch format: user1 as ADMIN, user2 as MEMBER
    const result = await caller.invite({
      invitations: [
        { email: user1.email, roleId: ROLES.ADMIN.id },
        { email: user2.email, roleId: ROLES.MEMBER.id },
      ],
      profileId: profile.id,
    });

    expect(result.success).toBe(true);
    expect(result.details.successful).toHaveLength(2);
    expect(result.details.successful).toContain(user1.email.toLowerCase());
    expect(result.details.successful).toContain(user2.email.toLowerCase());

    // Verify each invite was created with the correct role
    const invite1 = await db.query.profileInvites.findFirst({
      where: {
        profileId: profile.id,
        email: user1.email.toLowerCase(),
        acceptedOn: { isNull: true },
      },
    });

    const invite2 = await db.query.profileInvites.findFirst({
      where: {
        profileId: profile.id,
        email: user2.email.toLowerCase(),
        acceptedOn: { isNull: true },
      },
    });

    expect(invite1).toBeDefined();
    expect(invite1?.accessRoleId).toBe(ROLES.ADMIN.id);

    expect(invite2).toBeDefined();
    expect(invite2?.accessRoleId).toBe(ROLES.MEMBER.id);
  });

  it('should fail with empty invitations array', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { profile, adminUser } = await testData.createProfile({
      users: { admin: 1 },
    });

    const { session } = await createIsolatedSession(adminUser.email);
    const caller = createCaller(await createTestContextWithSession(session));

    await expect(
      caller.invite({
        invitations: [],
        profileId: profile.id,
      }),
    ).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
  });

  it('should fail with invalid roleId', async ({ task, onTestFinished }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { profile, adminUser } = await testData.createProfile({
      users: { admin: 1 },
    });

    const standaloneUser = await testData.createStandaloneUser();

    const { session } = await createIsolatedSession(adminUser.email);
    const caller = createCaller(await createTestContextWithSession(session));

    const invalidRoleId = '00000000-0000-0000-0000-000000000000';

    await expect(
      caller.invite({
        invitations: [{ email: standaloneUser.email, roleId: invalidRoleId }],
        profileId: profile.id,
      }),
    ).rejects.toMatchObject({
      cause: { name: 'CommonError' },
    });
  });

  it('should fail when inviting with a non-assignable system global role', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { profile, adminUser } = await testData.createProfile({
      users: { admin: 1 },
    });

    const standaloneUser = await testData.createStandaloneUser();

    // A global role outside EXPOSABLE_GLOBAL_ROLE_NAMES — stands in for system
    // roles like the global Public role, which are never granted by hand.
    const [systemRole] = await db
      .insert(accessRoles)
      .values({
        name: `System Role ${task.id}`,
        profileId: null,
      })
      .returning();

    onTestFinished(async () => {
      if (systemRole) {
        await db.delete(accessRoles).where(eq(accessRoles.id, systemRole.id));
      }
    });

    const { session } = await createIsolatedSession(adminUser.email);
    const caller = createCaller(await createTestContextWithSession(session));

    await expect(
      caller.invite({
        invitations: [{ email: standaloneUser.email, roleId: systemRole!.id }],
        profileId: profile.id,
      }),
    ).rejects.toMatchObject({
      cause: { name: 'CommonError' },
    });
  });

  it('should fail when user is not associated with the profile', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    // Create a profile but we'll use a different user to call invite
    const { profile } = await testData.createProfile({
      users: { admin: 1 },
    });

    // Create a standalone user who is NOT a member of the profile
    const outsideUser = await testData.createStandaloneUser();
    const targetUser = await testData.createStandaloneUser();

    const { session } = await createIsolatedSession(outsideUser.email);
    const caller = createCaller(await createTestContextWithSession(session));

    await expect(
      caller.invite({
        invitations: [{ email: targetUser.email, roleId: ROLES.MEMBER.id }],
        profileId: profile.id,
      }),
    ).rejects.toMatchObject({
      cause: { name: 'UnauthorizedError' },
    });
  });

  it('should fail when user lacks ADMIN and INVITE_MEMBERS permissions', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { profile, memberUsers } = await testData.createProfile({
      users: { admin: 1, member: 1 },
    });

    const memberUser = memberUsers[0];
    if (!memberUser) {
      throw new Error('Expected memberUser to be defined');
    }

    const targetUser = await testData.createStandaloneUser();

    // Login as member (not admin, no INVITE_MEMBERS decision capability)
    const { session } = await createIsolatedSession(memberUser.email);
    const caller = createCaller(await createTestContextWithSession(session));

    await expect(
      caller.invite({
        invitations: [{ email: targetUser.email, roleId: ROLES.MEMBER.id }],
        profileId: profile.id,
      }),
    ).rejects.toMatchObject({
      cause: { name: 'UnauthorizedError' },
    });
  });

  it('should allow user with INVITE_MEMBERS decision capability to invite', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { profile, memberUsers } = await testData.createProfile({
      users: { admin: 1, member: 1 },
    });

    const memberUser = memberUsers[0];
    if (!memberUser) {
      throw new Error('Expected memberUser to be defined');
    }

    // Create a custom role with INVITE_MEMBERS decision capability
    const [inviterRole] = await db
      .insert(accessRoles)
      .values({
        name: `Inviter Role ${task.id}`,
        description: 'Can invite members via decision capability',
        profileId: profile.id,
      })
      .returning();

    onTestFinished(async () => {
      if (inviterRole) {
        await db.delete(accessRoles).where(eq(accessRoles.id, inviterRole.id));
      }
    });

    // Set INVITE_MEMBERS decision bit on the decisions zone for this role
    const decisionsZone = await db.query.accessZones.findFirst({
      where: { name: 'decisions' },
    });

    if (!decisionsZone) {
      throw new Error('Decisions zone not found');
    }

    await db.insert(accessRolePermissionsOnAccessZones).values({
      accessRoleId: inviterRole!.id,
      accessZoneId: decisionsZone.id,
      permission: decisionPermission.INVITE_MEMBERS,
    });

    // Assign this role to the member user's profile user
    await db.insert(profileUserToAccessRoles).values({
      profileUserId: memberUser.profileUserId,
      accessRoleId: inviterRole!.id,
    });

    // Create a standalone user to be invited
    const targetUser = await testData.createStandaloneUser();
    testData.trackProfileInvite(targetUser.email, profile.id);

    // Login as the member user (who now has INVITE_MEMBERS capability)
    const { session } = await createIsolatedSession(memberUser.email);
    const caller = createCaller(await createTestContextWithSession(session));

    const result = await caller.invite({
      invitations: [{ email: targetUser.email, roleId: ROLES.MEMBER.id }],
      profileId: profile.id,
    });

    expect(result.success).toBe(true);
    expect(result.details.successful).toContain(targetUser.email.toLowerCase());
  });

  // This test clears the global event.send mock, so it must run sequentially
  // to avoid race conditions with other tests
  it(
    'should pass personalMessage to the event',
    { concurrent: false },
    async ({ task, onTestFinished }) => {
      const testData = new TestProfileUserDataManager(task.id, onTestFinished);
      const { profile, adminUser } = await testData.createProfile({
        users: { admin: 1 },
      });

      const standaloneUser = await testData.createStandaloneUser();
      testData.trackProfileInvite(standaloneUser.email, profile.id);

      const { session } = await createIsolatedSession(adminUser.email);
      const caller = createCaller(await createTestContextWithSession(session));

      const personalMessage = 'Welcome to our team!';

      // Clear previous mock calls
      vi.mocked(event.send).mockClear();

      const result = await caller.invite({
        invitations: [{ email: standaloneUser.email, roleId: ROLES.MEMBER.id }],
        profileId: profile.id,
        personalMessage,
      });

      expect(result.success).toBe(true);

      // Verify event.send was called with the personalMessage
      expect(event.send).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            invitations: expect.arrayContaining([
              expect.objectContaining({
                email: standaloneUser.email.toLowerCase(),
                personalMessage,
              }),
            ]),
          }),
        }),
      );
    },
  );

  it('should fail with invalid profileId', async ({ task, onTestFinished }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    // Create a profile just to get an admin user with a session
    const { adminUser } = await testData.createProfile({
      users: { admin: 1 },
    });

    const standaloneUser = await testData.createStandaloneUser();

    const { session } = await createIsolatedSession(adminUser.email);
    const caller = createCaller(await createTestContextWithSession(session));

    const invalidProfileId = '00000000-0000-0000-0000-000000000000';

    await expect(
      caller.invite({
        invitations: [{ email: standaloneUser.email, roleId: ROLES.MEMBER.id }],
        profileId: invalidProfileId,
      }),
    ).rejects.toMatchObject({
      cause: { name: 'NotFoundError' },
    });
  });

  it('should not duplicate allowList entry for new user already on allowList', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { profile, adminUser } = await testData.createProfile({
      users: { admin: 1 },
    });

    // Create a new email and manually add to allowList first
    const newEmail = `pre-allowed-${task.id}@oneproject.org`;
    testData.trackAllowListEmail(newEmail);
    testData.trackProfileInvite(newEmail, profile.id);

    // Pre-add to allowList
    await db.insert(allowList).values({
      email: newEmail.toLowerCase(),
      organizationId: null,
      metadata: null,
    });

    const { session } = await createIsolatedSession(adminUser.email);
    const caller = createCaller(await createTestContextWithSession(session));

    // Invite should succeed without duplicating allowList entry
    const result = await caller.invite({
      invitations: [{ email: newEmail, roleId: ROLES.MEMBER.id }],
      profileId: profile.id,
    });

    expect(result.success).toBe(true);
    expect(result.details.successful).toContain(newEmail.toLowerCase());

    // Verify only one allowList entry exists (no duplicate)
    const allowListEntries = await db.query.allowList.findMany({
      where: { email: newEmail.toLowerCase() },
    });

    expect(allowListEntries).toHaveLength(1);
  });

  it('should return existingUserAuthIds for cache invalidation', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { profile, adminUser } = await testData.createProfile({
      users: { admin: 1 },
    });

    // Create a standalone user (existing in the system but not in profile)
    const existingUser = await testData.createStandaloneUser();
    testData.trackProfileInvite(existingUser.email, profile.id);

    // Create a new email (doesn't exist in system)
    const newEmail = `new-user-${task.id}@oneproject.org`;
    testData.trackAllowListEmail(newEmail);
    testData.trackProfileInvite(newEmail, profile.id);

    const { session } = await createIsolatedSession(adminUser.email);
    const caller = createCaller(await createTestContextWithSession(session));

    const result = await caller.invite({
      invitations: [
        { email: existingUser.email, roleId: ROLES.MEMBER.id },
        { email: newEmail, roleId: ROLES.MEMBER.id },
      ],
      profileId: profile.id,
    });

    expect(result.success).toBe(true);
    expect(result.details.successful).toHaveLength(2);

    // existingUserAuthIds should only contain the existing user's authUserId
    expect(result.details.existingUserAuthIds).toHaveLength(1);
    expect(result.details.existingUserAuthIds[0]).toBe(existingUser.authUserId);
  });

  // This test modifies the global event.send mock, so it must run sequentially
  // to avoid race conditions with other tests
  it(
    'should commit invite rows when event.send fails (no rollback)',
    { concurrent: false },
    async ({ task, onTestFinished }) => {
      const testData = new TestProfileUserDataManager(task.id, onTestFinished);
      const { profile, adminUser } = await testData.createProfile({
        users: { admin: 1 },
      });

      // Create a new email that doesn't exist in the system
      const newEmail = `rollback-test-${task.id}@oneproject.org`;
      testData.trackAllowListEmail(newEmail);
      testData.trackProfileInvite(newEmail, profile.id);

      const { session } = await createIsolatedSession(adminUser.email);
      const caller = createCaller(await createTestContextWithSession(session));

      // Mock event.send to throw an error for this test only. event.send runs
      // OUTSIDE the db.transaction (the bug-fix from ONE-40 finding #28 — see
      // inviteUsersToProfile.ts), so the inserts are already committed when
      // this throws.
      vi.mocked(event.send).mockImplementationOnce(() => {
        throw new Error('Event send failed');
      });

      await expect(
        caller.invite({
          invitations: [{ email: newEmail, roleId: ROLES.MEMBER.id }],
          profileId: profile.id,
        }),
      ).rejects.toThrow('Event send failed');

      // Restore the mock to default behavior
      vi.mocked(event.send).mockResolvedValue({ ids: ['mock-event-id'] });

      // The invite row was committed before event.send ran. notifiedAt stays
      // null until the Inngest workflow delivers (the existing idempotency
      // gate), so a retried event.send won't re-send to already-notified rows.
      const invite = await db.query.profileInvites.findFirst({
        where: {
          profileId: profile.id,
          email: newEmail.toLowerCase(),
        },
      });

      expect(invite).toBeDefined();
      expect(invite?.notifiedAt).toBeNull();

      // The allowList entry was committed in the same transaction as the
      // invite row, so it also persists.
      const allowListEntry = await db.query.allowList.findFirst({
        where: { email: newEmail.toLowerCase() },
      });

      expect(allowListEntry).toBeDefined();
    },
  );

  it('stores one invite for an email repeated in the same batch and reports the repeat as failed', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { profile, adminUser } = await testData.createProfile({
      users: { admin: 1 },
    });

    const standaloneUser = await testData.createStandaloneUser();
    testData.trackProfileInvite(standaloneUser.email, profile.id);

    const { session } = await createIsolatedSession(adminUser.email);
    const caller = createCaller(await createTestContextWithSession(session));

    const result = await caller.invite({
      invitations: [
        { email: standaloneUser.email, roleId: ROLES.MEMBER.id },
        { email: standaloneUser.email, roleId: ROLES.ADMIN.id },
      ],
      profileId: profile.id,
    });

    expect(result.details.successful).toEqual([
      standaloneUser.email.toLowerCase(),
    ]);
    expect(result.details.failed).toEqual([
      {
        email: standaloneUser.email.toLowerCase(),
        reason: 'User already has a pending invite to this profile',
      },
    ]);

    const invites = await db.query.profileInvites.findMany({
      where: {
        profileId: profile.id,
        email: standaloneUser.email.toLowerCase(),
        acceptedOn: { isNull: true },
      },
    });

    expect(invites).toHaveLength(1);
    expect(invites[0]?.accessRoleId).toBe(ROLES.MEMBER.id);
  });

  it('stores one pending invite when two calls invite the same person at once', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { profile, adminUser } = await testData.createProfile({
      users: { admin: 1 },
    });

    const standaloneUser = await testData.createStandaloneUser();
    testData.trackProfileInvite(standaloneUser.email, profile.id);

    const { session } = await createIsolatedSession(adminUser.email);
    const caller = createCaller(await createTestContextWithSession(session));
    const input = {
      invitations: [{ email: standaloneUser.email, roleId: ROLES.MEMBER.id }],
      profileId: profile.id,
    };

    const results = await Promise.all([
      caller.invite(input),
      caller.invite(input),
    ]);

    expect(results.flatMap((result) => result.details.successful)).toHaveLength(
      1,
    );
    expect(results.flatMap((result) => result.details.failed)).toEqual([
      {
        email: standaloneUser.email.toLowerCase(),
        reason: 'User already has a pending invite to this profile',
      },
    ]);

    const invites = await db.query.profileInvites.findMany({
      where: {
        profileId: profile.id,
        email: standaloneUser.email.toLowerCase(),
        acceptedOn: { isNull: true },
      },
    });
    expect(invites).toHaveLength(1);
  });

  it('should normalize mixed case emails to lowercase', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { profile, adminUser } = await testData.createProfile({
      users: { admin: 1 },
    });

    // Use mixed case email
    const mixedCaseEmail = `Test.User.${task.id}@OneProject.ORG`;
    const normalizedEmail = mixedCaseEmail.toLowerCase();
    testData.trackAllowListEmail(normalizedEmail);
    testData.trackProfileInvite(normalizedEmail, profile.id);

    const { session } = await createIsolatedSession(adminUser.email);
    const caller = createCaller(await createTestContextWithSession(session));

    const result = await caller.invite({
      invitations: [{ email: mixedCaseEmail, roleId: ROLES.MEMBER.id }],
      profileId: profile.id,
    });

    expect(result.success).toBe(true);
    // Verify the returned successful email is lowercase
    expect(result.details.successful).toContain(normalizedEmail);
    expect(result.details.successful).not.toContain(mixedCaseEmail);

    // Verify the database record uses lowercase
    const invite = await db.query.profileInvites.findFirst({
      where: {
        profileId: profile.id,
        email: normalizedEmail,
        acceptedOn: { isNull: true },
      },
    });

    expect(invite).toBeDefined();
    expect(invite?.email).toBe(normalizedEmail);

    // Verify allowList also uses lowercase
    const allowListEntry = await db.query.allowList.findFirst({
      where: { email: normalizedEmail },
    });

    expect(allowListEntry).toBeDefined();
    expect(allowListEntry?.email).toBe(normalizedEmail);
  });

  it('should reject malformed email addresses', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { profile, adminUser } = await testData.createProfile({
      users: { admin: 1 },
    });

    const { session } = await createIsolatedSession(adminUser.email);
    const caller = createCaller(await createTestContextWithSession(session));

    // Test with invalid email format
    await expect(
      caller.invite({
        invitations: [{ email: 'not-an-email', roleId: ROLES.MEMBER.id }],
        profileId: profile.id,
      }),
    ).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
  });

  // This test asserts on the global event.send mock, so it must run
  // sequentially to avoid race conditions with other tests
  it(
    'should queue non-admin invites while the process is a draft',
    { concurrent: false },
    async ({ task, onTestFinished }) => {
      const decisionData = new TestDecisionsDataManager(
        task.id,
        onTestFinished,
      );
      const testData = new TestProfileUserDataManager(task.id, onTestFinished);

      const setup = await decisionData.createDecisionSetup({
        instanceCount: 1,
        grantAccess: true,
        status: ProcessStatus.DRAFT,
      });
      const profileId = setup.instance.profileId;

      const memberInvitee = await testData.createStandaloneUser();
      const adminInvitee = await testData.createStandaloneUser();
      testData.trackProfileInvite(memberInvitee.email, profileId);
      testData.trackProfileInvite(adminInvitee.email, profileId);

      const { session } = await createIsolatedSession(setup.userEmail);
      const caller = createCaller(await createTestContextWithSession(session));

      vi.mocked(event.send).mockClear();

      const result = await caller.invite({
        invitations: [
          { email: memberInvitee.email, roleId: ROLES.MEMBER.id },
          { email: adminInvitee.email, roleId: ROLES.ADMIN.id },
        ],
        profileId,
      });

      expect(result.success).toBe(true);

      // Only the decisions-admin invite is emailed during draft; the member
      // invite waits for publish.
      expect(event.send).toHaveBeenCalledTimes(1);
      expect(event.send).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            invitations: [
              expect.objectContaining({
                email: adminInvitee.email.toLowerCase(),
              }),
            ],
          }),
        }),
      );

      // The workflow stamps notifiedAt only after Resend accepts the send.
      const invites = await db.query.profileInvites.findMany({
        where: { profileId },
      });

      expect(invites).toHaveLength(2);
      expect(invites.every((invite) => invite.notifiedAt === null)).toBe(true);
    },
  );
});

import {
  accessTierGatingCell,
  describeAccessTierGating,
  expectFailsAccessTierGate,
  expectPassesAccessTierGate,
} from '../../test/helpers/gating';

describeAccessTierGating('profile.invite', {
  noJwt: accessTierGatingCell('rejects no-JWT caller', async ({ callers }) => {
    const caller = await callers.noJwt();
    await expectFailsAccessTierGate(
      caller.profile.invite({
        invitations: [
          {
            email: 'gate@example.com',
            roleId: '00000000-0000-0000-0000-000000000000',
          },
        ],
        profileId: '00000000-0000-0000-0000-000000000000',
      }),
      'none',
    );
  }),

  anonJwt: accessTierGatingCell(
    'rejects anon-JWT caller',
    async ({ callers }) => {
      const caller = await callers.anonJwt();
      await expectFailsAccessTierGate(
        caller.profile.invite({
          invitations: [
            {
              email: 'gate@example.com',
              roleId: '00000000-0000-0000-0000-000000000000',
            },
          ],
          profileId: '00000000-0000-0000-0000-000000000000',
        }),
        'anon',
      );
    },
  ),

  userJwt: accessTierGatingCell(
    'rejects user-JWT caller',
    async ({ callers }) => {
      const caller = await callers.userJwt();
      await expectFailsAccessTierGate(
        caller.profile.invite({
          invitations: [
            {
              email: 'gate@example.com',
              roleId: '00000000-0000-0000-0000-000000000000',
            },
          ],
          profileId: '00000000-0000-0000-0000-000000000000',
        }),
        'user',
      );
    },
  ),

  networkJwt: accessTierGatingCell(
    'admits network-JWT caller',
    async ({ callers }) => {
      const caller = await callers.networkJwt();
      await expectPassesAccessTierGate(
        caller.profile.invite({
          invitations: [
            {
              email: 'gate@example.com',
              roleId: '00000000-0000-0000-0000-000000000000',
            },
          ],
          profileId: '00000000-0000-0000-0000-000000000000',
        }),
      );
    },
  ),
});
