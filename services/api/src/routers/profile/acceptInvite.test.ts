import {
  assertProfileAccess,
  decisionPermission,
  getProfileAccessRoles,
} from '@op/common';
import { TestProfileUserDataManager } from '@op/common/testing';
import { db } from '@op/db/client';
import { EntityType, profileInvites } from '@op/db/schema';
import { ROLES } from '@op/db/seedData/accessControl';
import { permission } from 'access-zones';
import { describe, expect, it } from 'vitest';

import {
  createIsolatedSession,
  createTestContextWithSession,
} from '../../test/supabase-utils';
import { createCallerFactory } from '../../trpcFactory';
import profileRouter from './index';

describe.concurrent('profile.acceptInvite', () => {
  const createCaller = createCallerFactory(profileRouter);

  it('should successfully accept a valid pending invite', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);

    // Create profile with an admin user (the inviter)
    const { profile, adminUser } = await testData.createProfile({
      users: { admin: 1 },
    });

    // Create a standalone user who will be invited
    const invitee = await testData.createStandaloneUser();

    // Create a pending invite for the invitee
    const [invite] = await db
      .insert(profileInvites)
      .values({
        email: invitee.email,
        profileId: profile.id,
        profileEntityType: EntityType.ORG,
        accessRoleId: ROLES.MEMBER.id,
        invitedBy: adminUser.userProfileId,
      })
      .returning();

    if (!invite) {
      throw new Error('Failed to create invite');
    }

    // Track invite for cleanup
    testData.trackProfileInvite(invitee.email, profile.id);

    // Accept the invite as the invitee
    const { session } = await createIsolatedSession(invitee.email);
    const caller = createCaller(await createTestContextWithSession(session));

    const result = await caller.acceptInvite({
      inviteId: invite.id,
    });

    // Verify the profileUser was created
    expect(result).toBeDefined();
    expect(result.profileId).toBe(profile.id);
    expect(result.authUserId).toBe(invitee.authUserId);
    expect(result.email).toBe(invitee.email);

    // Verify the role was assigned
    const profileUserWithRoles = await db.query.profileUsers.findFirst({
      where: { id: result.id },
      with: {
        roles: {
          with: {
            accessRole: true,
          },
        },
      },
    });

    expect(profileUserWithRoles?.roles).toHaveLength(1);
    expect(profileUserWithRoles?.roles[0]?.accessRole.id).toBe(ROLES.MEMBER.id);

    // Verify the invite was marked as accepted
    const updatedInvite = await db.query.profileInvites.findFirst({
      where: { id: invite.id },
    });

    expect(updatedInvite?.acceptedOn).not.toBeNull();
  });

  it('grants exactly the permissions of an invite without a role, and no role', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { profile, adminUser } = await testData.createProfile({
      users: { admin: 1 },
    });
    const invitee = await testData.createStandaloneUser();

    const [invite] = await db
      .insert(profileInvites)
      .values({
        email: invitee.email,
        profileId: profile.id,
        profileEntityType: EntityType.ORG,
        accessRoleId: null,
        metadata: {
          permissions: {
            profile: permission.READ,
            decisions: permission.READ | decisionPermission.VOTE,
          },
        },
        invitedBy: adminUser.userProfileId,
      })
      .returning();
    if (!invite) {
      throw new Error('Failed to create invite');
    }
    testData.trackProfileInvite(invitee.email, profile.id);

    const { session } = await createIsolatedSession(invitee.email);
    const caller = createCaller(await createTestContextWithSession(session));

    const result = await caller.acceptInvite({ inviteId: invite.id });

    const profileUser = await db.query.profileUsers.findFirst({
      where: { id: result.id },
      with: {
        roles: true,
        zonePermissions: { with: { accessZone: { columns: { name: true } } } },
      },
    });
    expect(profileUser?.roles).toHaveLength(0);
    expect(
      Object.fromEntries(
        (profileUser?.zonePermissions ?? []).map((row) => [
          row.accessZone.name,
          row.permission,
        ]),
      ),
    ).toEqual({
      profile: permission.READ,
      decisions: permission.READ | decisionPermission.VOTE,
    });

    const member = { id: invitee.authUserId };
    await expect(
      assertProfileAccess({
        user: member,
        profileId: profile.id,
        permissions: {
          profile: permission.READ,
          decisions: permission.READ | decisionPermission.VOTE,
        },
      }),
    ).resolves.toBeDefined();
    await expect(
      assertProfileAccess({
        user: member,
        profileId: profile.id,
        permissions: { decisions: decisionPermission.SUBMIT_PROPOSALS },
      }),
    ).rejects.toMatchObject({ name: 'UnauthorizedError' });

    const updatedInvite = await db.query.profileInvites.findFirst({
      where: { id: invite.id },
    });
    expect(updatedInvite?.acceptedOn).not.toBeNull();
  });

  it('creates a member with no grant from an invite that has neither a role nor permissions', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { profile, adminUser } = await testData.createProfile({
      users: { admin: 1 },
    });
    const invitee = await testData.createStandaloneUser();

    const [invite] = await db
      .insert(profileInvites)
      .values({
        email: invitee.email,
        profileId: profile.id,
        profileEntityType: EntityType.ORG,
        invitedBy: adminUser.userProfileId,
      })
      .returning();
    if (!invite) {
      throw new Error('Failed to create invite');
    }
    testData.trackProfileInvite(invitee.email, profile.id);

    const { session } = await createIsolatedSession(invitee.email);
    const caller = createCaller(await createTestContextWithSession(session));

    const result = await caller.acceptInvite({ inviteId: invite.id });

    expect(result.profileId).toBe(profile.id);
    await expect(
      getProfileAccessRoles({
        user: { id: invitee.authUserId },
        profileId: profile.id,
      }),
    ).resolves.toEqual([]);
  });

  it('should fail when invite does not exist', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);

    // Create a standalone user
    const user = await testData.createStandaloneUser();

    // Try to accept a non-existent invite
    const { session } = await createIsolatedSession(user.email);
    const caller = createCaller(await createTestContextWithSession(session));

    await expect(
      caller.acceptInvite({
        inviteId: '00000000-0000-0000-0000-000000000000',
      }),
    ).rejects.toMatchObject({
      cause: {
        name: 'NotFoundError',
      },
    });
  });

  it('should fail when invite is already accepted', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);

    // Create profile with admin
    const { profile, adminUser } = await testData.createProfile({
      users: { admin: 1 },
    });

    // Create a standalone user
    const user = await testData.createStandaloneUser();

    // Create an already-accepted invite
    const [invite] = await db
      .insert(profileInvites)
      .values({
        email: user.email,
        profileId: profile.id,
        profileEntityType: EntityType.ORG,
        accessRoleId: ROLES.MEMBER.id,
        invitedBy: adminUser.userProfileId,
        acceptedOn: new Date().toISOString(), // Already accepted
      })
      .returning();

    if (!invite) {
      throw new Error('Failed to create invite');
    }

    testData.trackProfileInvite(user.email, profile.id);

    // Try to accept the already-accepted invite
    const { session } = await createIsolatedSession(user.email);
    const caller = createCaller(await createTestContextWithSession(session));

    await expect(
      caller.acceptInvite({
        inviteId: invite.id,
      }),
    ).rejects.toMatchObject({
      cause: {
        name: 'ConflictError',
      },
    });
  });

  it('should fail when user email does not match invite email', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);

    // Create profile with admin
    const { profile, adminUser } = await testData.createProfile({
      users: { admin: 1 },
    });

    // Create a user who will try to accept the invite
    const user = await testData.createStandaloneUser();

    // Create invite for a different email
    const [invite] = await db
      .insert(profileInvites)
      .values({
        email: 'different-email@oneproject.org',
        profileId: profile.id,
        profileEntityType: EntityType.ORG,
        accessRoleId: ROLES.MEMBER.id,
        invitedBy: adminUser.userProfileId,
      })
      .returning();

    if (!invite) {
      throw new Error('Failed to create invite');
    }

    testData.trackProfileInvite('different-email@oneproject.org', profile.id);

    // Try to accept an invite meant for a different email
    const { session } = await createIsolatedSession(user.email);
    const caller = createCaller(await createTestContextWithSession(session));

    await expect(
      caller.acceptInvite({
        inviteId: invite.id,
      }),
    ).rejects.toMatchObject({
      cause: {
        name: 'UnauthorizedError',
      },
    });
  });

  it('should not change the member role when an existing member accepts an invite for another role', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);

    // Given: a profile with an existing member
    const { profile, adminUser, memberUsers } = await testData.createProfile({
      users: { admin: 1, member: 1 },
    });

    const existingMember = memberUsers[0];
    if (!existingMember) {
      throw new Error('Failed to create member user');
    }

    // Given: an invite for the member with a different (higher) role
    const [invite] = await db
      .insert(profileInvites)
      .values({
        email: existingMember.email,
        profileId: profile.id,
        profileEntityType: EntityType.ORG,
        accessRoleId: ROLES.ADMIN.id, // A stale invite that offers an upgrade
        invitedBy: adminUser.userProfileId,
      })
      .returning();

    if (!invite) {
      throw new Error('Failed to create invite');
    }

    testData.trackProfileInvite(existingMember.email, profile.id);

    // When: the existing member accepts the invite
    const { session } = await createIsolatedSession(existingMember.email);
    const caller = createCaller(await createTestContextWithSession(session));

    const result = await caller.acceptInvite({ inviteId: invite.id });

    // Then: the existing membership is returned and its role is unchanged
    expect(result.id).toBe(existingMember.profileUserId);

    const profileUserWithRoles = await db.query.profileUsers.findFirst({
      where: { id: result.id },
      with: {
        roles: {
          with: {
            accessRole: true,
          },
        },
      },
    });

    expect(profileUserWithRoles?.roles).toHaveLength(1);
    expect(profileUserWithRoles?.roles[0]?.accessRole.id).toBe(ROLES.MEMBER.id);
  });

  it('should resolve the pending invite when the user is already a member of the profile', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);

    // Given: a profile whose member set already includes the invitee
    const { profile, adminUser, memberUsers } = await testData.createProfile({
      users: { admin: 1, member: 1 },
    });

    const member = memberUsers[0];
    if (!member) {
      throw new Error('Failed to create member user');
    }

    // Given: a stale pending invite for that member (e.g. created before
    // membership existed, or left behind after a partial accept)
    const [invite] = await db
      .insert(profileInvites)
      .values({
        email: member.email,
        profileId: profile.id,
        profileEntityType: EntityType.ORG,
        accessRoleId: ROLES.MEMBER.id,
        invitedBy: adminUser.userProfileId,
      })
      .returning();

    if (!invite) {
      throw new Error('Failed to create invite');
    }

    testData.trackProfileInvite(member.email, profile.id);

    // When: the existing member accepts the invite
    const { session } = await createIsolatedSession(member.email);
    const caller = createCaller(await createTestContextWithSession(session));

    const result = await caller.acceptInvite({ inviteId: invite.id });

    // Then: accepting succeeds and returns the existing membership
    // (no duplicate profileUser row is created)
    const memberships = await db.query.profileUsers.findMany({
      where: { profileId: profile.id, authUserId: member.authUserId },
    });

    expect(memberships).toHaveLength(1);
    expect(result.id).toBe(member.profileUserId);

    // Then: the invite is marked accepted so it no longer appears as pending
    const updatedInvite = await db.query.profileInvites.findFirst({
      where: { id: invite.id },
    });

    expect(updatedInvite?.acceptedOn).not.toBeNull();
  });

  it('should handle case-insensitive email matching', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);

    // Create profile with admin
    const { profile, adminUser } = await testData.createProfile({
      users: { admin: 1 },
    });

    // Create a standalone user (email will be lowercase)
    const invitee = await testData.createStandaloneUser();

    // Create invite with uppercase email
    const uppercaseEmail = invitee.email.toUpperCase();
    const [invite] = await db
      .insert(profileInvites)
      .values({
        email: uppercaseEmail,
        profileId: profile.id,
        profileEntityType: EntityType.ORG,
        accessRoleId: ROLES.MEMBER.id,
        invitedBy: adminUser.userProfileId,
      })
      .returning();

    if (!invite) {
      throw new Error('Failed to create invite');
    }

    testData.trackProfileInvite(uppercaseEmail, profile.id);

    // Accept invite - should work despite case difference
    const { session } = await createIsolatedSession(invitee.email);
    const caller = createCaller(await createTestContextWithSession(session));

    const result = await caller.acceptInvite({
      inviteId: invite.id,
    });

    expect(result).toBeDefined();
    expect(result.profileId).toBe(profile.id);
  });

  it('should assign the correct role from the invite', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);

    // Create profile with admin
    const { profile, adminUser } = await testData.createProfile({
      users: { admin: 1 },
    });

    // Create a standalone user
    const invitee = await testData.createStandaloneUser();

    // Create invite with ADMIN role
    const [invite] = await db
      .insert(profileInvites)
      .values({
        email: invitee.email,
        profileId: profile.id,
        profileEntityType: EntityType.ORG,
        accessRoleId: ROLES.ADMIN.id, // Invite as admin
        invitedBy: adminUser.userProfileId,
      })
      .returning();

    if (!invite) {
      throw new Error('Failed to create invite');
    }

    testData.trackProfileInvite(invitee.email, profile.id);

    // Accept the invite
    const { session } = await createIsolatedSession(invitee.email);
    const caller = createCaller(await createTestContextWithSession(session));

    const result = await caller.acceptInvite({
      inviteId: invite.id,
    });

    // Verify the ADMIN role was assigned
    const profileUserWithRoles = await db.query.profileUsers.findFirst({
      where: { id: result.id },
      with: {
        roles: {
          with: {
            accessRole: true,
          },
        },
      },
    });

    expect(profileUserWithRoles?.roles).toHaveLength(1);
    expect(profileUserWithRoles?.roles[0]?.accessRole.id).toBe(ROLES.ADMIN.id);
  });

  it('refuses an invite the person declined, and creates no membership', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { profile, adminUser } = await testData.createProfile({
      users: { admin: 1 },
    });
    const invitee = await testData.createStandaloneUser();
    const [invite] = await db
      .insert(profileInvites)
      .values({
        email: invitee.email,
        profileId: profile.id,
        profileEntityType: EntityType.ORG,
        accessRoleId: ROLES.MEMBER.id,
        invitedBy: adminUser.userProfileId,
      })
      .returning();
    if (!invite) {
      throw new Error('Failed to create invite');
    }
    testData.trackProfileInvite(invitee.email, profile.id);
    const { session } = await createIsolatedSession(invitee.email);
    const caller = createCaller(await createTestContextWithSession(session));
    await caller.declineInvite({ inviteId: invite.id });

    await expect(
      caller.acceptInvite({ inviteId: invite.id }),
    ).rejects.toMatchObject({ cause: { name: 'NotFoundError' } });

    expect(
      await db.query.profileUsers.findFirst({
        where: { profileId: profile.id, authUserId: invitee.authUserId },
      }),
    ).toBeUndefined();
  });
});

import {
  accessTierGatingCell,
  describeAccessTierGating,
  expectFailsAccessTierGate,
  expectPassesAccessTierGate,
} from '../../test/helpers/gating';

describeAccessTierGating('profile.acceptInvite', {
  noJwt: accessTierGatingCell('rejects no-JWT caller', async ({ callers }) => {
    const caller = await callers.noJwt();
    await expectFailsAccessTierGate(
      caller.profile.acceptInvite({
        inviteId: '00000000-0000-0000-0000-000000000000',
      }),
      'none',
    );
  }),

  anonJwt: accessTierGatingCell(
    'rejects anon-JWT caller',
    async ({ callers }) => {
      const caller = await callers.anonJwt();
      await expectFailsAccessTierGate(
        caller.profile.acceptInvite({
          inviteId: '00000000-0000-0000-0000-000000000000',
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
        caller.profile.acceptInvite({
          inviteId: '00000000-0000-0000-0000-000000000000',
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
        caller.profile.acceptInvite({
          inviteId: '00000000-0000-0000-0000-000000000000',
        }),
      );
    },
  ),
});
