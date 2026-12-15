import { createDefaultDecisionRoles, decisionPermission } from '@op/common';
import { TestProfileUserDataManager } from '@op/common/testing';
import { db } from '@op/db/client';
import { accessRolePermissionsOnAccessZones, accessRoles } from '@op/db/schema';
import {
  ACCESS_ROLE_PERMISSIONS,
  ROLES,
  ZONES,
} from '@op/db/seedData/accessControl';
import { fromBitField, permission as acrudPermission } from 'access-zones';
import { and, eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import profileRouter from '.';
import {
  createIsolatedSession,
  createTestContextWithSession,
} from '../../test/supabase-utils';
import { createCallerFactory } from '../../trpcFactory';

describe.concurrent('profile.decisionRoles', () => {
  const createCaller = createCallerFactory(profileRouter);

  it('should return all-false capabilities for a role with no decision bits', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { profile, adminUser } = await testData.createProfile({
      users: { admin: 1 },
    });

    // Create a custom role for this profile
    const [customRole] = await db
      .insert(accessRoles)
      .values({
        name: `Decision Cap Role ${task.id}`,
        description: 'A custom role for decision capabilities testing',
        profileId: profile.id,
      })
      .returning();

    onTestFinished(async () => {
      if (customRole) {
        await db.delete(accessRoles).where(eq(accessRoles.id, customRole.id));
      }
    });

    const { session } = await createIsolatedSession(adminUser.email);
    const caller = createCaller(await createTestContextWithSession(session));

    const result = await caller.getDecisionRole({
      roleId: customRole!.id,
      profileId: profile.id,
    });

    expect(result).toEqual({
      delete: false,
      update: false,
      read: false,
      create: false,
      admin: false,
      inviteMembers: false,
      review: false,
      submitProposals: false,
      vote: false,
      developProposals: false,
    });
  });

  it('should update and retrieve decision capabilities for a role', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { profile, adminUser } = await testData.createProfile({
      users: { admin: 1 },
    });

    const [customRole] = await db
      .insert(accessRoles)
      .values({
        name: `Decision Cap Role ${task.id}`,
        description: 'A custom role for decision capabilities testing',
        profileId: profile.id,
      })
      .returning();

    onTestFinished(async () => {
      if (customRole) {
        await db.delete(accessRoles).where(eq(accessRoles.id, customRole.id));
      }
    });

    const { session } = await createIsolatedSession(adminUser.email);
    const caller = createCaller(await createTestContextWithSession(session));

    // Set some decision capabilities
    const updateResult = await caller.updateDecisionRoles({
      roleId: customRole!.id,
      decisionPermissions: {
        delete: false,
        update: false,
        read: false,
        create: false,
        admin: true,
        inviteMembers: false,
        review: true,
        submitProposals: true,
        vote: false,
        developProposals: false,
      },
    });

    expect(updateResult.roleId).toBe(customRole!.id);
    expect(updateResult.decisionPermissions).toEqual({
      delete: false,
      update: false,
      read: false,
      create: false,
      admin: true,
      inviteMembers: false,
      review: true,
      submitProposals: true,
      vote: false,
      developProposals: false,
    });

    // Verify the capabilities can be retrieved — read is true because updateDecisionRoles always forces READ
    const getResult = await caller.getDecisionRole({
      roleId: customRole!.id,
      profileId: profile.id,
    });

    expect(getResult).toEqual({
      delete: false,
      update: false,
      read: true,
      create: false,
      admin: true,
      inviteMembers: false,
      review: true,
      submitProposals: true,
      vote: false,
      developProposals: false,
    });
  });

  it('should write the full bitfield when updating decision roles', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { profile, adminUser } = await testData.createProfile({
      users: { admin: 1 },
    });

    const [customRole] = await db
      .insert(accessRoles)
      .values({
        name: `Decision Cap Role ${task.id}`,
        description: 'A custom role for decision roles testing',
        profileId: profile.id,
      })
      .returning();

    onTestFinished(async () => {
      if (customRole) {
        await db.delete(accessRoles).where(eq(accessRoles.id, customRole.id));
      }
    });

    const { session } = await createIsolatedSession(adminUser.email);
    const caller = createCaller(await createTestContextWithSession(session));

    await caller.updateDecisionRoles({
      roleId: customRole!.id,
      decisionPermissions: {
        delete: false,
        update: false,
        read: false,
        create: false,
        admin: true,
        inviteMembers: true,
        review: true,
        submitProposals: false,
        vote: true,
        developProposals: false,
      },
    });

    const decisionsZone = await db.query.accessZones.findFirst({
      where: { name: 'decisions' },
    });

    const permission =
      await db.query.accessRolePermissionsOnAccessZones.findFirst({
        where: {
          accessRoleId: customRole!.id,
          accessZoneId: decisionsZone!.id,
        },
      });

    expect(permission).toBeDefined();

    const acrud = fromBitField(permission!.permission);
    expect(acrud.admin).toBe(true);
    expect(acrud.read).toBe(true);

    expect(
      permission!.permission & decisionPermission.INVITE_MEMBERS,
    ).toBeTruthy();
    expect(permission!.permission & decisionPermission.REVIEW).toBeTruthy();
    expect(permission!.permission & decisionPermission.VOTE).toBeTruthy();
    expect(
      permission!.permission & decisionPermission.SUBMIT_PROPOSALS,
    ).toBeFalsy();
  });

  it('should save and read back the Develop Proposals permission', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { profile, adminUser } = await testData.createProfile({
      users: { admin: 1 },
    });

    const [customRole] = await db
      .insert(accessRoles)
      .values({
        name: `Decision Cap Role ${task.id}`,
        description: 'A custom role for Develop Proposals testing',
        profileId: profile.id,
      })
      .returning();

    onTestFinished(async () => {
      if (customRole) {
        await db.delete(accessRoles).where(eq(accessRoles.id, customRole.id));
      }
    });

    const { session } = await createIsolatedSession(adminUser.email);
    const caller = createCaller(await createTestContextWithSession(session));

    await caller.updateDecisionRoles({
      roleId: customRole!.id,
      decisionPermissions: {
        delete: false,
        update: false,
        read: false,
        create: false,
        admin: false,
        inviteMembers: false,
        review: true,
        submitProposals: false,
        vote: false,
        developProposals: true,
      },
    });

    const result = await caller.getDecisionRole({
      roleId: customRole!.id,
      profileId: profile.id,
    });

    // read is true because updateDecisionRoles always forces READ
    expect(result).toEqual({
      delete: false,
      update: false,
      read: true,
      create: false,
      admin: false,
      inviteMembers: false,
      review: true,
      submitProposals: false,
      vote: false,
      developProposals: true,
    });

    const decisionsZone = await db.query.accessZones.findFirst({
      where: { name: 'decisions' },
    });
    const row = await db.query.accessRolePermissionsOnAccessZones.findFirst({
      where: {
        accessRoleId: customRole!.id,
        accessZoneId: decisionsZone!.id,
      },
    });

    expect(row?.permission).toBe(
      decisionPermission.DEVELOP_PROPOSALS |
        decisionPermission.REVIEW |
        acrudPermission.READ,
    );
  });

  it('gives the default Admin role the admin permissions and none of the phase actions', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { profile, adminUser } = await testData.createProfile({
      users: { admin: 1 },
    });

    const { admin, participant } = await createDefaultDecisionRoles({
      profileId: profile.id,
    });

    onTestFinished(async () => {
      await db.delete(accessRoles).where(eq(accessRoles.id, admin.id));
      await db.delete(accessRoles).where(eq(accessRoles.id, participant.id));
    });

    const { session } = await createIsolatedSession(adminUser.email);
    const caller = createCaller(await createTestContextWithSession(session));

    const [adminPermissions, participantPermissions] = await Promise.all([
      caller.getDecisionRole({ roleId: admin.id, profileId: profile.id }),
      caller.getDecisionRole({ roleId: participant.id, profileId: profile.id }),
    ]);

    expect(adminPermissions).toEqual({
      create: true,
      read: true,
      update: true,
      delete: true,
      admin: true,
      inviteMembers: true,
      review: false,
      submitProposals: false,
      vote: false,
      developProposals: false,
    });
    expect(participantPermissions.developProposals).toBe(false);
  });

  it('should not give Develop Proposals to the seeded Member role', () => {
    const memberDecisions = ACCESS_ROLE_PERMISSIONS.find(
      (row) =>
        row.accessRoleId === ROLES.MEMBER.id &&
        row.accessZoneId === ZONES.DECISIONS.id,
    );

    expect(memberDecisions).toBeDefined();
    expect(
      (memberDecisions?.permission ?? 0) & decisionPermission.DEVELOP_PROPOSALS,
    ).toBe(0);
  });

  it('should not allow non-admin to update decision capabilities', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { profile, memberUsers } = await testData.createProfile({
      users: { admin: 1, member: 1 },
    });

    const [customRole] = await db
      .insert(accessRoles)
      .values({
        name: `Decision Cap Role ${task.id}`,
        description: 'A custom role for testing',
        profileId: profile.id,
      })
      .returning();

    onTestFinished(async () => {
      if (customRole) {
        await db.delete(accessRoles).where(eq(accessRoles.id, customRole.id));
      }
    });

    const { session } = await createIsolatedSession(memberUsers[0]!.email);
    const caller = createCaller(await createTestContextWithSession(session));

    await expect(
      caller.updateDecisionRoles({
        roleId: customRole!.id,
        decisionPermissions: {
          delete: false,
          update: false,
          read: false,
          create: false,
          admin: true,
          inviteMembers: true,
          review: true,
          submitProposals: true,
          vote: true,
          developProposals: false,
        },
      }),
    ).rejects.toSatisfy(
      (error: Error & { cause?: Error }) =>
        error.cause?.name === 'UnauthorizedError',
    );
  });

  it('should not allow updating decision capabilities for global roles', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { adminUser } = await testData.createProfile({
      users: { admin: 1 },
    });

    const { session } = await createIsolatedSession(adminUser.email);
    const caller = createCaller(await createTestContextWithSession(session));

    // Use a well-known global role ID — global roles have no profileId
    const globalRole = await db.query.accessRoles.findFirst({
      where: { profileId: { isNull: true } },
    });

    if (!globalRole) {
      throw new Error('No global role found in database');
    }

    await expect(
      caller.updateDecisionRoles({
        roleId: globalRole.id,
        decisionPermissions: {
          delete: false,
          update: false,
          read: false,
          create: false,
          admin: false,
          inviteMembers: false,
          review: false,
          submitProposals: false,
          vote: false,
          developProposals: false,
        },
      }),
    ).rejects.toMatchObject({
      cause: { name: 'ValidationError' },
    });
  });

  it('should overwrite previous decision capabilities on re-update', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { profile, adminUser } = await testData.createProfile({
      users: { admin: 1 },
    });

    const [customRole] = await db
      .insert(accessRoles)
      .values({
        name: `Decision Cap Role ${task.id}`,
        description: 'A custom role for testing',
        profileId: profile.id,
      })
      .returning();

    onTestFinished(async () => {
      if (customRole) {
        await db.delete(accessRoles).where(eq(accessRoles.id, customRole.id));
      }
    });

    const { session } = await createIsolatedSession(adminUser.email);
    const caller = createCaller(await createTestContextWithSession(session));

    // First update — enable all
    await caller.updateDecisionRoles({
      roleId: customRole!.id,
      decisionPermissions: {
        delete: false,
        update: false,
        read: false,
        create: false,
        admin: true,
        inviteMembers: true,
        review: true,
        submitProposals: true,
        vote: true,
        developProposals: true,
      },
    });

    // Second update — disable all
    await caller.updateDecisionRoles({
      roleId: customRole!.id,
      decisionPermissions: {
        delete: false,
        update: false,
        read: false,
        create: false,
        admin: false,
        inviteMembers: false,
        review: false,
        submitProposals: false,
        vote: false,
        developProposals: false,
      },
    });

    const result = await caller.getDecisionRole({
      roleId: customRole!.id,
      profileId: profile.id,
    });

    // read is true because updateDecisionRoles always forces READ
    expect(result).toEqual({
      delete: false,
      update: false,
      read: true,
      create: false,
      admin: false,
      inviteMembers: false,
      review: false,
      submitProposals: false,
      vote: false,
      developProposals: false,
    });

    // Verify only one permission entry exists (not duplicated)
    const decisionsZone = await db.query.accessZones.findFirst({
      where: { name: 'decisions' },
    });

    const permissions = await db
      .select()
      .from(accessRolePermissionsOnAccessZones)
      .where(
        and(
          eq(accessRolePermissionsOnAccessZones.accessRoleId, customRole!.id),
          eq(
            accessRolePermissionsOnAccessZones.accessZoneId,
            decisionsZone!.id,
          ),
        ),
      );

    expect(permissions.length).toBe(1);
  });

  it('should always set READ access by default when updating decision roles', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { profile, adminUser } = await testData.createProfile({
      users: { admin: 1 },
    });

    const [customRole] = await db
      .insert(accessRoles)
      .values({
        name: `Decision Cap Role ${task.id}`,
        description: 'A custom role for READ default testing',
        profileId: profile.id,
      })
      .returning();

    onTestFinished(async () => {
      if (customRole) {
        await db.delete(accessRoles).where(eq(accessRoles.id, customRole.id));
      }
    });

    const { session } = await createIsolatedSession(adminUser.email);
    const caller = createCaller(await createTestContextWithSession(session));

    // Set decision roles with no CRUD bits previously set
    await caller.updateDecisionRoles({
      roleId: customRole!.id,
      decisionPermissions: {
        delete: false,
        update: false,
        read: false,
        create: false,
        admin: false,
        inviteMembers: false,
        review: false,
        submitProposals: false,
        vote: false,
        developProposals: false,
      },
    });

    const decisionsZone = await db.query.accessZones.findFirst({
      where: { name: 'decisions' },
    });

    const permission =
      await db.query.accessRolePermissionsOnAccessZones.findFirst({
        where: {
          accessRoleId: customRole!.id,
          accessZoneId: decisionsZone!.id,
        },
      });

    expect(permission).toBeDefined();

    const acrud = fromBitField(permission!.permission);
    expect(acrud.read).toBe(true);
  });

  it('should not allow admin from different profile to update decision capabilities', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);

    // Create Profile A with a custom role
    const { profile: profileA } = await testData.createProfile({
      users: { admin: 1 },
    });

    const [customRole] = await db
      .insert(accessRoles)
      .values({
        name: `Decision Cap Role ${task.id}`,
        description: 'A custom role for Profile A',
        profileId: profileA.id,
      })
      .returning();

    onTestFinished(async () => {
      if (customRole) {
        await db.delete(accessRoles).where(eq(accessRoles.id, customRole.id));
      }
    });

    // Create Profile B with its own admin
    const { adminUser: adminB } = await testData.createProfile({
      users: { admin: 1 },
    });

    const { session } = await createIsolatedSession(adminB.email);
    const caller = createCaller(await createTestContextWithSession(session));

    await expect(
      caller.updateDecisionRoles({
        roleId: customRole!.id,
        decisionPermissions: {
          delete: false,
          update: false,
          read: false,
          create: false,
          admin: true,
          inviteMembers: true,
          review: true,
          submitProposals: true,
          vote: true,
          developProposals: false,
        },
      }),
    ).rejects.toSatisfy(
      (error: Error & { cause?: Error }) =>
        error.cause?.name === 'UnauthorizedError',
    );
  });
});

describe.concurrent('profile.getDecisionRole authorization', () => {
  const createCaller = createCallerFactory(profileRouter);

  it('rejects a caller without access to the profile', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { profile } = await testData.createProfile({ users: { admin: 1 } });
    const { adminUser: outsider } = await testData.createProfile({
      users: { admin: 1 },
    });

    const { session } = await createIsolatedSession(outsider.email);
    const caller = createCaller(await createTestContextWithSession(session));

    await expect(
      caller.getDecisionRole({
        roleId: ROLES.MEMBER.id,
        profileId: profile.id,
      }),
    ).rejects.toMatchObject({ cause: { name: 'UnauthorizedError' } });
  });

  it('rejects an unknown role', async ({ task, onTestFinished }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { profile, adminUser } = await testData.createProfile({
      users: { admin: 1 },
    });

    const { session } = await createIsolatedSession(adminUser.email);
    const caller = createCaller(await createTestContextWithSession(session));

    await expect(
      caller.getDecisionRole({ roleId: randomUUID(), profileId: profile.id }),
    ).rejects.toMatchObject({ cause: { name: 'NotFoundError' } });
  });

  it('rejects a role scoped to another profile', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { profile, adminUser } = await testData.createProfile({
      users: { admin: 1 },
    });
    const { profile: otherProfile } = await testData.createProfile({
      users: { admin: 1 },
    });

    const [otherRole] = await db
      .insert(accessRoles)
      .values({
        name: `Other Profile Role ${task.id}`,
        profileId: otherProfile.id,
      })
      .returning();
    if (!otherRole) {
      throw new Error('Failed to create role');
    }
    onTestFinished(async () => {
      await db.delete(accessRoles).where(eq(accessRoles.id, otherRole.id));
    });

    const { session } = await createIsolatedSession(adminUser.email);
    const caller = createCaller(await createTestContextWithSession(session));

    await expect(
      caller.getDecisionRole({ roleId: otherRole.id, profileId: profile.id }),
    ).rejects.toMatchObject({ cause: { name: 'ValidationError' } });
  });

  it('lets a member of the profile read a decision role', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { profile, memberUsers } = await testData.createProfile({
      users: { admin: 1, member: 1 },
    });
    const [member] = memberUsers;
    if (!member) {
      throw new Error('Failed to create member');
    }

    const { session } = await createIsolatedSession(member.email);
    const caller = createCaller(await createTestContextWithSession(session));

    await expect(
      caller.getDecisionRole({
        roleId: ROLES.MEMBER.id,
        profileId: profile.id,
      }),
    ).resolves.toMatchObject({ read: true });
  });
});
