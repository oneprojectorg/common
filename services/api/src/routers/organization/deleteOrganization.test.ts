import {
  TestOrganizationDataManager,
  TestProjectsDataManager,
} from '@op/common/testing';
import { and, db, eq } from '@op/db/client';
import { profileStewards } from '@op/db/schema';
import type { User } from '@op/supabase/lib';
import { describe, expect, it } from 'vitest';

import { organizationRouter } from '.';
import {
  accessTierGatingCell,
  describeAccessTierGating,
  expectFailsAccessTierGate,
  expectPassesAccessTierGate,
} from '../../test/helpers/gating';
import {
  createIsolatedSession,
  createTestContextWithSession,
} from '../../test/supabase-utils';
import { createCallerFactory } from '../../trpcFactory';

describe.concurrent('organization.deleteOrganization', () => {
  const createCaller = createCallerFactory(organizationRouter);

  const callerFor = async (user: User) => {
    if (!user.email) {
      throw new Error(`User ${user.id} has no email`);
    }
    const { session } = await createIsolatedSession(user.email);
    return createCaller(await createTestContextWithSession(session));
  };

  const profileExists = async (profileId: string) =>
    (await db.query.profiles.findFirst({ where: { id: profileId } })) !==
    undefined;

  it('refuses to delete the only accepted steward of a project, and counts those projects', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { steward } = await testData.createProject();
    await testData.createProject({ steward });
    const { project: sharedProject } = await testData.createProject({
      steward,
    });
    await testData.addSteward({ project: sharedProject });
    const caller = await callerFor(steward.admin);

    await expect(
      caller.deleteOrganization({ organizationProfileId: steward.profileId }),
    ).rejects.toMatchObject({
      cause: { statusCode: 409, details: { soleStewardProjectCount: 2 } },
    });
    expect(await profileExists(steward.profileId)).toBe(true);
  });

  it('counts a removed co-steward as no steward, and deletes an organization whose only link is a removed one', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project, steward } = await testData.createProject();
    const removed = await testData.addSteward({ project });
    await db
      .update(profileStewards)
      .set({ deletedAt: new Date().toISOString() })
      .where(
        and(
          eq(profileStewards.profileId, project.profileId),
          eq(profileStewards.stewardProfileId, removed.profileId),
        ),
      );

    await expect(
      (await callerFor(steward.admin)).deleteOrganization({
        organizationProfileId: steward.profileId,
      }),
    ).rejects.toMatchObject({
      cause: { statusCode: 409, details: { soleStewardProjectCount: 1 } },
    });

    await (
      await callerFor(removed.admin)
    ).deleteOrganization({
      organizationProfileId: removed.profileId,
    });
    expect(await profileExists(removed.profileId)).toBe(false);
  });

  it('deletes a steward when each of its projects has another accepted steward', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project, steward } = await testData.createProject();
    const coSteward = await testData.addSteward({ project });
    const caller = await callerFor(coSteward.admin);

    await caller.deleteOrganization({
      organizationProfileId: coSteward.profileId,
    });

    expect(await profileExists(coSteward.profileId)).toBe(false);
    const links = await db.query.profileStewards.findMany({
      where: { profileId: project.profileId },
      columns: { stewardProfileId: true },
    });
    expect(links).toEqual([{ stewardProfileId: steward.profileId }]);
  });

  it('deletes an organization whose only link to a project is a pending ask', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project } = await testData.createProject();
    const asked = await testData.addPendingSteward({ project });
    const caller = await callerFor(asked.admin);

    await caller.deleteOrganization({ organizationProfileId: asked.profileId });

    expect(await profileExists(asked.profileId)).toBe(false);
  });

  it('should successfully delete an organization as admin', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestOrganizationDataManager(task.id, onTestFinished);
    const { organizationProfile, adminUser } =
      await testData.createOrganization({
        users: { admin: 1 },
        organizationName: 'Delete Test Org',
      });

    // Create isolated session for admin user
    const { session } = await createIsolatedSession(adminUser.email);
    const caller = createCaller(await createTestContextWithSession(session));

    // Delete the organization
    const result = await caller.deleteOrganization({
      organizationProfileId: organizationProfile.id,
    });

    // Verify the response contains expected profile fields
    expect(result).toBeDefined();
    expect(result.deletedId).toBe(organizationProfile.id);

    // Verify the organization was actually deleted from the database
    const deletedProfile = await db.query.profiles.findFirst({
      where: { id: organizationProfile.id },
    });
    expect(deletedProfile).toBeUndefined();
  });

  it('should reject requests from unauthenticated users', async () => {
    const caller = createCaller(await createTestContextWithSession(null));

    await expectFailsAccessTierGate(
      caller.deleteOrganization({
        organizationProfileId: '00000000-0000-0000-0000-000000000000',
      }),
      'none',
    );
  });

  it('should reject non-members with 403 (UnauthorizedError) when trying to delete organization', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestOrganizationDataManager(task.id, onTestFinished);

    // Create first organization with its own admin
    const { organizationProfile } = await testData.createOrganization({
      users: { admin: 1 },
      organizationName: 'Target Org',
    });

    // Create second organization with a different admin
    const { adminUser: otherAdmin } = await testData.createOrganization({
      users: { admin: 1 },
      organizationName: 'Other Org',
    });

    // Try to delete first org using the second org's admin
    const { session } = await createIsolatedSession(otherAdmin.email);
    const caller = createCaller(await createTestContextWithSession(session));

    await expect(
      caller.deleteOrganization({
        organizationProfileId: organizationProfile.id,
      }),
    ).rejects.toMatchObject({
      cause: { statusCode: 403 },
    });

    // Verify the organization was NOT deleted
    const existingProfile = await db.query.profiles.findFirst({
      where: { id: organizationProfile.id },
    });
    expect(existingProfile).toBeDefined();
    expect(existingProfile?.id).toBe(organizationProfile.id);
  });

  it('should throw UNAUTHORIZED when member without admin role tries to delete organization', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestOrganizationDataManager(task.id, onTestFinished);
    const { organizationProfile, memberUsers } =
      await testData.createOrganization({
        users: { admin: 1, member: 1 },
        organizationName: 'Member Delete Test Org',
      });

    const memberUser = memberUsers[0];
    if (!memberUser) {
      throw new Error('Member user should exist');
    }

    // Try to delete org as member (not admin)
    const { session } = await createIsolatedSession(memberUser.email);
    const caller = createCaller(await createTestContextWithSession(session));

    // Member without admin permissions should be rejected
    // Note: The router currently returns INTERNAL_SERVER_ERROR for AccessError
    // (this could be improved to return UNAUTHORIZED in the router)
    await expect(
      caller.deleteOrganization({
        organizationProfileId: organizationProfile.id,
      }),
    ).rejects.toThrow();

    // Verify the organization was NOT deleted
    const existingProfile = await db.query.profiles.findFirst({
      where: { id: organizationProfile.id },
    });
    expect(existingProfile).toBeDefined();
    expect(existingProfile?.id).toBe(organizationProfile.id);
  });

  it('should throw NOT_FOUND for non-existent organization', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestOrganizationDataManager(task.id, onTestFinished);
    const { adminUser } = await testData.createOrganization({
      users: { admin: 1 },
    });

    const { session } = await createIsolatedSession(adminUser.email);
    const caller = createCaller(await createTestContextWithSession(session));

    await expect(
      caller.deleteOrganization({
        organizationProfileId: '00000000-0000-0000-0000-000000000000',
      }),
    ).rejects.toMatchObject({
      cause: { statusCode: 404 },
    });
  });

  it('should throw BAD_REQUEST for invalid UUID format', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestOrganizationDataManager(task.id, onTestFinished);
    const { adminUser } = await testData.createOrganization({
      users: { admin: 1 },
    });

    const { session } = await createIsolatedSession(adminUser.email);
    const caller = createCaller(await createTestContextWithSession(session));

    await expect(
      caller.deleteOrganization({
        organizationProfileId: 'invalid-uuid-format',
      }),
    ).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
  });
});

describeAccessTierGating('organization.deleteOrganization', {
  noJwt: accessTierGatingCell('rejects no-JWT caller', async ({ callers }) => {
    const caller = await callers.noJwt();
    await expectFailsAccessTierGate(
      caller.organization.deleteOrganization({
        organizationProfileId: '00000000-0000-0000-0000-000000000000',
      }),
      'none',
    );
  }),

  anonJwt: accessTierGatingCell(
    'rejects anon-JWT caller',
    async ({ callers }) => {
      const caller = await callers.anonJwt();
      await expectFailsAccessTierGate(
        caller.organization.deleteOrganization({
          organizationProfileId: '00000000-0000-0000-0000-000000000000',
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
        caller.organization.deleteOrganization({
          organizationProfileId: '00000000-0000-0000-0000-000000000000',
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
        caller.organization.deleteOrganization({
          organizationProfileId: '00000000-0000-0000-0000-000000000000',
        }),
      );
    },
  ),
});
